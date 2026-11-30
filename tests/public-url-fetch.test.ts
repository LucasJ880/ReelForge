import assert from "node:assert/strict";
import test from "node:test";
import {
  PublicFetchError,
  classifyIpAddress,
  fetchPublicUrl,
  normalizePublicUrl,
  pinnedLookup,
  validatePublicUrl,
  type ResolvedAddress,
  type TransportRequest,
  type TransportResponse,
} from "../src/lib/upload/public-url-fetch";

const PUBLIC_V4 = "93.184.216.34";
const PUBLIC_V6 = "2606:2800:220:1:248:1893:25c8:1946";

test("地址分类：表驱动", () => {
  const table: Array<[string, "public" | "non_public" | "invalid"]> = [
    [PUBLIC_V4, "public"],
    ["8.8.8.8", "public"],
    ["1.1.1.1", "public"],
    ["0.0.0.0", "non_public"],
    ["0.1.2.3", "non_public"],
    ["10.0.0.1", "non_public"],
    ["10.255.255.255", "non_public"],
    ["100.64.0.1", "non_public"],
    ["100.127.255.255", "non_public"],
    ["100.128.0.1", "public"],
    ["127.0.0.1", "non_public"],
    ["127.255.0.9", "non_public"],
    ["169.254.169.254", "non_public"],
    ["169.254.0.1", "non_public"],
    ["172.15.255.255", "public"],
    ["172.16.0.1", "non_public"],
    ["172.31.255.255", "non_public"],
    ["172.32.0.1", "public"],
    ["192.0.0.8", "non_public"],
    ["192.0.2.10", "non_public"],
    ["192.168.1.1", "non_public"],
    ["198.18.0.1", "non_public"],
    ["198.19.255.255", "non_public"],
    ["198.20.0.1", "public"],
    ["198.51.100.7", "non_public"],
    ["203.0.113.9", "non_public"],
    ["224.0.0.1", "non_public"],
    ["239.255.255.250", "non_public"],
    ["240.0.0.1", "non_public"],
    ["255.255.255.255", "non_public"],
    [PUBLIC_V6, "public"],
    ["2001:4860:4860::8888", "public"],
    ["[2001:4860:4860::8888]", "public"],
    ["::", "non_public"],
    ["::1", "non_public"],
    ["fc00::1", "non_public"],
    ["fd12:3456::1", "non_public"],
    ["fe80::1", "non_public"],
    ["fe80::1%eth0", "non_public"],
    ["febf::1", "non_public"],
    ["ff02::1", "non_public"],
    ["2001:db8::1", "non_public"],
    ["2001:0db8:85a3::8a2e:370:7334", "non_public"],
    ["::ffff:127.0.0.1", "non_public"],
    ["::ffff:7f00:1", "non_public"],
    ["::ffff:169.254.169.254", "non_public"],
    ["::ffff:8.8.8.8", "public"],
    ["::127.0.0.1", "non_public"],
    ["64:ff9b::10.0.0.1", "non_public"],
    ["64:ff9b::a9fe:a9fe", "non_public"],
    ["64:ff9b::8.8.8.8", "public"],
    ["64:ff9b:1::1", "non_public"],
    ["2002:0a00:0001::1", "non_public"],
    ["2002:0808:0808::1", "public"],
    // Teredo：客户端 IPv4 取反存放；这里客户端是 192.168.1.1（取反 3f57:fefe）
    ["2001:0:4136:e378:8000:63bf:3f57:fefe", "non_public"],
    ["100::1", "non_public"],
    ["not-an-ip", "invalid"],
    ["999.1.1.1", "invalid"],
    ["1:2:3", "invalid"],
    ["", "invalid"],
  ];
  for (const [input, expected] of table) {
    assert.equal(classifyIpAddress(input), expected, input);
  }
});

