"use client";

import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { interpolate } from "@/i18n/translate";
import type { WorkspaceBrandPackageView } from "@/lib/services/workspace-brand-package-service";
import { cn } from "@/lib/utils";

interface EndCardCopy {
  title: string;
  hint: string;
  clean: string;
  cleanHint: string;
  withCard: string;
  none: string;
  setUp: string;
}

const COPY: Record<Locale, EndCardCopy> = {
  "zh-CN": {
    title: "结尾联系方式帧（可选）",
    hint: "每条视频单独选择。关闭输出干净视频；开启后在片尾追加一帧品牌联系方式（logo 印在产品上，画面不再盖角标水印）。",
    clean: "只生成干净视频",
    cleanHint: "不添加品牌 Logo 或尾卡",
    withCard: "{brand} · 联系方式帧",
    none: "当前工作区还没有可用品牌包；可先保持纯视频输出。",
    setUp: "去建品牌包",
  },
  "en-US": {
    title: "Contact card at the end (optional)",
    hint: "Choose for each video. Off gives you just the video; on adds one screen at the end with your contact details. Your logo stays on the product, not in a corner of the picture.",
    clean: "Just the video",
    cleanHint: "No logo and no contact card",
    withCard: "{brand} · contact card",
    none: "You don't have a brand package yet. You can go on with just the video.",
    setUp: "Set up a brand package",
  },
  "fr-CA": {
    title: "Carte de coordonnées à la fin (facultatif)",
    hint: "À choisir pour chaque vidéo. Sans cette carte, vous obtenez la vidéo seule; avec elle, un écran s'ajoute à la fin avec vos coordonnées. Votre logo reste sur le produit, pas dans un coin de l'image.",
    clean: "La vidéo seule",
    cleanHint: "Sans logo ni carte de coordonnées",
    withCard: "{brand} · carte de coordonnées",
    none: "Vous n'avez pas encore de trousse de marque. Vous pouvez continuer avec la vidéo seule.",
    setUp: "Créer une trousse de marque",
  },
};

/** 品牌尾卡：片尾另加一帧联系方式。入口已下线（见 brand-end-card-policy），放回时由创作页的「更多设置」摆出来。 */
export function BrandEndCardField({
  brandPackages,
  selectedId,
  locale,
  disabled,
  onChange,
}: {
  brandPackages: readonly WorkspaceBrandPackageView[];
  selectedId: string | null;
  locale: Locale;
  disabled: boolean;
  onChange: (brandPackageId: string | null) => void;
}) {
  const copy = COPY[locale];
  const options = [
    { id: null, title: copy.clean, description: copy.cleanHint },
    ...brandPackages.map((entry) => ({
      id: entry.id,
      title: entry.name,
      description: interpolate(copy.withCard, { brand: entry.brandName }),
    })),
  ];
  return (
    <section className="space-y-3 p-4 md:p-5" aria-label={copy.title} data-testid="streamlined-brand-package">
      <h3 className="text-body text-foreground">{copy.title}</h3>
      <p className="text-pretty text-meta text-tertiary">{copy.hint}</p>
      <div className="grid gap-2 md:grid-cols-2" role="group" aria-label={copy.title}>
        {options.map((option) => (
          <button
            key={option.id ?? "clean"}
            type="button"
            aria-pressed={selectedId === option.id}
            disabled={disabled}
            onClick={() => onChange(option.id)}
            className={cn(
              "min-h-11 rounded-(--radius-md) border px-3 py-2.5 text-left transition-colors duration-fast ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none",
              selectedId === option.id ? "border-(--accent-line) text-accent" : "border-border text-foreground hover:border-border-strong",
            )}
          >
            <span className="block text-body font-medium">{option.title}</span>
            <span className="mt-0.5 block text-meta text-muted-foreground">{option.description}</span>
          </button>
        ))}
      </div>
      {brandPackages.length === 0 ? (
        <p className="text-meta text-muted-foreground">
          {copy.none}{" "}
          <Link href="/app/brands" className="text-accent underline-offset-4 hover:underline">{copy.setUp}</Link>
        </p>
      ) : null}
    </section>
  );
}
