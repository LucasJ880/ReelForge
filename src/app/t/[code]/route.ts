import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_TAG, type Locale } from "@/i18n/config";
import { getServerLocale } from "@/i18n/server";
import { clientIpFromHeaders, handleTrackedLinkVisit } from "@/lib/services/tracked-link-service";

export const dynamic = "force-dynamic";

/**
 * /t/[code] —— 追踪链接（匿名，middleware 只放行单段 /t/<code>）。
 * 302 + no-store：浏览器不缓存跳转，每次点开都经过这里计数。
 * 跳转目标只可能是本工作区询盘页或超管登记的 https 商家域名（见 tracked-link-service）。
 */
const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

/** 打不开时的说明。点链接的是商家的客人，多半不认识 Aivora：告诉他找发链接的商家。 */
const NOTICE: Record<Locale, Record<"gone" | "busy", { title: string; body: string }>> = {
  "en-US": {
    gone: {
      title: "This link is no longer active",
      body: "Please ask the business that shared it for a new one.",
    },
    busy: { title: "This link can't be opened right now", body: "Please try again in a minute." },
  },
  "fr-CA": {
    gone: {
      title: "Ce lien n'est plus actif",
      body: "Demandez-en un nouveau à l'entreprise qui vous l'a envoyé.",
    },
    busy: { title: "Impossible d'ouvrir ce lien pour le moment", body: "Réessayez dans une minute." },
  },
  "zh-CN": {
    gone: { title: "这个链接已经失效", body: "请向发给你链接的商家要一个新的。" },
    busy: { title: "暂时打不开这个链接", body: "请过一分钟再试。" },
  },
};

/** 一页最小的网页而不是纯文本：纯文本没有 viewport，手机上会缩成一行看不清的小字。 */
async function notice(method: "GET" | "HEAD", kind: "gone" | "busy") {
  const locale = await getServerLocale();
  const lang = LOCALE_TAG[locale].html;
  const { title, body } = NOTICE[locale][kind];
  const html = `<!doctype html>
<html lang="${lang}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<body style="margin:0;padding:20vh 24px;font:18px/1.5 system-ui,sans-serif;text-align:center">
<h1 style="margin:0 0 8px;font-size:24px;line-height:1.3">${title}</h1>
<p style="margin:0">${body}</p>
`;
  return new NextResponse(method === "HEAD" ? null : html, {
    status: kind === "gone" ? 404 : 503,
    headers: {
      ...NO_STORE,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Language": lang,
      ...(kind === "busy" ? { "Retry-After": "60" } : {}),
    },
  });
}

async function visit(req: NextRequest, params: Promise<{ code: string }>, method: "GET" | "HEAD") {
  const { code } = await params;
  try {
    const result = await handleTrackedLinkVisit({
      code,
      method,
      userAgent: req.headers.get("user-agent"),
      referer: req.headers.get("referer"),
      ip: clientIpFromHeaders(req.headers),
    });
    if (result.status === "not_found") return notice(method, "gone");
    const response = NextResponse.redirect(new URL(result.location, req.url), 302);
    for (const [key, value] of Object.entries(NO_STORE)) response.headers.set(key, value);
    return response;
  } catch (error) {
    console.error("[tracked-link] visit failed", {
      code,
      error: error instanceof Error ? error.message : String(error),
    });
    return notice(method, "busy");
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  return visit(req, params, "GET");
}

/// HEAD 是预取 / 探活：照样跳转（预览能拿到目标），但只记录不计数。
export async function HEAD(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  return visit(req, params, "HEAD");
}
