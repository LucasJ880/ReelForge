# 机器视频任务接口

给 Grok Bot 或其他外部自动化使用。能做四件事：保存一条视频任务、按任务号查询进度、取消任务，以及（开通之后）让系统自己开拍。

- 缺省（不带 `autoStart`）：创建任务**不会开拍**，也不会扣视频额度。故事板出图、人工确认、视频派发都要账号本人在创作台点。
- `autoStart: true`（机器开拍，2026-11-30）：系统自己建故事板（自动确认，只出一张开场画面）、自己派发视频，走和创作台同一套派发、额度和幂等。按周限量，没配名额就不开放。做完了可以回调通知（见「完成回调」）。

轮询、失败处理和成片合成都沿用现有流程。

## 配置

在运行环境增加下面两个变量，**不要**把 `CRON_SECRET` 填进来。两者相同，或令牌短于 16 位、或账号未填时，接口返回 503，且响应里不出现变量名。

| 变量 | 作用 |
|---|---|
| `MACHINE_VIDEO_API_TOKEN` | 机器凭证。只放在 `Authorization: Bearer` 里 |
| `MACHINE_VIDEO_API_USER_ID` | 这把凭证唯一能操作的账号 id |

请求体里不能指定别的账号。查不到的任务一律 404，包括别人的任务。

机器开拍和完成回调另有三个变量，都是可选的：

| 变量 | 作用 |
|---|---|
| `MACHINE_VIDEO_AUTO_START_WEEKLY_LIMIT` | 绑定账号每周（UTC 的 ISO 周，周一 00:00 换周）最多机器开拍几条。没配、0 或不是非负整数 = 机器开拍不开放 |
| `MACHINE_VIDEO_CALLBACK_URL` | 完成回调地址，必须是 https。没配就不发回调 |
| `MACHINE_VIDEO_CALLBACK_SECRET` | 回调签名密钥，至少 16 位，不能和 `CRON_SECRET`、`MACHINE_VIDEO_API_TOKEN` 相同。不合格就不发回调 |

需要的迁移：`20261108120000_machine_video_task`（任务表）和 `20261130120000_machine_video_automation`（机器开拍表，只加表、不加外键）。**先迁移，再部署**；第二个迁移没跑时只有机器开拍不可用，普通任务照常。环境变量只在部署那一刻读入，加完或改完要重新部署才生效。

视频进度依赖现有的 `/api/cron/poll-videos`（也负责推进开场画面）和 `/api/cron/stitch-dispatch`（合成成片）；机器开拍另由 `/api/cron/machine-video-auto` 每分钟推进一次（`vercel.json` 已加，`CRON_SECRET` 鉴权）。

## 上传商品图

机器开拍至少要一张商品图。Bot 用同一把凭证先把图传进绑定账号的素材库，拿到 `assetId` 再填进下面的 `assetIds`。接口、限制和错误码见 [machine-asset-api.md](machine-asset-api.md)。

## 创建任务

`POST /api/machine/video-tasks`

```http
POST /api/machine/video-tasks
Authorization: Bearer <MACHINE_VIDEO_API_TOKEN>
Idempotency-Key: bot-2026-11-08-001
Content-Type: application/json

{
  "prompt": "三十秒内讲清这款窗帘怎么一键遮光，开头先给刺眼阳光。",
  "voiceoverScript": "早上阳光太刺眼。按一下，窗帘自己合上。",
  "durationSec": 15,
  "aspectRatio": "9:16",
  "assetIds": []
}
```

`durationSec` 只接受 `15`、`30`、`60`。`aspectRatio` 默认 `9:16`。`assetIds` 必须是该账号自己的图片。

可选字段：

| 字段 | 说明 |
|---|---|
| `autoStart` | 布尔，默认 `false`。`true` 表示机器开拍 |
| `styleTemplateId` | 风格卡 id（例如 `tpl_ecommerce_fmcg`、`tpl_pain_solution`），只在机器开拍时用。不带或 `null` = 由写手按商品定 |
| `spokenLanguage` | 片子里说哪种语言：`en-CA`（加拿大英语）、`fr-CA`（魁北克法语）、`zh-CN`（普通话）。不带或 `null` = 按描述猜 |

