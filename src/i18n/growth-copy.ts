import type { Locale } from "./config";
import type { LandingProof } from "@/lib/config/landing-media";

/**
 * 获客闭环（1025 · A5）的全部界面文案：公开首页（试点申请）、商家询盘页 /l/[slug]、
 * 工作台「询盘」与管理员面板。纯数据、无服务端依赖——客户端组件与服务端都从这里取。
 *
 * 口径：
 *  - 不写价格、不写效果主张：试点费用与结果承诺的数字「申请后按试点单独约定」（计划 §7.3 待拍板）。
 *  - 「成交」只留给询盘（计划 B1.3），视频侧不用这个词。
 *  - 同意文本带版本号：改文案就改版本号，服务端按版本校验并原样落库（举证收集时展示了什么）。
 */

/// 同意文本版本：改下方 consent 文案时必须同时改版本号。
export const PILOT_CONSENT_VERSION = "pilot-2027-01-02";
export const LEAD_CONSENT_VERSION = "lead-2027-01-02";

export const LEAD_STATUSES = ["NEW", "CONTACTED", "BOOKED", "WON", "LOST"] as const;
export type LeadStatusKey = (typeof LEAD_STATUSES)[number];

export const LEAD_SOURCES = ["lead_page", "tracked_link", "booth", "manual"] as const;
export type LeadSourceKey = (typeof LEAD_SOURCES)[number];

/// 追踪链接渠道：按渠道手工建（计划 6.3）。schema 里还有 post（按帖子建），本轮界面不开放。
export const TRACKED_LINK_CHANNELS = ["ig_bio", "google_business", "facebook", "qr", "other"] as const;
export type TrackedLinkChannel = (typeof TRACKED_LINK_CHANNELS)[number];

/// 「你从哪里看到我们」：访客自报来源，存 key，展示时再翻译。
export const SELF_REPORTED_SOURCES = [
  "instagram",
  "facebook",
  "google",
  "tiktok",
  "xiaohongshu",
  "wechat",
  "referral",
  "other",
] as const;
export type SelfReportedSource = (typeof SELF_REPORTED_SOURCES)[number];

const CHINESE_ONLY_SOURCES: readonly SelfReportedSource[] = ["xiaohongshu", "wechat"];

/** 「从哪里看到我们」给出的选项：小红书、微信只在中文界面里列；以前存下的值照旧认得、照旧显示。 */
export function selfReportedSourcesFor(locale: Locale): SelfReportedSource[] {
  return SELF_REPORTED_SOURCES.filter((key) => locale === "zh-CN" || !CHINESE_ONLY_SOURCES.includes(key));
}

export const PREFERRED_TIMES = ["weekday_daytime", "weekday_evening", "weekend", "anytime"] as const;
export type PreferredTime = (typeof PREFERRED_TIMES)[number];

/// 试点申请里「现在每月在获客上花多少」——是商家自己的花费区间，不是我们的报价。2027-01-02 起表单不再问（电话里聊），以前填的照旧显示。
export const MONTHLY_LEAD_SPEND = ["none", "under_300", "300_1000", "over_1000", "unsure"] as const;
export type MonthlyLeadSpend = (typeof MONTHLY_LEAD_SPEND)[number];

/** 一个小标题加一两句话：步骤、样片说明、须知都是这个形状。 */
type TitledText = { title: string; body: string };

interface GrowthCopy {
  landing: {
    metaTitle: string;
    metaDescription: string;
    home: string;
    signIn: string;
    /** 登录着来申请试点的人，「登录」那个位置换成这一句，去成品库 */
    backToVideos: string;
    /** 主行动（全页唯一实心钮）：自助注册，免费试做。 */
    trial: string;
    /** 免费条数之外的那条路叫什么：首页申请表的标题，工作台里「条数用完」的链接也是这几个字（有测试对着） */
    applyTitle: string;
    privacy: string;
    terms: string;
    contact: string;
    footerNav: string;
    footerOrigin: string;
    footerAi: string;
    /** 各节按页面从上到下的顺序。 */
    showroom: {
      nav: { label: string; samples: string; how: string; apply: string };
      /** 里面的不断行空格（\u00a0）是为了换行时不把一个词组拆开。 */
      heroTitle: string;
      heroLead: string;
      heroNote: string;
      ctaSamples: string;
      /** 首屏画面里有什么（给读屏用） */
      heroAlt: string;
      /** 压在画面边上的那一句：照片和广告都是 AI 生成的，广告是 Aivora 做的 */
      sceneLabel: string;
      samplesTitle: string;
      /** SunnyShutter 是关联方：哪种语言都必须写明，不能当第三方客户讲。 */
      samplesBody: string;
      samples: Record<LandingProof, TitledText>;
      /** 样片上那颗按钮的读屏名字，后面接样片的标题 */
      play: string;
      /** 再次出现的主按钮旁边那一句；{n} 是免费档每月的条数，从 quota-tiers 取 */
      trialNote: string;
      exampleTitle: string;
      exampleBody: string;
      /** 一条广告的五步，每步一个小标题加一句话。words.typed 是照着成片写的一句商品描述（原片的描述是中文，没有留档）。 */
      stages: Record<"photos" | "script" | "frame" | "film", TitledText> & { words: TitledText & { typed: string } };
      /** 毛毯那条片的真实脚本。三种语言的台词都已经烧在各自那份样片的字幕里（landing-media.ts），改这里就得重做片子。 */
      scriptSample: {
        /** 两张商品图和开场画面里有什么，给读屏用；顺序与 LANDING_SCRIPT_SAMPLE.productImages 一致。 */
        inputAlts: readonly [string, string];
        frameAlt: string;
        meta: string;
        shots: ReadonlyArray<{ time: string; action: string; line: string | null }>;
        noLine: string;
        /** 展开全部镜头的那一行，{n} 是镜头数 */
        allShots: string;
        filmNote: string;
      };
      costTitle: string;
      /** 两行价目：免费的，和免费之外的。没有定价，不写数字（有测试查）。 */
      cost: Record<"free" | "team", { name: string; price: string; body: string }>;
      trustTitle: string;
      trust: TitledText[];
      contactTitle: string;
      /** 谁在做这个产品、谁回信 */
      contactBody: string;
      /** {email} 在页面上是一条链接 */
      contactWrite: string;
    };
  };
  pilotForm: {
    label: string;
    name: string;
    company: string;
    industry: string;
    industryPlaceholder: string;
    contactGroup: string;
    email: string;
    phone: string;
    whatsapp: string;
    wechat: string;
    message: string;
    consent: string;
    privacy: string;
    submit: string;
    submitting: string;
    successBody: string;
    companyRequired: string;
    contactRequired: string;
    consentRequired: string;
    /** 哪一栏不对就写在哪一栏下面 */
    fieldInvalid: Record<"email" | "phone" | "whatsapp" | "wechat", string>;
    invalid: string;
    rateLimited: string;
    rateLimitedContact: string;
    genericError: string;
    honeypot: string;
  };
  leadPage: {
    metaTitle: string;
    defaultHeadline: string;
    defaultIntro: string;
    /** 商家还没写店名时的代称，用在句子中间 */
    fallbackBusiness: string;
    callUs: string;
    services: string;
    region: string;
    poweredBy: string;
    privacy: string;
    /** 语言链接那一组的名字，给读屏用 */
    language: string;
    /** 地址不对或商家停用了这一页：看到的人是商家的客人，不是我们的用户 */
    gone: { title: string; body: string };
    /** 这一页出了故障：同样是对商家的客人说话，给一颗真的会重新打开页面的按钮，不留我们的地址 */
    broken: { title: string; body: string; reload: string };
  };
  leadForm: {
    label: string;
    name: string;
    phone: string;
    email: string;
    service: string;
    serviceOther: string;
    servicePlaceholder: string;
    preferredTime: string;
    source: string;
    message: string;
    choose: string;
    consent: string;
    submit: string;
    submitting: string;
    successBody: string;
    nameRequired: string;
    phoneInvalid: string;
    consentRequired: string;
    emailInvalid: string;
    rateLimited: string;
    genericError: string;
    callFallback: string;
    honeypot: string;
  };
  leads: {
    title: string;
    subtitle: string;
    openPage: string;
    listTitle: string;
    listHint: string;
    listEmpty: string;
    columns: {
      when: string;
      who: string;
      service: string;
      source: string;
      status: string;
      actions: string;
    };
    selfReported: string;
    /** 同一位客人几天内又填了一次表：时间前面的那个词，和压在他上一次说的话上面的小标 */
    wroteAgain: string;
    wroteBefore: string;
    verified: string;
    markVerified: string;
    unmarkVerified: string;
    archive: string;
    /** 确认框：标题是要做的事（带客户称呼 {name}），正文是后果 */
    archiveTitle: string;
    archiveBody: string;
    confirmCancel: string;
    moveTo: string;
    conflict: string;
    actionFailed: string;
    /** 手工登记没写客户称呼、追踪链接没起名 */
    nameRequired: string;
    manualTitle: string;
    manualHint: string;
    /** 手工登记是商家替客户填：字段用商家的口吻，不借访客表单的「怎么称呼你」。 */
    manualName: string;
    manualService: string;
    manualSource: string;
    manualContactRequired: string;
    manualSubmit: string;
    manualCreated: string;
    manualDeduped: string;
    linksTitle: string;
    linksHint: string;
    linksEmpty: string;
    linksDisabled: string;
    linkLabel: string;
    linkLabelPlaceholder: string;
    linkChannel: string;
    linkDestination: string;
    linkDestinationHint: string;
    linkCreate: string;
    linkCreated: string;
    linkCopy: string;
    linkCopied: string;
    linkArchive: string;
    linkArchiveTitle: string;
    linkArchiveBody: string;
    linkClicks: string;
    linkToPage: string;
    qrNote: string;
    destinationRejected: string;
    pageTitle: string;
    /** {contact} = 联系邮箱 */
    pageAdminOnly: string;
    pageWhat: string;
    pagePreview: string;
    pagePrepare: string;
    pageRequestFailed: string;
    pageNotEnabledHint: string;
    pageRequest: string;
    pageRequesting: string;
    pageRequested: string;
    pageBusinessName: string;
    pageHeadline: string;
    pageIntro: string;
    pageServices: string;
    pageServicesHint: string;
    pagePhone: string;
    pageRegion: string;
    pageLocale: string;
    pageLocaleAuto: string;
    pageSave: string;
    pageSaved: string;
    saving: string;
  };
  admin: {
    pilotTitle: string;
    pilotHint: string;
    pilotEmpty: string;
    pilotColumns: {
      when: string;
      who: string;
      contact: string;
      business: string;
      source: string;
      message: string;
    };
    enableTitle: string;
    enableHint: string;
    lookupLabel: string;
    lookup: string;
    notFound: string;
    enabled: string;
    slug: string;
    slugHint: string;
    allowedHosts: string;
    allowedHostsHint: string;
    save: string;
    saved: string;
    slugTaken: string;
    slugReserved: string;
    slugInvalid: string;
    slugRequired: string;
    hostsInvalid: string;
    activeTitle: string;
    activeEmpty: string;
    requestedOn: string;
  };
  statuses: Record<LeadStatusKey, string>;
  sources: Record<LeadSourceKey, string>;
  channels: Record<TrackedLinkChannel, string>;
  selfReported: Record<SelfReportedSource, string>;
  preferredTimes: Record<PreferredTime, string>;
  spend: Record<MonthlyLeadSpend, string>;
}

