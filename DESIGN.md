---
name: Aivora
description: 小商家用商品照片做视频广告的工具。整站一个基调：窗边的一张木桌，白墙，自然光。
colors:
  wall: "#f5f3ee"
  wall-deep: "#ece8df"
  paper: "#ffffff"
  paper-sunken: "#f7f5f1"
  paper-raised: "#f0ede6"
  paper-active: "#e4dfd5"
  stage: "#1d1e20"
  ink: "#16181d"
  ink-2: "#454a54"
  ink-3: "#646871"
  ink-hover: "#32363f"
  lake: "#2b5c87"
  spruce: "#2c6848"
  ochre: "#855600"
  brick: "#b3312c"
  plum: "#6d4a9c"
typography:
  display:
    fontFamily: "Archivo, PingFang SC, Microsoft YaHei, Noto Sans CJK SC, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontSize: "21px"
    fontWeight: 600
  subhead:
    fontSize: "17px"
    fontWeight: 600
  body:
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.55
  meta:
    fontSize: "13px"
    fontWeight: 400
rounded:
  sm: "6px"
  md: "10px"
  lg: "14px"
  card: "20px"
  prompt: "24px"
  pill: "999px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.pill}"
    height: "40px"
  button-outline:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    height: "40px"
  card:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.card}"
---

# Aivora 的界面

首页那张照片定了整站的样子（2027-01-02）：冬天的白天，窗边一张浅色木桌，商品、手机、一杯咖啡，白墙上写着一句话。
登录之后还是同一间屋子：墙的颜色、白纸、墨色的字，商品照片和片子是屋里唯一鲜艳的东西。
用它的是开小店的人，常在两件事的空当里用手机打开。看一眼就要知道现在怎么样了、下一步点哪儿。

颜色、圆角、影子、字号只写在 `src/styles/tokens.css`，材质在 `src/app/globals.css`。有测试守着：
`exchange-design-system`、`design-system-closure`、`editorial-source-compliance`。

## 颜色

底色三档，由深到浅：侧栏 `--bg-deep`、墙 `--bg`（页面底色，也是首屏照片里那面墙）、白纸 `--surface`（卡片和表单）。
白纸上面再分三档：下沉 `bg-sunken`、抬起 `bg-raised`（悬停、小标签）、选中 `bg-active`。

字是墨色的，三档：`text-foreground`、`text-muted-foreground`、`text-tertiary`。第三档只写可看可不看的话，不放在 `bg-active` 上（对比度不够）。

别的颜色都在说事情，不做装饰：

| 颜色 | 变量 | 说的是 |
|---|---|---|
| 湖蓝 | `--accent` | 正在进行、当前这一项、链接、焦点 |
| 云杉绿 | `--success` | 做好了 |
| 赭石 | `--gold` | 需要你处理、快用完了 |
| 砖红 | `--danger` | 没做成、收不回来的动作 |
| 李紫 | `--iris` | AI 生成的标注 |

主按钮是墨色实底白字，一屏一个。选中的那一项用湖蓝的边和勾，不用实底按钮的样子。

片子和照片没到之前先占着自己的长宽比，底是浅色 `bg-active`：亮的页面上不留黑块。深色 `--stage` 只用在放大看画面、垫白色 Logo。
商家的 Logo 有深有浅，底板由 `src/components/brand/use-logo-plate.ts` 看图来挑，不写死一种。

## 标识

「Aivora」这几个字从 Archivo 描出来；A 没有横杠，里面斜靠着一张竖着的 9:16 画面，和 A 的左腿平行。只有一种颜色，跟着字走（`currentColor`）。
一律用 `src/components/ui/logo.tsx` 的 `<Logo height>`：首页顶栏、登录页 24，侧栏 22，手机顶上 20。不拉伸、不描边、不加底，四周留出不少于字高一半的空。
浏览器标签页和手机桌面上的图标是墙色的方块，上面只有那个 A。

## 字

一套字体：英文和法文 Archivo，中文用设备自带的（苹方、微软雅黑、思源黑体），不下载中文网页字体；只有出片前的字幕预览用 Noto Sans SC，成片里烧的就是它。数字等宽对齐（`tabular-nums`，全站默认）。不用等宽字体，不把字母全改成大写。

五档字号：说明 13、正文 15、小标题 17、区块标题 21、页面标题 30（`.x-display`）。首页大标题另有一组 `--show-text-*`。
字重两档：正文 400，标题 600；按钮和标签 500。

标题自己说清楚，上面不加小字。长段文字最宽 64 个字符。中文标题只在标点后面换行，不把词拆成两半（`.x-display`、`.show-title`）。

三种语言里法语最长，比中文宽一倍多：按钮和标签不写死宽度，长词能换行，360px 宽的手机上三种语言都不横着滚。

## 材质

- `.x-panel`：一张白纸，细边，很淡的影子。圆角 20。纸里面不再套纸，要分块就用 `bg-sunken` 或一条细线。
- 浮层（弹窗、菜单）：白底，影子离得远一点。后面那一层压暗，不模糊。