test("链接静态校验：只收 https、默认端口、无账号密码、公网主机", () => {
  const rejected: Array<[string, "invalid_url" | "blocked_address"]> = [
    ["http://example.com/a.png", "invalid_url"],
    ["ftp://example.com/a.png", "invalid_url"],
    ["file:///etc/passwd", "invalid_url"],
    ["https://example.com:8443/a.png", "invalid_url"],
    ["https://user:pass@example.com/a.png", "invalid_url"],
    ["https://user@example.com/a.png", "invalid_url"],
    ["not a url", "invalid_url"],
    ["https://localhost/a.png", "blocked_address"],
    ["https://LOCALHOST./a.png", "blocked_address"],
    ["https://foo.localhost/a.png", "blocked_address"],
    ["https://printer.local/a.png", "blocked_address"],
    ["https://metadata.google.internal/computeMetadata/v1/", "blocked_address"],
    ["https://intranet/a.png", "blocked_address"],
    ["https://127.0.0.1/a.png", "blocked_address"],
    ["https://2130706433/a.png", "blocked_address"],
    ["https://0x7f.1/a.png", "blocked_address"],
    ["https://169.254.169.254/latest/meta-data", "blocked_address"],
    ["https://[::1]/a.png", "blocked_address"],
    ["https://[::ffff:10.0.0.1]/a.png", "blocked_address"],
  ];
  for (const [input, kind] of rejected) {
    assert.throws(
      () => validatePublicUrl(input),
      (error: unknown) => error instanceof PublicFetchError && error.kind === kind,
      input,
    );
  }
  assert.equal(validatePublicUrl("https://example.com:443/a.png").url.port, "");
  assert.equal(validatePublicUrl(`https://${PUBLIC_V4}/a.png`).ipLiteral, PUBLIC_V4);
  assert.equal(normalizePublicUrl("https://EXAMPLE.com/a b.png#frag"), "https://example.com/a%20b.png");
});

interface ScriptedResponse {
  status: number;
  headers?: Record<string, string>;
  chunks?: Uint8Array[];
  /** 读完这些块之后一直挂着，直到被 destroy。 */
  hang?: boolean;
}

function fakeNetwork(options: {
  dns: Record<string, string[]>;
  responses: Record<string, ScriptedResponse>;
}) {
  const requests: TransportRequest[] = [];
  const resolved: string[] = [];
  let destroyed = 0;
  let chunksServed = 0;
  const resolve = async (hostname: string): Promise<ResolvedAddress[]> => {
    resolved.push(hostname);
    const answers = options.dns[hostname];
    if (!answers) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return answers.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  };
  const transport = async (request: TransportRequest): Promise<TransportResponse> => {
    requests.push(request);
    const scripted = options.responses[request.url.href];
    if (!scripted) throw new Error("ECONNREFUSED");
    let isDestroyed = false;
    let wake: (() => void) | null = null;
    async function* body() {
      for (const chunk of scripted.chunks ?? []) {
        if (isDestroyed) throw new Error("destroyed");
        chunksServed += 1;
        yield chunk;
      }
      if (scripted.hang) {
        await new Promise<void>((resolveWait) => {
          wake = resolveWait;
        });
        throw new Error("aborted");
      }
    }
    return {
      status: scripted.status,
      headers: scripted.headers ?? {},
      body: body(),
      destroy: () => {
        if (!isDestroyed) destroyed += 1;
        isDestroyed = true;
        wake?.();
      },
    };
  };
  return {
    deps: { resolve, transport },
    requests,
    resolved,
    get destroyed() {
      return destroyed;
    },
    get chunksServed() {
      return chunksServed;
    },
  };
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

async function expectFetchError(promise: Promise<unknown>, kind: string): Promise<PublicFetchError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof PublicFetchError, `expected PublicFetchError, got ${String(error)}`);
    assert.equal(error.kind, kind);
    return error;
  }
  assert.fail(`expected ${kind}`);
}

test("下载：正常返回字节，连接钉在验过的地址上，Host / SNI 用原主机名，只发 GET 头", async () => {
  const net = fakeNetwork({
    dns: { "img.example.com": [PUBLIC_V4, PUBLIC_V6] },
    responses: { "https://img.example.com/p.png?x=1": { status: 200, chunks: [PNG] } },
  });
  const result = await fetchPublicUrl("https://img.example.com/p.png?x=1", { maxBytes: 1024, deps: net.deps });
  assert.deepEqual([...result.bytes], [...PNG]);
  assert.equal(net.requests.length, 1);
  const sent = net.requests[0]!;
  assert.equal(sent.address, PUBLIC_V4);
  assert.equal(sent.family, 4);
  assert.equal(sent.hostname, "img.example.com");
  assert.equal(sent.url.href, "https://img.example.com/p.png?x=1");
  assert.deepEqual(Object.keys(sent.headers).sort(), ["accept", "accept-encoding", "user-agent"]);
  assert.doesNotMatch(sent.headers["user-agent"]!, /aivora|reelforge|@|http/i);
});

