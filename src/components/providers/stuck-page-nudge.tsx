"use client";

import { useEffect, useReducer } from "react";

const EVERY_MS = 1_000;

/**
 * 补 React 的一个毛病：新页面的内容正好在它画到一半时送到，它会忘了再画一遍，屏幕就停在旧样子——
 * 点了取消、重拍都成了，看着却像没点上。随便有一次状态更新它就会接着画，所以每秒轻轻推一下；什么都不画，几乎不花力气。
 * 实测（生产构建，机器很忙）：不推，60 次刷新有 9 次停住十几秒；推，一次也没有。
 * Next 16.2 自带的 React 有这个毛病，16.3 起修好了：升上去之后，这个文件就可以删掉。
 * https://github.com/facebook/react/issues/35821
 */
export function StuckPageNudge() {
  const [, nudge] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) nudge();
    }, EVERY_MS);
    return () => window.clearInterval(timer);
  }, []);
  return null;
}
