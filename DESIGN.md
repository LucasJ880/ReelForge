---
name: Aivora
description: 小商家的内容获客与增长操作系统 —— Aivora Exchange 深海交易所（行情终端）
colors:
  abyss: "#04070e"
  abyss-deep: "#020409"
  hull: "#08101d"
  deck: "#0d1729"
  well: "#03060c"
  bridge: "#102340"
  seam: "rgb(110 160 230 / 0.13)"
  seam-strong: "rgb(110 160 230 / 0.24)"
  seam-bright: "rgb(120 210 255 / 0.42)"
  # 2026-10-28 晚学 Runway 工作台深色模式：场与面板（tokens.css --bg / --bg-deep / --surface*）
  field: "#000000"
  side: "#0c0d11"
  panel: "#131416"
  raised: "#1b1e23"
  active: "#2c3037"
  sunken: "#0b0c0e"
  text-primary: "#ffffff"
  text-secondary: "#a1afc5"
  text-tertiary: "#818a9d"
  # 信号色（实时 / 当前 / 链接 / 焦点）：信号青换成长春花蓝
  signal: "#7497fc"
  signal-strong: "#a9bdff"
  signal-soft: "rgb(116 151 252 / 0.14)"
  signal-line: "rgb(116 151 252 / 0.45)"
  # 主行动：唯一的电光蓝紫实底，上面用白字
  primary-fill: "#2c22fa"
  primary-fill-hover: "#4339ff"
  on-primary: "#ffffff"
  iris: "#a08cff"
  gold: "#ffc542"
  gold-soft: "rgb(255 197 66 / 0.14)"
  fill: "#2fe39b"
  fault: "#ff5577"
  fault-soft: "rgb(255 85 119 / 0.14)"
  popover: "#1b1e23"
  overlay: "rgb(1 3 8 / 0.74)"
  edge-light: "rgb(170 215 255 / 0.06)"
  beam-tail: "rgb(116 151 252 / 0.15)"
  shadow-ink: "rgb(0 0 0 / 0.85)"
  well-shadow: "rgb(0 0 0 / 0.5)"
  mask-ink: "#000000"
  brand-tile: "#1b1e23"
typography:
  display:
    fontFamily: "Archivo, Noto Sans SC, PingFang SC, Microsoft YaHei, Noto Sans CJK SC, system-ui, sans-serif"
    fontSize: "32px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  display-desk:
    fontFamily: "Archivo, Noto Sans SC, PingFang SC, Microsoft YaHei, Noto Sans CJK SC, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Archivo, Noto Sans SC, PingFang SC, Microsoft YaHei, Noto Sans CJK SC, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 500
    lineHeight: 1.2
  subhead:
    fontFamily: "Archivo, Noto Sans SC, PingFang SC, Microsoft YaHei, Noto Sans CJK SC, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 500
    lineHeight: 1.35
  body:
    fontFamily: "Archivo, Noto Sans SC, PingFang SC, Microsoft YaHei, Noto Sans CJK SC, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Martian Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "10.5px"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "0.06em"
  data:
    fontFamily: "Martian Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.35
  scale:
    micro: "10px"
    label: "10.5px"
    data: "11px"
    meta: "12px"
    body-desk: "14px"
    clip: "14px"
    body: "15px"
    wordmark: "15px"
    subhead-desk: "15px"
    subhead: "18px"
    title-desk: "20px"
    title: "24px"
    section-desk: "26px"
    section: "32px"
rounded:
  sm: "3px"
  md: "6px"
  lg: "10px"
  brand-icon: "14px"
  pill: "999px"
spacing:
  space-1: "4px"
  space-2: "8px"
  space-3: "12px"
  space-4: "16px"
  space-5: "20px"
  space-6: "24px"
  space-8: "32px"
  space-10: "40px"
  space-12: "48px"
components:
  button-primary:
    backgroundColor: "{colors.primary-fill}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.md}"
    height: "40px"
    padding: "0 16px"
  button-outline:
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    height: "40px"
    padding: "0 16px"
  button-secondary:
    backgroundColor: "{colors.deck}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    height: "40px"
    padding: "0 16px"
  button-destructive:
    backgroundColor: "{colors.fault-soft}"
    textColor: "{colors.fault}"
    rounded: "{rounded.md}"
    height: "40px"
    padding: "0 16px"
  input:
    backgroundColor: "{colors.well}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.md}"
    height: "40px"
    padding: "8px 12px"
  panel:
    backgroundColor: "{colors.hull}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.lg}"
    padding: "20px"
  quote-cell:
    backgroundColor: "{colors.hull}"
    textColor: "{colors.text-primary}"
    padding: "16px 20px"
  dialog:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.lg}"
    padding: "24px"