const ZH: GrowthCopy = {
  landing: {
    metaTitle: "Aivora · 用商品图做视频广告",
    metaDescription: "几张商品图，做成一条 15 或 30 秒的视频广告。脚本和开场画面先给你看，你点头了才出片。在加拿大设计开发。",
    home: "Aivora 首页",
    signIn: "登录",
    backToVideos: "回到我的视频",
    trial: "免费试做 3 条",
    applyTitle: "想有人带着做，就一起试 30 天",
    privacy: "隐私政策",
    terms: "服务条款",
    contact: "联系我们",
    footerNav: "条款与联系方式",
    footerOrigin: "在加拿大设计开发，在安大略省运营。",
    footerAi: "本页的视频和图片都由 AI 生成。",
    showroom: {
      nav: { label: "本页内容", samples: "样片", how: "怎么做", apply: "一起试 30 天" },
      heroTitle: "把你的商品照片，做成视频广告",
      heroLead: "放几张照片，用中文写两句你卖什么。脚本先给你看，你点头了才开始做。片子 15\u00a0或\u00a030\u00a0秒，说英语、法语还是普通话由你选，发小\u2060红\u2060书、Instagram、TikTok 都行。",
      heroNote: "每月 3 条免费，不用绑信用卡。在加拿大设计开发。",
      ctaSamples: "看样片",
      heroAlt: "大窗边的一张浅色木桌，自然光。桌上叠着一条灰绿色绒毛毯，旁边立着它的商品照片；手机立在橡木底座上，正放着这条毛毯的视频广告。",
      sceneLabel: "桌面、毛毯和广告都由 AI 生成，广告是用 Aivora 做的。",
      samplesTitle: "用 Aivora 做的三条广告",
      samplesBody: "都是窗帘广告，用旧版 Aivora 给 SunnyShutter 做的，每条 15 秒。这里放的没有声音和字幕，你做的会带上口播、配乐和字幕。SunnyShutter 是我们的关联公司，这不算第三方评价。",
      samples: {
        problem: { title: "早晨刺眼的阳光", body: "先拍问题，再拍怎么解决。" },
        before_after: { title: "亮房间变暗房间", body: "同一个房间的前后对比。" },
        result: { title: "先看结果", body: "先拍装好之后的房间，再拍近处的布料。" },
      },
      play: "播放",
      trialNote: "每月 {n} 条免费，不用绑信用卡。",
      exampleTitle: "一条广告，从头到尾是怎么做的",
      exampleBody: "毯子是我们自己的测试商品，连这两张商品图也是 AI 做的，不是实拍。你用的时候，放自己拍的商品照片就行。",
      stages: {
        photos: { title: "商品图", body: "一到六张，正面、侧面、细节都有最好。" },
        words: { title: "写一两句你卖什么", typed: "双面绒毛毯。一面是顺滑的细绒，翻过来是羊羔绒。", body: "不想写，AI 看着照片替你写一版。" },
        script: { title: "几分钟后，脚本出来了", body: "每个镜头拍什么、说哪句话都写着。哪句不顺，直接改。到这一步都不算条数。" },
        frame: { title: "开场画面", body: "两张里挑一张，片子从它开始。不满意可以重画。" },
        film: { title: "再等 10 到 15 分钟，成片", body: "少数要半小时以上，页面可以关掉。做好了自己下载、自己发，不用把账号交给我们。" },
      },
      scriptSample: {
        inputAlts: ["叠好的绿色绒毛毯，掀开一角露出白色羊羔绒", "两面之间缝边的近照"],
        frameAlt: "一只手伸向沙发上叠好的毯子",
        meta: "双面绒毛毯 · 15 秒 · 6 个镜头",
        shots: [
          { time: "0–2 秒", action: "手按进毯面，绒毛陷到指根", line: "摸一下就回不去了！" },
          { time: "2–4 秒", action: "指尖划过绒面，留下一道深色的痕", line: "这一面，细绒顺滑。" },
          { time: "4–7 秒", action: "掀开一角，捏一把里面的羊羔绒", line: "翻过来，是羊羔绒。" },
          { time: "7–10 秒", action: "两手把毯子朝镜头抖开，铺满画面", line: null },
          { time: "10–13 秒", action: "从背后看，她把毯子裹上肩，往沙发里一靠", line: "裹上它，沙发秒变暖窝。" },
          { time: "13–15 秒", action: "叠好的毯子停在沙发上，手轻拍一下", line: "今天就带走！" },
        ],
        noLine: "不说话，只有配乐",
        allShots: "看全部 {n} 个镜头",
        filmNote: "原片是普通话口播。这里去掉了声音和片尾，字幕重新排过，有两句改了写法。",
      },
      costTitle: "多少钱",
      cost: {
        free: { name: "每月 {n} 条", price: "免费", body: "不用绑信用卡。没做成的、你取消的，都不算条数。下个月 1 日又有 {n} 条。" },
        team: { name: "和我们一起试 30 天", price: "价格按店商量", body: "每月 {n} 条不够用，或者想有人带着做，就找我们。先通个电话；做什么、多少钱，谈好了才开始。现在还没有固定的价目表。" },
      },
      trustTitle: "先跟你说清楚",
      trust: [
        { title: "AI 会出错", body: "颜色和细节可能和实物对不上，发布前请对着实物看一遍。走样了可以整条重拍，不算新的一条，每月次数有限。" },
        { title: "平台要你打 AI 标签", body: "TikTok、Instagram、Facebook 和 YouTube 都要求给看着像实拍的 AI 视频打上标签。每条成片旁边都写着标签在哪里开。" },
        { title: "你的照片会交给谁", body: "照片和描述会在加拿大境外处理。出片用 Seedance\u00a02.5，开场画面用 GPT\u00a0Image\u00a02，都是别家公司的模型。谁会收到什么，隐私政策里写着。文件存在一串很长的随机网址上，拿到确切网址的人就能打开。" },
        { title: "东西还是你的", body: "你上传的照片和文字，权利归你。我们不卖你的照片、视频和描述，也不拿去打广告。它们一直留在你的账号里，直到你要求我们删除。" },
        { title: "它做不了的事", body: "它不拍摄：视频里的人和场景都是 AI 生成的，你和店员不会出现在里面。片长只有 15 秒和 30 秒两种。它也不替你发，文件你自己下载、自己发。" },
      ],
      contactTitle: "有问题，或者想多做几条",
      contactBody: "Aivora 在加拿大设计开发，在安大略省运营。开发它和回你邮件的是同一个团队。",
      contactWrite: "写信到 {email}",
    },
  },
  pilotForm: {
    label: "「一起试 30 天」申请表",
    name: "你的称呼（选填）",
    company: "店名",
    industry: "卖什么（选填）",
    industryPlaceholder: "例如：家纺、母婴用品、窗帘安装",
    contactGroup: "联系方式（填一项就行）",
    email: "邮箱",
    phone: "电话",
    whatsapp: "WhatsApp",
    wechat: "微信",
    message: "想先聊什么（选填）",
    consent: "我同意 Aivora 用我留下的联系方式联系我，商量一起试 30 天的事。这些信息不作别的用途，会存放在美国，直到我要求删除。",
    privacy: "隐私政策",
    submit: "约个电话",
    submitting: "正在提交…",
    successBody: "我们会用你留下的联系方式和你约时间。",
    companyRequired: "请填店名，我们好知道是哪家店。",
    contactRequired: "请至少留一种联系方式：邮箱、电话、WhatsApp 或微信。",
    consentRequired: "请先勾选同意，我们才能联系你。",
    fieldInvalid: {
      email: "邮箱地址不太对，请检查一下。",
      phone: "电话号码不太对，要写成 416-555-0199 这样。",
      whatsapp: "WhatsApp 号码不太对，要写成 +1 416-555-0199 这样。",
      wechat: "微信号不太对：只有字母、数字、下划线和减号。",
    },
    invalid: "有一项填得不太对，请检查后再提交。",
    rateLimited: "提交太频繁了，请过一会儿再试。",
    rateLimitedContact: "也可以直接写信到 {email}。",
    genericError: "没提交成功，请再试一次。",
    honeypot: "请勿填写此项",
  },
  leadPage: {
    metaTitle: "预约与询价",
    defaultHeadline: "预约 · 询价",
    defaultIntro: "留下电话和想做的项目，我们联系你定时间。",
    fallbackBusiness: "商家",
    callUs: "打电话",
    services: "服务项目",
    region: "服务地区",
    poweredBy: "这个页面由 Aivora 提供",
    privacy: "隐私政策",
    language: "语言",
    gone: { title: "这个页面打不开了", body: "请直接联系给你链接的商家。" },
    broken: { title: "这个页面暂时打不开。", body: "过一分钟刷新一下，或者直接联系商家。", reload: "刷新页面" },
  },
  leadForm: {
    label: "预约表单",
    name: "怎么称呼你",
    phone: "电话",
    email: "邮箱（选填）",
    service: "想做的项目",
    serviceOther: "其他",
    servicePlaceholder: "例如：上门量尺、定期保洁",
    preferredTime: "方便的时间（选填）",
    source: "你从哪里看到我们（选填）",
    message: "补充说明（选填）",
    choose: "请选择",
    consent:
      "我同意把以上信息交给 {business}，由对方通过电话或邮箱联系我，处理这次询价或预约。这个页面由 Aivora 提供，信息由它代为保存，不作别的用途；存放在美国，直到我要求删除。",
    submit: "发给商家",
    submitting: "正在提交…",
    successBody: "{business} 已经收到，会按你留的方式联系你，把时间定下来。",
    nameRequired: "请填写怎么称呼你。",
    phoneInvalid: "请填写电话号码，例如 416-555-0199；有分机就写 416-555-0199 转 12。",
    consentRequired: "请先勾选同意，商家才能联系你。",
    emailInvalid: "请检查邮箱地址，再提交一次。",
    rateLimited: "提交太频繁了，请过一会儿再试。",
    genericError: "没提交成功，请再试一次。",
    callFallback: "着急的话，直接打 {phone}。",
    honeypot: "请勿填写此项",
  },
  leads: {
    title: "询盘",
    subtitle: "看每条询盘从哪来，联系客人，再记下跟进到哪一步。",
    openPage: "打开询盘页",
    listTitle: "询盘列表",
    listHint: "最近 200 条。跟进到哪一步，就把状态改到哪一步。",
    listEmpty: "还没有询盘。询盘页开通后，客人填的表会自动出现在这里；电话来的，在下面手工登记。",
    columns: {
      when: "时间",
      who: "联系人",
      service: "项目",
      source: "来源",
      status: "状态",
      actions: "操作",
    },
    selfReported: "客人说：{source}",
    wroteAgain: "又来留言",
    wroteBefore: "上一次",
    verified: "已核实",
    markVerified: "核实为真实询盘",
    unmarkVerified: "取消核实",
    archive: "归档",
    archiveTitle: "归档「{name}」的询盘？",
    archiveBody: "归档后，上面的数字不再算这条询盘，记录会保留。",
    confirmCancel: "取消",
    moveTo: "改为",
    conflict: "这条询盘刚被改过，已刷新，请再操作一次。",
    actionFailed: "没改成功，请再试一次。",
    nameRequired: "请先填写名称。",
    manualTitle: "手工登记",
    manualHint: "电话、到店或熟人介绍来的询盘",
    manualName: "客人称呼",
    manualService: "客人想做的项目",
    manualSource: "客人从哪里知道你（选填）",
    manualContactRequired: "请至少填电话或邮箱，方便跟进。",
    manualSubmit: "登记",
    manualCreated: "已登记。",
    manualDeduped: "7 天内已有同一联系方式的询盘，已合并到那一条。",
    linksTitle: "追踪链接",
    linksHint: "每个渠道一条：放在 IG 主页、Google 商家主页、Facebook，或印成二维码。",
    linksEmpty: "还没有追踪链接。",
    linksDisabled: "询盘页开通后才能建追踪链接。",
    linkLabel: "名称",
    linkLabelPlaceholder: "例如：IG 主页链接",
    linkChannel: "渠道",
    linkDestination: "跳转到（选填）",
    linkDestinationHint: "留空就跳到你的询盘页。想跳到自己的网站，先写信给我们把网址加进来（只支持 https）。",
    linkCreate: "新建链接",
    linkCreated: "已建好。",
    linkCopy: "复制",
    linkCopied: "已复制",
    linkArchive: "停用",
    linkArchiveTitle: "停用「{name}」？",
    linkArchiveBody: "停用后这条链接会打不开，已经印出去或贴出去的也一样。点击记录会保留。",
    linkClicks: "点击",
    linkToPage: "询盘页",
    qrNote: "二维码：把链接交给印刷厂，或者用手机生成一个。",
    destinationRejected: "这个网址还没加进来。写信告诉我们你的网站地址（只支持 https），加好就能用。",
    pageTitle: "询盘页",
    pageAdminOnly: "要改地址、或者不想用这个页面了，写信到 {contact}。",
    pageWhat: "询盘页是你自己的一个小页面，客人在上面留电话、写需求。把它的链接放进 Instagram 简介或印在传单上，客人留的每一条都会到这里。",
    pagePreview: "客人看到的样子",
    pagePrepare: "先把页面内容填好",
    pageRequestFailed: "申请没发出去，请再试一次。",
    pageNotEnabledHint: "询盘页由我们开通，地址也由我们给你：点「申请开通」，我们会联系你。下面的内容现在就能先填好。",
    pageRequest: "申请开通",
    pageRequesting: "正在提交…",
    pageRequested: "已申请 · 我们开通后会联系你",
    pageBusinessName: "店名",
    pageHeadline: "页面标题",
    pageIntro: "介绍",
    pageServices: "服务项目",
    pageServicesHint: "每行一项，最多 12 项，每项不超过 60 个字",
    pagePhone: "联系电话（会显示在页面上）",
    pageRegion: "服务地区",
    pageLocale: "页面默认语言",
    pageLocaleAuto: "跟随访客",
    pageSave: "保存",
    pageSaved: "已保存。",
    saving: "正在保存…",
  },
  admin: {
    pilotTitle: "试点申请",
    pilotHint: "仅管理员可见 · 只读 · 最近 100 条",
    pilotEmpty: "还没有试点申请。",
    pilotColumns: {
      when: "时间",
      who: "申请人",
      contact: "联系方式",
      business: "生意",
      source: "来源",
      message: "留言",
    },
    enableTitle: "开通询盘页",
    enableHint: "仅管理员 · 开通后 /l/地址 与追踪链接才生效",
    lookupLabel: "账号邮箱",
    lookup: "查找",
    notFound: "没找到这个账号。",
    enabled: "开通询盘页",
    slug: "地址",
    slugHint: "2–64 位小写字母、数字或连字符，例如 sunny-shutter",
    allowedHosts: "允许跳转的商家域名",
    allowedHostsHint: "每行一个，只填域名（例如 www.example.com），仅 https 生效",
    save: "保存",
    saved: "已保存。",
    slugTaken: "这个地址已被占用。",
    slugReserved: "这个地址是保留词，换一个。",
    slugInvalid: "地址格式不对：2–64 位小写字母、数字或连字符，不能以连字符开头或结尾。",
    slugRequired: "开通前要先设地址。",
    hostsInvalid: "有域名格式不对：只填域名，不带 https:// 和路径。",
    activeTitle: "已设地址、或在等开通的账号",
    activeEmpty: "还没有开通询盘页的商家。",
    requestedOn: "{date} 申请开通",
  },
  statuses: {
    NEW: "新询盘",
    CONTACTED: "已联系",
    BOOKED: "已预约",
    WON: "已成交",
    LOST: "未成交",
  },
  sources: {
    lead_page: "询盘页",
    tracked_link: "追踪链接",
    booth: "展位",
    manual: "手工登记",
  },
  channels: {
    ig_bio: "IG 主页",
    google_business: "Google 商家主页",
    facebook: "Facebook",
    qr: "二维码",
    other: "其他渠道",
  },
  selfReported: {
    instagram: "Instagram",
    facebook: "Facebook",
    google: "Google 搜索 / 地图",
    tiktok: "TikTok",
    xiaohongshu: "小红书",
    wechat: "微信",
    referral: "朋友介绍",
    other: "其他",
  },
  preferredTimes: {
    weekday_daytime: "工作日白天",
    weekday_evening: "工作日晚上",
    weekend: "周末",
    anytime: "都可以",
  },
  spend: {
    none: "还没投",
    under_300: "300 加元以下",
    "300_1000": "300–1,000 加元",
    over_1000: "1,000 加元以上",
    unsure: "不方便说",
  },
};

