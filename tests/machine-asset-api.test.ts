import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { NextRequest } from "next/server";
import { createMachineAssetPostHandler } from "../src/app/api/machine/assets/route";
import { machineAssetUploadResponseSchema } from "../src/lib/contracts/machine-asset-api";
import { customerApiErrorSchema } from "../src/lib/contracts/customer-api";
import {
  MACHINE_ASSET_CLAIM_STALE_MS,
  uploadMachineAssetWithDeps,
  type MachineAssetUploadDependencies,
  type MachineAssetUploadRecord,
  type MachineAssetUser,
} from "../src/lib/services/machine-asset-upload-service";
import { UnreadableImageError, type MediaAssetRecord } from "../src/lib/services/media-asset-service";
import { QuotaExceededError, RateLimitExceededError } from "../src/lib/services/quota-service";
import { PublicFetchError } from "../src/lib/upload/public-url-fetch";

const TOKEN = "machine-video-token-not-cron";
const USER_ID = "user_owner_1";
const URL_A = "https://img.example.com/products/a.png?sig=secret-query";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0, 0, 0, 0]);
const TEXT = new TextEncoder().encode("<html>not an image</html>");

function withMachineEnv(cron = "cron-secret-value-123") {
  const previous = {
    token: process.env.MACHINE_VIDEO_API_TOKEN,
    userId: process.env.MACHINE_VIDEO_API_USER_ID,
    cron: process.env.CRON_SECRET,
  };
  process.env.MACHINE_VIDEO_API_TOKEN = TOKEN;
  process.env.MACHINE_VIDEO_API_USER_ID = USER_ID;
  process.env.CRON_SECRET = cron;
  return () => {
    for (const [name, value] of [
      ["MACHINE_VIDEO_API_TOKEN", previous.token],
      ["MACHINE_VIDEO_API_USER_ID", previous.userId],
      ["CRON_SECRET", previous.cron],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
}

function jsonRequest(body: unknown, init: { token?: string | null; key?: string | null } = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  const token = init.token === undefined ? TOKEN : init.token;
  if (token) headers.set("authorization", `Bearer ${token}`);
  const key = init.key === undefined ? "key-1" : init.key;
  if (key !== null) headers.set("idempotency-key", key);
  return new NextRequest("http://localhost/api/machine/assets", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function fileRequest(bytes: Uint8Array, type: string, init: { key?: string; field?: string } = {}) {
  const form = new FormData();
  form.set(init.field ?? "file", new File([bytes as Uint8Array<ArrayBuffer>], "photo", { type }));
  // 不设 content-type：由 Request 按 FormData 自己生成 multipart 边界
  const headers = new Headers({ authorization: `Bearer ${TOKEN}`, "idempotency-key": init.key ?? "key-1" });
  return new NextRequest("http://localhost/api/machine/assets", { method: "POST", headers, body: form });
}

interface Harness {
  deps: MachineAssetUploadDependencies;
  claims: Map<string, MachineAssetUploadRecord>;
  assets: MediaAssetRecord[];
  stored: string[];
  deleted: string[];
  fetched: string[];
  quotaCharges: number[];
  rateBumps: number;
  clock: { now: number };
}

function harness(options: {
  user?: Partial<MachineAssetUser> | null;
  fetchBytes?: Uint8Array;
  fetchError?: PublicFetchError;
  quotaError?: Error;
  rateLimitAfter?: number;
  createAssetFails?: boolean;
  /** 文件头像图片、里面读不出来 */
  damaged?: boolean;
  storageUnconfigured?: boolean;
} = {}): Harness {
  const claims = new Map<string, MachineAssetUploadRecord>();
  const assets: MediaAssetRecord[] = [];
  const state: Harness = {
    deps: undefined as unknown as MachineAssetUploadDependencies,
    claims,
    assets,
    stored: [],
    deleted: [],
    fetched: [],
    quotaCharges: [],
    rateBumps: 0,
    clock: { now: Date.parse("2026-11-30T10:00:00Z") },
  };
  let sequence = 0;
  const user: MachineAssetUser | null =
    options.user === null
      ? null
      : {
          id: USER_ID,
          email: "owner@example.com",
          disabledAt: null,
          role: "CUSTOMER",
          userType: "BUSINESS",
          ...options.user,
        };
  state.deps = {
    store: {
      async findUser(userId) {
        return user && userId === user.id ? user : null;
      },
      async findClaim(userId, key) {
        const row = claims.get(`${userId}:${key}`);
        return row ? { ...row } : null;
      },
      async insertClaim(input) {
        const id = `${input.userId}:${input.idempotencyKey}`;
        if (claims.has(id)) throw new Error("MACHINE_ASSET_CLAIM_CONFLICT");
        const row = { id, ...input, assetId: null, claimedAt: new Date(state.clock.now) };
        claims.set(id, row);
        return { ...row };
      },
      async takeOverStaleClaim(input) {
        const row = claims.get(input.id);
        if (!row || row.assetId || row.claimedAt >= input.staleBefore) return false;
        row.claimedAt = input.now;
        return true;
      },
      async completeClaim(id, assetId) {
        claims.get(id)!.assetId = assetId;
      },
      async releaseClaim(id) {
        const row = claims.get(id);
        if (row && !row.assetId) row.claimedAt = new Date(0);
      },
      async findAsset(userId, assetId) {
        return assets.find((asset) => asset.id === assetId && asset.userId === userId) ?? null;
      },
    },
    async fetchSource(url) {
      state.fetched.push(url);
      if (options.fetchError) throw options.fetchError;
      return options.fetchBytes ?? PNG;
    },
    getStorageProvider: () => ({
      isConfigured: () => !options.storageUnconfigured,
      async uploadBuffer(_bucket, _buffer, uploadOptions) {
        state.stored.push(uploadOptions.key);
        return {
          key: uploadOptions.key,
          url: `https://blob.example/${uploadOptions.key}`,
          absolute: true,
        };
      },
      async deleteObject(_bucket, key) {
        state.deleted.push(key);
      },
    }),
    async assertQuota(_principal, resource, amount) {
      assert.equal(resource, "BLOB_UPLOAD_BYTES");
      if (options.quotaError) throw options.quotaError;
      state.quotaCharges.push(amount ?? 1);
    },
    async createOwnedMediaAsset(input) {
      if (options.createAssetFails) throw new Error("db down");
      if (options.damaged) throw new UnreadableImageError();
      const asset: MediaAssetRecord = {
        id: `asset_${++sequence}`,
        userId: input.userId,
        workspaceId: null,
        storageKey: input.storageKey,
        url: input.url,
        mimeType: input.mimeType,
        byteSize: input.bytes.byteLength,
        sha256: "x",
        width: 640,
        height: 480,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      assets.push(asset);
      return asset;
    },
    async bumpRateLimit() {
      state.rateBumps += 1;
      if (options.rateLimitAfter !== undefined && state.rateBumps > options.rateLimitAfter) {
        throw new RateLimitExceededError("素材上传过于频繁，请一小时后再试。");
      }
    },
    randomUUID: () => `uuid-${++sequence}`,
    now: () => new Date(state.clock.now),
  };
  return state;
}

function handlerFor(state: Harness) {
  return createMachineAssetPostHandler({
    upload: (input) => uploadMachineAssetWithDeps(state.deps, input),
  });
}

async function errorBody(response: Response) {
  const body = await response.json();
  assert.ok(customerApiErrorSchema.safeParse(body).success, JSON.stringify(body));
  return body as { code: string; error: string };
}

test("鉴权 fail-closed：没令牌 / 错令牌 / 拿 CRON_SECRET 都拒绝，下游一个都不调", async () => {
  const restore = withMachineEnv("cron-secret-value-123");
  try {
    let called = 0;
    const handler = createMachineAssetPostHandler({
      upload: async () => {
        called += 1;
        throw new Error("must not be called");
      },
    });
    assert.equal((await handler(jsonRequest({ sourceUrl: URL_A }, { token: null }))).status, 401);
    assert.equal((await handler(jsonRequest({ sourceUrl: URL_A }, { token: "wrong-token-value-xx" }))).status, 401);
    assert.equal((await handler(jsonRequest({ sourceUrl: URL_A }, { token: "cron-secret-value-123" }))).status, 401);
    process.env.CRON_SECRET = TOKEN;
    assert.equal((await handler(jsonRequest({ sourceUrl: URL_A }))).status, 503);
    delete process.env.MACHINE_VIDEO_API_TOKEN;
    assert.equal((await handler(jsonRequest({ sourceUrl: URL_A }))).status, 503);
    assert.equal(called, 0);
  } finally {
    restore();
  }
});

test("缺幂等头 / 过长 → 400 IDEMPOTENCY_KEY_REQUIRED；请求体不合法 → 400；其他类型 → 415", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness();
    const handler = handlerFor(state);
    let response = await handler(jsonRequest({ sourceUrl: URL_A }, { key: null }));
    assert.equal(response.status, 400);
    assert.equal((await errorBody(response)).code, "IDEMPOTENCY_KEY_REQUIRED");
    response = await handler(jsonRequest({ sourceUrl: URL_A }, { key: "k".repeat(201) }));
    assert.equal(response.status, 400);
    response = await handler(jsonRequest({ sourceUrl: URL_A, extra: true }));
    assert.equal(response.status, 400);
    assert.equal((await errorBody(response)).code, "VALIDATION_FAILED");
    response = await handler(
      new NextRequest("http://localhost/api/machine/assets", {
        method: "POST",
        headers: { authorization: `Bearer ${TOKEN}`, "idempotency-key": "k", "content-type": "text/plain" },
        body: "hi",
      }),
    );
    assert.equal(response.status, 415);
    assert.equal(state.fetched.length + state.stored.length, 0);
  } finally {
    restore();
  }
});

test("sourceUrl：下载 → 按签名存成图片 → 登记 → 201，扣一次额度，不暴露存储路径", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness({ fetchBytes: JPEG });
    const response = await handlerFor(state)(jsonRequest({ sourceUrl: URL_A }));
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const body = machineAssetUploadResponseSchema.parse(await response.json());
    assert.deepEqual(body, {
      ok: true,
      assetId: "asset_2",
      mimeType: "image/jpeg",
      width: 640,
      height: 480,
      bytes: JPEG.byteLength,
      replayed: false,
    });
    assert.deepEqual(state.fetched, [URL_A]);
    assert.deepEqual(state.quotaCharges, [JPEG.byteLength]);
    assert.equal(state.stored.length, 1);
    assert.match(state.stored[0]!, /^uploads\/unified-input\/uuid-1\.jpg$/);
    assert.equal(state.assets[0]!.storageKey, state.stored[0]);
    assert.equal(state.claims.get(`${USER_ID}:key-1`)!.assetId, "asset_2");
    assert.equal(state.deleted.length, 0);
  } finally {
    restore();
  }
});

test("multipart file：直接上传；声明 .png、内容 JPEG 按 JPEG 存", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness();
    const response = await handlerFor(state)(fileRequest(JPEG, "image/png"));
    assert.equal(response.status, 201);
    const body = machineAssetUploadResponseSchema.parse(await response.json());
    assert.equal(body.mimeType, "image/jpeg");
    assert.equal(state.fetched.length, 0);
    assert.deepEqual(state.quotaCharges, [JPEG.byteLength]);
    assert.match(state.stored[0]!, /\.jpg$/);
  } finally {
    restore();
  }
});

