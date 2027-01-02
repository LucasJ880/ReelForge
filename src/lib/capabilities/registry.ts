/**
 * C4 · 能力注册表：一份表回答「哪些 AI 能力现在在工作、哪些暂停、暂停时系统改用什么」。
 *
 * 背景（1025 真机验收）：OpenAI 账户 429「no credits」时，写作静默退回模板、
 * Logo 失败——客户一个都看不见。现在每个能力一条状态，
 * 由每小时探测 + 生产调用实时回写（capability-status-service / capability-probe-service）维护，
 * 界面只从这里取词与判定。
 *
 * 纯数据 + 纯函数，不引任何服务端模块：'use client' 组件与服务端页面都能安全引用
 * （client-bundle-safety 与 capability-registry 测试守着这一点）。
 *
 * 能力键说明：
 *  - image    = 故事板出图（Shuyu 图像线路）
 *  - graphics = Logo 生成（OpenAI 图像模型，经 getAiProvider().generateImages）——
 *               与 image 分开，是因为两者走不同供应商，一个能用不代表另一个能用。
 */

export const CAPABILITY_KEYS = [
  "text",
  "vision",
  "image",
  "graphics",
  "video",
  "email",
] as const;
export type CapabilityKey = (typeof CAPABILITY_KEYS)[number];

/**
 * 登记在册的能力键都是真在用的：状态页全列，状态翻转都发运维告警。
 * CapabilityStatus 表里还有已下线能力的旧行（voice、stock、scrape、cutout、moderation），读的时候
 * 被 isCapabilityKey 过滤掉（rowToCapabilityRecord 返回 null），不进任何页面。
 */

export const CAPABILITY_STATUSES = ["available", "degraded", "unavailable", "not_configured"] as const;
export type CapabilityStatus = (typeof CAPABILITY_STATUSES)[number];

/** 粗粒度原因：只用来挑文案与给运维定位，不含任何供应商原始报错。 */
export const CAPABILITY_REASONS = [
  "ok",
  "unchecked",
  "quota",
  "auth",
  "permission",
  "rate_limited",
  "upstream",
  "contract_drift",
  "not_configured",
  "unknown",
] as const;
export type CapabilityReason = (typeof CAPABILITY_REASONS)[number];

/** 这条状态从哪来：定时探测 / 生产调用回写 / 由其它能力推断 / 只看配置。 */
export type CapabilitySource = "probe" | "runtime" | "derived" | "config";

import type { Locale } from "@/i18n/config";

/** 同一句话的三种语言。能力视图整份交给客户端（/api/capabilities），由页面按自己的语言取。 */
type Words = Record<Locale, string>;

/** 只给运维看的细节：不进客户视图，也不许放 key、请求体或完整报错。 */
export type CapabilityDetail = {
  provider?: string;
  httpStatus?: number;
  model?: string;
  /** ≤160 字的脱敏说明 */
  note?: string;
  /** Shuyu 余额（积分） */
  balancePoints?: number;
};

/** 一条能力的持久状态（CapabilityStatus 表一行的领域形状）。 */
export type CapabilityRecord = {
  key: CapabilityKey;
  status: CapabilityStatus;
  reason: CapabilityReason;
  source: CapabilitySource;
  checkedAt: string;
  failingSince: string | null;
  detail?: CapabilityDetail;
};

/** 一次观测（探测或生产调用）的结论。 */
export type CapabilityObservation = {
  status: CapabilityStatus;
  reason: CapabilityReason;
  detail?: CapabilityDetail;
};

export function isCapabilityKey(value: unknown): value is CapabilityKey {
  return typeof value === "string" && (CAPABILITY_KEYS as readonly string[]).includes(value);
}

export function isCapabilityStatus(value: unknown): value is CapabilityStatus {
  return typeof value === "string" && (CAPABILITY_STATUSES as readonly string[]).includes(value);
}

export function isCapabilityReason(value: unknown): value is CapabilityReason {
  return typeof value === "string" && (CAPABILITY_REASONS as readonly string[]).includes(value);
}

/** 「出问题了」：不稳定与暂停算，未开通不算（那是配置，不是故障）。 */
export function isFailingStatus(status: CapabilityStatus): boolean {
  return status === "degraded" || status === "unavailable";
}

