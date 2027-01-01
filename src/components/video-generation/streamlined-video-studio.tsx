"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { BrandEndCardField } from "@/components/video-generation/brand-end-card-field";
import {
  CREATE_BUTTON_ID,
  CreateActionBar,
  WRITING_ID,
  writingAnnouncement,
  type WritingProgress,
} from "@/components/video-generation/create-action-bar";
import { CreateChoices } from "@/components/video-generation/create-choices";
import {
  CreateReadings,
  GuideStrip,
  RecentSources,
  type RecentSource,
  type StudioReadings,
} from "@/components/video-generation/create-extras";
import { CreateNotices, UsedUpNotice } from "@/components/video-generation/create-notices";
import { DESCRIPTION_ID, DescriptionField } from "@/components/video-generation/description-field";
import { FirstRunOnboardingDialog } from "@/components/video-generation/first-run-onboarding-dialog";
import { MoreOptions, SIGNOFF_BRAND_ID, SIGNOFF_CTA_ID } from "@/components/video-generation/more-options";
import { ADD_PHOTOS_ID, PHOTOS_ID, ProductPhotoField } from "@/components/video-generation/product-photo-field";
import {
  DraftRestoredNote,
  LibraryNote,
  ResumeOffer,
  type LibraryNoteKind,
} from "@/components/video-generation/resume-notes";
import { reveal } from "@/components/video-generation/reveal";
import { RoundSummary, WorkflowRail } from "@/components/video-generation/round-overview";
import { LINE_EDIT_ID } from "@/components/video-generation/script-card";
import {
  OPENING_FRAMES_ID,
  openingFramesAnnouncement,
  StoryboardWorkflowPanel,
  type StoryboardRunView,
} from "@/components/video-generation/storyboard-workflow-panel";
import { useCreateForm, type CreateFormContent, type OpenedForm } from "@/components/video-generation/use-create-form";
import { useStoryboardRound } from "@/components/video-generation/use-storyboard-round";
import type { Locale } from "@/i18n/config";
import { CUSTOMER_ERROR_COPY } from "@/i18n/error-copy";
import { plural, type PluralForms } from "@/i18n/format";
import { interpolate } from "@/i18n/translate";
import { useTranslation } from "@/i18n/useTranslation";
import type { CustomerVideoDispatchResponse } from "@/lib/api/customer-video-dispatch";
import { shouldResetDispatchAttempt } from "@/lib/api/customer-video-dispatch-recovery";
import { BRAND_END_CARD_ENTRY_ENABLED } from "@/lib/brand/brand-end-card-policy";
import { featureGate, type PublicCapabilities } from "@/lib/capabilities/registry";
import { noticeFromError, noticeFromPayload, type CreateNotice } from "@/lib/create/create-notice";
import { filmRequest, postTarget, storyboardRequestBody, type CreationContent } from "@/lib/create/creation-request";
import { deviceStorage } from "@/lib/create/device-storage";
import {
  loadDismissedStoryboardRunIds,
  markStoryboardRunDismissed,
  unmarkStoryboardRunDismissed,
} from "@/lib/create/dismissed-rounds";
import { nextCreateStep, type CreateBusy, type MissingItem } from "@/lib/create/next-step";
import { productPhotoAsset, type StoredPhoto } from "@/lib/create/product-photo";
import {
  approveRound,
  cancelRound,
  cancelSubmission,
  lookBack,
  requestFilm,
  RequestRefused,
  requestRound,
  SCRIPT_MAY_APPEAR_MS,
  waitForRound,
  type LastTime,
  type RoundContext,
  type RoundWatch,
} from "@/lib/create/round-request";
import { attemptFor, loadStoredAttempt, persistStoredAttempt, type StoredAttempt } from "@/lib/create/stored-attempt";
import { addressWithoutResume, decideStoryboardResume, formMatchesRound } from "@/lib/create/storyboard-resume";
import { requestPulseRefresh } from "@/lib/exchange/pulse";
import type { WorkspaceBrandPackageView } from "@/lib/services/workspace-brand-package-service";
import { cn } from "@/lib/utils";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";
import type { AspectRatio, UploadedAsset } from "@/types/video-generation";

const GUIDE_STORAGE_KEY = "aivora.streamlined-video-guide.v1";
/// 还没等到答复的两次提交，按账号分开存（见 stored-attempt.ts）
const SCRIPT_ATTEMPT = "aivora.storyboard-attempt.v1";
const FILM_ATTEMPT = "aivora.dispatch-attempt.v1";
const UNDO_MS = 20_000;

const FORM_ID = "streamlined-video-prompt";
const ROUND_ID = "single-video-storyboard";
const MORE_ID = "streamlined-more-settings";

/** 差哪一项，就带商家去哪里。照片还在传时没有可以点的东西，只滚过去看进度。 */
const MISSING_FIELD: Record<MissingItem, { id: string; focus: boolean }> = {
  photos: { id: ADD_PHOTOS_ID, focus: true },
  uploads: { id: PHOTOS_ID, focus: false },
  description: { id: DESCRIPTION_ID, focus: true },
  signoff_brand: { id: SIGNOFF_BRAND_ID, focus: true },
  signoff_cta: { id: SIGNOFF_CTA_ID, focus: true },
  spoken_line: { id: LINE_EDIT_ID, focus: true },
};

