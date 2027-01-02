"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { FINISHING_BRAND_NAME_ID, FINISHING_CTA_ID } from "@/components/finishing/finishing";
import { chosenLogo, finishingProblem, finishingSummary, type FinishingBrand } from "@/components/finishing/finishing-value";
import { buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { reveal } from "@/components/ui/reveal";
import { CREATE_COPY, type CreateCopy } from "@/components/video-generation/create-copy";
import { CreateNotices, UsedUpNotice, usedUpText, type UsedUp } from "@/components/video-generation/create-notices";
import { DESCRIPTION_ID, OWN_LINES_ID } from "@/components/video-generation/description-field";
import { MakeBar } from "@/components/video-generation/make-bar";
import { framePickId, openingFramesAnnouncement } from "@/components/video-generation/opening-frames";
import { ADD_PHOTOS_ID, PHOTOS_ID, photoNewsText } from "@/components/video-generation/product-photo-field";
import type { ProductShortcut } from "@/components/video-generation/product-row";
import { expectedFrames, frameAt, frameDone, type StoryboardRunView } from "@/components/video-generation/round-view";
import { lineFieldId } from "@/components/video-generation/script-sheet";
import { StepForm } from "@/components/video-generation/step-form";
import { StepScript } from "@/components/video-generation/step-script";
import { StepsLine } from "@/components/video-generation/steps-line";
import { useCreateForm, type CreateFormContent } from "@/components/video-generation/use-create-form";
import { forgetFilmOrder, storedFilmOrder, useFilmOrder } from "@/components/video-generation/use-film-order";
import { useScriptWriting } from "@/components/video-generation/use-script-writing";
import { useStoryboardRound } from "@/components/video-generation/use-storyboard-round";
import { WRITE_BUTTON_ID, writingAnnouncement } from "@/components/video-generation/write-bar";
import { plural, quoted } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import { interpolate } from "@/i18n/translate";
import { useTranslation } from "@/i18n/useTranslation";
import { featureGate, type PublicCapabilities } from "@/lib/capabilities/registry";
import { startsByItself, wantedRun } from "@/lib/create/arrival";
import { finishingOf, loadScriptChoices, saveScriptChoices } from "@/lib/create/create-draft";
import { noticeFromError, noticeFromPayload, type CreateNotice } from "@/lib/create/create-notice";
import { filmRequest, storyboardRequestBody, type CreationContent } from "@/lib/create/creation-request";
import { deviceStorage } from "@/lib/create/device-storage";
import { markStoryboardRunDismissed, unmarkStoryboardRunDismissed } from "@/lib/create/dismissed-rounds";
import { nextCreateStep, type MissingItem } from "@/lib/create/next-step";
import { productPhotoAsset, type StoredPhoto } from "@/lib/create/product-photo";
import { approveRound, cancelRound, lookBack, RequestRefused, type LastTime, type RoundContext } from "@/lib/create/round-request";
import { UNFINISHED_KEPT_DAYS } from "@/lib/create/unfinished-kept";
import { requestPulseRefresh } from "@/lib/exchange/pulse";
import { cn } from "@/lib/utils";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";
import type { AspectRatio } from "@/types/video-generation";

/** 差哪一项，就带商家去哪里。 */
const MISSING_FIELD: Record<Exclude<MissingItem, "uploads" | "spoken_line">, string> = {
  photos: ADD_PHOTOS_ID,
  description: DESCRIPTION_ID,
  description_long: DESCRIPTION_ID,
  own_lines_long: OWN_LINES_ID,
  signoff_brand: FINISHING_BRAND_NAME_ID,
  signoff_cta: FINISHING_CTA_ID,
};

/// 这个月的脚本只剩这么几份时，在按钮下面说一声
const FEW_SCRIPTS_LEFT = 2;

/** 恢复接口带回来的一份脚本：现在做到哪了，当初提交的是什么。 */
interface ResumableRound {
  run: StoryboardRunView;
  context: RoundContext & {
    sourceAssets: StoredPhoto[];
    styleTemplateId: string | null;
    spokenLanguage: SpokenLanguage | null;
  };
}

/** 一份还没开拍的脚本：在空白页上提一句，点了接着做。 */
export interface WaitingScript {
  id: string;
  title: string;
}

/** 焦点原来在的那颗按钮跟着进度一起没了：等页面换好，掉了的焦点接到这里，不滚动。人在别处就不动他。 */
function keepFocus(id: string) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) document.getElementById(id)?.focus({ preventScroll: true });
    }),
  );
}

