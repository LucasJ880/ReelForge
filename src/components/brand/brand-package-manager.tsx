"use client";

import Image from "next/image";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, LockKeyhole, PackagePlus, Pencil, Upload } from "lucide-react";
import { BrandLogo } from "@/components/brand/brand-logo";
import { EmptyState } from "@/components/exchange/empty-state";
import { SectionHead } from "@/components/exchange/section-head";
import { LogoGeneratorDialog } from "@/components/wizard/logo-generator-dialog";
import { uploadFilesToAssets } from "@/components/personal/upload-assets";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { reveal } from "@/components/ui/reveal";
import { Textarea } from "@/components/ui/textarea";
import type { WorkspaceBrandPackageView } from "@/lib/services/workspace-brand-package-service";
import type { Locale } from "@/i18n/config";
import { useTranslation } from "@/i18n/useTranslation";
import { customerErrorText, customerExceptionText } from "@/lib/api/customer-error-text";
import { SignoffPreview, type SignoffPreviewCopy } from "@/components/brand/signoff-preview";
import { useLogoTile } from "@/components/brand/use-logo-plate";
import { cn } from "@/lib/utils";

interface BrandPackageCopy {
  global: string;
  workspace: string;
  globalHint: string;
  workspaceHint: string;
  add: string;
  edit: string;
  readonly: string;
  default: string;
  empty: string;
  /** 编辑表单给读屏念的名字 */
  formLabel: string;
  packageName: string;
  brandName: string;
  slogan: string;
  cta: string;
  contactLines: string;
  website: string;
  logo: string;
  /** 只存档的那张图：和成片上的「片尾落款」（end card / carte de fin）不是一回事，英文、法文要叫得不一样 */
  closingImage: string;
  fieldsUsage: string;
  preview: SignoffPreviewCopy;
  useByDefault: string;
  upload: string;
  uploadFailed: string;
  save: string;
  cancel: string;
  problems: Record<DraftProblem, string>;
  saved: string;
  failed: string;
}

/** 存不了的原因，各对应表单里的一栏 */
type DraftProblem = "brandName" | "contactLines" | "logo";

