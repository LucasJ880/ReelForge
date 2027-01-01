import type { RoundContext } from "@/lib/create/round-request";

/**
 * 创作页打开时，上一轮没走完的故事板要不要自动带回表单（2026-11-17）。
 *
 * 背景：恢复请求要先跟供应商对账，可能几十秒后才回来。原来只看「用户动没动过」一个记号，回来就把那一轮的
 * 商品图、描述、时长整个填回表单——11-17 线上实测两次把刚填的内容换掉，其中一次带回来的还是一天前失败的一轮。
 *
 * 规矩：
 * - 那一轮已取消、或者页面上已经有新做的故事板 → 什么都不做；用户说过「不用了」的那一轮也不再提，
 *   除非他又点「回创作页继续」明确回来找它；
 * - 表单里就是那一轮当初提交的内容（刷新之后草稿先回来了）→ 直接接上，不管它是不是失败了、从哪个入口来的；
 * - 用户是从成品库点名过来接着做它的（resume=…）→ 直接带回来，失败的那一轮也一样；只有表单里还有会丢的东西
 *   （刚写的、没写成脚本的草稿）才先问一句。同时做两件商品时，草稿里多半是另一轮的内容，那一轮自己在成品库里，不算会丢；
 * - 带着素材进来的页面（再做一条、商品档案、机器任务）是要开始新的一条 → 别的旧故事板一概不提；
 * - 表单还是空的，而且那一轮还在进行中（出画面 / 等确认 / 已确认没出片）→ 直接带回来（刷新后不能丢，0805 的教训）；
 * - 其余（表单已经有别的内容，或那一轮早就失败了）→ 不动表单，只给一条提示让用户自己选。
 *
 * 纯函数，客户端与测试共用，不引任何服务端模块。
 */
export type StoryboardResumeDecision = "ignore" | "apply" | "offer";

export function decideStoryboardResume(input: {
  /// 那一轮故事板的状态（StoryboardRunView.status）
  runStatus: string;
  /// 用户动过任何输入，或表单里已经有内容 / 正在上传
  formTouched: boolean;
  /// 表单里是接回来的草稿，没再动过，而且它已经写成了一轮故事板：换掉也找得回来
  formStored: boolean;
  /// 表单里现在就是那一轮当初提交的描述和照片
  sameContent: boolean;
  /// 带着素材进来的页面
  prefilled: boolean;
  /// 带着 ?resume=… 过来
  resumeRequested: boolean;
  /// 用户在这台设备上对这一轮点过「不用了」/ 退出过
  dismissed: boolean;
  /// 页面上已经有一轮故事板（请求还没回来，用户已经新做了一轮）
  storyboardOnPage: boolean;
}): StoryboardResumeDecision {
  if (input.runStatus === "CANCELLED" || input.storyboardOnPage) return "ignore";
  /// 说过「不用了」的那一轮不再提；但用户又点「回创作页继续」明确回来找它，就照常处理
  if (input.dismissed && !input.resumeRequested) return "ignore";
  if (input.sameContent) return "apply";
  if (input.resumeRequested) return input.formTouched && !input.formStored ? "offer" : "apply";
  if (input.prefilled) return "ignore";
  return input.formTouched || input.runStatus === "FAILED" ? "offer" : "apply";
}

/**
 * 网址里点名的那一轮只接一次：接回来之后把它从网址里拿掉。留着的话，商家在这页又做了另一条，
 * 一刷新回来的却是当初点进来的那一轮。网址里本来就没有 → null。
 */
export function addressWithoutResume(href: string): string | null {
  const address = new URL(href);
  if (!address.searchParams.has("resume")) return null;
  address.searchParams.delete("resume");
  return address.href;
}

/** 表单里的描述和照片，是不是就是那一轮当初提交的。 */
export function formMatchesRound(form: { prompt: string; photoIds: readonly string[] }, context: RoundContext): boolean {
  return (
    form.photoIds.length > 0
    && form.prompt.trim() === context.prompt.trim()
    && form.photoIds.join() === context.sourceAssets.map((asset) => asset.id).join()
  );
}
