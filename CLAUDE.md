# Aivora — AI agent 工作须知

小商家的内容获客与增长操作系统（Next.js 16 App Router + Prisma/Neon + Vercel Blob）。在加拿大设计开发，先服务加拿大的小商家：
界面英语、法语、中文三种，第一次打开按浏览器语言；片子的口播也是这三种（加拿大英语、魁北克法语、普通话）。
怎么讲「加拿大」、哪些话不能说：[CANADA_POSITIONING.md](docs/brand/CANADA_POSITIONING.md)。
当前实施依据：[PRD v3.3](docs/roadmap/2026-07-29-ecommerce-workflow-prd.md)，从 **M0** 起做。


## 1. 找代码：先查索引，别扫 repo

约 540 个 src 文件、61 个 API route、29 个 npm scripts（2027-01-02 清理之后的实数：src 下 546 个文件 / 541 个 .ts·tsx，
`src/app/api` 下 61 个 `route.ts`，package.json 29 个 scripts；2026-11-17 锁定导演线路之后是 418 / 59 / 29）。全 repo grep 是本项目最大的 token 漏斗。

```bash
npm run context:find -- "关键词1 关键词2"   # 0.3s，给 top 10 文件 + 阅读顺序
```

索引在 `ai-context/`（`npm run codemap:build` 重建，改动大之后跑一次）。
定位不到再升级到 grep。大文件用行号区间读，别整文件吞。
细节协议见 skill `aivora-dev` 与 [docs/AI_CONTEXT_WORKFLOW.md](docs/AI_CONTEXT_WORKFLOW.md)。

## 2. 目录约定

| 位置 | 内容 |
|---|---|
| `src/app/(platform)/` | 客户自助面 —— 新定位的主战场。要登录的页面都放在 `/app` 下面：登录守卫、不让搜索引擎收录都按这个前缀认 |
| `src/app/page.tsx` · `(public)/` · `(auth)/` | 公开首页 / 隐私政策、条款、成片邮件的退订页 / 登录、注册、找回密码。前三页各有固定的语言地址（`/en`、`/fr`、`/zh`，见 `src/i18n/public-address.ts`）|
| `src/app/l/[slug]` · `src/app/t/[code]` | 商家询盘页（匿名可访问）/ 追踪链接跳转（`route.ts`） |
| `src/app/api/` | 路由只做鉴权 + 参数校验，业务委托 `src/lib/services/` |
| `src/lib/services/` | 业务层（60 多个文件），Provider 层封装外部 API |
| `src/lib/contracts/` | 对外契约（`customer-api` / `videos-api` / …） |
| `src/i18n/` | 三种语言的文案与语言规则（`config.ts`、`format.ts`）。页面的文案写在组件旁边的也算；缺译文一律退回英文 |

## 3. 常用命令

```bash
npm run dev            # 真机模式（predev 会跑 mode:check）
npm run typecheck      # tsc --noEmit —— 提交前必过
npm run lint
npm test               # node --test tests/*.test.ts；要 Node 22+（pretest 会核对，旧版本有假失败）
npm run db:migrate:deploy  # 迁移唯一正路（owner 直连生产，见 §4）
# db:migrate / db:push / db:seed 有确认闸：CONFIRM_PRODUCTION_DB=<脚本名> 才放行
npm run context:find -- "..."
npm run scan:secrets   # 查有没有把密钥写进仓库（CI 也跑；仓库是公开的）
```

推上去之后 GitHub 上的 `types` / `lint` / `tests 1–3` / `secrets` 要绿（`.github/workflows/ci.yml`，每个 PR 和 `main`）。它不用任何仓库密钥，也不连数据库。

## 4. 铁律（违反会打穿生产，不是风格问题）

1. **`.env.local` 直连生产库。** 任何 `db:*` 命令都是对生产执行。
   - **迁移只能用 `npm run db:migrate:deploy`**，它已切到 `NEON_PRODUCTION_OWNER_DATABASE_URL`
     （直连 + owner 角色）。用默认 `DATABASE_URL` 会报 `42501 must be owner of table`，
     且失败记录会卡住后续所有部署 —— 恢复要先 `prisma migrate resolve --rolled-back`。
   - 走 pooler 跑迁移还会**把 advisory lock 泄漏在 pgbouncer 的复用连接上**，
     之后每次迁移都 `P1002` 超时。真遇到了用 `npm run db:migrate:deploy:unlock`
     绕过（仅当迁移本身幂等时），不要去 kill 生产连接。
2. **数据库只加列 / 加表，不 DROP。** 业务数据只归档不物理删除（PRD §10.4 D 级）。
   唯一的例外是用户自己要求删除账号：走 `npm run ops:erase-account`，步骤见 [privacy-requests.md](docs/ops/privacy-requests.md)。
   给现有的表加列，合并之前没迁移就会打断线上（`prisma generate` 出来的查询会带上新列）；能用新表就用新表，
   并让代码容忍表还没建（`src/lib/prisma-errors.ts` 的 `isMissingTableError`）。部署不会自动迁移：**先迁移再合并**。
   新表要在 `src/lib/services/account-privacy-records.ts` 里登记导出 / 删除时怎么处理（有测试查）。
