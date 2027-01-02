import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { type TestContext } from "node:test";
import { db } from "../src/lib/db";
import { DEFAULT_LOCALE, LOCALES } from "../src/i18n/config";
import { getPlatformCopy } from "../src/i18n/platform-copy";
import { SHOWCASE_TITLES } from "../src/i18n/showcase-titles";
import { SHOWCASE_SAMPLES, type ShowcaseSample } from "../src/lib/config/showcase-allowlist";
import { TITLE_MAX_WIDTH, displayWidth, firstSentence } from "../src/lib/library/display-title";
import {
  __test__ as showcaseInternals,
  resolveShowcaseFor,
  showcaseAllowlist,
} from "../src/lib/services/showcase-library";
import {
  getUnifiedLibraryItem,
  loadLibraryWall,
  showcaseOrderWhere,
} from "../src/lib/services/unified-library-service";

/**
 * 2026-10-25 审计 A10：样片账号名下全部已完成内容默认注入每个账号的成品库（混着非 SunnyShutter 测试片）。
 * 改成白名单：默认空 ⇒ 什么都不注入；只认样片账号自己名下、已成片的点名条目；标「样片」只读、不计读数；
 * LIBRARY_SHOWCASE=off 仍然关闭。
 */

function patch(t: TestContext, target: Record<string, unknown>, key: string, fn: unknown) {
  const original = target[key];
  target[key] = fn;
  t.after(() => {
    target[key] = original;
  });
}

function withShowcaseEnv(t: TestContext, value: string | undefined) {
  const previous = process.env.LIBRARY_SHOWCASE;
  if (value === undefined) delete process.env.LIBRARY_SHOWCASE;
  else process.env.LIBRARY_SHOWCASE = value;
  showcaseInternals.resetShowcaseUserIdCache();
  t.after(() => {
    if (previous === undefined) delete process.env.LIBRARY_SHOWCASE;
    else process.env.LIBRARY_SHOWCASE = previous;
    showcaseInternals.resetShowcaseUserIdCache();
  });
}

function stubShowcaseOwner(t: TestContext, ownerId: string | null) {
  const anyDb = db as unknown as Record<string, Record<string, unknown>>;
  const calls: unknown[] = [];
  patch(t, anyDb.adminUser, "findUnique", async (args: unknown) => {
    calls.push(args);
    return ownerId ? { id: ownerId } : null;
  });
  return calls;
}

const SAMPLES: ShowcaseSample[] = [
  { kind: "final_video", id: " fv-1 " },
  { kind: "final_video", id: "fv-1" },
  { kind: "order", id: "order-legacy" },
  { kind: "batch_video", id: "job-7" },
  { kind: "content_post", id: "post-3" },
  { kind: "content_post", id: "   " },
];

test("出厂白名单是一份合法的列表（默认空，由创始人会话按生产数据填）", () => {
  assert.ok(Array.isArray(SHOWCASE_SAMPLES));
  for (const sample of SHOWCASE_SAMPLES) {
    assert.ok(["final_video", "order", "batch_video", "content_post"].includes(sample.kind), sample.kind);
    assert.ok(sample.id.trim().length > 0, "id 不能为空");
  }
});

test("白名单为空：什么都不注入，连样片账号都不查", async (t) => {
  withShowcaseEnv(t, undefined);
  const lookups = stubShowcaseOwner(t, "showcase-owner");
  assert.equal(await resolveShowcaseFor("viewer-1", []), null);
  assert.equal(lookups.length, 0);
});

test("LIBRARY_SHOWCASE=off 仍然一键关闭，即使白名单有内容", async (t) => {
  withShowcaseEnv(t, "off");
  const lookups = stubShowcaseOwner(t, "showcase-owner");
  assert.equal(await resolveShowcaseFor("viewer-1", SAMPLES), null);
  assert.equal(lookups.length, 0);
});

test("白名单有内容：按来源拆开、去空白去重；样片账号本人不看自己的样片", async (t) => {
  withShowcaseEnv(t, undefined);
  stubShowcaseOwner(t, "showcase-owner");
  assert.deepEqual(await resolveShowcaseFor("viewer-1", SAMPLES), {
    ownerId: "showcase-owner",
    allow: {
      finalVideoIds: ["fv-1"],
      orderIds: ["order-legacy"],
      batchVideoJobIds: ["job-7"],
      contentPostIds: ["post-3"],
    },
  });
  assert.equal(await resolveShowcaseFor("showcase-owner", SAMPLES), null);
});

