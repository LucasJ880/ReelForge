import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test, { before } from "node:test";
import sharp from "sharp";

import { createUploadCompletePostHandler } from "../src/app/api/upload/blob/complete/route";
import { createUploadBlobPostHandler } from "../src/app/api/upload/blob/route";
import type { CreateOwnedMediaAssetInput, MediaAssetRecord } from "../src/lib/services/media-asset-service";
import { uploadMachineAssetWithDeps } from "../src/lib/services/machine-asset-upload-service";
import { QuotaExceededError } from "../src/lib/services/quota-service";

/**
 * 三条上传路径（浏览器直传登记、服务端中转、机器上传）：存下来、登记进库的都是去掉拍摄地点的那一份。
 * 存储与库是内存里的替身，图是真的 JPEG。
 */

const USER = "user-1";
const TICKET_PATH = "uploads/unified-input/fixed-id.jpg";
const CLEAN_PATH = "uploads/unified-input/fixed-id-clean.jpg";
const PLACE = "49 Maple Crescent";
const session = async () => ({ ok: true as const, session: { user: { id: USER } } as never });

let photo: Buffer;
let plain: Buffer;
before(async () => {
  const image = sharp({ create: { width: 40, height: 30, channels: 3, background: "#b0522a" } });
  plain = await image.clone().jpeg().toBuffer();
  photo = await image
    .withMetadata({ orientation: 6 })
    .withExifMerge({ IFD0: { Artist: PLACE }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "43/1 32/1 42/1" } })
    .jpeg()
    .toBuffer();
  assert.ok(photo.includes(PLACE));
});

/// 存下来的那一份：拍摄地点没了，而且像素已经转正（竖的 30×40），不再靠方向标记
const isClean = async (bytes: Uint8Array) => {
  const { orientation, width, height } = await sharp(bytes).metadata();
  return !Buffer.from(bytes).includes(PLACE) && orientation === undefined && width === 30 && height === 40;
};

/// 内存里的存储桶 + 资产表
function world(uploaded: Uint8Array) {
  const objects = new Map<string, Uint8Array>([[TICKET_PATH, uploaded]]);
  const assets: MediaAssetRecord[] = [];
  const charged: number[] = [];
  const url = (pathname: string) => `https://store.example.test/${pathname}`;
  const createAsset = async (input: CreateOwnedMediaAssetInput): Promise<MediaAssetRecord> => {
    if (assets.some((asset) => asset.storageKey === input.storageKey)) throw new Error("Unique constraint failed");
    const asset: MediaAssetRecord = {
      id: `asset-${assets.length + 1}`,
      userId: input.userId,
      workspaceId: null,
      storageKey: input.storageKey,
      url: input.url,
      mimeType: input.mimeType,
      byteSize: input.bytes.byteLength,
      sha256: createHash("sha256").update(input.bytes).digest("hex"),
      width: null,
      height: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    assets.push(asset);
    return asset;
  };
  return { objects, assets, charged, url, createAsset };
}

type World = ReturnType<typeof world>;
type CompleteDependencies = NonNullable<Parameters<typeof createUploadCompletePostHandler>[0]>;

function completeIn(state: World, overrides: CompleteDependencies = {}) {
  const handler = createUploadCompletePostHandler({
    requireAuth: session,
    verifyTicket: () => ({ userId: USER, pathname: TICKET_PATH, contentType: "image/jpeg", expiresAt: Infinity }),
    findExistingAsset: async ({ storageKey }) => state.assets.find((asset) => asset.storageKey === storageKey) ?? null,
    headObject: async (pathname) => {
      const bytes = state.objects.get(pathname);
      return bytes ? { url: state.url(pathname), size: bytes.byteLength } : null;
    },
    readObject: async (url) => state.objects.get(url.replace(state.url(""), ""))!,
    storeObject: async (pathname, bytes) => {
      state.objects.set(pathname, bytes);
      return { url: state.url(pathname) };
    },
    deleteObject: async (pathname) => void state.objects.delete(pathname),
    assertQuotaForSession: async (_session, _resource, amount) => void state.charged.push(amount ?? 1),
    createOwnedMediaAsset: state.createAsset,
    ...overrides,
  });
  return async () => {
    const response = await handler(
      new Request("http://localhost/api/upload/blob/complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ticket: "ticket" }),
      }) as never,
    );
    return { status: response.status, body: (await response.json()) as { asset?: { id: string; url: string }; code?: string; action?: string } };
  };
}

