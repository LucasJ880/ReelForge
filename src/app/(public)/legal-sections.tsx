import type { LegalSectionCopy } from "@/i18n/public-copy";

export const LEGAL_LINK = "text-accent underline underline-offset-4 hover:text-accent-strong";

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

export function LegalSections({ sections, contact }: { sections: LegalSectionCopy[]; contact: string }) {
  return sections.map(({ title, body }) => (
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
    </section>
  ));
}
