# 处理隐私请求（查看、更正、导出、删除）

隐私页对客户说的是：写信到对外联系邮箱就能申请访问、更正、导出或删除；我们先核实身份，**30 天内**办完；
必须留下的记录，会告诉他是哪些、为什么。这份文档是照着做的步骤。

两个脚本都直接连生产库，只由有生产库权限的人跑。缺省只看不动，加 `--apply` 才真的做。

| 要做的事 | 命令 |
|---|---|
| 导出 | `CONFIRM_PRODUCTION_DB=ops:export-account npm run ops:export-account -- --email someone@example.com` |
| 删除 | `CONFIRM_PRODUCTION_DB=ops:erase-account npm run ops:erase-account -- --email someone@example.com` |

指定一个人有三种写法，只能用一种：

- `--email`：账号，连同他用这个邮箱留过的询盘和试用申请。邮箱不分大小写。
- `--phone`：没有账号、只留了电话的人。号码怎么写都行。
- `--user-id`：重跑，或者两个账号的邮箱只差大小写、脚本不肯猜的时候。

## 一、收到请求先做的事

1. **从收到那天起算 30 天**，当天回一封「收到了」（文末有模板）。
2. **核实是本人**，核实之前什么都别给、别删：
   - 有账号：请求要来自注册邮箱。从别的地址写来的，回信到**注册邮箱**请他确认，不要回到来信的地址。
   - 没账号，只留过询盘或申请过试用：回信到他当时留的邮箱，或者打他当时留的电话。
   - 替别人提的：要本人用上面的办法确认一次。
   - 不要向他要密码、验证码或证件照片。
3. **记一笔**：账号编号（没有账号就写「访客」）、请求是什么、收到和办完的日期、谁办的。不写姓名和邮箱。
   这份登记要留着：数据库恢复过历史快照的话，要照着它把做过的删除重跑一遍。

## 二、导出

1. 跑一遍不带 `--apply` 的，看账号对不对、每样有多少。
2. 加 `--apply`，文件写到 `.aivora-private/privacy/`（不进 git，只有本机当前用户能读）。
3. 发到核实过的邮箱，然后**把本机这份删掉**。文件里的图片和成片是地址，谁拿到都能打开，所以只发给本人。

文件里有：他的资料、商品、品牌、上传的素材、成片、脚本、收到的询盘、反馈、每月用量。
没有放进去的：内部的提示词和方案、报错、成本、分段的半成品、密码和登录凭据。他问起来就照实说有这几类、为什么不给。

## 三、更正

- 他自己能改的：商品（侧栏「商品」）、品牌资料（侧栏「品牌」）、询盘页上的店铺信息（`/app/leads`，侧栏里没有入口，把地址给他）。
- 要我们改的：注册邮箱和名字，产品里没有改的地方。由有库权限的人改 `AdminUser` 那一行；
  新邮箱写成小写，先确认没有别的账号在用（不分大小写），改之前在**新旧两个邮箱**都确认过。

## 四、删除

1. 先告诉他：删了不能恢复，要留的片子先下载。给他几天时间，导出文件里有每条片的地址，删完就打不开了。
2. 跑一遍不带 `--apply` 的，它会列出：要清的行、要删的每一个文件、说不准是不是他的文件、别处的地址、要告诉的商家。
3. 「说不准」的那几个文件看一眼。脚本不会删它们：它们只在他写的文字里被提到，或者登记在别人名下，
   或者是首页和模板用的公开素材。确定是他的，就在 Vercel 后台 Storage → Blob 里按路径手动删。
4. 加 `--apply`。中途断了不要紧，原样再跑一遍。

脚本会拦下这几种情况：内部账号和演示账号、名下有全站共用的品牌包、还有片子没做完、没有配存储密钥。
片子没做完就等它结束（最迟 12 小时），或者请他自己取消。

### 删什么、留什么、为什么

| 东西 | 怎么处理 | 为什么 |
|---|---|---|
| 账号 | 停用，邮箱换成 `erased-<编号>@erased.invalid`，名字和付费编号清空，密码换成随机的 | 行要留着，用量和成本挂在它下面 |
| 他写的文字、脚本、商品、品牌、工作区资料 | 清空 | 个人内容 |
| 上传的素材、开场画面、成片（每一版）、发布素材 | 文件从存储里删掉，行里的地址清空 | 个人内容 |
| 内部的提示词、方案、报错 | 清空 | 里面夹着他写的描述 |
| 他收到的询盘；他留给别的商家的询盘；试用申请 | 清空并归档 | 个人内容 |
| 编号、日期、状态、每月用量、每条片的成本、供应商的任务号 | 留 | 对账、统计、查有没有多扣；离开上面那些，认不出是谁 |
| 同意过哪一版条款、什么时候；询盘和申请的同意记录 | 留 | 证明当时同意过，里面没有名字和联系方式 |

