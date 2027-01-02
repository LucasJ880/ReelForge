"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { Locale } from "@/i18n/config";
import type { LibraryCopy } from "@/i18n/library-copy";
import { HOOK_ANGLES } from "@/lib/create/hook-angles";
import { SPOKEN_LANGUAGES, type SpokenLanguage } from "@/lib/video-generation/spoken-language";

/** 回创作页的地址：照片、描述、设置都从这条片带过去；`go` = 一到就开始写脚本。 */
export function makeAnotherHref(videoId: string, choice: { language?: SpokenLanguage | null; hook?: string | null; go?: boolean } = {}): string {
  const query = new URLSearchParams({ retry: videoId });
  if (choice.language) query.set("lang", choice.language);
  if (choice.hook) query.set("hook", choice.hook);
  if (choice.go) query.set("go", "1");
  return `/app/create?${query}`;
}

/**
 * 成片页 · 再做一条：同样的照片和描述，挑一种语言、一种开头，到创作页脚本自己开始写（写脚本不算条数，开拍才算）。
 * 想先改照片或描述的，走旁边那条路。
 */
export function MakeAnotherForm({
  videoId,
  language,
  locale,
  copy,
  languages,
  videosLeft,
}: {
  videoId: string;
  /** 这条片说的语言：新的一条先照它 */
  language: SpokenLanguage;
  locale: Locale;
  copy: LibraryCopy["video"]["ways"];
  languages: LibraryCopy["languages"];
  /** 这个月还有条数。没有了就不让脚本一到就自己写：先让人在创作页看到「用完了」，不白写一份 */
  videosLeft: boolean;
}) {
  const [nextLanguage, setNextLanguage] = useState(language);
  const [hook, setHook] = useState("");
  return (
    <div className="flex min-w-0 max-w-2xl flex-col gap-4" data-testid="make-another">
      <p className="text-pretty text-body text-muted-foreground">{copy.anotherIntro}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-meta font-medium text-muted-foreground">
          {copy.language}
          <NativeSelect value={nextLanguage} onChange={(event) => setNextLanguage(event.target.value as SpokenLanguage)} data-testid="other-language">
            {SPOKEN_LANGUAGES.map((option) => (
              <option key={option} value={option}>{languages[option].name}</option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1.5 text-meta font-medium text-muted-foreground">
          {copy.opening}
          <NativeSelect value={hook} onChange={(event) => setHook(event.target.value)} data-testid="hook-again">
            <option value="">{copy.openingAny}</option>
            {HOOK_ANGLES.map((angle) => (
              <option key={angle.id} value={angle.id}>{angle[locale].label}</option>
            ))}
          </NativeSelect>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button render={<Link href={makeAnotherHref(videoId, { language: nextLanguage, hook: hook || null, go: videosLeft })} />}>{copy.write}</Button>
        <Link
          href={makeAnotherHref(videoId)}
          className="inline-flex min-h-(--control-height) items-center rounded-(--radius-sm) text-body text-accent underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {copy.changeFirst}
        </Link>
      </div>
    </div>
  );
}
