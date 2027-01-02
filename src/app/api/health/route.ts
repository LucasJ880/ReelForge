import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  getAppEnv,
  isMockVideoRuntime,
  validateDeploymentEnv,
} from "@/lib/config/env";
import { getAiProvider } from "@/lib/ai";
import { getStorageProvider } from "@/lib/storage";
import { shuyuApiKey } from "@/lib/providers/shuyu";
import { machineAuthFailure } from "@/lib/machine-auth";
import { readSchedulerAges, schedulerState } from "@/lib/scheduler-heartbeat";
import { readOldestRunning } from "@/lib/services/ops-monitor-service";
import { countFilmEmailsGivenUp } from "@/lib/services/video-notification-service";
import {
  deploymentRelease,
  expectedMigrations,
  healthHttpStatus,
  healthResponseSchema,
  publicHealthResponse,
  resolveSchemaSync,
  unavailableHealthResponse,
  type HealthResponse,
} from "@/lib/contracts/health";

/**
 * 健康检查 / 系统诊断接口。
 *
 * **安全约定**：
 * - 不暴露任何密钥（DATABASE_URL / API key / Access secret）
 * - 不暴露完整的 connection string
 * - storage 默认只返回 configured / not_configured，不真实做一次上传
 * - 当查询参数 `?storage=ping` 或 env `HEALTH_STORAGE_PING=true` 时，
 *   只按存储凭证是否配置回报 reachable / failed（Vercel Blob 没有免费的探测接口），
 *   不读写对象；失败时只返回固定错误码
 * - 数据库检查只做一次最便宜的 `SELECT 1`（不读业务数据）
 *
 * 谁都能打开，但不带 `Bearer $CRON_SECRET` 只回六项（publicHealthResponse）；配置缺什么、供应商配没配、
 * 积压多久这些完整诊断要带密钥。
 * `?check=scheduler`：给站外的拨测服务用——轮询与合成 5 分钟内都正常跑完过才回 200，只看状态码就知道停没停。
 * 最近 24 小时里有成片邮件试到最后也没发出去时也回 503：邮件服务停了，这件事没法靠邮件告诉团队。
 */

export const dynamic = "force-dynamic";

const MAIL_GIVEN_UP_LOOKBACK_MS = 24 * 60 * 60_000;

async function checkDatabase(): Promise<{
  status: "connected" | "failed";
}> {
  try {
    await db.$queryRaw`SELECT 1`;
    return { status: "connected" };
  } catch {
    return { status: "failed" };
  }
}

/**
 * 「代码比库新」核对：这次部署带的迁移是否都在 `_prisma_migrations` 里完成了。
 * 只读一列迁移名；查不了（表不存在、无权限、库不通）一律 not_checked，不拖垮健康检查。
 */
async function checkSchemaSync() {
  const expected = expectedMigrations();
  if (expected.length === 0) return resolveSchemaSync(expected, null);
  try {
    const rows = await db.$queryRaw<Array<{ migration_name: string }>>`
      SELECT migration_name FROM "_prisma_migrations"
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    return resolveSchemaSync(expected, rows.map((row) => row.migration_name));
  } catch {
    return resolveSchemaSync(expected, null);
  }
}

async function pingStorage(
  storage: ReturnType<typeof getStorageProvider>,
): Promise<{
  status: "reachable" | "failed";
  error?: "storage_unreachable" | "storage_not_configured";
}> {
  /// Vercel Blob 没有等价 ping API，只能根据 token presence 推断 → 视为 reachable
  return storage.isConfigured()
    ? { status: "reachable" }
    : { status: "failed", error: "storage_not_configured" };
}

async function checkScheduler(): Promise<{ scheduler: "ok" | "stale" | "unknown"; lastPollAgeSeconds: number | null }> {
  try {
    const ages = await readSchedulerAges();
    return { scheduler: schedulerState(ages), lastPollAgeSeconds: ages.get("poll-videos") ?? null };
  } catch {
    return { scheduler: "unknown", lastPollAgeSeconds: null };
  }
}

async function resolveHealth(req: NextRequest, trusted: boolean): Promise<HealthResponse> {
  const env = getAppEnv();
  const validation = validateDeploymentEnv(process.env);

  const ai = getAiProvider();
  const storage = getStorageProvider();
  /// 出片只有 Shuyu 一家（mock 只在本地联调 / 测试，生产被 validateDeploymentEnv 拦着）：
  /// 报的就是客户真在用的那条线路配没配好。
  const videoMock = isMockVideoRuntime(process.env);

  const shouldPingStorage =
    req.nextUrl.searchParams.get("storage") === "ping" ||
    process.env.HEALTH_STORAGE_PING === "true";

  const watchesJobs = trusted || req.nextUrl.searchParams.get("check") === "scheduler";
  const [dbResult, schemaSync, scheduler, oldestRunning, filmEmailsGivenUp, storagePing] = await Promise.all([
    checkDatabase(),
    checkSchemaSync(),
    checkScheduler(),
    trusted ? readOldestRunning().catch(() => null) : null,
    watchesJobs ? countFilmEmailsGivenUp(new Date(Date.now() - MAIL_GIVEN_UP_LOOKBACK_MS)).catch(() => null) : null,
    shouldPingStorage
      ? pingStorage(storage).catch((): {
          status: "failed";
          error: "storage_unreachable";
        } => ({
          status: "failed",
          error: "storage_unreachable",
        }))
      : Promise.resolve<{ status: "not_checked" }>({ status: "not_checked" }),
  ]);

  return healthResponseSchema.parse({
    ok: dbResult.status === "connected" && validation.ok,
    aiProvider: ai.id,
    storageProvider: storage.id,
    videoProvider: env.videoProvider,

    database: dbResult.status,
    ...(dbResult.status === "failed"
      ? { databaseError: "database_unreachable" as const }
      : {}),

    aiProviderStatus: ai.isConfigured() ? "configured" : "not_configured",
    storageProviderStatus: storage.isConfigured() ? "configured" : "not_configured",
    videoProviderStatus: videoMock
      ? "mock"
      : shuyuApiKey(process.env)
        ? "configured"
        : "not_configured",

    storage:
      "status" in storagePing
        ? storagePing.status
        : ("not_checked" as const),
    ...(storagePing.status === "failed" && "error" in storagePing
      ? {
          storageError: storagePing.error,
        }
      : {}),

    envValidation: {
      ok: validation.ok,
      missing: validation.missing,
      warnings: validation.warnings,
    },

    appVersion: process.env.npm_package_version?.slice(0, 80) || null,
    release: deploymentRelease(),
    ...schemaSync,
    ...scheduler,
    oldestRunningMinutes: oldestRunning?.minutes ?? null,
    filmEmailsGivenUp,
    timestamp: new Date().toISOString(),
  });
}

export async function GET(req: NextRequest) {
  const trusted = machineAuthFailure(req) === null;
  let body: HealthResponse;
  try {
    body = await resolveHealth(req, trusted);
  } catch (error) {
    console.error("[health] probe failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    body = unavailableHealthResponse();
  }

  /// HTTP 状态：DB 通 + env 校验通过 → 200；否则 503（方便 Nginx upstream health 判定）
  const schedulerDown =
    req.nextUrl.searchParams.get("check") === "scheduler" && (body.scheduler !== "ok" || (body.filmEmailsGivenUp ?? 0) > 0);
  const status = schedulerDown ? 503 : healthHttpStatus(body);
  return NextResponse.json(trusted ? body : publicHealthResponse(body), { status });
}

export const HEAD = GET;