test("只查样片账号名下被点名的单条：订单 id 或成片 FinalVideo id", () => {
  const allow = showcaseAllowlist(SAMPLES);
  assert.deepEqual(showcaseOrderWhere("showcase-owner", allow), {
    createdById: "showcase-owner",
    productCategory: "unified_input",
    OR: [
      { id: { in: ["order-legacy"] } },
      { rounds: { some: { angles: { some: { videoBrief: { is: { finalVideoId: { in: ["fv-1"] } } } } } } } },
    ],
  });
  assert.equal(showcaseOrderWhere("showcase-owner", showcaseAllowlist([{ kind: "batch_video", id: "job-7" }])), null);
});

function stubLibrarySources(t: TestContext, rows: { orders?: unknown[]; jobs?: unknown[]; posts?: unknown[] } = {}) {
  const anyDb = db as unknown as Record<string, Record<string, unknown>>;
  const wheres = { orders: [] as unknown[], jobs: [] as unknown[], posts: [] as unknown[] };
  patch(t, anyDb.deliveryOrder, "findMany", async (args: { where: unknown }) => {
    wheres.orders.push(args.where);
    return (args.where as { createdById?: string }).createdById === "showcase-owner" ? rows.orders ?? [] : [];
  });
  patch(t, anyDb.videoJob, "findMany", async (args: { where: unknown }) => {
    wheres.jobs.push(args.where);
    return JSON.stringify(args.where).includes("showcase-owner") ? rows.jobs ?? [] : [];
  });
  patch(t, anyDb.contentPost, "findMany", async (args: { where: unknown }) => {
    wheres.posts.push(args.where);
    return JSON.stringify(args.where).includes("showcase-owner") ? rows.posts ?? [] : [];
  });
  /// 2026-12-31：归栏要认存好的商品，只查各自账号名下的
  patch(t, anyDb.productProfile, "findMany", async () => []);
  /// 2027-01-02：墙上还要知道哪几条点过「满意」、「全部看过了」是哪一刻：都只问访问者自己的
  patch(t, anyDb.videoFeedback, "findMany", async (args: { where: { userId: string; rating: string } }) => {
    assert.deepEqual(args.where, { userId: "viewer-1", rating: "up" });
    return [];
  });
  patch(t, anyDb.workspace, "findUnique", async (args: { where: { ownerId: string } }) => {
    assert.equal(args.where.ownerId, "viewer-1");
    return { failuresAckedAt: null };
  });
  return wheres;
}

test("成品库：白名单为空时只查访问者本人，不碰样片账号", async (t) => {
  withShowcaseEnv(t, undefined);
  const lookups = stubShowcaseOwner(t, "showcase-owner");
  const wheres = stubLibrarySources(t);
  const result = await loadLibraryWall("viewer-1", { showcaseSamples: [] });
  assert.deepEqual(result.rows, []);
  assert.equal(lookups.length, 0);
  assert.equal(wheres.orders.length, 1);
  assert.doesNotMatch(JSON.stringify([wheres.orders, wheres.jobs, wheres.posts]), /showcase-owner/);
});

function batchJob(id: string, status: "SUCCEEDED" | "RUNNING") {
  return {
    id,
    batchIndex: 0,
    status,
    lastProgress: status === "SUCCEEDED" ? 100 : 40,
    outputVideoUrl: status === "SUCCEEDED" ? `https://cdn.example.test/${id}.mp4` : null,
    outputThumbUrl: null,
    brandedVideoUrl: null,
    templateSnapshot: null,
    updatedAt: new Date("2026-10-20T00:00:00.000Z"),
    batchJob: { id: "batch-1", productName: "Sunny Shutter", template: { nameZh: "整扇开合", name: "Shutter" } },
  };
}

test("成品库：白名单有内容时只查被点名的 id，注入的行标样片、只留已成片", async (t) => {
  withShowcaseEnv(t, undefined);
  stubShowcaseOwner(t, "showcase-owner");
  const wheres = stubLibrarySources(t, { jobs: [batchJob("job-7", "SUCCEEDED"), batchJob("job-8", "RUNNING")] });
  const result = await loadLibraryWall("viewer-1", { showcaseSamples: SAMPLES });

  assert.deepEqual(wheres.jobs.at(-1), { id: { in: ["job-7"] }, batchJob: { userId: "showcase-owner" } });
  assert.deepEqual(wheres.posts.at(-1), { id: { in: ["post-3"] }, plan: { userId: "showcase-owner" } });
  assert.deepEqual(result.rows.map((row) => [row.id, row.isShowcase, row.status]), [["batch-job-7", true, "ready"]]);
});

