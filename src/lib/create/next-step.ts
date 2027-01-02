import { signoffProblemField, signoffTextProblem, type SignoffSettings } from "@/lib/video-generation/brand-signoff";
import { VOICEOVER_SCRIPT_MAX } from "@/lib/create/create-draft";
import { DIRECTOR_DESCRIPTION_MAX, DIRECTOR_DESCRIPTION_MIN } from "@/lib/video-generation/director-line-policy";

/**
 * 创作页那枚大按钮现在该做什么。
 *
 * 规矩：按钮永远做下一步，从不灰着不说原因。差东西就带商家到差的那一项，并说清差什么；
 * 画面还在画就带他去看画面；选好画面，一下就是「确认 + 提交」，中间断了再点只补提交那一半。
 *
 * 纯函数：界面、测试用同一份。
 */
export type MissingItem =
  | "photos"
  | "uploads"
  | "description"
  /** 贴进来的太长：不悄悄截掉，说清楚，让商家自己删 */
  | "description_long"
  | "own_lines_long"
  | "signoff_brand"
  | "signoff_cta"
  | "spoken_line";

/** 页面正在替商家做的事：写描述、写脚本、提交出片 */
export type CreateBusy = "description" | "storyboard" | "dispatch";

export type NextStep =
  /** 正在做，等着 */
  | { kind: "wait"; what: CreateBusy }
  /** 差一样东西 */
  | { kind: "missing"; item: MissingItem }
  /** 让 AI 导演写脚本、画开场画面 */
  | { kind: "write" }
  /** 去看画面：还在画，或者该挑一张了 */
  | { kind: "look"; what: "drawing" | "choose" }
  /** 画面没画成：重画这一张 */
  | { kind: "redraw"; frameId: string }
  /** 画面没画成，也重画不了：放弃这份，重新写一份 */
  | { kind: "restart" }
  /** 用选好的这张开拍：先确认、再提交 */
  | { kind: "film"; frameId: string | null }
  /** 已经确认过，只差提交 */
  | { kind: "submit" };

/** 一张画面现在怎么样。 */
export interface FrameProgress {
  id: string;
  status: string;
  canRegenerate?: boolean;
  errorCode?: string | null;
}

export interface NextStepInput {
  busy: CreateBusy | null;
  photoCount: number;
  uploading: boolean;
  description: string;
  /** 商家自己写的口播稿；没写就是空的 */
  ownLines: string;
  signoff: Pick<SignoffSettings, "enabled" | "brandName" | "cta">;
  /** 正在改的那句台词还不能用（说不完、或者删空了）：先改好，不然拍出来的还是原来那句 */
  lineBlocked: boolean;
  round: {
    status: string;
    canApprove: boolean;
    /** 要从几张开场画面里挑一张 */
    choosing: boolean;
    /** 挑中、而且画好了的那张 */
    pickedFrameId: string | null;
    frames: ReadonlyArray<FrameProgress>;
  } | null;
}

/** 没画成、但供应商还没答清楚的那张：后台在核对，核对完会自己接着画。不用商家动手。 */
export const frameChecking = (frame: FrameProgress) => frame.status === "FAILED" && frame.errorCode === "FRAME_CHECKING";

export const frameCanRedraw = (frame: FrameProgress) =>
  frame.status === "FAILED" && frame.canRegenerate !== false && !frameChecking(frame);

/** 这一轮还会自己往前走：页面要接着问进度，商家不用做什么。 */
export function roundUnderWay(round: { status: string; frames: ReadonlyArray<FrameProgress> }): boolean {
  if (round.status === "APPROVED") return false;
  return round.status === "GENERATING"
    || round.frames.some((frame) => frame.status === "QUEUED" || frame.status === "PROCESSING" || frameChecking(frame));
}

/** 填表时还差哪一样；都齐了 → null。 */
function missingFromForm(input: NextStepInput): MissingItem | null {
  if (input.photoCount === 0 && !input.uploading) return "photos";
  if (input.description.trim().length < DIRECTOR_DESCRIPTION_MIN) return "description";
  if (input.description.length > DIRECTOR_DESCRIPTION_MAX) return "description_long";
  if (input.ownLines.length > VOICEOVER_SCRIPT_MAX) return "own_lines_long";
  return input.uploading ? "uploads" : null;
}

/// 片尾那行字放不下，在写脚本之前就说：等脚本写好、画面挑好了才被拒，前面几分钟就白等了
function missingFromSignoff({ signoff }: NextStepInput): MissingItem | null {
  const problem = signoff.enabled ? signoffTextProblem(signoff.brandName, signoff.cta) : null;
  return problem && signoffProblemField(problem);
}

export function nextCreateStep(input: NextStepInput): NextStep {
  if (input.busy) return { kind: "wait", what: input.busy };

  const { round } = input;
  if (!round) {
    const item = missingFromForm(input) ?? missingFromSignoff(input);
    return item ? { kind: "missing", item } : { kind: "write" };
  }

  const approved = round.status === "APPROVED";
  if (!approved) {
    if (round.canApprove && round.choosing && !round.pickedFrameId) return { kind: "look", what: "choose" };
    if (!round.canApprove) {
      if (roundUnderWay(round)) return { kind: "look", what: "drawing" };
      const failed = round.frames.find(frameCanRedraw);
      return failed ? { kind: "redraw", frameId: failed.id } : { kind: "restart" };
    }
    if (input.lineBlocked) return { kind: "missing", item: "spoken_line" };
  }
  const item = missingFromSignoff(input);
  if (item) return { kind: "missing", item };
  return approved ? { kind: "submit" } : { kind: "film", frameId: round.choosing ? round.pickedFrameId : null };
}
