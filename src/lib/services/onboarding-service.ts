import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { BUSINESS_INDUSTRIES } from "@/lib/onboarding/industries";
import { emailConfig, founderEmail, safeSubject, sendEmail } from "@/lib/services/notification-service";

/**
 * 生意档案（注册时填的行业、城市……，存在 Workspace.businessProfile）与「申请开通询盘页」。
 * 文件名是 1025 整合轮 C1 上手向导留下的：向导（/app/welcome）连同它的接口已经撤了，这两样别处还在用。
 */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null));

export const businessProfileSchema = z.object({
  industry: z.enum(BUSINESS_INDUSTRIES).nullish().transform((value) => value ?? null),
  city: optionalText(80),
  website: optionalText(160),
  oneLiner: optionalText(200),
});

export type BusinessProfile = z.infer<typeof businessProfileSchema>;

const EMPTY_PROFILE: BusinessProfile = { industry: null, city: null, website: null, oneLiner: null };

export function parseBusinessProfile(raw: Prisma.JsonValue | null | undefined): BusinessProfile {
  const parsed = businessProfileSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : EMPTY_PROFILE;
}

class OnboardingWorkspaceMissingError extends Error {
  constructor() {
    super("workspace not found");
    this.name = "OnboardingWorkspaceMissingError";
  }
}

export function isOnboardingWorkspaceMissing(error: unknown): boolean {
  return error instanceof OnboardingWorkspaceMissingError;
}

async function requireWorkspace(userId: string) {
  const workspace = await db.workspace.findUnique({
    where: { ownerId: userId },
    select: {
      id: true,
      name: true,
      businessProfile: true,
      leadPageEnabled: true,
      leadPageRequestedAt: true,
    },
  });
  if (!workspace) throw new OnboardingWorkspaceMissingError();
  return workspace;
}

export type ActivationRequestResult = { requestedAt: string; alreadyRequested: boolean; alreadyEnabled: boolean };

/**
 * 「申请开通询盘页」：记下时间并提醒创始人（开通与地址仍归超管）。
 * 条件更新保证只提醒一次：重复点返回第一次的时间，不再发信。
 */
export async function requestLeadPageActivation(userId: string): Promise<ActivationRequestResult> {
  const now = new Date();
  const workspace = await requireWorkspace(userId);
  if (workspace.leadPageEnabled) {
    return {
      requestedAt: (workspace.leadPageRequestedAt ?? now).toISOString(),
      alreadyRequested: Boolean(workspace.leadPageRequestedAt),
      alreadyEnabled: true,
    };
  }
  if (workspace.leadPageRequestedAt) {
    return { requestedAt: workspace.leadPageRequestedAt.toISOString(), alreadyRequested: true, alreadyEnabled: false };
  }
  const updated = await db.workspace.updateMany({
    where: { id: workspace.id, leadPageRequestedAt: null },
    data: { leadPageRequestedAt: now },
  });
  if (updated.count === 0) {
    const current = await requireWorkspace(userId);
    return {
      requestedAt: (current.leadPageRequestedAt ?? now).toISOString(),
      alreadyRequested: true,
      alreadyEnabled: current.leadPageEnabled,
    };
  }
  return { requestedAt: now.toISOString(), alreadyRequested: false, alreadyEnabled: false };
}

/** 询盘页开通申请 → 创始人。没配 Resend 只记日志；任何失败都不抛（在响应之后跑）。 */
export async function notifyLeadPageActivationRequest(
  userId: string,
): Promise<"sent" | "not_configured" | "send_failed"> {
  try {
    const config = emailConfig();
    if (!config) {
      console.info("[notify] 未配置 RESEND_API_KEY / EMAIL_FROM，跳过询盘页开通申请邮件", { userId });
      return "not_configured";
    }
    const [user, workspace] = await Promise.all([
      db.adminUser.findUnique({ where: { id: userId }, select: { email: true, name: true } }),
      requireWorkspace(userId),
    ]);
    const profile = parseBusinessProfile(workspace.businessProfile);
    const text = [
      "询盘页开通申请 / Inquiry page activation request",
      "",
      `店名 / Business: ${workspace.name}`,
      `账号 / Account: ${user?.email ?? "—"}`,
      profile.industry ? `行业 / Industry: ${profile.industry}` : "",
      profile.city ? `城市 / City: ${profile.city}` : "",
      profile.website ? `网站 / Website: ${profile.website}` : "",
      "",
      "在管理员询盘面板里给这个工作区分配地址并开通。",
    ]
      .filter((line, index, all) => line !== "" || all[index - 1] !== "")
      .join("\n");
    const ok = await sendEmail(
      { to: [founderEmail()], subject: safeSubject(`询盘页开通申请 Activation request: ${workspace.name}`), text },
      config,
    );
    return ok ? "sent" : "send_failed";
  } catch (error) {
    console.warn("[notify] lead page activation email failed", {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
    return "send_failed";
  }
}