成功时 `201`，同一键重放时 `200`，`replayed: true`，`taskId` 不变。

```json
{
  "ok": true,
  "taskId": "cm...",
  "briefId": null,
  "status": "awaiting_confirmation",
  "stage": "needs_storyboard",
  "started": false,
  "deliverableUrl": null,
  "failure": null,
  "confirmationPath": "/app/create?machineTask=cm...",
  "replayed": false
}
```

`started: false` 表示还没有视频任务。`briefId` 要等视频真正派发之后才会出现。`autoStart` 告诉你这条是不是机器开拍。

## 机器开拍

```http
POST /api/machine/video-tasks
Authorization: Bearer <MACHINE_VIDEO_API_TOKEN>
Idempotency-Key: bot-2026-11-30-001
Content-Type: application/json

{
  "prompt": "三十秒内讲清这款窗帘怎么一键遮光，开头先给刺眼阳光。",
  "durationSec": 30,
  "assetIds": ["<该账号自己的商品图 id>"],
  "autoStart": true,
  "styleTemplateId": "tpl_pain_solution"
}
```

建任务之前就会拒绝（`400 VALIDATION_FAILED`，`error` 说清原因）：

- `durationSec` 不是 15 或 30（机器开拍不做 60 秒）。
- `assetIds` 是空的：至少要一张该账号自己的商品实拍图。
- `styleTemplateId` 不是现有的风格。

名额：

- 没开通（变量没配或是 0）：`403 FORBIDDEN`，不建任务。可以改成不带 `autoStart` 建任务，再让人去创作台确认。
- 本周用完：`429 RATE_LIMITED`，`retryable: true`，`error` 写明每周上限和「下周一（UTC）恢复」。不建任务。
- 只有真正新建的任务占名额；同一个 `Idempotency-Key` 的重放不占。还没开始建故事板就失败或被取消的任务会把名额还回去；已经出过开场画面的不还。

建好之后响应里 `status: "queued"`、`stage: "auto_pending"`。之后定时任务每分钟推进一次：

1. 复核绑定账号仍然可以开拍（存在、没停用、不是演示账号、客户账号有工作区）。
2. AI 导演写镜头脚本、出一张开场画面，自动确认（写脚本最长约 200 秒）。写脚本失败会自动重试最多 3 次。开场画面没等到结果（画了 45 分钟还没好，或交出去没收到确认）会原样重画一次，这段时间 `stage` 仍是 `storyboard_generating`；第二次还是没等到才停，`failure.code` 是 `PROVIDER_TIMEOUT`。
3. 用和创作台相同的派发开拍：额度检查、幂等登记、供应商提交都是同一份代码。派发的提交标识只由任务号决定：交成过一次，之后只会拿回那一次的结果，不会重复提交、重复扣费。没交成、什么都没留下的（例如视频生成服务暂时接不了单），系统隔 1、3、10、30 分钟用同一个标识再交，连第一次一共最多 5 次，都不成才落 `failed`。
4. 成片合成完成（`finalVideo` 为 READY）就算可交付，`deliverableUrl` 是合成好的成片地址。如果有人做过品牌封装，用封装后的地址。

机器开拍的任务不会出现 `awaiting_confirmation`。`confirmationPath` 仍然返回，只用来在创作台查看。

普通任务（不带 `autoStart`）要人来确认：把 `confirmationPath` 拼到站点域名上交给用户。页面会带上文案。用户需要：

1. 生成故事板（这一步才会调用出图供应商，沿用现有故事板逻辑）。
2. 在故事板面板确认。未确认不会派发视频。
3. 点击生成视频。这一步才是开拍，并走现有额度、幂等和供应商派发。

查询接口不会替用户做这三步。

