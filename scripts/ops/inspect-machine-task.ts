/**
 * 只读：查一条机器视频任务现在停在哪、为什么。不改库、不调供应商。
 *
 *   npx tsx --env-file=.env.local scripts/ops/inspect-machine-task.ts <taskId>
 *
 * 输出里没有密钥、没有提示词正文；供应商任务号只显示有没有。
 */
import { Prisma, PrismaClient } from "@prisma/client";

function seconds(from: Date | null | undefined, to: Date | null | undefined): string {
  if (!from || !to) return "—";
  return `${Math.round((to.getTime() - from.getTime()) / 1000)}s`;
}

async function main() {
  const taskId = process.argv[2]?.trim();
  if (!taskId) {
    console.error("用法：npx tsx --env-file=.env.local scripts/ops/inspect-machine-task.ts <taskId>");
    process.exit(1);
  }
  const db = new PrismaClient();
  try {
    const task = await db.machineVideoTask.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        durationSec: true,
        aspectRatio: true,
        assetIds: true,
        createdAt: true,
        storyboardRun: {
          select: {
            id: true,
            status: true,
            approvalPolicy: true,
            approvedAt: true,
            errorCode: true,
            videoBriefId: true,
            dispatchReservationKey: true,
            videoBrief: {
              select: {
                id: true,
                status: true,
                finalVideoUrl: true,
                createdAt: true,
                videoJobs: {
                  orderBy: { createdAt: "asc" },
                  select: {
                    id: true,
                    status: true,
                    provider: true,
                    videoRouteSnapshot: true,
                    submissionState: true,
                    submissionErrorClass: true,
                    submitAttempts: true,
                    externalJobId: true,
                    providerRequestKey: true,
                    providerPlanId: true,
                    providerUnitPoints: true,
                    errorMessage: true,
                    lastProviderStatus: true,
                    createdAt: true,
                    submittedAt: true,
                    startedAt: true,
                    finishedAt: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!task) {
      console.log(`任务 ${taskId} 不存在。`);
      return;
    }
    const automation = await db.machineVideoAutomation.findUnique({
      where: { taskId },
      select: {
        state: true,
        attempts: true,
        failureCode: true,
        failureMessage: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    const run = task.storyboardRun;
    const brief = run?.videoBrief ?? null;
    /// 余额采样（表 ProviderBalanceSample，迁移 20261130190000）：提交前 / 对账时 / 同键重投后各一行。表没建就写 null
    const jobIds = (brief?.videoJobs ?? []).map((job) => job.id);
    let balanceSamples: unknown = null;
    try {
      balanceSamples = jobIds.length === 0 ? [] : (await db.providerBalanceSample.findMany({
        where: { videoJobId: { in: jobIds } },
        orderBy: { takenAt: "asc" },
        select: { videoJobId: true, reason: true, points: true, takenAt: true, verdict: true, deltaPoints: true, expectedPoints: true },
      }));
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021")) throw error;
      balanceSamples = "表 ProviderBalanceSample 还没建（迁移 20261130190000_provider_balance_sample 未执行）";
    }
    console.log(JSON.stringify({
      task: {
        id: task.id,
        durationSec: task.durationSec,
        aspectRatio: task.aspectRatio,
        assetCount: task.assetIds.length,
        createdAt: task.createdAt,
      },
      automation,
      storyboard: run && {
        status: run.status,
        approvalPolicy: run.approvalPolicy,
        approvedAt: run.approvedAt,
        errorCode: run.errorCode,
        reservationHeld: run.dispatchReservationKey != null,
      },
      brief: brief && {
        id: brief.id,
        status: brief.status,
        hasFinalVideo: brief.finalVideoUrl != null,
        createdAt: brief.createdAt,
      },
      jobs: (brief?.videoJobs ?? []).map((job) => ({
        id: job.id,
        status: job.status,
        provider: job.provider,
        route: job.videoRouteSnapshot,
        submissionState: job.submissionState,
        submissionErrorClass: job.submissionErrorClass,
        submitAttempts: job.submitAttempts,
        hasProviderTaskId: job.externalJobId != null,
        hasRequestKey: job.providerRequestKey != null,
        /// 确认未知的行记着当时发出去的套餐与点数（同键对账按它重建请求、算预期扣点）
        providerPlanId: job.providerPlanId,
        providerUnitPoints: job.providerUnitPoints,
        /// 供应商原话只留前 200 字，够看出是超时、5xx 还是别的
        errorMessage: job.errorMessage?.slice(0, 200) ?? null,
        lastProviderStatus: job.lastProviderStatus,
        createdAt: job.createdAt,
        submittedAt: job.submittedAt,
        finishedAt: job.finishedAt,
        /// 约 90 秒（11-30 之前是 45 秒）= 提交在等回执时超时
        createdToFinished: seconds(job.createdAt, job.finishedAt),
      })),
      balanceSamples,
    }, null, 2));
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