全站没有毛玻璃、没有发光、没有渐变底。影子是暖的，只说明它贴着墙还是浮着。

按钮和小标签是药丸形；输入框 10，纸里的块 14，卡片 20，首页那几张大纸 24。

## 版式

页面只有一栏主线，要紧的在最上面。留白比分隔线管用；一页里同样分量的块不超过三个，剩下的折起来。

- 电脑上只有左边 240px 的侧栏，没有顶栏；手机上是顶上一行（标识、头像）加底部一排。
- 页头用 `src/components/exchange/page-header.tsx`：`WorkspacePage` 的标题就是侧栏上那个词，一句话说这页能做什么，右边放主按钮；详情页用 `PageHeader`。
- 不摆数字格。这个月还剩几条写在侧栏底部，别的数字跟着它说的那件事走，写在句子里。
- 空的时候说现在没有什么、怎么才会有，最多给一个描边按钮，不画假的卡片。

窗口分几种，都是 `globals.css` 里的变体，不在组件里另写宽度。它们按 rem 算：浏览器里把字调大的人放得下的东西更少，会早一点换成窄的那一套。
下面写的是平常字号（1rem = 16px）时的像素：

| 变体 | 什么时候 | 用来 |
|---|---|---|
| `desk` | 宽 1024 以上、高 500 以上 | 摆侧栏（竖着的平板和手机一样：顶上一行、底部一排） |
| `hand` | `desk` 以外的 | 手机那一套导航 |
| `beside` | 宽 1024 以上，或者横着拿的手机 | 片子在左、说明在右 |
| `pair` | 宽 1180 以上 | 内容区分左右两栏（创作第一步、成品库的「正在做」和「还没开拍」） |
| `squat` | 高不到 500（横着拿的手机、放大到 400%） | 固定的条改成跟着页面走 |
| `gate` | 宽 1024 以上、高 560 以上 | 登录页左边摆那张木桌 |
| `cramped` | 宽不到 320（最窄的手机，或者字调得很大的手机） | 按钮上的字可以折行，别处不用 |

## 控件

同一种选择只用一种样子，都在 `src/components/ui/`：

- 表单里的下拉 `NativeSelect`；一排筛选里的药丸 `SelectPill`（放不下选中的字时用 `shown` 写短的）。都是浏览器自带的下拉，手机上弹系统的选择器。
- 开和关 `SwitchRow`：一句话加一个开关，整行能点。
- 平时不用看的折起来 `Foldout`，折着的时候右边写现在的值。
- 界面语言 `LanguageSwitcher`（`src/components/layout/`），登录前后是同一颗。
- 开拍前看字幕、Logo、落款压在画面上的样子：`PicturePreview`（`src/components/finishing/`），位置和字号读自合成器，不另画一套。

## 状态

状态用 `StatusTick`：记号加一个词，词从 `src/lib/exchange/state-vocab.ts` 取。记号形状各不相同，分不清颜色的人也认得。
其余的说明性小标签用 `Tag`。

「正在生成」的那一格有一圈走动的细光（`.x-beam`、`data-beam="row"`），侧栏的「成品库」旁边和成片页的步骤里有一个小点（`.x-live`）。别处都不动。

时间一律用 `LocalTime`，按看的人所在的时区写。

## 按下去要有回话

- 等结果的按钮用 `<Button busy>`，不用 `disabled`：焦点留在原处。
- 结果写在按钮旁边：开始了写正在做，做完写做好了，没成写原因和下一步。
- 填错的话写在那一格下面，焦点带过去（`reveal()`）。打过的字不能丢；填过字的窗口，关之前先问。
- 要再确认一次的事用 `ConfirmDialog`，按钮写动作本身（「归档」「停用」），不写「确定」。不用 `window.confirm` / `alert` / `prompt`。

## 手机

能点的至少 44px，输入框的字 16px（再小 iPhone 会把整页放大）。`globals.css` 里有一条全站规矩，组件用 `--control-height` 和 `text-body` 就跟着走。
页面不横着滚；表格在自己的框里滚。

## 动

120 / 200 / 300 毫秒三档，只用来交代「变了」：换页时标题马上到位，「正在打开」那一行晚三分之一秒才出，悬停换底色，弹窗淡入。
首页会动的只有手机里那条片子，旁边有停下来的按钮。系统开着「减少动态」时全都停住。

## 怎么说话

说「你」，说人会说的话：视频、照片、开场画面、片尾落款。不说「故事板、派发、线路」这些内部叫法。
几句话拼成一段用 `sentences()`（`src/i18n/format.ts`）：英语、法语中间空一格，中文不空。
写明实际用的模型：出片 Seedance 2.5，开场画面 GPT Image 2，写脚本的是 AI 导演。
三种语言的词表和哪些话不能说：`docs/brand/CANADA_POSITIONING.md`。
