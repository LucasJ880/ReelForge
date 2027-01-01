/**
 * 客户使用指南（2026-10-28，CEO 要的 user guide；版式学 LibTV「学院」：一张上手主卡 + 教程卡片墙）。
 *
 * 纯数据、无服务端依赖：服务端页面与客户端组件都能引用。用词与界面按钮逐字一致
 *（「生成脚本」「生成视频」「重拍整条」「换字幕 / 片尾落款」「下载成片」
 * 「换个开头」「用同样的素材再做一条」），
 * 界面改名时同步改这里。封面是我们自己的测试片（毛毯）的画面拼的三联：商品图、开场画面、成片镜头，在 public/guide/；不放客户素材。
 */
import { pickLocale, type Locale, type Localized } from "@/i18n/config";

export type GuideSlug = "quick-start" | "storyboard" | "templates" | "brand" | "library" | "billing" | "photo-tips";


export interface GuideSection {
  heading: string;
  body?: string;
  steps?: string[];
  tip?: string;
}

export interface GuideArticle {
  slug: GuideSlug;
  minutes: number;
  cover: string;
  href: string;
  title: string;
  summary: string;
  features: string[];
  sections: GuideSection[];
  cta: string;
}

type ArticleSource = {
  slug: GuideSlug;
  minutes: number;
  cover: string;
  href: string;
  copy: Localized<Omit<GuideArticle, "slug" | "minutes" | "cover" | "href">>;
};

