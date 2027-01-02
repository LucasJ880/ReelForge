"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Check, Loader2, Plus, Upload } from "lucide-react";
import { BRAND_COPY, type LogoProblem } from "@/components/brand/brand-copy";
import { UnshownText } from "@/components/brand/unshown-text";
import { useLogoTile } from "@/components/brand/use-logo-plate";
import { PicturePreview } from "@/components/finishing/picture-preview";
import { uploadFilesToAssets } from "@/components/personal/upload-assets";
import { reportSessionEnded } from "@/components/platform/session-ended";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { bringIntoView, reveal } from "@/components/ui/reveal";
import { useKeptDraft } from "@/components/ui/use-kept-draft";
import { sentences } from "@/i18n/format";
import { interpolate } from "@/i18n/translate";
import { useTranslation } from "@/i18n/useTranslation";
import { CustomerFacingError, customerErrorText, customerExceptionText } from "@/lib/api/customer-error-text";
import { PRODUCT_PHOTO_ACCEPT, productPhotoProblem, type PhotoProblem } from "@/lib/create/product-photo";
import type { ShopBrand } from "@/lib/services/workspace-brand-package-service";
import { signoffTextLimit, signoffTextProblem, type SignoffProblem } from "@/lib/video-generation/brand-signoff";
import { guessSpokenLanguage } from "@/lib/video-generation/spoken-language";
import { cn } from "@/lib/utils";

type Draft = {
  /** null = 还没存过的新品牌 */
  id: string | null;
  name: string;
  brandName: string;
  closingLine: string;
  logo: { assetId: string; url: string } | null;
  isDefault: boolean;
};

const draftOf = (brand: ShopBrand): Draft => ({
  id: brand.id,
  name: brand.name === brand.brandName ? "" : brand.name,
  brandName: brand.brandName,
  closingLine: brand.closingLine ?? "",
  logo: brand.logo && { assetId: brand.logo.assetId, url: brand.logo.url },
  isDefault: brand.isDefault,
});

const sameDraft = (a: Draft, b: Draft) =>
  a.name === b.name && a.brandName === b.brandName && a.closingLine === b.closingLine && a.logo?.assetId === b.logo?.assetId && a.isDefault === b.isDefault;

const FIELD_ID = { brand: "brand-name", cta: "brand-closing-line" } as const;
const LOGO_BUTTON_ID = "brand-logo-upload";

/** 哪一格有问题：品牌名的两种毛病都在第一格。 */
const fieldOf = (problem: SignoffProblem) => (problem === "cta_too_long" ? "cta" : "brand");

const FILE_PROBLEMS: Partial<Record<PhotoProblem, LogoProblem>> = {
  FILE_EMPTY: "empty",
  FILE_HEIC: "heic",
  FILE_TYPE_NOT_SUPPORTED: "type",
  FILE_TOO_LARGE: "tooLarge",
  FILE_DAMAGED: "unreadable",
};

/// 存的时候服务端才查得出来的毛病（要把图解开看）
const SAVE_LOGO_PROBLEMS: Record<string, LogoProblem | undefined> = { LOGO_UNREADABLE: "unreadable", LOGO_ANIMATED: "animated", LOGO_TOO_MANY_PIXELS: "tooManyPixels" };

/** 这个文件当不了 Logo 的原因，用说 Logo 的话；能传就是 null。和创作页的商品照片是同一道检查。 */
export async function logoFileProblem(file: File): Promise<LogoProblem | null> {
  const code = await productPhotoProblem(file);
  return code ? (FILE_PROBLEMS[code] ?? "type") : null;
}

type Notice = { tone: "done" | "failed"; text: string; offerNewVideo?: boolean };
/** 要先问一句的三件事：放弃修改（之后去哪个品牌 / 新品牌 / 留在原地）、移除这个品牌 */
type Question = { kind: "discard"; then: Draft } | { kind: "remove" };