/** 地址里拿掉一项，别的都留着（自己开始写时拿掉 go：刷新、后退都不会再来一次，照片和描述还是那条片的）。 */
function dropFromAddress(name: string) {
  const address = new URL(window.location.href);
  address.searchParams.delete(name);
  window.history.replaceState(null, "", address);
}

function showInAddress(runId: string | null) {
  const address = new URL(window.location.href);
  address.search = runId ? `?resume=${encodeURIComponent(runId)}` : "";
  window.history.replaceState(null, "", address);
}

/**
 * 新建视频：照片和描述 → 脚本和开场画面 → 生成视频。
 *
 * 这里只管走到哪一步、按下按钮做什么；每一步的界面在 step-form.tsx / step-script.tsx，各块的字跟着各块走。
 * 商家填的东西在 use-create-form.ts（带草稿），那份脚本在 use-storyboard-round.ts，
 * 写脚本的等待在 use-script-writing.ts，提交出片在 use-film-order.ts，坏网络里怎么把一次提交走完在 lib/create/round-request.ts。
 */
export function CreateStudio({
  userId,
  origin,
  initial,
  loadedFrom,
  machineTaskId,
  resumeRunId,
  products,
  waitingScripts,
  waitingCount,
  scripts,
  brands,
  shopName,
  capabilities,
  usage,
  usedUp,
  contactEmail,
}: {
  userId: string;
  /** 从哪个入口开始的（见 create-draft.ts）；页面也拿它当 key：换一个入口就是一张新表单 */
  origin: string;
  initial: CreateFormContent;
  /** 表单里的照片是从哪里带来的：说一声 */
  loadedFrom: { kind: "product"; name: string } | { kind: "film"; newLanguage: boolean } | null;
  machineTaskId: string | null;
  /** 地址里点名要接着做的那份脚本 */
  resumeRunId: string | null;
  products: readonly ProductShortcut[];
  waitingScripts: readonly WaitingScript[];
  /** 等着的脚本一共几份（页面只带来前几份的名字） */
  waitingCount: number;
  /** 这个月还能写几份脚本；不限量、读不到 = null（什么都不说） */
  scripts: { left: number; limit: number } | null;
  /** 商家自己存的品牌，默认的在最前 */
  brands: readonly FinishingBrand[];
  shopName: string;
  capabilities: PublicCapabilities;
  usage: { used: number; limit: number } | null;
  usedUp: UsedUp | null;
  contactEmail: string | null;
}) {
  const { locale } = useTranslation();
  const router = useRouter();
  const copy = CREATE_COPY[locale];

  const [busy, setBusy] = useState<"description" | "dispatch" | null>(null);
  const [notice, setNotice] = useState<CreateNotice | null>(null);
  /// 刚做完的一件小事（取消了、清空了）：写在按钮上面，也念一遍
  const [flash, setFlash] = useState<string | null>(null);
  /// 按了按钮却还差的那一项：补上了提示就自己消失
  const [askedFor, setAskedFor] = useState<MissingItem | null>(null);
  /// 照片还在传时按了「写脚本」：记着，传完自己开始。记下当时有几张没传上去的
  const [startWhenIn, setStartWhenIn] = useState<{ failed: number; since: number } | null>(null);
  /// 打开页面那一刻地址里写的：点名要哪份脚本、要不要自己开始写。比服务端带来的属性新（见 lib/create/arrival.ts）
  const address = useSearchParams();
  const addressRunId = address.get("resume");
  const [wanted] = useState(() => wantedRun(resumeRunId, addressRunId));
  const addressSaysGo = address.get("go") === "1";
  const [opening, setOpening] = useState(wanted !== null);
  const [aside, setAside] = useState<"filmed" | "closed" | { kept: string } | null>(null);
  const [discard, setDiscard] = useState<"closed" | "asking" | "working">("closed");
  const [dragOver, setDragOver] = useState(false);
  /// 开始写脚本时焦点在不在那颗按钮或描述框上：在，就接到换上来的那一行进度上
  const [writingFromForm, setWritingFromForm] = useState(false);
  const filmSubmitted = useRef(false);
  const autoStarted = useRef(false);

  const round = useStoryboardRound({
    locale,
    paused: busy === "dispatch" || discard === "working",
    onGone: (runId) => {
      closeRound(runId);
      form.continueAsBlank();
      showInAddress(null);
      setFlash(copy.gone);
    },
    onRedrawFailed: (error) => setNotice(noticeFromError(error, locale, copy.redrawFailed)),
  });
  const { run } = round;
  const form = useCreateForm({ userId, origin, initial, locale, keepDraft: run === null, startsFromLast: loadedFrom?.kind !== "film" });
  const { options } = form;
  const order = useFilmOrder(userId);
  const script = useScriptWriting({
    attemptKey: `${userId}:${origin}`,
    onWritten: (written) => {
      /// 写手那一刻焦点在「取消」上，它跟着进度一起没了：带到脚本上。人在别处打字就不动他
      const lostFocus = document.activeElement === document.body || document.activeElement?.closest("[data-testid=create-writing]");
      form.forget();
      round.take(written);
      showInAddress(written.id);
      if (!lostFocus) return;
      /// 到了第二步就像翻了一页：从头看起，步骤那一行已经走到 2
      window.scrollTo(0, 0);
      reveal("create-script-title", { focus: true, block: "nearest" });
    },
    onNotFound: () => {
      setNotice({ text: copy.scriptNotFound, help: null });
      keepFocus(WRITE_BUTTON_ID);
    },
    onFailed: (error) => {
      setNotice(noticeFromError(error, locale, copy.writeFailed));
      keepFocus(WRITE_BUTTON_ID);
    },
  });
  const writing = script.writing;
  const vertical = options.aspectRatio === "9:16";
  const logo = chosenLogo(brands, options);
  const hasLogo = logo !== null;
  const content: CreationContent = {
    prompt: form.prompt,
    photos: form.photos.assets,
    /// 落款那两行字还放不下：脚本先照没有落款的写，到最后一步再请他改
    options: run === null && finishingProblem(options) ? { ...options, signoffEnabled: false } : options,
    /// 脚本写好之后，台词是什么语言以脚本为准
    spokenLanguage: run?.director?.spokenLanguage ?? form.spokenLanguage,
  };
  const step = nextCreateStep({
    busy: writing ? "storyboard" : busy,
    photoCount: content.photos.length,
    uploading: form.photos.uploading,
    description: content.prompt,
    ownLines: options.voiceoverScript,
    signoff: { enabled: run !== null && options.signoffEnabled, brandName: options.signoffBrand, cta: options.signoffCta },
    lineBlocked: round.blockedLine !== null,
    round: round.progress,
  });
  const missing = step.kind === "missing" && step.item === askedFor ? step.item : null;
  const locked = writing !== null || busy === "dispatch";
  const failedPhotos = form.photos.slots.filter((slot) => slot.problem).length;
  /// 脚本也用完了（条数先用完时，usedUp 说的是条数）：这句话站在「写脚本」的位置上
  const noScripts = usedUp && scripts?.left === 0 ? usedUpText({ kind: "scripts", limit: scripts.limit, newOn: usedUp.newOn }, locale) : null;

  /** 这份脚本到此为止（不要了，或者已经拿去出片）：这台设备不再提它。 */
  function closeRound(runId: string) {
    markStoryboardRunDismissed(deviceStorage(), runId);
    saveScriptChoices(deviceStorage(), userId, runId, null);
    forgetFilmOrder(userId, runId);
    script.forget();
  }

  /** 按钮：永远做下一步（见 next-step.ts）。 */
  function act() {
    /// 按钮不在了，描述框里的 Ctrl/⌘+回车也不该写得动
    if (run === null && noScripts) return;
    setNotice(null);
    setFlash(null);
    switch (step.kind) {
      case "missing": {
        setAskedFor(step.item);
        if (step.item === "uploads") {
          setStartWhenIn({ failed: failedPhotos, since: Date.now() });
          return reveal(PHOTOS_ID, { block: "nearest" });
        }
        if (step.item === "spoken_line") {
          const [shot, line] = (round.blockedLine ?? "1-0").split("-").map(Number);
          return reveal(lineFieldId({ shot, line }), { focus: true, block: "center" });
        }
        return reveal(MISSING_FIELD[step.item], { focus: true, block: "center" });
      }
      case "write":
        return void writeScript(false);
      case "look":
        return reveal(framePickId(run?.frames.find(frameDone)?.ordinal ?? 0), { focus: true, block: "center" });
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

  function writeScript(auto: boolean) {
    setAside(null);
    /// 按钮按下去就没了，在描述框里按 Ctrl/⌘+回车时描述框跟着锁住：两种都会丢焦点
    setWritingFromForm([WRITE_BUTTON_ID, DESCRIPTION_ID].includes(document.activeElement?.id ?? ""));
    return script.start(JSON.stringify(storyboardRequestBody(content, machineTaskId)), auto);
  }

  /// 照片都有了结果：没有新坏的就开始写；坏了一张就不等了，原因写在那张照片上
  const onPhotosSettled = useEffectEvent(() => {
    const waitedWith = startWhenIn;
    setStartWhenIn(null);
    if (waitedWith && failedPhotos === waitedWith.failed && step.kind === "write") void writeScript(false);
  });
  const waitingForPhotos = startWhenIn !== null && form.photos.uploading && failedPhotos === startWhenIn.failed;
  useEffect(() => {
    if (startWhenIn !== null && !waitingForPhotos) onPhotosSettled();
  }, [startWhenIn, waitingForPhotos]);

  function cancelWriting() {
    if (startWhenIn) {
      setStartWhenIn(null);
    } else {
      script.cancel();
      setFlash(copy.writingCancelled);
    }
    /// 「取消」自己跟着进度一起没了：焦点回到大按钮
    reveal(WRITE_BUTTON_ID, { focus: true, block: "nearest" });
  }

  /** 存好还没存的台词 → 定下这张画面 → 提交出片。哪一步没成就停在哪一步，再点一次从那里接着走。 */
  async function makeFilm(frameId: string | null) {
    if (!run) return;
    setBusy("dispatch");
    try {
      let current = await round.settleLines();
      if (current) {
        /// 确认之后先不换上新的样子：片子交出去之前，这一步就停在按下去那一刻（只有底下那一条在变）
        const shown = current;
        if (current.status !== "APPROVED") current = await approveRound<StoryboardRunView>(current.id, frameId, undefined, order.onConnection);
        const payload = await order.submit(current.id, filmRequest(content, { logoAssetId: logo?.assetId ?? null, endCardPackage: null }));
        if (payload.ok) {
          closeRound(current.id);
          form.rememberChoices(content.spokenLanguage);
          filmSubmitted.current = true;
          requestPulseRefresh();
          /// 提交好了就一直转到新页面打开，免得又点一下
          router.push(payload.nextUrl ?? "/app/library");
          return;
        }
        if (current !== shown) round.take(current);
        /// 服务端说落款的哪一行不行：带她到那一格，那一格自己有话说
        if (payload.field === "signoff_brand" || payload.field === "signoff_cta") {
          setAskedFor(payload.field);
          reveal(MISSING_FIELD[payload.field], { focus: true, block: "center" });
        } else {
          setNotice(noticeFromPayload(payload, locale, copy.filmFailed));
        }
      }
    } catch (error) {
      setNotice(noticeFromError(error, locale, copy.filmFailed));
    }
    setBusy(null);
  }

  /** 改描述：先让服务端真停下这份脚本，停成了才回到表单。照片和字都留着。 */
  async function discardRound() {
    if (!run) return;
    setDiscard("working");
    try {
      await cancelRound(run.id);
      closeRound(run.id);
      round.clear();
      form.continueAsBlank();
      showInAddress(null);
      setNotice(null);
      setFlash(copy.discarded);
      reveal(DESCRIPTION_ID, { focus: true, block: "center" });
    } catch (error) {
      setNotice(noticeFromError(error, locale, copy.discardFailed));
    }
    setDiscard("closed");
  }

  /** 表单回到空白：这份脚本留在成品库里，挑的画面和设置也都留着。 */
  function leaveRound(runId: string | null) {
    round.clear();
    form.clear();
    setNotice(null);
    setAskedFor(null);
    setAside(runId ? { kept: runId } : null);
  }

  /** 接着做一份脚本：表单换成它当初提交的内容，上次挑的画面和设置放回来。 */
  function openRound({ run: found, context }: ResumableRound) {
    const choices = loadScriptChoices(deviceStorage(), userId, found.id);
    form.load({
      prompt: context.prompt,
      photos: context.sourceAssets.map(productPhotoAsset),
      options: {
        ...options,
        durationSec: context.durationSec === 30 ? 30 : 15,
        aspectRatio: context.aspectRatio as AspectRatio,
        styleTemplateId: context.styleTemplateId,
        spokenLanguage: context.spokenLanguage,
        ...choices?.finishing,
      },
    });
    unmarkStoryboardRunDismissed(deviceStorage(), found.id);
    round.take(found);
    round.pick(choices?.pickedOrdinal ?? null);
  }

  /** 「帮我写 / 帮我润色」：AI 看着照片起草两三句。没写成，原来的字都在。 */
  async function draftDescription() {
    const before = form.prompt;
    setFlash(null);
    if (content.photos.length === 0 && !before.trim()) {
      setFlash(form.photos.uploading ? copy.draftNeedsUpload : copy.draftNeedsInput);
      return;
    }
    setBusy("description");
    try {
      const response = await fetch("/api/video-generation/prompt-draft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          assetIds: content.photos.map((photo) => photo.assetId ?? photo.id),
          hint: before.trim() || null,
          durationSec: options.durationSec,
          language: locale,
        }),
      });
      const payload = (await response.json().catch(() => null)) as { code?: string; description?: string | null } | null;
      if (!response.ok) throw new RequestRefused(response.status, payload);
      if (payload?.description) form.rewrite(payload.description, before);
      else setFlash(copy.draftFailed);
    } catch (error) {
      setFlash(noticeFromError(error, locale, copy.draftFailed).text);
    }
    setBusy(null);
  }

  /// 存在这台设备上的东西放回表单之后（opened）才回头看上次走到哪了
  const onLookedBack = useEffectEvent((last: LastTime<ResumableRound>) => {
    setOpening(false);
    switch (last.kind) {
      case "filmed":
        closeRound(last.runId);
        showInAddress(null);
        return setAside("filmed");
      case "writing":
        return void script.find<ResumableRound>(last.script);
      case "closed":
        showInAddress(null);
        return setAside("closed");
      case "round":
        /// 没点名就不接：「新建视频」打开的永远是空白页，等着的脚本在上面那一行里
        if (wanted && run === null) {
          if (last.round.run.director) return openRound(last.round);
          showInAddress(null);
          return setAside("closed");
        }
    }
    if (startsByItself({ addressSaysGo, started: autoStarted.current, last: last.kind, wanted, canWrite: step.kind === "write" })) {
      autoStarted.current = true;
      dropFromAddress("go");
      void writeScript(true);
    }
  });
  const onFormOpened = useEffectEvent(() => ({
    form: {
      prompt: form.prompt.trim(),
      durationSec: options.durationSec,
      aspectRatio: options.aspectRatio,
      sourceAssets: form.photos.assets.map((photo) => ({ id: photo.assetId ?? photo.id })),
    },
    roundId: null,
    wantedRunId: wanted,
    script: wanted ? null : script.stored(),
    film: wanted ? storedFilmOrder(userId, wanted) : null,
  }));
  useEffect(() => {
    if (!form.opened) return;
    const controller = new AbortController();
    lookBack<ResumableRound>(onFormOpened(), controller.signal).then(
      (last) => onLookedBack(last),
      /// 只会是「已经离开了这一页」
      () => undefined,
    );
    return () => controller.abort();
  }, [form.opened]);

  /// 挑了哪张、画面上加什么：跟着这份脚本存在这台设备上，离开、刷新、从成品库接着做都还在
  const finishing = JSON.stringify(finishingOf(options));
  useEffect(() => {
    if (run) saveScriptChoices(deviceStorage(), userId, run.id, { pickedOrdinal: round.pickedOrdinal, finishing: JSON.parse(finishing) });
  }, [finishing, round.pickedOrdinal, run, userId]);

  /// 脚本开着时点了菜单上的「新建视频」：地址回到空白页，表单也跟着回到空白。那份脚本在上面那一行里等着
  const inAddress = useRef(false);
  const onAddress = useEffectEvent(() => {
    if (!run) inAddress.current = false;
    else if (addressRunId === run.id) inAddress.current = true;
    else if (inAddress.current && addressRunId === null) leaveRound(null);
  });
  useEffect(() => onAddress(), [addressRunId, run]);

  /// 第一步里粘贴：剪贴板上是图、而且没有字，才当照片收下（从 Word、Excel 复制的带着字，照常当文字贴）
  const canTakePhotos = run === null && !locked && !opening;
  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    const images = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith("image/"));
    if (!canTakePhotos || images.length === 0 || event.clipboardData?.getData("text/plain")) return;
    event.preventDefault();
    form.photos.add(images);
  });
  useEffect(() => {
    const paste = (event: ClipboardEvent) => onPaste(event);
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, []);

  /// 片子交出去之后，看过的页面都旧了（本月用了几条、成品库里有哪些）：等成片页真打开了再作废。
  /// 紧跟着 push 就 refresh，Next 会把「打开新页」变成「换掉这一页」：在成片页按后退会跳过创作页，甚至离开网站
  useEffect(
    () => () => {
      if (filmSubmitted.current) router.refresh();
    },
    [router],
  );

  const notices = <CreateNotices notice={notice} locale={locale} contactEmail={contactEmail} />;
  const chosen = run ? frameAt(run, round.pickedOrdinal ?? 0) : undefined;
  const framesSay = run ? openingFramesAnnouncement(run, locale) : "";
  /// 刚放下的那一份已经在「留 14 天」那句话里说过了
  const waiting = waitingScripts.filter((entry) => !(aside && typeof aside === "object" && aside.kept === entry.id));
  const broughtIn = content.photos.filter((photo) => initial.photos.some((entry) => entry.id === photo.id)).length;

  return (
    <div
      className="space-y-8"
      data-testid="create-studio"
      data-drag-over={dragOver || undefined}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        /// 锁住时、脚本开着时也要接住：不接的话浏览器会离开这一页去打开那张图
        event.preventDefault();
        setDragOver(!locked && run === null);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={(event) => {
        /// 拖的是一段字：让它照常落进描述框
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragOver(false);
        if (!locked && run === null) form.photos.add(Array.from(event.dataTransfer.files));
      }}
    >
      {/* 整页只有这一处替读屏念进展：写脚本、画画面、照片传好了、刚做完的一件小事 */}
      <p role="status" className="sr-only" data-testid="create-status">
        {writing
          ? writingAnnouncement(writing.progress, locale)
          : busy === "dispatch"
            ? ""
            : flash ?? (run ? framesSay || (run.status === "GENERATING" ? copy.scriptReady : "") : form.photos.news ? photoNewsText(form.photos.news, locale) : "")}
      </p>

      <header className="space-y-3">
        <h1 id="create-title" className="x-display">{copy.title}</h1>
        <StepsLine current={run === null ? 1 : step.kind === "film" || step.kind === "submit" || busy === "dispatch" ? 3 : 2} locale={locale} />
      </header>

      {usedUp ? <UsedUpNotice usedUp={usedUp} canWrite={noScripts === null} locale={locale} contactEmail={contactEmail} /> : null}

      {run?.director ? (
        <StepScript
          run={run}
          script={run.director}
          round={round}
          content={content}
          locale={locale}
          locked={locked}
          brands={brands}
          shopName={shopName}
          chosenUrl={chosen?.imageUrl ?? null}
          pressed={askedFor === "signoff_brand" || askedFor === "signoff_cta"}
          onFinishing={form.choose}
          onRedraw={(frameId, wish) => {
            setNotice(null);
            void round.redraw(frameId, wish);
          }}
          onChangeDescription={() => setDiscard("asking")}
          onKeepForLater={() => {
            showInAddress(null);
            leaveRound(run.id);
            reveal("create-title", { block: "start" });
          }}
        >
          <MakeBar
            step={step}
            frames={{ ready: run.frames.filter(frameDone).length, total: expectedFrames(run) }}
            chosenUrl={step.kind === "look" ? null : (chosen?.imageUrl ?? null)}
            shape={run.aspectRatio}
            carries={finishingSummary(options, { hasLogo, vertical }, locale)}
            usage={usage}
            /// 脚本写不了不碍着这一份开拍：只有条数用完了才站在按钮的位置上
            usedUp={usedUp && usedUp.kind !== "scripts" ? usedUpText(usedUp, locale) : null}
            orderLost={order.lost}
            notice={notices}
            locale={locale}
            onAct={act}
          />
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
        </StepScript>
      ) : opening ? (
        <p className="text-body text-muted-foreground" data-testid="create-opening">{copy.opening}</p>
      ) : (
        <StepForm
          form={form}
          spokenLanguage={content.spokenLanguage}
          locale={locale}
          locked={locked}
          drafting={busy === "description"}
          missing={missing}
          products={products}
          dragOver={dragOver}
          onDraft={() => void draftDescription()}
          bar={{
            state: writing
              ? { kind: "writing", ...writing, takeFocus: writingFromForm }
              : waitingForPhotos
                ? {
                    kind: "photos",
                    since: startWhenIn.since,
                    done: form.photos.slots.filter((slot) => slot.asset).length,
                    total: form.photos.slots.filter((slot) => !slot.problem).length,
                  }
                : { kind: "ready" },
            usedUp: usedUp !== null && usedUp.kind !== "scripts",
            scripts: scripts && scripts.left <= FEW_SCRIPTS_LEFT ? { ...scripts, none: noScripts ?? undefined } : null,
            onWrite: act,
            onCancel: cancelWriting,
          }}
          notes={
            <>
              {machineTaskId ? <p data-testid="machine-task-note">{copy.machineTask}</p> : null}
              {aside === "filmed" || aside === "closed" ? (
                <p data-testid="create-aside">
                  {copy[aside]} <NoteLink href="/app/library">{copy.openLibrary}</NoteLink>
                </p>
              ) : aside ? (
                <p data-testid="create-kept">
                  {interpolate(copy.kept, { days: UNFINISHED_KEPT_DAYS })} <NoteLink href={`/app/create?resume=${encodeURIComponent(aside.kept)}`}>{copy.keptBack}</NoteLink>
                </p>
              ) : null}
              {waiting.length > 0 && form.empty ? (
                <WaitingScripts scripts={waiting} count={waitingCount - (waitingScripts.length - waiting.length)} copy={copy} locale={locale} />
              ) : null}
              {form.canUndoStartOver ? (
                <p data-testid="create-cleared">
                  {copy.startedOver} <NoteButton onClick={form.undoStartOver}>{copy.undo}</NoteButton>
                </p>
              ) : form.restored && !form.empty ? (
                <p data-testid="create-restored">
                  {copy.restored} <NoteButton onClick={form.startOver} disabled={locked}>{copy.startOver}</NoteButton>
                </p>
              ) : loadedFrom && (broughtIn > 0 || loadedFrom.kind === "film") ? (
                <p data-testid="create-loaded">
                  {broughtIn === 0
                    ? null
                    : loadedFrom.kind === "product"
                      ? interpolate(plural(locale, broughtIn, copy.loadedProduct), { name: quoted(locale, loadedFrom.name) })
                      : plural(locale, broughtIn, copy.loadedFilm)}
                  {loadedFrom.kind === "film" && loadedFrom.newLanguage ? ` ${copy.spokenIn[content.spokenLanguage]}` : null}
                </p>
              ) : null}
              {featureGate(capabilities, "scriptWriting").status === "blocked" ? (
                <p className="text-gold" data-testid="create-capability-notice">{copy.scriptPaused}</p>
              ) : null}
            </>
          }
          aboveBar={
            <>
              {flash ? <p className="text-pretty text-meta text-muted-foreground" data-testid="create-flash">{flash}</p> : null}
              {notices}
            </>
          }
        />
      )}
    </div>
  );
}

