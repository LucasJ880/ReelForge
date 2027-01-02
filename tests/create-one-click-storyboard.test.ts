import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { nextCreateStep } from "../src/lib/create/next-step";

/**
 * 2026-10-28 闭环轮修复（真机 E2E #6 / #7 + 每轮可取消）：
 * - 一键出故事板：快速、高级模式都不再单独「核对规格」，方案在「生成脚本」里一并出（学 LibTV 一键出分镜）；
 * - 刷新恢复的故事板只按故事板状态走：派发时服务端会重出方案并把关，本页不再先等一遍方案；
 * - 出方案（40–60 秒）期间可以取消；出方案里「创意简报」和「看图分析」并行跑。
 */

const STUDIO = "src/components/video-generation/create-studio.tsx";
/// 2027-01-01：和服务端的往来（写脚本、恢复、提交）从创作页搬进了这一份
const REQUESTS = "src/lib/create/round-request.ts";

function functionBody(source: string, name: string): string {
  const start = source.indexOf(`async function ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  const next = source.indexOf("\n  async function ", start + 10);
  const nextSync = source.indexOf("\n  function ", start + 10);
  const end = [next, nextSync].filter((index) => index > 0).sort((a, b) => a - b)[0] ?? source.length;
  return source.slice(start, end);
}

test("一键出故事板：没有单独的「核对规格」一步，主按钮直接「生成脚本」", async () => {
  const [studio, requests] = await Promise.all([readFile(STUDIO, "utf8"), readFile(REQUESTS, "utf8")]);
  assert.doesNotMatch(studio + requests, /quickNeedsReview|reviewSpecs/);
  /// 2026-11-17：出方案预览那一步随老线路删了——点一下直接建故事板（AI 导演在那一步写好镜头脚本）
  const filled = { busy: null, photoCount: 1, uploading: false, description: "Muslin baby bibs", ownLines: "", signoff: { enabled: false, brandName: "", cta: "" }, lineBlocked: false };
  assert.deepEqual(nextCreateStep({ ...filled, round: null }), { kind: "write" });
  assert.match(studio, /case "write":\s+return void writeScript\(false\);/);
  assert.match(studio.slice(studio.indexOf("function writeScript(")), /script\.start\(JSON\.stringify\(storyboardRequestBody\(content, machineTaskId\)\), auto\)/);
  assert.match(await readFile("src/components/video-generation/use-script-writing.ts", "utf8"), /requestRound<StoryboardRunView>\(/);
  assert.match(requests.slice(requests.indexOf("export async function requestRound")), /STORYBOARDS_URL,\s+\{\s+method: "POST"/);
  assert.match(requests, /const STORYBOARDS_URL = "\/api\/video-generation\/storyboards";/);
  assert.doesNotMatch(studio + requests, /fetchPlan|\/api\/video-generation\/plan|voiceover-draft/);
});

test("刷新恢复的故事板：确认后就能生成，派发前不再等本页方案（服务端会重出并把关）", async () => {
  const [studio, requests] = await Promise.all([readFile(STUDIO, "utf8"), readFile(REQUESTS, "utf8")]);
  assert.doesNotMatch(functionBody(studio, "makeFilm"), /fetchPlan\(/);
  /// 恢复请求扛得住一次重编译 / 冷启动：五次退避，约 15 秒
  assert.match(requests, /const RESUME_BACKOFF_MS = \[0, 800, 2_000, 4_000, 8_000\];/);
  const dispatchRoute = await readFile("src/lib/services/video-dispatch-runner.ts", "utf8");
  assert.match(dispatchRoute, /plan = await buildPlan\(request[,)]/);
  assert.match(dispatchRoute, /if \(!plan\.qualityReview\.canDispatch\)/);
});