/** 挡住功能的状态：暂停与未开通。 */
export function isBlockingStatus(status: CapabilityStatus): boolean {
  return status === "unavailable" || status === "not_configured";
}

/* ── 文案 ───────────────────────────────────────────────────────────── */

type CapabilityCopy = {
  label: Words;
  messages: Record<CapabilityStatus, Words>;
};

/// 对客户写明的模型名，这张表里各只写一处。出图那个 2027-02-10 之前要换（OPENING_FRAME_IMAGE_MODELS），换的时候改这一行
const OPENING_FRAME_MODEL = "GPT Image 2";
const VIDEO_MODEL = "Seedance 2.5";

/**
 * 每个能力 × 每种状态一句人话：说清楚还有什么能用、系统改用什么。
 * 不写供应商名（客户文案门禁）；2026-11-17 起按用户要求写明实际用的模型。恢复后自动启用的一律写明。
 * 句子里的状态词（en pause / instable / configurée）和状态词典 state-vocab 的记号用同一套。
 */
export const CAPABILITY_COPY: Record<CapabilityKey, CapabilityCopy> = {
  text: {
    label: { "en-US": "Script writing", "fr-CA": "Écriture des scénarios", "zh-CN": "写脚本" },
    messages: {
      available: {
        "en-US": "Script writing is on: our AI director writes your scripts.",
        "fr-CA": "L’écriture des scénarios fonctionne\u00a0: notre réalisateur IA écrit vos scénarios.",
        "zh-CN": "写脚本正常。",
      },
      degraded: {
        "en-US":
          "Script writing is having trouble: a script may take longer, or fail now and then. If one fails, try again; it doesn’t use up a video.",
        "fr-CA":
          "L’écriture des scénarios est instable\u00a0: un scénario peut prendre plus de temps, ou échouer à l’occasion. Un essai qui échoue ne compte pas dans vos vidéos du mois; il suffit de réessayer.",
        "zh-CN": "写脚本不稳定：可能慢一些，偶尔写不成；写不成不算条数，再点一次就行。",
      },
      unavailable: {
        "en-US": "Script writing is paused: scripts can’t be written right now. It will come back on its own.",
        "fr-CA": "L’écriture des scénarios est en pause\u00a0: aucun scénario ne peut être écrit pour l’instant. Revenez un peu plus tard.",
        "zh-CN": "写脚本暂停：现在写不了，恢复后就能用。",
      },
      not_configured: {
        "en-US": "Script writing isn’t set up yet, so scripts can’t be written.",
        "fr-CA": "L’écriture des scénarios n’est pas encore configurée\u00a0: aucun scénario ne peut être écrit.",
        "zh-CN": "写脚本未开通。",
      },
    },
  },
  vision: {
    label: { "en-US": "AI photo reading", "fr-CA": "Analyse des photos par IA", "zh-CN": "看商品图" },
    messages: {
      /// 只写现在真在用的事：写镜头脚本之前看商品图。
      available: {
        "en-US": "Photo reading is on: the AI looks at your product photos before it writes, so the script describes your product.",
        "fr-CA": "L’analyse des photos fonctionne\u00a0: l’IA regarde les photos de votre produit avant d’écrire le scénario.",
        "zh-CN": "看商品图正常：写脚本之前，AI 会先看你的照片。",
      },
      degraded: {
        "en-US":
          "Photo reading is having trouble: now and then your photos can’t be read and the script fails. If that happens, try again; it doesn’t use up a video.",
        "fr-CA":
          "L’analyse des photos est instable\u00a0: il arrive que vos photos ne puissent pas être lues et que le scénario échoue. Un essai qui échoue ne compte pas dans vos vidéos du mois; il suffit de réessayer.",
        "zh-CN": "看商品图不稳定：偶尔看不成，脚本也就写不成；不算条数，再点一次就行。",
      },
      unavailable: {
        "en-US":
          "Photo reading is paused: scripts are written from your product photos, so they can’t be written right now. It will come back on its own, and finished videos aren’t affected.",
        "fr-CA":
          "L’analyse des photos est en pause. Comme le scénario s’écrit à partir de vos photos, aucun ne peut être écrit pour l’instant. Revenez un peu plus tard; vos vidéos terminées ne sont pas touchées.",
        "zh-CN": "看商品图暂停：脚本也写不了，恢复后就能用。做好的视频不受影响。",
      },
      not_configured: {
        "en-US": "Photo reading isn’t set up yet, so scripts can’t be written.",
        "fr-CA": "L’analyse des photos n’est pas encore configurée\u00a0: aucun scénario ne peut être écrit.",
        "zh-CN": "看商品图未开通，现在写不了脚本。",
      },
    },
  },
  image: {
    label: {
      "en-US": `Opening frames (${OPENING_FRAME_MODEL})`,
      "fr-CA": `Images d’ouverture (${OPENING_FRAME_MODEL})`,
      "zh-CN": `画开场画面（${OPENING_FRAME_MODEL}）`,
    },
    messages: {
      available: {
        "en-US": "Opening frames are being made as usual.",
        "fr-CA": "La création des images d’ouverture fonctionne normalement.",
        "zh-CN": "画开场画面正常。",
      },
      degraded: {
        "en-US": "Opening frames are having trouble: they may take longer, or fail now and then. You can redraw a frame that fails.",
        "fr-CA":
          "La création des images d’ouverture est instable\u00a0: elles peuvent prendre plus de temps, ou échouer à l’occasion. Une image qui échoue peut être refaite seule.",
        "zh-CN": "画开场画面不稳定：可能慢一些，或者有一张画不成；没画成的那张可以单独重画。",
      },
      unavailable: {
        "en-US": "Opening frames are paused, and the ones you already have are kept. This will come back on its own.",
        "fr-CA": "La création des images d’ouverture est en pause. Celles que vous avez déjà sont conservées. Revenez un peu plus tard.",
        "zh-CN": "画开场画面暂停：画好的都留着，恢复后就能接着画。",
      },
      not_configured: {
        "en-US": "Opening frames aren’t set up yet.",
        "fr-CA": "La création des images d’ouverture n’est pas encore configurée.",
        "zh-CN": "画开场画面未开通。",
      },
    },
  },
  graphics: {
    label: { "en-US": "Logos", "fr-CA": "Logos", "zh-CN": "Logo" },
    messages: {
      available: {
        "en-US": "Logo making is on: logos are drawn by AI.",
        "fr-CA": "La création de logos fonctionne\u00a0: ils sont dessinés par l’IA.",
        "zh-CN": "Logo 生成正常：Logo 由 AI 出图。",
      },
      degraded: {
        "en-US": "Logo making is having trouble and may take longer. Logos you already have are kept.",
        "fr-CA": "La création de logos est instable et peut prendre plus de temps. Ceux que vous avez déjà sont conservés.",
        "zh-CN": "Logo 生成不稳定：可能变慢；已出的 Logo 都保留。",
      },
      unavailable: {
        "en-US":
          "Logo making is paused. For now, you can upload a logo you already have on the Brand page. Scripts, opening frames and videos aren’t affected.",
        "fr-CA":
          "La création de logos est en pause. En attendant, vous pouvez téléverser un logo existant dans la page Marque. Les scénarios, les images d’ouverture et les vidéos ne sont pas touchés.",
        "zh-CN":
          "Logo 生成暂停：可以先在品牌页上传现有 Logo；已出的 Logo 都保留，恢复后自动启用。脚本、开场画面和视频不受影响。",
      },
      not_configured: {
        "en-US": "Logo making isn’t set up yet. You can upload a logo you already have on the Brand page.",
        "fr-CA": "La création de logos n’est pas encore configurée. Vous pouvez téléverser un logo existant dans la page Marque.",
        "zh-CN": "Logo 生成未开通：可以在品牌页上传现有 Logo。",
      },
    },
  },
  video: {
    label: {
      "en-US": `Video creation (${VIDEO_MODEL})`,
      "fr-CA": `Création de vidéos (${VIDEO_MODEL})`,
      "zh-CN": `做视频（${VIDEO_MODEL}）`,
    },
    messages: {
      available: {
        "en-US": "Videos are being made as usual.",
        "fr-CA": "La création de vidéos fonctionne normalement.",
        "zh-CN": "做视频正常。",
      },
      /// 不承诺「已切换备用线路」（生产没有可切的备用套餐），也不承诺「正在自动重试」：没做成的片自动再做一次的开关缺省是关的。
      degraded: {
        "en-US":
          "Video creation is having trouble: a video may take longer, not start, or fail. One that doesn’t get made doesn’t count toward your videos this month; try again in a few minutes. Finished videos aren’t affected.",
        "fr-CA":
          "La création de vidéos est instable\u00a0: une vidéo peut prendre plus de temps, ne pas démarrer ou échouer. Une vidéo qui n’a pas pu être créée ne compte pas dans vos vidéos du mois; réessayez dans quelques minutes. Vos vidéos terminées ne sont pas touchées.",
        "zh-CN": "做视频不稳定：可能慢一些、开始不了，或者做不成；没做成的不算条数，过几分钟再试一次。做好的视频不受影响。",
      },
      unavailable: {
        "en-US":
          "Video creation is paused: new videos can’t be started right now. It will come back on its own, and finished videos aren’t affected.",
        "fr-CA":
          "La création de vidéos est en pause\u00a0: aucune nouvelle vidéo ne peut être lancée pour l’instant. Revenez un peu plus tard; vos vidéos terminées ne sont pas touchées.",
        "zh-CN": "做视频暂停：现在开始不了新的，恢复后就能用。做好的视频不受影响。",
      },
      not_configured: {
        "en-US": "Video creation isn’t set up yet.",
        "fr-CA": "La création de vidéos n’est pas encore configurée.",
        "zh-CN": "做视频未开通。",
      },
    },
  },
  email: {
    label: { "en-US": "Email alerts", "fr-CA": "Alertes par courriel", "zh-CN": "邮件通知" },
    messages: {
      /// 2026-12 起片子做好了 / 没做成也发邮件，不再只有新询盘
      available: {
        "en-US": "Email alerts are on: we write to you when a video is ready and when a new inquiry comes in.",
        "fr-CA": "Les alertes par courriel fonctionnent\u00a0: nous vous écrivons quand une vidéo est prête et quand une nouvelle demande arrive.",
        "zh-CN": "邮件通知正常：片子做好了、有新询盘都会发邮件提醒。",
      },
      degraded: {
        "en-US": "Email alerts are having trouble: some may arrive late. The counters in the menu stay up to date.",
        "fr-CA": "Les alertes par courriel sont instables\u00a0: certaines peuvent arriver en retard. Les compteurs du menu, eux, restent à jour.",
        "zh-CN": "邮件通知不稳定：有的会晚到，菜单上的数字照常更新。",
      },
      unavailable: {
        "en-US": "Email alerts are paused: no emails are going out right now. The counters in the menu still show what’s new.",
        "fr-CA": "Les alertes par courriel sont en pause\u00a0: aucun courriel ne part pour l’instant. Les compteurs du menu montrent toujours ce qu’il y a de nouveau.",
        "zh-CN": "邮件通知暂停：现在发不出邮件，菜单上的数字照常提醒。",
      },
      not_configured: {
        "en-US": "Email alerts aren’t set up yet. The counters in the menu show what’s new.",
        "fr-CA": "Les alertes par courriel ne sont pas encore configurées. Les compteurs du menu montrent ce qu’il y a de nouveau.",
        "zh-CN": "邮件通知未开通：有新消息，看菜单上的数字。",
      },
    },
  },
};

