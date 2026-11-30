import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getShuyuBalance } from "@/lib/providers/shuyu";
import { BALANCE_SAMPLE_REASON } from "@/lib/video-generation/ack-reconcile-policy";

/**
 * 供应商账户余额采样（表 ProviderBalanceSample，迁移 20261130190000_provider_balance_sample）。
 *
 * 提交前采一次（pre_submit）：派发 / 重试的提交路径上调用，**永不阻塞、永不让提交失败**——
 * 余额查询最多等 3 秒，任何错误（包括表还没建：P2021）都吞掉，最多一行 warn。
 * 对账时的采样与判定在 ack-reconcile-service.ts。日志只记数字，不记密钥与供应商原文。
 */

export const BALANCE_SAMPLE_PROVIDER = "shuyu";
/// 采样等不了太久：它挡在客户等着的提交前面
export const PRE_SUBMIT_BALANCE_TIMEOUT_MS = 3_000;

export interface BalanceSampleRow {
  id?: string;
  provider: string;
  points: number;
  takenAt: Date;
  reason: string;
  videoJobId: string | null;
  verdict?: string | null;
  deltaPoints?: number | null;
  expectedPoints?: number | null;
}

export function isMissingTableError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** 现在的余额（点）；拿不到返回 null，不抛 */
export async function readShuyuBalancePoints(timeoutMs = PRE_SUBMIT_BALANCE_TIMEOUT_MS): Promise<number | null> {
  try {
    const balance = await getShuyuBalance({ timeoutMs });
    return balance.available_points;
  } catch {
    return null;
  }
}

export interface PreSubmitSamplerDeps {
  readBalance(): Promise<number | null>;
  insert(row: BalanceSampleRow): Promise<void>;
  now(): Date;
}

const prismaSamplerDeps: PreSubmitSamplerDeps = {
  readBalance: () => readShuyuBalancePoints(PRE_SUBMIT_BALANCE_TIMEOUT_MS),
  async insert(row) {
    await db.providerBalanceSample.create({ data: row });
  },
  now: () => new Date(),
};

/**
 * 提交前记一次余额。永不抛；返回是否记下了（测试用）。
 */
export async function samplePreSubmitBalance(
  videoJobId: string,
  deps: PreSubmitSamplerDeps = prismaSamplerDeps,
): Promise<boolean> {
  try {
    const points = await deps.readBalance();
    if (points == null) return false;
    await deps.insert({
      provider: BALANCE_SAMPLE_PROVIDER,
      points,
      takenAt: deps.now(),
      reason: BALANCE_SAMPLE_REASON.preSubmit,
      videoJobId,
    });
    return true;
  } catch (error) {
    if (!isMissingTableError(error) && !isUniqueViolation(error)) {
      console.warn(`[balance-sample] pre-submit sample for job ${videoJobId} not stored (${error instanceof Error ? error.name : "error"})`);
    }
    return false;
  }
}

/** 一批任务的全部采样；表没建返回 null（调用方按「没有采样」处理） */
export async function readBalanceSamplesForJobs(jobIds: string[]): Promise<BalanceSampleRow[] | null> {
  if (jobIds.length === 0) return [];
  try {
    return await db.providerBalanceSample.findMany({
      where: { videoJobId: { in: jobIds } },
      orderBy: { takenAt: "asc" },
    });
  } catch (error) {
    if (isMissingTableError(error)) return null;
    throw error;
  }
}
