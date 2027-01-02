"use client";

import { StoredPicture } from "@/components/ui/stored-picture";
import { choicesSummary } from "@/components/video-generation/create-choices";
import type { Locale } from "@/i18n/config";
import type { CreateOptions } from "@/lib/create/create-draft";
import { stripProductSize } from "@/lib/create/product-size";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";
import type { UploadedAsset } from "@/types/video-generation";

const COPY: Record<Locale, { label: string; change: string; keep: string }> = {
  "en-US": { label: "Made from", change: "Change the description", keep: "Keep this for later and start another" },
  "fr-CA": { label: "Créé à partir de", change: "Modifier la description", keep: "Garder pour plus tard et en commencer une autre" },
  "zh-CN": { label: "照着这些写的", change: "改描述，重写脚本", keep: "先放着，做另一条" },
};

const ACTION =
  "min-h-11 rounded-(--radius-sm) text-left text-meta text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60 md:min-h-9";

/** 脚本上面那一行：它是照着什么写的（照片、描述开头、语言、时长），和两条出路。 */
export function RoundSource({
  photos,
  prompt,
  options,
  spokenLanguage,
  locale,
  disabled,
  onChange,
  onKeep,
}: {
  photos: readonly UploadedAsset[];
  prompt: string;
  options: Pick<CreateOptions, "durationSec" | "aspectRatio">;
  spokenLanguage: SpokenLanguage;
  locale: Locale;
  disabled: boolean;
  /** 改描述：这份脚本不要了，先问一句 */
  onChange: () => void;
  /** 先放着：留在成品库里，另开一条 */
  onKeep: () => void;
}) {
  const copy = COPY[locale];
  return (
    <div data-testid="round-source" className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
        <ul aria-label={copy.label} className="flex shrink-0 -space-x-2">
          {photos.slice(0, 3).map((photo) => (
            <li key={photo.id}>
              <StoredPicture src={photo.url} alt="" width={40} height={40} className="size-10 rounded-(--radius-md) border-2 border-background bg-sunken object-cover" />
            </li>
          ))}
        </ul>
        <p className="min-w-0 text-meta text-muted-foreground">
          <span className="block truncate text-body text-foreground">{stripProductSize(prompt).split("\n")[0]}</span>
          <span className="tabular-nums">{choicesSummary(options, spokenLanguage, locale)}</span>
        </p>
      </div>
      <div className="flex flex-wrap gap-x-5">
        <button type="button" disabled={disabled} onClick={onChange} className={ACTION} data-testid="change-description">{copy.change}</button>
        <button type="button" disabled={disabled} onClick={onKeep} className={ACTION} data-testid="keep-for-later">{copy.keep}</button>
      </div>
    </div>
  );
}