---

# Design System: Aivora

> **现行规矩速览（2026-11-10 对着 `tokens.css` 与壳层代码核过）——这份文件叠着三段历史，新界面先读这一条，与下文冲突处以本条为准。**
> 三段历史：10-24 Exchange 原文（正文）、10-28 白天学 LibTV、10-28 晚学 Runway。现在线上实际是：
> - **场与面板**：纯黑场 `--bg #000`，面板 `--surface #131416` / 抬升 `#1b1e23` / 下沉 `#0b0c0e`，侧栏与结构条 `--bg-deep #0c0d11`；白 8% 发丝线。
>   没有工程网格。10-28 白天那条写的 `#141414 / #111 / #1a1a1a` 已被当晚取代；frontmatter 里的 abyss / hull / deck 是 10-24 的旧色，只作历史对照。
> - **主行动**：电光蓝紫实底 + **白字**（`--primary-fill #2c22fa`、`--primary-foreground #fff`），一屏一个。正文「亮色上深字」只对成片绿、赢家金这类亮色信号底成立，不适用于主按钮。
> - **信号色**：`--accent` 是长春花蓝 `#7497fc`；正文里所有「信号青」都读作它。成片绿 / 赢家金 / 失败玫红 / AI 鸢尾紫语义不变，颜色仍然只给数据与媒体。
> - **圆角**：控件 6 / 8 / 12，卡片 20，主创作卡 24（旧的 3 / 6 / 10 已不成立）。
> - **面板色的工具类（2026-11-17）**：`bg-surface`（面板）、`bg-raised`（抬升 / 浮在面板上的条）、`bg-sunken`（下沉）、`bg-card` 都在主题里有定义。
>   `bg-surface` 之前漏了定义，写它的地方其实是透明的（主创作卡等露出纯黑场）——新加颜色工具类时先确认 `tokens.css` 的 `@theme` 里有对应的 `--color-*`。
> - **创作页只有一条路，一枚大按钮（2026-12-31 重排）**：商品照片 → 一句话描述 → 口播语言、时长、画幅，别的都收在「更多设置」里、都可以不填
>   （风格、开场方式、商品大小、口播稿与字幕、右上角 Logo、AI 标签、片尾落款）。写好的脚本和两张开场画面出现在同一页，台词点一下就能改。
>   大按钮永远写着下一步要做的事（写脚本 → 挑开场画面 → 开拍），从不灰着不说原因：差什么就把人带到那一项（`src/lib/create/next-step.ts`）。
> - **成片详情页**：主角是视频，手机上必须在第一屏。标题只放第一小句，时长 / 画幅 / 更新时间是标题下的一行；整段描述折叠在视频下面；读数只留需要处理的（失败片段）。
> - **壳层**：240px 分组侧栏 + 细顶栏（搜索、帮助、头像）；移动端是底部 tab 条。侧栏顶部一枚「新建视频」就是创作页的入口
>   （在创作页时标成当前页），下面不再重复列一个「创作」导航项和同名分组标题（2026-11-10 去重）；其余分组是 资产 / 帮助。
>   行情条、实时生产带、状态栏、编号键帽都已退役；数字快捷键 2026-12-31 也去掉了（在输入框外按到数字会突然换页）。
>   批量生产、模板库与行情大屏 `/wall` 2026-11-17 已删。
> - **页面开场**：工作区页面用 `WorkspacePage`（内含 `QuoteHeader`），创作页例外（对话框优先）。**读数规则 2026-11-10 改了**：
>   只放能让人接着做点什么的真实数字（生成中、额度），零照样写零；没有这样的数字就传空数组，读数区整个不渲染——
>   不为「每页都有读数」硬凑。统计口径仍然必填，但收进读数的悬停提示（读屏照常读到），不再单占一行。
>   正文「没有数据的页也要开场读数」「读数墙 2–6 格 + 一行统计口径」作废。
> - **说明文字**：副标题一句话说清这页是干什么的；内部口径、规则解释不进页面正文。
> - **正文字号**：工作区正文 14px（2026-11-10 由 13 调大），说明文字 12px 不变。
> - **三种语言（2027-01-01）**：界面英语、法语、中文，法语最长、比中文宽一倍多：按钮和芯片不写死宽度，长词能换行，360px 宽的手机上三种语言都不横向滚动。
>   文字颜色用 `text-accent`，不用 `text-primary`（黑底对比度只有 2.7:1，有门禁测试）。手机和平板上按钮、下拉、输入框 44px 高，输入框 16px 字（再小 iPhone 会把整页放大）：
>   `globals.css` 里一条全站规矩，组件用 `--control-height` 和 `text-body` 就跟着走，不在组件里另写（有门禁测试）。
> - **Logo 的底**：商家的 Logo 有深有浅，底板跟着它走（`useLogoTile`，和片尾同一条规则）：透明底又多半是白的垫深色（`--brand-tile`），
>   别的垫浅色（`bg-foreground`）。不要写死一种：写死深色，深色 Logo 在黑场上看不见；写死浅色，白 Logo 看不见。
> - **确认**：要用户再点一次才做的事，用 `ConfirmDialog`（`src/components/ui/confirm-dialog.tsx`）：标题写要做的事，正文写后果，
>   确认按钮写动作本身（「归档」「停用」），不写「确定」。`window.confirm` / `alert` / `prompt` 禁用，有门禁测试守着。
> - **按下去要有回话（2027-01-01）**：等结果的按钮用 `<Button busy>`，不用 `disabled`——`disabled` 会让键盘焦点掉到页面开头。
>   结果写在按钮旁边：开始了写「正在做」，做完写「换好了」，没成写原因；表单留在原处，不在商家手底下消失。
>   填错的话写在那一格下面，焦点带过去、滚到看得见的地方（`reveal()`，`src/components/ui/reveal.ts`）；填过字的窗口，关之前先用 `ConfirmDialog` 问一句。
> - **仍然有效**：token 唯一来源 `src/styles/tokens.css`；不做毛玻璃（`.on-media` 例外）、不铺光晕；不加眉题；数字 tabular-nums；
>   状态用 `StatusTick`；状态词只从 `state-vocab` 取；读数口径只从读数注册表与 `exchange-readings` 取。
> - **10-24 留下的几个类名（2026-11-10 对着 CSS 核过，此前这里写的「旧材质残留约 15 个组件」不准）**：
>   `.x-wall` 名字是旧的，样子 10-28 就换了——现在是有间距的卡片网格（每格一张中性卡），是现行材质，可以用；
>   `.x-beam` 是「正在生成」那一格的边框光束，只表示状态，不当装饰；`.x-hatch` 是还没放 Logo 的占位格上的斜纹（欢迎页品牌那一步）；
>   `.x-frame`（角标）10-28 起不画任何东西，2026-11-10 已从样式和三处用法里删掉。正文里关于「1px 接缝行情墙」「角标」的描述作废。

