import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { sameEmail } from "./account-lookup-service";
import { buildLeadDedupeKey, normalizePhoneForDedupe } from "./lead-service";

/**
 * 一个人的东西散在哪些表的哪些列里。导出和抹掉共用这一份（账号本身那一行在 account-privacy-service 里单独处理）。
 *
 * - give：他自己的内容。导出时给他，抹掉时清空。
 * - clear：内部的工作文字（提示词、方案、报错），里面夹着他写的描述。不给他，但一样要清空。
 * - show：导出时给他看，抹掉后留着。离开上面那些就认不出是谁，统计和对账要用。
 *
 * 没写进来的文字列是编号、状态、套餐名这一类，两边都不碰。tests/account-privacy.test.ts 拿数据库定义逐列核对：
 * 以后加了新的文字列，不在这里或那份名单里写明它算哪一种，测试就不过。
 */

type Model = Prisma.ModelName;
type Where<M extends Model> = NonNullable<Prisma.TypeMap["model"][M]["operations"]["findMany"]["args"]["where"]>;
type Column<M extends Model> = keyof Prisma.TypeMap["model"][M]["payload"]["scalars"] & string;

interface Columns<Name extends string> {
  give?: Name[];
  clear?: Name[];
  show?: Name[];
  /// 上面这些列里，地址只由我们的代码写、指向自己存储的那几列：删除时按它们删文件。
  /// 人能打字的列不算——谁都可以在商品描述里贴一个别人的、甚至首页视频的地址，不能照着删
  files?: Name[];
  /// 抹掉的同时归档（写上时间），列表里不再出现一条空行
  archive?: Name;
}

export interface PersonalRecord<Who> extends Columns<string> {
  model: Model;
  /// 导出文件里这一节的名字，也是脚本打印的名字；给客户看的，用英文
  label: string;
  where: (who: Who) => object | Promise<object>;
}

/** 不一定有账号的人：给商家留过询盘，或者申请过试用。 */
export interface ContactPoint {
  email: string | null;
  phone: string | null;
}

function record<Who, M extends Model>(
  model: M,
  label: string,
  where: (who: Who) => Where<M> | Promise<Where<M>>,
  columns: Columns<Column<M>>,
): PersonalRecord<Who> {
  return { model, label, where, ...columns };
}

const mine = (userId: string) => ({ userId });
const order = (createdById: string) => ({ createdById });
const inOrder = (userId: string) => ({ deliveryOrder: order(userId) });
const brief = (userId: string) => ({ contentAngle: { round: inOrder(userId) } });
const inBrief = (userId: string) => ({ videoBrief: brief(userId) });
const job = (userId: string) => ({ OR: [inBrief(userId), { batchJob: { userId } }] });
const inWorkspace = (ownerId: string) => ({ workspace: { ownerId } });
const inProductImage = (userId: string) => ({ productImageJob: { userId } });

/// 表现数据按编号指向片子或帖子，没有外键，只能先把编号查出来
async function publishedSubjects(userId: string) {
  const [jobs, posts] = await Promise.all([
    db.videoJob.findMany({ where: job(userId), select: { id: true } }),
    db.contentPost.findMany({ where: { plan: { userId } }, select: { id: true } }),
  ]);
  return { subjectId: { in: [...jobs, ...posts].map(({ id }) => id) } };
}

/// 同一条询盘：商家注销时按工作区清，访客自己来要求删除时按他留的联系方式清
const INQUIRY_COLUMNS: Columns<Column<"Lead">> = {
  give: ["name", "phone", "email", "serviceInterest", "preferredTime", "message", "selfReportedSource"],
  clear: ["dedupeKey", "meta"],
  show: ["source", "consentAt", "consentVersion"],
  archive: "archivedAt",
};

