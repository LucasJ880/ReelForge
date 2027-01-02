import { NextRequest, NextResponse } from "next/server";
import { storyboardErrorResponse, storyboardPathId } from "@/lib/api/storyboard-error-response";
import { requireAuth } from "@/lib/api-auth";
import { directorLineEditsSchema } from "@/lib/video-generation/director-line";
import {
  editStoryboardLines,
  reconcileStoryboardRun,
  storyboardRunView,
} from "@/lib/video-generation/storyboard-service";

/// 页面每问一次进度，顺手把排着队的开场画面交给出图服务：等它受理，再加上写库断线时的重试
export const maxDuration = 120;

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireAuth();
  if (!guard.ok) return guard.response;
  const { id } = await context.params;
  try {
    const run = await reconcileStoryboardRun(storyboardPathId(id), guard.session.user.id);
    return NextResponse.json({ ok: true, run: storyboardRunView(run) });
  } catch (error) {
    return storyboardErrorResponse(error, "GET one");
  }
}

interface EditLinesDependencies {
  requireAuth: typeof requireAuth;
  editStoryboardLines: typeof editStoryboardLines;
}

/** 选定开场画面之前改台词。某一句不行时整批不收，回 400 并带上是第几个镜头的第几句。 */
export function createEditLinesPatchHandler(overrides: Partial<EditLinesDependencies> = {}) {
  const dependencies = { requireAuth, editStoryboardLines, ...overrides };
  return async function editLinesPatch(
    req: NextRequest,
    context: { params: Promise<{ id: string }> },
  ) {
    const guard = await dependencies.requireAuth();
    if (!guard.ok) return guard.response;
    const { id } = await context.params;
    const parsed = directorLineEditsSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, code: "VALIDATION_FAILED", error: "要改的台词不完整或格式不正确。" },
        { status: 400 },
      );
    }
    try {
      const run = await dependencies.editStoryboardLines({
        userId: guard.session.user.id,
        runId: storyboardPathId(id),
        lines: parsed.data.lines,
      });
      return NextResponse.json({ ok: true, run });
    } catch (error) {
      return storyboardErrorResponse(error, "PATCH lines");
    }
  };
}

export const PATCH = createEditLinesPatchHandler();
