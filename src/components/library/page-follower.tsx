"use client";

import { useEffect, useRef, useState } from "react";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import { PULSE_CHANGED_EVENT } from "@/components/exchange/use-pulse";
import { requestPulseRefresh } from "@/lib/exchange/pulse";

/// 回到这个标签页时，上次读的比这更旧就重读一遍
const STALE_MS = 60_000;

/**
 * 成品库和成片页自己跟上变化，不用商家刷新：重读的是服务端那一份，滚到哪儿、光标在哪儿都不动。
 * - 有东西正在做（watching）：隔一会儿读一次，页面在后台时不读，切回来立刻补一次；
 * - 没有东西在做：只在壳层的脉搏变了（别的标签页开拍了、有一条做好了）、或者离开超过一分钟又回来时读。
 * 不再守着的时候让壳层马上补读一次脉搏：它 30 秒才读一拍，不补的话，商家刚在这页看到结果，一换页又弹一条说同一件事。
 * `changed` 是这一页现在的样子的记号（几条在做、几条做好了）：重读之后它变了，就用 `message` 跟读屏的人说一声。
 */
export function PageFollower({
  watching,
  intervalMs = 15_000,
  changed,
  message,
}: {
  watching: boolean;
  intervalMs?: number;
  changed?: string;
  message?: string;
}) {
  /// 记号变了就把那句话放进去（第一次打开不说）
  const [said, setSaid] = useState({ at: changed, text: "" });
  if (said.at !== changed) setSaid({ at: changed, text: message ?? "" });
  const { refreshPage } = usePageRefresh();
  const readAt = useRef(0);
  useEffect(() => {
    readAt.current = Date.now();
    const read = () => {
      readAt.current = Date.now();
      refreshPage();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && (watching || Date.now() - readAt.current > STALE_MS)) read();
    };
    const timer = watching ? window.setInterval(() => document.visibilityState === "visible" && read(), intervalMs) : null;
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(PULSE_CHANGED_EVENT, read);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(PULSE_CHANGED_EVENT, read);
      if (watching) requestPulseRefresh();
    };
  }, [watching, intervalMs, refreshPage]);
  return message ? <p role="status" className="sr-only">{said.text}</p> : null;
}
