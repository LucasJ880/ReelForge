import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { phoneHref } from "@/lib/leads/phone";
import { PhoneText } from "./phone-text";

/** 一点就拨的按钮。「Appelez-nous · 514 555-0199, poste 12」比手机屏幕宽：要能折成两行，不把整页撑宽。 */
export function CallButton({ phone, label, size }: { phone: string; label?: string; size?: "lg" }) {
  return (
    <Button
      render={<a href={phoneHref(phone)} />}
      variant="outline"
      size={size}
      className="h-auto min-h-(--control-height) max-w-full py-2 whitespace-normal"
    >
      <Phone aria-hidden />
      <span>
        {label ? `${label} · ` : null}
        <PhoneText phone={phone} />
      </span>
    </Button>
  );
}