/** 样片账号名下做好的一单；标题是当初存进库的中文。 */
function sampleOrder(id: string) {
  const at = new Date("2026-07-20T10:00:00.000Z");
  const finalVideo = { status: "READY", stitchedVideoUrl: `https://cdn.example.test/${id}.mp4`, segmentCount: 1, segments: [] };
  const videoJobs = [{ id: `${id}-job`, status: "SUCCEEDED", lastProgress: 100, submittedAt: at, finishedAt: at }];
  return {
    id,
    title: "窗帘爆款广告 · 成果前置",
    createdAt: at,
    updatedAt: at,
    productInput: { rawPrompt: "窗帘" },
    rounds: [{ angles: [{ videoBrief: { id: `${id}-brief`, status: "READY", createdAt: at, aspectRatio: "9:16", finalVideo, videoJobs, storyboardRuns: [] } }] }],
  };
}

test("每条样片三种语言都有名字：放得下、不重名（重名会并进同一栏）、英文法文里没有汉字", () => {
  const names = SHOWCASE_SAMPLES.filter((sample) => sample.kind === "order").map((sample) => SHOWCASE_TITLES[sample.id]);
  for (const locale of LOCALES) {
    for (const name of names) {
      assert.ok(name?.[locale]?.trim(), `${locale} 缺样片名`);
      assert.ok(displayWidth(name[locale]) <= TITLE_MAX_WIDTH, name[locale]);
      if (locale !== "zh-CN") assert.doesNotMatch(name[locale], /\p{Script=Han}/u);
    }
    assert.equal(new Set(names.map((name) => firstSentence(name[locale]))).size, names.length, `${locale} 有重名`);
  }
});

test("样片的名字跟着界面语言走：列表和片子的页面都是；没起名的照库里的标题", async (t) => {
  withShowcaseEnv(t, undefined);
  stubShowcaseOwner(t, "showcase-owner");
  const named = SHOWCASE_SAMPLES[0].id;
  const samples: ShowcaseSample[] = [{ kind: "order", id: named }, { kind: "order", id: "order-unnamed" }];
  const orders = [sampleOrder(named), sampleOrder("order-unnamed")];
  stubLibrarySources(t, { orders });
  for (const locale of LOCALES) {
    const { rows } = await loadLibraryWall("viewer-1", { locale, showcaseSamples: samples });
    assert.deepEqual(rows.map((row) => row.title), [SHOWCASE_TITLES[named][locale], "窗帘爆款广告 · 成果前置"]);
  }

  patch(t, db.deliveryOrder as unknown as Record<string, unknown>, "findFirst", async ({ where }: { where: { id: string; createdById: string } }) =>
    where.createdById === "showcase-owner" ? orders.find((order) => order.id === where.id) ?? null : null);
  assert.equal((await getUnifiedLibraryItem("viewer-1", named, samples))?.title, SHOWCASE_TITLES[named][DEFAULT_LOCALE]);
  assert.equal((await getUnifiedLibraryItem("viewer-1", "order-unnamed", samples))?.title, "窗帘爆款广告 · 成果前置");
});

test("详情页：白名单为空时样片账号的订单一律 404（不再按账号放行）", async (t) => {
  withShowcaseEnv(t, undefined);
  const lookups = stubShowcaseOwner(t, "showcase-owner");
  const anyDb = db as unknown as Record<string, Record<string, unknown>>;
  const finds: unknown[] = [];
  patch(t, anyDb.deliveryOrder, "findFirst", async (args: { where: unknown }) => {
    finds.push(args.where);
    return null;
  });
  assert.equal(await getUnifiedLibraryItem("viewer-1", "order-of-showcase", []), null);
  assert.equal(finds.length, 1, "只查了访问者自己的订单");
  assert.equal(lookups.length, 0);
});

test("接线：样片标注写明不计入读数", async () => {
  assert.match(getPlatformCopy("zh-CN").library.showcaseBadge, /^样片$/);
  assert.match(getPlatformCopy("zh-CN").library.showcaseHint, /不算在你的成品里/);
  assert.match(getPlatformCopy("en-US").library.showcaseHint, /it doesn’t count toward your videos/);
  assert.match(getPlatformCopy("fr-CA").library.showcaseHint, /à regarder seulement, sans compter dans vos chiffres/);
  /// 样片是关联方的，三种语言都要写明关系，不能让人以为是客户的片子
  const affiliate = { "en-US": /our affiliate SunnyShutter/, "fr-CA": /SunnyShutter, une entreprise qui nous est affiliée/, "zh-CN": /关联公司 SunnyShutter/ };
  for (const locale of LOCALES) assert.match(getPlatformCopy(locale).library.showcaseHint, affiliate[locale]);
  /// 2027-01-02：成品库不再有数字格和它的口径那句话；样片在墙上每一格自己写着「样片」，筛选条里的商品、语言也不数它
  const page = await readFile("src/app/(platform)/app/library/page.tsx", "utf8");
  assert.match(page, /const own = wall\.rows\.filter\(\(row\) => !row\.isShowcase\);/);
  assert.match(page, /sample: row\.isShowcase,/);
});
