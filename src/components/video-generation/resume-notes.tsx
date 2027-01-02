"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/config";
import { plural, type PluralForms } from "@/i18n/format";
import { libraryHeadline } from "@/lib/library/display-title";

interface ResumeCopy {
  offer: Record<"GENERATING" | "AWAITING_APPROVAL" | "APPROVED" | "FAILED", string>;
  offerHint: string;
  apply: string;
  dismiss: string;
  restored: string;
  /** 当时还没传完的照片带不回来 */
  lostPhotos: PluralForms;
  startOver: string;
  library: Record<LibraryNoteKind, string>;
  openLibrary: string;
}

/** 上次那条片已经在做了 / 想接着做的那份脚本已经不在了 */
export type LibraryNoteKind = "filmed" | "closed";

const COPY: Record<Locale, ResumeCopy> = {
  "zh-CN": {
    offer: {
      GENERATING: "你有一份写好的脚本，开场画面还在画。",
      AWAITING_APPROVAL: "你有一份写好的脚本，等你挑开场画面。",
      APPROVED: "你有一份脚本已经挑好开场画面，还没开始生成视频。",
      FAILED: "你有一份没做完的脚本：有一张画面没画成，别的都留着。",
    },
    offerHint: "接着做会把那一次的照片和描述带回来，替换现在填的内容。",
    apply: "接着做那一份",
    dismiss: "不用了",
    restored: "上次没做完的内容已经带回来了。",
    lostPhotos: { other: "有 {n} 张照片当时还没传完，请重新加上。" },
    startOver: "重新开始",
    library: {
      filmed: "你上一条视频已经提交好了，在成品库里。",
      closed: "那份脚本已经不在了：可能拍成了片、放弃了，或者放得太久。拍过的在成品库，也可以在这里重新写一份。",
    },
    openLibrary: "去成品库看",
  },
  "en-US": {
    offer: {
      GENERATING: "You have a script ready. Its opening frames are still being drawn.",
      AWAITING_APPROVAL: "You have a script ready, waiting for you to check the opening frames.",
      APPROVED: "You have a script with its opening frame picked. The video hasn't been started yet.",
      FAILED: "You have an unfinished script: an opening frame didn't come out. The rest is kept.",
    },
    offerHint: "Picking it up brings back its photos and description, and replaces what you've entered here.",
    apply: "Pick it up",
    dismiss: "No thanks",
    restored: "We brought back what you were working on.",
    lostPhotos: {
      one: "{n} photo hadn't finished uploading. Add it again.",
      other: "{n} photos hadn't finished uploading. Add them again.",
    },
    startOver: "Start over",
    library: {
      filmed: "Your last video was submitted. You'll find it in your library.",
      closed: "That script is no longer open. It was made into a video, discarded, or left too long. Finished videos are in your library. You can also start a new script here.",
    },
    openLibrary: "Open your library",
  },
  "fr-CA": {
    offer: {
      GENERATING: "Vous avez un scénario prêt. Ses images d'ouverture sont encore en cours de création.",
      AWAITING_APPROVAL: "Vous avez un scénario prêt; il vous reste à choisir l'image d'ouverture.",
      APPROVED: "Vous avez un scénario dont l'image d'ouverture est choisie. La vidéo n'est pas encore lancée.",
      FAILED: "Vous avez un scénario inachevé\u00a0: une image d'ouverture n'a pas pu être créée. Tout le reste est conservé.",
    },
    offerHint: "Si vous le reprenez, ses photos et sa description reviennent et remplacent ce que vous avez entré ici.",
    apply: "Reprendre ce scénario",
    dismiss: "Non merci",
    restored: "Nous avons repris votre travail là où vous l'aviez laissé.",
    lostPhotos: {
      one: "{n}\u00a0photo n'était pas encore téléversée; ajoutez-la de nouveau.",
      other: "{n}\u00a0photos n'étaient pas encore téléversées; ajoutez-les de nouveau.",
    },
    startOver: "Recommencer à zéro",
    library: {
      filmed: "Votre dernière vidéo est lancée. Vous la trouverez dans votre bibliothèque.",
      closed: "Ce scénario n'est plus disponible\u00a0: il a servi à une vidéo, il a été abandonné ou il a attendu trop longtemps. Les vidéos créées sont dans votre bibliothèque. Vous pouvez aussi commencer un nouveau scénario ici.",
    },
    openLibrary: "Ouvrir votre bibliothèque",
  },
};

function Note({ children, actions, testId }: { children: ReactNode; actions: ReactNode; testId: string }) {
  return (
    <div role="status" data-testid={testId} className="bg-sunken flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-(--radius-md) py-1 pl-3 pr-1 text-meta">
      <p className="min-w-0 flex-1 basis-56 py-1 text-pretty text-muted-foreground">{children}</p>
      <div className="flex shrink-0 flex-wrap items-center gap-1">{actions}</div>
    </div>
  );
}

/** 上一轮没走完的故事板：表单里已经有别的内容、或那一轮早就失败了，就不自动带回来，只在这里问一句（2026-11-17）。 */
export function ResumeOffer({
  status,
  description,
  locale,
  disabled,
  onApply,
  onDismiss,
}: {
  status: string;
  /** 那一轮写的描述：说得出是哪一件商品，才好决定要不要换掉现在填的 */
  description: string;
  locale: Locale;
  disabled: boolean;
  onApply: () => void;
  onDismiss: () => void;
}) {
  const copy = COPY[locale];
  return (
    <Note
      testId="storyboard-resume-offer"
      actions={
        <>
          <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onApply}>{copy.apply}</Button>
          <Button type="button" variant="ghost" size="sm" onClick={onDismiss}>{copy.dismiss}</Button>
        </>
      }
    >
      <span className="text-foreground">{copy.offer[status as keyof ResumeCopy["offer"]] ?? copy.offer.FAILED}</span>
      <span className="block py-0.5 font-medium text-foreground">{libraryHeadline(description)}</span>
      {copy.offerHint}
    </Note>
  );
}

/** 打开页面时说的一句话，摆在表单最上面：手机上大按钮在一屏以外，写在它旁边没人看见。 */
export function LibraryNote({ kind, locale }: { kind: LibraryNoteKind; locale: Locale }) {
  const copy = COPY[locale];
  return (
    <Note
      testId="library-note"
      actions={<Button variant="outline" size="sm" render={<Link href="/app/library" />}>{copy.openLibrary}</Button>}
    >
      {copy.library[kind]}
    </Note>
  );
}

/** 草稿接回来了：说一声，旁边就是「重新开始」。 */
export function DraftRestoredNote({
  locale,
  disabled,
  broughtBack,
  lostPhotos,
  onStartOver,
}: {
  locale: Locale;
  disabled: boolean;
  /** 带回来了字或者照片；一样都没有，就只说没传完的那几张 */
  broughtBack: boolean;
  lostPhotos: number;
  onStartOver: () => void;
}) {
  const copy = COPY[locale];
  return (
    <Note
      testId="draft-restored"
      actions={
        <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={onStartOver}>
          <RotateCcw aria-hidden />
          {copy.startOver}
        </Button>
      }
    >
      {broughtBack ? <span>{copy.restored} </span> : null}
      {lostPhotos > 0 ? <span className="text-foreground">{plural(locale, lostPhotos, copy.lostPhotos)}</span> : null}
    </Note>
  );
}