## 查询

`GET /api/machine/video-tasks/{taskId}`

同一套 Bearer。只读数据库，不向供应商对账，所以进度最多滞后一个现有轮询周期。

`status` 只有这些值：

| status | 含义 |
|---|---|
| `awaiting_confirmation` | 普通任务还没开拍。`stage` 会区分还没故事板、故事板生成中、等确认、故事板失败、故事板已确认但还没点生成 |
| `queued` / `running` | 视频已派发，在排队或生成；机器开拍的任务在开拍前也是 `queued`，看 `stage` |
| `failed` | 视频失败，或供应商是否接单无法确认；机器开拍没开拍就停下也是 `failed` |
| `processing_output` | 片段可能已经生成，但还没到可交付成片。普通任务要品牌封装后才给 URL；机器开拍的任务要合成完成 |
| `deliverable` | 可以交付。`deliverableUrl` 只在这时出现 |
| `cancelled` | 故事板或视频已取消，或成片已下架 |

机器开拍任务在派发之前的 `stage`：

| stage | status | 含义 |
|---|---|---|
| `auto_pending` | `queued` | 排队中，还没开始写镜头脚本 |
| `storyboard_generating` | `queued` | 正在写镜头脚本、出开场画面（包括重画的那一次） |
| `storyboard_approved` | `queued` | 开场画面好了，正在提交视频生成，或在等下一次提交 |
| `auto_failed` | `failed` | 没开拍就停下了，原因在 `failure` 里 |
| `auto_cancelled` | `cancelled` | 开拍前被取消 |

派发之后和普通任务一样（`video_queued`、`video_running`、`output_pending`、`deliverable` 等）。

故事板图片生成成功不是成品。响应里没有供应商任务号、原始报错或密钥。

`failure.retryable: false` 且 `failure.code` 为 `SUBMISSION_ACK_UNKNOWN` 时，表示供应商可能已经接单。不要用同一个或新的请求盲重试，否则可能重复扣费。

这个状态在服务端开了提交对账（环境变量 `SUBMIT_ACK_RECONCILE`）时**可能在约 30 分钟内自己变**：系统按供应商账户余额判断那次超时的提交扣没扣点，必要时用同一个提交标识再提交一次（一条任务最多一次）。之后查询会变成：

- `running`（供应商那边确认在做）→ 照常等成片，最后变 `deliverable`；
- 普通的、可重试的 `failed`（确认没建单）→ 按下表「可重试」那一行处理。

所以 Bot 看到 `SUBMISSION_ACK_UNKNOWN` 后应该**继续轮询查询接口 30 分钟**，30 分钟后还是它再转人工。任何时候都不要自己重试。

### 机器开拍失败了怎么办（给 Bot）

`failure` 是 `{ code, message, retryable, action }`，`message` 可以直接转给人看。按 `action` 处理：

| 情况 | 常见 code | Bot 应该做什么 |
|---|---|---|
| `action: "fix_request"` | `VALIDATION_FAILED`、`QUALITY_BLOCKED` | 改描述或换商品图，用**新的** `Idempotency-Key` 重新创建 |
| `retryable: true`、`action: "retry"` / `"wait"` | `SERVICE_UNAVAILABLE`、`PROVIDER_TIMEOUT`、`RATE_LIMITED` | 过一会儿用**新的** `Idempotency-Key` 重新创建（系统已经自己重试过几次了） |
| `action: "view_usage"` | `QUOTA_EXCEEDED` | 本月视频额度用完了，告诉人，不要重试 |
| `SUBMISSION_ACK_UNKNOWN` | — | **不要重试**，可能已经扣费。继续轮询 30 分钟（服务端对账可能把它变回 `running` 或可重试的失败），还是它再转人工核对 |
| 画面拍好了、最后的合成没完成（`action: "contact_support"`） | `PROVIDER_ERROR` | 转人工：账号本人到成品库打开这条片就能接着合成。**不要重新创建**，那会从头再拍一遍 |
| 其余 `contact_support` | `FORBIDDEN`、`INTERNAL_ERROR` | 转人工 |