3. **只走真实供应商。** 不做 mock 模拟测试来充当验收；`dev:mock` 只用于纯前端联调。
4. **demo 账号不跑付费生成。**
5. **`'use client'` 文件不得引用服务端 service 的模块级值**（曾导致整页 500，
   有 `client-bundle-safety` 回归测试守着）。
6. **`public/brand/` 被 gitignore。** 真实客户资产走 blob，禁止用 `/brand/*` 静态 URL。
7. **每一轮任务都必须可取消**，取消要清幂等键、保留素材。失败不能只给「重试」。
8. **旧代码清理顺序 A→B→C 不跳级**，删除 PR 单独提，不与功能改动混。

## 4.5 运行开关与 2026-11 新增功能的落点

改这些行为先找开关，别直接改代码路径。环境变量只在部署那一刻读入，改完要重新部署才生效。

| 开关（Vercel 环境变量） | 缺省 | 作用 |
|---|---|---|
| `CAPTION_SPEECH_ALIGN=on` | 关 | 合成时把 AI 段人声交给 OpenAI `whisper-1` 识别，字幕跟着人声走。要求这把 `OPENAI_API_KEY` 有 whisper-1 权限（11-10 实查没有，需在 OpenAI 项目里开通）；识别不到、或和脚本对不上，就用脚本里写的时间，不影响出片。**OpenAI 2027-02-26 停用 whisper-1**，之后要换型号，不换等于关着 |
| `OPS_ALERT_WEBHOOK_URL` | 未配 | 运维告警的群机器人地址。没配、或机器人没收下：改发邮件给内部收件人；发信也没配就只进日志（`[ops-alert]`） |
| `PROGRESS_SEGMENT_EXPECTED_MIN` | 10 | 进度条估算用的出片典型分钟数（实测中位数） |
| `MACHINE_VIDEO_AUTO_START_WEEKLY_LIMIT` | 未配 = 关 | 机器视频任务的「机器开拍」（`autoStart`）每个绑定账号每周（UTC ISO 周）上限；未配 / 0 / 非法 = 不开放（403） |
| `MACHINE_VIDEO_CALLBACK_URL` / `MACHINE_VIDEO_CALLBACK_SECRET` | 未配 = 不发 | 机器开拍任务到终态时的签名回调（https；密钥 ≥16 位且不同于 `CRON_SECRET` / `MACHINE_VIDEO_API_TOKEN`）；任一项不合格就不发 |
| `MACHINE_ASSET_UPLOAD_RATE_LIMIT_PER_HOUR` | 60 | 机器上传素材（`POST /api/machine/assets`）每个绑定账号每小时新上传的上限 |
| `SUBMIT_ACK_RECONCILE` | 未配 = off | 视频提交确认未知（`SUBMISSION_ACK_UNKNOWN`，只认传输层超时这一类、Shuyu 现役线路、首派的当前段、失败后 3–30 分钟）的对账，cron `poll-videos` 每分钟跑。三档：**off**（缺省 / 其他值）只按余额差判定、记日志与采样，任务一概不动；**`balance`** 只把判定「没扣点」的改成确认未建单（FAILED + REJECTED，商家照常重试），不调供应商；**`on`** 另外对「扣了点 / 判不出」的用**同一个 Idempotency-Key、逐字节相同的请求体**重投一次（一条任务一辈子一次）。供应商对超时请求认不认幂等键**还没有真机证据**，`on` 做错的代价 = 多扣一条视频的点数：先用一条真实任务验证（看 `resubmit charged_again=`）再长期打开。判定要表 `ProviderBalanceSample`（迁移 `20261130190000_provider_balance_sample`，**先迁移再合并**；表没建时采样是空操作、判定一律 inconclusive） |
| `OPENING_FRAME_IMAGE_MODELS` | 未配 = 只用 GPT Image 2 | 开场画面（线上和命令行）按先后挑的出图型号，逗号分隔、照供应商价目表的写法；前一个没有能用的套餐才用后一个。**OpenAI 2027-02-10 停用 GPT Image 2**：之前先用后继型号（价目表里的 GPT Image 2.5 Flare / Sunburst，只收 6 张参考图，2K 高质量 56 / 64 点）真出一张比过再换，客户页面上「GPT Image 2」的字样跟着改。日志搜 `[opening-frame]` |
| `AUTO_RETRY_REFUNDED_FAILURE=on` | 关 | 供应商判了失败、点数也退回了，系统自动再做一次：一条片一辈子一次，每分钟最多 2 条、全站每小时 20 条；内容被拒、已取消、已下架、超过 3 小时的不做。规则 `refund-auto-retry-policy.ts`，台账 `VideoJobAttempt`；日志搜 `[auto-retry]`。会多花供应商的点数，先看一周失败率再开 |
| `RESEND_API_KEY` + `EMAIL_FROM` | 未配 = 不发 | 全部邮件：片子做好了 / 没做成、找回密码、新询盘、试点申请、团队告警。开通步骤 `docs/ops/resend-email-setup.md` |
| `VIDEO_EMAIL_NOTIFICATIONS=off` | 未配 = 发信配好就发 | 成片邮件的总闸，别的邮件照常 |
| `AIVORA_CONTACT_EMAIL` | 未配 = 代码里的缺省邮箱 | 页面、邮件、隐私政策里写的联系邮箱（`src/lib/config/contact.ts`） |
| `PARTNER_SYNC_TOKEN` | 未配 = 沿用 `CRON_SECRET` | 合作方调 `/api/videos`、`/api/performance` 的专用凭证（至少 16 位）；填了两把都认，对方换好之后再把 `CRON_SECRET` 换掉 |
| `STORYBOARD_MONTHLY_LIMIT_TRIAL` / `_STARTER` / `_STUDIO`、`TRIAL_OPENING_FRAMES_PER_DAY` | 10 / 90 / 600；120 | 每个账号每月能开几轮脚本和开场画面；所有试用账号一天合起来能画几张（0 = 先停；用到四分之三、用完了各告警一次），其中每个账号最多 20 张，供应商退了点数的那张不算。这一步不占成片额度，但花供应商的点数（`storyboard-limits.ts`） |
| `UPLOAD_TICKET_RATE_LIMIT_PER_HOUR` 等每小时上限 | 见 `.env.example` | 每个账号每小时能点几次：要上传票据、AI 帮写描述、品牌封装、重拍、重新合成、抖音发布包 |
| `STITCH_INPROCESS_MAX_CONCURRENT` | 2 | 同时合成几条：一条约吃 0.7 GB 内存，2 GB 的函数放不下第三条 |