**和 CLAUDE.md §4「业务数据只归档不物理删除」的关系**：数据库的行一条都不删，所以统计和对账不受影响；
行里的个人内容和存储里的文件是真的没了。这是隐私页答应过客户的，只在核实过身份的请求上做，平时清理数据不许用这个脚本。

哪张表的哪一列怎么处理，写在 `src/lib/services/account-privacy-records.ts`。以后加了新的文字列、或者多了一处写文件的地方，
`tests/account-privacy.test.ts` 会不过，逼着写清楚。

### 脚本找不到的

- **2027 年 1 月之前重新套过品牌的旧版本**（`renders/final-videos/brand-…-branded/`）：那时路径里没有成片的编号，行里只记着最新一版，只有最新一版会删。之后的每一版都找得到。
- **以前合成时用过一次的片尾卡**（`renders/brand-end-cards/`）：文件名是内容的哈希，里面有品牌名和联系方式，看不出是谁的。2027 年 1 月起套品牌和抖音发布包的尾卡不再存上去。
- **供应商临时存着的结果**：不在我们的存储里，按他们自己的周期过期。

## 五、跑完之后

脚本做不了、要手动做的：

1. **过几分钟再看一遍**：用 `--user-id <编号>` 再跑一次，不带 `--apply`，应该是「要清空个人内容的行 0，要删的文件 0」。
   他当时要是开着页面，可能刚好又存了东西。
2. **创始人邮箱**：试用申请会发一封提醒到这里，里面有他填的内容。按他的邮箱和名字搜出来删掉。
3. **告诉商家**：他给哪些商家留过询盘，脚本会列出来。询盘是商家收的、我们代存，商家的邮箱里还有一份，请他们也删。
4. **已经发到社交平台的片子**：在他自己的账号里，只有他能删，回信里提一句。
5. **会自己过期的**：数据库的历史快照（Neon 后台看保留几天）、托管日志（Vercel）、发信记录（Resend）、
   存储的缓存（文件删掉之后，旧地址可能还能打开一小会儿）。不用手动处理，回信里说明。
6. **供应商那边的副本**：出片、出图、写脚本时发过去的图和文字，按各家的保留周期处理。客户明确要求时，写信给对应的供应商。
7. **付款**：现在没有接付款。以后接了 Stripe，要同时在 Stripe 后台处理这个客户。
8. **回信**：告诉他删了什么、留了什么、为什么（下面有模板），再把登记表填完。

恢复过数据库的历史快照之后，把登记表里恢复点之后做过的删除**全部重跑一遍**，不然删掉的内容又回来了。

## 六、还要知道的

- 2026-11-17 之后、这份文档上线之前注册的账号，库里记的条款版本是 `terms-2026-10-25`，页面上给他们看的其实是 11-17 那一版。
  旧记录没有改写；要说明某人同意的是哪一版，以注册日期为准。
- 新上传的照片会自动去掉拍摄地点和设备信息。**以前上传的照片、所有上传的视频没有处理过**，里面可能还有。
- 登录、注册、找回密码的限流计数里只有单向哈希，31 天没动过就删。

## 七、回信模板

把 `<…>` 换掉再发。

**收到了**

> Hi <name>,
>
> We received your request on <date> to <see / correct / export / delete> your information. Before we do anything, please reply
> to this email to confirm the request is yours. We will finish within 30 days of <date>.

**导出**

> Hi <name>,
>
> Your export is attached. It lists your account, products, brands, uploads, films, scripts and inquiries. Each file has a link.
> Anyone with a link can open it, so please keep the export private.
>
> It leaves out our internal working notes, error messages, costs, unfinished film parts and sign-in credentials.

**删除之前**

> Hi <name>,
>
> We are ready to delete your account. This can't be undone. Please download any films you want to keep before <date>. We will
> delete everything after that.

**删除完成**

> Hi <name>,
>
> Your account is closed. We deleted your uploads and films, and cleared your name, email and everything you wrote.
>
> We kept the dates, status, usage and cost of past work, and the record of which terms were accepted. We need these for our
> bookkeeping, and they no longer show who you are. Database backups and technical logs expire on their own schedule.
>
> Films you already posted on social media are in your own accounts, so only you can remove them.
> <If you left an inquiry with another business on Aivora, we cleared our copy and told that business.>

**给商家**

> Hi <business>,
>
> Someone who left an inquiry on your Aivora page on <date> asked us to delete their information. We have cleared it from your
> inquiry list. You may still have a copy in your email or notes. Please delete that too if you no longer need it.
