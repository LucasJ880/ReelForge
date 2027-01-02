import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import { generateMetadata } from "../src/app/(platform)/app/library/[id]/page";
import { getPlatformCopy } from "../src/i18n/platform-copy";
import { db } from "../src/lib/db";
import { displayWidth, firstSentence, libraryDisplayTitle, libraryHeadline, TITLE_MAX_WIDTH } from "../src/lib/library/display-title";
import { filmInProgress, installFilmDb, type Row } from "./helpers/film-db";

const nextAuthRuntime = createRequire(import.meta.url)("next-auth/next") as Row;

test("成片详情标题取第一句，过长截断；短标题原样", () => {
  assert.equal(
    libraryDisplayTitle("我们是一家卖保温杯的小店。早上出门前，女生把刚泡好的热茶倒进保温杯。"),
    "我们是一家卖保温杯的小店",
  );
  assert.equal(libraryDisplayTitle("窗帘爆款广告（15秒）· 空间焕新对比"), "窗帘爆款广告（15秒）· 空间焕新对比");
  /// 2026-12-31 起长度按占多宽算（汉字 2、字母 1，最多 44），句尾的句点不带进标题
  assert.equal(libraryDisplayTitle("Matte bottle. Keeps tea hot all day."), "Matte bottle");
  const long = "一".repeat(50);
  assert.equal(libraryDisplayTitle(long), `${"一".repeat(22)}…`);
});

test("成片详情的大标题：第一句还长就只取第一小句（商品名 / 这条片讲什么），视频才不会被挤到第二屏", () => {
  assert.equal(
    libraryHeadline("婴儿纱布口水巾，三条一包，三角巾款式，白色、姜黄、棕色三个颜色。多层纯棉纱布，柔软吸水。"),
    "婴儿纱布口水巾",
  );
  assert.equal(libraryHeadline("梦馨家纺源头工厂探厂解说：带大家从工厂大门走进去，看面料区、生产车间、包装，再到成品仓。"), "梦馨家纺源头工厂探厂解说");
  /// 本来就短的不动；第一小句太短（不到 4 个字）不取，整句截断
  assert.equal(libraryHeadline("窗帘爆款广告"), "窗帘爆款广告");
  assert.equal(libraryHeadline("我们，是一家在杭州做了二十年遮光窗帘和百叶的小店，欢迎来看看"), "我们，是一家在杭州做了二十年遮光窗帘和百叶的…");
  /// 2026-12-31：以前按 22 个字截，英文断在半个词上（「Matte bottle that keep…」）
  assert.equal(libraryHeadline("Matte bottle that keeps tea hot all day, for commuters"), "Matte bottle that keeps tea hot all day");
  /// 详情页：读数只在有失败片段时出现，整段描述折叠在视频下面
  const page = readFileSync("src/app/(platform)/app/library/[id]/page.tsx", "utf8");
  /// 存过的商品用商品名，没存过取描述的第一件事：和成品库的栏名同一个函数
  assert.match(page, /const name = libraryGroupName\(item\);/);
  /// 2027-01-02：这一页的大标题写完整的第一句、折行不截（电脑上视频在旁边，挤不到它）；截短的名字用在卡片、标签页和文件名上
  assert.match(page, /const heading = item\.product\?\.name \?\? firstSentence\(item\.title\);/);
  assert.doesNotMatch(page, /readings=/, "没有数字格");
  assert.match(page, /data-testid="library-detail-meta"/);
  assert.match(page, /data-testid="library-brief"/);
  assert.ok(page.indexOf('data-testid="library-player"') < page.indexOf('data-testid="library-brief"'), "视频在整段描述前面");
});

test("英文、法文标题：一定断在整词后面，不超过两行的宽度；缩写和数字里的点不算断句", () => {
  const descriptions = [
    "Our handmade soy candle gift box for the holidays with three scents and a card",
    "Handmade ceramic mug from a small Vancouver studio. Holds 350 ml, sits steady in the hand, dishwasher safe. For slow wee",
    "Bougie de soja artisanale à la lavande, coulée à la main à Montréal. Brûle 40 heures.",
    "Introducing: the lavender soy candle that burns for forty hours and never smokes",
    "Café mug “Élise” — made for the long Québec winter, with a lid that stays put",
  ];
  for (const text of descriptions) {
    const title = libraryHeadline(text);
    assert.ok(displayWidth(title) <= TITLE_MAX_WIDTH + 1, `${title}（${displayWidth(title)}）`);
    /// 去掉省略号之后，后面紧跟着的必须不是同一个词的剩余部分
    const kept = title.replace(/…$/u, "");
    assert.ok(text.startsWith(kept), title);
    assert.doesNotMatch(text.charAt(kept.length), /[\p{L}\p{N}]/u, `断在半个词上：${title}`);
  }
  assert.equal(firstSentence("Dr. Brown's bottle warmer. For tired parents."), "Dr. Brown's bottle warmer");
  assert.equal(firstSentence("Holds 1.5 litres of water. Keeps it cold."), "Holds 1.5 litres of water");
  /// 第一句只有一个词，不能单独当标题
  assert.equal(libraryHeadline("New! Handmade ceramic mug. Holds 350 ml."), "New! Handmade ceramic mug");
  assert.equal(libraryHeadline("新品！婴儿纱布口水巾，三条一包"), "新品！婴儿纱布口水巾，三条一包");
});

test("成片页的标签标题写这条片的名字；别人的片、不存在的片、没登录，都只说没找到", async (t) => {
  const title = "Matte bottle that keeps tea hot all day, for commuters";
  installFilmDb(t, filmInProgress({ order: { title, targetPlatform: null, productInput: null, createdAt: new Date(), updatedAt: new Date() } }, 1));
  const products = db.productProfile as unknown as Row;
  const [{ getServerSession }, { findMany }] = [nextAuthRuntime, products];
  products.findMany = async () => [];
  t.after(() => {
    nextAuthRuntime.getServerSession = getServerSession;
    products.findMany = findMany;
  });
  const titleFor = async (userId: string | null, id: string) => {
    nextAuthRuntime.getServerSession = async () => (userId ? { user: { id: userId } } : null);
    return (await generateMetadata({ params: Promise.resolve({ id }) })).title;
  };
  /// 2027-01-02：前面写这条片现在怎么样了，开着几条、等着的那条做好了，看标签页就知道
  const [state, ...rest] = String(await titleFor("owner-1", "order-1")).split(" · ");
  assert.ok(Object.values(getPlatformCopy("en-US").library.statuses).includes(state), state);
  assert.equal(rest.join(" · "), "Matte bottle that keeps tea hot all day · Aivora");
  for (const [userId, id] of [["owner-2", "order-1"], ["owner-1", "order-404"], [null, "order-1"]] as const) {
    assert.equal(await titleFor(userId, id), "Page not found · Aivora", `${userId} ${id}`);
  }
});
