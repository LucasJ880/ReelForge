import type { Locale } from "@/i18n/config";

/**
 * 状态词典：「实体 × 状态 → 一个词 + 一个记号」的唯一一张表（1025 · B1.3），每种界面语言一栏。
 *
 * 以前几份词表各写各的，同一条任务一处写「排队中」、另一处写「准备中」；现在一律从这里取词与记号：
 *   排队中 / 正在做 / 已暂停 / 做好了 / 没做成 / 已取消。
 * 「成交」只留给询盘（lead.WON），视频侧一律「做好了」。
 * 法语的词跟着它说的那样东西变性：vidéo、demande、étape 都是阴性（Prête、Annulée、Reçue）。
 *
 * 纯数据 + 纯函数，不引任何服务端模块：'use client' 组件与服务端页面都能安全 import。
 */

/** 记号的形：上涨三角 / 实心圆 / 半圆 / 下跌三角 / 双竖 / 叉 / 空心圈。 */
export type TickTone = "live" | "filled" | "partial" | "fault" | "idle" | "void" | "queued";

type VocabEntry = Readonly<Record<Locale, string>> & { readonly tone: TickTone };

function entry(tone: TickTone, zh: string, en: string, fr: string): VocabEntry {
  return { tone, "zh-CN": zh, "en-US": en, "fr-CA": fr };
}

/** 生产侧共用的词（视频与开场画面同一套）。 */
const QUEUED = entry("queued", "排队中", "Waiting", "En attente");
const GENERATING = entry("live", "正在做", "Being made", "En création");
const FAILED = entry("fault", "没做成", "Didn’t work", "Échec");

export const STATE_VOCAB = {
  /** 一条视频：成片页、成品库的一行。 */
  item: {
    queued: QUEUED,
    generating: GENERATING,
    paused: entry("idle", "已暂停", "Paused", "En pause"),
    done: entry("filled", "做好了", "Ready", "Prête"),
    failed: FAILED,
    cancelled: entry("void", "已取消", "Cancelled", "Annulée"),
  },
  /** 一张开场画面；画好了就直接摆图，不用再写一个词。 */
  frame: {
    queued: QUEUED,
    generating: GENERATING,
    failed: FAILED,
  },
  /** 询盘：「成交」只在这里出现。 */
  lead: {
    NEW: entry("live", "新询盘", "New", "Nouvelle"),
    CONTACTED: entry("partial", "已联系", "Contacted", "Contactée"),
    BOOKED: entry("partial", "已预约", "Booked", "Rendez-vous pris"),
    WON: entry("filled", "已成交", "Won", "Conclue"),
    LOST: entry("void", "未成交", "Lost", "Perdue"),
  },
  /** 商家询盘页的开通状态。 */
  leadPage: {
    on: entry("live", "已开通", "Live", "En ligne"),
    off: entry("void", "未开通", "Off", "Hors ligne"),
  },
  /** 公开表单提交之后。 */
  submission: {
    received: entry("filled", "已收到", "Received", "Reçue"),
  },
  /** 一条成片在某个平台上的发布登记（抖音发布包）：登记 = 运营回来记下发到了哪个号。 */
  publish: {
    unlogged: entry("queued", "未登记", "Not logged", "Non consignée"),
    logged: entry("filled", "已登记", "Logged", "Consignée"),
  },
  /** 上手向导的一步（/app/welcome）：做没做完从真实数据推出来；进行中 = 等你接着做。 */
  setupStep: {
    todo: entry("queued", "待完成", "To do", "À faire"),
    started: entry("partial", "进行中", "In progress", "En cours"),
    done: entry("filled", "已完成", "Done", "Terminée"),
  },
  /**
   * 一项 AI / 供应商能力（C4 能力注册表，src/lib/capabilities/registry.ts）。
   * 暂停是供应商侧故障（额度、权限、宕机），用失败记号；未开通是配置，用叉。
   */
  capability: {
    available: entry("filled", "正常", "Working", "En service"),
    degraded: entry("partial", "不稳定", "Having trouble", "Instable"),
    unavailable: entry("fault", "暂停", "Paused", "En pause"),
    not_configured: entry("void", "未开通", "Not set up", "Pas encore en service"),
  },
} as const satisfies Record<string, Record<string, VocabEntry>>;

export type VocabEntity = keyof typeof STATE_VOCAB;
export type VocabState<E extends VocabEntity> = keyof (typeof STATE_VOCAB)[E] & string;
export type ItemState = VocabState<"item">;

function lookup<E extends VocabEntity>(entity: E, state: VocabState<E>): VocabEntry {
  return (STATE_VOCAB[entity] as Record<string, VocabEntry>)[state];
}

export function stateWord<E extends VocabEntity>(entity: E, state: VocabState<E>, locale: Locale): string {
  return lookup(entity, state)[locale];
}

export function stateTone<E extends VocabEntity>(entity: E, state: VocabState<E>): TickTone {
  return lookup(entity, state).tone;
}

export type LibraryStatusKey = "planning" | "generating" | "assembling" | "ready" | "failed" | "paused" | "cancelled";

/** 成品库行：准备中（还没提交给供应商）按排队算，合成中仍是「正在做」。 */
const LIBRARY_STATE: Record<LibraryStatusKey, ItemState> = {
  planning: "queued",
  generating: "generating",
  assembling: "generating",
  ready: "done",
  failed: "failed",
  paused: "paused",
  cancelled: "cancelled",
};

export function libraryRowState(status: LibraryStatusKey): ItemState {
  return LIBRARY_STATE[status];
}

/** 成品库行词。 */
export function libraryStatusWords(locale: Locale): Record<LibraryStatusKey, string> {
  return Object.fromEntries(
    (Object.keys(LIBRARY_STATE) as LibraryStatusKey[]).map((status) => [status, stateWord("item", LIBRARY_STATE[status], locale)]),
  ) as Record<LibraryStatusKey, string>;
}