const COPY: Record<Locale, BrandPackageCopy> = {
  "en-US": {
    global: "Ready-made brand packages",
    workspace: "Your brand packages",
    globalHint: "Prepared by Aivora for you to use. Only Aivora can change them.",
    workspaceHint: "Your logo, your brand name and what you want people to do next, all in one place.",
    add: "New brand package",
    edit: "Edit",
    readonly: "Read only",
    default: "Default",
    empty: "No brand package yet. Save your first one, and your videos can carry your logo and your name.",
    formLabel: "Brand package details",
    packageName: "Package name (optional)",
    brandName: "Brand name",
    slogan: "Slogan",
    cta: "What to do next",
    contactLines: "Contact details (one per line, up to 3)",
    website: "Website",
    logo: "Logo",
    closingImage: "Closing image (optional)",
    fieldsUsage:
      "Your videos can show the brand name, the “What to do next” line and the logo: tick the end card or the corner logo when you create a video. The slogan, contact details, website and closing image are only kept here for now.",
    preview: {
      title: "End card preview",
      hint: "A sketch of the last two seconds. To use it, tick the end card when you create a video.",
      scene: "The last shot of your video",
      empty: "Enter a brand name to see the end card here.",
      tooLong: {
        brand: "This name is too long for the end card, so only the beginning shows here. It can have up to {n} characters.",
        cta: "The “What to do next” line is too long for the end card, so only the beginning shows here. It can have up to {n} characters.",
      },
    },
    useByDefault: "Use this package by default",
    upload: "Upload",
    uploadFailed: "The image didn't upload. Try again.",
    save: "Save brand package",
    cancel: "Cancel",
    problems: {
      brandName: "Enter your brand name.",
      contactLines: "There is room for 3 lines. Remove the extra ones.",
      logo: "Upload your logo.",
    },
    saved: "Brand package saved.",
    failed: "That didn't save. Try again.",
  },
  "fr-CA": {
    global: "Trousses de marque prêtes à l'emploi",
    workspace: "Vos trousses de marque",
    globalHint: "Préparées par Aivora pour vous. Seule l'équipe d'Aivora peut les modifier.",
    workspaceHint: "Votre logo, le nom de votre marque et votre phrase de fin, réunis au même endroit.",
    add: "Nouvelle trousse de marque",
    edit: "Modifier",
    readonly: "Lecture seule",
    default: "Par défaut",
    empty: "Aucune trousse de marque pour l'instant. Enregistrez-en une, et vos vidéos pourront afficher votre logo et votre nom.",
    formLabel: "Contenu de la trousse de marque",
    packageName: "Nom de la trousse (facultatif)",
    brandName: "Nom de la marque",
    slogan: "Slogan",
    cta: "Phrase de fin",
    contactLines: "Coordonnées (une par ligne, 3 au maximum)",
    website: "Site Web",
    logo: "Logo",
    closingImage: "Image de fin (facultatif)",
    fieldsUsage:
      "Vos vidéos peuvent afficher le nom de la marque, la phrase de fin et le logo\u00a0: cochez la carte de fin ou le logo en coin au moment de créer une vidéo. Pour l'instant, le slogan, les coordonnées, le site Web et l'image de fin sont simplement conservés ici.",
    preview: {
      title: "Aperçu de la carte de fin",
      hint: "Un croquis des deux dernières secondes. Pour avoir cette carte, cochez «\u00a0Carte de fin\u00a0» au moment de créer une vidéo.",
      scene: "Le dernier plan de votre vidéo",
      empty: "Entrez le nom de la marque pour voir la carte de fin ici.",
      tooLong: {
        brand: "Ce nom est trop long pour la carte de fin\u00a0: seul le début s'affiche ici. Il peut avoir jusqu'à {n}\u00a0caractères.",
        cta: "La phrase de fin est trop longue pour la carte\u00a0: seul le début s'affiche ici. Elle peut avoir jusqu'à {n}\u00a0caractères.",
      },
    },
    useByDefault: "Utiliser cette trousse par défaut",
    upload: "Téléverser",
    uploadFailed: "L'image n'a pas été téléversée. Réessayez.",
    save: "Enregistrer la trousse",
    cancel: "Annuler",
    problems: {
      brandName: "Entrez le nom de votre marque.",
      contactLines: "Il y a de la place pour 3\u00a0lignes. Retirez celles de trop.",
      logo: "Téléversez votre logo.",
    },
    saved: "Votre trousse de marque est enregistrée.",
    failed: "L'enregistrement n'a pas fonctionné. Réessayez.",
  },
  "zh-CN": {
    global: "全局品牌包",
    workspace: "工作区品牌包",
    globalHint: "平台维护的可复用预设，可以直接用于视频，但仅 Aivora 运营可编辑。",
    workspaceHint: "Logo、行动指引和联系方式都存在这里。",
    add: "新建品牌包",
    edit: "编辑",
    readonly: "只读",
    default: "默认",
    empty: "还没有品牌包。先存一个，做视频时就能带上你的 Logo 和品牌名。",
    formLabel: "品牌包内容",
    packageName: "品牌包名称（可不填）",
    brandName: "品牌名称",
    slogan: "品牌口号",
    cta: "行动指引",
    contactLines: "联系方式（每行一项，最多 3 行）",
    website: "网站",
    logo: "Logo",
    closingImage: "尾卡（可选）",
    fieldsUsage:
      "会出现在视频里的是品牌名、行动指引和 Logo：做视频时勾上「片尾落款」或「右上角 Logo」才带上。口号、联系方式、网站和尾卡目前只存档。",
    preview: {
      title: "片尾落款预览",
      hint: "成片最后两秒的示意。做视频时勾上「片尾落款」才会带上。",
      scene: "片子的最后一个镜头",
      empty: "填了品牌名，这里就能看到落款的样子。",
      tooLong: {
        brand: "品牌名太长，片尾落款放不下，这里只画了开头几个字。最多 {n} 个字。",
        cta: "行动指引太长，片尾落款放不下，这里只画了开头几个字。最多 {n} 个字。",
      },
    },
    useByDefault: "默认用这个品牌包",
    upload: "上传",
    uploadFailed: "图片没传上去，请再试一次。",
    save: "保存品牌包",
    cancel: "取消",
    problems: {
      brandName: "请填写品牌名称。",
      contactLines: "最多放 3 行，请删掉多出来的。",
      logo: "请上传 Logo。",
    },
    saved: "品牌包已保存。",
    failed: "品牌包保存失败。",
  },
};

type Draft = {
  id?: string;
  name: string;
  brandName: string;
  slogan: string;
  cta: string;
  contactLines: string;
  website: string;
  logoAssetId: string;
  logoUrl: string;
  endCardAssetId: string;
  endCardUrl: string;
  isDefault: boolean;
};

