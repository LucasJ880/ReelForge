/** 创作页那枚大按钮：永远做下一步；差东西就说差哪一样，不灰着、不说错。 */
import assert from "node:assert/strict";
import test from "node:test";
import { nextCreateStep, roundUnderWay, type NextStepInput } from "../src/lib/create/next-step";
import { SIGNOFF_BRAND_MAX, SIGNOFF_CTA_MAX } from "../src/lib/video-generation/brand-signoff";

const FORM: NextStepInput = {
  busy: null,
  photoCount: 2,
  uploading: false,
  description: "Muslin baby bibs, three in a pack.",
  ownLines: "",
  signoff: { enabled: false, brandName: "", cta: "" },
  lineBlocked: false,
  round: null,
};
const frame = (id: string, status: string, canRegenerate = true, errorCode: string | null = null) => ({ id, status, canRegenerate, errorCode });
const ROUND: NonNullable<NextStepInput["round"]> = {
  status: "AWAITING_APPROVAL",
  canApprove: true,
  choosing: true,
  pickedFrameId: null,
  frames: [frame("f1", "SUCCEEDED"), frame("f2", "SUCCEEDED")],
};

test("填表：先差照片、再差描述、再等照片传完，都齐了才写脚本", () => {
  assert.deepEqual(nextCreateStep({ ...FORM, photoCount: 0, description: "" }), { kind: "missing", item: "photos" });
  assert.deepEqual(nextCreateStep({ ...FORM, description: " bibs " }), { kind: "missing", item: "description" });
  /// 第一张还在传：不说「没放照片」，先去写描述
  assert.deepEqual(nextCreateStep({ ...FORM, photoCount: 0, uploading: true, description: "" }), { kind: "missing", item: "description" });
  assert.deepEqual(nextCreateStep({ ...FORM, uploading: true }), { kind: "missing", item: "uploads" });
  assert.deepEqual(nextCreateStep(FORM), { kind: "write" });
});

test("片尾落款的字放不下，在写脚本之前就拦住，并指到具体哪一栏", () => {
  const signoff = (brandName: string, cta = "") => ({ ...FORM, signoff: { enabled: true, brandName, cta } });
  assert.deepEqual(nextCreateStep(signoff("")), { kind: "missing", item: "signoff_brand" });
  assert.deepEqual(nextCreateStep(signoff("N".repeat(SIGNOFF_BRAND_MAX + 1))), { kind: "missing", item: "signoff_brand" });
  assert.deepEqual(nextCreateStep(signoff("Norda", "c".repeat(SIGNOFF_CTA_MAX + 1))), { kind: "missing", item: "signoff_cta" });
  assert.deepEqual(nextCreateStep(signoff("Norda", "Shop now")), { kind: "write" });
  /// 没开落款就不管里面写了什么
  assert.deepEqual(nextCreateStep({ ...FORM, signoff: { enabled: false, brandName: "N".repeat(99), cta: "" } }), { kind: "write" });
  /// 画面出来以后才开的落款，提交前照样拦
  const late = { ...signoff(""), round: { ...ROUND, pickedFrameId: "f1" } };
  assert.deepEqual(nextCreateStep(late), { kind: "missing", item: "signoff_brand" });
  assert.deepEqual(nextCreateStep({ ...late, round: { ...ROUND, status: "APPROVED", canApprove: false } }), { kind: "missing", item: "signoff_brand" });
});

test("出画面：还在画就带去看；两张里没挑过就去挑，不替商家默认选一张花钱", () => {
  const round = (patch: Partial<typeof ROUND>) => nextCreateStep({ ...FORM, round: { ...ROUND, ...patch } });
  assert.deepEqual(round({ status: "GENERATING", canApprove: false, frames: [frame("f1", "PROCESSING"), frame("f2", "QUEUED")] }), { kind: "look", what: "drawing" });
  assert.deepEqual(round({}), { kind: "look", what: "choose" });
  /// 一张先画好了：挑了它就能开拍，不用等另一张
  assert.deepEqual(
    round({ status: "GENERATING", pickedFrameId: "f1", frames: [frame("f1", "SUCCEEDED"), frame("f2", "PROCESSING")] }),
    { kind: "film", frameId: "f1" },
  );
  /// 只出一张的轮次没有「挑」这一步
  assert.deepEqual(round({ choosing: false, frames: [frame("f1", "SUCCEEDED")] }), { kind: "film", frameId: null });
});

