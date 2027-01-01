/**
 * 登录之后回到哪里：只认站内工作台的路径，别的一律回创作页。
 *
 * 地址栏里的 `from` 谁都能写。只看「以 / 开头、不以 // 开头」挡不住：浏览器把反斜杠当斜杠、
 * 把制表符和换行直接丢掉，`/\evil.example` 与 `/<tab>/evil.example` 照样跳到外站。
 * 所以交给浏览器自己的 URL 解析器，再看解析出来的是不是站内。客户端安全。
 */
export const DEFAULT_RETURN_PATH = "/app/create";

/// 只用来解析相对路径，不会访问
const BASE = "https://aivora.invalid";

export function safeReturnPath(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_RETURN_PATH;
  let url: URL;
  try {
    url = new URL(raw, BASE);
  } catch {
    return DEFAULT_RETURN_PATH;
  }
  const inWorkspace = url.pathname === "/app" || url.pathname.startsWith("/app/");
  return url.origin === BASE && inWorkspace ? `${url.pathname}${url.search}${url.hash}` : DEFAULT_RETURN_PATH;
}