const EN: GrowthCopy = {
  landing: {
    metaTitle: "Aivora · Video ads from your product photos",
    metaDescription:
      "Turn a few product photos into a 15- or 30-second video ad. You approve the script and pick the opening frame first. Designed and developed in Canada.",
    home: "Aivora home",
    signIn: "Sign in",
    backToVideos: "Back to my videos",
    trial: "Make 3 free videos",
    applyTitle: "Work with our team for 30 days",
    privacy: "Privacy",
    terms: "Terms",
    contact: "Contact",
    footerNav: "Policies and contact",
    footerOrigin: "Designed and developed in Canada. Operated from Ontario.",
    footerAi: "The videos and images on this page are AI-generated.",
    showroom: {
      nav: { label: "On this page", samples: "Samples", how: "How it works", apply: "Work with our team" },
      heroTitle: "Turn product photos into a video\u00a0ad",
      heroLead:
        "Add a few photos and approve the script. You get a 15-\u2060\u00a0or\u00a030-\u2060second ad for Instagram, Facebook or TikTok, with music, captions and a voice in English, French or Mandarin.",
      heroNote: "3 videos a month, no credit card. Designed and developed in Canada.",
      ctaSamples: "See samples",
      heroAlt: "A pale wooden table by a large window, in natural light. A folded grey-green blanket lies next to a small print of its product photo and a phone in an oak stand, which is playing the blanket’s video ad.",
      sceneLabel: "AI-generated scene, blanket and ad. The ad was made with Aivora.",
      samplesTitle: "Three ads made with Aivora",
      samplesBody:
        "Curtain ads for our affiliate SunnyShutter, 15\u00a0seconds each, made with an earlier version of Aivora. They play here without sound or captions; your ad comes with a voice, music and captions. We’re related companies, so this isn’t an independent review.",
      samples: {
        problem: { title: "Harsh morning sun", body: "Starts with the problem, then shows the fix." },
        before_after: { title: "Bright room, then dark", body: "A before and after in one room." },
        result: { title: "The finished look", body: "Opens with the result, then the fabric up close." },
      },
      play: "Play",
      trialNote: "{n} videos a month are free. No credit card.",
      exampleTitle: "How the blanket ad was made",
      exampleBody: "The blanket is our own test product, and its two pictures were made with AI too. For your ad, you’d use photos of the real thing.",
      stages: {
        photos: { title: "Pictures of the product", body: "One to six photos. Front, side and a close-up work best." },
        words: {
          title: "A sentence or two about it",
          typed: "Reversible fleece blanket. Smooth as velvet on one side, sherpa on the other.",
          body: "Aivora can also write this for you, from the photos.",
        },
        script: { title: "The script, a few minutes later", body: "Shot by shot, with every line that will be spoken. You can rewrite any line. None of this uses up a video." },
        frame: { title: "The opening frame", body: "You pick one of two, and the video starts on it. You can have them redrawn." },
        film: {
          title: "The video, 10 to 15 minutes later",
          body: "Now and then it takes more than half an hour; you can close the page. You download the file and post it yourself, so Aivora never needs access to your accounts.",
        },
      },
      scriptSample: {
        inputAlts: [
          "A folded green fleece blanket, one corner turned back to show the white sherpa side",
          "Close-up of the stitched edge where the two sides meet",
        ],
        frameAlt: "A hand reaching for the folded blanket on a sofa",
        meta: "Reversible fleece blanket, 15 seconds, 6 shots",
        shots: [
          { time: "0–2 s", action: "A hand sinks into the fleece", line: "Feel how soft that is." },
          { time: "2–4 s", action: "Fingertips brush the pile and leave a darker trail", line: "Smooth as velvet on this side." },
          { time: "4–7 s", action: "A corner flips over; the hand squeezes the sherpa inside", line: "Flip it over: it’s sherpa." },
          { time: "7–10 s", action: "Two hands shake the blanket open until it fills the frame", line: null },
          { time: "10–13 s", action: "Seen from behind, a woman wraps up and sinks into the sofa", line: "Wrap up, and you’re warm." },
          { time: "13–15 s", action: "The folded blanket sits on the sofa; a hand pats it", line: "Bring one home." },
        ],
        noLine: "No line here, just music",
        allShots: "All {n} shots",
        filmNote: "The original is voiced in Mandarin. For this page we rewrote the captions in English and left out the sound and the end card.",
      },
      costTitle: "What it costs",
      cost: {
        free: {
          name: "{n} videos a month",
          price: "Free",
          body: "No credit card. A video that fails, or that you cancel, doesn’t count. You get new ones on the 1st.",
        },
        team: {
          name: "Work with our team for 30 days",
          price: "Agreed with each shop",
          body: "For shops that need more than {n} videos a month, or would rather not do it alone. It starts with a short call. We agree on the work and the price before anything starts; there is no price list yet.",
        },
      },
      trustTitle: "What you should know",
      trust: [
        {
          title: "AI makes mistakes",
          body: "Details of a product can come out wrong, so watch every video before you post it. If something is off, you can remake it without using up another video, up to a monthly limit.",
        },
        {
          title: "Platforms ask for an AI label",
          body: "TikTok, Instagram, Facebook and YouTube ask you to label realistic AI videos. Each finished video comes with a note on where to switch the label on.",
        },
        {
          title: "Where your photos go",
          body: "Your photos and description are processed outside Canada. Videos are made with Seedance\u00a02.5 and opening frames with GPT Image\u00a02, both from other companies. Our Privacy Policy says who receives what. Files are kept at long, random web addresses, and anyone who has the exact address can open one.",
        },
        {
          title: "Your files stay yours",
          body: "You keep your rights to what you upload. We don’t sell your photos, videos or descriptions, and we don’t use them for advertising. They stay in your account until you ask us to delete them.",
        },
        {
          title: "What it doesn’t do",
          body: "It doesn’t film anything: the people and rooms in a video are made by AI, so you and your staff won’t be in it. A video is 15 or 30 seconds long. And it doesn’t post for you; you download the file and post it yourself.",
        },
      ],
      contactTitle: "Questions, or more videos?",
      contactBody: "Aivora is designed and developed in Canada, and we run it from Ontario. When you write to us, the team that builds it answers.",
      contactWrite: "Write to {email}",
    },
  },
  pilotForm: {
    label: "Ask for a call about working with our team for 30 days",
    name: "Your name (optional)",
    company: "Name of your shop",
    industry: "What you sell (optional)",
    industryPlaceholder: "e.g. bedding, home decor",
    contactGroup: "How to reach you (one is enough)",
    email: "Email",
    phone: "Phone",
    whatsapp: "WhatsApp",
    wechat: "WeChat",
    message: "Anything you’d like to discuss first (optional)",
    consent: "I agree that Aivora may contact me using the details above to discuss working together for 30 days. They won’t be used for anything else. We store these details in the United States until you ask us to delete them.",
    privacy: "Privacy Policy",
    submit: "Ask for a call",
    submitting: "Sending…",
    successBody: "We’ll write or call to set up a time.",
    companyRequired: "Add the name of your shop, so we know who is asking.",
    contactRequired: "Leave an email, a phone number or a WhatsApp number.",
    consentRequired: "Tick the consent box so we can contact you.",
    fieldInvalid: {
      email: "Check the email address.",
      phone: "Check the phone number. It should look like 416-555-0199.",
      whatsapp: "Check the WhatsApp number. It should look like +1 416-555-0199.",
      wechat: "Check the WeChat ID. It has only letters, numbers, underscores and hyphens.",
    },
    invalid: "Something doesn’t look right. Check the form and try again.",
    rateLimited: "Too many submissions. Try again in a little while.",
    rateLimitedContact: "You can also email {email}.",
    genericError: "That didn’t go through. Try again.",
    honeypot: "Leave this field empty",
  },
  leadPage: {
    metaTitle: "Bookings and quotes",
    defaultHeadline: "Book a visit or ask for a quote",
    defaultIntro: "Leave your number and tell us what you need. We’ll call to confirm a time.",
    fallbackBusiness: "the business",
    callUs: "Call us",
    services: "Services",
    region: "Service area",
    poweredBy: "Inquiry page by Aivora",
    privacy: "Privacy",
    language: "Language",
    gone: { title: "This page isn’t available", body: "Please contact the business that gave you the link." },
    broken: { title: "This page isn’t working right now.", body: "Reload it in a minute, or contact the business directly.", reload: "Reload the page" },
  },
  leadForm: {
    label: "Booking form",
    name: "Your name",
    phone: "Phone",
    email: "Email (optional)",
    service: "What you need",
    serviceOther: "Something else",
    servicePlaceholder: "e.g. blinds, deep clean",
    preferredTime: "Best time to reach you (optional)",
    source: "Where did you hear about us? (optional)",
    message: "Anything else (optional)",
    choose: "Choose",
    consent:
      "I agree that {business} receives these details and may call or email me about this request. Aivora, the service behind this page, stores them on their behalf, in the United States, until I ask for them to be deleted, and uses them for nothing else.",
    submit: "Send my request",
    submitting: "Sending…",
    successBody: "{business} has your request and will call or email you to set a time.",
    nameRequired: "Enter your name.",
    phoneInvalid: "Enter a phone number, such as 416-555-0199 or 416-555-0199 ext. 12.",
    consentRequired: "Tick the consent box so the business can contact you.",
    emailInvalid: "Check the email address, then try again.",
    rateLimited: "Too many submissions. Try again in a little while.",
    genericError: "That didn’t go through. Try again.",
    callFallback: "In a hurry? Call {phone}.",
    honeypot: "Leave this field empty",
  },
  leads: {
    title: "Inquiries",
    subtitle: "See where inquiries come from, get back to people and note where things stand.",
    openPage: "Open inquiry page",
    listTitle: "Inquiry log",
    listHint: "Your latest 200. Change the status as you follow up.",
    listEmpty: "No inquiries yet. Once your inquiry page is on, requests from it show up here. You can log phone calls below.",
    columns: {
      when: "Time",
      who: "Contact",
      service: "Request",
      source: "Source",
      status: "Status",
      actions: "Actions",
    },
    selfReported: "They said: {source}",
    wroteAgain: "Wrote again",
    wroteBefore: "Earlier",
    verified: "Verified",
    markVerified: "Mark as verified",
    unmarkVerified: "Mark as not verified",
    archive: "Archive",
    archiveTitle: "Archive the inquiry from {name}?",
    archiveBody: "Archived inquiries no longer count in your numbers. The record is kept.",
    confirmCancel: "Cancel",
    moveTo: "Move to",
    conflict: "This inquiry was just changed somewhere else. The page is up to date now. Try again.",
    actionFailed: "That didn’t save. Try again.",
    nameRequired: "Enter a name.",
    manualTitle: "Log an inquiry",
    manualHint: "Phone calls, walk-ins and referrals",
    manualName: "Customer name",
    manualService: "What the customer needs",
    manualSource: "How the customer found you (optional)",
    manualContactRequired: "Add a phone number or email so you can follow up.",
    manualSubmit: "Log it",
    manualCreated: "Logged.",
    manualDeduped: "An inquiry with the same contact arrived in the last 7 days, so the two were merged.",
    linksTitle: "Tracked links",
    linksHint: "One per channel: Instagram bio, Google Business, Facebook, QR code.",
    linksEmpty: "No tracked links yet.",
    linksDisabled: "You can make tracked links once your inquiry page is on.",
    linkLabel: "Name",
    linkLabelPlaceholder: "e.g. Instagram bio link",
    linkChannel: "Channel",
    linkDestination: "Send visitors to (optional)",
    linkDestinationHint: "Leave empty to use your inquiry page. To send people to your own website, write to us first so we can allow its address (https only).",
    linkCreate: "Create link",
    linkCreated: "Created.",
    linkCopy: "Copy",
    linkCopied: "Copied",
    linkArchive: "Disable",
    linkArchiveTitle: "Disable “{name}”?",
    linkArchiveBody: "A disabled link stops working, including anywhere it is already printed or posted. Click history is kept.",
    linkClicks: "Clicks",
    linkToPage: "Inquiry page",
    qrNote: "For a QR code, give this link to your print shop, or make the code on your phone.",
    destinationRejected: "We haven’t allowed that address yet. Write to us to add your website (https only).",
    pageTitle: "Inquiry page",
    pageAdminOnly: "To change the address or take the page down, write to {contact}.",
    pageWhat: "An inquiry page is a small page of your own where customers leave their number and say what they need. Put its link in your Instagram bio or on a flyer, and every request lands here.",
    pagePreview: "What your customers will see",
    pagePrepare: "Prepare your page",
    pageRequestFailed: "Your request didn’t go out. Try again.",
    pageNotEnabledHint: "We turn inquiry pages on for you and choose the address. Ask us, and we’ll be in touch. You can already fill in the content below.",
    pageRequest: "Ask us to turn it on",
    pageRequesting: "Sending…",
    pageRequested: "Request sent. We’ll get in touch once the page is on.",
    pageBusinessName: "Business name",
    pageHeadline: "Page title",
    pageIntro: "Introduction",
    pageServices: "Services",
    pageServicesHint: "One per line, up to 12, 60 characters each",
    pagePhone: "Phone (shown on your page)",
    pageRegion: "Service area",
    pageLocale: "Default page language",
    pageLocaleAuto: "The visitor’s language",
    pageSave: "Save",
    pageSaved: "Saved.",
    saving: "Saving…",
  },
  admin: {
    pilotTitle: "Pilot applications",
    pilotHint: "Admins only · read-only · latest 100",
    pilotEmpty: "No pilot applications yet.",
    pilotColumns: {
      when: "Time",
      who: "Applicant",
      contact: "Contact",
      business: "Business",
      source: "Source",
      message: "Message",
    },
    enableTitle: "Switch on an inquiry page",
    enableHint: "Admins only · /l/address and tracked links only work once switched on",
    lookupLabel: "Account email",
    lookup: "Look up",
    notFound: "No account with that email.",
    enabled: "Inquiry page live",
    slug: "Address",
    slugHint: "2–64 lowercase letters, digits or hyphens, e.g. sunny-shutter",
    allowedHosts: "Allowed merchant domains",
    allowedHostsHint: "One per line, domain only (e.g. www.example.com); https only",
    save: "Save",
    saved: "Saved.",
    slugTaken: "That address is taken.",
    slugReserved: "That address is reserved — pick another.",
    slugInvalid: "Invalid address: 2–64 lowercase letters, digits or hyphens, not starting or ending with a hyphen.",
    slugRequired: "Set an address before switching the page on.",
    hostsInvalid: "A domain is invalid: enter the domain only, without https:// or a path.",
    activeTitle: "Accounts with an address, or waiting for one",
    activeEmpty: "No inquiry pages switched on yet.",
    requestedOn: "Asked on {date}",
  },
  statuses: {
    NEW: "New",
    CONTACTED: "Contacted",
    BOOKED: "Booked",
    WON: "Won",
    LOST: "Lost",
  },
  sources: {
    lead_page: "Inquiry page",
    tracked_link: "Tracked link",
    booth: "Booth",
    manual: "Logged by hand",
  },
  channels: {
    ig_bio: "Instagram bio",
    google_business: "Google Business",
    facebook: "Facebook",
    qr: "QR code",
    other: "Other channel",
  },
  selfReported: {
    instagram: "Instagram",
    facebook: "Facebook",
    google: "Google Search / Maps",
    tiktok: "TikTok",
    xiaohongshu: "Xiaohongshu",
    wechat: "WeChat",
    referral: "Friend or referral",
    other: "Other",
  },
  preferredTimes: {
    weekday_daytime: "Weekday daytime",
    weekday_evening: "Weekday evening",
    weekend: "Weekend",
    anytime: "Any time",
  },
  spend: {
    none: "Nothing yet",
    under_300: "Under CA$300",
    "300_1000": "CA$300–1,000",
    over_1000: "Over CA$1,000",
    unsure: "Prefer not to say",
  },
};