test("直传登记：存下来、登记、计额度的都是去掉拍摄地点的副本，原图删掉", async () => {
  const state = world(photo);
  const first = await completeIn(state)();
  assert.equal(first.status, 201);
  assert.equal(first.body.asset?.url, state.url(CLEAN_PATH));
  assert.deepEqual([...state.objects.keys()], [CLEAN_PATH]);
  const clean = state.objects.get(CLEAN_PATH)!;
  assert.ok(await isClean(clean));
  assert.deepEqual(state.charged, [clean.byteLength]);
  assert.equal(state.assets[0].sha256, createHash("sha256").update(clean).digest("hex"));
});

test("直传登记：没有元数据的图照旧，不多存一份、不删原图", async () => {
  const state = world(plain);
  const result = await completeIn(state)();
  assert.equal(result.body.asset?.url, state.url(TICKET_PATH));
  assert.deepEqual([...state.objects], [[TICKET_PATH, plain]]);
});

test("同一张票据再登记一次（原图已经删了）：还是那一条，不再计额度", async () => {
  const state = world(photo);
  const complete = completeIn(state);
  const [first, again] = [await complete(), await complete()];
  assert.deepEqual([again.status, again.body.asset?.id], [201, first.body.asset?.id]);
  assert.equal(state.assets.length, 1);
  assert.equal(state.charged.length, 1);
});

test("两个请求同时登记：另一个先登记完并删了原图，这一个也拿到同一条，不说「没传完」", async () => {
  const state = world(photo);
  let other: Promise<unknown> | undefined;
  const late = completeIn(state, {
    headObject: async () => {
      other ??= completeIn(state)();
      await other;
      return null;
    },
  });
  const result = await late();
  assert.deepEqual([result.status, result.body.asset?.id], [201, "asset-1"]);
  assert.equal(state.assets.length, 1);
});

test("上一次存完副本就断了：再登记一次照常完成", async () => {
  const state = world(photo);
  state.objects.set(CLEAN_PATH, Buffer.from("half written"));
  assert.equal((await completeIn(state)()).status, 201);
  assert.ok(await isClean(state.objects.get(CLEAN_PATH)!));
});

test("副本存不上：带着拍摄地点的原图不登记、也不留在存储里，不计额度，请商家再传一次", async (t) => {
  const logged = t.mock.method(console, "error", () => undefined);
  const state = world(photo);
  const failed = await completeIn(state, {
    storeObject: async () => {
      throw new Error("storage hiccup");
    },
  })();
  assert.equal(failed.status, 503);
  assert.deepEqual([state.assets.length, state.charged.length, logged.mock.callCount()], [0, 0, 1]);
  assert.equal(state.objects.size, 0, "the next try is a whole new upload");
  assert.deepEqual([failed.body.code, failed.body.action], ["STORAGE_UNAVAILABLE", "retry"]);
});

test("额度不够或登记失败：原图和副本都不留", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const overQuota = world(photo);
  const refused = await completeIn(overQuota, {
    assertQuotaForSession: async () => {
      throw new QuotaExceededError({ resource: "BLOB_UPLOAD_BYTES", used: 1, limit: 1, periodKey: "2027-01" });
    },
  })();
  assert.equal(refused.status, 429);
  assert.equal(overQuota.objects.size, 0);

  const databaseDown = world(photo);
  const failed = await completeIn(databaseDown, {
    createOwnedMediaAsset: async () => {
      throw new Error("db down");
    },
  })();
  assert.equal(failed.status, 503);
  assert.equal(databaseDown.objects.size, 0);
});

