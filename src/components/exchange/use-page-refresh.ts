"use client";

import { useCallback, useTransition } from "react";
import { useRouter } from "next/navigation";

/** 动作成功之后把这一页重读一遍；新的样子画出来之前 `refreshing` 一直是 true，按钮照它显示「正在更新」。 */
export function usePageRefresh() {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const refreshPage = useCallback(() => startTransition(() => router.refresh()), [router]);
  return { refreshPage, refreshing };
}