没开拍就停下的任务（`auto_failed`）不会再被系统推进；重新来一次就是新任务（会再占一个名额）。

已经开拍、之后变成 `failed` 的任务，后来仍可能变成 `deliverable`：系统在之后三天里还会继续核对那条片到底做成没有，账号本人也可以在成品库里点重试。所以重新创建任务之前，先查一次最新状态。

## 幂等

`Idempotency-Key` 必填，1–200 字符，按绑定账号隔离。

- 同一账号、同一键、同一文案和参数：返回原来的 `taskId`，不会再建一条。
- 同一键但文案、时长、画幅、口播或素材不同：`409 IDEMPOTENCY_CONFLICT`。
- 并发提交由数据库唯一约束收口，后到的请求回读胜出的那一条。

- `autoStart` 和 `styleTemplateId` 只在 `autoStart: true` 时算进参数比较，`spokenLanguage` 只在带了的时候算；不带它们的老请求，老的键照旧回放。
- 任务取消之后，原来的 `Idempotency-Key` 会被腾出来，可以用它重新提交一条新任务。

创建本身不扣款。重复创建不会重复出图或出视频。创作台的派发和机器开拍的派发都使用原来的派发幂等，`ACK_UNKNOWN` 的保护也不变。

## 取消

`POST /api/machine/video-tasks/{taskId}/cancel`，同一套 Bearer，不需要请求体。只能取消自己的任务，别人的一律 404。

| 任务在哪一步 | 结果 |
|---|---|
| 机器开拍排队中 | 取消，不会再开拍；名额还回去 |
| 正在出开场画面 / 开场画面好了还没派发 | 停掉故事板（已经出好的图保留），不会再开拍；名额不还 |
| 开场画面好了，在等下一次提交（视频生成服务刚才接不了单） | 取消，不会再开拍；名额不还 |
| 正在提交视频生成的那一两分钟 | `409 INVALID_STATE`，过一分钟查询状态后再取消 |
| 视频已经在生成，或者拍完了正在合成 | 和成品库的「取消」是同一个：停掉生成或合成，素材保留，额度按原规则返还 |
| 已出片 / 已失败 | `409 INVALID_STATE`，已经结束，不用取消 |
| 普通任务还没建故事板 | `409 INVALID_STATE`，什么都没开始，不会产生费用 |

成功返回 `200` 和当前任务状态（`status: "cancelled"`）。重复取消也是 `200`。素材和描述都保留；任务的 `Idempotency-Key` 被腾出，可以重新提交。

## 完成回调

只对机器开拍的任务，只在配好 `MACHINE_VIDEO_CALLBACK_URL` 和 `MACHINE_VIDEO_CALLBACK_SECRET` 时发。请求里不能指定回调地址。

任务第一次到达 `deliverable`、`failed` 或 `cancelled` 时，系统发一次：

```http
POST <MACHINE_VIDEO_CALLBACK_URL>
Content-Type: application/json
X-Aivora-Timestamp: 1796032800
X-Aivora-Signature: sha256=<hex>
X-Aivora-Delivery: vtf_<24 位十六进制>

{
  "event": "video_task.finished",
  "taskId": "cm...",
  "status": "deliverable",
  "stage": "deliverable",
  "deliverableUrl": "https://...",
  "failure": null,
  "occurredAt": "2026-11-30T10:00:00.000Z"
}
```