export const ACCOUNT_RECORDS: PersonalRecord<string>[] = [
  record("Workspace", "Workspace", (ownerId) => ({ ownerId }), {
    give: ["name", "publicSlug", "leadPageConfig", "businessProfile"],
  }),
  record("WorkspaceBrandPackage", "Brands", inWorkspace, {
    give: ["name", "brandName", "slogan", "cta", "contactLines", "website", "paletteJson", "fontFamily"],
    clear: ["clientProfileId", "logoSafeZoneJson", "compositionRecipeJson", "photographyStyleJson"],
  }),
  record("ProductProfile", "Products", mine, { give: ["name", "sellingPoints", "size"] }),
  record("ProductAnchor", "Product cut-outs", mine, {
    give: ["sku", "brandName", "sourceImageUrl", "cutoutUrl"],
    clear: ["maskUrl", "logoBoxJson", "failureReason"],
    files: ["sourceImageUrl", "cutoutUrl", "maskUrl"],
  }),
  record("MediaAsset", "Photos and files", (userId) => ({ OR: [{ userId }, inWorkspace(userId)] }), {
    give: ["url"],
    clear: ["sha256"],
    show: ["mimeType", "byteSize"],
    files: ["url"],
  }),
  record("Lead", "Inquiries received", inWorkspace, INQUIRY_COLUMNS),
  record("TrackedLink", "Share links", inWorkspace, {
    give: ["label", "destinationUrl"],
    show: ["code", "channel", "clickCount"],
  }),

  record("DeliveryOrder", "Orders", order, {
    give: ["title", "productInput", "clientBrief"],
    clear: ["errorMessage"],
    show: ["targetPlatform", "targetLanguage"],
  }),
  record("RawAsset", "Order files", inOrder, {
    give: ["name", "url", "notes"],
    clear: ["checksum", "tags", "metadata", "errorMessage", "qaResult"],
    files: ["url"],
  }),
  record("FootageShot", "Footage notes", (userId) => ({ rawAsset: inOrder(userId) }), {
    give: ["thumbnailUrl", "transcript"],
    clear: ["visualSummary", "tags", "usabilityNotes", "technical"],
    files: ["thumbnailUrl"],
  }),
  record("MarketResearch", "Market research", inOrder, { clear: ["structured", "summary", "debug", "errorMessage"] }),
  record("SellingPoint", "Selling points", inOrder, {
    give: ["title", "body"],
    clear: ["evidence", "localizations"],
  }),
  record("DistillationFeature", "Learnings", inOrder, { clear: ["summary", "structured"] }),
  record("LogoGeneration", "Logos", inOrder, {
    give: ["generatedUrls", "selectedUrl"],
    clear: ["prompt", "styleHint", "errorMessage"],
    files: ["generatedUrls"],
  }),
  record("WizardRenderJob", "Draft films", inOrder, {
    give: ["outputVideoUrl", "outputThumbnailUrl"],
    clear: ["timeline", "briefSnapshot", "manifestUrl", "fallbackReason", "errorMessage"],
    files: ["outputVideoUrl", "outputThumbnailUrl", "manifestUrl"],
  }),
  record("AIUsageLog", "AI calls", (userId) => ({ OR: [inOrder(userId), { actorUserId: userId }] }), {
    clear: ["inputSummary", "outputSummary", "errorMessage"],
  }),

  record("ContentAngle", "Film ideas", (userId) => ({ round: inOrder(userId) }), {
    give: ["title", "hook", "narrative"],
    clear: ["explorationTheme", "localeNotes"],
  }),
  record("ScoreReport", "Scores", (userId) => ({ round: inOrder(userId) }), { clear: ["explanation"] }),
  record("VideoBrief", "Films", brief, {
    give: ["finalVideoUrl", "brandedVideoUrl", "finalThumbnailUrl", "referenceImageUrls"],
    clear: ["tone", "persona", "directorPlan", "videoGenerationPlan", "takedownReason", "errorMessage"],
    files: ["finalVideoUrl", "brandedVideoUrl", "finalThumbnailUrl"],
  }),
  record(
    "FinalVideo",
    "Finished files",
    (userId) => ({ OR: [{ brief: brief(userId) }, { segments: { some: job(userId) } }] }),
    {
      give: ["stitchedVideoUrl", "thumbnailUrl", "subtitleFileUrl", "postProduction", "previousStitchedVideoUrl"],
      clear: ["previousPostProduction", "ffmpegError"],
      files: ["stitchedVideoUrl", "thumbnailUrl", "subtitleFileUrl", "previousStitchedVideoUrl"],
    },
  ),
  record("VideoJob", "Film parts", job, {
    clear: [
      "assignedAssets", "templateSnapshot", "promptText", "negativePrompt", "outputVideoUrl", "outputThumbUrl",
      "brandedVideoUrl", "frameQaDetail", "errorMessage", "userSafeError",
    ],
    files: ["outputVideoUrl", "outputThumbUrl", "brandedVideoUrl"],
  }),
  record("BatchJob", "Batches", mine, { give: ["productName", "imageUrls"], files: ["imageUrls"] }),
  record("VideoDispatchRequest", "Film requests", mine, { clear: ["responseBody"] }),
  record("AdEditPlan", "Edit plans", inBrief, {
    give: ["title", "outputVideoUrl", "outputThumbnailUrl"],
    clear: ["objective", "timeline", "reviewScores", "reviewSummary", "reviewerFeedback", "errorMessage"],
    files: ["outputVideoUrl", "outputThumbnailUrl"],
  }),
  record("Script", "Scripts", inBrief, { give: ["fullText", "hook", "cta"], clear: ["metadata"] }),
  record("ScenePlan", "Shots", (userId) => ({ script: inBrief(userId) }), {
    clear: ["visualIntent", "onCameraNote", "shootingGuide"],
  }),
  record("VideoPrompt", "Shot instructions", (userId) => ({ scenePlan: { script: inBrief(userId) } }), {
    clear: ["promptText", "negativePrompt", "params", "referenceImageUrl"],
    files: ["referenceImageUrl"],
  }),
  record("QAReview", "Quality checks", inBrief, {
    clear: ["aiScoreBreakdown", "aiIssues", "aiSuggestions", "reviewerComment"],
  }),
  record("PublishRecord", "Posts", inBrief, {
    give: ["externalPostId", "publishUrl", "accountLabel", "operatorNote"],
    show: ["platform", "publishedAt"],
  }),
  record("ContentPerformance", "Post results", publishedSubjects, { clear: ["externalPostId"] }),
  record("VideoFeedback", "Ratings", mine, { give: ["note"], show: ["rating", "reasons"] }),
  record("ContentReport", "Reports sent", (reporterId) => ({ reporterId }), {
    give: ["details"],
    clear: ["resolutionNote"],
    show: ["reason"],
  }),

  record("StoryboardRun", "Opening frames", mine, {
    give: ["sourcePrompt", "inputImageUrls"],
    clear: ["anchorCutoutUrls", "aiReviewSummary", "planningDegradations", "visualReference", "errorMessage"],
  }),
  record("StoryboardFrame", "Opening frame pictures", (userId) => ({ storyboardRun: { userId } }), {
    give: ["outputUrl"],
    clear: ["beat", "prompt", "inputImageUrls", "aiReview", "errorMessage"],
    files: ["outputUrl"],
  }),
  record("MachineVideoTask", "Films requested by API", mine, { give: ["prompt", "voiceoverScript"] }),
  record("ProductImageJob", "Product pictures", mine, {
    give: ["sourceImageUrl", "outputImageUrl"],
    clear: ["prompt", "brandLogoUrl", "errorMessage"],
    files: ["sourceImageUrl", "outputImageUrl"],
  }),
  record("ProductImageResult", "Product picture files", inProductImage, {
    give: ["outputImageUrl"],
    files: ["outputImageUrl"],
  }),
  record("ProductImageProviderTask", "Product picture tasks", inProductImage, { clear: ["errorMessage"] }),
  record("ProductImageProviderAttempt", "Product picture attempts", (userId) => ({ providerTask: inProductImage(userId) }), {
    clear: ["errorMessage"],
  }),
  record("DigitalHumanAdJob", "Store ads", (adminUserId) => ({ adminUserId }), {
    give: [
      "industry", "storeDescription", "sellingPoints", "cta", "brandName", "storeImageUrls", "outputVideoUrl",
      "outputThumbnailUrl",
    ],
    clear: ["storyboard", "lastError", "userSafeError"],
    files: ["storeImageUrls", "outputVideoUrl", "outputThumbnailUrl"],
  }),
  record("ContentPlan", "Weekly plans", mine, {
    give: ["sourceInput", "theme", "targetAudience", "corePainPoint"],
    clear: ["productFactsJson", "planBasis"],
  }),
  record("ContentPost", "Post drafts", (userId) => ({ plan: { userId } }), {
    give: ["copyHook", "copyBody", "copyCta", "hashtags", "renderedImageUrls"],
    clear: ["imagePrompt", "slidesJson", "renderError", "rationale"],
    files: ["renderedImageUrls"],
  }),
  record("ContentPostImageTask", "Post pictures", mine, {
    clear: ["prompt", "outputUrl", "errorMessage"],
    files: ["outputUrl"],
  }),

  record("UserUsagePeriod", "Monthly usage", mine, { show: ["periodKey", "resource", "amount"] }),
  record("AccountSetting", "Settings", mine, { show: ["locale", "filmEmailsOff"] }),
  /// 申请找回密码时的网段哈希
  record("PasswordResetToken", "Password reset links", mine, { clear: ["requestedIp"] }),
];

