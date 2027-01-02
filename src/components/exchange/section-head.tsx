/**
 * 区块抬头：标题（可以带个数），一句说明写在标题下面，能按的放右边；放不下就另起一行。不加眉题。
 */
export function SectionHead({
  title,
  count,
  hint,
  action,
}: {
  title: React.ReactNode;
  count?: number;
  hint?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-border pb-3">
      <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
        <h2 className="flex items-baseline gap-2.5 text-subhead font-medium">
          {title}
          {count !== undefined ? (
            <span className="text-meta tabular-nums text-muted-foreground">{count}</span>
          ) : null}
        </h2>
        {hint ? <p className="max-w-[64ch] text-pretty text-meta text-muted-foreground">{hint}</p> : null}
      </div>
      {action}
    </div>
  );
}
