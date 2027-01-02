const EVENT = "aivora:session-ended";

/**
 * 接口回了 401：登录在这一页开着的时候失效了。调它，壳层就在原地请人重新输一次密码，
 * 页面不换，表单里打过的字都还在；登录好之后让人再点一次刚才那颗按钮。壳层不在时是空操作。
 */
export function reportSessionEnded(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}

export function onSessionEnded(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