/**
 * 「你的品牌」：这一页就是表单——品牌名、结尾那句话、Logo，旁边是成片最后两秒的样子，边填边变。
 * 好几个品牌（代运营）时上面多一排切换，表单里多出「列表里的名字」和「新视频用这个」。
 */
export function YourBrand({
  initialBrands,
  shopName,
  scene,
  scriptId = null,
}: {
  initialBrands: ShopBrand[];
  /** 还没存过品牌时，品牌名先填上店名 */
  shopName: string;
  /** 预览里垫在落款下面的画面：这家店最新一条做好的视频，还没有就用首页那条样片 */
  scene: { url: string; own: boolean };
  /** 从哪份脚本过来的：存好了回到它那里，不是开一张空白的新表 */
  scriptId?: string | null;
}) {
  const { locale } = useTranslation();
  const copy = BRAND_COPY[locale];
  const blank = (brands: ShopBrand[]): Draft => ({
    id: null,
    name: "",
    brandName: brands.length === 0 ? shopName : "",
    closingLine: "",
    logo: null,
    isDefault: brands.length === 0,
  });
  const [brands, setBrands] = useState(initialBrands);
  const [saved, setSaved] = useState<Draft>(() => (initialBrands[0] ? draftOf(initialBrands[0]) : blank(initialBrands)));
  const [draft, setDraft] = useState(saved);
  /// 按过一次「保存」之后才在格子下面写缺什么；字数超了不用等，边打边说
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState<"logo" | "save" | "remove" | null>(null);
  const [logoProblem, setLogoProblem] = useState<LogoProblem | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const logoTile = useLogoTile(draft.logo?.url ?? "");

  const dirty = !sameDraft(draft, saved);
  /// 换语言会把整页重开：打到一半的字回来还在；存好了就不用记了
  const forgetKept = useKeptDraft("brand", draft, (kept) => {
    if (kept.id === saved.id) setDraft(kept);
  });
  const several = brands.length > 1 || (draft.id === null && brands.length === 1);
  const problem = signoffTextProblem(draft.brandName, draft.closingLine);
  const shownProblem = problem && (checked || problem !== "brand_missing") ? problem : null;

  function open(next: Draft) {
    setSaved(next);
    setDraft(next);
    setChecked(false);
    setLogoProblem(null);
  }

  /** 换到另一个品牌、开一个新的、或者把改动撤回去：有没存的改动就先问。 */
  function leaveFor(next: Draft) {
    setNotice(null);
    if (dirty) setQuestion({ kind: "discard", then: next });
    else open(next);
  }

  function edit(patch: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setNotice(null);
  }

  async function pickLogo(file: File) {
    setLogoProblem(null);
    setNotice(null);
    setBusy("logo");
    try {
      const unusable = await logoFileProblem(file);
      if (unusable) return setLogoProblem(unusable);
      const [asset] = await uploadFilesToAssets([file], { forceRole: "logo" });
      if (!asset) return setLogoProblem("upload");
      edit({ logo: { assetId: asset.assetId ?? asset.id, url: asset.url } });
    } catch (error) {
      const code = error instanceof CustomerFacingError ? error.code : null;
      if (code === "AUTH_REQUIRED") reportSessionEnded();
      setLogoProblem((code && FILE_PROBLEMS[code]) ?? "upload");
    } finally {
      setBusy(null);
      /// 说完结果，焦点回到这颗按钮：下一步多半是再选一个文件
      reveal(LOGO_BUTTON_ID, { focus: true, block: "nearest" });
    }
  }

  /** 存、移除共用：401 请人原地重新登录，别的失败写在按钮旁边。成功时拿回整张列表。 */
  async function send(method: "PUT" | "DELETE", body: object): Promise<{ brand?: ShopBrand; brands: ShopBrand[] } | null> {
    try {
      const response = await fetch("/api/brand-packaging", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const payload = (await response.json().catch(() => null)) as { brand?: ShopBrand; brands?: ShopBrand[]; reason?: string } | null;
      if (response.ok && payload?.brands) return { brand: payload.brand, brands: payload.brands };
      if (response.status === 401) reportSessionEnded();
      const logo = SAVE_LOGO_PROBLEMS[payload?.reason ?? ""] ?? null;
      if (logo) {
        setLogoProblem(logo);
        reveal(LOGO_BUTTON_ID, { focus: true, block: "center" });
      } else setNotice({ tone: "failed", text: customerErrorText(payload, locale, copy.failed) });
    } catch (error) {
      setNotice({ tone: "failed", text: customerExceptionText(error, locale, copy.failed) });
    }
    return null;
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setChecked(true);
    setNotice(null);
    if (problem) return reveal(FIELD_ID[fieldOf(problem)], { focus: true, block: "center" });
    setBusy("save");
    const result = await send("PUT", {
      ...(draft.id ? { id: draft.id } : {}),
      name: several ? draft.name : null,
      brandName: draft.brandName,
      closingLine: draft.closingLine,
      logoAssetId: draft.logo?.assetId ?? null,
      ...(several ? { isDefault: draft.isDefault } : {}),
    });
    setBusy(null);
    if (!result?.brand) return;
    setBrands(result.brands);
    open(draftOf(result.brand));
    forgetKept();
    setNotice({ tone: "done", text: copy.saved, offerNewVideo: true });
  }

  async function remove() {
    if (!draft.id) return;
    setBusy("remove");
    const result = await send("DELETE", { id: draft.id });
    setBusy(null);
    setQuestion(null);
    if (!result) return;
    setBrands(result.brands);
    open(result.brands[0] ? draftOf(result.brands[0]) : blank(result.brands));
    setNotice({ tone: "done", text: copy.removed });
  }

  const counter = (field: "brand" | "cta", text: string) => {
    const max = signoffTextLimit(field, text);
    const count = text.trim().length;
    return (
      <span className={cn("shrink-0 text-meta tabular-nums", count > max ? "text-danger" : "text-tertiary")}>
        {interpolate(copy.count, { count, max })}
      </span>
    );
  };
  const problemNote = (field: "brand" | "cta", text: string) =>
    shownProblem && fieldOf(shownProblem) === field ? (
      <p id={`${FIELD_ID[field]}-problem`} role="alert" className="text-pretty text-meta text-danger">
        {interpolate(copy.problems[shownProblem], { n: signoffTextLimit(field, text) })}
      </p>
    ) : null;
  const invalid = (field: "brand" | "cta") =>
    shownProblem && fieldOf(shownProblem) === field ? { "aria-invalid": true, "aria-describedby": `${FIELD_ID[field]}-problem` } : {};
  /// 新视频最后两秒的样子：只画片尾落款，位置、字号、底色都和合成出来的一样。右上角 Logo 要在做视频时自己开，这里不画
  const preview = (
    <figure className="mx-auto w-52 lg:mx-0 lg:w-72">
      <PicturePreview
        endingOnly={{ width: "w-full" }}
        picture={scene.url}
        aspectRatio="9:16"
        line={null}
        spokenLanguage={guessSpokenLanguage("", locale)}
        value={{
          captionsEnabled: false,
          captionStyle: "word_by_word",
          captionPosition: "bottom",
          cornerLogo: false,
          signoffEnabled: true,
          signoffBrand: draft.brandName,
          signoffCta: draft.closingLine,
          signoffLogo: draft.logo !== null,
          aiLabel: false,
          platform: null,
        }}
        logoUrl={draft.logo?.url ?? null}
        locale={locale}
      />
      {problem === "brand_missing" || scene.own ? (
        <figcaption className="mt-1 text-pretty text-meta text-muted-foreground">{problem === "brand_missing" ? copy.previewEmpty : copy.previewOwnScene}</figcaption>
      ) : null}
    </figure>
  );

  return (
    <>
      {several ? (
        <nav aria-label={copy.brands} className="-mt-4 flex flex-wrap gap-2">
          {brands.map((brand) => (
            <button
              key={brand.id}
              type="button"
              aria-current={brand.id === draft.id ? "true" : undefined}
              onClick={() => (brand.id === draft.id ? undefined : leaveFor(draftOf(brand)))}
              className={cn(buttonVariants({ variant: "outline" }), "max-w-full")}
            >
              {brand.id === draft.id ? <Check aria-hidden /> : null}
              <span className="truncate">{brand.name}</span>
              {brand.isDefault ? <span className="text-meta font-normal text-muted-foreground">{copy.usedForNewVideos}</span> : null}
            </button>
          ))}
          {draft.id === null ? (
            <span aria-current="true" className={buttonVariants({ variant: "outline" })}>
              <Check aria-hidden />
              {draft.brandName.trim() || copy.newBrand}
            </span>
          ) : null}
        </nav>
      ) : null}

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,34rem)_auto] lg:gap-16">
        <div className="max-lg:hidden lg:order-last" data-testid="brand-preview">{preview}</div>

        <form onSubmit={save} noValidate className="x-panel min-w-0 space-y-6 p-5 sm:p-8" aria-label={copy.title} data-testid="brand-form">
          {several ? (
            <label className="block space-y-1.5">
              <span className="text-meta font-medium">{copy.listName}</span>
              <Input value={draft.name} maxLength={80} placeholder={draft.brandName} onChange={(event) => edit({ name: event.target.value })} />
            </label>
          ) : null}

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor={FIELD_ID.brand} className="text-meta font-medium">{copy.brandName}</label>
              {counter("brand", draft.brandName)}
            </div>
            <Input id={FIELD_ID.brand} value={draft.brandName} autoComplete="organization" {...invalid("brand")} onChange={(event) => edit({ brandName: event.target.value })} />
            {problemNote("brand", draft.brandName)}
            <UnshownText text={draft.brandName} locale={locale} />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor={FIELD_ID.cta} className="text-meta font-medium">{copy.closingLine}</label>
              {counter("cta", draft.closingLine)}
            </div>
            <Input
              id={FIELD_ID.cta}
              value={draft.closingLine}
              placeholder={copy.closingLineExample}
              aria-describedby={`${FIELD_ID.cta}-hint`}
              {...invalid("cta")}
              onChange={(event) => edit({ closingLine: event.target.value })}
            />
            {problemNote("cta", draft.closingLine) ?? <p id={`${FIELD_ID.cta}-hint`} className="text-meta text-muted-foreground">{copy.closingLineHint}</p>}
            <UnshownText text={draft.closingLine} locale={locale} />
          </div>

          <div role="group" aria-labelledby="brand-logo-label" className="space-y-2">
            <p id="brand-logo-label" className="text-meta font-medium">{copy.logo}</p>
            <input
              ref={fileInput}
              type="file"
              accept={PRODUCT_PHOTO_ACCEPT}
              tabIndex={-1}
              aria-hidden
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void pickLogo(file);
              }}
            />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              {draft.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={draft.logo.url} alt="" className={cn("size-18 shrink-0 rounded-(--radius-lg) border border-border object-contain p-2", logoTile)} />
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  id={LOGO_BUTTON_ID}
                  variant="outline"
                  busy={busy === "logo"}
                  aria-describedby={logoProblem ? "brand-logo-problem" : "brand-logo-hint"}
                  onClick={() => fileInput.current?.click()}
                >
                  {busy === "logo" ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : <Upload aria-hidden />}
                  {draft.logo ? copy.replaceLogo : copy.uploadLogo}
                </Button>
                {draft.logo ? (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      edit({ logo: null });
                      setLogoProblem(null);
                      reveal(LOGO_BUTTON_ID, { focus: true, block: "nearest" });
                    }}
                  >
                    {copy.removeLogo}
                  </Button>
                ) : null}
              </div>
            </div>
            {logoProblem ? (
              <p id="brand-logo-problem" role="alert" className="text-pretty text-meta text-danger">{copy.logoProblems[logoProblem]}</p>
            ) : null}
            <p id="brand-logo-hint" className="text-pretty text-meta text-muted-foreground">
              {draft.logo ? copy.logoFormats : sentences(locale, copy.logoOptional, copy.logoFormats)}
            </p>
          </div>

          {/* 手机上：三格填完，紧跟着看成片上的样子，再是保存；电脑上预览在表单旁边 */}
          <div className="lg:hidden">{preview}</div>

          {several ? (
            <label className="flex min-h-11 items-center gap-3 text-body">
              <Checkbox checked={draft.isDefault} onChange={(event) => edit({ isDefault: event.target.checked })} />
              {copy.useForNewVideos}
            </label>
          ) : null}

          <div className="border-t border-border pt-5">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" busy={busy === "save"} className="max-sm:w-full">
                {busy === "save" ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
                {copy.save}
              </Button>
              {draft.id === null && brands.length > 0 ? (
                <Button type="button" variant="ghost" className="max-sm:w-full" onClick={() => leaveFor(draftOf(brands[0]!))}>{copy.cancel}</Button>
              ) : dirty ? (
                <Button type="button" variant="ghost" className="max-sm:w-full" onClick={() => leaveFor(saved)}>{copy.discard}</Button>
              ) : null}
              {draft.id ? (
                <Button type="button" variant="ghost" className="text-muted-foreground max-sm:w-full sm:ml-auto" onClick={() => setQuestion({ kind: "remove" })}>
                  {copy.remove}
                </Button>
              ) : null}
            </div>
            {/* 这一页唯一的一处「刚才发生了什么」：存好了、移除了、没存上、Logo 正在传 */}
            <div role="status" className={notice || busy === "logo" ? "mt-4" : "sr-only"} data-testid="brand-notice">
              {busy === "logo" ? <p className="text-meta text-muted-foreground">{copy.uploading}</p> : null}
              {notice ? (
                <div ref={bringIntoView} className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <p className={cn("min-w-0 flex-1 basis-64 text-pretty", notice.tone === "failed" ? "text-danger" : "text-foreground")}>{notice.text}</p>
                  {notice.offerNewVideo ? (
                    <Link href={scriptId ? `/app/create?resume=${encodeURIComponent(scriptId)}` : "/app/create"} className={buttonVariants({ variant: "outline" })}>
                      {scriptId ? copy.backToScript : copy.newVideo}
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </form>
      </div>

      {draft.id !== null ? (
        <p className="-mt-4">
          {/* 字和上面的卡片左边对齐 */}
          <Button type="button" variant="ghost" className="-ml-(--control-padding-inline)" onClick={() => leaveFor(blank(brands))}>
            <Plus aria-hidden />
            {copy.addAnother}
          </Button>
        </p>
      ) : null}

      <ConfirmDialog
        open={question?.kind === "discard"}
        onOpenChange={(next) => (next ? undefined : setQuestion(null))}
        title={copy.discardTitle}
        description={copy.discardBody}
        confirmLabel={copy.discardConfirm}
        cancelLabel={copy.keepEditing}
        onConfirm={() => {
          if (question?.kind === "discard") open(question.then);
          setQuestion(null);
        }}
      />
      <ConfirmDialog
        open={question?.kind === "remove"}
        onOpenChange={(next) => (next ? undefined : setQuestion(null))}
        title={interpolate(copy.removeTitle, { name: saved.brandName })}
        description={copy.removeBody}
        confirmLabel={copy.removeConfirm}
        cancelLabel={copy.cancel}
        tone="danger"
        busy={busy === "remove"}
        onConfirm={() => void remove()}
      />
    </>
  );
}