const CONTACT_LINES_MAX = 3;

function contactLinesOf(draft: Pick<Draft, "contactLines">): string[] {
  return draft.contactLines.split("\n").map((line) => line.trim()).filter(Boolean);
}

/** 现在还存不了的几栏，照表单从上到下的顺序。 */
export function draftProblems(draft: Pick<Draft, "brandName" | "contactLines" | "logoAssetId">): DraftProblem[] {
  const problems: Array<DraftProblem | false> = [
    !draft.brandName.trim() && "brandName",
    contactLinesOf(draft).length > CONTACT_LINES_MAX && "contactLines",
    !draft.logoAssetId && "logo",
  ];
  return problems.filter((problem) => problem !== false);
}

const FIELD_ID: Record<DraftProblem, string> = {
  brandName: "brand-package-brand-name",
  contactLines: "brand-package-contact-lines",
  logo: "brand-package-logo",
};

const EMPTY_DRAFT: Draft = {
  name: "",
  brandName: "",
  slogan: "",
  cta: "",
  contactLines: "",
  website: "",
  logoAssetId: "",
  logoUrl: "",
  endCardAssetId: "",
  endCardUrl: "",
  isDefault: false,
};

/**
 * 页头的主行动「新建品牌包」与下方的编辑表单之间的一根线（1025 · B2.4）：
 * 品牌页只有一枚实心主钮，放在行情头；表单打开时它退成描边，表单里的「保存」接过实心。
 */
type DraftChannel = {
  /** 每点一次「新建」加一，表单据此打开一份空白草稿。 */
  newRequest: number;
  requestNew: () => void;
  draftOpen: boolean;
  setDraftOpen: (open: boolean) => void;
};

const BrandPackageDraftContext = createContext<DraftChannel | null>(null);

export function BrandPackageDraftProvider({ children }: { children: React.ReactNode }) {
  const [newRequest, setNewRequest] = useState(0);
  const [draftOpen, setDraftOpen] = useState(false);
  const requestNew = useCallback(() => setNewRequest((value) => value + 1), []);
  const value = useMemo(
    () => ({ newRequest, requestNew, draftOpen, setDraftOpen }),
    [draftOpen, newRequest, requestNew],
  );
  return <BrandPackageDraftContext.Provider value={value}>{children}</BrandPackageDraftContext.Provider>;
}

export function NewBrandPackageButton({ label }: { label: string }) {
  const channel = useContext(BrandPackageDraftContext);
  return (
    <Button
      type="button"
      variant={channel?.draftOpen ? "outline" : "default"}
      disabled={!channel}
      onClick={() => channel?.requestNew()}
      data-testid="brand-package-new"
    >
      <PackagePlus aria-hidden />
      {label}
    </Button>
  );
}