- 对方回 2xx 算送到。不跟随跳转，10 秒超时。
- 没送到按 1、5、15、60、180 分钟后重试，5 次重试都失败就放弃（查询接口照常可用）。
- 同一任务、同一状态的 `X-Aivora-Delivery` 不变，按它去重。
- 派发后 7 天还没到终态就不再盯着发回调。
- 服务端开了提交对账时，`failed` + `SUBMISSION_ACK_UNKNOWN` 的回调会**先压着**，等对账窗口（失败后约 30 分钟）过了、结果不会再变才发；期间变回 `running` 就不发 failed，等真正的终态。
- 每个任务只发第一个终态。发过 `failed` 之后这条片又做成了（事后核对发现做完了，或账号本人点了重试），**不会再补发** `deliverable`，要靠查询接口拿到。没开对账时先发出去的 `failed` + `SUBMISSION_ACK_UNKNOWN` 也一样——Bot 收到它要按上面的说法继续轮询 30 分钟。

验签：

1. 取原始请求体字节 `rawBody`（不要先解析再序列化）和 `X-Aivora-Timestamp`。
2. 计算 `HMAC-SHA256(secret, timestamp + "." + rawBody)` 的十六进制，前面加 `sha256=`。
3. 和 `X-Aivora-Signature` 做常量时间比较；时间戳和现在差超过 5 分钟就拒收，防重放。

```js
const expected = "sha256=" + crypto.createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
const ok = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
```

回调只是通知；以查询接口的结果为准。

## 排查（给运维）

一条任务停在哪、提交那一步是怎么失败的（超时、409、5xx……）、提交前后的余额采样与对账判定，用只读脚本看：

```bash
npx tsx --env-file=.env.local scripts/ops/inspect-machine-task.ts <taskId>
```

不改库、不调供应商；输出里没有密钥、提示词正文，供应商任务号只显示有没有。服务端日志搜 `[machine-auto]`（驱动器）与 `[ack-reconcile]`（提交确认未知的对账）。

## 错误码

失败体为 `{ ok: false, code, error, retryable, action }`。

| HTTP | code | 何时 |
|---|---|---|
| 401 | `AUTH_REQUIRED` | 没带凭证或凭证不对。`CRON_SECRET` 也不能用 |
| 503 | `SERVICE_UNAVAILABLE` | 机器凭证未配置，或和 `CRON_SECRET` 配成了同一个值 |
| 400 | `VALIDATION_FAILED` | 文案或参数不合法 |
| 400 | `IDEMPOTENCY_KEY_REQUIRED` | 缺少提交标识 |
| 403 | `FORBIDDEN` | 绑定账号不存在、已停用，或是演示账号；或机器开拍没开通 |
| 404 | `RESOURCE_NOT_FOUND` | 任务或素材不存在，或属于别的账号 |
| 409 | `IDEMPOTENCY_CONFLICT` | 提交标识已被另一份参数占用 |
| 409 | `INVALID_STATE` | 取消时：正在提交视频生成，或任务已经结束 |
| 429 | `RATE_LIMITED` | 机器开拍本周名额用完 |
| 500 | `INTERNAL_ERROR` | 未预期的失败。响应不包含内部原因 |

## Grok Bot 接入还缺什么

- 先在目标库执行迁移（`npm run db:migrate:deploy`），再部署这份代码：`20261108120000_machine_video_task`、`20261130120000_machine_video_automation`（机器开拍），以及上传商品图用的 `20261130130000_machine_asset_upload`。本仓库的改动没有做这两步。
- 配置 `MACHINE_VIDEO_API_TOKEN` 和 `MACHINE_VIDEO_API_USER_ID`；要机器开拍再配 `MACHINE_VIDEO_AUTO_START_WEEKLY_LIMIT`，要回调再配回调的两个变量。改完重新部署。Bot 要保存站点根地址才能拼 `confirmationPath`。
- 不开机器开拍时，Bot 没有确认和开拍能力，用户必须登录创作台完成故事板确认和生成；普通任务的 `deliverableUrl` 仍依赖品牌封装。
- 回调只发给机器开拍的任务；普通任务 Bot 自己轮询查询接口。
- 开拍当刻如果额度不足，派发会按原逻辑拒绝（机器开拍落 `auto_failed`、`QUOTA_EXCEEDED`）。创建任务时看不出来。
- 不包含抖音发布、审核状态或作品指标。
