import "next-auth";
import "next-auth/jwt";

type Role = "SUPER_ADMIN" | "OPERATOR" | "REVIEWER" | "CUSTOMER";

/**
 * Phase 5 — userType discriminator for persona-aware routing
 * 取值："BUSINESS" | "PERSONAL" | "OPERATOR" | "SUPER_ADMIN" | null
 * 注：null 表示存量账号没选过身份，直接进 /app（/persona 选择页 2026-10-28 已删除）。
 */
type UserType = "BUSINESS" | "PERSONAL" | "OPERATOR" | "SUPER_ADMIN";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      email: string;
      name?: string | null;
      image?: string | null;
      role: Role;
      userType: UserType | null;
    };
  }

  interface User {
    role?: Role;
    userType?: UserType | null;
    /** 登录那一刻账号上记着的界面语言 */
    locale?: string | null;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    role?: Role;
    userType?: UserType | null;
    locale?: string | null;
  }
}