export function BrandPackageManager({
  initialPackages,
  logoProjectId,
}: {
  initialPackages: WorkspaceBrandPackageView[];
  /// 有值才给「AI 生成 Logo」：页面只给自己人传（接口不让客户用）
  logoProjectId: string | null;
}) {
  const { locale } = useTranslation();
  const copy = COPY[locale];
  const [packages, setPackages] = useState(initialPackages);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<"logo" | "end-card" | "save" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /// 点过一次「保存」之后，才在各栏下面写缺什么；填上了就自己消失
  const [checked, setChecked] = useState(false);
  const channel = useContext(BrandPackageDraftContext);
  const formRef = useRef<HTMLElement | null>(null);
  const handledRequest = useRef(channel?.newRequest ?? 0);
  const draftOpen = draft !== null;
  const logoTile = useLogoTile(draft?.logoUrl ?? "");
  const newRequest = channel?.newRequest ?? 0;
  const setChannelDraftOpen = channel?.setDraftOpen;

  /// 页头「新建品牌包」→ 打开一份空白草稿
  useEffect(() => {
    if (newRequest === handledRequest.current) return;
    handledRequest.current = newRequest;
    setMessage(null);
    setChecked(false);
    setDraft({ ...EMPTY_DRAFT });
  }, [newRequest]);

  /// 表单开合同步给页头主钮；打开时滚到表单
  useEffect(() => {
    setChannelDraftOpen?.(draftOpen);
    if (draftOpen) formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [draftOpen, setChannelDraftOpen]);

  function startNew() {
    setMessage(null);
    setChecked(false);
    setDraft({ ...EMPTY_DRAFT });
  }
  const globalPackages = useMemo(
    () => packages.filter((item) => item.scope === "global"),
    [packages],
  );
  const workspacePackages = useMemo(
    () => packages.filter((item) => item.scope === "workspace"),
    [packages],
  );

  function editPackage(item: WorkspaceBrandPackageView) {
    if (!item.canEdit) return;
    setMessage(null);
    setChecked(false);
    setDraft({
      id: item.id,
      name: item.name,
      brandName: item.brandName,
      slogan: item.slogan ?? "",
      cta: item.cta ?? "",
      contactLines: item.contactLines.join("\n"),
      website: item.website ?? "",
      logoAssetId: item.logoAsset.id,
      logoUrl: item.logoAsset.url,
      endCardAssetId: item.endCardAsset?.id ?? "",
      endCardUrl: item.endCardAsset?.url ?? "",
      isDefault: item.isDefault,
    });
  }

  async function uploadOwnedAsset(file: File, target: "logo" | "end-card") {
    setBusy(target);
    setMessage(null);
    try {
      const [asset] = await uploadFilesToAssets([file], {
        forceRole: target === "logo" ? "logo" : "outro_clip",
        skipAiClassification: true,
      });
      if (!asset) return setMessage(copy.uploadFailed);
      setDraft((current) =>
        current
          ? {
              ...current,
              ...(target === "logo"
                ? { logoAssetId: asset.assetId ?? asset.id, logoUrl: asset.url }
                : {
                    endCardAssetId: asset.assetId ?? asset.id,
                    endCardUrl: asset.url,
                  }),
            }
          : current,
      );
    } catch (error) {
      setMessage(customerExceptionText(error, locale, copy.uploadFailed));
    } finally {
      setBusy(null);
    }
  }

  async function acceptGeneratedLogo(url: string) {
    setBusy("logo");
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error("generated logo download failed");
      const blob = await response.blob();
      const file = new File([blob], "generated-logo.png", {
        type: blob.type || "image/png",
      });
      await uploadOwnedAsset(file, "logo");
    } catch (error) {
      setMessage(customerExceptionText(error, locale, copy.uploadFailed));
      setBusy(null);
    }
  }

  async function save() {
    if (!draft) return;
    setChecked(true);
    const [first] = draftProblems(draft);
    if (first) {
      setMessage(null);
      reveal(FIELD_ID[first], { focus: true, block: "center" });
      return;
    }
    setBusy("save");
    setMessage(null);
    try {
      const response = await fetch("/api/brand-packaging", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: draft.id,
          /// 没给品牌包起名字就用品牌名
          name: draft.name.trim() || draft.brandName.trim().slice(0, 80),
          brandName: draft.brandName.trim(),
          slogan: draft.slogan.trim() || null,
          cta: draft.cta.trim() || null,
          contactLines: contactLinesOf(draft),
          website: draft.website.trim() || null,
          logoAssetId: draft.logoAssetId,
          endCardAssetId: draft.endCardAssetId || null,
          isDefault: draft.isDefault,
        }),
      });
      const payload = (await response.json().catch(() => null)) as { brandPackage?: WorkspaceBrandPackageView } | null;
      if (!response.ok || !payload?.brandPackage) return setMessage(customerErrorText(payload, locale, copy.failed));
      const saved = payload.brandPackage;
      setPackages((current) => {
        /// 存成默认时，服务端已经把工作区里别的默认取消了：页面上也要跟着去掉，不然会同时显示两个「默认」
        const others = current
          .filter((item) => item.id !== saved.id)
          .map((item) => (saved.isDefault && item.scope === "workspace" && item.isDefault ? { ...item, isDefault: false } : item));
        return saved.isDefault ? [saved, ...others] : [...others, saved];
      });
      setDraft(null);
      setMessage(copy.saved);
    } catch (error) {
      setMessage(customerExceptionText(error, locale, copy.failed));
    } finally {
      setBusy(null);
    }
  }

  /// 品牌名、联系方式、Logo 这三栏：缺什么就写在那一栏下面
  const problems = checked && draft ? draftProblems(draft) : [];
  const problemField = (field: DraftProblem) => ({
    id: FIELD_ID[field],
    "aria-invalid": problems.includes(field),
    "aria-describedby": problems.includes(field) ? `${FIELD_ID[field]}-problem` : undefined,
  });
  const problemNote = (field: DraftProblem) =>
    problems.includes(field) ? (
      <span id={`${FIELD_ID[field]}-problem`} role="alert" className="block text-pretty text-meta text-danger">{copy.problems[field]}</span>
    ) : null;

  return (
    <div className="min-w-0 space-y-10">
      <PackageSection
        id="workspace-brand-packages"
        title={copy.workspace}
        description={copy.workspaceHint}
        packages={workspacePackages}
        empty={
          <EmptyState
            compact
            body={copy.empty}
            action={draft ? null : { label: copy.add, onClick: startNew, icon: <PackagePlus aria-hidden /> }}
          />
        }
        readonlyLabel={copy.readonly}
        defaultLabel={copy.default}
        editLabel={copy.edit}
        onEdit={editPackage}
      />

      {draft ? (
        <section ref={formRef} className="x-panel scroll-mt-28 p-5" aria-label={copy.formLabel}>
          {/* 左边填、右边看：品牌名 / 行动指引 / Logo 一改，片尾落款的示意帧跟着变 */}
          <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label={copy.packageName}>
              <Input value={draft.name} maxLength={80} placeholder={draft.brandName} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
            </Field>
            <Field label={copy.brandName}>
              <Input {...problemField("brandName")} value={draft.brandName} maxLength={120} onChange={(event) => setDraft({ ...draft, brandName: event.target.value })} />
              {problemNote("brandName")}
            </Field>
            <Field label={copy.slogan}>
              <Input value={draft.slogan} maxLength={160} onChange={(event) => setDraft({ ...draft, slogan: event.target.value })} />
            </Field>
            <Field label={copy.cta}>
              <Input value={draft.cta} maxLength={160} onChange={(event) => setDraft({ ...draft, cta: event.target.value })} />
            </Field>
            <Field label={copy.contactLines}>
              <Textarea {...problemField("contactLines")} rows={3} value={draft.contactLines} onChange={(event) => setDraft({ ...draft, contactLines: event.target.value })} />
              {problemNote("contactLines")}
            </Field>
            <Field label={copy.website}>
              <Input value={draft.website} maxLength={160} onChange={(event) => setDraft({ ...draft, website: event.target.value })} />
            </Field>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            <AssetPicker
              label={copy.logo}
              url={draft.logoUrl}
              tile={logoTile}
              busy={busy === "logo"}
              uploadLabel={copy.upload}
              onFile={(file) => void uploadOwnedAsset(file, "logo")}
              input={problemField("logo")}
              problem={problemNote("logo")}
            >
              {logoProjectId ? (
                <LogoGeneratorDialog
                  projectId={logoProjectId}
                  defaultBusinessName={draft.brandName}
                  onSelected={(url) => void acceptGeneratedLogo(url)}
                  disabled={busy !== null}
                />
              ) : null}
            </AssetPicker>
            <AssetPicker
              label={copy.closingImage}
              url={draft.endCardUrl}
              busy={busy === "end-card"}
              uploadLabel={copy.upload}
              onFile={(file) => void uploadOwnedAsset(file, "end-card")}
            />
          </div>

          {/* 如实说明哪些会进视频：口号、联系方式、网站、尾卡目前只存档 */}
          <p className="mt-4 text-pretty text-meta text-tertiary" data-testid="brand-fields-usage">{copy.fieldsUsage}</p>
          </div>
          <SignoffPreview brandName={draft.brandName} cta={draft.cta} logoUrl={draft.logoUrl} copy={copy.preview} />
          </div>

          <label className="mt-5 flex items-center gap-2 text-body">
            <input
              type="checkbox"
              checked={draft.isDefault}
              onChange={(event) => setDraft({ ...draft, isDefault: event.target.checked })}
            />
            {copy.useByDefault}
          </label>
          {message ? <p role="status" className="mt-4 text-meta text-muted-foreground">{message}</p> : null}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setDraft(null)} disabled={busy !== null}>{copy.cancel}</Button>
            <Button type="button" onClick={() => void save()} busy={busy !== null}>
              {busy === "save" ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
              {copy.save}
            </Button>
          </div>
        </section>
      ) : message ? <p role="status" className="text-meta text-muted-foreground">{message}</p> : null}

      {/* 平台没发布全局预设时整块不出现：空着的一栏只是在向商家解释一个他用不到的概念 */}
      {globalPackages.length > 0 ? (
        <PackageSection
          id="global-brand-packages"
          title={copy.global}
          description={copy.globalHint}
          packages={globalPackages}
          readonlyLabel={copy.readonly}
          defaultLabel={copy.default}
          editLabel={copy.edit}
          onEdit={editPackage}
        />
      ) : null}
    </div>
  );
}