/* ── 功能依赖 ───────────────────────────────────────────────────────── */

export const FEATURE_KEYS = [
  "scriptWriting",
  "logo",
  "storyboardFrames",
  "videoGeneration",
  "leadEmail",
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

type FeatureSpec = {
  /** 这个功能要哪些能力全部可用才能跑 */
  needs: readonly CapabilityKey[];
  label: Words;
};

/**
 * 功能 → 能力依赖。Logo 走 OpenAI 图像模型（graphics）；故事板走 Shuyu 图像线路（image）。
 */
export const FEATURES: Record<FeatureKey, FeatureSpec> = {
  /// 2026-11-17：导演线路是唯一的出片方式，镜头脚本只能由 AI 写——写不了就没法往下走，没有「按模板规划」这条退路了。
  scriptWriting: {
    /// 写脚本是一次「看图 + 写作」的调用：两样缺一样都写不成
    needs: ["text", "vision"],
    label: { "en-US": "Scripts", "fr-CA": "Scénarios", "zh-CN": "脚本" },
  },
  logo: {
    needs: ["graphics"],
    label: { "en-US": "Logo making", "fr-CA": "Création de logos", "zh-CN": "Logo 生成" },
  },
  storyboardFrames: {
    needs: ["image"],
    label: { "en-US": "Opening frames", "fr-CA": "Images d’ouverture", "zh-CN": "开场画面" },
  },
  videoGeneration: {
    needs: ["video"],
    label: { "en-US": "Video creation", "fr-CA": "Création de vidéos", "zh-CN": "做视频" },
  },
  leadEmail: {
    needs: ["email"],
    label: { "en-US": "Inquiry emails", "fr-CA": "Courriels de nouvelles demandes", "zh-CN": "询盘邮件提醒" },
  },
};

/** 依赖这个能力的功能（状态页「影响」一栏）。 */
export function featuresForCapability(key: CapabilityKey): FeatureKey[] {
  return FEATURE_KEYS.filter((feature) => FEATURES[feature].needs.includes(key));
}

/* ── 状态推进 ───────────────────────────────────────────────────────── */

/**
 * 由上一条状态 + 一次观测算出下一条状态。
 * failingSince：从「正常」进入「不稳定 / 暂停」时记下当刻；一直失败就保留最早那刻；恢复或未开通即清空。
 */
export function nextCapabilityRecord(
  prev: CapabilityRecord | null | undefined,
  key: CapabilityKey,
  observation: CapabilityObservation,
  now: Date,
  source: CapabilitySource,
): CapabilityRecord {
  const failing = isFailingStatus(observation.status);
  const failingSince = failing
    ? prev && isFailingStatus(prev.status) && prev.failingSince
      ? prev.failingSince
      : now.toISOString()
    : null;
  const detail = { ...(observation.detail ?? {}) };
  return {
    key,
    status: observation.status,
    reason: observation.reason,
    source,
    checkedAt: now.toISOString(),
    failingSince,
    ...(Object.keys(detail).length > 0 ? { detail } : {}),
  };
}

/* ── 客户视图 ───────────────────────────────────────────────────────── */

export type PublicCapability = {
  key: CapabilityKey;
  status: CapabilityStatus;
  reason: CapabilityReason;
  /** 最近一次检测（探测或生产调用）；从没检测过为 null */
  checkedAt: string | null;
  /** 从什么时候开始不稳定 / 暂停 */
  failingSince: string | null;
  label: Words;
  message: Words;
  features: FeatureKey[];
};

export type PublicCapabilities = {
  generatedAt: string;
  items: PublicCapability[];
  counts: Record<CapabilityStatus, number>;
  /** 至少一项暂停：壳层状态栏亮出「部分 AI 能力暂停」 */
  paused: boolean;
  /** 没有暂停、但至少一项不稳定 */
  unstable: boolean;
  /** 所有能力里最近的一次检测时刻 */
  lastCheckedAt: string | null;
};

/**
 * 这些能力走同一个 OpenAI 计费账户：账户没额度 / key 失效时它们一起停，
 * 哪怕各自的上一次观测还是「正常」（账户的观测更新时以账户为准）。
 */
const OPENAI_ACCOUNT_DEPENDENTS: ReadonlySet<CapabilityKey> = new Set(["vision", "graphics"]);
const ACCOUNT_LEVEL_REASONS: ReadonlySet<CapabilityReason> = new Set(["quota", "auth"]);

function laterOrEqual(a: string, b: string): boolean {
  return Date.parse(a) >= Date.parse(b);
}

type Resolved = Pick<PublicCapability, "status" | "reason" | "checkedAt" | "failingSince">;

function resolveOne(
  key: CapabilityKey,
  byKey: ReadonlyMap<CapabilityKey, CapabilityRecord>,
  configured: Readonly<Record<CapabilityKey, boolean>>,
): Resolved {
  const record = byKey.get(key);
  if (!configured[key]) {
    return { status: "not_configured", reason: "not_configured", checkedAt: record?.checkedAt ?? null, failingSince: null };
  }
  if (OPENAI_ACCOUNT_DEPENDENTS.has(key) && configured.text) {
    const account = byKey.get("text");
    if (
      account &&
      account.status === "unavailable" &&
      ACCOUNT_LEVEL_REASONS.has(account.reason) &&
      (!record || laterOrEqual(account.checkedAt, record.checkedAt))
    ) {
      return {
        status: "unavailable",
        reason: account.reason,
        checkedAt: account.checkedAt,
        failingSince: account.failingSince,
      };
    }
  }
  if (record) {
    return {
      status: record.status,
      reason: record.reason,
      checkedAt: record.checkedAt,
      failingSince: isFailingStatus(record.status) ? record.failingSince : null,
    };
  }
  /// 配置齐了但从没检测过（新部署、或状态表还没建）：不拦客户，标「未检测」。
  return { status: "available", reason: "unchecked", checkedAt: null, failingSince: null };
}

/**
 * 持久状态 + 配置 → 客户视图。配置以运行时环境为准：key 被撤掉，哪怕上次探测「正常」也显示未开通。
 */
export function resolveCapabilities(input: {
  records: ReadonlyArray<CapabilityRecord>;
  configured: Readonly<Record<CapabilityKey, boolean>>;
  now: Date;
}): PublicCapabilities {
  const byKey = new Map<CapabilityKey, CapabilityRecord>();
  for (const record of input.records) {
    if (isCapabilityKey(record.key)) byKey.set(record.key, record);
  }
  const items = CAPABILITY_KEYS.map((key): PublicCapability => {
    const resolved = resolveOne(key, byKey, input.configured);
    return {
      key,
      ...resolved,
      label: CAPABILITY_COPY[key].label,
      message: CAPABILITY_COPY[key].messages[resolved.status],
      features: featuresForCapability(key),
    };
  });
  return summarize(items, input.now.toISOString());
}

function summarize(items: PublicCapability[], generatedAt: string): PublicCapabilities {
  const counts: Record<CapabilityStatus, number> = { available: 0, degraded: 0, unavailable: 0, not_configured: 0 };
  let lastCheckedAt: string | null = null;
  for (const { status, checkedAt } of items) {
    counts[status] += 1;
    if (checkedAt && (!lastCheckedAt || laterOrEqual(checkedAt, lastCheckedAt))) lastCheckedAt = checkedAt;
  }
  return {
    generatedAt,
    items,
    counts,
    paused: counts.unavailable > 0,
    unstable: counts.unavailable === 0 && counts.degraded > 0,
    lastCheckedAt,
  };
}

/** 「AI 生成 Logo」那颗按钮只有自己人看得到（品牌页） */
const STAFF_ONLY: ReadonlySet<CapabilityKey> = new Set(["graphics"]);

/** 商家看到的那一份：他们用不到的不列，坏了也不让他们的页面亮「部分 AI 能力暂停」。 */
export function capabilitiesForCustomers(all: PublicCapabilities): PublicCapabilities {
  return summarize(all.items.filter(({ key }) => !STAFF_ONLY.has(key)), all.generatedAt);
}

export function findCapability(
  capabilities: PublicCapabilities | null | undefined,
  key: CapabilityKey,
): PublicCapability | null {
  return capabilities?.items.find((item) => item.key === key) ?? null;
}

/* ── 功能闸门 ───────────────────────────────────────────────────────── */

export type FeatureGate = {
  /** blocked = 有依赖暂停或未开通；degraded = 依赖不稳定但能跑 */
  status: "available" | "degraded" | "blocked";
  blockedBy: CapabilityKey[];
  degradedBy: CapabilityKey[];
};

/**
 * 一个功能现在能不能用。没有能力视图（老页面、读失败）时一律放行——
 * 我们自己的状态表出问题，不能变成拦客户的理由。
 * 只回判断，话由用到它的页面自己说（2027-01-01：原来附带的那句说明没有一个页面在显示，删了）。
 */
export function featureGate(capabilities: PublicCapabilities | null | undefined, feature: FeatureKey): FeatureGate {
  const items = FEATURES[feature].needs
    .map((key) => findCapability(capabilities, key))
    .filter((item): item is PublicCapability => item !== null);
  const blockedBy = items.filter((item) => isBlockingStatus(item.status)).map((item) => item.key);
  const degradedBy = items.filter((item) => item.status === "degraded").map((item) => item.key);
  const status = blockedBy.length > 0 ? "blocked" : degradedBy.length > 0 ? "degraded" : "available";
  return { status, blockedBy, degradedBy };
}
