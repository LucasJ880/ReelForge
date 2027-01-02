"use client";

import { useEffect, useRef, useState } from "react";
import { usePageRefresh } from "@/components/exchange/use-page-refresh";
import { PULSE_CHANGED_EVENT } from "@/components/exchange/use-pulse";
import { PULSE_ENDPOINT, requestPulseRefresh } from "@/lib/exchange/pulse";

/// 回到这个标签页时，上次读的比这更旧就重读一遍
const STALE_MS = 60_000;

/**
 * 服务器现在够得着吗。没人按的重读要先问这一句：重读那一次请求要是发不出去，Next 会改成整页跳转，
 * 人看到的就成了浏览器的「没有网络」——合上电脑再打开就是这样，标签页先亮、Wi-Fi 后到。
 * 浏览器自己报的「在线」不够用：Wi-Fi 还在连的时候它就说在线了。登录过期（401）也算够不着，那件事壳层会管。
 */
async function serverAnswers(): Promise<boolean> {
  try {
    return (await fetch(PULSE_ENDPOINT, { cache: "no-store" })).ok;
  } catch {
    return false;
  }
}

/**
 * 成品库和成片页自己跟上变化，不用商家刷新：重读的是服务端那一份，滚到哪儿、光标在哪儿都不动。
 * - 有东西正在做（watching）：隔一会儿读一次，页面在后台时不读，切回来立刻补一次；
 * - 没有东西在做：只在壳层的脉搏变了（别的标签页开拍了、有一条做好了）、或者离开超过一分钟又回来时读。
 * 每次重读之前先问服务器在不在（serverAnswers）；不在就不读，网络回来（online 事件）或者下一拍再补。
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
    let gone = false;
    let asking = false;
    let missed = false;
    const read = async () => {
      if (asking) return;
      asking = true;
      const answered = await serverAnswers();
      asking = false;
      if (gone) return;
      missed = !answered;
      if (!answered) return;
      readAt.current = Date.now();
      refreshPage();
    };
    const onOnline = () => {
      if (missed) void read();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && (watching || missed || Date.now() - readAt.current > STALE_MS)) void read();
    };
    const timer = watching ? window.setInterval(() => document.visibilityState === "visible" && void read(), intervalMs) : null;
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(PULSE_CHANGED_EVENT, read);
    window.addEventListener("online", onOnline);
    return () => {
      gone = true;
      window.removeEventListener("online", onOnline);
      if (timer !== null) window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(PULSE_CHANGED_EVENT, read);
      if (watching) requestPulseRefresh();
    };
  }, [watching, intervalMs, refreshPage]);
  return message ? <p role="status" className="sr-only">{said.text}</p> : null;
}
