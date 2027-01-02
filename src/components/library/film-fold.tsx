"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/**
 * 成片页上折着的一栏：一行标题，旁边一句要不要算条数、要多久，点开在原地展开。
 * 页面上别处指到它（评价之后的下一步、带着 #锚点 打开的网址）：自己展开、滚到眼前。
 */
export function FilmFold({
  id,
  title,
  note,
  open = false,
  children,
}: {
  id: string;
  title: ReactNode;
  note?: ReactNode;
  /** 这一栏里有事正在发生、或者刚没做成：展开。只管打开——事情做完了它也不自己合上，人还在里面看着 */
  open?: boolean;
  children: ReactNode;
}) {
  const fold = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const reveal = () => {
      if (window.location.hash !== `#${id}` || !fold.current) return;
      fold.current.open = true;
      fold.current.scrollIntoView({ block: "start" });
      fold.current.querySelector("summary")?.focus({ preventScroll: true });
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [id]);

  /// 服务端画出来就是开着的（脚本没跑、手机慢都不用等）。这个值之后不变，React 不再碰这个属性：人自己合上的不会被重新打开
  const [openAtFirst] = useState(open);
  useEffect(() => {
    if (open && fold.current) fold.current.open = true;
  }, [open]);

  return (
    <details ref={fold} id={id} open={openAtFirst || undefined} className="group/fold scroll-mt-6 border-b border-border" data-testid={`fold-${id}`}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-4 rounded-(--radius-sm) py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-0.5 sm:flex-row sm:items-baseline">
          <h2 className="text-subhead font-semibold">{title}</h2>
          {note ? <span className="text-meta text-muted-foreground">{note}</span> : null}
        </span>
        <ChevronDown className="size-4 shrink-0 text-tertiary transition-transform duration-base group-open/fold:rotate-180 motion-reduce:transition-none" aria-hidden />
      </summary>
      <div className="pb-6 pt-1">{children}</div>
    </details>
  );
}
