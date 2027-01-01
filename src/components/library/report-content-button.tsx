"use client";

import { useState } from "react";
import { Flag, Loader2 } from "lucide-react";
import { useContactEmail } from "@/components/providers/contact-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { Locale } from "@/i18n/config";
import { useTranslation } from "@/i18n/useTranslation";
import { cn } from "@/lib/utils";

const REASONS = ["QUALITY_FAILURE", "UNSAFE_CONTENT", "IP_OR_BRAND", "PRIVACY", "MISLEADING", "OTHER"] as const;

const COPY: Record<Locale, {
  open: string;
  title: string;
  hint: string;
  reason: string;
  reasons: Record<(typeof REASONS)[number], string>;
  details: string;
  submit: string;
  submitted: string;
  failed: string;
}> = {
  "zh-CN": {
    open: "举报内容",
    title: "举报这支视频",
    hint: "请选择原因。举报会交给我们的团队，核实后可以下架这支视频；举报记录会保留。",
    reason: "原因",
    reasons: {
      QUALITY_FAILURE: "严重质量问题",
      UNSAFE_CONTENT: "不安全内容",
      IP_OR_BRAND: "知识产权或品牌",
      PRIVACY: "隐私问题",
      MISLEADING: "误导性内容",
      OTHER: "其他",
    },
    details: "说明（可选）",
    submit: "提交举报",
    submitted: "已经交给我们的团队。事情紧急的话，请直接写信到 {contact}。",
    failed: "提交失败，请稍后再试。",
  },
  "en-US": {
    open: "Report content",
    title: "Report this video",
    hint: "Choose a reason. The report goes to our team, who can take the video down. The report itself is kept.",
    reason: "Reason",
    reasons: {
      QUALITY_FAILURE: "Something is badly wrong with it",
      UNSAFE_CONTENT: "Unsafe content",
      IP_OR_BRAND: "Copyright or someone else's brand",
      PRIVACY: "Privacy",
      MISLEADING: "Misleading",
      OTHER: "Something else",
    },
    details: "Details (optional)",
    submit: "Send report",
    submitted: "Report sent to our team. If it's urgent, write to {contact}.",
    failed: "That didn't send. Try again.",
  },
  "fr-CA": {
    open: "Signaler un contenu",
    title: "Signaler cette vidéo",
    hint: "Choisissez une raison. Le signalement est transmis à notre équipe, qui peut retirer la vidéo. Le signalement, lui, est conservé.",
    reason: "Raison",
    reasons: {
      QUALITY_FAILURE: "Problème grave dans la vidéo",
      UNSAFE_CONTENT: "Contenu dangereux",
      IP_OR_BRAND: "Droit d'auteur ou marque d'autrui",
      PRIVACY: "Vie privée",
      MISLEADING: "Contenu trompeur",
      OTHER: "Autre chose",
    },
    details: "Précisions (facultatif)",
    submit: "Envoyer le signalement",
    submitted: "Signalement transmis à notre équipe. Si c'est urgent, écrivez à {contact}.",
    failed: "Le signalement n'a pas été envoyé. Réessayez.",
  },
};

const FIELD_CLASS = "w-full rounded-(--radius-sm) border border-border bg-secondary px-3 text-body";

export function ReportContentButton({ briefId }: { briefId: string }) {
  const { locale } = useTranslation();
  const copy = COPY[locale];
  const contact = useContactEmail();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(formData: FormData) {
    setBusy(true);
    setMessage(null);
    const response = await fetch("/api/reports", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ briefId, reason: formData.get("reason"), details: formData.get("details") }),
    }).catch(() => null);
    setBusy(false);
    setMessage(response?.ok ? copy.submitted.replace("{contact}", contact) : copy.failed);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="ghost" size="sm" />}>
        <Flag aria-hidden />
        {copy.open}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.hint}</DialogDescription>
        </DialogHeader>
        <form action={(data) => void submit(data)} className="space-y-4">
          <label className="block space-y-2 text-body">
            <span>{copy.reason}</span>
            <select name="reason" required defaultValue="QUALITY_FAILURE" className={cn(FIELD_CLASS, "h-(--control-height)")}>
              {REASONS.map((reason) => (
                <option key={reason} value={reason}>{copy.reasons[reason]}</option>
              ))}
            </select>
          </label>
          <label className="block space-y-2 text-body">
            <span>{copy.details}</span>
            <textarea name="details" maxLength={2000} rows={4} className={cn(FIELD_CLASS, "py-3")} />
          </label>
          {message ? <p role="status" className="text-meta text-muted-foreground">{message}</p> : null}
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Flag aria-hidden />}
            {copy.submit}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
