import type { Locale } from "./config";

/**
 * 接口错误码 → 给客户看的话，每种界面语言一份。
 *
 * 服务端只负责给出 code（必要时再给 reason 细分）；句子由界面按自己的语言说。
 * 每句都要回答三件事里用得上的：发生了什么、有没有扣额度、现在做什么。加新码 = 每种语言各加一行。
 */
const zhCN = {
  AUTH_REQUIRED: "登录已失效，请重新登录后再试。",
  FORBIDDEN: "当前账号不能做这个操作。",
  DEMO_BLOCKED: "演示账号只能看，不能改。注册一个自己的账号就能用了。",
  VALIDATION_FAILED: "有内容不完整或格式不对，请检查后再试。",
  NOT_FOUND: "找不到这个内容了，请刷新页面。",
  RESOURCE_NOT_FOUND: "找不到这个内容了，请刷新页面。",
  INVALID_STATE: "状态刚刚变了，请刷新页面看最新情况。",
  STATE_CHANGED: "状态刚刚变了，请再试一次。",
  REQUEST_IN_PROGRESS: "这一次已经在处理了，不用再点。",
  IDEMPOTENCY_KEY_REQUIRED: "页面状态过期了，请刷新后再试。",
  IDEMPOTENCY_CONFLICT: "这次提交和刚才那次不一样，请刷新后再试。",
  RATE_LIMITED: "操作太频繁了，请过一会儿再试。",
  SIGN_IN_THROTTLED: "输错太多次了。请过 15 分钟再试，或者用「忘记密码」换个新密码，马上就能登录。",
  QUOTA_EXCEEDED: "这个月的视频条数用完了。",
  QUOTA_CHECK_UNAVAILABLE: "暂时查不到剩余条数，没有扣额度，请稍后再试。",
  STORAGE_UNAVAILABLE: "文件存储暂时不可用，请稍后再试。",
  SERVICE_UNAVAILABLE: "服务暂时繁忙，没有扣额度，请过几分钟再试。",
  UNAVAILABLE: "服务暂时繁忙，请过几分钟再试。",
  INTERNAL_ERROR: "这边出了点问题，没有完成。请再试一次；还不行就联系我们。",
  ASSET_MISSING: "有一张图片用不了了，请换一张。",
  DIRECTOR_SCRIPT_FAILED: "AI 导演这次没写成脚本，没有扣额度。请再试一次；连续不行就过几分钟再来。",
  STORYBOARD_NOT_APPROVED: "请先选定开场画面。",
  STORYBOARD_INCOMPLETE: "开场画面还没画好，请等一下。",
  STORYBOARD_LIMIT_REACHED: "这个月能写的脚本次数用完了，下个月自动恢复；急用请联系我们。",
  FRAME_FAILED: "这张画面没画成，可以重画一张。",
  LINE_TOO_LONG: "这句在这个镜头里说不完，请短一点。",
  LINE_TEXT_INVALID: "台词不能空着，也不能带双引号或换行。",
  STORYBOARD_CANCELLED: "这一轮已经取消了，请重新开始一轮。",
  STORYBOARD_IN_DISPATCH: "这一轮已经交去出片，不能再取消脚本了。请到成品库看这条片。",
  STORYBOARD_IN_BATCH: "这份脚本属于一批视频，不能单独取消。",
  TRIAL_DAILY_LIMIT: "试用账号今天合用的名额用完了，不算你的条数。请明天再试；急用请联系我们。",
  FRAME_TIMED_OUT: "这张画得太久，我们停掉了，没有扣额度。可以重画一张。",
  FRAME_CHECKING: "这张的进度还在核对，不用操作，有结果会自己更新。",
  FRAME_REGENERATION_LIMIT:
    "这张已经重画 3 次了，再画多半也不会更好。换张更清楚的商品照片，或者把描述写具体些，再开新的一轮。",
  BILLING_STATE_UNCONFIRMED: "这张没画成，也不能单独重画。请用另一张，或者重新开始一轮；没有扣额度。",
  SUBMISSION_ACK_UNKNOWN: "这条片有没有开始做，我们还在核对，不会重复扣额度。先不要再提交；急用请联系我们。",
  PROVIDER_ERROR: "这条片没做成，额度会退回。请再试一次。",
  PROVIDER_TIMEOUT: "这条片做得太久，我们停掉了，额度会退回。请再试一次。",
  QUALITY_BLOCKED: "描述还差一点内容，补上再提交就行。",
  EARLIER_ATTEMPT_UNCHECKED: "现在查不到上一次的结果，所以没有开始第二次，也没有扣额度。请过几分钟再试。",
  RESTITCH_FAILED: "这次没改成，成片保持原样，没有扣额度。请过几分钟再试。",
  STORYBOARD_ALREADY_USED: "这份脚本已经拿去出片了，请到成品库看那条片。想再做一条，就重新写一份脚本。",
  DISPATCH_INTERRUPTED: "这次没有提交成功，片子没有开始做。扣过的额度 20 分钟内会自动退回，到时再点一次就行。",
  FILM_NOT_ACCEPTED: "这条片没能开始做，额度会自动退回。它已经在成品库里，过几分钟打开它就能重试。",
  SCRIPT_RESTART_NEEDED: "这条片没能开始做，没有扣额度。请重新写一份脚本再试；还不行就联系我们。",
  PERSON_REFERENCE_NOT_SUPPORTED: "现在只照着商品照片拍，不收真人参考照。请去掉后再试。",
  NO_PRODUCT_PHOTO: "请先放至少一张商品实拍图。片子里的商品是照着你的图拍的。",
  DURATION_NOT_SUPPORTED: "现在只做 15 秒和 30 秒的片，请改一下时长。",
  STYLE_NOT_AVAILABLE: "这个风格已经下线，请换一个，或者用「自动匹配」。",
  DESCRIPTION_TOO_SHORT: "再多写几个字：这是什么、好在哪里。",
  NETWORK_ERROR: "网络断了一下，请检查后再试。",
  UPLOAD_FAILED: "没传上去，请检查网络后再试。",
  UPLOAD_STALLED: "上传卡住了，一直没有进展。请检查网络后再试。",
  FILE_TOO_LARGE: "文件太大了，请压缩后再传。",
  FILE_TYPE_NOT_SUPPORTED: "这种格式用不了，请换 JPG、PNG 或 WebP。",
  FILE_HEIC:
    "这是 iPhone 的 HEIC 照片，我们读不了。打开它截个图、传截图就行，或者导出成 JPG。以后想直接拍成 JPG：设置 → 相机 → 格式 → 兼容性最佳。",
  UPLOAD_QUOTA_EXCEEDED: "这个月的上传空间用完了。可以先用已经传好的图；要再传请联系我们。",
} as const;

