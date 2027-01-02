import type { DouyinCopy, DouyinKitErrorCode } from "@/lib/contracts/douyin-publish-kit";

/// 参数不对、找不到、太频繁这几种是全站共用的说法，在 error-copy.ts；其余是这一页才有的
type KitOnlyErrorCode = Exclude<DouyinKitErrorCode, "VALIDATION_FAILED" | "NOT_FOUND" | "RATE_LIMITED">;
type KitErrors = Record<KitOnlyErrorCode, string>;
type KitLimits = Record<keyof DouyinCopy, string>;

/**
 * 抖音发布包的文案，只有中文一份：发布包只在中文界面里给（发的是抖音，标题、话题和标识都是中文的），
 * 别的语言的商家用成片页的「发布这条视频」。纯数据：服务端页面传给客户端面板。
 */
export const DOUYIN_KIT_COPY = {
  /** 成片页上的入口 */
  entry: {
    title: "发到抖音",
    hint: "带「AI生成」角标的成片、封面、标题、正文和话题，在这里一次备齐。",
    action: "抖音发布包",
  },
  title: "抖音发布包",
  readingEndCard: "Aivora 尾卡",
  endCardOnHint: "片尾接「Aivora · 主页看更多」",
  subtitle: "发抖音要用的都在这里：带「AI生成」角标的成片、封面、标题、正文和话题。下载后自己用手机或抖音创作者中心发，发完回来登记一下。",
  back: "返回成片",
  copyTitle: "标题 · 正文 · 话题",
  /** 三格里先填的是成片自己的台词，不是 AI 写的 */
  copyHint: "先照片子里说的话起了一版，可以直接改；想换个写法，点「重写一版」让 AI 写。改完会查一遍广告法不让用的词。",
  /** 片子里没有台词可取，三格是空的 */
  copyHintBlank: "自己写，或者点「让 AI 写一版」。写完会查一遍广告法不让用的词。",
  generateCopy: "让 AI 写一版",
  regenerateCopy: "重写一版",
  generatingCopy: "正在写…",
  cancel: "取消",
  fieldTitle: "标题",
  fieldTitleHint: "会印在封面上，{max} 字以内",
  fieldBody: "正文",
  fieldBodyHint: "{max} 字以内",
  fieldHashtags: "话题",
  fieldHashtagsHint: "最多 {max} 个，用空格或逗号隔开，# 不用写",
  copyButton: "复制",
  copied: "已复制",
  copyAll: "复制整段（标题 + 正文 + 话题）",
  copyFailed: "没复制上，自己选中复制。",
  adLawTitle: "有广告法不让用的词，改掉才能导出",
  adLawHint: "把标红的词改掉或删掉。查的是「最」「第一」「国家级」「绝对」这一类说法。",
  adLawIn: { title: "标题", body: "正文", hashtag: "话题" },
  invalid: {
    title: "标题要 {min}–{max} 个字。",
    body: "正文要 {min}–{max} 个字。",
    hashtags: "话题要 {min}–{max} 个，每个不超过 {length} 个字。",
  } as KitLimits,
  assetsTitle: "导出素材",
  assetsHint: "发布用的成片，画面上一直带着「AI生成」角标，没有的会补上；封面是从成片里截一张图，加上标题。不算条数。",
  renderAssets: "生成发布素材",
  rerenderAssets: "重新生成发布素材",
  renderCoverOnly: "只换封面",
  rendering: "正在生成发布素材，一般不到一分钟…",
  renderStale: "文案改过了，封面还是旧标题。重新生成后再下载。",
  renderBlocked: "先把文案改到可以导出",
  renderNeedCopy: "先生成或填写文案",
  video: "发布版成片",
  videoBadge: "画面上已经带着「AI生成」角标",
  videoEndCard: "含 Aivora 尾卡",
  cover: "封面",
  downloadVideo: "下载成片",
  downloadCover: "下载封面",
  aiDeclaration: "发布时勾选「内容由 AI 生成」",
  aiDeclarationHint: "抖音要求创作者主动声明 AI 生成内容；成片里的角标不能代替这一步。",
  registerTitle: "发布登记",
  registerHint: "发完之后记下发到了哪个号。同一条成片只能登记给一个账号。",
  registered: "已登记给",
  registeredAt: "登记时间",
  publishLink: "作品链接",
  accountLabel: "发布到的账号",
  accountPlaceholder: "例如：Aivora 好物号 01",
  publishUrl: "作品链接（选填）",
  publishUrlPlaceholder: "https://www.douyin.com/video/…",
  note: "备注（选填）",
  register: "登记",
  updateRegistration: "更新登记",
  registering: "正在登记…",
  registerDone: "已登记。",
  unregister: "撤销登记",
  unregisterConfirm: "确认撤销",
  unregisterKeep: "保留登记",
  unregisterHint: "撤销后这条成片可以改登记给别的账号；记录保留，只改状态。",
  unregistering: "正在撤销…",
  unregisterDone: "已撤销登记。",
  registrationUnavailable: "发布登记暂时用不了，文案和素材不受影响。",
  failed: "没成功，再试一次。",
  errors: {
    NOT_READY: "这条视频还没做好，做好了再来。",
    COPY_GENERATION_FAILED: "AI 这次没写出来，再试一次，或者自己写。",
    AD_LAW_TERMS: "文案里有广告法不让用的词，改掉才能导出。",
    RENDER_FAILED: "发布素材没做成，再试一次。",
    CANCELLED: "已取消，之前生成的内容保留不动。",
    PUBLISH_ACCOUNT_CONFLICT: "这条视频已经登记给「{account}」了。要改登记，先撤销那一次。",
    PUBLISH_REGISTRATION_INVALID: "检查一下账号和作品链接。",
    PUBLISH_REGISTRATION_UNAVAILABLE: "发布登记暂时用不了，过一会儿再试。",
  } as KitErrors,
};

export type DouyinKitCopy = typeof DOUYIN_KIT_COPY;