/** 法文（魁北克）。除管理员面板外每一条都必须有，漏一条编译就报错；面板只有我们自己看，显示英文。 */
const FR: Omit<GrowthCopy, "admin"> = {
  landing: {
    metaTitle: "Aivora · Des publicités vidéo à partir de vos photos",
    metaDescription:
      "Transformez quelques photos en publicité vidéo de 15 ou 30\u00a0secondes. Vous approuvez d’abord le scénario et l’image d’ouverture. Conçu et développé au Canada.",
    home: "Accueil Aivora",
    signIn: "Se connecter",
    backToVideos: "Revenir à mes vidéos",
    trial: "Créer mes vidéos gratuites",
    applyTitle: "Après l’essai gratuit\u00a0: un projet pilote de 30\u00a0jours",
    privacy: "Confidentialité",
    terms: "Conditions",
    contact: "Nous joindre",
    footerNav: "Politiques et coordonnées",
    footerOrigin: "Conçu et développé au Canada. Exploité depuis l’Ontario.",
    footerAi: "Les vidéos et les images de cette page sont générées par\u00a0IA.",
    showroom: {
      nav: { label: "Sur cette page", samples: "Exemples", how: "Fonctionnement", apply: "Après l’essai" },
      heroTitle: "Transformez vos photos de\u00a0produits en publicité\u00a0vidéo",
      heroLead:
        "Ajoutez quelques photos et approuvez le scénario. Vous recevez une pub de 15 ou 30\u00a0secondes pour Instagram, Facebook ou TikTok, avec musique, sous-titres et voix en français, en anglais ou en mandarin.",
      heroNote: "3\u00a0vidéos par mois, sans carte de crédit. Conçu\u00a0et\u00a0développé\u00a0au\u00a0Canada.",
      ctaSamples: "Voir des exemples",
      heroAlt: "Une table de bois clair près d’une grande fenêtre, en lumière naturelle. Une couverture gris-vert pliée est posée à côté d’une petite photo du produit et d’un téléphone, debout dans un socle en chêne, qui diffuse la publicité vidéo de la couverture.",
      sceneLabel: "Décor, couverture et pub générés par\u00a0IA. Pub faite avec Aivora.",
      samplesTitle: "Trois publicités réalisées avec Aivora",
      samplesBody:
        "Des publicités de 15\u00a0secondes pour les rideaux de SunnyShutter, présentées ici sans son ni sous-titres; la vôtre aura une voix, de la musique et des sous-titres. Nous utilisons aujourd’hui un modèle d’IA plus récent. SunnyShutter est une entreprise qui nous est affiliée\u00a0: ce n’est donc pas un avis indépendant.",
      samples: {
        problem: { title: "Le soleil du matin", body: "On part du problème, puis on montre la solution." },
        before_after: { title: "De la clarté au noir", body: "Un avant-après dans la même pièce." },
        result: { title: "Le résultat d’abord", body: "La pièce terminée, puis le tissu de près." },
      },
      play: "Lire",
      trialNote: "{n}\u00a0vidéos par mois sont gratuites. Sans carte de crédit.",
      exampleTitle: "Un exemple, du début à la fin",
      exampleBody:
        "Cette couverture est notre propre produit d’essai, et même ses deux images de départ ont été générées par\u00a0IA. Pour votre publicité, vous partez de photos de votre vrai produit.",
      stages: {
        photos: { title: "Des images du produit", body: "D’une à six photos. De face, de côté et un gros plan, c’est l’idéal." },
        words: {
          title: "Une phrase ou deux pour le décrire",
          typed: "Couverture réversible en molleton. Un côté doux comme du velours, l’autre en sherpa.",
          body: "Aivora peut aussi rédiger ce texte à partir des photos.",
        },
        script: {
          title: "Le scénario, quelques minutes plus tard",
          body: "Plan par plan, avec chaque réplique. Vous pouvez corriger chacune. Cette étape ne compte pas comme une vidéo.",
        },
        frame: { title: "L’image d’ouverture", body: "Vous en choisissez une parmi deux\u00a0: la vidéo part de là." },
        film: {
          title: "La vidéo, de 10 à 15\u00a0minutes plus tard",
          body: "Parfois, il faut plus d’une demi-heure; vous pouvez fermer la page. Vous téléchargez le fichier et le publiez vous-même\u00a0: Aivora n’a pas accès à vos comptes.",
        },
      },
      scriptSample: {
        inputAlts: [
          "Une couverture verte pliée, un coin relevé sur le côté blanc en sherpa",
          "Gros plan sur la bordure cousue entre les deux côtés",
        ],
        frameAlt: "Une main s’approche de la couverture pliée sur un sofa",
        meta: "Couverture réversible en molleton, 15\u00a0secondes, 6\u00a0plans",
        shots: [
          { time: "0–2\u00a0s", action: "Une main s’enfonce dans le molleton", line: "La toucher, c’est l’adopter!" },
          { time: "2–4\u00a0s", action: "Les doigts effleurent le poil et laissent une trace plus foncée", line: "D’un côté, tout velours." },
          { time: "4–7\u00a0s", action: "Un coin se retourne; la main serre le sherpa à l’intérieur", line: "De l’autre côté\u00a0: du sherpa." },
          { time: "7–10\u00a0s", action: "Deux mains secouent la couverture jusqu’à ce qu’elle remplisse l’image", line: null },
          { time: "10–13\u00a0s", action: "Vue de dos, elle s’enveloppe et se laisse tomber dans le sofa", line: "Emmitouflez-vous, le sofa devient un nid." },
          { time: "13–15\u00a0s", action: "La couverture pliée repose sur le sofa; une main la tapote", line: "Elle est à vous dès aujourd’hui!" },
        ],
        noLine: "Aucune réplique, seulement la musique",
        allShots: "Les {n}\u00a0plans",
        filmNote: "La narration originale est en mandarin. Pour cette page, nous avons coupé le son, réécrit les sous-titres en français et retiré la carte de fin. Pour votre vidéo, vous choisissez le français, l’anglais ou le mandarin.",
      },
      costTitle: "Combien ça coûte",
      cost: {
        free: {
          name: "{n}\u00a0vidéos par mois",
          price: "Gratuit",
          body: "Sans carte de crédit. Une vidéo qui échoue ou que vous annulez ne compte pas. Vous en recevez de nouvelles le 1er de chaque mois.",
        },
        team: {
          name: "Un projet pilote de 30\u00a0jours avec notre équipe",
          price: "Prix convenu avec chaque commerce",
          body: "Pour les commerces qui veulent plus de {n}\u00a0vidéos par mois, ou de l’aide pour les faire. Tout commence par un court appel. Nous nous entendons sur le travail et sur le prix avant de commencer; il n’y a pas encore de grille de prix.",
        },
      },
      trustTitle: "Bon à savoir",
      trust: [
        {
          title: "L’IA se trompe parfois",
          body: "Certains détails d’un produit peuvent être mal rendus\u00a0: regardez chaque vidéo avant de la publier. Si quelque chose cloche, vous pouvez la refaire sans qu’elle compte comme une vidéo de plus, jusqu’à la limite du mois.",
        },
        {
          title: "Les plateformes demandent une mention IA",
          body: "TikTok, Instagram, Facebook et YouTube demandent d’indiquer qu’une vidéo réaliste est générée par\u00a0IA. Chaque vidéo terminée est accompagnée d’une note qui dit où activer cette mention.",
        },
        {
          title: "Qui crée les vidéos, et où vont vos photos",
          body: "Les vidéos sont créées avec Seedance\u00a02.5 et les images d’ouverture avec GPT Image\u00a02, deux modèles d’IA d’autres entreprises. Pour ça, vos photos et votre description sont traitées à l’extérieur du Canada. Notre politique de confidentialité nomme les entreprises qui les reçoivent. Les fichiers sont conservés à de longues adresses Web aléatoires\u00a0: toute personne qui a l’adresse exacte peut en ouvrir un.",
        },
        {
          title: "Vos fichiers restent à vous",
          body: "Vous conservez vos droits sur ce que vous téléversez. Nous ne vendons ni vos photos, ni vos vidéos, ni vos descriptions, et nous ne les utilisons pas à des fins publicitaires. Elles restent dans votre compte jusqu’à ce que vous nous demandiez de les supprimer.",
        },
        {
          title: "Ce qu’Aivora ne fait pas",
          body: "Aivora ne filme rien\u00a0: les personnes et les lieux d’une vidéo sont générés par\u00a0IA, et ni vous ni votre équipe n’y apparaîtrez. Une vidéo dure 15 ou 30\u00a0secondes. Aivora ne publie pas non plus à votre place; vous téléchargez le fichier et vous le publiez vous-même.",
        },
      ],
      contactTitle: "Une question, ou besoin de plus de vidéos?",
      contactBody: "Aivora est conçu et développé au Canada, et nous l’exploitons depuis l’Ontario. L’équipe qui le développe est aussi celle qui répond à vos messages.",
      contactWrite: "Écrivez-nous à {email}",
    },
  },
  pilotForm: {
    label: "Demande de projet pilote",
    name: "Votre nom (facultatif)",
    company: "Nom de votre commerce",
    industry: "Ce que vous vendez (facultatif)",
    industryPlaceholder: "p. ex. literie, décoration",
    contactGroup: "Vos coordonnées (au moins une)",
    email: "Courriel",
    phone: "Téléphone",
    whatsapp: "WhatsApp",
    wechat: "WeChat",
    message: "De quoi aimeriez-vous parler d’abord? (facultatif)",
    consent: "J’accepte qu’Aivora communique avec moi aux coordonnées ci-dessus pour discuter d’un projet pilote. Elles ne serviront à rien d’autre. Elles sont conservées aux États-Unis jusqu’à ce que je demande leur suppression.",
    privacy: "Politique de confidentialité",
    submit: "Demander un appel",
    submitting: "Envoi en cours…",
    successBody: "Nous vous appellerons ou vous écrirons pour convenir d’un moment.",
    companyRequired: "Indiquez le nom de votre commerce, pour que nous sachions qui nous écrit.",
    contactRequired: "Laissez-nous une adresse courriel, un numéro de téléphone ou un numéro WhatsApp.",
    consentRequired: "Cochez la case de consentement pour que nous puissions vous joindre.",
    fieldInvalid: {
      email: "Vérifiez l’adresse courriel.",
      phone: "Vérifiez le numéro de téléphone. Il devrait ressembler à 514\u00a0555-0199.",
      whatsapp: "Vérifiez le numéro WhatsApp. Il devrait ressembler à +1\u00a0514\u00a0555-0199.",
      wechat: "Vérifiez l’identifiant WeChat. Il contient seulement des lettres, des chiffres, des traits de soulignement et des traits d’union.",
    },
    invalid: "Un champ semble incorrect. Vérifiez le formulaire, puis réessayez.",
    rateLimited: "Trop de demandes en peu de temps. Réessayez un peu plus tard.",
    rateLimitedContact: "Vous pouvez aussi nous écrire à {email}.",
    genericError: "La demande n’a pas été envoyée. Réessayez.",
    honeypot: "Laissez ce champ vide",
  },
  leadPage: {
    metaTitle: "Rendez-vous et soumissions",
    defaultHeadline: "Demandez une soumission ou un rendez-vous",
    defaultIntro: "Laissez votre numéro et dites-nous ce qu’il vous faut. Nous vous appellerons pour convenir d’un moment.",
    fallbackBusiness: "l’entreprise",
    callUs: "Appelez-nous",
    services: "Services",
    region: "Région desservie",
    poweredBy: "Page de demandes créée avec Aivora",
    privacy: "Confidentialité",
    language: "Langue",
    gone: { title: "Cette page n’est pas disponible", body: "Communiquez avec l’entreprise qui vous a donné le lien." },
    broken: { title: "Cette page ne fonctionne pas pour l’instant.", body: "Actualisez-la dans une minute, ou communiquez directement avec l’entreprise.", reload: "Actualiser la page" },
  },
  leadForm: {
    label: "Formulaire de rendez-vous",
    name: "Votre nom",
    phone: "Téléphone",
    email: "Courriel (facultatif)",
    service: "Ce qu’il vous faut",
    serviceOther: "Autre chose",
    servicePlaceholder: "p. ex. stores, grand ménage",
    preferredTime: "Meilleur moment pour vous joindre (facultatif)",
    source: "Comment avez-vous entendu parler de nous? (facultatif)",
    message: "Autre chose à ajouter? (facultatif)",
    choose: "Choisir",
    consent:
      "J’accepte que {business} reçoive ces renseignements et communique avec moi par téléphone ou par courriel au sujet de cette demande. Aivora, le service qui fait fonctionner cette page, les conserve pour le compte de l’entreprise, aux États-Unis, jusqu’à ce que je demande leur suppression, et ne s’en sert pour rien d’autre.",
    submit: "Envoyer ma demande",
    submitting: "Envoi en cours…",
    successBody: "C’est noté\u00a0: {business} a reçu votre demande et communiquera avec vous pour convenir d’un moment.",
    nameRequired: "Entrez votre nom.",
    phoneInvalid: "Entrez un numéro de téléphone, p. ex. 514 555-0199 ou 514 555-0199, poste 12.",
    consentRequired: "Cochez la case de consentement pour que l’entreprise puisse vous joindre.",
    emailInvalid: "Vérifiez l’adresse courriel, puis réessayez.",
    rateLimited: "Trop de demandes en peu de temps. Réessayez un peu plus tard.",
    genericError: "La demande n’a pas été envoyée. Réessayez.",
    callFallback: "C’est urgent? Appelez au {phone}.",
    honeypot: "Laissez ce champ vide",
  },
  leads: {
    title: "Demandes",
    subtitle: "Voyez d’où vient chaque demande, rappelez vos clients et notez où vous en êtes.",
    openPage: "Ouvrir la page de demandes",
    listTitle: "Liste des demandes",
    listHint: "Vos 200\u00a0demandes les plus récentes. Changez l’état à mesure que vous faites le suivi.",
    listEmpty:
      "Aucune demande pour l’instant. Une fois votre page en ligne, les formulaires envoyés s’affichent ici automatiquement; notez ci-dessous les demandes reçues par téléphone.",
    columns: {
      when: "Date",
      who: "Contact",
      service: "Besoin",
      source: "Source",
      status: "État",
      actions: "Actions",
    },
    selfReported: "D’après le client\u00a0: {source}",
    wroteAgain: "A réécrit",
    wroteBefore: "Avant",
    verified: "Vérifiée",
    markVerified: "Marquer comme vérifiée",
    unmarkVerified: "Retirer la vérification",
    archive: "Archiver",
    archiveTitle: "Archiver la demande de {name}?",
    archiveBody: "Une demande archivée ne compte plus dans vos chiffres. Elle est conservée.",
    confirmCancel: "Annuler",
    moveTo: "Passer à",
    conflict: "Cette demande vient d’être modifiée; la page est à jour. Réessayez.",
    actionFailed: "Le changement n’a pas été enregistré. Réessayez.",
    nameRequired: "Entrez un nom.",
    manualTitle: "Noter une demande",
    manualHint: "Appels, visites en magasin et recommandations",
    manualName: "Nom du client",
    manualService: "Ce dont le client a besoin",
    manualSource: "Comment le client vous a trouvé (facultatif)",
    manualContactRequired: "Ajoutez un numéro de téléphone ou une adresse courriel pour pouvoir faire un suivi.",
    manualSubmit: "Enregistrer",
    manualCreated: "Demande notée.",
    manualDeduped: "Une demande avec les mêmes coordonnées est arrivée au cours des 7\u00a0derniers jours; les deux ont été fusionnées.",
    linksTitle: "Liens de suivi",
    linksHint: "Un lien par canal\u00a0: bio Instagram, fiche Google, Facebook, code QR.",
    linksEmpty: "Aucun lien de suivi pour l’instant.",
    linksDisabled: "Vous pourrez créer des liens de suivi une fois votre page de demandes en ligne.",
    linkLabel: "Nom",
    linkLabelPlaceholder: "p. ex. lien de la bio Instagram",
    linkChannel: "Canal",
    linkDestination: "Diriger les visiteurs vers (facultatif)",
    linkDestinationHint:
      "Laissez vide pour utiliser votre page de demandes. Pour diriger les gens vers votre site, écrivez-nous d’abord\u00a0: nous autoriserons son adresse (https seulement).",
    linkCreate: "Créer le lien",
    linkCreated: "Lien créé.",
    linkCopy: "Copier",
    linkCopied: "Copié",
    linkArchive: "Désactiver",
    linkArchiveTitle: "Désactiver «\u00a0{name}\u00a0»?",
    linkArchiveBody: "Un lien désactivé ne fonctionne plus, même là où il est déjà imprimé ou publié. L’historique des clics est conservé.",
    linkClicks: "Clics",
    linkToPage: "Page de demandes",
    qrNote: "Code QR\u00a0: donnez le lien à votre imprimeur ou créez un code QR avec votre téléphone.",
    destinationRejected: "Cette adresse n’est pas encore autorisée. Écrivez-nous pour ajouter votre site (https seulement).",
    pageTitle: "Page de demandes",
    pageAdminOnly: "Pour changer l’adresse ou retirer la page, écrivez à {contact}.",
    pageWhat: "Une page de demandes, c’est une petite page à vous où vos clients laissent leur numéro et disent ce qu’il leur faut. Mettez son lien dans votre bio Instagram ou sur un dépliant\u00a0: chaque demande arrive ici.",
    pagePreview: "Ce que vos clients verront",
    pagePrepare: "Préparer votre page",
    pageRequestFailed: "Votre demande n’a pas été envoyée. Réessayez.",
    pageNotEnabledHint:
      "Aivora met votre page en ligne et lui attribue une adresse\u00a0: demandez l’activation et nous communiquerons avec vous. Vous pouvez déjà remplir le formulaire ci-dessous.",
    pageRequest: "Demander l’activation",
    pageRequesting: "Envoi en cours…",
    pageRequested: "Demande envoyée · nous communiquerons avec vous quand la page sera en ligne",
    pageBusinessName: "Nom de l’entreprise",
    pageHeadline: "Titre de la page",
    pageIntro: "Présentation",
    pageServices: "Services",
    pageServicesHint: "Un par ligne, 12 au maximum, 60\u00a0caractères chacun",
    pagePhone: "Téléphone (affiché sur votre page)",
    pageRegion: "Région desservie",
    pageLocale: "Langue par défaut de la page",
    pageLocaleAuto: "Selon la langue du visiteur",
    pageSave: "Enregistrer",
    pageSaved: "Enregistré.",
    saving: "Enregistrement…",
  },
  statuses: {
    NEW: "Nouvelle",
    CONTACTED: "Contactée",
    BOOKED: "Rendez-vous pris",
    WON: "Conclue",
    LOST: "Perdue",
  },
  sources: {
    lead_page: "Page de demandes",
    tracked_link: "Lien de suivi",
    booth: "Kiosque",
    manual: "Notée à la main",
  },
  channels: {
    ig_bio: "Bio Instagram",
    google_business: "Fiche Google",
    facebook: "Facebook",
    qr: "Code QR",
    other: "Autre canal",
  },
  selfReported: {
    instagram: "Instagram",
    facebook: "Facebook",
    google: "Google ou Google Maps",
    tiktok: "TikTok",
    xiaohongshu: "Xiaohongshu",
    wechat: "WeChat",
    referral: "Recommandation",
    other: "Autre",
  },
  preferredTimes: {
    weekday_daytime: "En semaine, le jour",
    weekday_evening: "En semaine, le soir",
    weekend: "La fin de semaine",
    anytime: "N’importe quand",
  },
  spend: {
    none: "Rien pour l’instant",
    under_300: "Moins de 300\u00a0$",
    "300_1000": "De 300 à 1\u00a0000\u00a0$",
    over_1000: "Plus de 1\u00a0000\u00a0$",
    unsure: "Je préfère ne pas le dire",
  },
};

const COPY: Record<Locale, GrowthCopy> = { "en-US": EN, "fr-CA": { ...FR, admin: EN.admin }, "zh-CN": ZH };

export function getGrowthCopy(locale: Locale): GrowthCopy {
  return COPY[locale];
}

/** 简单占位替换：{key} → value。 */
export function fillGrowth(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match,
  );
}

/** 已知 key 走翻译，未知值（旧数据、自由文本）原样显示。 */
export function labelFor<T extends string>(table: Record<T, string>, value: string | null | undefined): string | null {
  if (!value) return null;
  return Object.prototype.hasOwnProperty.call(table, value) ? table[value as T] : value;
}

/** 试点申请同意文本（落库进 consentJson.text）。 */
export function pilotConsentText(locale: Locale): string {
  return getGrowthCopy(locale).pilotForm.consent;
}

/** 询盘页同意文本（带商家名）。 */
export function leadConsentText(locale: Locale, business: string): string {
  return fillGrowth(getGrowthCopy(locale).leadForm.consent, { business });
}