> **2026-10-28 晚 工作区配色改学 Runway 工作台（CEO 点名喜欢；逆向分析 `docs/reference/taste/app.runwayml.com.md`）——与下文冲突处以本条为准。**
> - **场与面板**：纯黑场 `--bg #000` + 分层冷调蓝灰：面板 `--surface #131416`、抬升 `--surface-raised #1b1e23`、按下 `--surface-active #2c3037`、下沉 `--surface-sunken #0b0c0e`。
>   结构条与侧栏 `--bg-deep #0c0d11`（黑上 6.7% 长春花紫叠色），比场**略亮**而不是更深：分层靠亮度，不靠分隔线。
> - **文字**：白 / `#a1afc5` / `#818a9d`，偏蓝的灰，不再是中性灰。
> - **主行动**：唯一的电光蓝紫 `--primary-fill #2c22fa` 实底白字，8px 圆角（不再是白色胶囊）；一屏一个。侧栏选中项是 `--surface-active` 底。
> - **信号色**：实时 / 当前 / 链接 / 焦点从信号青换成长春花蓝 `--accent #7497fc`（黑底 7.6:1）。成片绿、赢家金、失败玫红、AI 鸢尾紫语义不变。亮色实底（如失败玫红）上的字用 `--background`。
> - **圆角**：控件 6 / 8 / 12，卡片 20，主创作卡 `--radius-prompt` 24。
> - 未做：浅色模式（Runway 跟随系统明暗；我们仍只有深色，`color-scheme: dark`）。
> - **创作页对话框优先**（上线审核 §4，学 Runway 首页；布局 2026-12-31 已重排，以最上面那条为准）：不用 `QuoteHeader`，开场是一句轻问句（`.create-hero-title`，400 字重）
>   + 一行紧凑读数（同一读数注册表与色调表 `QUOTE_TONE_CLASS`）+ 一张 24px 圆角提示卡（素材缩略 · 描述 · 帮我写 · 唯一主按钮）；
>   时长 / 画幅 / 模板是卡下 12px 圆角芯片，口播字幕、参考方式、线路收进「更多设置」。其余工作区页面仍按下文用 `WorkspacePage` 开场。