test("下载：DNS 答案里混一个私网地址就整条拒绝，不发请求", async () => {
  const net = fakeNetwork({
    dns: { "rebind.example.com": [PUBLIC_V4, "10.0.0.5", PUBLIC_V6] },
    responses: { "https://rebind.example.com/p.png": { status: 200, chunks: [PNG] } },
  });
  await expectFetchError(
    fetchPublicUrl("https://rebind.example.com/p.png", { maxBytes: 1024, deps: net.deps }),
    "blocked_address",
  );
  assert.equal(net.requests.length, 0);
});

test("下载：只解析出元数据地址 / IPv4 映射回环也拒绝", async () => {
  for (const address of ["169.254.169.254", "::ffff:127.0.0.1", "fd00::1"]) {
    const net = fakeNetwork({
      dns: { "evil.example.com": [address] },
      responses: { "https://evil.example.com/p.png": { status: 200, chunks: [PNG] } },
    });
    await expectFetchError(
      fetchPublicUrl("https://evil.example.com/p.png", { maxBytes: 1024, deps: net.deps }),
      "blocked_address",
    );
    assert.equal(net.requests.length, 0, address);
  }
});

test("下载：跳转到私网主机被拒，跳转目标同样重新解析与校验", async () => {
  const net = fakeNetwork({
    dns: { "a.example.com": [PUBLIC_V4], "inner.example.com": ["192.168.0.10"] },
    responses: {
      "https://a.example.com/p.png": { status: 302, headers: { location: "https://inner.example.com/p.png" } },
      "https://inner.example.com/p.png": { status: 200, chunks: [PNG] },
    },
  });
  await expectFetchError(
    fetchPublicUrl("https://a.example.com/p.png", { maxBytes: 1024, deps: net.deps }),
    "blocked_address",
  );
  assert.deepEqual(net.resolved, ["a.example.com", "inner.example.com"]);
  assert.equal(net.requests.length, 1);
});

test("下载：跳转到 IP 字面量元数据地址 / http / 其他端口被拒", async () => {
  const cases: Array<[string, string]> = [
    ["https://169.254.169.254/latest", "blocked_address"],
    ["http://b.example.com/p.png", "invalid_url"],
    ["https://b.example.com:444/p.png", "invalid_url"],
  ];
  for (const [location, kind] of cases) {
    const net = fakeNetwork({
      dns: { "a.example.com": [PUBLIC_V4], "b.example.com": [PUBLIC_V4] },
      responses: { "https://a.example.com/p.png": { status: 301, headers: { location } } },
    });
    await expectFetchError(fetchPublicUrl("https://a.example.com/p.png", { maxBytes: 1024, deps: net.deps }), kind);
  }
});

test("下载：相对跳转可以跟，最多 3 跳，第 4 跳拒绝", async () => {
  const ok = fakeNetwork({
    dns: { "a.example.com": [PUBLIC_V4] },
    responses: {
      "https://a.example.com/0": { status: 302, headers: { location: "/1" } },
      "https://a.example.com/1": { status: 307, headers: { location: "/2" } },
      "https://a.example.com/2": { status: 308, headers: { location: "/3" } },
      "https://a.example.com/3": { status: 200, chunks: [PNG] },
    },
  });
  const result = await fetchPublicUrl("https://a.example.com/0", { maxBytes: 1024, deps: ok.deps });
  assert.equal(result.redirects, 3);

  const tooMany = fakeNetwork({
    dns: { "a.example.com": [PUBLIC_V4] },
    responses: {
      "https://a.example.com/0": { status: 302, headers: { location: "/1" } },
      "https://a.example.com/1": { status: 302, headers: { location: "/2" } },
      "https://a.example.com/2": { status: 302, headers: { location: "/3" } },
      "https://a.example.com/3": { status: 302, headers: { location: "/4" } },
      "https://a.example.com/4": { status: 200, chunks: [PNG] },
    },
  });
  await expectFetchError(
    fetchPublicUrl("https://a.example.com/0", { maxBytes: 1024, deps: tooMany.deps }),
    "too_many_redirects",
  );
  assert.equal(tooMany.requests.length, 4);
});

