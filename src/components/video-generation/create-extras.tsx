"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { QUOTE_TONE_CLASS } from "@/components/exchange/quote-header";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { plural, type PluralForms } from "@/i18n/format";
import { formatRate, quotaStat, readingStat } from "@/lib/exchange/readings-registry";
import { cn } from "@/lib/utils";

/**
 * 创作页表单下面的几块：接着拍这些商品、新手提示、读数。都排在大按钮之后——手机上一打开先看到的是照片和描述。
 */
interface ExtrasCopy {
  recentTitle: string;
  recentHint: string;
  recentManage: string;
  recentImages: PluralForms;
  guideTitle: string;
  guideBody: string;
  dismissGuide: string;
  readingsLabel: string;
  readingsScope: string;
}

const COPY: Record<Locale, ExtrasCopy> = {
  "zh-CN": {
    recentTitle: "接着拍这些商品",
    recentHint: "点一下带回商品图和上次的描述，改一改再拍。",
    recentManage: "管理商品",
    recentImages: { other: "{n} 张图" },
    guideTitle: "第一次使用，顺着五步完成",
    guideBody: "画面和脚本你先看过、点了头，才会开始拍。",
    dismissGuide: "知道了，隐藏提示",
    readingsLabel: "创作读数",
    readingsScope: "统计口径：本工作区实时读取，不含成品库样片；额度按 UTC 自然月计，失败与取消返还。",
  },
  "en-US": {
    recentTitle: "Make another video for one of these products",
    recentHint: "Tap one to bring back its photos and your last description, then change what you like.",
    recentManage: "Manage products",
    recentImages: { one: "{n} photo", other: "{n} photos" },
    guideTitle: "Follow five clear steps for your first video",
    guideBody: "No video is made until you have seen the script and picked an opening frame.",
    dismissGuide: "Got it, hide this guide",
    readingsLabel: "Your videos at a glance",
    readingsScope: "Live numbers from your own videos; the samples in the library aren't counted. Your monthly videos start over on the 1st (UTC time). A video that fails or that you cancel doesn't count.",
  },
  "fr-CA": {
    recentTitle: "Créer une autre vidéo pour un de ces produits",
    recentHint: "Choisissez-en un pour reprendre ses photos et votre dernière description, puis changez ce que vous voulez.",
    recentManage: "Gérer les produits",
    recentImages: { one: "{n}\u00a0photo", other: "{n}\u00a0photos" },
    guideTitle: "Votre première vidéo en cinq étapes",
    guideBody: "Aucune vidéo n'est créée avant que vous ayez vu le scénario et choisi une image d'ouverture.",
    dismissGuide: "Compris, masquer ce guide",
    readingsLabel: "Vos vidéos en un coup d'œil",
    readingsScope: "Chiffres en direct de vos propres vidéos; les exemples de la bibliothèque ne comptent pas. Vos vidéos du mois repartent à zéro le 1er du mois (heure UTC). Une vidéo qui échoue ou que vous annulez ne compte pas.",
  },
};

export interface RecentSource {
  id: string;
  href: string;
  title: string;
  thumbnailUrl: string;
  imageCount: number;
}

/** 回来的商家多半是给同一件商品再拍一条：点一下带回那一单的商品图和描述（走「再做一条」同一条路）。 */
export function RecentSources({ sources, locale }: { sources: readonly RecentSource[]; locale: Locale }) {
  const copy = COPY[locale];
  return (
    <section aria-labelledby="create-recent-title" data-testid="recent-sources" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2 id="create-recent-title" className="text-body font-medium text-foreground">{copy.recentTitle}</h2>
        <Link
          href="/app/products"
          prefetch={false}
          className="inline-flex min-h-11 items-center rounded-(--radius-sm) text-meta text-muted-foreground underline underline-offset-3 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:min-h-9"
        >
          {copy.recentManage}
        </Link>
      </div>
      <p className="text-pretty text-meta text-muted-foreground">{copy.recentHint}</p>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {sources.map((source) => (
          <li key={source.id} className="min-w-0">
            <Link
              href={source.href}
              className="flex min-w-0 items-center gap-3 rounded-(--radius-lg) border border-border bg-surface p-2 transition-colors duration-fast ease-out hover:border-border-strong hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={source.thumbnailUrl} alt="" loading="lazy" className="size-12 shrink-0 rounded-(--radius-md) bg-(--brand-tile) object-cover" />
              <span className="min-w-0">
                <span className="block truncate text-meta font-medium text-foreground">{source.title}</span>
                <span className="block text-data tabular-nums text-tertiary">{plural(locale, source.imageCount, copy.recentImages)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 新手提示：全页只有这一份介绍，五步与「当前步骤」同一个来源（platform-copy create.flowSteps）。 */
export function GuideStrip({ locale, onDismiss }: { locale: Locale; onDismiss: () => void }) {
  const copy = COPY[locale];
  return (
    <section
      className="relative space-y-2 rounded-(--radius-card) border border-border bg-surface p-4 pr-12"
      aria-labelledby="streamlined-first-use-heading"
      data-testid="streamlined-first-use-guide"
    >
      <h2 id="streamlined-first-use-heading" className="text-body font-medium text-foreground">{copy.guideTitle}</h2>
      <ol className="flex flex-col gap-x-5 gap-y-1 text-meta text-muted-foreground md:flex-row md:flex-wrap">
        {getPlatformCopy(locale).create.flowSteps.map((step, index) => (
          <li key={step.title} className="flex items-baseline gap-2">
            <span aria-hidden className="font-mono text-data tabular-nums text-tertiary">{index + 1}</span>
            {step.title}
          </li>
        ))}
      </ol>
      <p className="text-pretty text-meta text-tertiary">{copy.guideBody}</p>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute right-1 top-1 text-muted-foreground"
        onClick={onDismiss}
        aria-label={copy.dismissGuide}
      >
        <X aria-hidden />
      </Button>
    </section>
  );
}

/**
 * 读数：由 server page 读好后以纯数字传入。
 * 这里只声明形状，不 import 服务端 service（client bundle 铁律）。
 */
export type StudioReadings = {
  /** 真在生成的视频条数（与壳层「生成中」同源）。 */
  generating: number;
  filled24h: number;
  /** 本月（UTC）已用视频额度与生效上限（试用 3 条）。 */
  quotaUsed: number;
  quotaLimit: number;
  /** 能拍的总量先用完了（重拍也算在里面）：条数还有剩也开不了拍。 */
  filmingUsedUp: boolean;
  /** 0–100；近 7 天没有样本时为 null，界面写「—」。 */
  successRate7d: number | null;
};

/** 只给出过成片的商家看：头一条还没做出来的人，一排零没有用。 */
export function CreateReadings({ readings, locale }: { readings: StudioReadings; locale: Locale }) {
  const copy = COPY[locale];
  const stats = [
    readingStat("generating", readings.generating, locale),
    readingStat("filled24h", readings.filled24h, locale),
    quotaStat(readings.quotaUsed, readings.quotaLimit, locale),
    readingStat("successRate7d", formatRate(readings.successRate7d, locale), locale),
  ];
  return (
    <dl
      aria-label={copy.readingsLabel}
      title={copy.readingsScope}
      className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-meta md:justify-center"
      data-testid="create-readings"
    >
      {stats.map((stat) => (
        <div key={stat.label} className="flex items-baseline gap-1.5">
          <dt className="text-tertiary">{stat.label}</dt>
          <dd className={cn("font-mono text-data tabular-nums", QUOTE_TONE_CLASS[stat.tone ?? "neutral"])}>{stat.value}</dd>
        </div>
      ))}
    </dl>
  );
}
