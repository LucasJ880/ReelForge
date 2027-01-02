/**
 * 刚展开的输入表、刚冒出来的那句「存好了」要整块看得见：光把输入框滚出来，提示和按钮还压在底下那一条后面。
 * 当 ref 用，只在出现的那一下滚一次。
 */
export const bringIntoView = (node: HTMLElement | null) => node?.scrollIntoView({ block: "nearest" });

/**
 * 把页面滚到某一处；`focus` 时焦点也带过去（带商家去补差的、改错的那一项）。
 * 等两帧再找：那一处可能正是刚刚才展开、或者刚解锁的。
 */
export function reveal(id: string, { focus = false, block = "start" }: { focus?: boolean; block?: ScrollLogicalPosition } = {}): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (!target) return;
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (focus) target.focus({ preventScroll: true });
      target.scrollIntoView({ behavior: still ? "auto" : "smooth", block });
    }),
  );
}
