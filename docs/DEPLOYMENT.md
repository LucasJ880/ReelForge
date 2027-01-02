# 部署

生产：Vercel（Pro，每分钟的定时任务要它）+ Neon Postgres + Vercel Blob。合并到 `main` 就自动部署生产；推任何别的分支都会生成一个预览部署。

## 1. 用到的外部服务

| 服务 | 用来做什么 | 缺了会怎样 |
|---|---|---|
| Vercel | 网站、定时任务、文件存储（Blob）、把页面上的小图缩小 | 全站不可用；只是缩图不成，页面会放原图 |
| Neon Postgres | 数据库 | 全站不可用 |
| 出图 / 出片供应商（`SHUYU_API_KEY`） | 开场画面 GPT Image 2、出片 Seedance 2.5 | 创作页能打开，不能出片 |
| OpenAI（`OPENAI_API_KEY`） | AI 导演写脚本、看商品图 | 写不了脚本，也就不能出片 |
| Resend（`RESEND_API_KEY`、`EMAIL_FROM`） | 找回密码、新询盘、片子做好了的邮件 | 都发不出去；开通步骤见 [ops/resend-email-setup.md](./ops/resend-email-setup.md) |

## 2. 环境变量

每一个的含义写在 [`.env.example`](../.env.example)。生产至少要有：

`DATABASE_URL`、`AUTH_SECRET`、`NEXTAUTH_URL`、`NEXT_PUBLIC_APP_URL`、`BLOB_READ_WRITE_TOKEN`、`CRON_SECRET`、`OPENAI_API_KEY`、`SHUYU_API_KEY`、`VIDEO_ENGINE_MOCK=false`。

强烈建议再配：`RESEND_API_KEY` + `EMAIL_FROM`、`OPS_ALERT_WEBHOOK_URL`（出了事有人知道）、`AIVORA_CONTACT_EMAIL`（页面上写的联系邮箱）。

功能开关（机器开拍、提交对账、失败自动重投、成片邮件……）和各自的代价写在 [CLAUDE.md §4.5](../CLAUDE.md)。**环境变量只在部署那一刻读入，改完要重新部署才生效。**

缺了哪一项，带着机器密钥打开健康检查就会列出来（不带密钥只回六项，不说缺什么）：

```bash
curl -s -H "Authorization: Bearer $CRON_SECRET" https://<域名>/api/health
```

## 3. 发布顺序

1. **这次改动带迁移吗？** 看 `prisma/migrations/` 有没有新目录。有就**先迁移、再合并**：构建命令不会替你跑迁移，代码先上线会因为缺表缺列直接报错。
   迁移只走这一条（owner 角色直连生产库）：

   ```bash
   npm run db:migrate:deploy
   ```

   不要用 `prisma db push` 或 `prisma migrate dev` 碰生产。数据库只加表、加列，不删。

   迁移建的表归 owner，网站用的是另一个数据库账号（生产 `DATABASE_URL` 里的用户名）。加了新表，就在 Neon 的 SQL Editor 里核对它读写得了：

   ```sql
   select tablename from pg_tables
   where schemaname = 'public' and tablename <> '_prisma_migrations'
     and not (has_table_privilege('<网站的账号>', format('%I.%I', schemaname, tablename), 'SELECT')
          and has_table_privilege('<网站的账号>', format('%I.%I', schemaname, tablename), 'INSERT')
          and has_table_privilege('<网站的账号>', format('%I.%I', schemaname, tablename), 'UPDATE'));
   ```

   一行都不出就对了。出来的表，逐个补 `grant select, insert, update, delete on "<表名>" to "<网站的账号>";`。
   漏了也不会全站打不开：只有用到这张表的功能停着，日志里有一条 `[db] 应用的数据库账号没有权限读写表 …`。
2. 合并到 `main`，等 Vercel 部署完成。
3. 打开 `/api/health`：`ok` 应为 `true`，`schema` 应为 `in_sync`（`behind` = 有迁移还没跑），`release` 应是刚合并的那个提交。
   几分钟后 `scheduler` 应为 `ok`（轮询与合成两个定时任务 5 分钟内都正常跑完过）。
   站外的拨测服务请盯 `/api/health?check=scheduler`，只看状态码即可。回 503 有两种原因：定时任务停了，或者最近 24 小时里有成片邮件试到最后也没发出去（怎么分见第 8 节）。
   再带上 `Authorization: Bearer $CRON_SECRET` 打开 `/api/health/media`，也要是 `ok: true`（为什么见第 7 节）。
4. GitHub Actions 的 `prod-smoke` 会自动对生产跑一遍（登录、上传、创作页能打开；不点生成、不花额度）。

## 4. 定时任务（`vercel.json`）

| 路径 | 多久 | 做什么 |
|---|---|---|
| `/api/cron/poll-videos` | 每分钟 | 向供应商查进度、存成片、清理卡住的任务、退回没做成的额度、提交对账 |
| `/api/cron/stitch-dispatch` | 每分钟 | 合成：字幕、角标、落款、配乐 |
| `/api/cron/machine-video-auto` | 每分钟 | 机器接口建的任务自动往下走 |
| `/api/cron/video-notifications` | 每分钟 | 片子做好 / 没做成的邮件（没配发信、或 `VIDEO_EMAIL_NOTIFICATIONS=off` 时不发）；顺带巡检：供应商成批失败、片子堵着、定时任务停了、有视频举报没处理就告警 |
| `/api/cron/capability-probe` | 每小时 | 核对供应商的价目表和余额；每天第一次顺带清理没传完的上传和 31 天没动的限流计数 |

Vercel 调用时自带 `Authorization: Bearer <CRON_SECRET>`；没配 `CRON_SECRET` 的话每个任务都回 503，片子会一直停在「生成中」。

