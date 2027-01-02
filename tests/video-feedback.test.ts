import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  VIDEO_FEEDBACK_NOTE_MAX,
  VIDEO_FEEDBACK_REASONS,
  summarizeVideoFeedback,
  toVideoFeedbackView,
  videoFeedbackInputSchema,
} from "@/lib/contracts/video-feedback";

/**
 * 成片评价（2026-11-10）：成片画面质检关掉之后唯一来自真人的质量读数。
 * 守住：契约干净（满意不带原因、不满意原因去重）、只有主人能评、表没建时不拖垮别的功能、迁移只加不删。
 */

test("评价入参：满意不带原因与备注；不满意的原因去重；多余字段、认不出的原因、超长备注都拒绝", () => {
  const up = videoFeedbackInputSchema.parse({ rating: "up", reasons: ["other"], note: "很好" });
  assert.deepEqual(up, { rating: "up", reasons: [], note: null });

  const down = videoFeedbackInputSchema.parse({
    rating: "down",
    reasons: ["unnatural_motion", "unnatural_motion", "product_mismatch"],
    note: "  倒水的时候水流到杯子外面了  ",
  });
  assert.deepEqual(down, {
    rating: "down",
    reasons: ["unnatural_motion", "product_mismatch"],
    note: "倒水的时候水流到杯子外面了",
  });
  assert.equal(videoFeedbackInputSchema.parse({ rating: "down", reasons: ["other"], note: "   " }).note, null);

  assert.equal(videoFeedbackInputSchema.safeParse({ rating: "meh" }).success, false);
  assert.equal(videoFeedbackInputSchema.safeParse({ rating: "down", reasons: ["made_up"] }).success, false);
  assert.equal(videoFeedbackInputSchema.safeParse({ rating: "up", userId: "someone-else" }).success, false);
  assert.equal(
    videoFeedbackInputSchema.safeParse({ rating: "down", reasons: ["other"], note: "字".repeat(VIDEO_FEEDBACK_NOTE_MAX + 1) }).success,
    false,
  );
});

test("读回评价：认不出的评分当作没评，认不出的原因丢掉", () => {
  assert.equal(toVideoFeedbackView(null), null);
  assert.equal(toVideoFeedbackView({ rating: "maybe", reasons: [], note: null }), null);
  assert.deepEqual(toVideoFeedbackView({ rating: "down", reasons: ["off_brief", "legacy_reason"], note: "x" }), {
    rating: "down",
    reasons: ["off_brief"],
    note: "x",
  });
});

test("汇总：满意率按条算，原因按出现的条数算；一条评价都没有时满意率是 null", () => {
  assert.equal(summarizeVideoFeedback([]).satisfactionRate, null);
  const summary = summarizeVideoFeedback([
    { rating: "up", reasons: [] },
    { rating: "up", reasons: [] },
    { rating: "up", reasons: ["other"] },
    { rating: "down", reasons: ["unnatural_motion", "unnatural_motion", "product_mismatch"] },
    { rating: "weird", reasons: ["other"] },
  ]);
  assert.equal(summary.total, 4);
  assert.equal(summary.up, 3);
  assert.equal(summary.down, 1);
  assert.equal(summary.satisfactionRate, 75);
  assert.equal(summary.reasons.unnatural_motion, 1, "同一条里重复的原因只算一次");
  assert.equal(summary.reasons.product_mismatch, 1);
  assert.equal(summary.reasons.other, 0, "满意的那条带的原因不算");
  assert.deepEqual(Object.keys(summary.reasons).sort(), [...VIDEO_FEEDBACK_REASONS].sort());
});

test("接口：先鉴权、再校验、只有成片主人能评；表没建回 503 而不是 500", async () => {
  const route = await readFile("src/app/api/briefs/[id]/feedback/route.ts", "utf8");
  const order = ["requireAuth()", "videoFeedbackInputSchema.safeParse", "checkBriefAccess(id, auth.session)", "saveVideoFeedback("];
  const positions = order.map((marker) => route.indexOf(marker));
  assert.ok(positions.every((position) => position >= 0), "四步都在");
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, "顺序：鉴权 → 校验 → 归属 → 落库");
  assert.match(route, /!access\.allowed \|\| access\.reason !== "owner"/);
  assert.match(route, /error instanceof VideoFeedbackUnavailableError[\s\S]{0,200}status: 503/);
  const service = await readFile("src/lib/services/video-feedback-service.ts", "utf8");
  assert.match(service, /if \(isMissingTableError\(error\)\) throw new VideoFeedbackUnavailableError\(\);/);
});

