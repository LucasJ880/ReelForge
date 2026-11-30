import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import type { IncomingHttpHeaders } from "node:http";
import { isIP, type LookupFunction } from "node:net";

/**
 * 从调用方给的公网链接下载文件，防 SSRF。和业务无关（不碰库、不碰存储），
 * DNS 与传输都可注入，测试不走真实网络。
 *
 * 规则：
 * - 只收 https、默认端口、不带账号密码、有主机名；IP 字面量必须是公网地址；
 *   localhost / *.local / *.internal / 单段主机名一律拒绝。
 * - 自己解析 DNS，解析出的地址只要有一个不是公网就拒绝；连接钉死在验过的那个地址上
 *   （自定义 lookup），SNI 与 Host 仍是原主机名，证书照常校验——防 DNS 重绑定。
 * - 不自动跟随跳转：手动跟，最多 3 跳，每一跳重新走完整校验。
 * - 边读边数字节，超上限立刻中止；Content-Length 已经超了就不读；总时长有上限。
 * - 只发 GET，不带 Cookie / 凭证，UA 是通用的、不含任何身份信息。
 * - 不信响应的 Content-Type：类型由调用方按文件签名判断。
 *
 * 错误只有一小组类型，消息里不放链接、解析出的地址或对方的响应体。
 */

export type PublicFetchErrorKind =
  | "invalid_url"
  | "blocked_address"
  | "too_large"
  | "timeout"
  | "bad_status"
  | "too_many_redirects"
  | "unreachable";

export class PublicFetchError extends Error {
  readonly kind: PublicFetchErrorKind;
  /** 只在 bad_status 时有：上游的 HTTP 状态码（不含响应体）。 */
  readonly upstreamStatus: number | null;

  constructor(kind: PublicFetchErrorKind, upstreamStatus: number | null = null) {
    super(`public fetch failed: ${kind}`);
    this.name = "PublicFetchError";
    this.kind = kind;
    this.upstreamStatus = upstreamStatus;
  }
}

// ---------------------------------------------------------------------------
// 地址分类（纯函数）
// ---------------------------------------------------------------------------

export type IpAddressClass = "public" | "non_public" | "invalid";

function parseIpv4(value: string): number[] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value);
  if (!match) return null;
  const octets = match.slice(1).map(Number);
  return octets.every((octet) => octet <= 255) ? octets : null;
}