test("multipart：缺 file 字段 → 400", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness();
    const response = await handlerFor(state)(fileRequest(PNG, "image/png", { field: "image" }));
    assert.equal(response.status, 400);
    assert.equal(state.stored.length, 0);
  } finally {
    restore();
  }
});

test("不是图片：视频声明 / 视频签名 / 乱字节都 415，什么都不存、不扣额度", async () => {
  const restore = withMachineEnv();
  try {
    const cases: Array<[string, () => NextRequest, Harness]> = [];
    const declaredVideo = harness();
    cases.push(["declared video", () => fileRequest(PNG, "video/mp4", { key: "a" }), declaredVideo]);
    const mp4Bytes = harness();
    cases.push(["mp4 bytes", () => fileRequest(MP4, "image/png", { key: "b" }), mp4Bytes]);
    const urlText = harness({ fetchBytes: TEXT });
    cases.push(["url html", () => jsonRequest({ sourceUrl: URL_A }, { key: "c" }), urlText]);
    const urlVideo = harness({ fetchBytes: MP4 });
    cases.push(["url mp4", () => jsonRequest({ sourceUrl: URL_A }, { key: "d" }), urlVideo]);
    for (const [name, makeRequest, state] of cases) {
      const response = await handlerFor(state)(makeRequest());
      assert.equal(response.status, 415, name);
      assert.equal((await errorBody(response)).code, "VALIDATION_FAILED");
      assert.equal(state.stored.length, 0, name);
      assert.equal(state.quotaCharges.length, 0, name);
      // 失败后占位被放掉：同一个键可以立刻重试
      for (const claim of state.claims.values()) assert.equal(claim.claimedAt.getTime(), 0, name);
    }
  } finally {
    restore();
  }
});