export type CustomerErrorTextCode = keyof typeof zhCN;
type ErrorCopy = Record<CustomerErrorTextCode, string>;

const enUS: ErrorCopy = {
  AUTH_REQUIRED: "You've been signed out. Sign in again and retry.",
  FORBIDDEN: "This account can't do that.",
  DEMO_BLOCKED: "The demo account is for looking around only. Create your own account to do this.",
  VALIDATION_FAILED: "Something is missing or not quite right. Check your entries and try again.",
  NOT_FOUND: "We can't find that any more. Refresh the page.",
  RESOURCE_NOT_FOUND: "We can't find that any more. Refresh the page.",
  INVALID_STATE: "This just changed. Refresh the page to see where it stands.",
  STATE_CHANGED: "This just changed. Try once more.",
  REQUEST_IN_PROGRESS: "We're already working on this one. No need to press again.",
  IDEMPOTENCY_KEY_REQUIRED: "This page is out of date. Refresh it and try again.",
  IDEMPOTENCY_CONFLICT: "This doesn't match your last request. Refresh the page and try again.",
  RATE_LIMITED: "That's a lot of requests in a short time. Please wait a little and try again.",
  SIGN_IN_THROTTLED:
    "Too many tries. Wait 15 minutes, or use “Forgot password?” to set a new password and sign in right away.",
  QUOTA_EXCEEDED: "You've used all your videos for this month.",
  QUOTA_CHECK_UNAVAILABLE: "We couldn't check how many videos you have left. Nothing was used. Try again shortly.",
  STORAGE_UNAVAILABLE: "File storage is unavailable right now. Try again shortly.",
  SERVICE_UNAVAILABLE: "We're very busy right now. Nothing was used. Try again in a few minutes.",
  UNAVAILABLE: "We're very busy right now. Try again in a few minutes.",
  INTERNAL_ERROR: "Something went wrong on our side. Try again, and contact us if it keeps happening.",
  ASSET_MISSING: "One of your photos can't be used any more. Please replace it.",
  DIRECTOR_SCRIPT_FAILED:
    "The AI director couldn't finish the script this time. Nothing was used. Please try again; if it keeps happening, wait a few minutes.",
  STORYBOARD_NOT_APPROVED: "Pick your opening frame first.",
  STORYBOARD_INCOMPLETE: "Your opening frame isn't ready yet. Give it a moment.",
  STORYBOARD_LIMIT_REACHED: "You've used all your scripts for this month. They reset next month; contact us if you need more now.",
  FRAME_FAILED: "This frame didn't come out. You can redraw it.",
  LINE_TOO_LONG: "That line is too long to say in this shot. Try something shorter.",
  LINE_TEXT_INVALID: "A line can't be empty, and it can't contain double quotes or line breaks.",
  STORYBOARD_CANCELLED: "This round was cancelled. Please start a new one.",
  STORYBOARD_IN_DISPATCH: "This script is already being made into a film, so it can't be cancelled here. The film is in your library.",
  STORYBOARD_IN_BATCH: "This script belongs to a group of films and can't be cancelled on its own.",
  TRIAL_DAILY_LIMIT:
    "Trial accounts have reached their shared limit for today. This doesn't count against your videos. Try again tomorrow, or contact us if you need it sooner.",
  FRAME_TIMED_OUT: "This frame took too long, so we stopped it. Nothing was used. You can redraw it.",
  FRAME_CHECKING: "We're still checking on this frame. Nothing to do; it updates by itself.",
  FRAME_REGENERATION_LIMIT:
    "This frame has been redrawn 3 times, and one more rarely helps. Use a clearer photo or a more specific description, then start a new round.",
  BILLING_STATE_UNCONFIRMED:
    "This frame didn't come out and can't be redrawn on its own. Use the other one, or start a new round. Nothing was used.",
  SUBMISSION_ACK_UNKNOWN:
    "We're still checking whether this film was started, and you won't be charged twice. Please don't submit it again; contact us if it's urgent.",
  PROVIDER_ERROR: "This film didn't come out. You'll get the credit back. Please try again.",
  PROVIDER_TIMEOUT: "This film took too long, so we stopped it. You'll get the credit back. Please try again.",
  QUALITY_BLOCKED: "Your description needs a little more detail. Add it and submit again.",
  EARLIER_ATTEMPT_UNCHECKED:
    "We can't check your earlier attempt right now, so we haven't started another one. Nothing was used. Try again in a few minutes.",
  RESTITCH_FAILED: "That change didn't go through. Your film is still the way it was, and nothing was used. Try again in a few minutes.",
  STORYBOARD_ALREADY_USED: "This script has already been used for a film. You'll find it in your library. To make another one, start a new script.",
  DISPATCH_INTERRUPTED:
    "Your film wasn't started. Any credit that was taken comes back by itself within 20 minutes; then press the button once more.",
  FILM_NOT_ACCEPTED:
    "Your film couldn't be started, and your credit comes back by itself. It's in your library: open it in a few minutes to try again.",
  SCRIPT_RESTART_NEEDED: "Your film couldn't be started. Nothing was used. Please start a new script; contact us if it happens again.",
  PERSON_REFERENCE_NOT_SUPPORTED: "We work from product photos only for now. Remove the photo of the person and try again.",
  NO_PRODUCT_PHOTO: "Add at least one real photo of your product. The film copies the product from your photo.",
  DURATION_NOT_SUPPORTED: "Films are 15 or 30 seconds for now. Please pick one of those.",
  STYLE_NOT_AVAILABLE: "That style is no longer available. Pick another one, or let us match it for you.",
  DESCRIPTION_TOO_SHORT: "Tell us a little more: what it is and what makes it good.",
  NETWORK_ERROR: "The connection dropped. Check your internet and try again.",
  UPLOAD_FAILED: "That didn't upload. Check your internet and try again.",
  UPLOAD_STALLED: "The upload got stuck. Check your internet and try again.",
  FILE_TOO_LARGE: "That file is too big. Try a smaller version.",
  FILE_TYPE_NOT_SUPPORTED: "We can't use that format. Choose a JPG, PNG or WebP photo.",
  FILE_HEIC:
    "This is an iPhone HEIC photo, which we can't read. Take a screenshot of it and upload that, or export it as JPG. To shoot JPG from now on: Settings, Camera, Formats, Most Compatible.",
  UPLOAD_QUOTA_EXCEEDED: "You've used this month's upload space. You can go on with the photos already here; contact us if you need more.",
};

export const CUSTOMER_ERROR_COPY: Record<Locale, ErrorCopy> = { "zh-CN": zhCN, "en-US": enUS };