const nobody = { id: { in: [] as string[] } };

/// 申请表里的电话按当时的写法存着，数据库比不了，取出来按同一种写法比
async function applicants({ email, phone }: ContactPoint): Promise<Where<"PilotApplication">> {
  if (email) return { email: sameEmail(email) };
  const wanted = normalizePhoneForDedupe(phone);
  if (!wanted) return nobody;
  const rows = await db.pilotApplication.findMany({
    where: { OR: [{ phone: { not: null } }, { whatsapp: { not: null } }] },
    select: { id: true, phone: true, whatsapp: true },
  });
  const same = rows.filter((row) => [row.phone, row.whatsapp].some((value) => normalizePhoneForDedupe(value) === wanted));
  return { id: { in: same.map(({ id }) => id) } };
}

export const SENT_INQUIRIES = "Inquiries sent to businesses";

export const CONTACT_RECORDS: PersonalRecord<ContactPoint>[] = [
  record(
    "Lead",
    SENT_INQUIRIES,
    /// 留了电话的询盘，去重键就是电话（buildLeadDedupeKey）
    ({ email, phone }) => (email ? { email: sameEmail(email) } : { dedupeKey: buildLeadDedupeKey(phone, null) ?? "" }),
    INQUIRY_COLUMNS,
  ),
  record("PilotApplication", "Trial applications", applicants, {
    give: [
      "name", "company", "email", "phone", "whatsapp", "wechat", "website", "industry", "city", "monthlyLeadSpend",
      "message",
    ],
    show: ["source", "locale", "consentJson"],
    archive: "archivedAt",
  }),
  record("RealFootageDemoLead", "Demo requests", ({ email }) => (email ? { email: sameEmail(email) } : nobody), {
    give: ["name", "email", "businessType", "monthlyVolume", "painPoint"],
    archive: "hiddenAt",
  }),
];
