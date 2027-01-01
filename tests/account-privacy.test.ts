import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test, { type TestContext } from "node:test";

import { Prisma } from "@prisma/client";

import { readPrivacyCommand } from "../scripts/lib/privacy-cli";
import { db } from "../src/lib/db";
import { ACCOUNT_RECORDS, CONTACT_RECORDS } from "../src/lib/services/account-privacy-records";
import {
  buildExport,
  businessesToTell,
  collectPersonalData,
  erasePersonalData,
  erasureBlockers,
  type FileStore,
  findStoredFiles,
  otherHosts,
  rowsWithPersonalContent,
} from "../src/lib/services/account-privacy-service";

/**
 * 导出 / 删除一个人的数据。删了不能恢复，漏了没人会发现，所以这里锁三件事：
 * 每个文字列都归了类、每个写文件的地方删除时都找得到、删除的顺序断在哪一步都能重跑。
 */

const HOST = "offlinestore.public.blob.vercel-storage.com";
const RECORDS = [...ACCOUNT_RECORDS, ...CONTACT_RECORDS];
const MODELS = Prisma.dmmf.datamodel.models;

// ── 列 ──────────────────────────────────────────────────────

/// 编号、状态、线路、套餐这一类，在哪张表里都不含个人内容
const TECHNICAL = new Set(
  (
    "userId aspectRatio provider planId modelSnapshot resolutionSnapshot videoRouteSnapshot videoModelSnapshot " +
    "videoProviderAdapterSnapshot leaseOwner lastProviderStatus errorCode idempotencyKey requestHash externalTaskId " +
    "providerRequestKey requestKey submissionErrorClass recipeId hookType templateId brandPlacement inputAssetIds"
  ).split(" "),
);

/// 只在这张表里有的同一类列
const NOT_PERSONAL: Record<string, string> = {
  PasswordResetToken: "tokenHash",
  MediaAsset: "storageKey",
  WorkspaceBrandPackage: "productCategoryId",
  RealFootageDemoLead: "source",
  DeliveryOrder: "productCategory targetCountry targetRegionVariant",
  RawAsset: "mimeType assetRole inferredRole",
  SellingPoint: "kind",
  Round: "primarySellingPointId",
  VideoBrief: "takedownById",
  ContentReport: "targetBriefId",
  VideoFeedback: "videoBriefId",
  ProductProfile: "imageAssetIds",
  Script: "language",
  BatchJob: "imageIds tickLeaseOwner statusReason dispatchQuarantineDecision dispatchQuarantineBy",
  VideoJob:
    "batchItemKey logicalJobKey externalJobId dispatchQuarantineDecision dispatchQuarantineBy frameQaStatus replacesJobId providerPlanId",
  FinalVideo: "stitchAttemptToken",
  LogoGeneration: "model",
  ProductImageJob: "preset quality model sourceMimeType brandPackageId brandLogoAssetId",
  StoryboardRun: "purpose personAssetIds dispatchReservationKey",
  MachineVideoTask: "assetIds",
  QAReview: "aiReviewRoute",
  ScoreReport: "videoBriefId weights ranking",
  DistillationFeature: "sourceRoundId",
  AIUsageLog: "feature model creativeCardId actorUserId promptVersion",
  DigitalHumanAdJob: "deliveryOrderId avatarAssetUri voiceType voiceResourceId",
  ContentPlan: "generatedBy",
  ContentPost: "key renderRunId",
  ContentPostImageTask: "renderRunId",
  ContentPerformance: "subjectId platform",
  ProductAnchor: "cutoutProvider",
  Lead: "utmSource utmMedium utmCampaign",
  TrackedLink: "contentPostId videoJobId deliveryOrderId",
  /// externalRef 留着：同一份展位名单再导一次，也不会把他带回来
  PilotApplication: "externalRef status",
  /// 账号那一行由 erasePersonalData 单独处理：邮箱、名字、付费编号换掉，密码换成随机的
  AdminUser:
    "email hashedPassword name userType subscriptionTier stripeCustomerId stripeSubscriptionId disabledReason termsVersion",
};

/// 整张表都是全站共用的，或者只有编号、状态、计数
const NOTHING_PERSONAL = new Set([
  "PlanEntitlement", "CreativeEvidenceCard", "StyleTemplate", "AdIntelRecipe", "CapabilityProbe", "CapabilityStatus",
  "MetricsSnapshot", "UsageLog", "RateLimitBucket", "LinkClick", "ProviderBalanceSample", "MachineAssetUpload",
  "MachineVideoAutomation", "VideoJobAttempt", "VideoNotification",
]);

