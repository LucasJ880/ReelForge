import type { AIUsageStatus } from "@prisma/client";
import { db } from "@/lib/db";

/**
 * AI 调用日志：feature/provider/model/status 可追踪。
 *
 * 设计要点：
 * - 这里只做「可观测」记录；具体业务结果由各业务表保存（避免双写)。
 * - inputSummary/outputSummary 必须截断到 1KB 以内，防止误存 PII。
 * - 失败时也要写一条 status=FAILED 的 log，带 errorMessage。
 */
export interface RecordAIUsageInput {
  feature: string;
  model?: string | null;
  deliveryOrderId?: string | null;
  inputSummary?: string | null;
  outputSummary?: string | null;
  status?: AIUsageStatus;
  errorMessage?: string | null;
  durationMs?: number | null;
}

const MAX_SUMMARY_CHARS = 1024;

export async function recordAIUsage(input: RecordAIUsageInput) {
  return db.aIUsageLog.create({
    data: {
      feature: input.feature,
      provider: "openai",
      model: input.model ?? null,
      deliveryOrderId: input.deliveryOrderId ?? null,
      inputSummary: truncate(input.inputSummary),
      outputSummary: truncate(input.outputSummary),
      status: input.status ?? "SUCCESS",
      errorMessage: input.errorMessage ?? null,
      durationMs: input.durationMs ?? null,
    },
  });
}

function truncate(value?: string | null) {
  if (!value) return null;
  if (value.length <= MAX_SUMMARY_CHARS) return value;
  return `${value.slice(0, MAX_SUMMARY_CHARS - 3)}...`;
}