test("超大：下载超上限 → 413；文件超上限 → 413（在扣额度和存储之前）", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness({ fetchError: new PublicFetchError("too_large") });
    const response = await handlerFor(state)(jsonRequest({ sourceUrl: URL_A }));
    assert.equal(response.status, 413);
    assert.equal(state.stored.length + state.quotaCharges.length, 0);

    const fileState = harness();
    const big = new Uint8Array(100 * 1024 * 1024 + 1);
    big.set(PNG);
    const fileResponse = await uploadMachineAssetWithDeps(fileState.deps, {
      userId: USER_ID,
      idempotencyKey: "big",
      source: { kind: "file", bytes: big, declaredType: "image/png" },
    }).then(
      () => null,
      (error: { status?: number }) => error.status,
    );
    assert.equal(fileResponse, 413);
    assert.equal(fileState.stored.length + fileState.quotaCharges.length, 0);
  } finally {
    restore();
  }
});

test("额度用完 → 429 QUOTA_EXCEEDED 原样透出，不存对象", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness({
      quotaError: new QuotaExceededError({ resource: "BLOB_UPLOAD_BYTES", used: 10, limit: 10, periodKey: "2026-11" }),
    });
    const response = await handlerFor(state)(jsonRequest({ sourceUrl: URL_A }));
    assert.equal(response.status, 429);
    const body = await response.json();
    assert.equal(body.code, "QUOTA_EXCEEDED");
    assert.equal(body.resource, "BLOB_UPLOAD_BYTES");
    assert.equal(state.stored.length, 0);
  } finally {
    restore();
  }
});

