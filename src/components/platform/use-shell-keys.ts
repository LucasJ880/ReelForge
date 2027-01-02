import { useEffect } from "react";
import { useRouter } from "next/navigation";

const LIBRARY = "/app/library";

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

/**
 * 按「/」去成品库的搜索框；正在打字、按着修饰键、开着弹窗或菜单时不管。
 * 成品库那一页自己接这个键，带着 #library-search 打开时自己把光标放进搜索框。
 */
export function useSearchKey(): void {
  const router = useRouter();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      if (typing(event.target) || document.querySelector("[role=dialog],[role=alertdialog],[role=menu]")) return;
      if (window.location.pathname === LIBRARY) return;
      event.preventDefault();
      router.push(`${LIBRARY}#library-search`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);
}
