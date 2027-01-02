"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import { BookOpen, ChevronsUpDown, LogOut, UserRound } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LOCALE_LABELS, LOCALE_TAG, PUBLISHED_LOCALES } from "@/i18n/config";
import { getPlatformCopy } from "@/i18n/platform-copy";
import { useTranslation } from "@/i18n/useTranslation";
import { ACCOUNT_HREF } from "@/lib/platform-routes";

/// 手机和触屏上每一项 44px 高
const ITEM = "cursor-pointer max-md:min-h-11 pointer-coarse:min-h-11";

/**
 * 账号菜单，两处用同一份：侧栏最下面那一行（写着店名，往上开），手机顶上的圆头像（往下开）。
 * 手机上没有侧栏，这个月还剩几条和使用指南也放在这里。
 */
export function AccountMenu({
  placement,
  email,
  shopName,
  videosLeft,
}: {
  placement: "sidebar" | "head";
  email: string;
  shopName: string;
  /** 「这个月还剩 2 条，共 3 条」那一句 */
  videosLeft: string;
}) {
  const { t, locale, setLocale } = useTranslation();
  const copy = getPlatformCopy(locale).shell;
  const inSidebar = placement === "sidebar";
  const initial = (shopName.trim() || email).slice(0, 1).toUpperCase();
  const avatar = (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-meta font-semibold text-foreground">
      {initial || <UserRound className="size-4" aria-hidden />}
    </span>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-testid={inSidebar ? "account-menu-trigger" : "account-menu-trigger-phone"}
        aria-label={`${t("shell.platformShell.accountSignOut")} · ${shopName}`}
        className={
          inSidebar
            ? "flex h-12 w-full min-w-0 items-center gap-2.5 rounded-(--radius-lg) px-2 text-left transition-colors duration-fast hover:bg-active/60 aria-expanded:bg-active/60 motion-reduce:transition-none"
            : "-mr-1.5 flex size-11 shrink-0 items-center justify-center rounded-full"
        }
      >
        {avatar}
        {inSidebar ? (
          <>
            <span className="min-w-0 flex-1 truncate text-body font-medium text-foreground">{shopName}</span>
            <ChevronsUpDown className="size-4 shrink-0 text-tertiary" aria-hidden />
          </>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={inSidebar ? "top" : "bottom"}
        align={inSidebar ? "start" : "end"}
        sideOffset={8}
        className="w-64 max-w-[calc(100vw-2rem)]"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2 py-1.5">
            <span className="block truncate text-body font-medium text-foreground">{shopName}</span>
            <span className="block truncate font-normal">{email}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link href={ACCOUNT_HREF} prefetch={false} />} className={ITEM}>
          <UserRound aria-hidden />
          <span className="min-w-0 flex-1">
            {copy.account}
            {inSidebar ? null : <span className="block text-meta text-muted-foreground">{videosLeft}</span>}
          </span>
        </DropdownMenuItem>
        {inSidebar ? null : (
          <DropdownMenuItem render={<Link href="/app/guide" prefetch={false} />} className={ITEM}>
            <BookOpen aria-hidden />
            {t("shell.platformNav.guide")}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>{copy.language}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={locale} onValueChange={setLocale}>
            {PUBLISHED_LOCALES.map((code) => (
              <DropdownMenuRadioItem key={code} value={code} closeOnClick lang={LOCALE_TAG[code].html} className={ITEM}>
                {LOCALE_LABELS[code]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link href="/privacy" prefetch={false} />} className={ITEM}>
          {copy.privacy}
        </DropdownMenuItem>
        <DropdownMenuItem render={<Link href="/terms" prefetch={false} />} className={ITEM}>
          {copy.terms}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem data-testid="account-sign-out" onClick={() => signOut({ callbackUrl: "/login" })} className={ITEM}>
          <LogOut aria-hidden />
          {t("shell.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
