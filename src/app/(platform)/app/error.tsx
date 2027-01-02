"use client";

import { ErrorNotice } from "@/components/layout/error-notice";

/** 工作区里任何一页出错：侧栏和顶栏都还在，只有这一块说明。 */
export default function WorkspaceError({ error }: { error: Error & { digest?: string } }) {
  return <ErrorNotice error={error} inWorkspace />;
}
