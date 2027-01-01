# 机器上传素材接口

给 Grok Bot 或其他外部自动化使用。只做一件事：把一张商品图放进机器凭证绑定账号的素材库，返回 `assetId`。拿到的 `assetId` 填进 [机器视频任务接口](machine-video-api.md) 的 `assetIds`。

只收图片：png、jpg、webp。类型按文件内容（文件签名）判断，不看文件名、不看声明的类型、不看对方网站回的 `Content-Type`。存下来的图和账号本人在创作台上传的图完全一样：同一个桶、同一个目录规则、同一个大小上限、同一份上传额度。

## 配置

沿用机器视频任务的那把凭证，不另配令牌：

| 变量 | 作用 |
|---|---|
| `MACHINE_VIDEO_API_TOKEN` | 机器凭证。只放在 `Authorization: Bearer` 里；不能和 `CRON_SECRET` 相同 |
| `MACHINE_VIDEO_API_USER_ID` | 这把凭证唯一能操作的账号 id |
| `MACHINE_ASSET_UPLOAD_RATE_LIMIT_PER_HOUR` | 可选。每个账号每小时最多新上传几张，缺省 `60`（取值 1–1000）。重放不计数 |

凭证没配好时返回 503，凭证不对返回 401，响应里不出现变量名。绑定账号是演示账号、已停用或不存在时返回 403。

## 迁移

需要迁移 `20261130130000_machine_asset_upload`（只建一张新表 `MachineAssetUpload`，不加外键、不改既有表）。**先迁移，再部署**：表没建好时只有这个接口不可用，其他功能不受影响。迁移只走 `npm run db:migrate:deploy`。

## 两种提交方式

同一个地址 `POST /api/machine/assets`，按 `Content-Type` 区分。两种都必须带 `Idempotency-Key`（1–200 个字符）。

### 方式一：给链接，服务端去下载

```http
POST /api/machine/assets
Authorization: Bearer <MACHINE_VIDEO_API_TOKEN>
Idempotency-Key: bot-2026-11-30-img-001
Content-Type: application/json

{ "sourceUrl": "https://cdn.example.com/products/curtain-01.jpg" }
```

请求体只能有 `sourceUrl` 一个字段，多了算不合法。链接要求见下面的「哪些链接会被拒绝」。

### 方式二：直接传文件

```bash
curl -X POST https://<站点域名>/api/machine/assets \
  -H "Authorization: Bearer $MACHINE_VIDEO_API_TOKEN" \
  -H "Idempotency-Key: bot-2026-11-30-img-002" \
  -F "file=@curtain-01.jpg"
```

字段名必须是 `file`。文件的声明类型可以是图片类型、`application/octet-stream` 或空；明说是视频、音频或别的类型直接 415。

**线上部署在 Vercel，函数请求体上限 4.5MB**：超过的文件在到达接口之前就被平台拦下（返回平台自己的 413，不是本接口的错误格式）。大于 4.5MB 的图请放到公网链接上，用方式一。

## 成功响应

新上传 `201`：

```json
{
  "ok": true,
  "assetId": "cm...",
  "mimeType": "image/jpeg",
  "width": 1080,
  "height": 1440,
  "bytes": 284512,
  "replayed": false
}
```

`mimeType` 是按文件内容认出来的类型（文件名叫 `.png`、内容是 JPEG，就按 JPEG 存）。`width` / `height` 读不出来时为 `null`。响应里不给存储路径和文件地址。

## 幂等

- 提交标识按账号区分。同一个标识、同一份内容再提交：返回同一条素材，状态 `200`，`replayed: true`；不会再下载、再存、再扣额度。
- 「同一份内容」：链接按规范化后的写法比较（主机名大小写、`#` 后面的部分不算差别；查询参数算）；文件按字节比较。
- 同一个标识换了内容（换了链接、或先传链接再传文件）：`409 IDEMPOTENCY_CONFLICT`。
- 同一个标识的上一次请求还没做完（两分钟内）：`409 REQUEST_IN_PROGRESS`，稍后用同一个标识再提交即可拿到结果。超过两分钟没做完的会被新的请求接手。
- 上一次失败了（下载失败、不是图片、存储出错等）：直接用同一个标识重试，不会被当成冲突。

## 限制

| 项 | 值 |
|---|---|
| 类型 | png、jpg、webp（按文件签名） |
| 大小 | 100MB（与人工上传相同）；直接传文件实际受 4.5MB 平台上限 |
| 下载总时长 | 20 秒 |
| 跳转 | 最多跟 3 次，每一跳重新检查 |
| 额度 | 扣「素材上传流量」（`BLOB_UPLOAD_BYTES`），新素材扣一次，重放不扣；运营 / 超管账号与创作台一样免扣 |
| 频率 | 每账号每小时 `MACHINE_ASSET_UPLOAD_RATE_LIMIT_PER_HOUR` 张（缺省 60） |

