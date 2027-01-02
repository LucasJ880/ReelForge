# ReelForge Ship Audit

- Audit date: 2026-07-15 (America/Toronto)
- Phase: H2-A merged-tree re-baseline in progress
- Source revision: merge of H1 `87b9f34` and UI closure `bb0c05b` on `codex/h2-ui-unification`; verification pending
- Coverage status: 76/76 API route files have first-tier strict or second-tier light contract evidence; Shuyu discovery is read-only, sanitized, and separate from paid submission; 33-route UI closure is merged but must be reverified; Gate C0 remains 5/6 because RF-005 production cadence and RF-019 migration execution still require the human-supervised deployment line
- Health legend: `HEALTHY` verified at the stated audit depth · `PARTIAL` representative state missing · `DEGRADED` customer-visible defect · `BLOCKED` delivery blocker · `N/A` intentionally unavailable

## Scope and release invariants

This document inventories every customer, public, operator, and machine entry point before any repair work starts. Phase 0 may add QA evidence only; it must not modify product code, production data, assertions, or existing tests.

Theme instruction conflict resolved at the Phase 0 gate:

- The previously approved design constitution specifies a dark Studio theme for `/app` and a light Editorial theme for auth/public pages.
- The current Ship-Readiness instruction describes a site-wide “Light-first” Phase 4 and lists light/dark coexistence as seed defect S-03.
- Human decision on 2026-07-13: preserve the current color topology. Dark Studio `/app` remains intentional; public/auth and current operational light surfaces remain light. RF-010 is verified by decision.

## Frontend route inventory (33/33)

> 这张表是 2026-07 那次扫描的快照，不随页面增删维护（`/persona`、`/showcase`、`/internal/*` 大部分页面 2026-10-28 已删）。2026-11-16 删除的 `/app/create/images`（产品图工作台）与 `/app/racing`（投放赛马）两行已从表里拿掉；同一天删的 `/app/plan`（本周内容）、`/app/wins`（战绩）是扫描之后才加的页面，本来就不在表里。现行页面以 `next build` 的路由清单为准。

All routes below are backed by `src/app/**/page.tsx`. The Phase 0 scanner cold-loaded every route at 1440×1000 against the Neon rehearsal branch with explicit mock providers. It recorded console/page errors, HTTP errors, horizontal overflow, and full-page screenshots. Responsive 1280/1920 and loading/empty/error interception remain Phase 3 acceptance work, not Phase 0 evidence.

| Route | Surface | Access boundary | Primary purpose | Cold load | Console/page errors | Network | Layout | Evidence |
|---|---|---|---|---|---|---|---|---|
| `/` | Public | Public | Root entry/redirect | HEALTHY → `/login` | 0 | HEALTHY | HEALTHY | `routes/root.png` |
| `/login` | Auth | Public | Existing-user sign in | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/login.png` |
| `/register` | Auth | Public | Account registration | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/register.png` |
| `/persona` | Public | Public | Persona landing/demo | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/persona.png` |
| `/privacy` | Public | Public | Privacy policy draft | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/privacy.png` |
| `/showcase` | Public | Public | Frozen showcase/demo | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/showcase.png` |
| `/terms` | Public | Public | Terms draft | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/terms.png` |
| `/app` | Customer | Session | Agent Director landing/create entry | HEALTHY → `/app/create` | 0 | HEALTHY | HEALTHY | `routes/app.png` |
| `/app/create` | Customer | Session | Single-video creation flow | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/app-create.png` |
| `/app/batches` | Customer | Session | Batch list/L1 monitoring | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/app-batches.png` |
| `/app/batches/new` | Customer | Session | Batch creation wizard | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/app-batches-new.png` |
| `/app/batches/[id]` | Customer | Session + ownership | Batch detail/L2 monitoring | PARTIAL: synthetic 404 only | Expected 404 | Expected 404 | HEALTHY 404 state | `routes/app-batches-id.png` |
| `/app/library` | Customer | Session | Finished video library | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/app-library.png` |
| `/app/library/[id]` | Customer | Session + ownership | Finished video detail/review/download | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/app-library-id.png` |
| `/app/templates` | Customer | Session | Style template library | HEALTHY | 0 | HEALTHY | DEGRADED: filter buttons reach x=1942 | `routes/app-templates.png`; RF-011 |
| `/internal` | Operator | Operator role/persona | Internal overview | HEALTHY → `/internal/orders` | 0 | HEALTHY | HEALTHY | `routes/internal.png` |
| `/internal/ai-usage` | Operator | Operator role/persona | AI usage/cost audit | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-ai-usage.png` |
| `/internal/briefs/[id]` | Operator | Operator role/persona | Brief operations | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-briefs-id.png` |
| `/internal/demo-leads` | Operator | Operator role/persona | Demo lead operations | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-demo-leads.png` |
| `/internal/distillation` | Operator | Operator role/persona | Learning/distillation view | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-distillation.png` |
| `/internal/metrics` | Operator | Operator role/persona | Metric import/analysis | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-metrics.png` |
| `/internal/orders` | Operator | Operator role/persona | Delivery order list | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-orders.png` |
| `/internal/orders/new` | Operator | Operator role/persona | Delivery order creation | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-orders-new.png` |
| `/internal/orders/[id]` | Operator | Operator role/persona | Delivery order operations | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-orders-id.png` |
| `/internal/publish` | Operator | Operator role/persona | Publishing queue | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-publish.png` |
| `/internal/qa` | Operator | Operator role/persona | QA queue | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-qa.png` |
| `/internal/reports` | Operator | Operator role/persona | Content reports/takedown queue | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-reports.png` |
| `/internal/rounds` | Operator | Operator role/persona | Racing round list | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-rounds.png` |
| `/internal/rounds/[id]` | Operator | Operator role/persona | Racing round operations | HEALTHY | 0 | HEALTHY | DEGRADED: action reaches x=1498 | `routes/internal-rounds-id.png`; RF-011 |
| `/internal/settings` | Super admin | Super admin | Admin/user management | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-settings.png` |
| `/internal/videos` | Operator | Operator role/persona | Video operations | HEALTHY | 0 | HEALTHY | HEALTHY | `routes/internal-videos.png` |

