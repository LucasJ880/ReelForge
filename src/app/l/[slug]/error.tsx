"use client";

import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LOCALE_TAG, isLocale } from "@/i18n/config";
import { getGrowthCopy } from "@/i18n/growth-copy";
import { useI18n } from "@/i18n/I18nProvider";

/**
 * 询盘页出了故障。来的人是商家的客人：不给他看 Aivora 的出错卡片和我们的联系地址，
 * 只说这一页暂时不行、过一会儿再来或者直接找商家，给一颗重新打开页面的按钮。
 * 语言：客人在这一页选过的（?lang=）先用，否则跟全站。商家设的那一种在出错时读不到。
 */
export default function LeadPageBroken() {
  const site = useI18n().locale;
  const chosen = useSearchParams().get("lang");
  const locale = isLocale(chosen) ? chosen : site;
  const copy = getGrowthCopy(locale).leadPage.broken;
  return (
    <main lang={LOCALE_TAG[locale].html} className="flex min-h-screen items-center justify-center bg-background px-5 py-16 text-foreground">
      <div className="max-w-md space-y-3 text-center">
        <h1 className="x-display">{copy.title}</h1>
        <p className="text-body text-muted-foreground text-pretty">{copy.body}</p>
        <p className="pt-3">
          <Button type="button" onClick={() => window.location.reload()}>
            {copy.reload}
          </Button>
        </p>
      </div>
    </main>
  );
}