const ARTICLES: readonly ArticleSource[] = [
  {
    slug: "quick-start",
    minutes: 5,
    cover: "/guide/quick-start.jpg",
    /// 带 guide=open：进创作页时重开页内的新手指引
    href: "/app/create?guide=open",
    copy: {
      "zh-CN": {
        title: "做出第一条视频",
        summary: "从一张商品实拍图到一条能直接发的成片：上传、写一句话、确认开场画面和镜头脚本、生成、下载。",
        features: ["上传产品图", "生成脚本", "生成视频", "成品库"],
        sections: [
          {
            heading: "1. 上传商品实拍图",
            body: "在「创作」页放 1–9 张真实的商品照片（整件、细节、包装各来一张最好）。片子里的商品是照着这些图拍的，所以必须先有图；超过 6 张时只用最前面的 6 张。",
            tip: "照片越清楚、角度越多，成片里的商品越像真的。拍法见「拍好商品图」那一篇。",
          },
          {
            heading: "2. 用一句话说清楚你想拍什么",
            body: "像跟摄影师说话一样写：谁在用、在哪、想让客户记住哪一点。例如「宝宝吃辅食总漏一身，戴上口水巾，衣服干干净净」。不知道怎么写就点「帮我写」。",
            tip: "时长选 15 秒或 30 秒，其余的都替你选好了。想自己定，就打开「更多设置」：「创意模板」选风格，「换个开头」选开场（痛点开场、结果前置、细节特写开场、前后对比开场）。拿不准就不动，AI 导演会按商品来定。",
          },
          {
            heading: "3. 点「生成脚本」",
            body: "AI 导演会看你的商品图，写好一份镜头脚本（每个镜头拍什么、说哪句话），再出两张开场画面让你挑一张。写脚本约 1–3 分钟。",
            tip: "这一步不扣视频额度。两张都不满意就重做其中一张，脚本不对路就改描述再写一份。",
          },
          {
            heading: "4. 挑好画面，点「用这一张，生成视频」",
            body: "挑商品画得更准的那张，台词也看一眼，不对就点「改台词」。点了才会开拍，整条片一次拍完。一般 10–15 分钟出片，少数要半小时以上。不用守着页面：下次打开 Aivora 会告诉你结果，成片在「成品库」。",
          },
          {
            heading: "5. 在「成品库」下载",
            body: "点开成片，「下载成片」拿到带字幕、配音和配乐的 MP4；需要单独的字幕文件就点「下载字幕（SRT）」。",
          },
        ],
        cta: "去做第一条",
      },
      "en-US": {
        title: "Make your first video",
        summary: "From one real product photo to a video you can post: upload, write one sentence, approve the opening frame and shot script, generate, download.",
        features: ["Upload product photos", "Write the script", "Generate video", "Library"],
        sections: [
          {
            heading: "1. Upload real product photos",
            body: "On the Create page, add 1–9 real photos of your product (the whole item, a detail, the packaging). The product in the video is filmed from these, so photos come first. With more than 6, only the first 6 are used.",
            tip: "Clearer photos and more angles make the product look more like the real thing. See the product photo guide.",
          },
          {
            heading: "2. Say what you want in one sentence",
            body: "Write it the way you'd brief a photographer: who uses it, where, and the one thing a customer should remember. Not sure how? Use \"Write it for me\".",
            tip: "Choose 15 or 30 seconds; the rest is already set for you. To decide more yourself, open More options: Creative template sets the style, and Change the opening sets how it starts (Open on the problem, Result first, Open on a detail, Before and after). If unsure, leave them and the AI director decides from your product.",
          },
          {
            heading: "3. Choose Write the script",
            body: "The AI director looks at your photos, writes a shot script (what each shot shows and which line is spoken) and renders two opening frames for you to pick from. Usually 1–3 minutes.",
            tip: "This step doesn't use a video credit. If neither frame works, redraw one of them, or change the description and write a new script.",
          },
          {
            heading: "4. Pick a frame, then choose Use this frame and make the video",
            body: "Pick the frame where your product looks right, and read the spoken lines. To change one, choose Edit line. Filming starts only when you choose that button, and the whole video is filmed in one go. Most videos take 10 to 15 minutes; a few take over half an hour. You don't need to keep the page open: the next time you open Aivora we'll tell you how it went.",
          },
          {
            heading: "5. Download from the Library",
            body: "Open the finished video and choose Download video for the MP4 with captions, voice and music. Use Download captions (SRT) for a separate caption file.",
          },
        ],
        cta: "Make the first one",
      },
    },
  },
  {
    slug: "storyboard",
    minutes: 3,
    cover: "/guide/storyboard.jpg",
    href: "/app/create",
    copy: {
      "zh-CN": {
        title: "看懂脚本：挑开场画面，看镜头清单",
        summary: "开拍之前最省钱的修改机会：先看 AI 打算怎么拍，不对就在这一步改，不扣视频额度。",
        features: ["生成脚本", "镜头脚本", "挑一张开场画面"],
        sections: [
          {
            heading: "写好之后你会看到什么",
            body: "两张开场画面（挑一张，片子从它开始演），和一份镜头清单：每个镜头几秒、拍什么、说哪句话。成片就是照这份脚本一次拍完的。哪张先画好都可以直接点「用这一张」，不用等另一张。",
          },
          {
            heading: "两张开场画面都不满意",
            steps: ["点其中一张下面的「重做这一帧」", "写一句要怎么改（比如「商品放在画面正中」「光线再亮一点」），不写也行", "再点「重做这一帧」：只重画这一张，另一张和脚本都不变"],
            tip: "选商品和你的实拍图更一致的那张；两张都走样就重出，别带着走样的画面开拍。",
          },
          {
            heading: "脚本不对路",
            body: "某一句台词不对，点那一镜的「改台词」直接改。拍的不是你想要的场景、卖点没讲到，就点「放弃这份脚本」：照片和描述都留着，把描述写具体一点（谁在用、在哪用、最想让人记住哪一点）再生成。想自己定全部台词，在「更多设置」里填「想让 AI 照着念的口播稿」。",
          },
          {
            heading: "想过几天再拍",
            body: "不用当场拍完。写好没拍的脚本都在成品库最上面的「还没开拍」里，点开就能接着做。画好的开场画面留 14 天。",
          },
        ],
        cta: "去创作",
      },
      "en-US": {
        title: "Reading your script: pick an opening frame, check the shots",
        summary: "The cheapest moment to change things: see how the AI plans to film it and fix it here, before a video credit is used.",
        features: ["Write the script", "Shot script", "Pick your opening frame"],
        sections: [
          {
            heading: "What you get",
            body: "Two opening frames (pick one; the video starts from it) and a shot list: how long each shot is, what it shows and which line is spoken. The video is filmed from this script in one go. You can choose Use this one on whichever frame is ready first, without waiting for the other.",
          },
          {
            heading: "If neither opening frame is right",
            steps: ["Choose Redraw under one of the frames", "Say what should change (for example \"product centred\" or \"brighter light\"), or leave it empty", "Choose Redraw again: only that frame is drawn anew; the other frame and the script stay"],
            tip: "Pick the frame where the product matches your photos best. If both are off, redo one before filming.",
          },
          {
            heading: "If the script misses the point",
            body: "If one spoken line is wrong, choose Edit line on that shot. If the shots aren't what you wanted, choose Discard this script: your photos and description stay, so make the description more specific (who uses it, where, the one thing to remember) and generate again. To set every spoken line yourself, fill in Your own voiceover script under More options.",
          },
          {
            heading: "If you'd rather film it later",
            body: "You don't have to film it today. Scripts you haven't used are at the top of your library, under Not filmed yet. Open one to carry on. Finished opening frames are kept for 14 days.",
          },
        ],
        cta: "Go to Create",
      },
    },
  },
  {
    slug: "templates",
    minutes: 3,
    cover: "/guide/styles.jpg",
    href: "/app/create",
    copy: {
      "zh-CN": {
        title: "选风格：同一件商品，二十来种拍法",
        summary: "创作页「更多设置」里的「创意模板」，每一种风格都是一套拍法。拿不准就留「自动匹配」，让 AI 导演按商品来定。",
        features: ["创意模板", "自动匹配", "换个开头"],
        sections: [
          {
            heading: "五组风格，各管一种目的",
            steps: [
              "带货：电商快销、痛点解决、开箱上手、功能演示、三个理由、促销快讯、一问一答——讲清卖点、催下单",
              "种草：情绪种草、细看一遍、生活方式、一天陪伴、送礼时刻、一物多用——让人想拥有",
              "质感：质感特写、静物大片、沉浸声音、新品亮相、上身穿搭——慢一点、近一点，卖用料和做工",
              "剧情：日常轻喜剧、温情小剧场——用一个小故事带出商品",
              "场景：探厂探店——带买家走一遍真实的厂房或门店，上传的是场地照片",
            ],
            tip: "选中一种，下面会写一句它拍出来是什么感觉。价格和促销信息只会出现在口播里，画面上不出字。",
          },
          {
            heading: "风格之外还能换什么",
            body: "「更多设置」里还有「换个开头」：同一件商品换一种开场方式（痛点开场、结果前置、细节特写开场、前后对比开场）。风格管整条片怎么拍，开头管前两秒怎么抓人。",
          },
          {
            heading: "同一件商品多拍几条",
            body: "成片详情里点「用同样的素材再做一条」，换一种风格或换个开头，就是一条新的变体。常拍的商品可以存进「商品」，下次点一下就带进创作页。",
          },
        ],
        cta: "去选风格",
      },
      "en-US": {
        title: "Styles: twenty-odd ways to film the same product",
        summary: "Under More options on the Create page, each Creative template is a way of filming. If unsure, leave it on Auto match and the AI director decides from your product.",
        features: ["Creative template", "Auto match", "Change the opening"],
        sections: [
          {
            heading: "Five groups, each for a purpose",
            steps: [
              "Selling: fast e-commerce ad, problem then fix, unboxing, feature demo, three reasons, offer spot, question and answer; make the benefit clear and drive the order",
              "Lifestyle: emotion-led story, closer look, lifestyle scene, a day with it, gift moment, many uses; make people want it",
              "Texture: texture close-ups, still life, sound first, launch reveal, worn and styled; slower and closer, selling materials and workmanship",
              "Story: light comedy, small story; a short story that carries the product",
              "Place: factory or store tour; walk the buyer through the real place, using photos of the site",
            ],
            tip: "Pick one and a line below it says what it will feel like. Prices and offers are only ever spoken, never drawn on screen.",
          },
          {
            heading: "What else you can change",
            body: "More options also has Change the opening: the same product, opened a different way (Open on the problem, Result first, Open on a detail, Before and after). The style decides how the whole video is filmed; the opening decides the first two seconds.",
          },
          {
            heading: "More videos of the same product",
            body: "In a finished video, choose Make another with the same photos and pick another style or opening. Save products you film often under Products to load them in one click.",
          },
        ],
        cta: "Pick a style",
      },
    },
  },
  {
    slug: "brand",
    minutes: 3,
    cover: "/guide/brand.jpg",
    href: "/app/create",
    copy: {
      "zh-CN": {
        title: "品牌怎么进视频：右上角 Logo 和片尾落款",
        summary: "两种带品牌的方式，都在合成时加上去，不让 AI 去画，所以不会走样、不会错字。",
        features: ["品牌", "右上角 Logo", "片尾落款"],
        sections: [
          { heading: "先在「品牌」页放好 Logo", body: "上传一张 Logo（透明底 PNG 最好，白底线稿也可以），填品牌名和一句行动指引。存一次，以后每条片都能用。" },
          { heading: "右上角 Logo", body: "创作页「更多设置」里打开「全程在右上角挂上 Logo」，成片右上角会一直挂着一个半透明的图形角标，像水印一样，不抢画面。每条单独开，默认不带。" },
          {
            heading: "片尾落款",
            steps: [
              "创作时在「更多设置」里打开「片尾落款」，或者成片做好后在成片详情「换字幕 / 片尾落款」里加",
              "填品牌名和一句行动指引（比如「主页看更多」）",
              "成片最后两秒压上这两行字；事后加的话点「更新成片」，一两分钟换好",
            ],
            tip: "落款不另加一帧，也不扣额度；随时可以关掉，再更新一次。",
          },
          { heading: "商品上本来就有的 Logo", body: "商品上印着的字和图形，照着你的实拍图拍。想让它清楚：Logo 正对镜头、光线均匀、多给一张特写。很小的字在成片里可能有细微变形，价格、促销这类字建议放在片尾落款或发布文案里。" },
        ],
        cta: "去创作",
      },
      "en-US": {
        title: "Getting your brand into the video: corner logo and end card",
        summary: "Two ways to carry your brand. Both are added when the video is assembled, not drawn by the AI, so they never come out distorted or misspelled.",
        features: ["Brand", "Corner logo", "End card"],
        sections: [
          { heading: "Add your logo on the Brand page first", body: "Upload a logo (a transparent PNG is best; dark line art on white also works), your brand name and a short call to action. Save once and reuse it." },
          { heading: "Corner logo", body: "Under More options on the Create page, turn on Keep your logo in the top-right corner. The finished video carries it throughout as a see-through mark, like a watermark. It's per video and off by default." },
          {
            heading: "End card",
            steps: [
              "Turn on End card under More options when you create a video, or add it later under Change captions or end card on the finished video",
              "Enter your brand name and a short line, such as See more on our profile",
              "Those two lines show for the last two seconds. If you add them later, choose Update the video; it takes a minute or two",
            ],
            tip: "The end card doesn't make the video longer and doesn't use a credit. You can turn it off and update the video at any time.",
          },
          { heading: "Logos already printed on the product", body: "Text and marks printed on the product are filmed from your photos. Keep the logo facing the camera, evenly lit, and add a close-up. Very small text can shift slightly; put prices and promotions on the end card or in your post caption." },
        ],
        cta: "Go to Create",
      },
    },
  },
  {
    slug: "library",
    minutes: 3,
    cover: "/guide/library.jpg",
    href: "/app/library",
    copy: {
      "zh-CN": {
        title: "成品库：下载、换字幕、再做一条",
        summary: "做好的片都在这里。字幕和落款可以免费换；画面不满意就整条重拍，或者换个开头、换种风格再做一条。",
        features: ["成品库", "换字幕 / 片尾落款", "整条重拍", "用同样的素材再做一条", "下载成片"],
        sections: [
          { heading: "下载和分享", body: "「下载成片」拿 MP4；「下载字幕（SRT）」拿单独的字幕文件，方便发到不同平台。手机上点「分享或保存」，可以直接交给别的应用。" },
          { heading: "发出去", body: "「发布这条片」里有照着片子写好的文案和话题，复制就能用；下面写着各个平台的 AI 标识在哪里打开。" },
          { heading: "只换字幕或片尾落款", body: "「换字幕 / 片尾落款」只重新合成，不重新生成画面，不计生成额度；没成功会自动回到旧成片。配音和配乐是随片子一起拍出来的，这里不能单独换。" },
          {
            heading: "画面不满意：整条重拍",
            steps: ["在成片详情里点「重拍整条」", "写一句想怎么改（可不填）", "点「开始重拍」，按同一份镜头脚本重新拍一遍"],
            tip: "不算新的一条，但每个月能拍的总量有上限。新的一条做好之前，现在这条一直保留、照常可看可下载；没做成就保持原样，这次不算。",
          },
          { heading: "同一件商品再拍一条", body: "点「用同样的素材再做一条」，商品图、描述、时长和画幅都会带回创作页，换一种风格或「换个开头」就是一条新的变体。" },
          { heading: "告诉我们这条怎么样", body: "成片详情里有「这条成片怎么样？」。不满意的话选一下哪里不对（商品不像、画面或动作不自然、没按我说的拍、口播或字幕有问题），页面会直接告诉你下一步怎么改最省事。评价只用来改进出片质量，随时可以改。" },
        ],
        cta: "打开成品库",
      },
      "en-US": {
        title: "Library: download, change captions, make another",
        summary: "Every finished video is here. You can change the captions and the end card for free. If the picture isn't right, film it again, or make another with a different opening or style.",
        features: ["Library", "Change captions or end card", "Film it again", "Make another with the same photos", "Download video"],
        sections: [
          { heading: "Download or share", body: "Download video gives you the MP4. Download captions (SRT) gives you a separate caption file for other platforms. On a phone, Share or save hands the video to your other apps." },
          { heading: "Post it", body: "Post this video has a caption and hashtags ready to copy, and shows where to turn on the AI label in each app." },
          { heading: "Change only the captions or the end card", body: "Change captions or end card puts the same footage together again. Nothing is filmed again and no credit is used. If it doesn't work, you keep the version you had. The voice and music are made together with the picture, so they can't be changed here." },
          {
            heading: "If the picture isn't right: film it again",
            steps: ["Choose Film it again on the video page", "Write one line about what should change (optional)", "Choose Start filming. The whole video is filmed again from the same script"],
            tip: "It isn't counted as a new video, though there is a monthly limit on how much we can film. The video you have stays here until the new one is ready; if that doesn't work, nothing changes and it isn't counted.",
          },
          { heading: "Another video of the same product", body: "Choose Make another with the same photos. Your photos, description, length and shape come back to the create page. Pick another style or opening and you have a new video." },
          { heading: "Tell us how it turned out", body: "The video page asks \"How is this video?\". If you're not happy, pick what went wrong (the product looks wrong, looks or moves unnaturally, not what I described, the voice or the captions) and the page shows you the quickest fix. We only use your answer to make better videos, and you can change it anytime." },
        ],
        cta: "Open the Library",
      },
    },
  },
  {
    slug: "billing",
    minutes: 2,
    cover: "/guide/billing.jpg",
    href: "/app/create",
    copy: {
      "zh-CN": {
        title: "额度、失败与取消",
        summary: "什么时候扣额度、失败怎么退、取消要不要钱——一页说清。",
        features: ["本月额度", "失败退回", "取消"],
        sections: [
          { heading: "什么时候扣额度", body: "点「用这一张，生成视频」开拍时预留一条额度；生成脚本、重画开场画面、换字幕和片尾落款都不扣视频额度。整条重拍不算新的一条，但每个月能拍的总量有上限。" },
          { heading: "失败自动退回", body: "生成失败（包括视频模型那边出错）会自动把额度退回本月，不需要找客服。" },
          { heading: "取消永远免费", body: "片子做好之前随时可以取消，额度马上退回。照片、描述和开场画面都留着，改一改就能重新开始。" },
          { heading: "AI 生成标注", body: "成片画面由 AI 生成，发布时请按平台要求保留或添加 AI 生成标注。" },
        ],
        cta: "去创作",
      },
      "en-US": {
        title: "Credits, failures and cancelling",
        summary: "When credit is used, how failures are refunded, and whether cancelling costs anything.",
        features: ["Monthly credit", "Automatic refunds", "Cancel"],
        sections: [
          { heading: "When credit is used", body: "A credit is set aside when you choose Use this frame and make the video. Writing the script, redrawing an opening frame, and changing captions or the end card don't use one. Filming a video again isn't counted as a new video, though there is a monthly limit on how much we can film." },
          { heading: "Failures are refunded automatically", body: "If a video can't be made, even when the video model is at fault, the credit comes back to this month by itself." },
          { heading: "Cancelling is always free", body: "You can cancel any time until the video is ready, and your credit comes back right away. Your photos, description and opening frame stay, so you can change things and start again." },
          { heading: "AI-generated label", body: "Videos are AI-generated; keep or add an AI label where the platform requires it." },
        ],
        cta: "Open Create",
      },
    },
  },
  {
    slug: "photo-tips",
    minutes: 3,
    cover: "/guide/photo-tips.jpg",
    href: "/app/create",
    copy: {
      "zh-CN": {
        title: "拍好商品图：成片像不像，九成看这一步",
        summary: "模型只能照着你给的照片画商品。几条简单的拍法，能让成片里的商品少跑偏。",
        features: ["上传产品图", "商品一致"],
        sections: [
          {
            heading: "怎么拍",
            steps: ["正面、侧面、细节各一张，光线均匀", "商品占画面一半以上，背景干净", "带真实使用场景的照片再加一两张", "同一次上传只放同一款商品（颜色、配件一致）"],
          },
          { heading: "避免什么", body: "别用带大段文字、水印或拼图的图；不同款式混在一起上传，模型会把它们混成一个新商品。" },
        ],
        cta: "去上传",
      },
      "en-US": {
        title: "Product photos: most of the result depends on them",
        summary: "The model can only draw your product from the photos you give it. A few simple habits keep the product from drifting.",
        features: ["Upload product photos", "Product consistency"],
        sections: [
          {
            heading: "How to shoot",
            steps: ["Front, side and a detail shot, in even light", "Product fills at least half the frame, plain background", "Add one or two photos of it in real use", "Upload one product per video (same colour and parts)"],
          },
          { heading: "Avoid", body: "Photos with large text, watermarks or collages, and mixing different variants in one upload, which blends them into a product that doesn't exist." },
        ],
        cta: "Upload photos",
      },
    },
  },
];