Canonical raw evidence: `qa/evidence/phase0-route-scan.json`. Screenshots are relative to `qa/screenshots/baseline/`.

Phase 3 replacement evidence (2026-07-14): all 33 routes were rescanned against real owned dynamic fixtures at 1280/1440/1920. All 99 route-width scans passed document, console, page-error, HTTP 5xx, semantic-control and overflow assertions. `/app/batches/[id]` is now validated with a seeded BatchJob rather than a synthetic 404. See `qa/evidence/phase34/iteration-3.14-all-route-matrix.md` and `qa/screenshots/redesign/phase34-current/`.

### Non-page route behavior

| Route/pattern | Expected behavior | Source | Audit status |
|---|---|---|---|
| `/wizard`, `/wizard/**` | Redirect to `/app/create` (2027-01-01; was a `410` JSON answer) | `next.config.ts` | STATIC VERIFIED |
| Protected page without session | Redirect to `/login?from=<pathname>` | `src/middleware.ts` | STATIC VERIFIED |
| Protected API without session | `401 { ok:false, code:"AUTH_REQUIRED", error:"未登录", retryable:false, action:"sign_in" }` | `src/middleware.ts` | DYNAMIC VERIFIED: H1 groups A/C and Final Acceptance J4 |
| Unknown page | App not-found UI | `src/app/not-found.tsx` | STATIC VERIFIED |
| Root/runtime error | App error boundary plus route-owned recovery surfaces | `src/app/error.tsx`, route-group and customer `error.tsx` files | DYNAMIC VERIFIED; RF-012 |

## API endpoint inventory (67/67 route files; 2026-10-28 删除旧中台 / 数字人 / persona 等 32 个；10-29 加线路目录；10-30 加直传 ticket / complete；11-08 加机器视频任务 2 个；11-09 加抖音发布包；11-10 加成片评价、商品档案 2 个；11-16 瘦身删 26 个：Stripe webhook、创始人日报、b-roll / 链接抓取 / 商品主体 / publish / 旧 brief 接口 12 个，以及本周内容 3 个、投放赛马 4 个、产品图工作台 4 个、旧 demo 候补登记 1 个；11-17 锁定导演线路删 9 个：批量生产 6 个、批次定时任务、出方案预览、AI 起口播稿，以及客户线路卡的目录接口 1 个——下表已同步删行；11-30 机器开拍加取消接口与定时任务 2 个、机器上传素材 1 个；12-31 加成片邮件与流水线巡检的定时任务 1 个；2027-01-01 加记住账号语言的接口 1 个；2027-01-02 账号页加换密码、改店名、成片邮件开关 3 个)

Middleware provides public/session boundaries. Phase 0 statically reviewed the endpoint guard calls, ownership lookup patterns, validators, and machine authentication. Full request/response schema snapshots and hostile-input execution belong to Phase 2.

| Endpoint group | Inventory reference | Phase 0 health | Finding |
|---|---|---|---|
| Public/auth/health/intake/webhook | Detailed tables below | HEALTHY at H1 contract depth | Health is strict/sanitized; public auth/intake have light success/validation contracts; Stripe is exactly middleware-reachable and signature-gated |
| Customer/account/creative/batch/image/racing/report | Detailed tables below | HEALTHY at H1 contract depth | First-tier APIs use strict runtime DTO/envelope schemas; second-tier success wiring, anonymous boundary, and ownership checks are locked |
| Operator/admin/order/round/QA/publish/report | Detailed tables below | HEALTHY at H1 contract depth | Success shapes and operator/super-admin/reviewer boundaries are locked; the RF-008 staff-role repair is merged and awaiting H2 revalidation |
| Cron/external runner | 9 route files | HEALTHY at H1 contract depth | Missing secret → sanitized 503; wrong bearer → 401; stitch-dispatch has strict success/error schemas aligned with heartbeat outcomes |
| Digital-human customer surface | 4 route files | HEALTHY | Middleware authentication and sealed 404 behavior are dynamically verified for every method |

