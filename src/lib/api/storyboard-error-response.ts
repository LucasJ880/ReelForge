import { NextResponse } from "next/server";
import { isPathId } from "@/lib/api/path-id";
import { StoryboardRequestError } from "@/lib/video-generation/storyboard-request-error";

/** 路径里的故事板 / 画面 id；不像 id 的和「没有这一轮」一个答法。在 try 里用，错误从下面统一出去。 */
export function storyboardPathId(id: string): string {
  if (!isPathId(id)) throw new StoryboardRequestError("故事板不存在。", "NOT_FOUND", 404);
  return id;
}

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
