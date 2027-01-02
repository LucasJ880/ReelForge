import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { localizedPath, publicHref, type PublicAddress, type PublicPage } from "@/i18n/public-address";
import { PUBLIC_PAGE_COPY, type LegalPageCopy, type LegalSectionCopy } from "@/i18n/public-copy";

const LEGAL_LINK = "text-accent underline underline-offset-4 hover:text-accent-strong";

/** 一行一段；连着的「- 」行合成一份清单。 */
function toBlocks(body: string): Array<string | string[]> {
  const blocks: Array<string | string[]> = [];
  for (const line of body.split("\n")) {
    const last = blocks.at(-1);
    if (!line.startsWith("- ")) blocks.push(line);
    else if (Array.isArray(last)) last.push(line.slice(2));
    else blocks.push([line.slice(2)]);
  }
  return blocks;
}

/** {contact} 换成联系邮箱的链接，[文字](网址) 换成普通链接。 */
function withLinks(text: string, contact: string): React.ReactNode[] {
  return text
    .replaceAll("{contact}", `[${contact}](mailto:${contact})`)
    .split(/(\[[^\]]+\]\([^)]+\))/)
    .map((part, index) => {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
      return link ? (
        <a key={index} href={link[2]} className={LEGAL_LINK}>
          {link[1]}
        </a>
      ) : (
        part
      );
    });
}

/**
 * 英文、中文的条款和隐私政策顶上的那一行：法文版在哪里（注册页有自己的一行，字一样，见 auth-copy 的 frenchVersion）。
 * 面向魁北克的条款，法文版要让人一眼找得到；这一行本身就用法文写，哪种界面语言下都一样。
 */
function FrenchLegalLinks({ className }: { className?: string }) {
  const french = PUBLIC_PAGE_COPY["fr-CA"];
  return (
    <p lang="fr-CA" className={className}>
      Version française&nbsp;:{" "}
      <Link href={localizedPath("fr-CA", "/terms")} className={LEGAL_LINK}>
        {french.terms.title}
      </Link>
      {" · "}
      <Link href={localizedPath("fr-CA", "/privacy")} className={LEGAL_LINK}>
        {french.privacy.title}
      </Link>
    </p>
  );
}

/**
 * 条款和隐私政策共用的一页：标题、生效日期、几句话的摘要（一张白纸，只说正文里有的事），然后是正文。
 * 正文一行大约 64 个字符。
 */
export function LegalPage({
  locale,
  address,
  copy,
  sections,
  contact,
  contactNote,
  other,
}: {
  locale: Locale;
  address: PublicAddress | null;
  copy: LegalPageCopy;
  sections: LegalSectionCopy[];
  contact: string;
  /** 联系邮箱旁边要多说的一句（邮箱还挂在关联公司域名上的时候），写在最后一节下面 */
  contactNote: string | null;
  /** 页尾指向另一份文件的链接 */
  other: { page: PublicPage; label: string };
}) {
  return (
    <article className="mx-auto max-w-[44rem] px-5 pt-6 pb-20 text-body leading-relaxed sm:pt-12">
      {locale === "fr-CA" ? null : <FrenchLegalLinks className="mb-8 text-meta text-muted-foreground" />}
      <header className="space-y-3">
        <h1 className="x-display">{copy.title}</h1>
        <p className="text-meta text-muted-foreground">{copy.versionLabel}</p>
        <p className="max-w-[58ch] text-muted-foreground text-pretty">{copy.intro}</p>
      </header>

      <section className="x-panel mt-8 p-5 sm:p-8" aria-labelledby="legal-summary">
        <h2 id="legal-summary" className="font-heading text-subhead font-semibold">
          {copy.summaryTitle}
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 marker:text-muted-foreground">
          {copy.summary.map((item) => (
            <li key={item}>{withLinks(item, contact)}</li>
          ))}
        </ul>
      </section>

      <div className="mt-12 max-w-[58ch] space-y-10 text-pretty">
        {sections.map(({ title, body }, position) => (
          <section key={title} className="space-y-3">
            <h2 className="font-heading text-title leading-snug font-semibold">{title}</h2>
            {toBlocks(body).map((block, index) =>
              typeof block === "string" ? (
                <p key={index}>{withLinks(block, contact)}</p>
              ) : (
                <ul key={index} className="list-disc space-y-2 pl-5 marker:text-muted-foreground">
                  {block.map((item) => (
                    <li key={item}>{withLinks(item, contact)}</li>
                  ))}
                </ul>
              ),
            )}
            {contactNote && position === sections.length - 1 ? <p className="text-muted-foreground">{contactNote}</p> : null}
          </section>
        ))}
      </div>

      <nav className="mt-12 flex flex-wrap gap-x-6 border-t border-border pt-4">
        <Link href={publicHref(address, other.page)} className={`flex min-h-11 items-center ${LEGAL_LINK}`}>
          {other.label}
        </Link>
        <Link href="/login" className={`flex min-h-11 items-center ${LEGAL_LINK}`}>
          {copy.signInLink}
        </Link>
      </nav>
    </article>
  );
}