/** 展开为 8 个 16 位段；末尾内嵌的 IPv4（::ffff:1.2.3.4）折成两段。不合法返回 null。 */
function parseIpv6(value: string): number[] | null {
  let text = value.toLowerCase();
  const embedded = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  if (embedded) {
    const octets = parseIpv4(embedded[2]);
    if (!octets) return null;
    text = `${embedded[1]}${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (![...head, ...tail].every((part) => /^[0-9a-f]{1,4}$/.test(part))) return null;
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  return [...head, ...Array<string>(missing).fill("0"), ...tail].map((part) => parseInt(part, 16));
}

function inV4(octets: number[], base: [number, number, number, number], prefix: number): boolean {
  const value = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
  const network = ((base[0] << 24) | (base[1] << 16) | (base[2] << 8) | base[3]) >>> 0;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (value & mask) === (network & mask);
}

const NON_PUBLIC_V4: Array<[[number, number, number, number], number]> = [
  [[0, 0, 0, 0], 8], // 「本网络」
  [[10, 0, 0, 0], 8], // 私网
  [[100, 64, 0, 0], 10], // 运营商级 NAT
  [[127, 0, 0, 0], 8], // 回环
  [[169, 254, 0, 0], 16], // 链路本地（含云厂商元数据 169.254.169.254）
  [[172, 16, 0, 0], 12], // 私网
  [[192, 0, 0, 0], 24], // IETF 协议分配
  [[192, 0, 2, 0], 24], // 文档 TEST-NET-1
  [[192, 88, 99, 0], 24], // 6to4 中继任播（已废弃）
  [[192, 168, 0, 0], 16], // 私网
  [[198, 18, 0, 0], 15], // 基准测试
  [[198, 51, 100, 0], 24], // 文档 TEST-NET-2
  [[203, 0, 113, 0], 24], // 文档 TEST-NET-3
  [[224, 0, 0, 0], 4], // 组播
  [[240, 0, 0, 0], 4], // 保留（含 255.255.255.255 广播）
];

function classifyV4(octets: number[]): IpAddressClass {
  return NON_PUBLIC_V4.some(([base, prefix]) => inV4(octets, base, prefix)) ? "non_public" : "public";
}

function v4FromHextets(high: number, low: number): number[] {
  return [high >> 8, high & 0xff, low >> 8, low & 0xff];
}

function classifyV6(h: number[]): IpAddressClass {
  // ::/96：未指定（::）、回环（::1）与已废弃的 IPv4 兼容地址，按内嵌 IPv4 判（:: 与 ::1 落在 0/8 → 非公网）
  if (h.slice(0, 6).every((part) => part === 0)) return classifyV4(v4FromHextets(h[6], h[7]));
  // ::ffff:a.b.c.d IPv4 映射
  if (h.slice(0, 5).every((part) => part === 0) && h[5] === 0xffff) {
    return classifyV4(v4FromHextets(h[6], h[7]));
  }
  // ::ffff:0:a.b.c.d（IPv4 转换地址，RFC 2765）
  if (h.slice(0, 4).every((part) => part === 0) && h[4] === 0xffff && h[5] === 0) {
    return classifyV4(v4FromHextets(h[6], h[7]));
  }
  // 64:ff9b::/96 NAT64：按内嵌 IPv4 判
  if (h[0] === 0x64 && h[1] === 0xff9b && h.slice(2, 6).every((part) => part === 0)) {
    return classifyV4(v4FromHextets(h[6], h[7]));
  }
  // 只有全局单播 2000::/3 可能是公网；fc00::/7、fe80::/10、ff00::/8、64:ff9b:1::/48、100::/64 等都在外面
  if ((h[0] & 0xe000) !== 0x2000) return "non_public";
  // 2001:db8::/32 文档地址
  if (h[0] === 0x2001 && h[1] === 0x0db8) return "non_public";
  // 2001::/32 Teredo：客户端 IPv4 取反存放在最后 32 位，服务器 IPv4 在第 3、4 段
  if (h[0] === 0x2001 && h[1] === 0) {
    const client = v4FromHextets(h[6] ^ 0xffff, h[7] ^ 0xffff);
    const server = v4FromHextets(h[2], h[3]);
    return classifyV4(client) === "public" && classifyV4(server) === "public" ? "public" : "non_public";
  }
  // 2002::/16 6to4：第 2、3 段是 IPv4
  if (h[0] === 0x2002) return classifyV4(v4FromHextets(h[1], h[2]));
  // 2001:10::/28 ORCHID、2001:20::/28 ORCHIDv2、2001:2::/48 基准测试：都不是可路由的公网目标
  if (h[0] === 0x2001 && (h[1] & 0xfff0) === 0x0010) return "non_public";
  if (h[0] === 0x2001 && (h[1] & 0xfff0) === 0x0020) return "non_public";
  if (h[0] === 0x2001 && h[1] === 0x0002 && h[2] === 0) return "non_public";
  return "public";
}

/**
 * 判一个 IP 字面量是不是公网地址。接受 `[v6]` 括号写法与 `%zone` 后缀（带 zone 的一律不是公网）。
 * 认不出的写法返回 invalid。
 */
export function classifyIpAddress(raw: string): IpAddressClass {
  let value = raw.trim();
  if (value.startsWith("[") && value.endsWith("]")) value = value.slice(1, -1);
  if (value.includes("%")) {
    return parseIpv6(value.slice(0, value.indexOf("%"))) ? "non_public" : "invalid";
  }
  const v4 = parseIpv4(value);
  if (v4) return classifyV4(v4);
  const v6 = value.includes(":") ? parseIpv6(value) : null;
  if (v6) return classifyV6(v6);
  return "invalid";
}

export function isPublicIpAddress(raw: string): boolean {
  return classifyIpAddress(raw) === "public";
}

// ---------------------------------------------------------------------------
// 链接的静态校验
// ---------------------------------------------------------------------------

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".localdomain", ".arpa"];

export interface ValidatedTarget {
  url: URL;
  /** 去掉方括号、去掉末尾点、小写的主机名。 */
  hostname: string;
  /** 主机名本身是 IP 字面量时就是它，否则为 null。 */
  ipLiteral: string | null;
}

/**
 * 链接本身的校验（不解析 DNS）。不合规的链接抛 invalid_url，指向非公网的 IP 字面量 /
 * 内网主机名抛 blocked_address。
 */
export function validatePublicUrl(raw: string | URL): ValidatedTarget {
  let url: URL;
  try {
    url = raw instanceof URL ? new URL(raw.href) : new URL(raw);
  } catch {
    throw new PublicFetchError("invalid_url");
  }
  if (url.protocol !== "https:") throw new PublicFetchError("invalid_url");
  // URL 会把 :443 规范成空串；其余端口一律不收
  if (url.port !== "") throw new PublicFetchError("invalid_url");
  if (url.username !== "" || url.password !== "") throw new PublicFetchError("invalid_url");
  let hostname = url.hostname.toLowerCase();
  if (hostname.startsWith("[") && hostname.endsWith("]")) hostname = hostname.slice(1, -1);
  hostname = hostname.replace(/\.+$/, "");
  if (!hostname) throw new PublicFetchError("invalid_url");
  url.hash = "";

  if (isIP(hostname) !== 0) {
    if (classifyIpAddress(hostname) !== "public") throw new PublicFetchError("blocked_address");
    return { url, hostname, ipLiteral: hostname };
  }
  if (
    hostname === "localhost" ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix)) ||
    !hostname.includes(".")
  ) {
    throw new PublicFetchError("blocked_address");
  }
  return { url, hostname, ipLiteral: null };
}

/** 幂等哈希用的规范写法：WHATWG 规范化后的 href，去掉 #片段。链接不合规时抛 PublicFetchError。 */
export function normalizePublicUrl(raw: string): string {
  return validatePublicUrl(raw).url.href;
}

// ---------------------------------------------------------------------------
// 下载
// ---------------------------------------------------------------------------

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export interface TransportRequest {
  url: URL;
  /** SNI / Host 用的原主机名。 */
  hostname: string;
  /** 已经验过的地址：连接必须钉在它上面。 */
  address: string;
  family: 4 | 6;
  headers: Record<string, string>;
  signal: AbortSignal;
}

export interface TransportResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: AsyncIterable<Uint8Array>;
  /** 中止并释放连接；可重复调用。 */
  destroy(): void;
}

export type PublicFetchTransport = (request: TransportRequest) => Promise<TransportResponse>;

export interface PublicFetchDependencies {
  resolve: (hostname: string) => Promise<ResolvedAddress[]>;
  transport: PublicFetchTransport;
}

export interface PublicFetchOptions {
  maxBytes: number;
  timeoutMs?: number;
  maxRedirects?: number;
  deps?: Partial<PublicFetchDependencies>;
}

export interface PublicFetchResult {
  bytes: Uint8Array;
  redirects: number;
}

export const PUBLIC_FETCH_DEFAULT_TIMEOUT_MS = 20_000;
export const PUBLIC_FETCH_MAX_REDIRECTS = 3;

/** 通用 UA：不带产品名、域名、联系方式。 */
export const PUBLIC_FETCH_USER_AGENT = "Mozilla/5.0 (compatible; media-fetch/1.0)";

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * 给 node:https 用的 lookup：不管问什么都只回已经验过的那一个地址。
 * Node 开着 autoSelectFamily 时会带 `all: true` 来问，要回数组。
 */
export function pinnedLookup(address: string, family: 4 | 6): LookupFunction {
  return ((_hostname: string, options: unknown, callback?: unknown) => {
    const cb = (typeof options === "function" ? options : callback) as (
      error: NodeJS.ErrnoException | null,
      address: string | Array<{ address: string; family: number }>,
      family?: number,
    ) => void;
    const wantsAll = typeof options === "object" && options !== null && (options as { all?: boolean }).all === true;
    if (wantsAll) cb(null, [{ address, family }]);
    else cb(null, address, family);
  }) as LookupFunction;
}

async function defaultResolve(hostname: string): Promise<ResolvedAddress[]> {
  const answers = await dnsLookup(hostname, { all: true, verbatim: true });
  return answers.map((answer) => ({ address: answer.address, family: answer.family === 6 ? 6 : 4 }));
}

/** 真实传输：node:https，连接钉在验过的地址上；证书照常校验，不走连接池、不走代理。 */
export const nodeHttpsTransport: PublicFetchTransport = (input) =>
  new Promise<TransportResponse>((resolve, reject) => {
    const req = httpsRequest(
      {
        method: "GET",
        protocol: "https:",
        host: input.hostname,
        port: 443,
        path: `${input.url.pathname}${input.url.search}`,
        headers: { ...input.headers, host: input.url.host },
        // IP 字面量不能当 SNI；主机名照常带上，证书按主机名校验
        servername: isIP(input.hostname) === 0 ? input.hostname : undefined,
        lookup: pinnedLookup(input.address, input.family),
        agent: false,
        signal: input.signal,
      },
      (res) => {
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: res,
          destroy: () => {
            res.destroy();
            req.destroy();
          },
        });
      },
    );
    req.on("error", reject);
    req.end();
  });

async function resolveTarget(
  target: ValidatedTarget,
  resolve: PublicFetchDependencies["resolve"],
): Promise<ResolvedAddress> {
  if (target.ipLiteral) {
    return { address: target.ipLiteral, family: isIP(target.ipLiteral) === 6 ? 6 : 4 };
  }
  let answers: ResolvedAddress[];
  try {
    answers = await resolve(target.hostname);
  } catch {
    throw new PublicFetchError("unreachable");
  }
  if (answers.length === 0) throw new PublicFetchError("unreachable");
  // 只要有一个不是公网就整条拒绝：不挑「好的那个」去连，免得给轮询 / 重绑定留口子
  if (answers.some((answer) => classifyIpAddress(answer.address) !== "public")) {
    throw new PublicFetchError("blocked_address");
  }
  return answers[0];
}

function contentLength(headers: IncomingHttpHeaders): number | null {
  const raw = headers["content-length"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === undefined || !/^\d+$/.test(value.trim())) return null;
  return Number(value.trim());
}

function locationHeader(headers: IncomingHttpHeaders): string | null {
  const raw = headers.location;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && value.trim() ? value.trim() : null;
}

/**
 * 下载一个公网 https 链接的内容。所有失败都抛 PublicFetchError。
 */
export async function fetchPublicUrl(
  rawUrl: string,
  options: PublicFetchOptions,
): Promise<PublicFetchResult> {
  const deps: PublicFetchDependencies = {
    resolve: options.deps?.resolve ?? defaultResolve,
    transport: options.deps?.transport ?? nodeHttpsTransport,
  };
  const maxRedirects = options.maxRedirects ?? PUBLIC_FETCH_MAX_REDIRECTS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? PUBLIC_FETCH_DEFAULT_TIMEOUT_MS);
  let current: TransportResponse | null = null;
  /// 超时：中止进行中的连接（传输层也收到 signal），并让卡住的 DNS / 读流立刻失败
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => {
      current?.destroy();
      reject(new PublicFetchError("timeout"));
    });
  });
  aborted.catch(() => undefined);
  const race = <T>(promise: Promise<T>): Promise<T> => Promise.race([promise, aborted]);

  const fail = (error: unknown): never => {
    if (error instanceof PublicFetchError) throw error;
    if (controller.signal.aborted) throw new PublicFetchError("timeout");
    throw new PublicFetchError("unreachable");
  };

  try {
    let target = validatePublicUrl(rawUrl);
    for (let hop = 0; ; hop += 1) {
      const pinned = await race(resolveTarget(target, deps.resolve));
      if (controller.signal.aborted) throw new PublicFetchError("timeout");
      current = await race(deps
        .transport({
          url: target.url,
          hostname: target.hostname,
          address: pinned.address,
          family: pinned.family,
          headers: {
            "user-agent": PUBLIC_FETCH_USER_AGENT,
            accept: "image/png,image/jpeg,image/webp,image/*;q=0.8,*/*;q=0.5",
            "accept-encoding": "identity",
          },
          signal: controller.signal,
        }))
        .catch(fail);
      const response: TransportResponse = current;

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = locationHeader(response.headers);
        response.destroy();
        current = null;
        if (!location) throw new PublicFetchError("bad_status", response.status);
        if (hop >= maxRedirects) throw new PublicFetchError("too_many_redirects");
        let next: URL;
        try {
          next = new URL(location, target.url);
        } catch {
          throw new PublicFetchError("invalid_url");
        }
        target = validatePublicUrl(next);
        continue;
      }
      if (response.status < 200 || response.status > 299) {
        response.destroy();
        current = null;
        throw new PublicFetchError("bad_status", response.status);
      }

      const declared = contentLength(response.headers);
      if (declared !== null && declared > options.maxBytes) {
        response.destroy();
        current = null;
        throw new PublicFetchError("too_large");
      }

      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        for await (const chunk of response.body) {
          total += chunk.byteLength;
          if (total > options.maxBytes) {
            response.destroy();
            throw new PublicFetchError("too_large");
          }
          chunks.push(chunk);
          if (controller.signal.aborted) throw new PublicFetchError("timeout");
        }
      } catch (error) {
        response.destroy();
        fail(error);
      }
      current = null;
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return { bytes, redirects: hop };
    }
  } catch (error) {
    current?.destroy();
    return fail(error);
  } finally {
    clearTimeout(timer);
  }
}