| 功能 | 从哪看起 |
|---|---|
| 等待体验（进度估算、预计时间、做好了和没做成都提示，人不在这一页时下次打开再提示；侧栏「成品库」旁边的小点） | `src/lib/video-generation/business-status.ts`、`src/components/exchange/use-ready-announcement.ts`、`src/components/platform/library-mark.ts` |
| 点了之后页面要跟上（取消、重拍、更新、改设置） | 动作成功后用 `usePageRefresh`（`src/components/exchange/use-page-refresh.ts`），别直接调 `router.refresh()`。根布局里的 `StuckPageNudge`（`src/components/providers/`）每秒轻推一下：Next 16.2 自带的 React 会漏掉一次重画（facebook/react#35821），实测 60 次刷新有 9 次停在旧样子十几秒。**Next 升到 16.3 以上就把它删掉** |
| 重拍之前写明这个月还能做几次 | `loadTightFilmingAllowance`（`exchange-readings.ts`）：重拍不算条数，但和新片共用一份拍摄总量；剩下的比没用的条数还紧时才写，宽裕时不说 |
| 登录失效后在原地重新登录（每次上线都会让所有人登录失效；弹一个只要填密码的窗，填过的字还在） | 接口回 401 就调 `reportSessionEnded()`（`src/components/platform/session-ended.ts`），窗口 `session-ended-dialog.tsx`；脉搏 `use-pulse.ts` 每 30 秒也会问一次 |
| 成片评价（满意 / 不满意 + 原因） | `src/lib/contracts/video-feedback.ts`，表 `VideoFeedback`，`npm run report:feedback` |
| 换个开头（同一商品换一种开场；单独一项 `openingAngle` 交给写手，不再写进描述。旧描述末尾带着的那句还认得出来，所以表里的句子不能改） | `src/lib/create/hook-angles.ts`，写手那边的要求 `DIRECTOR_OPENING_BRIEFS` |
| 再做一条（同样的照片和描述，可以换一种语言、换个开头；算新的一条） | 成片页 `src/components/library/make-another-form.tsx` → `/app/create?retry=<订单 id>`，可带 `&lang=<en-CA、fr-CA 或 zh-CN>`、`&hook=<开头 id>`、`&go=1`（一到就开始写脚本） |
| 片尾落款（品牌名 + 行动指引 + 可选 Logo；代码里叫 signoff） | `src/lib/video-generation/brand-signoff.ts`；存在后期快照的 `signoff` 键；品牌名、Logo 由 `loadShopBrand`（`workspace-brand-package-service.ts`）按成片主人取，没有 Logo 也能存品牌；存过品牌的店，新片默认带落款。最后一句台词说完才出现，卡片上来字幕就停。Logo 底板看像素挑：透明底又多半是白的垫深色，别的垫白的（`signoffLogoPlate`，页面上的小方块 `use-logo-plate.ts` 同一条）；片子不到 6 秒不带 |
| 不满意之后的下一步（按原因指到换字幕和 Logo / 重拍 / 再做一条） | `src/lib/library/feedback-next-steps.ts`、`video-feedback-panel.tsx`；成片页锚点 `#change` / `#again` / `#another` |
| 成品库（搜索、按商品和语言筛、正在做的、没开拍的脚本、做好的按月排、没做成的折在最下面；筛选写在地址里） | `src/lib/library/library-view.ts`、`src/components/library/{library-toolbar,in-progress,finished-wall,failed-list}.tsx`；没开拍的点开是 `/app/create?resume=<故事板 id>` |
| 抖音发布包 | 只在中文界面出现；英语、法语打开发布包的地址会回到成片页 |
| 商品档案（侧栏「商品」：名字、卖点、尺寸、商品图存一次；独立新表 `ProductProfile`，没有外键，归档不删除） | 契约 `src/lib/contracts/product-profile.ts`，服务 `product-profile-service.ts`，页面 `/app/products`，接口 `/api/products`；创作页 `/app/create?product=<id>` |
| 接着拍这些商品（空白创作页那一行：存好的商品在前，不够四格用最近拍过、还没存的补） | `loadCreateShortcutsOrNone`（`product-profile-service.ts`）、`listRecentCreateSources`（`create-retry-prefill-service.ts`） |
| 商品尺寸（描述末尾补一行「商品实际大小：…」） | `src/lib/create/product-size.ts` |
| 开拍前先看：字幕、角标 Logo、片尾落款、「AI 生成」小字压在商家自己的画面上是什么样（创作页、成片页、品牌页同一个组件；位置、字号、断行读自合成器写的那几份 ASS，不另画一套） | `src/components/finishing/picture-preview.tsx`；开关和选项 `finishing.tsx`，选项的形状 `src/lib/create/finishing-value.ts` |
| 账号页（店名、邮箱、这个月用了几条、界面语言、成片邮件开关、改密码、要自己的数据） | `/app/account`，`src/components/platform/account-rows.tsx`，接口 `/api/account/*` |
| 地址里的编号先认格式（乱码、零字节按「没有这条」答，不进查询） | `isPathId`（`src/lib/api/path-id.ts`）；新加带编号的页面或接口都要过它（`tests/path-id-routes.test.ts`） |
| 配乐曲库（8 首；7 首由 Runway 生成配乐接口一次性生成、随仓库带，出片不调接口。11-17 起只在成片详情「只重新合成」里给以前没有原生配乐的片用：导演线路的配乐随片子出，创作页不摆曲库） | 目录 `src/lib/video-generation/bgm-catalog.ts`，文件 `public/audio/bgm/`，选曲组件 `bgm-picker.tsx`；加曲子：放文件 + 目录加一行 |
| 字幕（按脚本每句台词的时间；开了语音识别就按人声对齐。按整句断行，不在价格、单位、人名中间断；法语标点前后的空格照魁北克习惯；字体画不出来的字去掉，落款表单先写明会去掉哪些） | 断句、字宽、画不出来的字 `burned-text.ts`，位置 `platform-safe-zone.ts`（竖屏一律居中，避开 TikTok / Reels / Shorts 的按钮；抖音单独一套），对齐 `alignCuesToSpeech`（`audio-post-production.ts`）、`src/lib/providers/openai-transcription.ts`；日志搜 `[captions]` |
| 上传卡住超时（直传存储一直没进展时中止并明说「上传卡住了」；存储客户端自己会不报错地重试十几分钟） | `src/lib/upload/stall-watchdog.ts`，接在 `uploadBlobWithProgress`（`blob-xhr.ts`）的直传那一步；日志搜 `[upload] direct upload stalled` |
| 导演线路（Claude 写镜头脚本 → GPT Image 2 出故事板（11-17 起缺省走 Shuyu，`frames --provider openai` 可直连 OpenAI）→ Shuyu Seedance 2.5 · 720P 出片；不走创作台、不碰库） | skill `aivora-director`；`npm run director -- check\|frames\|select\|video\|review\|post\|status tmp/director/<任务名>`（`post` = 本地烧字幕 / 角标 Logo / 落款 / 切条，复用线上合成器，不花点数）；纯逻辑 `src/lib/video-generation/director-plan.ts`（scripts 下那份只是转出）；让模型写镜头脚本的「导演写手」在 `director-writer.ts`，`npm run director -- draft` 可试 |
| 线上的导演线路（**11-17 起创作台唯一的出片方式**，和上一行用同一套规则、同一个提示词拼法：一份镜头脚本 → 一张开场帧 → 15 / 30 秒整条一次生成；字幕按每句台词的时间烧。要有商品实拍图；写手没写成就明说、让商家再点一次，不退回别的线路） | 判断（做不了的原因）与风格卡 `director-line-policy.ts`（客户端也用），写脚本 / 存脚本 / 参考图顺序 / 字幕时间 `director-line.ts`；脚本存在 `StoryboardRun.visualReference`（JSON，没加列），派发时抄进 `brief.directorPlan.directorLine`；接线在 `storyboard-service.ts`（`createStoryboardRun`、`expectedStoryboardFrameCount`）、`dispatch/route.ts`（没有脚本的旧故事板回 422）、`generation-supervisor.ts`（`buildPlan` 必须带脚本，不调模型）、`video-service.ts` 的 `dispatchVideoForBrief`、`stitch-composer.ts`；日志搜 `[director-line]` |
| 开场画面两张里挑一张（11-17 起：新建的故事板同一份提示词出两张候选，商家选一张开拍；任一张画好就能选、不用等另一张，另一张失败也不算这一轮失败。确认时没选的那张退出当前帧、张数改回 1，之后和只出一张的轮次完全一样。接口建的自动批准轮次只出一张。一张约 48 点） | `DIRECTOR_OPENING_CANDIDATES`、`directorOpeningCandidateCount`（`director-line.ts`，张数存在脚本记录的 `openingCandidates` 里，没加列）；`storyboard-service.ts` 的 `expectedStoryboardFrameCount`、`advanceRun`、`approveOpeningCandidate`；面板 `src/components/video-generation/opening-frames.tsx`（`opening-candidate`）；选中的可能是第 2 张（序号 1），别按序号 0 去找开场画面 |
| 风格卡（创作页「风格」：21 种分五组——带货 / 种草 / 质感 / 剧情 / 场景，分类参照 Shuyu 创作台公开的预设清单；「由 AI 导演定」= 由导演写手按商品定。每种 = 片种 + 一段交给写手的拍法要求，可以自己定开场；线上、命令行 `draft --style` 用同一张表。真机出过片的有电商快销、探厂、情绪种草，以及 11-18 用口水巾线上线下各出一条的痛点解决、开箱上手、真实测评、一天陪伴、质感特写；其余只试写过脚本） | `DIRECTOR_STYLES`（`director-line-policy.ts`）；加一种风格在这里加一行，再回 skill `aivora-director` 的「风格卡」表补一行 |
| 右上角 Logo（创作页可选；文字和线条的图变白，整块颜色的徽章保留原色，全程挂着；图取自己默认品牌包的 Logo） | 快照里的 `cornerLogo` 开关；`stitch-composer.ts` 的 `resolveCornerLogoUrl`、`stitch-service.ts` 的 `overlayCornerLogo`；大小、位置 `cornerLogoGeometry` 和怎么画 `cornerLogoMask`（看像素定）在 `corner-logo.ts`（浏览器里的预览也用），滤镜 `cornerLogoFilter`（`director-plan.ts`）。角标和落款的图都先过 `src/lib/media/brand-logo.ts`：摆正、缩小；存的时候读不了、或者是动图，当场拒收（`LOGO_UNREADABLE`、`LOGO_ANIMATED`） |
| 机器开拍（机器视频任务带 `autoStart: true`：系统自己建故事板（AUTO 批准、一张开场画面）并派发，按周限量，可签名回调，可取消；独立新表 `MachineVideoAutomation`，迁移 `20261130120000_machine_video_automation`） | 文档 `docs/machine-video-api.md`；驱动器与取消 `machine-video-automation-service.ts`，定时任务 `/api/cron/machine-video-auto`；派发核心从路由搬到 `video-dispatch-runner.ts` 的 `executeVideoDispatch`（创作台与机器开拍共用）；请求体 `machine-dispatch-request.ts`；回调签名 `src/lib/machine-video-callback.ts`；日志搜 `[machine-auto]` |
| 机器上传素材（机器凭证把一张图片传进绑定账号的素材库：给链接由服务端下载，或 multipart 直接传（≤4.5MB）；只收图片，沿用大小 / 文件签名 / 上传额度检查；幂等登记在独立新表 `MachineAssetUpload`） | 契约 `src/lib/contracts/machine-asset-api.ts`，服务 `machine-asset-upload-service.ts`，防内网地址的下载器 `src/lib/upload/public-url-fetch.ts`，接口 `/api/machine/assets`，文档 `docs/machine-asset-api.md` |
| 提交确认未知的对账（余额差判定 + 同键重投，开关见上表；提交前采样余额、超时的行记下当时发出去的套餐与点数；视频提交的确认上限 11-30 起是 90 秒，机器开拍驱动器至少留 150 秒才开始派发；机器任务开着对账时 `failed`+`SUBMISSION_ACK_UNKNOWN` 的回调先压到窗口过了才发） | 编排 `reconcileAckUnknownSubmissions`（`ack-reconcile-service.ts`）、纯规则 `ack-reconcile-policy.ts`、改任务行的几步 `claimAckUnknownForSameKeyResubmit` / `resubmitClaimedAckUnknownJob` / `rejectAckUnknownByBalanceVerdict`（`video-service.ts`，重建请求 `rebuildFirstDispatchSegmentOptions` 与首派共用 `firstDispatchSegmentOptions`）、采样 `provider-balance-sample-service.ts`；排查 `scripts/ops/inspect-machine-task.ts`；日志搜 `[ack-reconcile]`。坑：拿 `providerPlanId` 为空的旧行（11-30 之前失败的）不重投——拼不出同一份请求体 |
| 只重新合成（换字幕 / BGM / 落款，不扣额度） | `src/lib/video-generation/restitch-patch.ts`、`stitch-service` 的 `prepareRestitch` / `commitRestitch` |
| 界面语言（英 `en-US`、法 `fr-CA`、中 `zh-CN`；缺译文退英文） | `src/i18n/config.ts`（`LOCALES`、`pickLocale`；开放哪几种看 `PUBLISHED_LOCALES`，拿掉一种，切换按钮和自动识别里就没有它了）、`format.ts`（复数、引号、日期、列举）。判断语言写 `locale === "zh-CN"`，不写 `locale === "en-US"`：后一种会让法语用户看到中文 |
| 账号的界面语言（邮件用哪种语言写就看它；一封信只写一种语言，没存过就用英文；换一台设备登录，界面跟着账号走） | 表 `AccountSetting.locale`，接口 `PUT /api/account/locale`，`account-locale-service.ts`；注册、切语言、登录后第一次打开页面时记下 |
| 商家询盘页的语言（网址 `?lang=` → 店铺设置 → 访客浏览器） | `src/app/l/[slug]/page.tsx`、`src/i18n/growth-copy.ts`；改了同意那句话要跟着改 `LEAD_CONSENT_VERSION` |
| 口播语言（和界面语言是两回事：`en-CA` / `fr-CA` / `zh-CN`，写脚本、出片、字幕、发布文案都跟着它走） | `src/lib/video-generation/spoken-language.ts`；普通话的出片提示词锁定不动（`keepsApprovedWording`，`director-plan.ts`，有逐字比对的测试） |
| 客户看到的报错（服务端只回 `code` / `reason`，页面按自己的语言说话） | `src/i18n/error-copy.ts`、`src/lib/api/customer-error-text.ts`；加一个错误码要三种语言都写 |
| 创作页：三步一直写在标题下面（照片和描述 → 脚本和开场画面 → 生成视频），最多 6 张照片；一颗大按钮告诉人下一步；写脚本时能取消；出片前能改台词；关掉页面 14 天内能接着做 | `src/components/video-generation/create-studio.tsx`（`step-form`、`step-script`、`make-bar`）；下一步 `src/lib/create/next-step.ts`；取消 `DELETE /api/video-generation/storyboards`（带 `Idempotency-Key`）；改台词 `PATCH /api/video-generation/storyboards/[id]`（`{ lines }`）；接着做 `/app/create?resume=<故事板 id>` |
| 连点两下只做一条、只扣一条 | 同一把 `Idempotency-Key` 的第二次请求并进第一次；提交供应商只有一个口子 `submitClaimedJob`（`video-service.ts`） |
| 「没问到」不等于「没做成」（查不到状态不判失败；放弃的片子继续找 72 小时；重试前先问供应商，做完了就直接用，不再付一次） | `recordStatusLookupFailure`、`rescueAbandonedJobs`、`adoptProviderOutcome`（`video-service.ts`）、`video-watchdog.ts`；以前被误判的老片用 `scripts/ops/recheck-abandoned-films.ts` 列出来（只读） |
| 提交到一半断了（进程被杀、数据库断线）：关键写库隔着重试撑过 16 秒；真丢了的 15 分钟后收尾、退额度、告警，同一份脚本可以再提交 | `src/lib/services/retry-write.ts`、`dispatch-request-sweep.ts`、`sweepLostSubmissions`（`sweep-service.ts`） |
| 取消（从排队到成片合成好之前都能取消，额度马上退一次，素材都留着；成片出来以后只能停掉重拍或重新合成） | 判据 `src/lib/video-generation/film-cancel.ts`（按钮和接口共用），`single-video-cancel-service.ts` |
| 合成断线自动再来（30 秒、4 分钟后各一次，共 3 次；都不行才算失败、退一次额度；供应商给的原片存一份到自己的存储） | `settleUnfinishedStitches`（`stitch-service.ts`）、`src/lib/media/clip-download.ts`、`clip-archive-service.ts`、`stitch-failure.ts` |
| 片子没做成时给人看的话（原因 + 额度退没退 + 下一步） | `src/lib/library/film-failure.ts`（`retryBlocked` 要和「重试」接口的规则一致）、`src/i18n/film-page-copy.ts` |
| 成片邮件（做好了 / 没做成；退订页 `/privacy/film-emails`；发不出去隔着重试约 16 小时，还不行就放弃并告警 `film_email_given_up`，这一条不走邮件） | `video-notification-service.ts`、`src/i18n/film-email-copy.ts`，定时任务 `/api/cron/video-notifications`；表 `VideoNotification`、`AccountSetting`；日志搜 `[film-email]` |
| 流水线巡检（供应商成批失败、有片子跑了一小时没出来、定时任务停摆；片子比订的短一秒以上也告警，`stitch-service.ts` 的 `clip_too_short`；客户举报了视频没人处理也告警，处理办法 `docs/ops/content-reports.md`） | `ops-monitor-service.ts`；站外监控盯 `/api/health?check=scheduler`（轮询和合成 5 分钟内都跑过、也没有放弃掉的成片邮件才回 200），明细带 `Authorization: Bearer $CRON_SECRET` |
| 发布这条视频（文案、话题、提醒打开平台的 AI 标签、系统分享） | `src/components/library/post-video-panel.tsx`、`src/lib/library/post-text.ts`（只从脚本里取字，不现编） |
| 登录试密码限速（刚重置过密码的那个网络不受别处乱试的影响）、换密码后别的设备一分钟内退出、找回密码每个邮箱和网络一天 6 次（先前发出的链接不作废） | `sign-in-throttle-service.ts`、`session-cutoff-service.ts`、`password-reset-service.ts` |
| 登录着的人又打开登录页、注册页：直接送回他要去的那一页（只送一次；10 秒里又被退回来就留下，让人重新登录）。登录、注册成功后是整页重新打开，账号上的语言马上生效 | `leaveSignInPage`（`src/middleware.ts`）、`(auth)/login`、`(auth)/register`；测试 `tests/sign-in-pages.test.ts` |
| 登录后的接口答案不进任何缓存（`Cache-Control: private, no-store`） | `src/middleware.ts`；哪些地址过中间件有测试用 Next 自己的编译器核对 |
| 页面上的小图（商家的照片、开场画面、成片封面按摆出来的宽度现缩，原图常有好几 MB；只收自己存储里的，缩不成就放原图；墙上的片子等鼠标移上来才取） | `src/components/ui/stored-picture.tsx`（摆这几类图一律用它，不直接写 `<img>`）、`next.config.ts` 的 `pictureSettings`、`hover-preview-video.tsx` |
| 上传的照片去掉拍摄地点等信息；手机横着存、靠方向标记摆正的照片转成正的再存，别的不重新压缩 | `src/lib/upload/strip-image-metadata.ts` |
| 每天清理一次（没传完的上传、31 天没动的限流计数） | `daily-cleanup-service.ts`，跟着 `/api/cron/capability-probe` 跑 |
| 客户要自己的数据 / 要删除账号 | `docs/ops/privacy-requests.md`，`npm run ops:export-account`、`npm run ops:erase-account` |

