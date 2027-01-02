"use client";

import { useSyncExternalStore } from "react";
import { LOCALE_TAG, type Locale } from "@/i18n/config";

/**
 * 时间一律按访问者本机时区显示（1025 · B1.7）。服务端只传 ISO，先渲染占位，
 * 水合后才换成本地时间——服务器（Vercel 是 UTC）与浏览器时区不同也不会水合不一致。
 *
 * 四种写法，全站只用这四种：
 *   time      几点几分（只在明确是「今天」的场合用，比如时钟旁）
 *   datetime  今天 → 几点几分；非今天 → 月日 + 几点几分；非今年再带年份（询盘列表、表格「更新时间」）
 *   date      今天 → 今天；非今天 → 月日；非今年 → 年月日（卡片上的日期）
 *   relative  刚刚 / 5 分钟前 / 3 小时前 / 2 天前；超过 7 天退回 date
 */
export type LocalTimeVariant = "time" | "datetime" | "date" | "relative";

const PLACEHOLDER: Record<LocalTimeVariant, string> = {
  time: "--:--",
  datetime: "--:--",
  date: "--",
  relative: "--",
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/* 所有挂着的时间共用一个 30 秒节拍：「今天」跨午夜、相对时间往前走时跟着换。
 * 快照是字符串，没变就不重渲染。 */
const listeners = new Set<() => void>();
let timer: number | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (timer === null) {
    timer = window.setInterval(() => listeners.forEach((notify) => notify()), 30_000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  };
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/**
 * 各按当地习惯写，不统一成 24 小时制：英语「Oct 23, 5:51 a.m.」，
 * 魁北克「23 oct., 5 h 51」（钟点前不补零），中文「10月23日 05:51」。
 */
const STYLE: Record<Locale, { today: string; justNow: string; hour: "numeric" | "2-digit"; join: string; figureGap: string }> = {
  "en-US": { today: "Today", justNow: "Just now", hour: "numeric", join: ", ", figureGap: "" },
  "fr-CA": { today: "Aujourd'hui", justNow: "À l'instant", hour: "numeric", join: ", ", figureGap: "" },
  /// 数字和汉字之间空一格、不在这里换行（「2 小时前」）：浏览器给的是「2小时前」
  "zh-CN": { today: "今天", justNow: "刚刚", hour: "2-digit", join: " ", figureGap: "\u00a0" },
};

/** 纯函数：给测试与服务端校验用。now 与 at 都按运行环境的本地时区解读。 */
export function formatLocalTime(iso: string, locale: Locale, variant: LocalTimeVariant, now: Date = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return PLACEHOLDER[variant];
  const tag = LOCALE_TAG[locale].html;
  const style = STYLE[locale];
  /// 「5:51」和「a.m.」、「5 h」和「51」不能拆到两行，里面的空格一律不换行
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(tag, options).format(at).replace(/\s/g, "\u00a0");
  const clock = format({ hour: style.hour, minute: "2-digit" });
  const isToday = sameDay(at, now);
  const thisYear = at.getFullYear() === now.getFullYear();
  const day = format({ ...(thisYear ? {} : { year: "numeric" }), month: "short", day: "numeric" });

  if (variant === "time") return clock;
  if (variant === "datetime") return isToday ? clock : `${day}${style.join}${clock}`;
  if (variant === "date") return isToday ? style.today : day;

  const ago = now.getTime() - at.getTime();
  if (ago < MINUTE && ago > -MINUTE) return style.justNow;
  if (ago < 0 || ago >= 7 * DAY) return isToday ? clock : day;
  const relative = (amount: number, unit: "minute" | "hour" | "day") =>
    new Intl.RelativeTimeFormat(tag, { numeric: "auto" }).format(-Math.floor(amount), unit).replace(/(\d)(?=\p{Script=Han})/u, `$1${style.figureGap}`);
  if (ago < HOUR) return relative(ago / MINUTE, "minute");
  if (ago < DAY) return relative(ago / HOUR, "hour");
  return relative(ago / DAY, "day");
}

export function LocalTime({
  iso,
  locale,
  variant = "datetime",
  className,
}: {
  iso: string;
  locale: Locale;
  variant?: LocalTimeVariant;
  className?: string;
}) {
  const text = useSyncExternalStore(
    subscribe,
    () => formatLocalTime(iso, locale, variant),
    () => null,
  );
  return (
    <time dateTime={iso} className={className}>
      {text ?? PLACEHOLDER[variant]}
    </time>
  );
}