export function guideArticles(locale: Locale): GuideArticle[] {
  return ARTICLES.map((article) => ({
    slug: article.slug,
    minutes: article.minutes,
    cover: article.cover,
    href: article.href,
    ...pickLocale(article.copy, locale),
  }));
}

export function guideArticle(slug: string, locale: Locale): GuideArticle | null {
  return guideArticles(locale).find((article) => article.slug === slug) ?? null;
}

export const GUIDE_PAGE_COPY: Localized<{
  title: string;
  subtitle: string;
  all: string;
  read: string;
  minutes: string;
  features: string;
  back: string;
  next: string;
  contact: string;
}> = {
  "zh-CN": {
    title: "使用指南",
    subtitle: "从一张商品图，到一条可以直接发的成片。",
    all: "全部教程",
    read: "开始阅读",
    minutes: "阅读 {n} 分钟",
    features: "涉及功能",
    back: "返回使用指南",
    next: "下一篇",
    contact: "还有问题？发邮件给我们：{email}",
  },
  "en-US": {
    title: "User guide",
    subtitle: "From one product photo to a video you can post.",
    all: "All guides",
    read: "Read",
    minutes: "{n} min read",
    features: "Covers",
    back: "Back to the guide",
    next: "Next",
    contact: "Still stuck? Email us at {email}.",
  },
};
