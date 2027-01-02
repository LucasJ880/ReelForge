"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { NoteField, overLimit } from "@/components/library/note-field";
import { getLibraryCopy } from "@/i18n/library-copy";
import { Flag, Loader2 } from "lucide-react";
import { useContactEmail } from "@/components/providers/contact-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import type { Locale } from "@/i18n/config";
import { useTranslation } from "@/i18n/useTranslation";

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
    open: "举报这条视频",
    title: "举报这条视频",
    hint: "选一个原因。举报会交给我们的团队，核实后可以下架这条视频；举报记录会保留。",
    reason: "原因",
    reasons: {
      QUALITY_FAILURE: "严重质量问题",
      UNSAFE_CONTENT: "不安全内容",
      IP_OR_BRAND: "侵犯版权或商标",
      PRIVACY: "隐私问题",
      MISLEADING: "会误导人",
      OTHER: "其他",
    },
    details: "说明（选填）",
    submit: "提交举报",
    submitted: "已经交给我们的团队。事情紧急的话，请直接写信到 {contact}。",
    failed: "没交上去，请再试一次。",
  },
  "en-US": {
    open: "Report this video",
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
    open: "Signaler cette vidéo",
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

/// 说明最多多少字（和接口收的一样长）
const DETAILS_MAX = 2000;

export function ReportContentButton({ briefId }: { briefId: string }) {
  const { locale } = useTranslation();
  const copy = COPY[locale];
  const unsent = getLibraryCopy(locale).video.closeUnsent;
  const contact = useContactEmail();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<(typeof REASONS)[number]>("QUALITY_FAILURE");
  const [details, setDetails] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (overLimit(details, DETAILS_MAX) > 0) return;
    setBusy(true);
    setMessage(null);
    const response = await fetch("/api/reports", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ briefId, reason, details }),
    }).catch(() => null);
    setBusy(false);
    if (response?.ok) setDetails("");
    setMessage(response?.ok ? copy.submitted.replace("{contact}", contact) : copy.failed);
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          /// 写了字还没发：Esc、点外面、点关闭都先问一句
          if (!next && details.trim()) setAsking(true);
          else setOpen(next);
        }}
      >
        <DialogTrigger render={<Button type="button" variant="ghost" size="sm" />}>
          <Flag aria-hidden />
          {copy.open}
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{copy.title}</DialogTitle>
            <DialogDescription>{copy.hint}</DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => void submit(event)} className="space-y-4">
            <label className="block space-y-2 text-body">
              <span>{copy.reason}</span>
              <NativeSelect value={reason} onChange={(event) => setReason(event.target.value as (typeof REASONS)[number])}>
                {REASONS.map((option) => (
                  <option key={option} value={option}>{copy.reasons[option]}</option>
                ))}
              </NativeSelect>
            </label>
            <NoteField label={copy.details} value={details} onChange={setDetails} max={DETAILS_MAX} rows={4} />
            {message ? <p role="status" className="text-meta text-muted-foreground">{message}</p> : null}
            <Button type="submit" busy={busy}>
              {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Flag aria-hidden />}
              {copy.submit}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={unsent.title}
        description={unsent.body}
        confirmLabel={unsent.close}
        cancelLabel={unsent.keep}
        onConfirm={() => {
          setAsking(false);
          setDetails("");
          setOpen(false);
        }}
        testId="report-close-dialog"
      />
    </>
  );
}