供应商现状（2026-11-17）：生产只留 Shuyu（出图、出片）、OpenAI（写镜头脚本、出方案这类文字与看图的调用；开关打开时另做字幕的语音识别）两把付费密钥。
出图统一走 Shuyu 的 GPT Image 2（11-17 用户定：能统一用 Shuyu 就用 Shuyu）：导演线路的开场帧（线上和命令行）点名高质量档（`quality: "high"`，2K 约 48 点一张）。
OpenAI 2027-02-10 停用 GPT Image 2，换型号只要改 `OPENING_FRAME_IMAGE_MODELS`（见上表）。
**Runway 出片 11-16 由 CEO 决定彻底下线，出片与出图的代码当天已全部删除**（适配器、「高质量」选项、Shuyu 失败改交、灰度账号故事板出图、全员切换）。
只留读旧记录用的部分：`video-route-registry.ts` 里的 `runway` 线路定义（`enabled: false`，建不出新快照、供应商调用一律拒绝），
以及故事板帧旧 planId `runway:` 的守卫（`storyboard-service.ts`，不交给 Shuyu，提示重新生成这一帧）。
当初走 Runway 的旧成片照常看、照常只重新合成；「重做一段」「重试失败的段」会被明确拒绝，指到「用同样的素材再做一条」。
Shuyu 现在没有备用线路，明确失败就是失败（可重试、可免费取消）。
抠图、商品链接抓取、实拍图库与配音这几条线路的代码 11-17 已删（瘦身第 2 批）。
关着不用的那几样 11-17 也删了（瘦身第 4 批）：BytePlus / 火山直连出片（线路定义留在 `video-route-registry.ts` 里标成停用，只为读旧记录；
旧值 `VIDEO_PROVIDER=byteplus` 按 shuyu 处理并提醒删掉）、内容审核、出方案的完整模型链路（`PLANNING_FULL_LLM`）、故事板 AI 审帧（`STORYBOARD_AI_REVIEW`）。