test("登记失败 → 删掉刚存的对象，503，占位放掉，同键可重试", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness({ createAssetFails: true });
    const response = await handlerFor(state)(jsonRequest({ sourceUrl: URL_A }));
    assert.equal(response.status, 503);
    assert.equal((await errorBody(response)).code, "SERVICE_UNAVAILABLE");
    assert.equal(state.stored.length, 1);
    assert.deepEqual(state.deleted, state.stored);
    assert.equal(state.claims.get(`${USER_ID}:key-1`)!.claimedAt.getTime(), 0);
  } finally {
    restore();
  }
});

test("图片坏了读不出来 → 415，不让机器一直重试；存下的对象删掉", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness({ damaged: true });
    const response = await handlerFor(state)(jsonRequest({ sourceUrl: URL_A }));
    assert.equal(response.status, 415);
    const error = (await response.json()) as { code: string; retryable: boolean };
    assert.equal(error.code, "VALIDATION_FAILED");
    assert.equal(error.retryable, false);
    assert.deepEqual(state.deleted, state.stored);
  } finally {
    restore();
  }
});

test("存储未配置 → 503 STORAGE_UNAVAILABLE，不扣额度", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness({ storageUnconfigured: true });
    const response = await handlerFor(state)(jsonRequest({ sourceUrl: URL_A }));
    assert.equal(response.status, 503);
    assert.equal((await errorBody(response)).code, "STORAGE_UNAVAILABLE");
    assert.equal(state.quotaCharges.length, 0);
  } finally {
    restore();
  }
});

