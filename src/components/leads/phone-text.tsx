import { phoneParts } from "@/lib/leads/phone";

/** 放不下要折行时，分机整段换到下一行：「poste」留在上面、下面单独一个「12」，看不出是什么。 */
export function PhoneText({ phone }: { phone: string }) {
  const [number, extension] = phoneParts(phone);
  return (
    <span className="tabular-nums">
      {number}
      {extension ? (
        <>
          {" "}
          <span className="whitespace-nowrap">{extension}</span>
        </>
      ) : null}
    </span>
  );
}