Contract evidence has two deliberate depths: **strict** first-tier runtime schemas for commercial-path APIs and **light** second-tier success-shape/guard snapshots plus dynamic boundary checks. No row below remains contract-pending.

### Auth, account, health, billing, and uploads

| Method | Endpoint | Intended boundary | Contract audit |
|---|---|---|---|
| GET, POST | `/api/auth/[...nextauth]` | Public NextAuth handler | VERIFIED H1 light: shared handler wiring + exact public middleware boundary |
| POST | `/api/auth/register` | Public, rate-limited | VERIFIED H1 light: success wiring + dynamic public validation |
| POST | `/api/auth/password-reset/request` | Public (`/api/auth` prefix), rate-limited per visitor network + per email (hashed buckets) | NEW 1025: identical `{ ok, delivery }` for registered / unknown / disabled emails; account lookup, token write and email run after the response; `delivery:"unavailable"` only when sending is not configured site-wide; codes `INVALID_EMAIL` / `INVALID_INPUT` / `RATE_LIMITED`; `tests/password-reset.test.ts` |
| POST | `/api/auth/password-reset/confirm` | Public (`/api/auth` prefix), token-gated | NEW 1025: 32-byte token stored as sha256 only, 30-minute expiry, single use via CAS on `usedAt: null` in one transaction (bcrypt 12); codes `INVALID_OR_EXPIRED` / `WEAK_PASSWORD` / `INVALID_INPUT`; `tests/password-reset.test.ts` |
| GET, PUT | `/api/onboarding` | Session, own workspace | C1: onboarding state derived from real data; PUT saves business name + profile |
| POST | `/api/onboarding/complete` | Session, own workspace | C1: finish or skip the welcome wizard (first time only) |
| PUT | `/api/account/locale` | Session, own account | ADDED 2027-01-01: remembers the interface language the signed-in person picked (`AccountSetting.locale`), so emails go out in that language; body `{ locale }` must be one of `LOCALES`, otherwise 400 `VALIDATION_FAILED`; still 200 when the table is not there yet; `tests/account-locale.test.ts` |
| POST | `/api/account/password` | Session, own account | ADDED 2027-01-02: change the password while signed in; body `{ currentPassword, newPassword }`; the current password is checked under the sign-in throttle (same counters, 429 `SIGN_IN_THROTTLED`), the new one under the password policy; one transaction writes the hash, voids unused reset links and sets `AccountSetting.sessionsValidAfter` so other devices are signed out within a minute; `tests/account-page.test.ts` |
| PUT | `/api/account/shop-name` | Session, own workspace | ADDED 2027-01-02: rename the shop (`Workspace.name` of the caller's own workspace); 1–80 characters after trimming, else 400 `INVALID_NAME`; 20 an hour per account, then 429 `RATE_LIMITED`; `tests/account-page.test.ts` |
| PUT | `/api/account/film-emails` | Session, own account | ADDED 2027-01-02: "email me when a video is ready" on or off; body `{ on: boolean }` writes `AccountSetting.filmEmailsOff`, the same field the unsubscribe link in the email writes; `tests/account-page.test.ts` |
| GET, HEAD | `/api/health` | Public: up / down only. Full diagnostics need Bearer `CRON_SECRET` | VERIFIED H1 strict: bounded healthy/degraded 200/503 schemas; secrets rejected. CHANGED 1231: without the key it answers ok, database, release, schema state and whether the scheduled jobs are running; names of missing settings, suppliers, pending-migration count and queue age need the key. `?check=scheduler` is 200 only when polling and composing both finished within 5 minutes (for an outside uptime monitor) |
| GET | `/api/health/media` | `CRON_SECRET` (handler fail-closed) | NEW 1025-A3: ffmpeg version + bundled CJK font/BGM + 1s synthesis probe (CJK end card + ass subtitles); 200/503; `?frame=1` JPEG |
| GET | `/api/videos` | Machine auth (Bearer PARTNER_SYNC_TOKEN; CRON_SECRET accepted until rotated), middleware-exact | PRD M0: 青砚 aivora-sync 拉成片；fail-closed，无会话回退；只给已品牌封装、非 takedown、非样片账号的成片 |
| POST | `/api/performance` | Machine auth (Bearer PARTNER_SYNC_TOKEN; CRON_SECRET accepted until rotated) | PRD M2/R2: 青砚回灌渠道指标；配方只从我方 subject 读，回流方不得指定 |
| POST | `/api/machine/video-tasks` | Machine auth (dedicated bearer token, constant-time compare; missing config → 503, wrong token → 401) | ADDED 1108 (PR #31), inventoried 1109: creates a machine video task; requires an `Idempotency-Key` header and validates the body against `contracts/machine-video-api` before touching the service. Creating a task does not dispatch generation |
| GET | `/api/machine/video-tasks/[id]` | Machine auth (same guard) + task ownership (reads by the token's user id) | ADDED 1108 (PR #31), inventoried 1109: reads one machine video task as `machineVideoTaskViewSchema`; unknown or foreign id → 404 |
| POST | `/api/machine/video-tasks/[id]/cancel` | Machine auth (same guard) + task ownership | ADDED 1130: cancels a machine task (queued / storyboard via `cancelStoryboardRun`, started video via `cancelUnifiedOrderForUser`); idempotent 200, dispatch in flight → 409 `INVALID_STATE`; frees the idempotency key, keeps assets |
| POST | `/api/machine/assets` | Machine auth (same `MACHINE_VIDEO_API_TOKEN` guard, bound account; demo / disabled → 403) | ADDED 1130: puts one image (png / jpg / webp by magic bytes) into the bound account's asset library, from `{ sourceUrl }` (SSRF-safe download: https only, DNS checked and pinned, manual redirects ≤ 3, streaming size cap, 20s timeout) or multipart `file`; requires `Idempotency-Key` (table `MachineAssetUpload`), charges `BLOB_UPLOAD_BYTES` once per new asset, hourly cap `MACHINE_ASSET_UPLOAD_RATE_LIMIT_PER_HOUR`; stored object deleted if registration fails |
| GET | `/api/cron/capability-probe` | Machine auth (Bearer CRON_SECRET) | PRD M7/C1: 能力探测（非存活探测）；逐字段漂移诊断落库；漂移返回 503 供拨测告警。C4：同一轮探测全部能力（OpenAI 文本 1 token / 看图 / TTS 每 24h 一次 / 审核、Pexels、Firecrawl 额度、remove.bg 账户、Shuyu 余额、邮件配置）写入 CapabilityStatus；`?force=1` 强制 TTS |
| GET | `/api/capabilities` | Session (any signed-in user) | C4: 能力注册表客户视图（状态 / 最近检测 / 异常起点 / 中英人话 / 受影响功能）；route 只做鉴权 + getCapabilities()；service 永不抛出（状态表读不到时按配置显示） |
| GET | `/api/exchange/pulse` | Session, owner-scoped | Round 1025 B1: shell pulse (generating / queued / active + paused batches / awaiting images / needs-attention / new leads / UTC-month quota / production tape); DB count + groupBy only; 500 instead of zeros on failure |
| POST | `/api/exchange/failures-ack` | Session, own workspace | Round 1025 B1: library 「看过了」 sets Workspace.failuresAckedAt = now; failure records untouched |
| POST | `/api/upload/blob` | Session | VERIFIED H1 strict: success, auth, validation, review, quota, storage and 5xx schemas ; 10-30 起 Vercel Blob 存储下只给旧客户端兜底（函数请求体上限 4.5MB） |
| POST | `/api/upload/blob/ticket` | Session | 10-30 浏览器直传第一步：校验类型 / 大小 / 目录，签只能写一个路径的 Blob 客户端凭证 + HMAC 票据；不扣额度；TOS 回 mode=server |
| POST | `/api/upload/blob/complete` | Session, ticket-bound owner | 10-30 直传第三步：验票据（本人 / 未过期）、读回对象验签名、按真实大小扣额度、登记 MediaAsset；不过关删对象；同票据幂等 |

### Agent Director, briefs, planning, and rendering

| Method | Endpoint | Intended boundary | Contract audit |
|---|---|---|---|
| POST | `/api/library/[id]/cancel` | Session + ownership (own unified_input order) | ADDED 1025: customer cancel for a dispatched single video; unfinished segments CAS→CANCELLED with customer_cancelled marker, brief RENDER_FAILED, quota refunded immediately, inputs preserved |
| POST | `/api/library/[id]/douyin-kit` | Session + ownership (own unified_input order with a READY video) | ADDED 1109: Douyin publish kit actions that need no ffmpeg — `copy` drafts title/caption/hashtags via the fast LLM tier (explicit 502 on failure, no template fallback; hourly rate limit), `register` logs the posting account (one account per video, second account → 409 PUBLISH_ACCOUNT_CONFLICT), `unregister` sets the log to CANCELLED. Asset export (cover + AI-labelled video) runs on `/api/brand-packaging` with body `{ douyinKit }` |
| POST | `/api/video-generation/classify-asset` | Session | VERIFIED H1 light: success wiring + dynamic shared 401 |
| GET | `/api/video-generation/routes` | Session; read-only | VERIFIED strict: returns only sanitized direct/Shuyu availability; raw supplier balance and credentials are excluded |
| POST | `/api/video-generation/dispatch` | Session; idempotency required | VERIFIED H1 strict: complete success DTO, closed error schema, replay/CAS and ambiguous-billing fail-closed tests |
| GET, POST, DELETE | `/api/video-generation/storyboards` | Session; idempotency required to create and to cancel while the script is being written | VERIFIED: owner-scoped durable Shuyu Image 2 storyboard creation |
| POST | `/api/video-generation/prompt-draft` | Session (generation persona) | 2026-10-28 evening: "帮我写 / 帮我润色" — vision LLM writes a 2-3 sentence video description from the owner's product photos (asset ids resolved by owner, never raw URLs) and any text already written; returns null → client keeps the owner's text; no quota, no generation |
| GET, PATCH | `/api/video-generation/storyboards/[id]` | Session + ownership; PATCH edits spoken lines until the opening frame is chosen | VERIFIED: reconciles and returns only the owner's current frame attempts |
| POST | `/api/video-generation/storyboards/[id]/approve` | Session + ownership | VERIFIED: manual approval only after every current frame succeeds |
| POST | `/api/video-generation/storyboards/[id]/cancel` | Session + ownership | VERIFIED: real cancel of GENERATING/AWAITING_APPROVAL only; queued frames never submitted, submitted frames keep reconciling; refuses once dispatch reserved/attached |
| POST | `/api/video-generation/storyboards/[id]/frames/[frameId]/regenerate` | Session + ownership | VERIFIED: immutable new attempt; fails closed for ambiguous billing/refund state |
| GET | `/api/internal/ops-credits` | Operator/Super Admin session; read-only | ADDED post-H1: raw Shuyu balance is deliberately internal-only (customer routes API never exposes it); zod-parsed response, no-store, upstream failures map to 502 without leaking provider payloads |
| GET, PATCH | `/api/briefs/[id]` | Operator | VERIFIED H1 light: success wiring + operator boundary |
| GET, POST | `/api/briefs/[id]/render-status` | Session + ownership | VERIFIED H1 light: customer DTO wiring, shared 401 and ownership check |
| POST | `/api/briefs/[id]/render-retry` | Session + ownership | VERIFIED H1 light: customer DTO wiring, shared 401 and ownership check |
| POST | `/api/briefs/[id]/feedback` | Session + owner only | 2026-11-10：静态顺序测试（鉴权 → 校验 → 归属 → 落库）+ 本地预览实测 400 / 404 / 503（评价表未建）；落库成功路径待迁移后验证 |

### Batch generation and templates

| Method | Endpoint | Intended boundary | Contract audit |
|---|---|---|---|

### Products and brand assets

| Method | Endpoint | Intended boundary | Contract audit |
|---|---|---|---|
| GET, POST | `/api/products` | Session + owner only | 2026-11-10 商品档案：静态顺序测试（鉴权 → 校验 → 服务）；服务层全部按 userId 读写，存图前核对是本人的图片。本地预览实测（表未建时）：GET 503、缺字段 400 INVALID_INPUT、别人的 / 不存在的图 400 INVALID_IMAGES。迁移后本地预览实测（测试账号，连生产库）：从拍过的一单一键存、手填 + 直传一张图新建、列表读回，均成功 |
| PATCH | `/api/products/[id]` | Session + owner only | 2026-11-10 商品档案：改字段或归档（只写 archivedAt，不删除）；别人的 / 已归档的回 404。本地预览实测：表未建时回 503；迁移后改卖点 / 尺寸成功、归档后列表与接口都不再返回这一条 |
| GET, PUT, POST | `/api/brand-packaging` | Session + workspace ownership | VERIFIED: tenant package listing/upsert plus owner-scoped optional post-production packaging |
| POST | `/api/projects/[id]/logo/generate` | Operator | VERIFIED H1 light: success wiring + operator boundary |
| POST | `/api/projects/[id]/logo/select` | Operator | VERIFIED H1 light: success wiring + operator boundary |

### QA, publishing, reports, and public intake

| Method | Endpoint | Intended boundary | Contract audit |
|---|---|---|---|
| POST | `/api/reports` | Session + ownership | VERIFIED H1 light: dynamic validation/ownership/success contract |
| GET | `/api/internal/reports` | Operator | VERIFIED H1 light: dynamic success, 401 and customer 403 |
| PATCH | `/api/internal/reports/[id]` | Operator | VERIFIED H1 light: dynamic validation/success, 401 and customer 403 |

### Growth loop: inquiries, tracked links, pilot applications (1025 · A5)

| Method | Endpoint | Intended boundary | Contract audit |
|---|---|---|---|
| POST | `/api/public/leads` | Public, middleware-exact; honeypot + per-visitor-hash / per-page hourly limits; lead page must be admin-enabled | tests/growth-public-routes + growth-lead-service: 404 when disabled, 429 with merchant phone, 7-day dedupe, consent + version stored |
| POST | `/api/public/pilot-applications` | Public, middleware-exact; honeypot + per-visitor-hash / global hourly limits | tests/growth-public-routes: contact required, consent + version in consentJson, 429 with fallback email |
| POST | `/api/leads` | Session, own workspace | Manual inquiry (source=manual) with the same 7-day dedupe |
| PATCH | `/api/leads/[id]` | Session, own workspace | Status CAS (stamps contactedAt / bookedAt / wonAt, never clears), verify, archive (no delete) |
| POST | `/api/leads/links` | Session, own workspace | Tracked link per channel; 409 until the lead page is enabled; external destination only on admin-registered https hosts |
| PATCH | `/api/leads/links/[id]` | Session, own workspace | Disable = archive; click history kept |
| PUT | `/api/leads/page` | Session, own workspace | Display fields only; slug / enabled / allowed hosts are admin-only |
| POST | `/api/leads/page/activation-request` | Session, own workspace | C1: records the first request time (CAS) and alerts the founder once; activation stays admin-only |
| GET | `/api/leads/admin/workspaces` | Super admin | Look up a workspace's lead-page settings by owner email |
| PUT | `/api/leads/admin/workspaces/[id]` | Super admin | Enable / slug (reserved words, unique) / allowed https hosts |

### Scheduled tasks and external runners

| Method | Endpoint | Intended boundary | Contract audit |
|---|---|---|---|
| GET, POST | `/api/cron/poll-videos` | `CRON_SECRET` | VERIFIED auth fail-closed |
| GET, POST | `/api/cron/stitch-videos` | `CRON_SECRET` | VERIFIED auth fail-closed |
| GET, POST | `/api/cron/machine-video-auto` | `CRON_SECRET` (`machineAuthFailure` before any service) | ADDED 1130: advances `autoStart` machine tasks (storyboard → dispatch via `executeVideoDispatch`, conditional-update leases) and sends the signed completion callback |
| GET, POST | `/api/cron/video-notifications` | `CRON_SECRET` (`machineAuthFailure` before any service) | ADDED 1231: one "ready" email per film and one "could not be made" email per failed round (`VideoNotification`, claim by CAS, `Idempotency-Key`), plus read-only pipeline checks that alert the team (supplier failures, oldest running film, stalled jobs) |
| GET, POST | `/api/cron/stitch-dispatch` | `CRON_SECRET` | VERIFIED H1 strict: auth plus 200/502/503/500 schemas aligned with heartbeat outcomes |
| GET, POST | `/api/cron/sweep-stuck-tasks` | `CRON_SECRET` | VERIFIED auth fail-closed |
| POST (GET → 405) | `/api/internal/stitch/claim` | `CRON_SECRET` | VERIFIED auth fail-closed; C3: claim only on POST, `task: null` while `STITCH_RUNTIME=inprocess` |
| POST | `/api/internal/stitch/complete` | `CRON_SECRET` | VERIFIED auth fail-closed |

## Background task and queue inventory

| Executor | Trigger | Responsibility | Failure convergence | Audit status |
|---|---|---|---|---|
| Video poller | Vercel `/api/cron/poll-videos`; status endpoint opportunistic polling | Map provider state to internal jobs and synchronize brief/batch state | Poll-error threshold + watchdog + opportunistic sweep | Code HEALTHY; production minute cadence pending RF-005 evidence |
| Stitch coordinator | Vercel `/api/cron/stitch-dispatch` (maxDuration 300) | C3 default `inprocess`: claim ready assemblies (same CAS as runner claim) and compose in-process with the app composer; `external` (rollback): dispatch one GitHub runner | Claim CAS + attempt token, 150 s start budget, at most 2 films at once. CHANGED 1231: a dropped connection, storage or database error, the deadline or a function that died halfway (noticed after 6 min) puts the film back in the queue (30 s, then 4 min, 3 attempts in all); a final failure returns the credit once and alerts the team; the source clip is copied to our own storage | C3 code + local tests; production verification pending |
| Film notifier + pipeline monitor | Vercel `/api/cron/video-notifications` (maxDuration 60) | Email the merchant when a film is ready or a failed round has its credit back; alert the team when suppliers fail in numbers, a film runs over an hour or a scheduled job stops | Claim CAS per email, retries after 1 / 5 / 30 minutes, stuck claims return after 10 minutes; each check isolated | Code + local tests; production needs RESEND_API_KEY, EMAIL_FROM, APP_BASE_URL |
| External stitch runner (rollback) | `scripts/stitch-runner.ts` → claim/complete APIs | Download, normalize, concatenate, upload, complete | Claim writes attempt token; completion is `id + STITCHING + token` CAS; caption font fail-closed | HEALTHY: RF-004 and machine authentication VERIFIED; only active with `STITCH_RUNTIME=external` |
| Stuck-task sweeper | `/api/cron/sweep-stuck-tasks`; also called by poller | Requeue/fail abandoned video and final-video work | Status/quarantine CAS and max attempts | HEALTHY at quarantine depth; RF-007 VERIFIED |
| Video watchdog | Status reads, dispatch/retry checks, cron fallback | Fail jobs beyond provider deadline/grace | CAS from `RUNNING/QUEUED` to `FAILED`; existing unit coverage | Code HEALTHY; production cadence pending RF-005 evidence |
| Product image worker | Product image service claim path | Claim and run queued Image 2 jobs | Job ownership/status guard; dynamic concurrency test deferred | HEALTHY at static depth |
| Digital-human runner | Internal claim/complete APIs | Sealed legacy TTS/avatar pipeline | Feature flag denies before claim/complete | HEALTHY: workflow disabled; no active GitHub workflow |

### Scheduler finding requiring verification

The baseline had no Vercel crons and GitHub's declared `*/5` schedules were observed starting roughly 55–107 minutes apart. RF-005 now adds three minute Vercel crons, converts the old queue schedules to manual-only, and emits structured start/finish heartbeats. Focused and full local regressions pass. The code is not yet production-verified: RF-005 remains FIXED until the exact deployment produces a passing 60-minute trace for `process-batches`, `poll-videos`, and `stitch-dispatch`. (2027-01-01: the evaluator, `collect-scheduler-heartbeats.mjs`, is gone. It also waited for `process-batches`, which left the product with batch production on 2026-11-17, so it could only fail. `GET /api/health?check=scheduler` now says whether the schedules run.)

### Production migration finding

The RF-003 ack backfill folder originally sorted before the folder that creates its enum and columns. RF-019 closed that production issue through a production-head branch rehearsal, prerequisite bootstrap, exact object/history verification and ordinary deploy. The later `20260714_video_route_snapshots` migration was separately rehearsed, correctly rejected under the app DDL role, applied by the branch owner, app-role verified, and then applied to production only after the non-mock in-flight VideoJob count reached zero. See `qa/evidence/phase2/rf043-rf045-video-routing-production-2026-07-14.md`.

## Video-generation state machines

Static enum inventory and implementation trace are complete. The tables below list every observed transition and its guard/failure path.

### VideoJob

`QUEUED · PAUSED · RUNNING · SUCCEEDED · FAILED · CANCELLED`

| From | To | Trigger/guard | Audit |
|---|---|---|---|
| create | `QUEUED` | brief or batch expansion | HEALTHY |
| `QUEUED` | `RUNNING` | lease claim with status CAS | HEALTHY |
| `RUNNING` | `QUEUED` | expired lease before submission, historical guard, or positively confirmed no-create backoff | HEALTHY: ambiguous acknowledgement cannot requeue (RF-003) |
| `RUNNING` | `RUNNING` | provider pending/processing heartbeat | HEALTHY |
| `RUNNING` | `SUCCEEDED` | provider completed + asset persisted | HEALTHY; terminal CAS exists in reconcile paths |
| `RUNNING`/`QUEUED` | `FAILED` | provider failure, poll threshold, watchdog, or eligible sweep timeout | HEALTHY at quarantine depth; undecided historical rows cannot be swept/reconciled/retried (RF-007) |
| `QUEUED` | `PAUSED` | batch breaker/pause | HEALTHY |
| `PAUSED` | `QUEUED` | batch resume | HEALTHY |
| `FAILED` | `RUNNING` | explicit retry after provider-terminal proof and CAS claim | HEALTHY: status lookup ambiguity becomes non-retryable `ACK_UNKNOWN` (RF-003) |
| `FAILED` | `SUCCEEDED` | retry reconciliation finds provider completed | HEALTHY |
| `FAILED` | `QUEUED` | batch retry after billing-safe eligibility check | HEALTHY: `SUBMITTING`/`ACK_UNKNOWN` cannot reset |
| `QUEUED`/`PAUSED` | `CANCELLED` | batch/user cancellation | HEALTHY |

No legal path leaves `SUCCEEDED`, `FAILED`, or `CANCELLED` except the explicit billing-safe retry paths from `FAILED`. Provider submission acknowledgement is independently persisted as `NOT_STARTED → SUBMITTING → ACCEPTED / REJECTED / ACK_UNKNOWN`; `ACK_UNKNOWN` has no automatic or customer retry transition.

### BatchJob

`EXPANDING · RUNNING · PAUSED · COMPLETED · PARTIAL_FAILED · FAILED · CANCELLED`

| From | To | Trigger/guard | Audit |
|---|---|---|---|
| create | `EXPANDING` | idempotent batch create transaction | HEALTHY at static depth |
| `EXPANDING` | `RUNNING` | child jobs expanded successfully | HEALTHY |
| `RUNNING` | `PAUSED` | breaker or manual pause | HEALTHY |
| `PAUSED` | `RUNNING` | manual resume/retry | HEALTHY |
| `RUNNING` | `COMPLETED` | all children succeeded | HEALTHY |
| `RUNNING` | `PARTIAL_FAILED` | terminal mix of success/failure/cancel | HEALTHY |
| `EXPANDING`/`RUNNING` | `FAILED` | expansion failure or all-terminal failure aggregation | HEALTHY at static depth |
| non-terminal | `CANCELLED` | cancellation and child convergence | HEALTHY |

The historical quarantine is enforced in provider dispatch, sweeper selection/CAS, reconciliation, and manual retry. Explicit `RELEASED` remains the only real-mode path for a pre-cutoff undecided task; `EXPIRED` is permanently excluded (RF-007 VERIFIED).

### FinalVideo

`PENDING · STITCHING · READY · FAILED`

| From | To | Trigger/guard | Audit |
|---|---|---|---|
| create | `PENDING` | multi-segment render plan | HEALTHY |
| `PENDING` | `STITCHING` | external/local runner claim with status CAS | HEALTHY |
| `PENDING` | `READY` | single segment or explicitly disabled stitching fast path | HEALTHY at static depth |
| `STITCHING` | `READY` | active runner completion callback | HEALTHY: `id + STITCHING + stitchAttemptToken` CAS; stale callbacks return 409 (RF-004) |
| `STITCHING` | `FAILED` | active runner failure callback or exhausted timeout | HEALTHY: attempt-token CAS; stale callbacks cannot overwrite (RF-004) |
| `STITCHING` | `PENDING` | sweeper timeout with attempts remaining | HEALTHY: retry claim rotates the token, invalidating the old runner |
| `PENDING` | `FAILED` | waiting-for-segments timeout | HEALTHY at static depth |
| `FAILED` | `PENDING` | explicit stitch retry | HEALTHY at static depth |

RF-004 closed the former design/implementation mismatch. Each new claim rotates an attempt token, and completion/failure is accepted only for the active `STITCHING` attempt. Rolling compatibility accepts a missing token only for a pre-migration in-flight row whose stored token is also null.

## Seed defect verification matrix

| Seed | Hypothesis | Current conclusion | Evidence/status |
|---|---|---|---|
| S-01 | Login hierarchy/whitespace is unbalanced | CANNOT_REPRO | Current `/login` and supplied recording both show a filled hero + form composition; baseline `routes/login.png` |
| S-02 | Login → workspace produces white screen/no feedback | VERIFIED FIXED | Persistent branded transition; golden path asserts zero full-viewport blank frames; RF-009 |
| S-03 | Light-first redesign is partial; visual systems mix | ACCEPTED TOPOLOGY | Human confirmed the current dark `/app` plus light surrounding surfaces should remain; RF-010 VERIFIED |
| S-04 | Grid/card alignment and spacing are inconsistent | VERIFIED FIXED | Template/round regressions plus all 99 settled route-width scans pass at 1280/1440/1920; RF-011/RF-023 |
| S-05 | Loading/empty/error states are incomplete | VERIFIED FIXED | Six customer route families pass slow/empty/500 browser injection with accessible retry; all routes own appropriate boundaries; RF-012 |
| S-06 | Chinese and English mix on the same interface | VERIFIED FIXED | Operational copy is routed through typed dictionaries; documented technical-token exemptions remain narrow; RF-013 |
| S-07 | Mutations do not always refresh views | VERIFIED CANNOT REPRO | Final Acceptance exercises create, retry, cancel, status polling, circuit recovery, and product-image handoff on desktop/mobile without manual refresh; run `fa-1784047355157-099e9e8a` |

## Phase 0 completion checklist

- [x] 33/33 frontend page routes enumerated.
- [x] 75/75 API route files and HTTP methods enumerated; an executable inventory regression prevents future route drift.
- [x] Background executor entry points enumerated at filename/trigger level.
- [x] Endpoint authorization statically reviewed and H1 dynamic/contract depth recorded for every method.
- [x] Video/batch/final-video legal transitions verified against implementation.
- [x] Supplied screen recording inspected and all seven seed hypotheses concluded.
- [x] Every route cold-loaded with console/network/overflow evidence at the Phase 0 desktop viewport.
- [x] Baseline screenshots stored under `qa/screenshots/baseline/`.
- [x] `qa/DEFECTS.md`, `qa/ITERATION_LOG.md`, and `qa/RELEASE_GATE.md` created and synchronized.

## Phase 0 gate result

**Audit complete; release blocked.** Phase 0 was approved on 2026-07-13 and Phase 1 was authorized.

## Phase 1 golden-path result

- The dedicated suite refuses any database other than the explicit Neon rehearsal URL and removes its run-scoped account/order/final-video records in global teardown.
- The test server blanks Blob and real provider credentials, enables the global dry-run fuse, and uses a deterministic same-origin MP4. No paid provider or external storage write is part of the journey.
- The UI journey covers public registration, automatic workspace entry, explicit sign-out and natural re-login, plan preview, generation dispatch, all-job terminal accounting, authenticated external-stitch completion, owner-scoped library detail, actual media playback, and a non-empty browser download.
- Browser console/page errors, page-observed 5xx responses, and unexpected request failures are hard failures. Only exact Next.js `_rsc` prefetch cancellations with `net::ERR_ABORTED` are classified as intentional framework cancellation and counted in evidence.
- Four independent optimized-server runs passed with no Playwright retry; the first three satisfy the Phase 1 exit rule and the fourth verifies the final env-free evidence configuration. See `qa/evidence/phase1-verification.md`.
- Current ledger: 1 P0 OPEN (RF-019), 2 P0 FIXED pending production cadence/credential disposition (RF-005/RF-039), 21 P0 VERIFIED, 0 P1 OPEN, 2 P1 FIXED pending merged golden/internal operations feedback (RF-037/RF-038), 13 P1 VERIFIED.

**Phase 1–4 parent-branch evidence is approved; release remains blocked.** UI closure supplied Final Acceptance `fa-1784047355157-099e9e8a` at 23/23, three consecutive golden runs, the 99-scan route matrix, and human visual approval. H1 supplied the 116/116 contract suite, J4/J7 `fa-1784054148752-d1a8f9ab` at 3/3, and golden `gp-1784055279098-5047b432`. None of those parent-branch results is represented as merged-tree evidence; H2-A must rerun the full battery. Gate C0 remains 5/6 until the human-supervised deployment provides RF-005 heartbeat evidence; RF-019 separately blocks unsafe production migration execution.