test("下载：Content-Length 超上限不读；边读边数，超了立刻中止", async () => {
  const declared = fakeNetwork({
    dns: { "a.example.com": [PUBLIC_V4] },
    responses: { "https://a.example.com/big": { status: 200, headers: { "content-length": "5000" }, chunks: [PNG] } },
  });
  await expectFetchError(fetchPublicUrl("https://a.example.com/big", { maxBytes: 1000, deps: declared.deps }), "too_large");
  assert.equal(declared.chunksServed, 0);
  assert.equal(declared.destroyed, 1);

  const chunk = new Uint8Array(400);
  const streamed = fakeNetwork({
    dns: { "a.example.com": [PUBLIC_V4] },
    responses: {
      "https://a.example.com/stream": { status: 200, chunks: [chunk, chunk, chunk, chunk, chunk, chunk, chunk, chunk] },
    },
  });
  await expectFetchError(fetchPublicUrl("https://a.example.com/stream", { maxBytes: 1000, deps: streamed.deps }), "too_large");
  assert.equal(streamed.chunksServed, 3, "第 3 块越过上限就停，不再往下读");
  assert.ok(streamed.destroyed >= 1);
});

test("下载：超时中止连接", async () => {
  const net = fakeNetwork({
    dns: { "a.example.com": [PUBLIC_V4] },
    responses: { "https://a.example.com/slow": { status: 200, chunks: [PNG], hang: true } },
  });
  await expectFetchError(
    fetchPublicUrl("https://a.example.com/slow", { maxBytes: 1024, timeoutMs: 30, deps: net.deps }),
    "timeout",
  );
  assert.ok(net.destroyed >= 1);
});

test("下载：上游非 2xx → bad_status 带状态码；DNS 失败 / 连接失败 → unreachable", async () => {
  const net = fakeNetwork({
    dns: { "a.example.com": [PUBLIC_V4] },
    responses: { "https://a.example.com/missing": { status: 404 } },
  });
  const error = await expectFetchError(
    fetchPublicUrl("https://a.example.com/missing", { maxBytes: 1024, deps: net.deps }),
    "bad_status",
  );
  assert.equal(error.upstreamStatus, 404);
  await expectFetchError(fetchPublicUrl("https://nowhere.example.com/x", { maxBytes: 1024, deps: net.deps }), "unreachable");
  await expectFetchError(fetchPublicUrl("https://a.example.com/refused", { maxBytes: 1024, deps: net.deps }), "unreachable");
});

test("错误消息里不带链接、主机名或解析出的地址", async () => {
  const net = fakeNetwork({
    dns: { "secret-host.example.com": ["10.1.2.3"] },
    responses: {},
  });
  const error = await expectFetchError(
    fetchPublicUrl("https://secret-host.example.com/token=abc", { maxBytes: 1024, deps: net.deps }),
    "blocked_address",
  );
  assert.doesNotMatch(`${error.message} ${error.stack ?? ""}`, /secret-host|token=abc|10\.1\.2\.3/);
});

test("pinnedLookup：不管问哪个主机名，都只回验过的地址（含 all:true 形态）", async () => {
  const lookup = pinnedLookup(PUBLIC_V4, 4);
  const single = await new Promise<[unknown, unknown, unknown]>((resolve) => {
    lookup("attacker-rebind.example.com", {}, (error, address, family) => resolve([error, address, family]));
  });
  assert.deepEqual(single, [null, PUBLIC_V4, 4]);
  const all = await new Promise<[unknown, unknown]>((resolve) => {
    lookup("attacker-rebind.example.com", { all: true }, (error, addresses) => resolve([error, addresses]));
  });
  assert.deepEqual(all, [null, [{ address: PUBLIC_V4, family: 4 }]]);
});