interface StudioCopy {
  heroTitle: string;
  machineTask: string;
  loadedFilm: PluralForms;
  loadedProduct: PluralForms;
  /** 从「做一条法语版」进来的：这条新片用哪种语言念 */
  spokenIn: Record<SpokenLanguage, string>;
  scriptPaused: string;
  moreOptions: string;
  /** 收起来时也看得到哪几样开着 */
  switchedOn: string;
  more: { captions: string; logo: string; aiLabel: string; endCard: string };
  finishingHint: string;
  draftNeedsInput: string;
  draftNeedsUpload: string;
  drafted: string;
  polished: string;
  draftFailed: string;
  undo: string;
  startedOver: string;
  writeFailed: string;
  writingCancelled: string;
  scriptNotFound: string;
  resumed: string;
  redrawFailed: string;
  filmFailed: string;
  discardTitle: string;
  discardBody: string;
  discardConfirm: string;
  discardStay: string;
  discarded: string;
  discardFailed: string;
  setAside: string;
}

const ZH_COPY: StudioCopy = {
  heroTitle: "今天想拍什么？",
  machineTask: "这个任务已经存好，还没有开拍。看过脚本、挑好开场画面，再生成视频。",
  loadedFilm: { other: "已载入那条视频的 {n} 张商品图和描述，改一改就能再拍一条。" },
  loadedProduct: { other: "已载入「{name}」的 {n} 张商品图。接着写这次想怎么拍。" },
  spokenIn: { "en-CA": "新片的台词用英语。", "fr-CA": "新片的台词用法语。", "zh-CN": "新片的台词用普通话。" },
  scriptPaused: "AI 写作暂停，现在写不了脚本；恢复后自动启用。",
  moreOptions: "更多设置",
  switchedOn: "已开：{list}",
  more: { captions: "字幕", logo: "右上角 Logo", aiLabel: "AI 生成标注", endCard: "片尾落款" },
  finishingHint: "画面已经定了。字幕、右上角 Logo 和片尾落款，在点「生成视频」之前都还能在「更多设置」里改。",
  draftNeedsInput: "先放一张商品图，或者写几个字，AI 才知道写什么。",
  draftNeedsUpload: "照片还在上传，传好一张就能写了。",
  drafted: "写好了，可以直接改。",
  polished: "润色好了。不喜欢就点「撤销」。",
  draftFailed: "这次没写出来，你原来的字都还在，可以再点一次。",
  undo: "撤销",
  startedOver: "已清空，从头开始。",
  writeFailed: "这次没写成脚本，没有扣额度。再点一次就行。",
  writingCancelled: "已取消，照片和描述都留着。",
  scriptNotFound: "没找到刚才那份脚本，没有扣额度。再点一次「生成脚本」就行。",
  resumed: "上一轮的脚本接回来了。",
  redrawFailed: "没能开始重画，原来的画面还在。再点一次就行。",
  filmFailed: "没能开始生成视频，画面和脚本都留着。再点一次就行，不会多拍一条。",
  discardTitle: "放弃这份脚本和画面？",
  discardBody: "这一轮到此结束，还在画的会停下。描述和照片都留着，不扣额度。",
  discardConfirm: "放弃",
  discardStay: "留着",
  discarded: "已放弃这份脚本，照片和描述都留着。",
  discardFailed: "没能停下这一轮，脚本和画面都还在。再点一次就行。",
  setAside: "刚才那份脚本留在「成品库」里，随时点开接着做。",
};

const EN_COPY: StudioCopy = {
  heroTitle: "What will you create today?",
  machineTask: "This request is saved, and the video hasn't been started yet. Check the script, pick an opening frame, then make the video.",
  loadedFilm: {
    one: "We brought in {n} photo and the description from that video. Change what you like and make another one.",
    other: "We brought in {n} photos and the description from that video. Change what you like and make another one.",
  },
  loadedProduct: {
    one: "We brought in {n} photo of “{name}”. Now describe the video you want this time.",
    other: "We brought in {n} photos of “{name}”. Now describe the video you want this time.",
  },
  spokenIn: {
    "en-CA": "The new video will be spoken in English.",
    "fr-CA": "The new video will be spoken in French.",
    "zh-CN": "The new video will be spoken in Mandarin.",
  },
  scriptPaused: "AI writing is paused, so scripts can't be written right now. It comes back by itself.",
  moreOptions: "More options",
  switchedOn: "On: {list}",
  more: { captions: "captions", logo: "corner logo", aiLabel: "AI label", endCard: "end card" },
  finishingHint: "The shots are set. You can still change the captions, corner logo and end card under More options until you make the video.",
  draftNeedsInput: "Add a product photo or write a few words first, so the AI knows what to write about.",
  draftNeedsUpload: "Your photos are still uploading. Try again when the first one is done.",
  drafted: "Draft ready. Change anything you like.",
  polished: "Polished. Not what you meant? Choose “Undo”.",
  draftFailed: "We couldn't write it this time. Your own words are still here. Please try again.",
  undo: "Undo",
  startedOver: "Cleared. You're starting fresh.",
  writeFailed: "The script wasn't written this time. It doesn't count toward your monthly videos. Please try again.",
  writingCancelled: "Cancelled. Your photos and description are still here.",
  scriptNotFound: "We couldn't find the script you started. It doesn't count toward your monthly videos. Choose “Write the script” to try again.",
  resumed: "We brought back your script.",
  redrawFailed: "Redrawing didn't start. The frame you had is still here. Please try again.",
  filmFailed: "Your video didn't start. The script and frames are still here. Press the button again; you won't get two videos.",
  discardTitle: "Discard this script and these frames?",
  discardBody: "This script ends here and any drawing stops. Your description and photos stay. It doesn't count toward your monthly videos.",
  discardConfirm: "Discard",
  discardStay: "Keep it",
  discarded: "Script discarded. Your photos and description are still here.",
  discardFailed: "We couldn't stop this one, so the script and frames are still here. Please try again.",
  setAside: "We kept that script in your library. Open it there to carry on.",
};

