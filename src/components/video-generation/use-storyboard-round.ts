"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { choosingOpeningFrame, frameDone, type StoryboardRunView } from "@/components/video-generation/round-view";
import type { Locale } from "@/i18n/config";
import { noticeFromError } from "@/lib/create/create-notice";
import { roundUnderWay, type NextStepInput } from "@/lib/create/next-step";
import { readRound, redrawFrame, saveSpokenLine } from "@/lib/create/round-request";
import { spokenLineProblem, typedSpokenLine } from "@/lib/create/spoken-line";

const POLL_MS = 2_500;
const SAVED_SHOWS_MS = 2_000;

const LINE_NOT_SAVED: Record<Locale, string> = {
  "zh-CN": "这句没存上。再点一下这一句，然后点别处，就会再存一次。",
  "en-US": "This line wasn’t saved. Tap it, then tap somewhere else to try again.",
  "fr-CA": "Cette réplique n’a pas été enregistrée. Touchez-la, puis touchez ailleurs sur la page pour réessayer.",
};

/** 一句台词在脚本里的位置：第几个镜头（从 1 数）的第几句（从 0 数）。 */
export interface LineAt {
  shot: number;
  line: number;
}
export const lineKey = ({ shot, line }: LineAt) => `${shot}-${line}`;

/** 一句台词刚才怎么样了：正在存、存好了、没存上（带原因）。 */
export type LineNote = "saving" | "saved" | { error: string };

function scriptLine(run: StoryboardRunView | null, at: LineAt) {
  return run?.director?.shots.find((shot) => shot.index === at.shot)?.lines.find((line) => line.line === at.line);
}

