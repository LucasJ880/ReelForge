"use client";

import { useEffect, useState } from "react";

/**
 * 第一屏滚走之后贴在窗口顶上的那一条：登录和主按钮一直够得着。
 * 第一屏还在的时候它不在（那里有自己的顶栏和按钮），也不进 Tab 顺序。
 */
export function ShowReach({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const hero = document.querySelector(".show-hero");
    if (!hero) return;
    const observer = new IntersectionObserver(([entry]) => setShown(!entry.isIntersecting));
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="show-reach" data-shown={shown} inert={!shown}>
      {children}
    </div>
  );
}