test("画面没画成就重画；还有一张在画时先等；已经确认过的只补提交", () => {
  const round = (patch: Partial<typeof ROUND>) => nextCreateStep({ ...FORM, round: { ...ROUND, canApprove: false, ...patch } });
  assert.deepEqual(round({ status: "FAILED", frames: [frame("f1", "FAILED"), frame("f2", "FAILED")] }), { kind: "redraw", frameId: "f1" });
  assert.deepEqual(round({ status: "FAILED", frames: [frame("f1", "FAILED", false), frame("f2", "FAILED")] }), { kind: "redraw", frameId: "f2" });
  assert.deepEqual(round({ status: "GENERATING", frames: [frame("f1", "FAILED"), frame("f2", "PROCESSING")] }), { kind: "look", what: "drawing" });
  assert.deepEqual(round({ status: "APPROVED", frames: [frame("f1", "SUCCEEDED")] }), { kind: "submit" });
});

test("一张都没画成、也都不能重画：带商家去重新写一份，不转着圈说「正在画」", () => {
  const stuck = { ...ROUND, status: "FAILED", canApprove: false, frames: [frame("f1", "FAILED", false), frame("f2", "FAILED", false)] };
  assert.deepEqual(nextCreateStep({ ...FORM, round: stuck }), { kind: "restart" });
  assert.equal(roundUnderWay(stuck), false, "不会自己变好，页面也不用一直问");
});

test("供应商没答清楚的那张后台会自己接着画：不催商家重画，页面接着问进度（以前写着「会自己更新」，却要刷新才更新）", () => {
  for (const canRegenerate of [true, false]) {
    const checking = { ...ROUND, status: "FAILED", canApprove: false, frames: [frame("f1", "FAILED", canRegenerate, "FRAME_CHECKING"), frame("f2", "FAILED")] };
    assert.deepEqual(nextCreateStep({ ...FORM, round: checking }), { kind: "look", what: "drawing" });
    assert.equal(roundUnderWay(checking), true);
    /// 另一张画好了照样能挑，同时接着等这一张
    const other = { ...checking, status: "AWAITING_APPROVAL", canApprove: true, frames: [checking.frames[0]!, frame("f2", "SUCCEEDED")] };
    assert.deepEqual(nextCreateStep({ ...FORM, round: other }), { kind: "look", what: "choose" });
    assert.equal(roundUnderWay(other), true);
  }
  assert.equal(roundUnderWay({ status: "APPROVED", frames: [frame("f1", "FAILED", false, "FRAME_CHECKING")] }), false);
});

test("正在改的那句台词还不能用，就先回去改；确认之后不再管它；忙的时候只有等", () => {
  const picked = { ...ROUND, pickedFrameId: "f1" };
  assert.deepEqual(nextCreateStep({ ...FORM, lineBlocked: true, round: picked }), { kind: "missing", item: "spoken_line" });
  assert.deepEqual(nextCreateStep({ ...FORM, lineBlocked: true, round: { ...picked, status: "APPROVED" } }), { kind: "submit" });
  assert.deepEqual(nextCreateStep({ ...FORM, photoCount: 0, busy: "storyboard" }), { kind: "wait", what: "storyboard" });
  assert.deepEqual(nextCreateStep({ ...FORM, busy: "dispatch", round: picked }), { kind: "wait", what: "dispatch" });
});

test("贴进来的太长：不截，也不交出去，先指到那一格", () => {
  const filled = { ...FORM, photoCount: 1, description: "软软的盖毯，一条 199 元。" };
  assert.deepEqual(nextCreateStep({ ...filled, description: "字".repeat(4001) }), { kind: "missing", item: "description_long" });
  assert.deepEqual(nextCreateStep({ ...filled, ownLines: "字".repeat(2001) }), { kind: "missing", item: "own_lines_long" });
  assert.deepEqual(nextCreateStep({ ...filled, description: "字".repeat(4000), ownLines: "字".repeat(2000) }), { kind: "write" });
});

test("两张都没画成、其中一张不能再重画：按钮去重画还能重画的那一张，不卡在不能重画的那张上", () => {
  const failed = (id: string, canRegenerate: boolean) => ({ id, status: "FAILED", canRegenerate });
  const round = { status: "FAILED", canApprove: false, choosing: true, pickedFrameId: null };
  assert.deepEqual(nextCreateStep({ ...FORM, round: { ...round, frames: [failed("f0", false), failed("f1", true)] } }), { kind: "redraw", frameId: "f1" });
  assert.deepEqual(nextCreateStep({ ...FORM, round: { ...round, frames: [failed("f0", false), failed("f1", false)] } }), { kind: "restart" });
});