## 5. 预览部署

推分支就会有一个预览网址。**预览用的是哪个数据库，取决于 Vercel 里 Preview 环境的 `DATABASE_URL`。** 如果它和生产是同一个值，在预览里点的每一下都是真数据、真扣费。
建议给 Preview 单独配一个库，并设 `VIDEO_ENGINE_MOCK=true`。

## 6. 回滚

Vercel 项目首页 → Production Deployment 那一格 → **Instant Rollback**，选上一个好的部署（Pro 可以选任何一个上过生产、还没删掉的）。
上过生产的部署不能再点一次 Promote（[说明](https://vercel.com/docs/deployments/promoting-a-deployment)）。数据库只加不删，旧代码认得新库，不用回滚迁移。

回滚之后（[说明](https://vercel.com/docs/instant-rollback)）：

- **再合并到 `main` 也不会自动上线了。** 修好之后，在同一格点 **Manage**，选新的部署并确认（或运行 `vercel promote <新部署的网址>`），自动上线才恢复。
- 旧部署带的是它当时的环境变量和定时任务，后来改的不算数。
- 回到 2026-12-31 之前的版本时，品牌名超过 24 个字符、或行动指引超过 28 个字符的片子，旧版合成不了，会判失败（告警里写着 `POST_PRODUCTION_INVALID`）。别让商家重做一条：换回新版，额度一分钟内退回，商家在那条片子上点再试一次，不用重新出片就能做完。
- 这段时间里合成的片子不带商家自己勾的 AI 标注（给抖音做的照带）。
- 回到换成亮色新界面（2027-01-02）之前的版本时：
  - **没放 Logo 的品牌，旧版看不见；商家在旧版的欢迎页保存一次生意信息，这个品牌就永久没了。** 已经有商家在新版存过品牌的话，宁可往前修，不要回滚；非回不可，就尽快把修好的版本推上去。
  - 挑了第二个品牌的 Logo 的片子，由旧版合成会换成缺省品牌的 Logo。
  - 重画没画成、退回原来那张的开场画面，在旧版里不能再重画。
  - 从新版打开着的询盘页、申请表，提交会被旧版拒绝，客人刷新页面再填就好。

## 7. 打包产物检查

测试全过、构建成功，不等于打包出来的函数能跑：构建只按静态分析挑文件，漏了一个原生库，线上才会报错。
动了 `next.config.ts`、字体、配乐、媒体代码，或者升级了 `next`、`sharp`、`prisma`、`ffmpeg-static` 之后，先在本机跑：

```bash
npm run build && node scripts/check-function-packages.mjs
```

它按 Next 写下的文件清单查两件事，有一件不对就报错：

- **大小**：Vercel 一个函数缺省最多 250 MB，超了这次部署会失败（线上还是上一版）。合成那个函数带着 ffmpeg 和两份中文字体，
  离上限最近。不够用了，在 `next.config.ts` 的 `runtimeTracingExcludes` 里排除用不到的文件；或者在 Vercel 里设
  `VERCEL_SUPPORT_LARGE_FUNCTIONS=1`（测试版功能，上限提到 5 GB）。
- **图片库的原生文件**：`sharp` 0.35 起接口文件名带版本号，Next 16.2 认不出来、漏带配套的原生库，靠 `imageRuntimeTracingIncludes` 写明。
  漏了的话，传照片、片尾落款、右上角 Logo、封面都打不开，而单测和构建一个都不会红。

页面上的小图（商家的照片、开场画面、成片封面）由 Vercel 的图片服务按摆出来的宽度现缩，按缩了几张计费（[价目](https://vercel.com/docs/image-optimization/limits-and-pricing)，
每 1,000 张几美分），缩好的留 31 天。它只收自己存储里的图：主机名在构建时从 `BLOB_READ_WRITE_TOKEN` 算出来，换了存储要重新部署。

发布之后再看一次 `/api/health/media`：它在线上真画一张片尾、真合成一小段，`ok` 是 `true` 才算图片和合成都能用。
再打开一次成品库：小图的地址应是 `/_next/image?…`、回 200。本机的构建没有存储地址，这一步只有线上才真跑；缩不成时页面会放原图，只是慢。

## 8. 常见故障

| 现象 | 原因与办法 |
|---|---|
| 迁移报 `42501 must be owner of table` | 用了普通连接串。改用 `npm run db:migrate:deploy`；之前的失败记录先 `prisma migrate resolve --rolled-back <迁移名>` |
| 迁移报 `P1002` 超时 | 锁泄漏在连接池里。迁移本身可重复执行时用 `npm run db:migrate:deploy:unlock`，不要去杀生产连接 |
| 站外监控报 503 | 打开 `/api/health?check=scheduler` 看正文：`scheduler` 是 `stale`，定时任务停了（Vercel 的 Cron Jobs 里看最近一次）；`scheduler` 是 `ok`，就是有成片邮件没发出去——日志搜 `[film-email] gave up`，再看 Resend 的状态和额度。之后有一封发成功、或满 24 小时，自己恢复 200 |
| 片子一直停在「生成中」 | `/api/health` 的 `scheduler`；带密钥再看 `oldestRunningMinutes`（在跑的里面最久的一条跑了多少分钟）；然后搜日志 `poll-videos`（每轮开始、结束各一行）、`[video]`（哪一条查不到进度）、`[stitch]`（出完了没合成好） |
| 出片全部失败 | 带密钥看 `/api/health` 的供应商配置；搜日志 `[ops-alert]`（余额见底、价目表变了都会报）；供应商把型号下架也会这样（见 `.env.example` 的 `OPENING_FRAME_IMAGE_MODELS`） |