test("重放：同键同链接返回同一条资产 200 replayed:true，不再下载 / 存储 / 扣额度 / 计限流", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness();
    const handler = handlerFor(state);
    const first = machineAssetUploadResponseSchema.parse(await (await handler(jsonRequest({ sourceUrl: URL_A }))).json());
    // 规范化后同一个链接（主机名大小写、#片段）也算同一份请求
    const replay = await handler(jsonRequest({ sourceUrl: URL_A.replace("img.example.com", "IMG.example.com") + "#x" }));
    assert.equal(replay.status, 200);
    const body = machineAssetUploadResponseSchema.parse(await replay.json());
    assert.equal(body.assetId, first.assetId);
    assert.equal(body.replayed, true);
    assert.equal(state.fetched.length, 1);
    assert.equal(state.stored.length, 1);
    assert.equal(state.quotaCharges.length, 1);
    assert.equal(state.rateBumps, 1);
  } finally {
    restore();
  }
});

test("同键不同内容 → 409 IDEMPOTENCY_CONFLICT", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness();
    const handler = handlerFor(state);
    assert.equal((await handler(jsonRequest({ sourceUrl: URL_A }))).status, 201);
    const response = await handler(jsonRequest({ sourceUrl: "https://img.example.com/other.png" }));
    assert.equal(response.status, 409);
    assert.equal((await errorBody(response)).code, "IDEMPOTENCY_CONFLICT");
    const fileResponse = await handler(fileRequest(PNG, "image/png"));
    assert.equal(fileResponse.status, 409);
    assert.equal(state.fetched.length, 1);
  } finally {
    restore();
  }
});

test("进行中的占位 → 409 REQUEST_IN_PROGRESS；过期占位可接手", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness();
    state.claims.set(`${USER_ID}:key-1`, {
      id: `${USER_ID}:key-1`,
      userId: USER_ID,
      idempotencyKey: "key-1",
      requestHash: "will-be-replaced",
      assetId: null,
      claimedAt: new Date(state.clock.now - 1000),
    });
    // 先用同一个请求算出哈希：插一条同哈希的占位
    const probe = harness();
    await handlerFor(probe)(jsonRequest({ sourceUrl: URL_A }));
    state.claims.get(`${USER_ID}:key-1`)!.requestHash = probe.claims.get(`${USER_ID}:key-1`)!.requestHash;

    const handler = handlerFor(state);
    const busy = await handler(jsonRequest({ sourceUrl: URL_A }));
    assert.equal(busy.status, 409);
    assert.equal((await errorBody(busy)).code, "REQUEST_IN_PROGRESS");
    assert.equal(state.fetched.length, 0);

    state.clock.now += MACHINE_ASSET_CLAIM_STALE_MS + 1;
    const taken = await handler(jsonRequest({ sourceUrl: URL_A }));
    assert.equal(taken.status, 201);
    assert.equal(state.fetched.length, 1);
  } finally {
    restore();
  }
});

test("并发同键：两个请求收敛到同一条资产，只下载 / 存储一次", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const originalFetch = state.deps.fetchSource;
    state.deps.fetchSource = async (url, max) => {
      await gate;
      return originalFetch(url, max);
    };
    const handler = handlerFor(state);
    const first = handler(jsonRequest({ sourceUrl: URL_A }));
    await new Promise((resolve) => setImmediate(resolve));
    const second = await handler(jsonRequest({ sourceUrl: URL_A }));
    assert.equal(second.status, 409, "第一个还在下载时，第二个看到进行中");
    release();
    const firstResponse = await first;
    assert.equal(firstResponse.status, 201);
    const third = await handler(jsonRequest({ sourceUrl: URL_A }));
    assert.equal(third.status, 200);
    assert.equal(state.stored.length, 1);
    assert.equal(state.assets.length, 1);
  } finally {
    restore();
  }
});

test("演示账号 / 停用账号 / 绑定账号不存在 → 403，什么都不做", async () => {
  const restore = withMachineEnv();
  try {
    for (const user of [{ email: "demo@aivora.app" }, { disabledAt: new Date() }, null]) {
      const state = harness({ user });
      const response = await handlerFor(state)(jsonRequest({ sourceUrl: URL_A }));
      assert.equal(response.status, 403);
      assert.equal((await errorBody(response)).code, "FORBIDDEN");
      assert.equal(state.claims.size + state.fetched.length + state.stored.length, 0);
    }
  } finally {
    restore();
  }
});