> **2026-10-28 方向调整（Evan：首页学 Seedance 2.5 官网，工作台学 LibTV；「现在的交互和 UI 落伍、复杂」）——进行中。**
> 逆向分析：`docs/reference/taste/seed.bytedance.com.md`、`docs/reference/taste/liblib.tv.md`；计划：`docs/superpowers/plans/2026-10-28-ui-seedance-libtv.md`。
> 已落地（P-UI-1/2）：
> - **场换成中性近黑**：`--bg #141414` / `--bg-deep #111` / `--surface #1a1a1a`，白 8% 发丝线；冷蓝色调与工程网格退役。信号色语义（青 / 绿 / 金 / 玫红 / 鸢尾紫）不变，「颜色只给数据与成片」不变。
> - **公开首页「展厅」**（`src/components/landing/`）：第一幕是傍晚的一家小店（2027-01-02 换掉四段静音氛围片）——橱窗玻璃上贴着两张商品照片、手写「你的照片 → 你的广告」，
>   旁边一块竖屏放着真用 Aivora 做的那条广告，字幕跟访客的语言；深蓝砖墙那一边放一个大标题、一段说明、两颗胶囊，唯一实心主行动是白色胶囊。画面边上写明哪些是 AI 生成的，并有停 / 放按钮。
>   手机上街景在上、字在下，主按钮不用滚就看得到。登录页左半屏是同一幅。第二幕浅灰画廊 `--show-canvas`，每节 = 标题 + 一句话 + 「输入 → 成片」横向轮播。展厅 token 全部以 `--show-*` / `--reveal-*` 住在 `tokens.css`。
> - **毛玻璃只允许出现在视频之上**：`globals.css` 里以 `.on-media` 开头的规则（门禁测试守着），其它地方仍禁止。展厅入场 / 轮播用 `--reveal-*`（600–1200ms，减少动效时关闭）；界面动效 `--motion-*` 仍 ≤300ms。
> - **工作区外壳**：240px 分组侧栏（创作 / 资产 / 获客）+ 顶部唯一白色实心「新建视频」+ 细顶栏（搜索、帮助、头像）；行情条、状态栏时钟、编号键帽退役。
> 未做（P-UI-3/4）：各页的「行情头读数墙」简化、`/app` 做成 LibTV 式开始页、创作页按 商品 / 人物 / 场景 分组的故事板视图、本文件正文重写与视觉基线。下文是 2026-10-24 Exchange 原文，**与上面冲突处以上面为准**。


> 2026-10-24 用户决策：旧版「暖石墨 + 品牌橙 + 毛玻璃」（Aivora Glass）整体退役，不留痕迹；
> 全站换成 **Aivora Exchange（深海交易所）**——交易所行情终端 + 行情大屏，追求科技感与高级感。
> 旧数据保留，旧风格不保留。作用域是整站。
> 唯一 token 来源：`src/styles/tokens.css`；材质层：`src/app/globals.css`；
> 交易所组件：`src/components/exchange/`；方向契约：`src/app/layout.tsx` 的代码注释（`<body>` 上的 `data-design-contract="aivora-abyss-exchange"` 指的就是它）。

## Overview

**Creative North Star: 「增长交易所」**

小商家的出片与获客是一面交易所行情墙：批次是正在成交的委托，成片是持仓，赢家是该加仓的标的。
打开任何一页，商家第一眼看到的是自己的生产线在成交——
什么在生成、什么已成交、什么失败了、哪条在赢——下一笔该下什么单一目了然。

