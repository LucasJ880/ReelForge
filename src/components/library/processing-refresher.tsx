"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { requestPulseRefresh } from "@/lib/exchange/pulse";

/**
 * 成片详情的看守（2026-10-28 闭环轮 E2E）：视频还在生成时每 15 秒刷新一次服务端数据，
 * 进度和成片自己长出来，不用商家手动刷新。页面在后台时不拉，回到前台立即补一拍。不渲染任何东西。
 * 有了结果（不用再守了）就让壳层的脉搏马上补读一次：它 30 秒才读一拍，不补的话，商家刚在这页看到结果，
 * 一换页又弹一条「做好了」说同一件事。
 */
export function ProcessingRefresher({ intervalMs = 15_000 }: { intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(tick, intervalMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      requestPulseRefresh();
    };
  }, [intervalMs, router]);
  return null;
}
