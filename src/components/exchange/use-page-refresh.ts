"use client";

import { useCallback, useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";

/// 第一次重读之后，再隔多久各补读一次
const AGAIN_AFTER_MS = [3_000, 8_000, 16_000];

/**
 * 动作成功之后把这一页重读一遍，随后补读几次；用它的组件随页面换掉了就停。
 * 只读一次不够：2027-01 用生产构建实测，服务端 0.7 秒就给了新页面，router.refresh() 却有 44 次里 7 次没换上去——
 * 取消、重拍都成了，页面还停在旧样子，最长二十多秒。
 */
export function usePageRefresh() {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const timers = useRef<number[]>([]);
  const stop = useCallback(() => {
    for (const timer of timers.current.splice(0)) window.clearTimeout(timer);
  }, []);
  useEffect(() => stop, [stop]);

  const refreshPage = useCallback(() => {
    stop();
    startTransition(() => router.refresh());
    timers.current = AGAIN_AFTER_MS.map((delay) => window.setTimeout(() => router.refresh(), delay));
  }, [router, stop]);

  return { refreshPage, refreshing };
}
