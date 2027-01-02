import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** 登录、注册、找回密码每一页的开头：这一页唯一的 h1，下面一句话。 */
export function AuthHeading({ title, lead }: { title: string; lead?: React.ReactNode }) {
  return (
    <header className="space-y-2">
      <h1 className="x-display">{title}</h1>
      {lead ? <p className="text-pretty text-muted-foreground">{lead}</p> : null}
    </header>
  );
}

/** 要告诉人的一件事（登录过期了、去看邮箱、密码换好了）：同一个样子，不用红框。 */
export function AuthNotice({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-(--radius-lg) bg-raised px-4 py-3 text-pretty text-body text-foreground">
      {children}
    </p>
  );
}

/** 去另一页（登录 ↔ 注册、回登录）：一句话加一颗真的按钮，手机上整行宽。 */
export function AuthSwitch({ question, label, href }: { question?: string; label: string; href: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-6">
      {question ? <p className="text-muted-foreground">{question}</p> : null}
      <Link href={href} className={cn(buttonVariants({ variant: "outline" }), "max-sm:w-full")}>
        {label}
      </Link>
    </div>
  );
}

/** 登录页和找回密码页共用一格邮箱：换语言整页重开之后放回去，在登录页打过的去找回密码也不用再打。只记邮箱，不记密码。 */
export const SIGN_IN_DRAFT = "sign-in";
