"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { ExchangePulse } from "@/lib/exchange/pulse";
import {
  announcementMessage,
  readSeenMarks,
  saveSeenMarks,
  unseenOutcomes,
  type AnnouncementCopy,
  type SeenMarks,
} from "@/lib/exchange/ready-announcement";

const localStore = () => window.localStorage;

/**
 * 片子做好了、或者没做成，在站内说一声。出片中位约 10 分钟、长的要四十多分钟，页面上写着「可以关掉」，
 * 商家真的会关掉——所以看到哪一刻记在这台设备上：关掉页面期间有了结果，下次打开就说，同一个结果不说第二遍。
 * 标签页在后台时只把标签页标题换掉，切回来看得见了才弹提示、才算说过。
 */
export function useReadyAnnouncement({
  pulse,
  pathname,
  copy,
  onOpen,
}: {
  pulse: ExchangePulse;
  pathname: string;
  copy: AnnouncementCopy;
  onOpen: (href: string) => void;
}): void {
  /// 这台设备第一次打开：只说从现在起的，不翻旧账
  const marks = useRef<SeenMarks>({ ready: pulse.at, failed: pulse.at });
  const restoreTitle = useRef<string | null>(null);
  const announce = useRef(() => {});

  useEffect(() => {
    announce.current = () => {
      /// 每次都重读：另一个标签页可能已经说过了
      const seen = readSeenMarks(localStore, pulse.account);
      if (seen) marks.current = seen;
      else saveSeenMarks(localStore, pulse.account, marks.current);
      const news = unseenOutcomes(pulse, marks.current, pathname);

      if (document.visibilityState !== "visible") {
        if (news.length > 0 && restoreTitle.current === null) {
          restoreTitle.current = document.title;
          document.title = `${copy[news[0].outcome].tabTitle} · ${restoreTitle.current}`;
        }
        return;
      }
      if (restoreTitle.current !== null) {
        document.title = restoreTitle.current;
        restoreTitle.current = null;
      }
      if (news.length === 0) return;
      const message = announcementMessage(news, copy);
      if (message) {
        (message.outcome === "ready" ? toast.success : toast.error)(message.text, {
          description: message.more,
          duration: 20_000,
          action: { label: message.action, onClick: () => onOpen(message.href) },
        });
      }
      for (const { outcome, at } of news) marks.current = { ...marks.current, [outcome]: at };
      saveSeenMarks(localStore, pulse.account, marks.current);
    };
  });

  const { latestReady, latestFailed } = pulse;
  useEffect(() => {
    /// 等这一拍走完再说：刚打开页面时，根布局里的提示容器比这里晚一步才开始听，早说的那一条会直接丢掉
    const timer = window.setTimeout(() => announce.current(), 0);
    return () => window.clearTimeout(timer);
  }, [latestReady?.id, latestReady?.at, latestFailed?.id, latestFailed?.at]);

  useEffect(() => {
    const onVisibility = () => announce.current();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
}