**11-17 锁定出片能力（甲方与 CEO 认可了导演线路的出品之后）**：创作台只走导演线路，围绕出品稳定与质量；别的都删了——
批量生产与模板库（页面、接口、定时任务、服务，旧网址由 `next.config.ts` 转走；以前做的批量成片仍在成品库，卡片直接打开成片文件）、
行情大屏、出方案预览与 AI 起口播稿两个接口、老的分帧故事板与镜头卡、原话英译、看图盘点、创意简报的模型调用、老的 34 个模板与一致性锁、
60 秒与纯文字创作、主播参考图、老的评测与压测脚本。`prompt-intelligence.ts`、`consistency-bible.ts` 还在：
它们拼的是方案 / 分段记录的形状（派发、合成、成品库都在读），段提示词已整段换成脚本拼出来的那一份；要删得连方案格式一起重写，并重新真机验证。
`storyboard-beats.ts` 只剩读旧故事板要用的名字（帧名、旧版参考图顺序）。
**2027-01-02 又清理过一遍**：没人引用的文件、函数、参数、样式、文案和测试都删了（每条线另有一个人逐条复查过）；4–7 月的旧文档挪进 `docs/archive/`。
同一天界面重做之后再清一遍，删的是重做后够不着的东西：上手向导的接口（`/api/onboarding`）、AI 生成 Logo（接口、服务、OpenAI 出图的那层）、
没人调的素材分类接口和出片线路清单接口、读数注册表和「需要处理」的另一份读法、空状态组件。给成片事后套品牌卡的接口（`POST /api/brand-packaging`）**留着**：
成品库里的按钮撤了，但 `brandedVideoUrl` 只有它写，`/api/videos` 和没开机器开拍的机器任务都靠这个地址交付。

