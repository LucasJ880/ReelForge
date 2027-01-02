"use client";

import { useState, useSyncExternalStore } from "react";
import { PilotApplicationForm, pilotDraftExists } from "@/components/leads/pilot-application-form";
import { reveal } from "@/components/ui/reveal";
import type { Locale } from "@/i18n/config";
import { getGrowthCopy } from "@/i18n/growth-copy";

const never = () => () => undefined;

/**
 * 「约个电话」：一颗按钮，点了才在原地摊开申请表，页面不用拖着一张十几格的表收尾。
 * 从工作台「条数用完」点过来的（地址带 pilot）和填到一半换了语言的，打开就是摊开的。
 */
export function PilotInvite({
  locale,
  fallbackEmail,
  accountEmail,
  privacyHref,
  startOpen,
}: {
  locale: Locale;
  fallbackEmail: string | null;
  accountEmail: string | null;
  privacyHref: string;
  startOpen: boolean;
}) {
  const growth = getGrowthCopy(locale);
  const [asked, setAsked] = useState(false);
  /// 表只在浏览器里画：没填完的字记在浏览器里，服务器上不知道
  const waiting = useSyncExternalStore(never, () => startOpen || pilotDraftExists(), () => false);

  if (!asked && !waiting) {
    return (
      <button
        type="button"
        className="show-button"
        aria-expanded={false}
        onClick={() => {
          setAsked(true);
          reveal("pilot-company", { focus: true, block: "center" });
        }}
      >
        {growth.pilotForm.submit}
      </button>
    );
  }

  return (
    /// 摊开着来的人一碰表单就记成「打开过」：发出去之后草稿清掉，表不能跟着收回去
    <div className="show-sheet show-apply" onFocus={() => setAsked(true)}>
      <h3 className="show-item-title">{growth.landing.applyTitle}</h3>
      <PilotApplicationForm locale={locale} fallbackEmail={fallbackEmail} accountEmail={accountEmail} privacyHref={privacyHref} />
    </div>
  );
}