const FR_COPY: StudioCopy = {
  heroTitle: "Que voulez-vous créer aujourd'hui?",
  machineTask: "Cette demande est enregistrée, mais la vidéo n'est pas encore lancée. Lisez le scénario, choisissez une image d'ouverture, puis créez la vidéo.",
  loadedFilm: {
    one: "Nous avons repris {n}\u00a0photo et la description de cette vidéo. Changez ce que vous voulez, puis faites-en une autre.",
    other: "Nous avons repris {n}\u00a0photos et la description de cette vidéo. Changez ce que vous voulez, puis faites-en une autre.",
  },
  loadedProduct: {
    one: "Nous avons repris {n}\u00a0photo de «\u00a0{name}\u00a0». Décrivez maintenant la vidéo que vous voulez cette fois-ci.",
    other: "Nous avons repris {n}\u00a0photos de «\u00a0{name}\u00a0». Décrivez maintenant la vidéo que vous voulez cette fois-ci.",
  },
  spokenIn: {
    "en-CA": "La narration de la nouvelle vidéo sera en anglais.",
    "fr-CA": "La narration de la nouvelle vidéo sera en français.",
    "zh-CN": "La narration de la nouvelle vidéo sera en mandarin.",
  },
  scriptPaused: "L'écriture par IA est en pause; impossible d'écrire un scénario pour l'instant. Elle reprendra toute seule.",
  moreOptions: "Plus d'options",
  switchedOn: "Inclus\u00a0: {list}",
  more: { captions: "sous-titres", logo: "logo en coin", aiLabel: "mention IA", endCard: "carte de fin" },
  finishingHint: "Les plans sont fixés. Avant de créer la vidéo, vous pouvez encore changer les sous-titres, le logo en coin et la carte de fin dans «\u00a0Plus d'options\u00a0».",
  draftNeedsInput: "Ajoutez d'abord une photo du produit ou écrivez quelques mots, pour que l'IA sache de quoi parler.",
  draftNeedsUpload: "Vos photos sont encore en cours de téléversement. Réessayez dès que la première est prête.",
  drafted: "Le texte est prêt. Changez ce que vous voulez.",
  polished: "Le texte est amélioré. Ce n'est pas ce que vous vouliez dire? Choisissez «\u00a0Annuler\u00a0».",
  draftFailed: "Impossible d'écrire le texte cette fois-ci. Vos mots sont toujours là. Réessayez.",
  undo: "Annuler",
  startedOver: "Tout est effacé. Vous repartez de zéro.",
  writeFailed: "Le scénario n'a pas pu être écrit cette fois-ci. Ça ne compte pas dans vos vidéos du mois. Réessayez.",
  writingCancelled: "C'est annulé. Vos photos et votre description sont toujours là.",
  scriptNotFound: "Nous n'avons pas retrouvé votre scénario. Ça ne compte pas dans vos vidéos du mois. Choisissez «\u00a0Écrire le scénario\u00a0» pour réessayer.",
  resumed: "Vous pouvez reprendre votre scénario.",
  redrawFailed: "La nouvelle image n'a pas été lancée. Celle que vous aviez est toujours là. Réessayez.",
  filmFailed: "Votre vidéo n'a pas été lancée. Le scénario et les images sont toujours là. Appuyez de nouveau sur le bouton\u00a0: une seule vidéo sera créée.",
  discardTitle: "Abandonner ce scénario et ces images?",
  discardBody: "Ce scénario s'arrête ici, et la création des images aussi. Votre description et vos photos sont conservées. Ça ne compte pas dans vos vidéos du mois.",
  discardConfirm: "Abandonner",
  discardStay: "Garder",
  discarded: "Scénario abandonné. Vos photos et votre description sont toujours là.",
  discardFailed: "Impossible d'arrêter ce scénario; il est toujours là, avec ses images. Réessayez.",
  setAside: "Ce scénario vous attend dans votre bibliothèque. Ouvrez-le pour continuer.",
};

const COPY: Record<Locale, StudioCopy> = { "en-US": EN_COPY, "fr-CA": FR_COPY, "zh-CN": ZH_COPY };

/** 恢复接口带回来的一轮：现在做到哪了，当初提交的是什么。 */
interface ResumableRound {
  run: StoryboardRunView;
  context: RoundContext & {
    sourceAssets: StoredPhoto[];
    styleTemplateId: string | null;
    spokenLanguage: SpokenLanguage | null;
  };
}

const photoIds = (photos: readonly UploadedAsset[]) => photos.map((photo) => photo.assetId ?? photo.id);

function clearResumeAddress() {
  const address = addressWithoutResume(window.location.href);
  if (address) window.history.replaceState(null, "", address);
}

/**
 * 创作页：填照片和描述 → AI 导演写脚本、画开场画面 → 挑一张开拍。
 *
 * 这里只管走到哪一步、按下大按钮做什么；每一块界面各在自己的文件里，文案跟着走。
 * 商家填的东西在 use-create-form.ts（带草稿），故事板那一轮在 use-storyboard-round.ts，
 * 坏网络里怎么把一次提交走完在 lib/create/round-request.ts。
 */