/** 品牌页的一块：SectionHead（标题 + 计数 + 一句说明）+ 卡片网格或统一空态。 */
function PackageSection({
  id,
  title,
  description,
  packages,
  empty,
  readonlyLabel,
  defaultLabel,
  editLabel,
  onEdit,
}: {
  id: string;
  title: string;
  description: string;
  packages: WorkspaceBrandPackageView[];
  /** 一个都没有时摆什么；不会空着的那一块不用给 */
  empty?: React.ReactNode;
  readonlyLabel: string;
  defaultLabel: string;
  editLabel: string;
  onEdit: (item: WorkspaceBrandPackageView) => void;
}) {
  return (
    <section className="min-w-0 space-y-4" aria-labelledby={id}>
      <SectionHead title={<span id={id}>{title}</span>} count={packages.length} hint={description} />
      {packages.length === 0 ? (
        empty
      ) : (
        <PackageCards
          packages={packages}
          readonlyLabel={readonlyLabel}
          defaultLabel={defaultLabel}
          editLabel={editLabel}
          onEdit={onEdit}
        />
      )}
    </section>
  );
}

function PackageCards({
  packages,
  readonlyLabel,
  defaultLabel,
  editLabel,
  onEdit,
}: {
  packages: WorkspaceBrandPackageView[];
  readonlyLabel: string;
  defaultLabel: string;
  editLabel: string;
  onEdit: (item: WorkspaceBrandPackageView) => void;
}) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {packages.map((item) => (
        <article key={item.id} className="x-panel min-w-0 p-4">
          <div className="flex items-start gap-3">
            <BrandLogo
              src={item.logoAsset.url}
              brandName={item.brandName}
              className="size-14 shrink-0 rounded-(--radius-md) border border-border"
              imageClassName="p-1.5"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="truncate text-subhead font-medium">{item.name}</h3>
                {item.isDefault ? <Badge variant="secondary">{defaultLabel}</Badge> : null}
              </div>
              <p className="mt-1 truncate text-meta text-muted-foreground">{item.brandName}</p>
            </div>
          </div>
          {item.slogan ? <p className="mt-4 line-clamp-2 text-body">{item.slogan}</p> : null}
          {item.cta ? <p className="mt-2 text-meta text-muted-foreground">{item.cta}</p> : null}
          <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
            {item.scope === "global" ? (
              <span className="inline-flex items-center gap-1 text-meta text-muted-foreground"><LockKeyhole className="size-3.5" aria-hidden />{readonlyLabel}</span>
            ) : <span />}
            {item.canEdit ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => onEdit(item)}>
                <Pencil aria-hidden />{editLabel}
              </Button>
            ) : null}
          </div>
        </article>
      ))}
    </div>
  );
}

