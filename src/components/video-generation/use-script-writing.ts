"use client";

import { useEffect, useRef, useState } from "react";
import type { StoryboardRunView } from "@/components/video-generation/round-view";
import type { WritingProgress } from "@/components/video-generation/write-bar";
import { deviceStorage } from "@/lib/create/device-storage";
import { loadDismissedStoryboardRunIds, markStoryboardRunDismissed } from "@/lib/create/dismissed-rounds";
import {
  cancelRound,
  cancelSubmission,
  RequestRefused,
  requestRound,
  waitForSubmittedRound,
  type RoundContext,
  type RoundWatch,
} from "@/lib/create/round-request";
import { attemptFor, loadStoredAttempt, persistStoredAttempt, type StoredAttempt } from "@/lib/create/stored-attempt";

/** 还没等到答复的那一次写脚本，按账号和入口分开存（见 stored-attempt.ts） */
const SCRIPT_ATTEMPT = "aivora.storyboard-attempt.v2";

/**
 * 让 AI 导演写一份脚本，等它写出来。
 * 网断了、页面刷新了，同样的内容再交用的还是同一把键；商家中途取消，表单当场放开，它后来写出来了就去服务端停掉。
 */
export function useScriptWriting({
  attemptKey,
  onWritten,
  onNotFound,
  onFailed,
}: {
  /** `<账号>:<入口>` */
  attemptKey: string;
  onWritten: (run: StoryboardRunView) => void;
  /** 等到头也没找到那一份 */
  onNotFound: () => void;
  onFailed: (error: unknown) => void;
}) {
  const [writing, setWriting] = useState<{ progress: WritingProgress; since: number; auto: boolean } | null>(null);
  /// 正在等的那一次；商家点了取消就记在它身上
  const wait = useRef<{ cancelled: boolean } | null>(null);
  const leaving = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    return () => controller.abort();
  }, []);

  const storageKey = `${SCRIPT_ATTEMPT}:${attemptKey}`;
  const keep = (attempt: StoredAttempt | null) => persistStoredAttempt(deviceStorage(), storageKey, attempt);

  async function await_(
    progress: WritingProgress,
    since: number,
    auto: boolean,
    /** `cancel`：这一次已经在别处取消了，回到表单，不用说什么 */
    script: (watch: RoundWatch & { cancel: () => void }) => Promise<StoryboardRunView | null>,
  ) {
    const signal = leaving.current?.signal ?? new AbortController().signal;
    const mine = { cancelled: false };
    wait.current = mine;
    setWriting({ progress, since, auto });
    try {
      const written = await script({
        signal,
        skip: loadDismissedStoryboardRunIds(deviceStorage()),
        cancelled: () => mine.cancelled,
        cancel: () => {
          mine.cancelled = true;
        },
        onLost: () => {
          if (!mine.cancelled) setWriting((current) => current && { ...current, progress: "lost" });
        },
      });
      if (mine.cancelled) {
        if (written) {
          markStoryboardRunDismissed(deviceStorage(), written.id);
          await cancelRound(written.id);
        }
        return;
      }
      if (signal.aborted) return;
      if (written) {
        keep(null);
        onWritten(written);
      } else {
        /// 那把键留着：要是其实写成了，同样的内容再点一次，拿回来的就是那一份，不会多写一份
        onNotFound();
      }
    } catch (error) {
      if (mine.cancelled || signal.aborted) return;
      /// 服务端明确说没成才作废这一次；只是没等到答复的，再点一次用的还是同一把键
      if (error instanceof RequestRefused) keep(null);
      onFailed(error);
    }
    wait.current = null;
    setWriting(null);
  }

  return {
    /** 正在写：到哪了、从什么时候开始的；没在写 → null */
    writing,
    /** 离开页面时还没等到答复的那一次 */
    stored: () => loadStoredAttempt(deviceStorage(), storageKey),
    forget: () => keep(null),
    /** 交这份内容去写。`auto`：不是商家按的，是带着「换一种语言 / 换个开头」进来自己开始的 */
    start(body: string, auto = false) {
      const attempt = attemptFor(loadStoredAttempt(deviceStorage(), storageKey), body);
      keep(attempt);
      return await_("writing", attempt.startedAt, auto, (watch) =>
        requestRound<StoryboardRunView>({ fingerprint: body, key: attempt.key, body }, watch),
      );
    },
    /** 上次离开时它可能还在写：接着等 */
    find<Round extends { run: StoryboardRunView; context: RoundContext }>(attempt: StoredAttempt) {
      return await_("finding", attempt.startedAt, false, async (watch) => {
        const found = await waitForSubmittedRound<Round>(attempt, watch);
        /// 服务端说这一次没写成：不用等到点，照平常「没写成」那样说，这一次也不再留着
        if (found === "not_written") throw new RequestRefused(0, null);
        if (found === "cancelled") {
          keep(null);
          watch.cancel();
          return null;
        }
        return found?.run ?? null;
      });
    },
    cancel() {
      if (wait.current) wait.current.cancelled = true;
      wait.current = null;
      const attempt = loadStoredAttempt(deviceStorage(), storageKey);
      if (attempt) void cancelSubmission(attempt.key);
      keep(null);
      setWriting(null);
    },
  };
}
