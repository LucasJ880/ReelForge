"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

const CAME_FROM_WALL = "aivora:from-library";

/** 成品库里点开一条片时记下是哪一条：那一条的「返回」就知道可以原路退回去。 */
export function rememberWall(videoPath: string): void {
  try {
    window.sessionStorage.setItem(CAME_FROM_WALL, videoPath);
  } catch {
    /* 记不上就走普通的链接 */
  }
}

/**
 * 回成品库。是从成品库点进来的就原路退回：搜的词、筛的条件、滚到哪儿都还在；
 * 直接打开的（邮件里的链接、刷新过）就去成品库的开头。
 */
export function BackToLibrary({ label }: { label: string }) {
  const router = useRouter();
  return (
    <Button
      render={
        <Link
          href="/app/library"
          /// 等片的时候这一页每 15 秒重读一次，预取会跟着每次再来一遍
          prefetch={false}
          onClick={(event) => {
            let from: string | null = null;
            try {
              from = window.sessionStorage.getItem(CAME_FROM_WALL);
              window.sessionStorage.removeItem(CAME_FROM_WALL);
            } catch {
              /* 读不到就走链接 */
            }
            if (from !== window.location.pathname) return;
            event.preventDefault();
            router.back();
          }}
        />
      }
      variant="ghost"
      size="sm"
      className="-ml-3 self-start"
    >
      <ArrowLeft aria-hidden />
      {label}
    </Button>
  );
}
