/**
 * 运维（只读）：我们判了失败、供应商那边其实做完了的片，列出来给人处理（2026-12-31）。
 *
 * 以前连着几次查不到进度，就会把还在做的片判成失败：任务行上写着「轮询异常」或 [watchdog:timeout]。
 * 现在失联的片三天以内由轮询自己找回来；更早的，和改之前写着「轮询异常」的，只有这里看得见。
 * 只 SELECT，每条再向供应商查一次状态（免费）：不改库、不提交任务、不花点数；输出里没有供应商任务号和成片地址。
 *
 *   npx tsx --env-file=.env.local scripts/ops/recheck-abandoned-films.ts [--days 90]
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { VideoJobStatus } from "@prisma/client";
import { db } from "../../src/lib/db";
import { getShuyuVideoTask } from "../../src/lib/providers/shuyu";
import { WATCHDOG_TIMEOUT_PREFIX } from "../../src/lib/services/video-watchdog";

const DEFAULT_DAYS = 90;
const LOOKUP_ERROR_PREFIX = "轮询异常";
const UNREACHABLE = "unreachable";

export interface RecheckedFilm {
  orderId: string | null;
  jobId: string;
  submittedAt: Date | null;
  failedAt: Date | null;
  creditReturned: boolean;
  /// 供应商此刻怎么说；没问到 = unreachable
  supplier: string;
}

export async function recheckAbandonedFilms(
  since: Date,
  lookup: (taskId: string) => Promise<{ status: string }> = getShuyuVideoTask,
): Promise<RecheckedFilm[]> {
  const jobs = await db.videoJob.findMany({
    where: {
      status: VideoJobStatus.FAILED,
      videoProviderAdapterSnapshot: "shuyu",
      externalJobId: { not: null },
      supersededAt: null,
      finishedAt: { gte: since },
      OR: [{ errorMessage: { startsWith: LOOKUP_ERROR_PREFIX } }, { errorMessage: { startsWith: WATCHDOG_TIMEOUT_PREFIX } }],
    },
    orderBy: { finishedAt: "asc" },
    select: {
      id: true,
      externalJobId: true,
      submittedAt: true,
      finishedAt: true,
      videoBrief: {
        select: { quotaRefundedAt: true, contentAngle: { select: { round: { select: { deliveryOrderId: true } } } } },
      },
    },
  });
  const films: RecheckedFilm[] = [];
  for (const job of jobs) {
    films.push({
      orderId: job.videoBrief?.contentAngle.round.deliveryOrderId ?? null,
      jobId: job.id,
      submittedAt: job.submittedAt,
      failedAt: job.finishedAt,
      creditReturned: job.videoBrief?.quotaRefundedAt != null,
      supplier: await lookup(job.externalJobId!).then((task) => task.status, () => UNREACHABLE),
    });
  }
  return films;
}

async function main() {
  const flag = process.argv.indexOf("--days");
  const days = flag === -1 ? DEFAULT_DAYS : Number(process.argv[flag + 1]);
  if (!Number.isInteger(days) || days <= 0) throw new Error("用法：recheck-abandoned-films.ts [--days 90]");
  const films = await recheckAbandonedFilms(new Date(Date.now() - days * 86_400_000));
  const finished = films.filter((film) => film.supplier === "completed");
  const unreachable = films.filter((film) => film.supplier === UNREACHABLE).length;
  console.log(`最近 ${days} 天因为查不到进度判了失败的片 ${films.length} 条：供应商说做完了 ${finished.length} 条，没问到 ${unreachable} 条（过一会儿再跑一次）。`);
  if (finished.length === 0) return;
  console.log("做完了的这些，商家在成品库打开它点「重试」就能直接拿到成片：不会重新提交，额度退过的会再扣一次。");
  for (const film of finished) {
    console.log(
      `  订单 ${film.orderId ?? "—"}  任务 ${film.jobId}  提交 ${film.submittedAt?.toISOString() ?? "—"}  判失败 ${film.failedAt?.toISOString() ?? "—"}  额度${film.creditReturned ? "已退" : "没退"}`,
    );
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  main()
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
}