test("限流：每小时新上传超上限 → 429 RATE_LIMITED，不下载", async () => {
  const restore = withMachineEnv();
  try {
    const state = harness({ rateLimitAfter: 1 });
    const handler = handlerFor(state);
    assert.equal((await handler(jsonRequest({ sourceUrl: URL_A }, { key: "a" }))).status, 201);
    const limited = await handler(jsonRequest({ sourceUrl: "https://img.example.com/b.png" }, { key: "b" }));
    assert.equal(limited.status, 429);
    assert.equal((await errorBody(limited)).code, "RATE_LIMITED");
    assert.equal(state.fetched.length, 1);
    // 重放不计限流
    assert.equal((await handler(jsonRequest({ sourceUrl: URL_A }, { key: "a" }))).status, 200);
  } finally {
    restore();
  }
});

test("下载错误映射：地址被拒 400、超时 / 连不上可重试，消息里都不带链接", async () => {
  const restore = withMachineEnv();
  try {
    const cases: Array<[PublicFetchError, number, string]> = [
      [new PublicFetchError("blocked_address"), 400, "VALIDATION_FAILED"],
      [new PublicFetchError("too_many_redirects"), 422, "VALIDATION_FAILED"],
      [new PublicFetchError("bad_status", 404), 422, "VALIDATION_FAILED"],
      [new PublicFetchError("bad_status", 503), 502, "PROVIDER_ERROR"],
      [new PublicFetchError("timeout"), 504, "PROVIDER_TIMEOUT"],
      [new PublicFetchError("unreachable"), 502, "PROVIDER_ERROR"],
    ];
    for (const [error, status, code] of cases) {
      const state = harness({ fetchError: error });
      const response = await handlerFor(state)(jsonRequest({ sourceUrl: URL_A }));
      assert.equal(response.status, status, error.kind);
      const text = await response.text();
      const body = JSON.parse(text);
      assert.equal(body.code, code);
      assert.doesNotMatch(text, /img\.example\.com|secret-query|https?:/);
      if (error.kind === "blocked_address") assert.match(body.error, /链接指向的地址不允许访问/);
      assert.equal(state.stored.length, 0);
    }
    // 静态校验不过的链接（内网 IP 字面量）在占位之前就拒绝，不调下载
    const state = harness();
    const response = await handlerFor(state)(jsonRequest({ sourceUrl: "https://169.254.169.254/latest/meta-data" }));
    assert.equal(response.status, 400);
    assert.doesNotMatch(await response.text(), /169\.254/);
    assert.equal(state.fetched.length + state.claims.size, 0);
    const http = await handlerFor(state)(jsonRequest({ sourceUrl: "http://img.example.com/a.png" }));
    assert.equal(http.status, 400);
  } finally {
    restore();
  }
});

test("迁移只建表与索引，不加外键、不动既有表", () => {
  const sql = readFileSync("prisma/migrations/20261130130000_machine_asset_upload/migration.sql", "utf8");
  assert.match(sql, /CREATE TABLE "MachineAssetUpload"/);
  assert.match(sql, /CREATE UNIQUE INDEX "MachineAssetUpload_userId_idempotencyKey_key"/);
  assert.doesNotMatch(sql, /FOREIGN KEY|DROP|ALTER TABLE/i);
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const model = schema.slice(schema.indexOf("model MachineAssetUpload {"));
  assert.doesNotMatch(model.slice(0, model.indexOf("}")), /@relation/);
});

test("中间件只放行精确路径，鉴权在路由内", () => {
  const middleware = readFileSync("src/middleware.ts", "utf8");
  assert.match(middleware, /"\/api\/machine\/assets",/);
  const route = readFileSync("src/app/api/machine/assets/route.ts", "utf8");
  const auth = route.indexOf("dependencies.authenticate(req)");
  assert.ok(auth > 0);
  assert.ok(auth < route.indexOf("req.json()") && auth < route.indexOf("req.formData()"));
});