test("每个文字列都归了类：新加的列不写明导出 / 删除时怎么处理，这条就不过", () => {
  const unclassified: string[] = [];
  const stale: string[] = [];
  for (const { name, fields } of MODELS) {
    if (NOTHING_PERSONAL.has(name)) continue;
    const foreignKeys = new Set(fields.flatMap((field) => field.relationFromFields ?? []));
    const handled = new Set(
      RECORDS.filter(({ model }) => model === name).flatMap(({ give, clear, show }) => [give, clear, show].flatMap((list) => list ?? [])),
    );
    const notPersonal = new Set(NOT_PERSONAL[name]?.split(" "));
    for (const { name: column, type, isId } of fields) {
      if ((type !== "String" && type !== "Json") || isId || foreignKeys.has(column)) continue;
      if (!handled.has(column) && !notPersonal.has(column) && !TECHNICAL.has(column)) unclassified.push(`${name}.${column}`);
    }
    const columns = new Set(fields.map((field) => field.name));
    stale.push(...[...notPersonal].filter((column) => !columns.has(column) || handled.has(column)).map((column) => `${name}.${column}`));
  }
  assert.deepEqual(
    unclassified,
    [],
    "个人内容写进 account-privacy-records.ts（give / clear / show），编号和状态写进这份测试的名单",
  );
  assert.deepEqual(stale, [], "名单里的列已经不存在，或者两边都写了");
  const names = new Set<string>(MODELS.map(({ name }) => name));
  assert.deepEqual([...NOTHING_PERSONAL, ...Object.keys(NOT_PERSONAL)].filter((name) => !names.has(name)), []);
});

test("处理办法和数据库的定义对得上", () => {
  for (const { model, label, give = [], clear = [], show = [], files = [], archive } of RECORDS) {
    const { fields, uniqueFields } = MODELS.find(({ name }) => name === model)!;
    const field = (column: string) => fields.find(({ name }) => name === column)!;
    const erased = [...give, ...clear];
    assert.equal(new Set([...erased, ...show]).size, erased.length + show.length, `${label}：同一列写了两种处理`);
    for (const column of erased) {
      assert.match(field(column).type, /^(String|Json)$/, `${model}.${column} 不是文字，不能写成空的或 [erased]`);
    }
    assert.deepEqual(files.filter((column) => !erased.includes(column)), [], `${label}：文件删了，地址也要清`);
    if (erased.some((column) => field(column).isUnique || uniqueFields.some((group) => group.includes(column)))) {
      assert.ok(field("id")?.isId, `${label}：有不许重名的列要逐行改，得有 id`);
    }
    if (archive) assert.ok(field(archive).type === "DateTime" && !field(archive).isRequired, `${model}.${archive}`);
  }
  const labels = RECORDS.map(({ label }) => label);
  assert.equal(new Set(labels).size, labels.length, "导出文件按这个名字分节，重名会互相盖掉");
});

// ── 文件 ────────────────────────────────────────────────────

/// 谁在往存储里写东西，删除时怎么找到它
const FILE_WRITERS: Record<string, RegExp | "registered" | "address in a row" | "cannot be traced" | "not personal"> = {
  "src/app/api/upload/blob/route.ts": "registered",
  "src/app/api/upload/blob/complete/route.ts": "registered",
  "src/lib/upload/blob-xhr.ts": "registered",
  "src/lib/services/machine-asset-upload-service.ts": "registered",
  /// Logo 生成：地址全记在 LogoGeneration.generatedUrls
  "src/lib/providers/openai-image.ts": "address in a row",
  "src/lib/services/stitch-service.ts": /`final-videos\/\$\{[\w.]*finalVideoId\}\//,
  "src/lib/services/clip-archive-service.ts": /`source-clips\/\$\{[\w.]*finalVideoId\}\//,
  "src/lib/services/douyin-publish-kit-service.ts": /`douyin-kits\/\$\{[\w.]*briefId\}\/[^]*finalVideoId: `douyin-kit-\$\{[\w.]*briefId\}`/,
  "src/lib/video-generation/storyboard-service.ts": /`storyboards\/\$\{[\w.]*userId\}\//,
  /// 合成时用一次的尾卡，文件名是内容的哈希，认不出是谁的（docs/ops/privacy-requests.md 里写明）
  "src/lib/video-generation/brand-end-card-renderer.ts": "cannot be traced",
  "src/lib/video-generation/mock-clip-generator.ts": "not personal",
};