test("服务端中转：存的、登记的都是去掉拍摄地点的那一份；没有元数据的原样存", async () => {
  for (const source of [photo, plain]) {
    const state = world(new Uint8Array());
    let stored: Blob | undefined;
    const handler = createUploadBlobPostHandler({
      requireAuth: session,
      getStorageProvider: () =>
        ({
          isConfigured: () => true,
          uploadFile: async (_bucket: string, file: Blob, options: { contentType?: string }) => {
            stored = file;
            assert.equal(options.contentType, "image/jpeg");
            return { key: TICKET_PATH, url: state.url(TICKET_PATH) };
          },
        }) as never,
      assertQuotaForSession: async (_session, _resource, amount) => void state.charged.push(amount ?? 1),
      createOwnedMediaAsset: state.createAsset,
      randomUUID: () => "fixed-id",
    });
    const form = new FormData();
    form.set("file", new File([new Uint8Array(source)], "IMG_2041.jpg", { type: "image/jpeg" }));
    const response = await handler(new Request("http://localhost/api/upload/blob", { method: "POST", body: form }) as never);
    assert.equal(response.status, 201);
    const bytes = Buffer.from(await stored!.arrayBuffer());
    if (source === plain) assert.deepEqual(bytes, plain);
    else assert.ok(await isClean(bytes));
    assert.deepEqual(state.charged, [bytes.byteLength]);
    assert.equal(state.assets[0].sha256, createHash("sha256").update(bytes).digest("hex"));
  }
});

test("机器上传：存去掉拍摄地点的那一份；同键再传同一张原图仍算重放", async () => {
  const state = world(new Uint8Array());
  state.objects.clear();
  const claims = new Map<string, { id: string; userId: string; idempotencyKey: string; requestHash: string; assetId: string | null; claimedAt: Date }>();
  const upload = () =>
    uploadMachineAssetWithDeps(
      {
        store: {
          findUser: async (id) => ({ id, email: "owner@example.com", disabledAt: null, role: "CUSTOMER", userType: "BUSINESS" }),
          findClaim: async (_userId, key) => claims.get(key) ?? null,
          insertClaim: async (input) => {
            const row = { id: input.idempotencyKey, ...input, assetId: null, claimedAt: new Date() };
            claims.set(input.idempotencyKey, row);
            return row;
          },
          takeOverStaleClaim: async () => false,
          completeClaim: async (id, assetId) => void (claims.get(id)!.assetId = assetId),
          releaseClaim: async () => undefined,
          findAsset: async (_userId, assetId) => state.assets.find((asset) => asset.id === assetId) ?? null,
        },
        fetchSource: async () => assert.fail("no download for a direct file"),
        getStorageProvider: () => ({
          isConfigured: () => true,
          uploadBuffer: async (_bucket, bytes, { key }) => {
            state.objects.set(key, bytes);
            return { key, url: state.url(key) };
          },
          deleteObject: async () => undefined,
        }),
        assertQuota: async (_principal, _resource, amount) => void state.charged.push(amount ?? 1),
        createOwnedMediaAsset: state.createAsset,
        bumpRateLimit: async () => undefined,
        randomUUID: () => "machine-id",
        now: () => new Date(),
      },
      { userId: USER, idempotencyKey: "key-1", source: { kind: "file", bytes: photo, declaredType: "image/jpeg" } },
    );
  const first = await upload();
  assert.equal(first.response.replayed, false);
  const [stored] = [...state.objects.values()];
  assert.ok(await isClean(stored));
  assert.deepEqual(state.charged, [stored.byteLength]);
  const again = await upload();
  assert.deepEqual([again.response.replayed, again.response.assetId], [true, first.response.assetId]);
  assert.equal(state.objects.size, 1);
});
