import assert from "node:assert/strict";
import test from "node:test";
import { recheckAbandonedFilms } from "../scripts/ops/recheck-abandoned-films";
import { filmsInProgress, installFilmDb } from "./helpers/film-db";

/** 运维只读脚本：以前因为查不到进度判了失败、供应商其实做完了的片，要能列出来；一行都不许改。 */

test("只问因为查不到进度判了失败的片；查不到的单列；不写库", async (t) => {
  const failed = { status: "FAILED", finishedAt: new Date() };
  const film = installFilmDb(t, filmsInProgress([
    { ...failed, errorMessage: "轮询异常 (#3): HTTP 502" },
    { ...failed, errorMessage: "[watchdog:timeout] 已超过硬截止时间" },
    { ...failed, errorMessage: "轮询异常 (#3): HTTP 502" },
    { ...failed, errorMessage: "[provider:failed] 供应商返回失败" },
    { ...failed, errorMessage: "轮询异常 (#3): HTTP 502", finishedAt: new Date("2026-06-01") },
    { ...failed, errorMessage: "轮询异常 (#3): HTTP 502", videoProviderAdapterSnapshot: "runway" },
    { errorMessage: "轮询异常 (#1): HTTP 502" },
  ]));
  film.store.videoBrief[0].quotaRefundedAt = new Date();
  film.before = ({ method }) => assert.match(method, /^find/, "只读");
  const asked: string[] = [];
  const films = await recheckAbandonedFilms(new Date(Date.now() - 86_400_000), async (taskId) => {
    asked.push(taskId);
    if (taskId === "task-3") throw new Error("connect ETIMEDOUT");
    return { status: taskId === "task-1" ? "completed" : "refunded" };
  });
  assert.deepEqual(asked.sort(), ["task-1", "task-2", "task-3"]);
  assert.deepEqual(
    films.map((item) => [item.orderId, item.supplier, item.creditReturned]).sort(),
    [["order-1", "completed", true], ["order-2", "refunded", false], ["order-3", "unreachable", false]],
  );
});
