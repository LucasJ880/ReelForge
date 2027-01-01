# Aivora

Aivora turns a few product photos and one sentence into a 15 or 30 second video ad.
The merchant reads the script and picks the opening frame before the film is made.
Designed and developed in Canada, for small businesses that sell in English, French or both.

中文说明在[下半部分](#中文)。

## What it does

1. **Create** (`/app/create`): product photos, a short description, a style, a length and a shape (9:16, 1:1, 16:9).
2. **Script**: an AI director writes the shots and the spoken lines. The merchant can read and change the lines.
3. **Opening frame**: two candidates are drawn from the real product photos (GPT Image 2). The merchant picks one.
4. **Film**: the whole film is generated in one piece (Seedance 2.5), then captions, logo and closing line are added.
5. **Library** (`/app/library`): watch, download, change captions or closing line without using credit, redo a part, rate the film, or make another one from the same photos.

Around it: saved products, brand kits, inquiry pages with tracked links, a guide, and a machine interface for partner systems ([docs/machine-video-api.md](./docs/machine-video-api.md), [docs/machine-asset-api.md](./docs/machine-asset-api.md)).

A film that fails does not use credit. Every running task can be cancelled.

The interface comes in Canadian English, Canadian French and Simplified Chinese and follows the browser's language on the first visit. What we may and may not say about the product is written down in [docs/brand/CANADA_POSITIONING.md](./docs/brand/CANADA_POSITIONING.md).

## Run it locally

Node 22 is required.

```bash
npm install
cp .env.example .env.local   # fill in what the comments ask for
npm run dev                  # real suppliers
npm run dev:mock             # front-end work only: no paid supplier is called
```

> If `.env.local` points at the production database, every `db:*` command runs against production.
> The only way to migrate is `npm run db:migrate:deploy`. Columns and tables are added, never dropped.

Before every pull request:

```bash
npm run typecheck && npm run lint && npm test
```

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Prisma with Postgres, NextAuth, ffmpeg for captions and end cards. Hosting, scheduled jobs and file storage on Vercel. Calls to outside suppliers live in `src/lib/providers/`.

```
src/app/(platform)/app/   signed-in area: create, library, products, brands, inquiries, guide, status
src/app/page.tsx          public home page; (public)/ privacy and terms; (auth)/ sign-in pages
src/app/l/[slug]          public inquiry page;  src/app/t/[code]  tracked links
src/app/api/              routes check access and input, then call src/lib/services/
src/lib/video-generation/ script, opening frame, film, captions, composing
src/i18n/                 every sentence the customer reads, in three languages
scripts/                  the same director line on the command line, operations scripts
tests/                    unit tests (node:test);  e2e/  smoke test after a release
```

More: [deployment](./docs/DEPLOYMENT.md), [testing](./docs/TESTING.md), [design rules](./DESIGN.md), [notes for AI agents](./CLAUDE.md), [product](./PRODUCT.md).

Internal use only.

---

## 中文

Aivora 把几张商品照片和一句话变成 15 或 30 秒的视频广告。脚本和开场画面先给商家看，点头了才出片。
在加拿大设计开发，给用英语、法语做生意的小商家用，也支持中文。

**主流程**：上传实拍图、写一句描述（`/app/create`）→ AI 导演写镜头和台词，台词可以改 → 两张开场画面挑一张（GPT Image 2）→ 整条一次生成（Seedance 2.5）→ 加字幕、角标、落款 → 成品库（`/app/library`）。
改字幕、改落款不扣额度，没做成的片也不扣，每个进行中的任务都能取消。

**出片只有这一条路线。** 以前的批量生产、模板库、行情大屏、实拍图库与配音、链接抓取、抠图、Stripe 收款、国内版部署都已经删了；表和旧数据还在，以前的成片照样能打开。

**改代码之前**先读 [CLAUDE.md](./CLAUDE.md)：怎么找代码、哪些事会打穿生产、运行开关都在哪。
写对外文案先读 [docs/brand/CANADA_POSITIONING.md](./docs/brand/CANADA_POSITIONING.md)：能说什么、不能说什么、三种语言的统一叫法。

命令行也能走同一条导演线路，不碰创作台也不碰库：

```bash
npm run director -- check|frames|select|video|review|post|status tmp/director/<任务名>
```
