"use client";

import { useEffect, useEffectEvent, useState } from "react";
import {
  choosingOpeningFrame,
  type StoryboardFrameRegenerateOptions,
  type StoryboardRunView,
} from "@/components/video-generation/storyboard-workflow-panel";
import type { Locale } from "@/i18n/config";
import { noticeFromError } from "@/lib/create/create-notice";
import { roundUnderWay, type NextStepInput } from "@/lib/create/next-step";
import { readRound, redrawFrame, saveSpokenLine } from "@/lib/create/round-request";
import { spokenLineProblem, type SpokenLineEdit } from "@/lib/create/spoken-line";

const POLL_MS = 2_500;

const LINE_NOT_SAVED: Record<Locale, string> = {
  "zh-CN": "这句没存上，再点一次「保存」。",
  "en-US": "This line wasn't saved. Choose “Save” again.",
  "fr-CA": "Cette réplique n'a pas été enregistrée. Choisissez «\u00a0Enregistrer\u00a0» de nouveau.",
};

/** 页面上这一轮故事板：画面画到哪了、挑了哪张、正在改哪句台词。 */
export function useStoryboardRound({
  locale,
  paused,
  onGone,
  onRedrawFailed,
}: {
  locale: Locale;
  /** 正在提交：先不问进度，免得旧的进度盖掉刚确认的那一份 */
  paused: boolean;
  /** 这一轮在别处取消了（另一台设备、账号停用）：页面已经退回表单 */
  onGone: (runId: string) => void;
  onRedrawFailed: (error: unknown) => void;
}) {
  const [run, setRun] = useState<StoryboardRunView | null>(null);
  const [pickedOrdinal, setPickedOrdinal] = useState<number | null>(null);
  const [busyFrameId, setBusyFrameId] = useState<string | null>(null);
  const [lineEdit, setLineEdit] = useState<SpokenLineEdit | null>(null);
  const [savingLine, setSavingLine] = useState(false);
  const [lineError, setLineError] = useState<string | null>(null);

  function clear() {
    setRun(null);
    setPickedOrdinal(null);
    setLineEdit(null);
    setLineError(null);
  }

  /** 换上服务端给的最新样子。 */
  function take(next: StoryboardRunView) {
    if (next.status === "CANCELLED") {
      clear();
      onGone(next.id);
      return;
    }
    setRun(next);
    if (!next.canEditLines) editLine(null);
  }

  function editLine(edit: SpokenLineEdit | null) {
    setLineEdit(edit);
    setLineError(null);
  }

  /** 存下正在改的那句；没存上 → null，原因写在输入框下面。 */
  async function saveLine(): Promise<StoryboardRunView | null> {
    if (!run || !lineEdit) return run;
    setSavingLine(true);
    setLineError(null);
    try {
      const saved = await saveSpokenLine<StoryboardRunView>(run.id, lineEdit);
      take(saved);
      setLineEdit(null);
      return saved;
    } catch (error) {
      setLineError(noticeFromError(error, locale, LINE_NOT_SAVED[locale]).text);
      return null;
    } finally {
      setSavingLine(false);
    }
  }

  async function redraw(frameId: string, wishes: StoryboardFrameRegenerateOptions = {}) {
    if (!run || busyFrameId) return;
    setBusyFrameId(frameId);
    try {
      const next = await redrawFrame<StoryboardRunView>(run.id, frameId, wishes);
      /// 挑中的那张换成新的了：新画的长什么样还不知道，得再挑一次
      if (run.frames.find((frame) => frame.id === frameId)?.ordinal === pickedOrdinal) setPickedOrdinal(null);
      take(next);
    } catch (error) {
      onRedrawFailed(error);
    } finally {
      setBusyFrameId(null);
    }
  }

  const pollId = run && roundUnderWay(run) && !paused && !savingLine && busyFrameId === null ? run.id : null;
  const onPolled = useEffectEvent(take);
  useEffect(() => {
    if (!pollId) return;
    let stopped = false;
    let asking = false;
    let timer = 0;
    /// 服务端每被问一次就把画面往前推一步，这里是它唯一的前台驱动：没问到也要接着问，页面回到前台时立刻补一次
    const poll = async () => {
      if (asking) return;
      asking = true;
      window.clearTimeout(timer);
      const next = await readRound<StoryboardRunView>(pollId).catch(() => null);
      asking = false;
      if (stopped) return;
      if (next) onPolled(next);
      timer = window.setTimeout(poll, POLL_MS);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void poll();
    };
    timer = window.setTimeout(poll, POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pollId]);

  const choosing = run !== null && choosingOpeningFrame(run);
  const editedLine = lineEdit && run?.director?.shots
    .find((shot) => shot.index === lineEdit.shot)?.lines
    .find((line) => line.line === lineEdit.line);

  return {
    run,
    take,
    clear,
    pickedOrdinal,
    pick: setPickedOrdinal,
    busyFrameId,
    redraw,
    lineEdit,
    editLine,
    savingLine,
    lineError,
    saveLine,
    /** 正在改的那句还不能用 */
    lineBlocked: Boolean(
      lineEdit && run?.director && editedLine
      && spokenLineProblem(lineEdit.text, run.director.spokenLanguage, editedLine.seconds),
    ),
    /** 大按钮看的那几项（见 next-step.ts）：正在重画的那一张当作还没画好 */
    progress: run && ({
      status: run.status,
      canApprove: run.canApprove && busyFrameId === null,
      choosing,
      pickedFrameId: run.frames.find((frame) => frame.ordinal === pickedOrdinal && frame.status === "SUCCEEDED")?.id ?? null,
      frames: run.frames.map((frame) => (frame.id === busyFrameId ? { ...frame, status: "PROCESSING" } : frame)),
    } satisfies NextStepInput["round"]),
  };
}