存下文件之后如果登记失败，文件会被删掉，不留没人认领的文件。

## 哪些链接会被拒绝

服务端下载前自己解析域名，并把连接固定在检查过的地址上（防止域名在检查之后被换成内网地址）。下面这些一律拒绝，返回 `400`「链接指向的地址不允许访问」或「图片链接不合法」：

- 不是 `https`；带了端口（443 以外）；带了账号密码。
- 主机名是 `localhost`、以 `.local` / `.internal` / `.localhost` / `.localdomain` / `.arpa` 结尾、或没有点的单段名字。
- 主机是 IP 写法，或域名解析出的地址里**只要有一个**落在下面的范围：
  - IPv4：`0.0.0.0/8`、`10.0.0.0/8`、`100.64.0.0/10`、`127.0.0.0/8`、`169.254.0.0/16`（含云厂商元数据 `169.254.169.254`）、`172.16.0.0/12`、`192.0.0.0/24`、`192.0.2.0/24`、`192.88.99.0/24`、`192.168.0.0/16`、`198.18.0.0/15`、`198.51.100.0/24`、`203.0.113.0/24`、`224.0.0.0/4`、`240.0.0.0/4`（含 `255.255.255.255`）。
  - IPv6：`::`、`::1`、`2000::/3` 以外的一切（含 `fc00::/7`、`fe80::/10`、`ff00::/8`）、`2001:db8::/32`、ORCHID；IPv4 映射（`::ffff:a.b.c.d`）、NAT64（`64:ff9b::/96`）、6to4（`2002::/16`）、Teredo（`2001::/32`）按里面带的 IPv4 判断。
- 跳转到的地址同样按上面的规则检查。

下载只发 GET，不带 Cookie 或任何凭证，User-Agent 是通用写法，不压缩传输。

## 错误

错误格式与其他客户接口一致：`{ ok:false, code, error, retryable, action }`。错误信息里不出现链接、解析出的地址或对方网站的响应内容。

| 状态 | `code` | 什么时候 | 怎么办 |
|---|---|---|---|
| 400 | `IDEMPOTENCY_KEY_REQUIRED` | 没带 `Idempotency-Key` 或超过 200 字符 | 补上 |
| 400 | `VALIDATION_FAILED` | 请求体不合法、缺 `file` 字段、链接不合法、链接指向的地址不允许访问 | 改请求 |
| 401 | `AUTH_REQUIRED` | 凭证不对 | 核对凭证 |
| 403 | `FORBIDDEN` | 绑定账号是演示账号、已停用或不存在 | 联系运营 |
| 409 | `IDEMPOTENCY_CONFLICT` | 同一个标识已用于另一张图 | 换一个标识 |
| 409 | `REQUEST_IN_PROGRESS` | 同一个标识的上一次请求还在做 | 稍后用同一个标识再提交 |
| 413 | `VALIDATION_FAILED` | 图片超过 100MB | 压缩后再传 |
| 415 | `VALIDATION_FAILED` | 不是 png / jpg / webp 图片，或者图片已经损坏、打不开；或 `Content-Type` 既不是 JSON 也不是 multipart | 换一张完好的图片 |
| 422 | `VALIDATION_FAILED` | 链接下载不到图片（对方返回 404 等）、跳转超过 3 次、下载到的是空内容 | 换成能公开访问的图片本身的链接 |
| 429 | `QUOTA_EXCEEDED` | 本月上传额度用完（带 `resource` / `used` / `limit`） | 联系运营 |
| 429 | `RATE_LIMITED` | 本小时新上传超过上限 | 一小时后再试 |
| 502 | `PROVIDER_ERROR` | 连不上图片所在的网站，或对方返回 5xx / 429 | 稍后重试（`retryable: true`） |
| 503 | `STORAGE_UNAVAILABLE` / `QUOTA_CHECK_UNAVAILABLE` / `SERVICE_UNAVAILABLE` | 存储或额度核对或登记暂不可用；凭证未配置 | 稍后重试；`contact_support` 的找运营 |
| 504 | `PROVIDER_TIMEOUT` | 20 秒内没下载完 | 稍后重试，或改用直接传文件 |
| 500 | `INTERNAL_ERROR` | 其他意外 | 稍后重试 |

## 代码位置

- 路由：`src/app/api/machine/assets/route.ts`
- 业务：`src/lib/services/machine-asset-upload-service.ts`
- 契约：`src/lib/contracts/machine-asset-api.ts`
- 防 SSRF 下载：`src/lib/upload/public-url-fetch.ts`
- 测试：`tests/machine-asset-api.test.ts`、`tests/public-url-fetch.test.ts`