const NOTE_ACTION =
  "rounded-(--radius-sm) font-medium text-foreground underline underline-offset-4 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function NoteLink({ href, children }: { href: string; children: ReactNode }) {
  /// 多半是同一页换个参数：不用在后台先取一遍
  return <Link href={href} prefetch={false} className={NOTE_ACTION}>{children}</Link>;
}

function NoteButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return <button type="button" onClick={onClick} disabled={disabled} className={NOTE_ACTION}>{children}</button>;
}

/**
 * 空白页上的一行：一份脚本在等就叫出它的名字，旁边一颗真按钮接着做（下面那格同名的商品卡是另写一份，不能让它先被看见）；
 * 不止一份就是一条去成品库的链接，不摆一排小链接。
 */
function WaitingScripts({ scripts, count, copy, locale }: { scripts: readonly WaitingScript[]; count: number; copy: CreateCopy; locale: Locale }) {
  const link = cn(NOTE_ACTION, "inline-flex min-h-11 items-center desk:min-h-0");
  const [only] = scripts;
  return (
    <p data-testid="waiting-scripts">
      {count === 1 && only ? (
        <>
          {copy.waitingOne}
          <span className="font-medium text-foreground">{only.title}</span>
          <Link
            href={`/app/create?resume=${encodeURIComponent(only.id)}`}
            prefetch={false}
            aria-label={interpolate(copy.waitingOpen, { title: only.title })}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "ml-3 align-middle")}
          >
            {copy.waitingGo}
          </Link>
        </>
      ) : (
        <Link href="/app/library#library-scripts" className={link}>{plural(locale, count, copy.waitingMany)}</Link>
      )}
    </p>
  );
}
