import designTokens from "../../../editorial-design-tokens.generated.json";
import { LOCALE_TAG, type Locale } from "@/i18n/config";

/**
 * 全站邮件共用的一张版：墙色的底，一张白纸，墨色的字，最多一颗按钮，页脚小字。
 *  - 没有图片：标识就是一行字，不加载图片的邮箱里也完整。
 *  - 宽 320 到 600 都排得下：最宽 560，窄了只收内边距。表格都是固定布局、长串可以在任何地方折行：
 *    客人留言里贴一条商品链接，自动布局的表格会被它撑到一千多像素宽，手机上整封信要横着拖。
 *  - 收件人用深色模式时换一套深色（支持 prefers-color-scheme 的邮箱）；不支持的按浅色显示，自己反色的也还读得出。
 *  - 一封信一种语言，<html lang> 和网站用同一套标记（LOCALE_TAG）。
 * 调用方各自另写一份纯文本，两份说的是同一回事。
 */
export interface EmailParts {
  /** 这封信用哪种界面语言写的 */
  locale: Locale;
  heading: string;
  paragraphs: string[];
  /** 一行一项的明细（询盘、申请）：标签在上，值在下 */
  rows?: Array<[label: string, value: string]>;
  action?: { label: string; url: string };
  /** 按钮下面的话 */
  after?: string[];
  footer: Array<string | { label: string; url: string }>;
}

/** 写给商家的每封信最后一行：这是谁写来的。发给我们自己团队的提醒不带。HTML 和纯文本用同一句。 */
export const EMAIL_SENDER_LINE: Record<Locale, string> = {
  "en-US": "Aivora makes video ads from product photos. Designed and developed in Canada.",
  "fr-CA": "Aivora transforme des photos de produits en publicités vidéo. Conçu et développé au Canada.",
  "zh-CN": "Aivora 用商品照片做视频广告，在加拿大设计开发。",
};

const color = designTokens.colors;
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,'PingFang SC','Microsoft YaHei',sans-serif";

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** 正文里的换行照样换行（客人的留言是分行写的） */
const lines = (value: string) => escapeHtml(value).replace(/\n/g, "<br>");
/// word-break 是各家邮箱都认的那个；overflow-wrap:anywhere 认的少一些，两个都写
const WRAP = "word-break:break-word;overflow-wrap:anywhere";

export function emailHtml(parts: EmailParts): string {
  const paragraph = (text: string, tone: "ink" | "soft" = "ink") =>
    `<p class="${tone}" style="margin:0 0 16px;color:${tone === "ink" ? color.mediaMailInk : color.mediaMailSoft}">${lines(text)}</p>`;
  const rows = parts.rows?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;table-layout:fixed">${parts.rows
        .map(
          ([label, value]) =>
            `<tr><td class="line" style="padding:10px 0;border-top:1px solid ${color.mediaMailLine}"><div class="soft" style="font-size:13px;color:${color.mediaMailSoft}">${escapeHtml(label)}</div><div class="ink" style="color:${color.mediaMailInk};${WRAP}">${lines(value)}</div></td></tr>`,
        )
        .join("")}</table>`
    : "";
  const action = parts.action
    ? `<p style="margin:24px 0"><a class="button" href="${escapeHtml(parts.action.url)}" style="display:inline-block;padding:13px 24px;border-radius:999px;background:${color.mediaMailInk};color:${color.mediaMailPaper};font-weight:600;text-decoration:none">${escapeHtml(parts.action.label)}</a></p>`
    : "";
  const footer = parts.footer
    .map((item) =>
      typeof item === "string"
        ? escapeHtml(item)
        : `<a class="soft" href="${escapeHtml(item.url)}" style="color:${color.mediaMailSoft};text-decoration:underline">${escapeHtml(item.label)}</a>`,
    )
    .join("<br>");
  return [
    "<!doctype html>",
    `<html lang="${LOCALE_TAG[parts.locale].html}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(parts.heading)}</title>`,
    "<style>",
    ":root{color-scheme:light dark}",
    `@media (prefers-color-scheme:dark){.wall{background:${color.mediaMailNightWall}!important}.sheet{background:${color.mediaMailNightPaper}!important;border-color:${color.mediaMailNightLine}!important}.line{border-color:${color.mediaMailNightLine}!important}.ink{color:${color.mediaMailNightInk}!important}.soft{color:${color.mediaMailNightSoft}!important}.button{background:${color.mediaMailNightInk}!important;color:${color.mediaMailNightWall}!important}}`,
    "@media (max-width:480px){.edge{padding:16px 12px!important}.sheet{padding:24px 20px!important}}",
    "</style></head>",
    `<body class="wall" style="margin:0;padding:0;background:${color.mediaMailWall}">`,
    `<table role="presentation" class="wall" width="100%" cellpadding="0" cellspacing="0" style="background:${color.mediaMailWall}"><tr><td class="edge" align="center" style="padding:32px 16px">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;table-layout:fixed;font-family:${FONT};font-size:16px;line-height:1.55;text-align:left">`,
    `<tr><td class="ink" style="padding:0 4px 16px;font-size:18px;font-weight:600;letter-spacing:-0.01em;color:${color.mediaMailInk}">Aivora</td></tr>`,
    `<tr><td class="sheet" style="padding:32px;border:1px solid ${color.mediaMailLine};border-radius:16px;background:${color.mediaMailPaper};${WRAP}">`,
    `<h1 class="ink" style="margin:0 0 16px;font-size:22px;line-height:1.3;font-weight:600;color:${color.mediaMailInk}">${escapeHtml(parts.heading)}</h1>`,
    ...parts.paragraphs.map((text) => paragraph(text)),
    rows,
    action,
    ...(parts.after ?? []).map((text) => paragraph(text, "soft")),
    "</td></tr>",
    `<tr><td class="soft" style="padding:16px 4px 0;font-size:13px;line-height:1.6;color:${color.mediaMailSoft};${WRAP}">${footer}</td></tr>`,
    "</table></td></tr></table></body></html>",
  ]
    .filter(Boolean)
    .join("\n");
}