function AssetPicker({
  label,
  url,
  tile = "bg-(--brand-tile)",
  busy,
  uploadLabel,
  onFile,
  input,
  problem = null,
  children,
}: {
  label: string;
  url: string;
  /** 图底下的颜色；尾卡图是整张的，用缺省 */
  tile?: string;
  busy: boolean;
  uploadLabel: string;
  onFile: (file: File) => void;
  /** 选文件那个输入框上的 id、错误态 */
  input?: React.ComponentProps<"input">;
  /** 缺这张图时写在下面的那句 */
  problem?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="x-well rounded-(--radius-md) p-3">
      <p className="text-meta font-medium">{label}</p>
      <div className="mt-3 flex min-w-0 items-center gap-3">
        <div className={cn("relative size-16 shrink-0 overflow-hidden rounded-(--radius-md) border border-border", tile)}>
          {url ? <Image src={url} alt="" fill unoptimized className="object-contain p-1.5" /> : null}
        </div>
        <div className="min-w-0 space-y-2">
          {/* 真正的选文件框藏在里面：键盘走到它时，焦点环画在看得见的这颗按钮上 */}
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-(--radius-md) border border-border bg-card px-3 py-2 text-meta font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring">
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Upload className="size-4" aria-hidden />}
            {uploadLabel}
            <input {...input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) onFile(file); event.currentTarget.value = ""; }} />
          </label>
          {children}
          {problem}
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-1.5">
      <span className="text-meta font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