## 5. 交付门

改完代码，**先自己验证再报完成**：`npm run typecheck` + `npm run lint` + 相关 test 全绿，
把命令输出贴出来。失败就说失败，不要用「应该没问题」代替证据。
`next.config.ts`、合成或字体有改动时再跑一次 `npm run build`，看合成那个函数打包多大（上限 250 MB；`node scripts/check-function-packages.mjs` 会量，也查出图要用的库有没有漏带，见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)）。

## 6. 界面：整站一个基调，窗边的木桌（2027-01-02 起；之前的纯黑工作台已退役）

完整规矩见根目录 **`DESIGN.md`**，一页。速记：

- 墙一样的暖白底（`--bg`）、白纸（`.x-panel`）、墨色的字；鲜艳的只有商品照片和片子。没有毛玻璃、没有发光、没有渐变底（门禁测试守着）。
  首页的尺寸以 `--show-*` 开头；换首屏的照片或片子看 `landing-media.ts`。
- 主按钮墨色实底白字、药丸形，一屏一个。别的颜色都在说事情：湖蓝 `text-accent` = 正在进行 / 当前 / 链接 / 焦点，绿 `--success` = 做好了，
  赭石 `--gold` = 需要你处理，砖红 `--danger` = 没做成，李紫 `--iris` = AI 生成。
