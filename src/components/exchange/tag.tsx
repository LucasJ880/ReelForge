import { cn } from "@/lib/utils";

const TONES = {
  neutral: "bg-raised text-muted-foreground",
  done: "bg-raised text-success",
} as const;

/** 小标签：样片、话题、生效日期、已经做过的事。生产状态用 StatusTick。 */
export function Tag({
  tone = "neutral",
  className,
  ...props
}: { tone?: keyof typeof TONES } & React.ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-(--radius-pill) px-2.5 py-0.5 text-meta [&_svg]:size-3.5",
        TONES[tone],
        className,
      )}
      {...props}
    />
  );
}
