import type { Session } from "next-auth";
import { NextResponse } from "next/server";
import { getActiveServerSession } from "@/lib/auth";
import { customerApiError } from "@/lib/contracts/customer-api";
import { isInternalRole } from "@/lib/auth-role-policy";

function authRequiredResponse() {
  return NextResponse.json(
    customerApiError({
      code: "AUTH_REQUIRED",
      message: "未登录",
      retryable: false,
      action: "sign_in",
    }),
    { status: 401 },
  );
}

function forbiddenResponse(message = "权限不足") {
  return NextResponse.json(
    customerApiError({
      code: "FORBIDDEN",
      message,
      retryable: false,
      action: "contact_support",
    }),
    { status: 403 },
  );
}

export type AuthGuardResult =
  | { ok: true; session: Session }
  | { ok: false; response: NextResponse };

type Role = "SUPER_ADMIN" | "OPERATOR" | "REVIEWER" | "CUSTOMER";

/**
 * Persona discriminator on AdminUser.userType.
 * - "OPERATOR" / "SUPER_ADMIN"  → 内部员工
 * - "BUSINESS"                   → 商家用户
 * - "PERSONAL"                   → 个人用户
 * - null                         → 老账号或未选 persona
 */
export type UserPersona = "BUSINESS" | "PERSONAL" | "OPERATOR" | "SUPER_ADMIN";

/// API 守卫一律走 getActiveServerSession：停用账号即时拒绝、角色以库为准（A4 5.1）。
export async function requireAuth(): Promise<AuthGuardResult> {
  const session = await getActiveServerSession();
  if (!session?.user) {
    return {
      ok: false,
      response: authRequiredResponse(),
    };
  }
  return { ok: true, session };
}

export async function requireRole(
  allowed: readonly Role[],
): Promise<AuthGuardResult> {
  const session = await getActiveServerSession();
  if (!session?.user) {
    return {
      ok: false,
      response: authRequiredResponse(),
    };
  }
  if (!allowed.includes(session.user.role)) {
    return {
      ok: false,
      response: forbiddenResponse(),
    };
  }
  return { ok: true, session };
}

export async function requireSuperAdmin(): Promise<AuthGuardResult> {
  return requireRole(["SUPER_ADMIN"]);
}

/**
 * 内部 admin 端点专用。
 *
 * 系统 role 是唯一授权来源。CUSTOMER 无论遗留 userType 为何都不能进入；
 * SUPER_ADMIN/OPERATOR 即使仍带历史 BUSINESS/PERSONAL 值也保留 staff 权限。
 */
export async function requireOperator(): Promise<AuthGuardResult> {
  return requireRole(["SUPER_ADMIN", "OPERATOR"]);
}

/**
 * 共享 video generation 端点专用（prompt-draft / classify-asset / dispatch）。
 *
 * 任何已选 persona 的客户用户（BUSINESS 或 PERSONAL）都可调用；内部 staff bypass。
 * 调用方拿到 guard.ok=true 后，应再把请求 body 里的 `request.userType` 与
 * session.user.userType 做一致性校验（内部 staff 可代任意 persona 调用）。
 */
export async function requireUserOfTypeForGeneration(): Promise<AuthGuardResult> {
  const auth = await requireRole(["SUPER_ADMIN", "OPERATOR", "REVIEWER", "CUSTOMER"]);
  if (!auth.ok) return auth;
  if (auth.session.user.role !== "CUSTOMER") return auth;

  const { db } = await import("@/lib/db");
  const workspace = await db.workspace.findUnique({
    where: { ownerId: auth.session.user.id },
    select: { id: true },
  });
  if (!workspace) {
    return {
      ok: false,
      response: forbiddenResponse("账号工作区尚未就绪，请联系支持"),
    };
  }
  return auth;
}

/// 仅供测试 / 文档用：暴露内部判定逻辑给单测无 IO 时使用。
export const __test__ = {
  /// pure：只看 role + userType，不做 db / network；和实际 require* 同步演变
  classifyAccess(args: {
    role: Role | null | undefined;
    userType: UserPersona | null | undefined;
    hasWorkspace?: boolean;
    expecting: "operator" | "platform" | "generation";
  }): "allow" | "deny-not-logged-in" | "deny-forbidden" {
    if (!args.role) return "deny-not-logged-in";
    const internalRole = isInternalRole(args.role);

    switch (args.expecting) {
      case "operator":
        return internalRole ? "allow" : "deny-forbidden";
      case "platform":
      case "generation":
        if (args.role === "CUSTOMER" && args.hasWorkspace !== true) return "deny-forbidden";
        return "allow";
    }
  },
};
