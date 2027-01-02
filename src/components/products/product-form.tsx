"use client";

import { useCallback, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { reportSessionEnded } from "@/components/platform/session-ended";
import { PRODUCT_ERROR_CODES, type ProductErrorCode, type ProductsCopy } from "@/components/products/products-copy";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { reveal } from "@/components/ui/reveal";
import { useKeptDraft } from "@/components/ui/use-kept-draft";
import { Textarea } from "@/components/ui/textarea";
import { ProductPhotoField } from "@/components/video-generation/product-photo-field";
import { useProductPhotos } from "@/components/video-generation/use-product-photos";
import type { Locale } from "@/i18n/config";
import { interpolate } from "@/i18n/translate";
import { customerErrorText } from "@/lib/api/customer-error-text";
import { PRODUCT_NAME_MAX, PRODUCT_SELLING_POINTS_MAX, type ProductProfileView } from "@/lib/contracts/product-profile";
import { productPhotoAsset } from "@/lib/create/product-photo";
import { PRODUCT_SIZE_MAX } from "@/lib/create/product-size";
import { cn } from "@/lib/utils";

type ApiResult<T> = { ok: true; data: T } | { ok: false; code: string | null };

/** 商品接口的一次写：登录失效时请人原地重新登录（表单还开着，字都在），其余失败带着错误码回来。 */
export async function sendProduct<T>(url: string, method: "POST" | "PATCH", body: unknown): Promise<ApiResult<T>> {
  try {
    const response = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const payload = (await response.json().catch(() => null)) as ({ ok: true } & T) | { ok: false; code?: string } | null;
    if (response.ok && payload?.ok) return { ok: true, data: payload };
    if (response.status === 401) reportSessionEnded();
    return { ok: false, code: (payload && !payload.ok && payload.code) || (response.status === 401 ? "AUTH_REQUIRED" : null) };
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

/** 错误码 → 这一页的话；这一页没有的用全站那张表。 */
export function productErrorText(copy: ProductsCopy, locale: Locale, code: string | null): string {
  return PRODUCT_ERROR_CODES.includes(code as ProductErrorCode) ? copy.errors[code as ProductErrorCode] : customerErrorText({ code }, locale, copy.saveFailed);
}

const FIELD = { name: "product-name", what: "product-what", size: "product-size" } as const;
const LIMIT = { name: PRODUCT_NAME_MAX, what: PRODUCT_SELLING_POINTS_MAX, size: PRODUCT_SIZE_MAX } as const;

/** 现在还存不了的格子，照表单从上到下的顺序：照片、名字、三格里超长的。 */
export function productFormProblems(draft: { name: string; what: string; size: string; photos: number; uploading: boolean }): Array<"photos" | "uploading" | keyof typeof FIELD> {
  const problems = [
    draft.photos === 0 && !draft.uploading && ("photos" as const),
    draft.uploading && ("uploading" as const),
    (!draft.name.trim() || draft.name.trim().length > LIMIT.name) && ("name" as const),
    draft.what.trim().length > LIMIT.what && ("what" as const),
    draft.size.trim().length > LIMIT.size && ("size" as const),
  ];
  return problems.filter((problem) => problem !== false);
}

/**
 * 新建 / 编辑一件商品：照片、名字、是什么、大小。手机上是一整屏的纸（DialogContent sheet），标题和按钮不跟着滚。
 * 缺什么写在那一格下面，光标带过去；打过的字不剪、不丢——超长了说超了多少，关之前先问。
 */
export function ProductForm({
  copy,
  locale,
  product,
  onClose,
  onSaved,
  onArchive,
}: {
  copy: ProductsCopy;
  locale: Locale;
  product: ProductProfileView | null;
  onClose: () => void;
  onSaved: () => void;
  /** 编辑时才有：归档这件商品（由外面确认、去做） */
  onArchive: (() => void) | null;
}) {
  const [name, setName] = useState(product?.name ?? "");
  const [what, setWhat] = useState(product?.sellingPoints ?? "");
  const [size, setSize] = useState(product?.size ?? "");
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const photos = useProductPhotos(
    (product?.images ?? []).map((image, index) => productPhotoAsset({ ...image, id: image.assetId }, index)),
    useCallback(() => setFailure(null), []),
  );
  /// 最后在填的那一格：问完「要不要关掉」，光标回到这里
  const lastField = useRef<HTMLElement | null>(null);

  const photoIds = photos.assets.map((asset) => asset.assetId ?? asset.id);
  const problems = productFormProblems({ name, what, size, photos: photoIds.length, uploading: photos.uploading });
  const unsaved =
    photos.uploading
    || name !== (product?.name ?? "")
    || what !== (product?.sellingPoints ?? "")
    || size !== (product?.size ?? "")
    || photoIds.join() !== (product?.images ?? []).map((image) => image.assetId).join();

  /// 换语言会把整页重开：这件商品上打到一半的字回来还在（照片传好了就在素材里，不用记）
  const forgetKept = useKeptDraft(`product:${product?.id ?? "new"}`, { name, what, size }, (kept) => {
    setName(kept.name);
    setWhat(kept.what);
    setSize(kept.size);
  });
  function leave() {
    forgetKept();
    onClose();
  }
  /// 手指蹭到窗口外面、按了取消：填过东西的先问一句
  function close() {
    if (unsaved) setLeaving(true);
    else leave();
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setChecked(true);
    setFailure(null);
    const [first] = problems;
    if (first === "photos") return reveal("create-add-photos", { focus: true, block: "center" });
    if (first === "uploading") return;
    if (first) return reveal(FIELD[first], { focus: true, block: "center" });
    setSaving(true);
    const body = { name: name.trim(), sellingPoints: what.trim(), size: size.trim(), imageAssetIds: photoIds };
    const result = product
      ? await sendProduct(`/api/products/${encodeURIComponent(product.id)}`, "PATCH", body)
      : await sendProduct("/api/products", "POST", body);
    setSaving(false);
    if (result.ok) {
      forgetKept();
      onSaved();
    } else setFailure(productErrorText(copy, locale, result.code));
  }

  const field = (key: keyof typeof FIELD, label: string, value: string) => {
    const over = value.trim().length - LIMIT[key];
    const problem = over > 0 ? interpolate(copy.tooLong, { n: over }) : key === "name" && checked && !value.trim() ? copy.nameMissing : null;
    const nearEnd = over > -Math.max(10, LIMIT[key] * 0.1);
    return {
      head: (
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={FIELD[key]} className="text-meta font-medium">{label}</label>
          {nearEnd ? <span className={cn("text-meta tabular-nums", over > 0 ? "text-danger" : "text-tertiary")}>{value.trim().length} / {LIMIT[key]}</span> : null}
        </div>
      ),
      input: {
        id: FIELD[key],
        value,
        "aria-invalid": problem ? true : undefined,
        "aria-describedby": problem ? `${FIELD[key]}-problem` : undefined,
      },
      problem: problem ? <p id={`${FIELD[key]}-problem`} role="alert" className="text-pretty text-meta text-danger">{problem}</p> : null,
    };
  };
  const nameField = field("name", copy.name, name);
  const whatField = field("what", copy.what, what);
  const sizeField = field("size", copy.size, size);

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !saving) close();
      }}
    >
      <DialogContent
        sheet
        className="sm:max-w-xl"
        data-testid="product-form"
        onFocus={(event) => {
          /// 叠在上面的确认框里的焦点也会冒到这里：不是这个窗口里的不记
          if (!leaving && event.currentTarget.contains(event.target)) lastField.current = event.target;
        }}
      >
        <form onSubmit={save} noValidate className="contents">
          <DialogHeader>
            <DialogTitle>{product ? copy.formEdit : copy.formNew}</DialogTitle>
          </DialogHeader>
          <div className="space-y-6">
            <ProductPhotoField photos={photos} locale={locale} disabled={saving} missing={checked && problems[0] === "photos"} lostPhotos={0} />
            <div className="space-y-1.5">
              {nameField.head}
              <Input {...nameField.input} placeholder={copy.nameExample} onChange={(event) => setName(event.target.value)} />
              {nameField.problem}
            </div>
            <div className="space-y-1.5">
              {whatField.head}
              <Textarea {...whatField.input} rows={3} placeholder={copy.whatExample} onChange={(event) => setWhat(event.target.value)} />
              {whatField.problem}
            </div>
            <div className="space-y-1.5">
              {sizeField.head}
              <Input {...sizeField.input} placeholder={copy.sizeExample} aria-describedby={sizeField.input["aria-describedby"] ?? `${FIELD.size}-hint`} onChange={(event) => setSize(event.target.value)} />
              {sizeField.problem ?? <p id={`${FIELD.size}-hint`} className="text-pretty text-meta text-muted-foreground">{copy.sizeHint}</p>}
            </div>
            {failure || (checked && photos.uploading) ? (
              <p role="alert" className="text-pretty text-meta text-danger">{failure ?? copy.photosPending}</p>
            ) : null}
          </div>
          <DialogFooter>
            {onArchive ? (
              <Button type="button" variant="ghost" className="text-muted-foreground sm:mr-auto" disabled={saving} onClick={onArchive}>{copy.archive}</Button>
            ) : null}
            <Button type="button" variant="ghost" disabled={saving} onClick={close}>{copy.cancel}</Button>
            <Button type="submit" busy={saving} data-testid="product-save">
              {saving ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : null}
              {copy.save}
            </Button>
          </DialogFooter>
        </form>
        <ConfirmDialog
          open={leaving}
          onOpenChange={setLeaving}
          testId="product-unsaved"
          title={copy.leaveTitle}
          description={copy.leaveBody}
          confirmLabel={copy.leaveConfirm}
          cancelLabel={copy.leaveKeep}
          tone="danger"
          returnFocus={() => lastField.current}
          onConfirm={leave}
        />
      </DialogContent>
    </Dialog>
  );
}
