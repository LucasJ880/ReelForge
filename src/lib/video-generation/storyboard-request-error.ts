import type { CustomerErrorTextCode } from "@/i18n/error-copy";

/// 比 code 更细的那一层：reason 让界面说得更具体；改台词被拒时再指出是第几个镜头（从 1 数）的第几句（从 0 数）
interface StoryboardErrorDetails {
  reason?: CustomerErrorTextCode;
  shot?: number;
  line?: number;
}

/**
 * 故事板这条路上说得清楚的失败。code / reason 只能是 error-copy 里有的码——界面靠它们按自己的语言说话；
 * message 是中文原话，留给旧页面、机器任务的失败记录和日志。
 */
export class StoryboardRequestError extends Error {
  constructor(
    message: string,
    readonly code: CustomerErrorTextCode,
    readonly status = 400,
    readonly details: StoryboardErrorDetails = {},
  ) {
    super(message);
    this.name = "StoryboardRequestError";
  }
}