场是一块冷蓝近黑的交易大厅（`abyss` #04070e）；面板是不透明的
hull，以 1px 冷蓝接缝拼成行情墙。**颜色只来自数据与媒体**：信号青是实时、当前与主行动，成交绿是
已完成，赢家金是赢家与需要你处理的数字，玫红只给失败，鸢尾紫只做 AI 标注。光只出现在边缘与
「正在生成」的那一格，不铺在背景里。

整站只做深色（`color-scheme: dark`）。工作区 `/app`（`.desk-theme`）与登录门（`.gate-theme`）共用
同一套颜色与材质，只在**密度**上收紧。

**Key Characteristics:**
- 冷蓝近黑大厅；不做毛玻璃、不铺光晕、不用颗粒
- 不透明面板 + 1px 接缝的行情墙（`.x-wall`），只有外框一个圆角
- 数字一律等宽 tabular-nums
- 颜色只给数据：信号青 / 成交绿 / 赢家金 / 失败玫红 / AI 鸢尾紫
- 每页以「行情头」开场：标题 + 真实读数墙，零就写零，不放示例数字

## Colors

场是冷蓝近黑，颜色是信号：每一种彩色都对应一种数据状态，不做装饰。

### Primary
- **长春花蓝 Signal** (#7497fc, `--accent`；2026-10-28 晚取代信号青 #22e0ff): 实时、当前项、链接。实时点、
  生成光束、焦点环、选中边。黑底对比约 7.6:1。
- **电光蓝紫 Primary Fill** (#2c22fa, `--primary-fill`): 主行动实心（一屏一个），前景白字 `on-primary`，对比约 7.7:1；
  hover `--primary-fill-hover` (#4339ff)。
- **亮长春花 Signal Strong** (#a9bdff, `--accent-strong`): 链接 hover。
- **长春花雾 Signal Soft / Line** (`--accent-soft` 14% / `--accent-line` 45%): 选中底、计数徽章底、角标线、选中边。

### Data Signals
- **成交绿 Fill** (#2fe39b, `--success`): 已成片、已完成、正向读数（「成交」一词只留给询盘）。
- **赢家金 Gold** (#ffc542, `--gold` / `--warning`): 赢家结构、需要你处理的数字（待出图、待处理），也承担警示。
- **失败玫红 Fault** (#ff5577, `--danger`): 失败与破坏性动作。只给失败，不给装饰。
- **鸢尾紫 Iris** (#a08cff, `--iris`): AI 标注（「AI Generated」合规标签）。不做渐变。

### Neutral
- **大厅 Abyss** (#04070e, `--bg`) / **深底 Abyss Deep** (#020409, `--bg-deep`): 场与结构条。
- **面板 Hull** (#08101d, `--surface`) / **甲板 Deck** (#0d1729, `--surface-raised`) /
  **下沉井 Well** (#03060c, `--surface-sunken`) / **舰桥 Bridge** (#102340, `--surface-active`): 面板、hover、输入、选中行。
- **文本** 冰白 #e8f0fc / 钢灰 #91a3bf / 板岩 #7889a8（主 / 次 / 三级，三级只给标签与代码）。
  三级色在面板上 ≥5.3:1、甲板上 ≥5:1、舰桥上 ≥4.4:1——它承载 10.5px 的读数标签，不许再调暗。
- **接缝** `--border` 13% / `--border-strong` 24% / `--border-bright` 42% 的冷蓝发丝线。

### Named Rules
**The Data-Only Color Rule（颜色只给数据）.** 任何彩色都必须对应一种数据状态或一个当前项；
背景、装饰、标题强调不用彩色（登录门宣言的后半句是唯一例外，用信号青）。
**The Dark Ink on Signal Rule（亮色上深字）.** 信号青、成交绿、赢家金上的前景永远是 `--primary-foreground`。
**The Token Closure Rule（token 闭环）.** 颜色、圆角、阴影字面量只允许出现在 `src/styles/tokens.css`。
由 `tests/design-system-closure.test.ts`、`tests/editorial-source-compliance.test.ts`、
`tests/exchange-design-system.test.ts` 机器把关；旧世界残留（`#ff4d00`、backdrop 模糊、glass/editorial
材质名）也有专门的门禁。

## Typography

**Display / UI Font:** Archivo（可变字宽 wdth 62–125，wght 100–900）+ Noto Sans SC（中文，标题与正文同一声音）
**Mono Font:** Martian Mono（可变字宽 75–112.5）——一切代码、时间、计数、标签

### Hierarchy
- **Display** (600, 32px，desk 26px, lh 1.2, ls -0.01em): 页面标题 `.x-display` / `.studio-title`。
- **Title / Subhead** (500, 24/18px，desk 20/15px): 区块与卡片标题。
- **Body** (400, 15px，desk 14px, lh 1.6/1.5；2026-11-10 由 13 调到 14): 正文；长段说明限宽约 62ch。
- **Label** (Martian Mono 500, 10.5px, ls 0.06em, uppercase, 三级色): `.x-label`，读数与列头的标签。不是眉题。
- **Data** (Martian Mono 11px, `text-data`) / **Micro** (10px, `text-micro`): 表格、代码、计数。

### Named Rules
**The Tabular Ledger Rule（等宽台账）.** 一切数字 tabular-nums；代码、时间、ID 用 Martian Mono。
**The Bilingual Parity Rule（双语等价）.** 中英文案同权重排版；中文永远吃到 Noto Sans SC。

## Layout

> 壳层以顶部「现行规矩速览」为准。

- **页面开场**: 每个工作区页面都用 `WorkspacePage`（内含 `QuoteHeader`）——标题 = 导航名（传 `nav`，从字典取，口号进副标题）+ 副标题（≤62ch）
  + 主行动插槽（必填，可显式为 `null`）+ 读数 + 统计口径（必填）。详情页（成片）直接用 `QuoteHeader`，标题是这一条的名字。
  （2026-11-10 起读数只放能驱动行动的数字、口径收进悬停提示；没有就不放——见顶部「现行规矩速览」。原规则「没有数据的页也要开场读数」作废。）
- **读数口径唯一**: 成片 / 失败 / 成功率 / 生成中等跨页读数只从 `src/lib/services/exchange-readings.ts` 取（DB 计数），
  名字与口径只从 `src/lib/exchange/readings-registry.ts` 取；状态词只从 `src/lib/exchange/state-vocab.ts` 取；
  同一个名字在两页出现，口径必须相同。
- **内容宽度**: desk 档 96rem；页面容器 `.x-page`，窄屏 padding 收到 space-4。
- **断点**: 640px（页面 padding）、768px（md，侧栏 / 底部 tab 切换）。
- **横向滚动**: 宽装置（表格）在自身容器内滚动，页面永不横滚。
- **页面标题由排版承载**：不加标尺、不加眉题（kicker/eyebrow 是被禁装置）。

## Elevation & Depth

交易大厅不靠投影分层，靠**接缝**与**亮度阶梯**（abyss → hull → deck → bridge）：
- **x-pane（结构条）**: 深底 abyss-deep，1px 接缝分隔。
- **x-panel（内容面）**: hull + 1px 接缝 + 顶缘 1px 冷光 `--edge`（inset 0 1px 0 白蓝 6%）。
- **x-well（下沉面）**: well + 吸光内影 `--shadow-well`。
- **浮层**: popover 实底 + `--shadow-float`（接缝外框 + 远距深影），不做 backdrop 模糊。

### Signature Light（只给正在发生的事）
- **生成光束** `.x-beam`: 沿边框转动的 conic 光（`--beam`），只套在「正在生成」的那一格（独立的卡 / 格）。
- **行光束** `data-beam="row"`: 光束在列表与表格里的形态——左缘 2px 信号青 + 左起淡青雾 + 底边一条从左扫到右的光。
  挂在成品库「生成中」的行、创作页正在进行的那一步。
  减少动态时扫光静止，光束退成一圈静止的信号青细线。
- **实时点** `.x-live`: 信号青圆点向外扩散的脉冲；空闲时变板岩色、不动。

### Named Rules
**The No-Glass Rule（不做毛玻璃）.** 全站不写 `backdrop-filter`；面板一律不透明。
**The Light-Is-Work Rule（光就是工作）.** 光只出现在边缘与正在发生的那一格；不铺背景光晕。

## Shapes

终端的精密感：**sm 3px**（标签、计数徽章、tick、刻度）→ **md 6px**（按钮、输入框、芯片、导航项）→
**lg 10px**（面板、读数墙外框、弹层）。药丸形只用于实时点。行情墙只有外框一个圆角，格子之间是 1px 接缝。
**角标** `.x-frame`: 2026-10-28 退役、2026-11-10 删除（原为读数墙与登录终端的 L 形角线）。

## Components

组件基座：shadcn / Base UI，经 tokens.css 语义桥（`--primary` / `--card` / `--popover` 等）落到交易所 token。

### Buttons
- **Primary**: 信号青实心 + 深字，hover 变亮青；一页一枚。
- **Outline**: 透明底 + 强接缝，hover 转信号青边与字。
- **Secondary / Ghost**: 甲板底 / 透明，hover 甲板。
- **Destructive**: 玫红雾底 + 玫红字，hover 实心玫红 + 深字。
- 高 40px（desk 36px，移动端回 40px），按下 0.98 缩放；reduced-motion 关闭。

### Inputs / Fields
下沉井材质（well + 吸光内影 + 强接缝），圆角 6px；占位符三级色；聚焦信号青边 + 2px 焦点环；错误态玫红边。

### Exchange Kit（`src/components/exchange/`）
- **QuoteHeader**: 行情头（标题 + 读数墙 + 主行动 + 统计口径）。读数色调：live 青 / filled 绿 / winner 金 / fault 玫红 / ai 紫。
- **StatusTick / TickGlyph**: 记号 + 状态词成对（空心圈=排队中、上涨三角=生成中、实心圆=已成片 / 已完成、半圆=部分失败、
  下跌三角=失败、双竖=已暂停、叉=已取消），不只靠颜色。StatusTick 只接收「实体 × 状态」，词从状态词典取；
  不是状态的标签（样片、话题）用中性的 `MonoTag`。记号是一套 12 格自绘 SVG（`TickGlyph`，跟随字号），不用 ▲●◐▼‖× 字符——
  字体回退会让它们大小粗细各异。成品库、侧栏、错误页共用这一套。
- **SectionHead**: 区块抬头（标题 + 等宽计数 + 一句说明与行动，说明与行动并成一组贴右）。
- **EmptyState**: 统一空态（`x-panel` + 一句人话 + 至多一个**描边**行动）；不加角标、不用虚线框。
- **选中态**: 用 `aria-pressed` 表达；实心信号青只给主行动，从不表达「选中」（门禁测试扫全仓库 `variant={…? "default"`）。
- **LocalTime**: 时间按访问者时区显示（服务端先渲染占位，避免水合不一致）。

### Media
成片是舞台：成品库竖版 9:16 原比例展示；AI 合规标签是等宽鸢尾紫标签，不用 ✨ 图标。

### Motion
唯一入场：整页一次 300ms 从 4px 下方升起（不做模糊）。其余动效都是「工作」：实时点脉冲、
生成光束。全站尊重 `prefers-reduced-motion`。

## Do's and Don'ts

### Do:
- **Do** 用 `QuoteHeader` 开场；读数只放能让人接着做点什么的真实数字，零就写零，口径写进 `scope`（悬停可见）。没有这样的数字就不放读数。
- **Do** 让颜色对应数据状态：信号青=实时/当前，成交绿=完成，赢家金=赢家与需要处理，玫红=失败，紫=AI 标注。
- **Do** 状态用 `StatusTick`（符号 + 颜色成对）。
- **Do** 把成片放上舞台：竖版原比例，媒体本身就是这页的颜色。
- **Do** 一切数字等宽，代码、时间、ID 用 Martian Mono。

### Don't:
- **Don't** 回到旧世界：不用 `#ff4d00` 品牌橙、不写 backdrop 模糊、不用 glass / editorial 材质类、不铺环境光晕（有门禁测试）。
- **Don't** 用紫蓝 AI 渐变、发光球、✨ 图标、满屏毛玻璃、三列图标特性卡。
- **Don't** 在标题上方加眉题或 kicker。
- **Don't** 放示例数字或编造的读数；读数只读本工作区数据（成品库样片不计入）。
- **Don't** 在亮色（信号青 / 成交绿 / 赢家金）上用白字。
- **Don't** 给非交互卡片加 hover 高亮，或一页放两枚实心主按钮。
