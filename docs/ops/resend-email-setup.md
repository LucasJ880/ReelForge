# 开通邮件提醒（Resend）

Aivora 的邮件都已经写好，只差一个发信账号。配好就自动开始发，不用再开别的开关：

| 邮件 | 发给谁 | 什么时候 |
|---|---|---|
| 片子做好了 | 提交这条片的商家 | 可以观看、下载之后一两分钟内。一条片只发一封，换字幕、重做一段不再发 |
| 片子没做成 | 提交这条片的商家 | 这一轮失败、额度退回满 5 分钟之后。重试后又失败，会再发一封 |
| 找回密码 | 账号的注册邮箱 | 在 `/forgot-password` 申请时。链接 30 分钟内有效、只能用一次 |
| 新询盘 | 该工作区的 owner | 商家询盘页有人留资时。owner 被停用时改给创始人一条提醒，不带访客的任何信息 |
| 试点申请 | 创始人 | 落地页有人提交时 |
| 团队告警 | 创始人 | 没配群机器人（`OPS_ALERT_WEBHOOK_URL`）、或机器人没收下时。同一类告警半小时最多一封 |

没配之前：片子照常出，只是商家不知道做好了或没做成；询盘和试点申请照常入库，后台都能看到；
找回页会请用户写信到对外联系邮箱（`src/lib/config/contact.ts`），由人工核对后在后台重置；
群机器人也没配的话，出了事没有人会被通知，只进运行日志。

## 一、在 Resend 建账号和发信域名（约 15 分钟 + 等 DNS 生效）

1. 打开 <https://resend.com>，用 `lucas@sunnyshutter.ca` 注册（免费档：每天 100 封、每月 3,000 封，够试点期用）。
2. 左侧 **Domains → Add Domain**。建议用子域名，不影响主域收发邮件：
   - 有 Aivora 自己的域名就用它，例如 `notify.<aivora 域名>`；
   - 没有就先用 `notify.sunnyshutter.ca`。
   Region 选 **North America**（us-east-1）。
3. Resend 会列出 3–4 条 DNS 记录（MX、SPF 的 TXT、DKIM 的 `resend._domainkey` TXT，可选 DMARC）。
   到 `sunnyshutter.ca` 的域名服务商（DNS 管理后台）**逐条原样添加**，然后回 Resend 点 **Verify DNS Records**。
   通常几分钟到一小时变成 Verified。
4. 左侧 **API Keys → Create API Key**：Permission 选 **Sending access**，Domain 选刚验证的域名。
   复制以 `re_` 开头的 key（只显示一次）。

## 二、在 Vercel 填环境变量（约 3 分钟）

Vercel → 项目 **reelforge** → **Settings → Environment Variables**，环境勾 **Production**：

| 变量 | 填什么 |
|---|---|
| `RESEND_API_KEY` | 上一步复制的 `re_…` |
| `EMAIL_FROM` | `Aivora <notify@notify.sunnyshutter.ca>`（@ 后面必须是第 2 步验证过的域名） |
| `AIVORA_FOUNDER_EMAIL` | 可不填：代码默认就是 `lucas@sunnyshutter.ca`。试点申请与团队告警发到这里 |
| `APP_BASE_URL` | 有自己的域名就填它（如 `https://<域名>`），邮件里的链接都从它拼。不填用 Vercel 的生产域名；从不取请求的 Host 头 |
| `VIDEO_EMAIL_NOTIFICATIONS` | 不用填。填 `off` = 成片邮件一封都不发，别的邮件照常 |

保存后在 **Deployments** 里对最新一次部署点 **Redeploy**（环境变量要重新部署才生效）。

## 三、验证

在生产落地页 <https://reelforge-delta.vercel.app/#pilot-apply> 用自己的另一个邮箱提交一次试点申请，
`lucas@sunnyshutter.ca` 应在 1 分钟内收到「试点申请」邮件。收不到的话：先看 Resend 后台 **Emails** 里有没有这封
（有 = 被收件箱拦了，去垃圾箱找；没有 = key 或 `EMAIL_FROM` 填错，检查域名是否 Verified）。

成片邮件等团队下一次自己出片时顺便核对，不用为它专门花一条片的点数：提交后关掉页面，做好之后一两分钟内应该收到一封。
没收到就在 Vercel 日志里搜 `"scheduler":"video-notifications"`，看 `details` 里的 `outcome`：
`disabled` = 发信、站点地址或 `AUTH_SECRET` 没配齐，或者总闸关着；`no_table` = 迁移还没执行；`ok` = 在正常跑，再看 `sent` / `retrying` / `failed` 各几封。

## 四、成片邮件的规矩

- 先执行迁移 `20261231200000_film_notification_and_auto_retry`（`npm run db:migrate:deploy`）。表没建时这个功能是空操作。
- 不补发：开通之前出的片一封都不发。
- 不发给：机器任务（它们走签名回调）、演示 / 测试 / 已停用的账号、自己关掉了这类邮件的账号，以及商家自己取消的片。
- 语言按账号上次用的界面语言，没有记录就按这条片的语言，再没有就用英文。文案在 `src/i18n/film-email-copy.ts`。
- 页脚有一个不用登录就能关掉这类邮件的链接（`/privacy/film-emails`）。点开只是看，按了按钮才关，收件箱的安全扫描不会误关。
- 每一封在表 `VideoNotification` 里有一行（状态、试了几次、没发的原因），日志搜 `[film-email]`。
- 一条片一封。免费档一天 100 封，快用满时在 Resend 升级，否则超出的那几封要等重试：隔 1、5、30、60、120、240、480 分钟各再试一次（前后约 16 小时），还不行就不发了。
- 试到最后也没发出去时有一条运维告警 `film_email_given_up`。它不走邮件（邮件服务正停着），所以要配 `OPS_ALERT_WEBHOOK_URL` 才有人收到；没配的话只有错误日志里的一行，外加站外拨测盯的 `/api/health?check=scheduler` 回 503，直到又有一封发出去了、或者过了 24 小时（带密钥看 `filmEmailsGivenUp` 是几封）。
- 页脚现在写的是品牌名和联系邮箱，没有公司通信地址：仓库里没有这个信息，要加上就告诉开发。

## 说明

- 对外联系邮箱（隐私页、条款页、试点表单与成品库的「联系支持」）已统一为 `lucas@sunnyshutter.ca`，
  源头是 `src/lib/config/contact.ts`；以后要换，改 Vercel 的 `AIVORA_CONTACT_EMAIL` 即可，不用改代码。
- 不要把 `re_…` key 发在聊天或提交进代码仓库。