export function StreamlinedVideoStudio({
  userId,
  origin,
  initial,
  loadedFrom,
  machineTaskId,
  resume,
  recentSources,
  brandPackages,
  logoUrl,
  forceOnboarding,
  returningUser,
  capabilities,
  readings,
  contactEmail,
}: {
  userId: string;
  /** 从哪个入口开始的（见 create-draft.ts）；页面也拿它当 key：换一个入口就是一张新表单 */
  origin: string;
  initial: CreateFormContent;
  /** 表单里的照片是从哪里带来的：说一声 */
  loadedFrom: { kind: "product"; name: string } | { kind: "film"; newLanguage?: boolean } | null;
  machineTaskId: string | null;
  /** 明确要接着做上一轮：`latest` = 最近的那一轮，其余 = 那一轮的 id */
  resume: string | null;
  recentSources: readonly RecentSource[];
  brandPackages: readonly WorkspaceBrandPackageView[];
  /** 商家自己品牌包里的 Logo；没有 = null */
  logoUrl: string | null;
  forceOnboarding: boolean;
  /** 已经出过成片：不再当新人介绍，读数也才有意义 */
  returningUser: boolean;
  capabilities: PublicCapabilities;
  readings: StudioReadings;
  contactEmail: string | null;
}) {
  const { locale } = useTranslation();
  const router = useRouter();
  const copy = COPY[locale];

  const [busy, setBusy] = useState<CreateBusy | null>(null);
  const [writing, setWriting] = useState<WritingProgress>("writing");
  const [notice, setNotice] = useState<CreateNotice | null>(null);
  /// 按了大按钮却还差的那一项：补上了提示就自己消失
  const [askedFor, setAskedFor] = useState<MissingItem | null>(null);
  const [resumeOffer, setResumeOffer] = useState<ResumableRound | null>(null);
  const [libraryNote, setLibraryNote] = useState<LibraryNoteKind | null>(null);
  const [discard, setDiscard] = useState<"closed" | "asking" | "working">("closed");
  const [moreOpen, setMoreOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [showGuide, setShowGuide] = useState(!returningUser);
  const [onboardingOpen, setOnboardingOpen] = useState(forceOnboarding);
  const [endCardPackageId, setEndCardPackageId] = useState<string | null>(null);
  /// 正在等的那一次写脚本；商家点了取消就记在它身上
  const scriptWait = useRef<{ cancelled: boolean } | null>(null);
  /// 离开这一页时叫停所有还在等的
  const leaving = useRef(new AbortController());
  const filmSubmitted = useRef(false);

  const round = useStoryboardRound({
    locale,
    paused: busy !== null || discard === "working",
    onGone: (runId) => {
      forgetRound(runId);
      setNotice({ text: CUSTOMER_ERROR_COPY[locale].STORYBOARD_CANCELLED, help: null });
    },
    onRedrawFailed: (error) => setNotice(noticeFromError(error, locale, copy.redrawFailed)),
  });
  const { run } = round;
  const form = useCreateForm({ userId, origin, initial, locale, roundId: run?.id ?? null });
  const { options, opened } = form;
  const content: CreationContent = {
    prompt: form.prompt,
    photos: form.photos.assets,
    options,
    /// 脚本写好之后，台词是什么语言以脚本为准
    spokenLanguage: run?.director?.spokenLanguage ?? form.spokenLanguage,
  };
  const step = nextCreateStep({
    busy,
    photoCount: content.photos.length,
    uploading: form.photos.uploading,
    description: content.prompt,
    signoff: { enabled: options.signoffEnabled, brandName: options.signoffBrand, cta: options.signoffCta },
    lineBlocked: round.lineBlocked,
    round: round.progress,
  });
  const missing = step.kind === "missing" && step.item === askedFor ? step.item : null;
  const locked = busy === "storyboard" || busy === "dispatch";

  function attemptKey(kind: string) {
    return `${kind}:${userId}`;
  }

  function keepAttempt(kind: string, attempt: StoredAttempt | null) {
    persistStoredAttempt(deviceStorage(), attemptKey(kind), attempt);
  }

  /** 这一轮到此为止（放弃了，或者已经拿去出片）：这台设备不再提它，提交记录也一起清掉。 */
  function forgetRound(runId: string) {
    markStoryboardRunDismissed(deviceStorage(), runId);
    keepAttempt(SCRIPT_ATTEMPT, null);
    keepAttempt(FILM_ATTEMPT, null);
  }

  function dismissOffer() {
    if (resumeOffer) markStoryboardRunDismissed(deviceStorage(), resumeOffer.run.id);
    setResumeOffer(null);
    clearResumeAddress();
  }

  /** 大按钮：永远做下一步（见 next-step.ts）。 */
  function act() {
    setNotice(null);
    switch (step.kind) {
      case "missing": {
        const field = MISSING_FIELD[step.item];
        setAskedFor(step.item);
        if (step.item === "signoff_brand" || step.item === "signoff_cta") setMoreOpen(true);
        reveal(field.id, { focus: field.focus, block: field.focus ? "center" : "start" });
        return;
      }
      case "write":
        return void writeScript();
      case "look":
        return reveal(OPENING_FRAMES_ID, { focus: true });
      case "redraw":
        return void round.redraw(step.frameId);
      case "restart":
        return setDiscard("asking");
      case "film":
        return void makeFilm(step.frameId);
      case "submit":
        return void makeFilm(null);
    }
  }

  /** 让 AI 导演写脚本、画开场画面。 */
  function writeScript() {
    dismissOffer();
    setLibraryNote(null);
    /// 还挂着的「撤销」会改动表单：脚本是按现在这份写的，从这里起不能再换
    toast.dismiss();
    /// 带进来的内容一个字没改就提交，也要留一份草稿：刷新之后靠它认回这一轮
    form.touch();
    const body = JSON.stringify(storyboardRequestBody(content, machineTaskId));
    const attempt = attemptFor(loadStoredAttempt(deviceStorage(), attemptKey(SCRIPT_ATTEMPT)), body);
    keepAttempt(SCRIPT_ATTEMPT, attempt);
    return awaitScript("writing", (watch) => requestRound<StoryboardRunView>({ fingerprint: body, key: attempt.key, body }, watch));
  }

  /** 等一份脚本写出来，写好就换上。商家中途取消了，表单当场放开；它后来写出来了，就去服务端停掉。 */
  async function awaitScript(progress: WritingProgress, script: (watch: RoundWatch) => Promise<StoryboardRunView | null>) {
    const { signal } = leaving.current;
    const wait = { cancelled: false };
    scriptWait.current = wait;
    setBusy("storyboard");
    setWriting(progress);
    reveal(WRITING_ID, { block: "nearest" });
    try {
      const written = await script({
        signal,
        skip: loadDismissedStoryboardRunIds(deviceStorage()),
        cancelled: () => wait.cancelled,
        onLost: () => {
          if (!wait.cancelled) setWriting("lost");
        },
      });
      if (wait.cancelled) {
        if (written) {
          markStoryboardRunDismissed(deviceStorage(), written.id);
          await cancelRound(written.id);
        }
        return;
      }
      if (signal.aborted) return;
      if (written) {
        keepAttempt(SCRIPT_ATTEMPT, null);
        setMoreOpen(false);
        round.take(written);
        reveal(ROUND_ID, { focus: true });
      } else {
        /// 那把键留着：要是其实写成了，同样的内容再点一次，拿回来的就是那一份，不会多写一份
        setNotice({ text: copy.scriptNotFound, help: null });
      }
    } catch (error) {
      if (wait.cancelled || signal.aborted) return;
      /// 服务端明确说没成才作废这一次；只是没等到答复的，再点一次用的还是同一把键
      if (error instanceof RequestRefused) keepAttempt(SCRIPT_ATTEMPT, null);
      setNotice(noticeFromError(error, locale, copy.writeFailed));
    }
    scriptWait.current = null;
    setBusy(null);
  }

  function cancelWriting() {
    if (scriptWait.current) scriptWait.current.cancelled = true;
    scriptWait.current = null;
    const attempt = loadStoredAttempt(deviceStorage(), attemptKey(SCRIPT_ATTEMPT));
    if (attempt) void cancelSubmission(attempt.key);
    keepAttempt(SCRIPT_ATTEMPT, null);
    setBusy(null);
    toast.success(copy.writingCancelled);
    /// 「取消」自己跟着进度一起没了：焦点回到大按钮
    reveal(CREATE_BUTTON_ID, { focus: true, block: "nearest" });
  }

  /** 存好正在改的台词 → 定下这张画面 → 提交出片。哪一步没成就停在哪一步，再点一次从那里接着走。 */
  async function makeFilm(frameId: string | null) {
    let current = run;
    if (!current) return;
    setBusy("dispatch");
    try {
      if (round.lineEdit) current = await round.saveLine();
      if (!current) {
        reveal(LINE_EDIT_ID, { focus: true, block: "center" });
      } else {
        if (current.status !== "APPROVED") {
          current = await approveRound<StoryboardRunView>(current.id, frameId);
          round.take(current);
        }
        /// 提交好了就一直转到新页面打开，免得又点一下
        if (await submitFilm(current.id)) return;
      }
    } catch (error) {
      setNotice(noticeFromError(error, locale, copy.filmFailed));
    }
    setBusy(null);
  }

  async function submitFilm(storyboardRunId: string): Promise<boolean> {
    const endCardPackage = brandPackages.find((entry) => entry.id === endCardPackageId) ?? null;
    const body = JSON.stringify({ request: filmRequest(content, { hasLogo: logoUrl !== null, endCardPackage }), storyboardRunId });
    const attempt = attemptFor(loadStoredAttempt(deviceStorage(), attemptKey(FILM_ATTEMPT)), body);
    keepAttempt(FILM_ATTEMPT, attempt);
    const payload = await requestFilm<CustomerVideoDispatchResponse>({ key: attempt.key, body });
    if (!payload.ok) {
      if (shouldResetDispatchAttempt(payload)) keepAttempt(FILM_ATTEMPT, null);
      setNotice(noticeFromPayload(payload, locale, copy.filmFailed));
      return false;
    }
    forgetRound(storyboardRunId);
    form.forget();
    filmSubmitted.current = true;
    requestPulseRefresh();
    router.push(payload.nextUrl ?? "/app/library");
    return true;
  }

  /** 放弃这一轮：先让服务端真停下，停成了才回到表单。 */
  async function discardRound() {
    if (!run) return;
    setDiscard("working");
    try {
      await cancelRound(run.id);
      forgetRound(run.id);
      round.clear();
      setNotice(null);
      toast.success(copy.discarded);
      reveal(FORM_ID, { focus: true });
    } catch (error) {
      setNotice(noticeFromError(error, locale, copy.discardFailed));
    }
    setDiscard("closed");
  }

  /** 先放着这一轮，另外做一条：它留在成品库里，随时能回来接着做。 */
  function setRoundAside(runId: string) {
    forgetRound(runId);
    round.clear();
    form.startOver();
    setNotice(null);
    setAskedFor(null);
    toast.success(copy.setAside);
    reveal(FORM_ID, { focus: true });
  }

  /** 表单里现在就是那一轮当初提交的内容。草稿记着是哪一轮的，不用逐字去比。 */
  function formHolds({ run: found, context }: ResumableRound) {
    if (!form.touched && opened?.roundId === found.id) return true;
    return formMatchesRound({ prompt: form.prompt, photoIds: photoIds(form.photos.assets) }, context);
  }

  /** 接着做那一轮：表单换成它当初提交的内容；本来就是同样的内容，草稿里的收尾设置留着。 */
  function resumeRound(resumable: ResumableRound) {
    const { run: found, context } = resumable;
    const same = formHolds(resumable);
    form.fill({
      prompt: context.prompt,
      photos: context.sourceAssets.map(productPhotoAsset),
      options: {
        ...(same ? options : initial.options),
        durationSec: context.durationSec === 30 ? 30 : 15,
        aspectRatio: context.aspectRatio as AspectRatio,
        styleTemplateId: context.styleTemplateId,
        spokenLanguage: context.spokenLanguage,
      },
    });
    unmarkStoryboardRunDismissed(deviceStorage(), found.id);
    setResumeOffer(null);
    clearResumeAddress();
    round.take(found);
    toast.dismiss();
    toast.success(copy.resumed);
  }

  function startOver() {
    const before = form.startOver();
    keepAttempt(SCRIPT_ATTEMPT, null);
    setNotice(null);
    setAskedFor(null);
    toast.success(copy.startedOver, undoable(copy.undo, () => form.fill(before)));
    reveal(FORM_ID, { focus: true, block: "nearest" });
  }

  /** 「帮我写 / 帮我润色」：AI 看着商品图起草两三句。写坏了能撤销，没写成原来的字都在。 */
  async function draftDescription() {
    const before = form.prompt;
    const hint = before.trim();
    if (content.photos.length === 0 && !hint) {
      toast(form.photos.uploading ? copy.draftNeedsUpload : copy.draftNeedsInput);
      return;
    }
    const { signal } = leaving.current;
    setBusy("description");
    try {
      const response = await fetch("/api/video-generation/prompt-draft", {
        method: "POST",
        signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          assetIds: photoIds(content.photos).slice(0, 6),
          hint: hint || null,
          durationSec: options.durationSec,
          language: locale,
        }),
      });
      const payload = (await response.json().catch(() => null)) as { code?: string; description?: string | null } | null;
      if (!response.ok) throw new RequestRefused(response.status, payload);
      if (payload?.description) {
        form.write(payload.description);
        if (hint) {
          toast.success(copy.polished, undoable(copy.undo, () => form.write(before)));
        } else {
          toast.success(copy.drafted);
        }
      } else {
        toast.error(copy.draftFailed);
      }
    } catch (error) {
      if (signal.aborted) return;
      toast.error(noticeFromError(error, locale, copy.draftFailed).text);
    }
    setBusy(null);
  }

  function keepGuide(show: boolean) {
    setShowGuide(show);
    if (show) deviceStorage().removeItem(GUIDE_STORAGE_KEY);
    else deviceStorage().setItem(GUIDE_STORAGE_KEY, "dismissed");
  }

  const onFormOpened = useEffectEvent(({ prompt, photos, options: { durationSec, aspectRatio }, roundId }: OpenedForm) => {
    const storage = deviceStorage();
    if (storage.getItem(GUIDE_STORAGE_KEY) === "dismissed") setShowGuide(false);
    return {
      form: { prompt: prompt.trim(), durationSec, aspectRatio, sourceAssets: photoIds(photos).map((id) => ({ id })) },
      roundId,
      wantedRunId: resume === "latest" ? null : resume,
      script: loadStoredAttempt(storage, attemptKey(SCRIPT_ATTEMPT)),
      film: loadStoredAttempt(storage, attemptKey(FILM_ATTEMPT)),
    };
  });
  const onLookedBack = useEffectEvent((last: LastTime<ResumableRound>) => {
    switch (last.kind) {
      case "filmed":
        forgetRound(last.runId);
        if (form.prompt.trim() === last.prompt) form.startOver();
        return setLibraryNote("filmed");
      case "writing": {
        const { fingerprint, startedAt } = last.script;
        return void awaitScript("finding", async (watch) => {
          const found = await waitForRound<ResumableRound>(fingerprint, startedAt + SCRIPT_MAY_APPEAR_MS, watch);
          return found?.run ?? null;
        });
      }
      case "closed":
        /// 说一声，别让商家对着表单猜脚本去哪了
        clearResumeAddress();
        return setLibraryNote("closed");
      case "round": {
        const { round: found } = last;
        const decision = decideStoryboardResume({
          runStatus: found.run.status,
          formTouched: form.touched || !form.empty,
          formStored: !form.touched && Boolean(opened?.roundId),
          sameContent: formHolds(found),
          prefilled: origin !== "blank",
          resumeRequested: resume !== null,
          dismissed: loadDismissedStoryboardRunIds(deviceStorage()).includes(found.run.id),
          storyboardOnPage: run !== null || scriptWait.current !== null,
        });
        if (decision === "apply") resumeRound(found);
        else if (decision === "offer") setResumeOffer(found);
      }
    }
  });

  /// 草稿放回表单之后（opened）才回头看上次走到哪了：早一步，答案拿去和还空着的表单比，会认不出就是同一轮
  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    leaving.current = controller;
    lookBack<ResumableRound>(onFormOpened(opened), controller.signal).then(
      (last) => onLookedBack(last),
      /// 只会是「已经离开了这一页」
      () => undefined,
    );
    return () => controller.abort();
  }, [opened]);

  /// 片子交出去之后，看过的页面都旧了（本月用了几条、成品库里有哪些）：等成片页真打开了再作废。
  /// 紧跟着 push 就 refresh，Next 会把「打开新页」变成「换掉这一页」：在成片页按后退会跳过创作页，甚至离开网站
  useEffect(
    () => () => {
      if (filmSubmitted.current) router.refresh();
    },
    [router],
  );

  const usage = readings.quotaLimit > 0 ? { used: readings.quotaUsed, limit: readings.quotaLimit } : null;
  const usedUp = usage !== null && usage.used >= usage.limit ? "videos" : readings.filmingUsedUp ? "filming" : null;
  const notices = <CreateNotices notice={notice} locale={locale} contactEmail={contactEmail} />;
  /// 刚被拒过的那条提醒已经带着同样的下一步，不重复
  const usedUpNotice = usedUp && notice?.help !== "plan" ? <UsedUpNotice usedUp={usedUp} locale={locale} contactEmail={contactEmail} /> : null;
  const actionBar = (
    <CreateActionBar
      step={step}
      round={run === null ? "none" : run.status === "APPROVED" ? "approved" : "open"}
      usage={usage}
      writing={writing}
      locale={locale}
      onAct={act}
      onCancelWriting={cancelWriting}
    />
  );
  const switchedOn = [
    options.captionsEnabled && copy.more.captions,
    options.cornerLogo && logoUrl && copy.more.logo,
    postTarget(options).aiLabel && copy.more.aiLabel,
    options.signoffEnabled && copy.more.endCard,
  ].filter(Boolean);
  const moreOptions = (
    <div className="space-y-2">
      <Button
        type="button"
        variant="ghost"
        aria-expanded={moreOpen}
        aria-controls={MORE_ID}
        onClick={() => setMoreOpen(!moreOpen)}
        className="h-auto min-h-(--control-height) w-full justify-between gap-3 whitespace-normal py-2 text-left"
      >
        <span>
          {copy.moreOptions}{" "}
          {switchedOn.length > 0 ? (
            <span className="ml-1 text-meta font-normal text-muted-foreground">{interpolate(copy.switchedOn, { list: switchedOn.join(" · ") })}</span>
          ) : null}
        </span>
        <ChevronDown className={cn("transition-transform duration-fast motion-reduce:transition-none", moreOpen && "rotate-180")} aria-hidden />
      </Button>
      <div id={MORE_ID} hidden={!moreOpen}>
        <MoreOptions
          options={options}
          spokenLanguage={content.spokenLanguage}
          locale={locale}
          disabled={locked}
          logoUrl={logoUrl}
          brandNameMissing={missing === "signoff_brand"}
          onChange={form.choose}
          scriptWritten={run !== null}
          prompt={form.prompt}
          onPromptChange={form.write}
        >
          {BRAND_END_CARD_ENTRY_ENABLED ? (
            <BrandEndCardField
              brandPackages={brandPackages}
              selectedId={endCardPackageId}
              locale={locale}
              disabled={locked}
              onChange={setEndCardPackageId}
            />
          ) : null}
        </MoreOptions>
      </div>
    </div>
  );
  const broughtIn = content.photos.filter((photo) => initial.photos.some((entry) => entry.id === photo.id)).length;
  /// 「做一条法语版」进来的：说清这条新片用哪种语言念。跟着表单上现在选的走，改了选项这句也跟着改
  const spokenIn = loadedFrom?.kind === "film" && loadedFrom.newLanguage ? copy.spokenIn[content.spokenLanguage] : null;

  return (
    <div className="space-y-4 pb-4" data-testid="streamlined-video-studio">
      <FirstRunOnboardingDialog
        open={onboardingOpen}
        locale={locale}
        keepHints={showGuide}
        onKeepHintsChange={keepGuide}
        onSkip={() => setOnboardingOpen(false)}
        onStart={() => {
          setOnboardingOpen(false);
          reveal(ADD_PHOTOS_ID, { focus: true, block: "center" });
        }}
      />
      {/* 写脚本、画画面都要等：进展有了变化就念一句 */}
      <p role="status" className="sr-only">
        {busy === "storyboard" ? writingAnnouncement(writing, locale) : run ? openingFramesAnnouncement(run, locale) : ""}
      </p>

      <section aria-labelledby="create-hero-title" className="mx-auto w-full max-w-[52.5rem] space-y-4 md:pt-4">
        <header className="text-center">
          <h1 id="create-hero-title" className="create-hero-title">{copy.heroTitle}</h1>
        </header>

        {run ? (
          <>
            <RoundSummary photos={content.photos} prompt={content.prompt} options={options} spokenLanguage={content.spokenLanguage} locale={locale} />
            <WorkflowRail {...railStage(run, busy)} locale={locale} />
            {usedUpNotice}
          </>
        ) : (
          <>
            {machineTaskId ? <p className="text-pretty text-meta text-muted-foreground" data-testid="machine-task-confirmation">{copy.machineTask}</p> : null}
            {libraryNote ? <LibraryNote kind={libraryNote} locale={locale} /> : null}
            {resumeOffer ? (
              <ResumeOffer
                status={resumeOffer.run.status}
                description={resumeOffer.context.prompt}
                locale={locale}
                disabled={busy !== null}
                onApply={() => {
                  resumeRound(resumeOffer);
                  reveal(ROUND_ID, { focus: true });
                }}
                onDismiss={() => {
                  dismissOffer();
                  reveal(FORM_ID, { focus: true, block: "nearest" });
                }}
              />
            ) : form.restored ? (
              <DraftRestoredNote locale={locale} disabled={busy !== null} onStartOver={startOver} />
            ) : loadedFrom && (broughtIn > 0 || spokenIn) ? (
              <p role="status" className="text-pretty text-meta text-success" data-testid="prefill-assets-notice">
                {broughtIn === 0
                  ? null
                  : loadedFrom.kind === "product"
                    ? interpolate(plural(locale, broughtIn, copy.loadedProduct), { name: loadedFrom.name })
                    : plural(locale, broughtIn, copy.loadedFilm)}
                {spokenIn ? <span className="block">{spokenIn}</span> : null}
              </p>
            ) : null}

            {/* 手机上的顺序：照片和描述 → 一行选择 → 大按钮。整张卡都能拖进照片 */}
            <div
              id={FORM_ID}
              tabIndex={-1}
              data-testid="streamlined-video-prompt"
              className={cn(
                "scroll-mt-24 space-y-5 rounded-(--radius-prompt) border bg-surface p-3 outline-none transition-colors duration-fast ease-out motion-reduce:transition-none sm:p-5",
                dragOver ? "border-(--accent-line)" : "border-border",
              )}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes("Files")) return;
                /// 锁住时也要接住：不接的话浏览器会离开这一页去打开那张图
                event.preventDefault();
                setDragOver(!locked);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false);
              }}
              onDrop={(event) => {
                /// 拖的是一段字：让它照常落进描述框
                if (!event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                setDragOver(false);
                if (!locked) form.photos.add(Array.from(event.dataTransfer.files));
              }}
            >
              <ProductPhotoField
                photos={form.photos}
                locale={locale}
                disabled={locked}
                missing={missing === "photos" ? "none" : missing === "uploads" ? "pending" : null}
              />
              <DescriptionField
                value={form.prompt}
                locale={locale}
                locked={locked}
                drafting={busy === "description"}
                missing={missing === "description"}
                onChange={form.write}
                onDraft={() => void draftDescription()}
              />
              <CreateChoices options={options} spokenLanguage={content.spokenLanguage} locale={locale} disabled={locked} onChange={form.choose} />
              {featureGate(capabilities, "scriptWriting").status === "blocked" ? (
                <p className="text-pretty text-meta text-gold" data-testid="create-capability-notice">{copy.scriptPaused}</p>
              ) : null}
              {notices}
              {usedUpNotice}
              {actionBar}
            </div>
            {moreOptions}
            {form.empty && recentSources.length > 0 ? <RecentSources sources={recentSources} locale={locale} /> : null}
            {showGuide ? <GuideStrip locale={locale} onDismiss={() => keepGuide(false)} /> : null}
            {returningUser ? <CreateReadings readings={readings} locale={locale} /> : null}
          </>
        )}
      </section>

      {run ? (
        <div id={ROUND_ID} tabIndex={-1} className="scroll-mt-24 space-y-4 outline-none">
          {/* 滚到的、按 Tab 走到的东西都停在顶栏和底下那条大按钮之间，不能被它们盖住 */}
          <div className="space-y-4 [&_*]:scroll-mt-20 [&_*]:scroll-mb-52">
            <StoryboardWorkflowPanel
              run={run}
              locale={locale}
              locked={locked}
              busyFrameId={round.busyFrameId}
              pickedOrdinal={round.pickedOrdinal}
              lineEdit={round.lineEdit}
              savingLine={round.savingLine}
              lineError={round.lineError}
              referenceOptions={content.photos.map((photo) => ({ assetId: photo.assetId ?? photo.id, url: photo.url, label: photo.fileName }))}
              onPick={round.pick}
              onRegenerate={(frameId, wishes) => {
                setNotice(null);
                void round.redraw(frameId, wishes);
              }}
              onLineEdit={round.editLine}
              onSaveLine={() => void round.saveLine()}
              onDiscard={() => setDiscard("asking")}
              onSetAside={() => setRoundAside(run.id)}
            />
            <div className="mx-auto w-full max-w-[52.5rem] space-y-2">
              <p className="text-pretty text-meta text-tertiary" data-testid="finishing-editable-hint">{copy.finishingHint}</p>
              {moreOptions}
            </div>
          </div>
          <ConfirmDialog
            open={discard !== "closed"}
            onOpenChange={(open) => setDiscard(open ? "asking" : "closed")}
            testId="discard-round-confirm"
            tone="danger"
            busy={discard === "working"}
            title={copy.discardTitle}
            description={copy.discardBody}
            confirmLabel={copy.discardConfirm}
            cancelLabel={copy.discardStay}
            onConfirm={() => void discardRound()}
          />
          {/* 贴底常驻，窄屏也看得到唯一的主按钮。它浮在面板之上，用更亮一级的实底：
              透明的话，滚动时下面的镜头清单会透上来叠在一起（2026-11-17 线上实测） */}
          <div
            data-testid="storyboard-sticky-bar"
            className="sticky bottom-20 z-10 space-y-3 rounded-(--radius-card) border border-border-strong bg-raised p-3 shadow-(--shadow-card) md:bottom-10"
          >
            {notices}
            {actionBar}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * 改了商家东西的那条提示：多留一会儿，带一个拇指点得准、键盘走到时看得见的「撤销」
 *（sonner 自带的按钮只有 24px 高，焦点是一圈黑影，深色提示条上等于没有）。
 */
function undoable(label: string, undo: () => void) {
  return {
    duration: UNDO_MS,
    action: { label, onClick: undo },
    classNames: {
      actionButton: "!h-11 !shrink-0 !border !border-border-strong !bg-secondary !px-4 !text-body !text-secondary-foreground",
    },
  };
}

/** 五步流程走到哪了：还在画、可以挑了、定了画面在提交。 */
function railStage(run: StoryboardRunView, busy: CreateBusy | null): { current: number; working: boolean } {
  if (run.status === "APPROVED" || busy === "dispatch") return { current: 4, working: busy === "dispatch" };
  return run.canApprove ? { current: 3, working: false } : { current: 2, working: run.status === "GENERATING" };
}
