import { NextResponse } from "next/server";
import { StoryboardRequestError } from "@/lib/video-generation/storyboard-request-error";

/**
 * 故事板接口的失败统一从这里出去：`code`（和更细的 `reason`）给界面按自己的语言说话，`error` 是留给旧页面的中文原话。
 * 没料到的错也回成同一种 JSON——以前有三个接口直接往外抛，页面只拿到一张 500 错误页，什么都说不出来。
 */
export function storyboardErrorResponse(error: unknown, action: string): NextResponse {
  if (error instanceof StoryboardRequestError) {
    return NextResponse.json(
      { ok: false, code: error.code, ...error.details, error: error.message },
      { status: error.status },
    );
  }
  console.error(`[storyboards:${action}]`, error);
  return NextResponse.json(
    { ok: false, code: "INTERNAL_ERROR", error: "这边出了点问题，没有完成。请再试一次。" },
    { status: 500 },
  );
}