- 颜色、圆角、影子、字号只写在 `src/styles/tokens.css`（字号五档 13 / 15 / 17 / 21 / 30）。一套字体：Archivo + 设备自带的中文字体（不下载中文网页字体），没有等宽字体、没有全大写，标题上面不加小字。
- 标识只用 `src/components/ui/logo.tsx`（一种颜色，跟着字走）。窗口宽窄只用 `globals.css` 里那七个变体（`desk` / `hand` / `beside` / `pair` / `squat` / `gate` / `cramped`，都按 rem 算：字调大的人早一点换成窄的那一套）。
- 现成的零件先用：`Input` / `Textarea` / `NativeSelect` / `Checkbox`（一个样子）、`SelectPill`、`SwitchRow`、`Foldout`、`Button busy`、`Tag`、`StatusTick`、`ConfirmDialog`、
  加载页 `RouteLoading`、出错页 `ErrorNotice`（整页重新加载，不用 `reset()`：那只在原地重画，服务端那次失败还在）。
- 工作区页面从 `WorkspacePage` 开始（`src/components/exchange/page-header.tsx`，标题就是菜单上那个词），创作页和成片详情例外。不摆数字格；状态词只从 `state-vocab` 取，「成交」只留给询盘。
- 电脑上（窗口宽 1024 起）只有 240px 的侧栏（顶部「新建视频」就是创作页入口），没有顶栏；手机和竖着的平板是顶上一行加底部一排。壳层数字都来自 `/api/exchange/pulse`。
- **对客户怎么称呼模型（2026-11-17 用户定）**：写明实际用的模型——出片是 Seedance 2.5，出开场画面是 GPT Image 2，写脚本是 AI 导演。
  不写「Shuyu」「合作方」「视频通道」这类说法（有门禁测试）；唯一的例外是隐私政策里披露数据处理方的那一段。客户页面上也不摆线路卡和模型清单。
- 客户看到的词三种语言各一份词表：视频 video / vidéo，片尾落款 end card / carte de fin，成品库 Library / Bibliothèque（全表见 [CANADA_POSITIONING.md](docs/brand/CANADA_POSITIONING.md)）。界面文字不说「故事板、派发」这类内部叫法。
  英、法文案的撇号写弯的 ’（don’t、l’image，有测试）；烧进画面的字和交给模型的句子照旧用直的。
- 要用户再点一次确认的事用 `ConfirmDialog`，按钮写动作本身；`window.confirm` / `alert` 禁用（有门禁测试）。
- 等结果的按钮用 `<Button busy>`，不用 `disabled`（键盘焦点会掉到页面开头）；错误写在出错的那一格下面，焦点跟过去（`reveal()`，`src/components/ui/reveal.ts`）；填过字的窗口，关之前先问一句。
- 手机上能点的东西至少 44px、输入框 16px：`globals.css` 里一条全站规矩，组件里不用再写。