async function sourceFiles(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => path.posix.join(entry.parentPath.replaceAll(path.sep, "/"), entry.name));
}

test("每个写文件的地方，删除时都找得到它写的东西", async () => {
  const writers: string[] = [];
  for (const file of await sourceFiles("src")) {
    if (file.startsWith("src/lib/storage/")) continue;
    const source = await readFile(file, "utf8");
    if (/\b(storage|getStorageProvider\(\))\.upload(Buffer|File)\(|(?<![.\w])put\(/.test(source)) writers.push(file);
    const pattern = FILE_WRITERS[file];
    if (pattern instanceof RegExp) assert.match(source, pattern, `${file} 换了文件夹：account-privacy-service.ts 的 fileFolders 要跟着改`);
  }
  assert.deepEqual(
    writers.sort(),
    Object.keys(FILE_WRITERS).sort(),
    "多了一处往存储里写文件：地址进 files 列，或者文件夹进 fileFolders，删除客户数据时才找得到，再写进这份名单",
  );
  assert.match(await readFile("scripts/stitch-runner.ts", "utf8"), /`final-videos\/\$\{task\.finalVideoId\}\//);
});

// ── 内存里的库 ──────────────────────────────────────────────

type Row = Record<string, unknown>;
type Tables = Partial<Record<Prisma.ModelName, Row[]>>;

const NOW = new Date("2027-02-10T08:17:00Z");
const ACCOUNT = {
  id: "user-1", email: "Owner@example.com", name: "Dana", role: "CUSTOMER", subscriptionTier: "starter",
  termsAcceptedAt: NOW, termsVersion: "terms-2026-11-17", disabledAt: null, createdAt: NOW,
};

/** 每张表只放这一次该找到的行；查询条件不在这里解释。返回写操作的流水。 */
function install(t: TestContext, tables: Tables, overrides: Partial<Record<Prisma.ModelName, object>> = {}) {
  const log: Array<{ step: string; data: Row }> = [];
  const patch = (target: object, values: object) => {
    const record = target as Row;
    const originals = Object.fromEntries(Object.keys(values).map((key) => [key, record[key]]));
    Object.assign(record, values);
    t.after(() => void Object.assign(record, originals));
  };
  for (const name of MODELS.map((model) => model.name as Prisma.ModelName)) {
    const write = (step: string) => async (args: { data?: Row; update?: Row }) => {
      log.push({ step: `${step} ${name}`, data: args.data ?? args.update ?? {} });
    };
    patch((db as unknown as Record<string, object>)[`${name[0].toLowerCase()}${name.slice(1)}`], {
      findMany: async () => tables[name] ?? [],
      findUnique: async () => tables[name]?.[0] ?? null,
      update: write("update"),
      updateMany: write("updateMany"),
      upsert: write("upsert"),
      ...overrides[name],
    });
  }
  patch(db, { $transaction: async (run: (tx: typeof db) => Promise<void>) => run(db) });
  return log;
}

function memoryStore(files: string[]): FileStore & { removed: string[] } {
  const removed: string[] = [];
  return {
    host: HOST,
    removed,
    list: async (folder) => files.filter((file) => file.startsWith(folder)),
    remove: async (pathnames) => void removed.push(...pathnames),
  };
}

const missingTable = () =>
  Promise.reject(new Prisma.PrismaClientKnownRequestError("The table does not exist", { code: "P2021", clientVersion: "test" }));

// ── 找 ──────────────────────────────────────────────────────

test("只差大小写的两个账号：不猜，要操作的人用编号指明", async (t) => {
  install(t, { AdminUser: [ACCOUNT, { ...ACCOUNT, id: "user-2", email: "owner@example.com" }] });
  await assert.rejects(collectPersonalData({ email: "owner@example.com" }), /2 个账号.*user-1、user-2/);
});

test("生产上还没建的表当作没有数据；别的数据库错误照样停下，不能当成没有", async (t) => {
  install(t, { AdminUser: [ACCOUNT], Workspace: [{ id: "ws-1", name: "Maple Studio" }] }, {
    AccountSetting: { findMany: missingTable },
    ProductProfile: { findMany: missingTable },
  });
  const data = await collectPersonalData({ email: ACCOUNT.email });
  assert.deepEqual(data.tables.map(({ record }) => record.label), ["Workspace"]);

  Object.assign(db.videoJob, { findMany: async () => Promise.reject(new Error("connection closed")) });
  await assert.rejects(collectPersonalData({ email: ACCOUNT.email }), /connection closed/);
});

test("没有账号的人按电话找：写法不同算同一个号码，什么都没有就直说", async (t) => {
  const application = { id: "app-1", phone: null, whatsapp: "+1 (416) 555-0133", name: "Lee" };
  install(t, { PilotApplication: [application, { id: "app-2", phone: "416 555 0199", whatsapp: null }] });
  const wanted = CONTACT_RECORDS.find(({ model }) => model === "PilotApplication")!;
  assert.deepEqual(await wanted.where({ email: null, phone: "416.555.0133" }), { id: { in: ["app-1"] } });
  const inquiry = CONTACT_RECORDS.find(({ model }) => model === "Lead")!;
  assert.deepEqual(await inquiry.where({ email: null, phone: "+1 416-555-0133" }), { dedupeKey: "p:4165550133" });

  install(t, {});
  await assert.rejects(collectPersonalData({ phone: "416 555 0133" }), /没有找到/);
});

// ── 导出 ────────────────────────────────────────────────────

test("导出只有他自己的内容：提示词、方案、报错、密码都不在里面", async (t) => {
  const photo = `https://${HOST}/uploads/unified-input/a%20b.jpg`;
  install(t, {
    AdminUser: [{ ...ACCOUNT, hashedPassword: "hash" }],
    MediaAsset: [{ id: "asset-1", url: photo, sha256: "fingerprint", mimeType: "image/jpeg", byteSize: 9, createdAt: NOW }],
    VideoBrief: [{ id: "brief-1", status: "READY", finalVideoUrl: photo, directorPlan: { secret: "internal plan" }, estimatedCostUsd: 3 }],
    QAReview: [{ id: "qa-1", reviewerComment: "internal comment" }],
  });
  const content = buildExport(await collectPersonalData({ email: ACCOUNT.email }), NOW, HOST);
  assert.equal(content.account?.email, ACCOUNT.email);
  assert.deepEqual(content.records["Photos and files"], [
    { id: "asset-1", createdAt: NOW, url: photo, mimeType: "image/jpeg", byteSize: 9 },
  ]);
  assert.deepEqual(content.files, [photo], "同一个文件只列一次，地址原样能打开");
  assert.doesNotMatch(JSON.stringify(content), /internal|hash|fingerprint|estimatedCost|Quality checks/);
});

// ── 删除 ────────────────────────────────────────────────────

test("该拦下的都拦下：内部账号、演示账号、共用的品牌包、没做完的片子、没有存储密钥", async (t) => {
  const blockers = async (tables: Tables, host: string | null = HOST) => {
    install(t, { AdminUser: [ACCOUNT], ...tables });
    return erasureBlockers(await collectPersonalData({ userId: ACCOUNT.id }), host, NOW).join("\n");
  };
  const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 60 * 60 * 1000);
  const part = (status: string, updatedAt = NOW) => ({ id: `job-${status}`, finalVideoId: "film-1", status, updatedAt });
  const film = (status: string, updatedAt = NOW) => ({ id: "film-1", status, updatedAt });

  assert.equal(await blockers({ VideoJob: [part("SUCCEEDED")], FinalVideo: [film("READY")] }), "");
  assert.match(await blockers({ AdminUser: [{ ...ACCOUNT, role: "OPERATOR" }] }), /内部账号/);
  assert.match(await blockers({ AdminUser: [{ ...ACCOUNT, email: "demo@aivora.app" }] }), /演示账号/);
  assert.match(await blockers({ WorkspaceBrandPackage: [{ id: "brand-1", isGlobal: true }] }), /共用的品牌包/);
  assert.match(await blockers({ VideoJob: [part("RUNNING")] }), /1 段在拍/);
  assert.match(await blockers({ FinalVideo: [film("STITCHING")] }), /1 条在合成/);
  assert.match(await blockers({ VideoJob: [part("SUCCEEDED")], FinalVideo: [film("PENDING")] }), /1 条在合成/, "段都拍完了、等着合成");
  assert.equal(
    await blockers({ VideoJob: [part("QUEUED", hoursAgo(25))], FinalVideo: [film("STITCHING", hoursAgo(25))] }),
    "",
    "一天没动过的死记录不该永远挡着删除",
  );
  assert.match(await blockers({}, null), /存储密钥/);
});

test("只删确定是他的文件：别人的、公开素材、只在文字里提到的留着给人看", async (t) => {
  const at = (pathname: string) => `https://${HOST}/${pathname}`;
  install(t, {
    AdminUser: [ACCOUNT],
    FinalVideo: [{ id: "film-1", stitchedVideoUrl: at("renders/final-videos/film-1/2/film.mp4") }],
    VideoBrief: [{ id: "brief-1" }],
    MediaAsset: [{ id: "mine", url: at("uploads/a.jpg"), storageKey: "uploads/a.jpg" }],
    BatchJob: [{ id: "batch-1", imageUrls: [at("uploads/theirs.jpg"), at("renders/template-samples/sample.png")] }],
    DeliveryOrder: [{ id: "order-1", productInput: { text: `${at("renders/marketing/hero.mp4")} ${at("50%zz.png")} https://shop.example/a` } }],
  }, {
    /// 第一次是找他登记的文件，第二次是查这些文件登记在谁名下
    MediaAsset: {
      findMany: async ({ where }: { where: { storageKey?: object } }) => [
        { id: "mine", url: at("uploads/a.jpg"), storageKey: "uploads/a.jpg" },
        ...(where.storageKey ? [{ id: "theirs", storageKey: "uploads/theirs.jpg" }] : []),
      ],
    },
  });
  const store = memoryStore([
    "renders/final-videos/film-1/1/first-version.mp4",
    "renders/final-videos/film-10/1/other.mp4",
    "renders/final-videos/douyin-kit-brief-1/1/kit.mp4",
    "renders/final-videos/brand-brief-1-m5x2-branded/1/old-version.mp4",
    "renders/final-videos/brand-brief-10-m5x2-branded/1/other.mp4",
    "renders/storyboards/user-1/run/frame.png",
    "renders/storyboards/user-10/run/frame.png",
    "final-videos/film-1/1700000000000.mp4",
  ]);
  const data = await collectPersonalData({ userId: ACCOUNT.id });
  assert.deepEqual(await findStoredFiles(data, store), {
    own: [
      "final-videos/film-1/1700000000000.mp4",
      "renders/final-videos/brand-brief-1-m5x2-branded/1/old-version.mp4",
      "renders/final-videos/douyin-kit-brief-1/1/kit.mp4",
      "renders/final-videos/film-1/1/first-version.mp4",
      "renders/final-videos/film-1/2/film.mp4",
      "renders/storyboards/user-1/run/frame.png",
      "uploads/a.jpg",
    ],
    unsure: ["50%zz.png", "renders/marketing/hero.mp4", "renders/template-samples/sample.png", "uploads/theirs.jpg"],
  });
  assert.deepEqual(otherHosts(data, HOST), [["shop.example", 1]]);
});

test("顺序是锁账号 → 删文件 → 清行，邮箱最后换：行还在，文件的地址就还在", async (t) => {
  const log = install(t, {
    AdminUser: [ACCOUNT],
    WorkspaceBrandPackage: [{ id: "brand-1", name: "Default" }, { id: "brand-2", name: "Summer" }],
    DeliveryOrder: [{ id: "order-1", title: "Mug", productInput: {}, clientBrief: null, errorMessage: null }],
    UserUsagePeriod: [{ id: "usage-1", amount: 3 }],
  });
  const data = await collectPersonalData({ userId: ACCOUNT.id });
  const store = memoryStore([]);
  await erasePersonalData(data, ["uploads/a.jpg"], { ...store, remove: async (files) => void log.push({ step: "files", data: { files } }) }, NOW);

  assert.deepEqual(log.map(({ step }) => step), [
    "update AdminUser",
    "upsert AccountSetting",
    "files",
    "update WorkspaceBrandPackage",
    "update WorkspaceBrandPackage",
    "updateMany DeliveryOrder",
    "update AdminUser",
  ]);
  const [lock, cutoff, , first, second, order, last] = log.map((entry) => entry.data);
  assert.equal(lock.disabledAt, NOW);
  assert.equal(lock.disabledReason, "privacy-erasure 2027-02-10");
  assert.match(String(lock.hashedPassword), /^\$2[ab]\$/);
  assert.deepEqual(cutoff, { sessionsValidAfter: NOW });
  /// 同一个工作区的品牌包不许重名，不能都写成一样的
  assert.deepEqual([first.name, second.name], ["[erased] brand-1", "[erased] brand-2"]);
  assert.deepEqual(order, {
    title: "[erased]",
    productInput: {},
    clientBrief: Prisma.DbNull,
    errorMessage: null,
  });
  assert.deepEqual(last, {
    email: "erased-user-1@erased.invalid",
    name: null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
  });
});

test("文件删不掉就停在那里，行一个字不动，可以重跑", async (t) => {
  const log = install(t, { AdminUser: [ACCOUNT], DeliveryOrder: [{ id: "order-1", title: "Mug" }] });
  const data = await collectPersonalData({ userId: ACCOUNT.id });
  const store = { ...memoryStore([]), remove: async () => Promise.reject(new Error("storage down")) };
  await assert.rejects(erasePersonalData(data, ["uploads/a.jpg"], store, NOW), /storage down/);
  assert.deepEqual(log.map(({ step }) => step), ["update AdminUser", "upsert AccountSetting"]);
});

test("AccountSetting 还没建也能删；询盘清空并归档，还说得出要告诉哪家商家", async (t) => {
  const inquiry = { id: "lead-1", workspaceId: "ws-9", name: "Lee", email: "lee@example.com", message: "Hi", archivedAt: null };
  const log = install(t, { AdminUser: [ACCOUNT] }, { AccountSetting: { upsert: missingTable } });
  await erasePersonalData(await collectPersonalData({ userId: ACCOUNT.id }), [], memoryStore([]), NOW);
  assert.deepEqual(log.map(({ step }) => step), ["update AdminUser", "update AdminUser"]);

  const visitor = install(t, {
    Lead: [inquiry],
    Workspace: [{ name: "Maple Studio", owner: { email: "owner@maple.example" } }],
  });
  const data = await collectPersonalData({ email: "lee@example.com" });
  assert.equal(data.account, null);
  assert.deepEqual(await businessesToTell(data), [{ name: "Maple Studio", email: "owner@maple.example" }]);
  await erasePersonalData(data, [], memoryStore([]), NOW);
  assert.deepEqual(visitor.map(({ step }) => step), ["updateMany Lead"], "没有账号就不碰账号表");
  assert.equal(visitor[0].data.email, null);
  assert.equal(visitor[0].data.archivedAt, NOW);
});

test("删完再看一遍：抹掉的值不算个人内容，漏下的一行也会数出来", () => {
  const record = { model: "DeliveryOrder", label: "Orders", give: ["title", "productInput", "clientBrief"], clear: ["errorMessage"] } as const;
  const erased = { title: "[erased]", productInput: {}, clientBrief: null, errorMessage: null };
  const count = (rows: Row[]) => rowsWithPersonalContent({ record: record as never, where: {}, rows });
  assert.equal(count([erased, { ...erased, title: "[erased] order-2" }]), 0);
  assert.equal(count([erased, { ...erased, errorMessage: "could not read Dana's photo" }]), 1);
});

// ── 命令行 ──────────────────────────────────────────────────

test("脚本自己也核对确认变量，别的脚本的确认不算；人只能指定一个", () => {
  const env = (value?: string) => ({ CONFIRM_PRODUCTION_DB: value }) as unknown as NodeJS.ProcessEnv;
  const read = (argv: string[], value: string | undefined = "ops:erase-account") =>
    readPrivacyCommand("ops:erase-account", argv, env(value));

  assert.deepEqual(read(["--email", " a@example.com "]), { request: { email: "a@example.com" }, apply: false });
  assert.deepEqual(read(["--user-id", "user-1", "--apply"]), { request: { userId: "user-1" }, apply: true });
  assert.throws(() => readPrivacyCommand("ops:erase-account", ["--email", "a@example.com"], env()), /CONFIRM_PRODUCTION_DB=ops:erase-account/);
  assert.throws(() => read(["--email", "a@example.com"], "ops:export-account"), /CONFIRM_PRODUCTION_DB/);
  assert.throws(() => read([]), /要且只要给一个/);
  assert.throws(() => read(["--email", "a@example.com", "--phone", "4165550133"]), /要且只要给一个/);
  assert.throws(() => read(["--email", "a@example.com", "--force"]), /参数不对/);
});
