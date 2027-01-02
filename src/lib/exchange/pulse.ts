/**
 * 交易台脉搏（1025 · B1.1）：壳层的市场状态、导轨徽标与月度额度只看这一份。
 * 服务端由 exchange-readings 的 loadPulse() 产出；壳层首屏用服务端值，之后在页面可见时
 * 每 30 秒拉一次 GET /api/exchange/pulse，提交 / 取消 / 派发成功后主动刷新。
 *
 * 纯类型 + 浏览器事件，不引服务端模块：'use client' 组件可以安全 import。
 */

/** 计量档：trial（D5 试用）/ starter（入门版）/ studio（专业版）。 */
export type PulsePlan = "trial" | "starter" | "studio";

/** 一条片有了结果（id = 成品库行 id，at = 有结果的那一刻）。 */
export type FilmOutcomeNews = { id: string; title: string; at: string };

export type ExchangePulse = {
  /** 这份脉搏是哪个账号的：「看到哪儿了」按账号记在设备上，换账号登录不串。 */
  account: string;
  /** 真在生成的视频条数：供应商侧有活跃任务的视频（不含排队、暂停与图文帖）。 */
  generating: number;
  /** 已下单、还没开始生成的视频条数（不含暂停）。 */
  queued: number;
  /** 需要处理：近 7 天、未重试成功、在「看过了」之后的失败视频。 */
  needsAttention: number;
  /** 未归档的新询盘（金色徽标）。 */
  newLeads: number;
  /** 本月（UTC 自然月）视频派发用量与生效上限。 */
  quota: {
    used: number;
    limit: number;
    plan: PulsePlan;
    /** 这个月真的还能开拍几条：剩下的条数，和「新拍、重拍合起来还能拍几次」里小的那个 */
    canMake: number;
  };
  /**
   * 近 7 天里最新做好的一条、最新没做成的一条（没做成的不含点过「看过了」的）；没有就是 null。
   * 壳层据此提示商家（useReadyAnnouncement），不计入任何读数。
   */
  latestReady?: FilmOutcomeNews | null;
  latestFailed?: FilmOutcomeNews | null;
  /** 服务端读数时刻（ISO）。 */
  at: string;
};

export const PULSE_ENDPOINT = "/api/exchange/pulse";
export const PULSE_INTERVAL_MS = 30_000;
export const PULSE_REFRESH_EVENT = "aivora:pulse-refresh";

/**
 * 登录失效后去哪：带上当前页面，登录完回到原处；reason=expired 让登录页说明原因。
 * 纯函数（壳层的 usePulse 在脉搏接口回 401 时用它整页跳转）。
 */
export function sessionExpiredLoginUrl(pathname: string, search = ""): string {
  const from = pathname.startsWith("/") && !pathname.startsWith("//") ? `${pathname}${search}` : "/app/create";
  return `/login?from=${encodeURIComponent(from)}&reason=expired`;
}

/**
 * 让壳层马上重读脉搏：派发、取消这类动作成功后调一下。壳层不在时这是空操作。
 */
export function requestPulseRefresh(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(PULSE_REFRESH_EVENT));
}