test("迁移只新建一张独立的表：不改不删既有表，没有外键", async () => {
  const sql = await readFile("prisma/migrations/20261110150000_video_feedback/migration.sql", "utf8");
  const statements = sql.replace(/^--.*$/gmu, "");
  assert.match(statements, /CREATE TABLE IF NOT EXISTS "VideoFeedback"/);
  assert.doesNotMatch(statements, /\bDROP\b|\bALTER TABLE\b|\bDELETE\b|\bUPDATE\b|\bREFERENCES\b/iu);
  assert.match(statements, /SET lock_timeout = '5s';/);
  const schema = await readFile("prisma/schema.prisma", "utf8");
  const model = schema.slice(schema.indexOf("model VideoFeedback {"), schema.indexOf("}", schema.indexOf("model VideoFeedback {")));
  assert.doesNotMatch(model, /@relation/);
});

test("成片详情：只对本人的已成片给评价与「再做一条」；评价读不到不挡页面；只有还在做的片才有「查一次进度」", async () => {
  const detail = await readFile("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  /// 2027-01-01：换字幕、落款的新一版在做时，旧成片照样算「有成片」
  assert.match(detail, /const finished = item\.status === "ready" \|\| item\.restitchInFlight;/);
  assert.match(detail, /const canMakeAnother = canAct && item\.source === "order" && finished;/);
  assert.match(detail, /const ready = finished && Boolean\(item\.videoUrl\);/);
  assert.match(detail, /const canRate = canAct && ready;/);
  assert.match(detail, /canRate && item\.briefId \? getVideoFeedback\(item\.briefId\)\.catch\(\(\) => null\) : null,/);
  assert.match(detail, /\{canMakeAnother \? \(\s*<FilmFold id="another"/);
  /// 2026-12-31：没做成的片上也不再摆「刷新进度」——它在那里什么都做不了
  /// 2027-01-02：页面自己会跟上，这颗按钮只在等得比平时久了才出现，而且只在还没有片子的等待页上
  assert.match(detail, /\{canAct && item\.briefId && item\.waitingMinutes !== null \? <CheckProgressButton briefId=\{item\.briefId\} \/> : null\}/);
  assert.equal(detail.split("<CheckProgressButton").length, 2);
  const panel = await readFile("src/components/library/video-feedback-panel.tsx", "utf8");
  assert.doesNotMatch(panel, /@\/lib\/services\//, "客户端组件只引契约，不引服务端模块");
});

test("不满意：只写了一句、没点原因也能提交（记成「其他」）；什么都没有就说差什么；按钮不发灰，长话不被悄悄截掉", async () => {
  const panel = await readFile("src/components/library/video-feedback-panel.tsx", "utf8");
  /// 改之前：没点原因按钮就是灰的，也不说为什么，写下来的话（最有用的那部分）交不出去
  assert.match(panel, /reasons: reasons\.length > 0 \? reasons : \["other"\], note: written \|\| undefined/);
  assert.match(panel, /if \(rating === "down" && reasons\.length === 0 && !written\) \{\s*setMessage\(\{ tone: "error", text: getLibraryCopy\(locale\)\.video\.pickReason \}\);/);
  assert.doesNotMatch(panel, /disabled=\{reasons\.length === 0\}|maxLength=/);
  assert.match(panel, /<NoteField[\s\S]*?max=\{VIDEO_FEEDBACK_NOTE_MAX\}/);
  /// 接口真的收只有「其他」加一句话的评价
  const parsed = videoFeedbackInputSchema.safeParse({ rating: "down", reasons: ["other"], note: "The pour misses the cup." });
  assert.ok(parsed.success && parsed.data.note === "The pour misses the cup.");
  const { overLimit } = await import("../src/components/library/note-field");
  assert.equal(overLimit("好".repeat(500), 500), 0);
  assert.equal(overLimit(`${"好".repeat(500)}啊啊`, 500), 2);
  /// 和接口的数法一样：这里说没超，交上去就不会被拒
  const long = "字".repeat(VIDEO_FEEDBACK_NOTE_MAX);
  assert.equal(overLimit(long, VIDEO_FEEDBACK_NOTE_MAX) === 0, videoFeedbackInputSchema.safeParse({ rating: "down", reasons: ["other"], note: long }).success);
  assert.equal(overLimit(`${long}👍`, VIDEO_FEEDBACK_NOTE_MAX) === 0, videoFeedbackInputSchema.safeParse({ rating: "down", reasons: ["other"], note: `${long}👍` }).success);
});

test("成品库：成片是一张网格，手机上两列、宽屏六列，不横着滑；点过「满意」的那一格有记号", async () => {
  const wall = await readFile("src/components/library/finished-wall.tsx", "utf8");
  assert.match(wall, /<ul className="grid min-w-0 grid-cols-2 [^"]*sm:grid-cols-3 [^"]*lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">/);
  assert.doesNotMatch(wall, /overflow-x-auto|snap-x/);
  assert.match(wall, /\{tile\.liked \? <ThumbsUp [^>]*aria-label=\{copy\.likedMark\} \/> : null\}/);
  const service = await readFile("src/lib/services/unified-library-service.ts", "utf8");
  assert.match(service, /liked: !row\.isShowcase && row\.briefId !== null && liked\.has\(row\.briefId\),/);
});