/** 页面上这一份脚本：画面画到哪了、挑了哪张、哪几句台词正在改。 */
export function useStoryboardRound({
  locale,
  paused,
  onGone,
  onRedrawFailed,
}: {
  locale: Locale;
  /** 正在提交：先不问进度，免得旧的进度盖掉刚确认的那一份 */
  paused: boolean;
  /** 这一份在别处取消了（另一台设备、账号停用）：页面已经退回表单 */
  onGone: (runId: string) => void;
  onRedrawFailed: (error: unknown) => void;
}) {
  const [run, setRun] = useState<StoryboardRunView | null>(null);
  const [pickedOrdinal, setPickedOrdinal] = useState<number | null>(null);
  const [busyFrameId, setBusyFrameId] = useState<string | null>(null);
  /// 打了字、还没存上的那几句
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, LineNote>>({});
  /// 几句一起存时排着队来：每次存回来的是整份脚本，乱了序旧的会盖掉新的
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef<StoryboardRunView | null>(null);
  const [savingLines, setSavingLines] = useState(0);

  function clear() {
    latest.current = null;
    setRun(null);
    setPickedOrdinal(null);
    setDrafts({});
    setNotes({});
  }

  /** 换上服务端给的最新样子。 */
  function take(next: StoryboardRunView) {
    if (next.status === "CANCELLED") {
      clear();
      onGone(next.id);
      return;
    }
    latest.current = next;
    setRun(next);
    if (!next.canEditLines) setDrafts({});
  }

  const without = <Value,>(book: Record<string, Value>, key: string) => Object.fromEntries(Object.entries(book).filter(([name]) => name !== key));
  const drop = (key: string) => setDrafts((current) => without(current, key));
  const note = (key: string, value: LineNote) => setNotes((current) => ({ ...current, [key]: value }));

  /** 离开了这一句：改过、而且说得完，就存下。存上了（或者根本没改）→ true。 */
  function commitLine(at: LineAt): Promise<boolean> {
    const key = lineKey(at);
    const text = drafts[key];
    const stored = scriptLine(latest.current, at);
    const director = latest.current?.director;
    if (text === undefined || !stored || !director) return Promise.resolve(true);
    if (text.trim() === stored.text.trim()) {
      drop(key);
      return Promise.resolve(true);
    }
    if (spokenLineProblem(text, director.spokenLanguage, stored.seconds)) return Promise.resolve(false);
    note(key, "saving");
    setSavingLines((count) => count + 1);
    const saved = saving.current.then(async () => {
      const runId = latest.current?.id;
      if (!runId) return false;
      try {
        take(await saveSpokenLine<StoryboardRunView>(runId, { ...at, text: text.trim() }));
        drop(key);
        note(key, "saved");
        /// 「存好了」说过就走，不一直挂着
        window.setTimeout(() => setNotes((current) => (current[key] === "saved" ? without(current, key) : current)), SAVED_SHOWS_MS);
        return true;
      } catch (error) {
        note(key, { error: noticeFromError(error, locale, LINE_NOT_SAVED[locale]).text });
        return false;
      } finally {
        setSavingLines((count) => count - 1);
      }
    });
    saving.current = saved;
    return saved;
  }

  /** 开拍之前把还没存的几句都存上；有一句存不了 → null，原因写在那一句下面。 */
  async function settleLines(): Promise<StoryboardRunView | null> {
    const results = await Promise.all(
      Object.keys(drafts).map((key) => {
        const [shot, line] = key.split("-").map(Number);
        return commitLine({ shot, line });
      }),
    );
    await saving.current;
    return results.every(Boolean) ? latest.current : null;
  }

  async function redraw(frameId: string, wish?: string) {
    if (!run || busyFrameId) return;
    setBusyFrameId(frameId);
    try {
      const next = await redrawFrame<StoryboardRunView>(run.id, frameId, wish ? { promptOverride: wish } : {});
      /// 挑中的那张换成新的了：新画的长什么样还不知道，得再挑一次
      if (run.frames.find((frame) => frame.id === frameId)?.ordinal === pickedOrdinal) setPickedOrdinal(null);
      take(next);
    } catch (error) {
      onRedrawFailed(error);
    } finally {
      setBusyFrameId(null);
    }
  }

  const pollId = run && roundUnderWay(run) && !paused && savingLines === 0 && busyFrameId === null ? run.id : null;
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

  /// 同一份脚本开在两个标签页：回到这一页时看一眼最新的，免得照着屏幕上的旧台词去开拍。还在画的那种上面已经在问了
  const lookAgainId = run && !pollId && !paused && savingLines === 0 && busyFrameId === null ? run.id : null;
  useEffect(() => {
    if (!lookAgainId) return;
    /// 问的这会儿她改了一句、或者点了重画：迟到的回答是旧的，不能盖上去
    let stopped = false;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void readRound<StoryboardRunView>(lookAgainId).then((next) => {
        if (!stopped) onPolled(next);
      }, () => undefined);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [lookAgainId]);

  const choosing = run !== null && choosingOpeningFrame(run);
  /// 还不能用的那一句（说不完、删空了）：先改好，不然拍出来的还是原来那句
  const blockedLine = run?.director
    ? Object.entries(drafts).find(([key, text]) => {
        const [shot, line] = key.split("-").map(Number);
        const stored = scriptLine(run, { shot, line });
        return stored ? spokenLineProblem(text, run.director!.spokenLanguage, stored.seconds) !== null : false;
      })?.[0] ?? null
    : null;

  return {
    run,
    take,
    clear,
    pickedOrdinal,
    pick: setPickedOrdinal,
    busyFrameId,
    redraw,
    lines: {
      drafts,
      notes,
      type(at: LineAt, text: string) {
        setDrafts((current) => ({ ...current, [lineKey(at)]: typedSpokenLine(text) }));
        setNotes((current) => without(current, lineKey(at)));
      },
      commit: commitLine,
      /** Esc：放回存着的那一句 */
      revert: (at: LineAt) => drop(lineKey(at)),
    },
    settleLines,
    blockedLine,
    /** 大按钮看的那几项（见 next-step.ts）：正在重画的那一张当作还没画好 */
    progress: run && ({
      status: run.status,
      canApprove: run.canApprove && busyFrameId === null,
      choosing,
      pickedFrameId: run.frames.find((frame) => frame.ordinal === pickedOrdinal && frameDone(frame))?.id ?? null,
      frames: run.frames.map((frame) => (frame.id === busyFrameId ? { ...frame, status: "PROCESSING" } : frame)),
    } satisfies NextStepInput["round"]),
  };
}

export type StoryboardRound = ReturnType<typeof useStoryboardRound>;
