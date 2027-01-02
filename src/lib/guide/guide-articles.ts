/**
 * 指南：商家会问的问题，一题一页，答案在最前面两行。
 *
 * 纯数据、不引服务端模块。三种语言各写各的，但讲的是同一件事、同样的段数（有测试比）。
 * 数字（每月几条、几份脚本、能重画几次……）不写死在句子里：页面从管这些数的代码里取好，经 GuideFacts 传进来。
 * 风格和开头的名字直接取新建视频页用的那两张表。页面、按钮只点菜单和 LOOK 词表里有的名字。
 */
import type { Locale } from "@/i18n/config";
import { listOf } from "@/i18n/format";
import { HOOK_ANGLES } from "@/lib/create/hook-angles";
import { DIRECTOR_STYLE_GROUPS } from "@/lib/video-generation/director-line-policy";

export const GUIDE_GROUPS = ["making", "after", "account"] as const;
export type GuideGroup = (typeof GUIDE_GROUPS)[number];

export type GuideSlug =
  | "first-video"
  | "photos"
  | "script"
  | "style"
  | "waiting"
  | "download"
  | "something-wrong"
  | "brand"
  | "limits"
  | "what-counts"
  | "failed"
  | "privacy";

/** 句子里要用的数，都来自管它们的那份代码（见 guide-facts.ts）。 */
export interface GuideFacts {
  /** 这个账号每月能做几条 */
  videos: number;
  /** 每月能写几份脚本 */
  scripts: number;
  /** 新做和重拍合起来每月几次 */
  filming: number;
  /** 一份脚本带几张开场画面 */
  frames: number;
  /** 一张开场画面能重画几次 */
  redraws: number;
  /** 试用账号一天能画几张开场画面；别的账号没有这一条 */
  framesPerDay: number | null;
  /** 一条视频用到前几张照片 */
  photosUsed: number;
  /** 写好没拍的脚本留几天 */
  keepDays: number;
}

export interface GuideArticle {
  slug: GuideSlug;
  group: GuideGroup;
  question: string;
  /** 最前面的两行：就是答案 */
  answer: string;
  /** 往下的几段，每段一件事 */
  more: string[];
  /** 读完可以直接去做的那一步 */
  action: { href: string; label: string } | null;
}

type Body = Pick<GuideArticle, "question" | "answer" | "more">;
type Action = { href: string; label: Record<Locale, string> };
type Source = { slug: GuideSlug; group: GuideGroup; action: Action | null; copy: Record<Locale, (facts: GuideFacts) => Body> };

const NEW_VIDEO: Action = { href: "/app/create", label: { "en-US": "New video", "fr-CA": "Nouvelle vidéo", "zh-CN": "新建视频" } };
const LIBRARY: Action = { href: "/app/library", label: { "en-US": "Library", "fr-CA": "Bibliothèque", "zh-CN": "成品库" } };
const BRAND: Action = { href: "/app/brands", label: { "en-US": "Your brand", "fr-CA": "Votre marque", "zh-CN": "你的品牌" } };
const PRODUCTS: Action = { href: "/app/products", label: { "en-US": "Products", "fr-CA": "Produits", "zh-CN": "商品" } };

const openings = (locale: Locale) => listOf(locale, HOOK_ANGLES.map((angle) => angle[locale].label));
const styleGroups = (locale: Locale) => listOf(locale, DIRECTOR_STYLE_GROUPS.map((group) => group.name[locale]));

const ARTICLES: readonly Source[] = [
  {
    slug: "first-video",
    group: "making",
    action: NEW_VIDEO,
    copy: {
      "en-US": ({ frames }) => ({
        question: "How do I make my first video?",
        answer: `Open New video, add photos of one product and a sentence or two about it, then press “Write the script”. You read the script, pick one of ${frames} opening frames and press “Make the video”.`,
        more: [
          "The script and the opening frames take a few minutes and don’t use up a video. Only “Make the video” does.",
          "The video is usually ready in 10 to 15 minutes. You can close the page: the finished video will be in your library.",
          "Watch it to the end before you post it. AI can get a detail of your product wrong.",
        ],
      }),
      "fr-CA": ({ frames }) => ({
        question: "Comment créer ma première vidéo?",
        answer: `Ouvrez Nouvelle vidéo, ajoutez des photos d’un seul produit et une phrase ou deux pour le décrire, puis appuyez sur «\u00a0Écrire le scénario\u00a0». Vous lisez le scénario, vous choisissez l’une des ${frames}\u00a0images d’ouverture, puis vous appuyez sur «\u00a0Créer la vidéo\u00a0».`,
        more: [
          "Le scénario et les images d’ouverture prennent quelques minutes et ne comptent pas dans vos vidéos du mois. Seul «\u00a0Créer la vidéo\u00a0» compte.",
          "La vidéo est habituellement prête en 10 à 15\u00a0minutes. Vous pouvez fermer la page\u00a0: la vidéo terminée sera dans votre bibliothèque.",
          "Regardez-la jusqu’au bout avant de la publier. L’IA peut se tromper sur un détail de votre produit.",
        ],
      }),
      "zh-CN": ({ frames }) => ({
        question: "第一条视频怎么做？",
        answer: `打开「新建视频」，放上一款商品的照片，写一两句话介绍它，点「写脚本」。看完脚本，从 ${frames} 张开场画面里挑一张，再点「生成视频」。`,
        more: [
          "写脚本、画开场画面要几分钟，都不算条数。只有「生成视频」才用掉 1 条。",
          "视频一般 10 到 15 分钟做好。页面可以关掉，做好了在成品库里。",
          "发之前从头看一遍：AI 会把商品的细节弄错。",
        ],
      }),
    },
  },
  {
    slug: "photos",
    group: "making",
    action: PRODUCTS,
    copy: {
      "en-US": ({ photosUsed }) => ({
        question: "Which photos work best?",
        answer: `Real photos of one product, sharp and in good light: the front, a side and a close-up. A video uses the first ${photosUsed} photos you add.`,
        more: [
          "What the photos don’t show, the AI guesses. If the back, the inside or the label matters, photograph it.",
          "JPG, PNG and WebP work. An iPhone HEIC photo doesn’t: take a screenshot of it, or export it as JPG.",
          "One product per video. Photos of two different products get blended into one.",
          "Only use photos you have the right to use, and only show people who have agreed.",
          "A product you advertise often can be saved under Products with its photos. The next video with it starts in one tap.",
        ],
      }),
      "fr-CA": ({ photosUsed }) => ({
        question: "Quelles photos donnent les meilleurs résultats?",
        answer: `De vraies photos d’un seul produit, nettes et bien éclairées\u00a0: de face, de côté et de près. Une vidéo se sert des ${photosUsed}\u00a0premières photos que vous ajoutez.`,
        more: [
          "Ce que les photos ne montrent pas, l’IA le devine. Si le dos, l’intérieur ou l’étiquette compte, photographiez-le.",
          "Les formats JPG, PNG et WebP conviennent. Une photo HEIC d’iPhone ne passe pas\u00a0: faites-en une capture d’écran, ou exportez-la en JPG.",
          "Un seul produit par vidéo. Les photos de deux produits différents se mélangent en un seul.",
          "N’utilisez que des photos que vous avez le droit d’utiliser, et ne montrez que des personnes qui ont donné leur accord.",
          "Un produit que vous annoncez souvent peut être enregistré dans Produits avec ses photos\u00a0: la prochaine vidéo partira de là.",
        ],
      }),
      "zh-CN": ({ photosUsed }) => ({
        question: "什么样的照片好用？",
        answer: `同一款商品的实拍照片，清楚、光线好：正面、侧面、细节各一张。一条视频用你放的前 ${photosUsed} 张。`,
        more: [
          "照片上没拍到的，AI 只能猜。背面、里面、标签要紧的话，就拍上。",
          "JPG、PNG、WebP 都行。iPhone 的 HEIC 照片不行：打开它截个图，或者导出成 JPG。",
          "一条视频只放一款商品。两款混着放，AI 会把它们拼成一个。",
          "只用你有权使用的照片；照片里有人，要对方同意。",
          "常拍的商品可以连照片存进「商品」，下次点一下就能开拍。",
        ],
      }),
    },
  },
  {
    slug: "script",
    group: "making",
    action: NEW_VIDEO,
    copy: {
      "en-US": ({ redraws, scripts, keepDays }) => ({
        question: "The script or the opening frame isn’t right. What can I do?",
        answer: `Change any spoken line before the video is made, and redraw an opening frame up to ${redraws} times. Neither uses up a video.`,
        more: [
          "The spoken lines are said aloud and shown as captions. Check prices, names and offers: what you approve is what the video says.",
          "When you redraw a frame, you can add one wish, for example “closer, show the zipper”. The other frame and the script stay as they are.",
          `If every frame gets your product wrong, start a new script with a clearer photo or a more exact description. You can write ${scripts} scripts a month.`,
          `A script you haven’t used waits in your library for ${keepDays} days.`,
        ],
      }),
      "fr-CA": ({ redraws, scripts, keepDays }) => ({
        question: "Le scénario ou l’image d’ouverture ne convient pas. Que faire?",
        answer: `Modifiez n’importe quelle réplique avant de créer la vidéo, et refaites une image d’ouverture jusqu’à ${redraws}\u00a0fois. Rien de tout ça ne compte dans vos vidéos du mois.`,
        more: [
          "Les répliques sont dites à voix haute et affichées en sous-titres. Vérifiez les prix, les noms et les offres\u00a0: la vidéo dira ce que vous approuvez.",
          "Quand vous refaites une image, vous pouvez ajouter un souhait, par exemple «\u00a0plus près, montrer la fermeture éclair\u00a0». L’autre image et le scénario ne changent pas.",
          `Si toutes les images déforment votre produit, commencez un nouveau scénario avec une photo plus nette ou une description plus précise. Vous pouvez écrire ${scripts}\u00a0scénarios par mois.`,
          `Un scénario que vous n’avez pas utilisé vous attend ${keepDays}\u00a0jours dans votre bibliothèque.`,
        ],
      }),
      "zh-CN": ({ redraws, scripts, keepDays }) => ({
        question: "脚本或开场画面不对，怎么办？",
        answer: `生成视频之前，哪句台词都能改；一张开场画面最多重画 ${redraws} 次。这些都不算条数。`,
        more: [
          "台词会念出来，也会做成字幕。价钱、店名、优惠都核对一遍：你确认的是什么，视频里说的就是什么。",
          "重画时可以写一句要求，比如「再近一点，露出拉链」。另一张画面和脚本都不变。",
          `每一张都把商品画走样了，就换一张更清楚的照片、把描述写具体些，重新写一份脚本。每月能写 ${scripts} 份。`,
          `写好没用的脚本在成品库里留 ${keepDays} 天。`,
        ],
      }),
    },
  },
  {
    slug: "style",
    group: "making",
    action: NEW_VIDEO,
    copy: {
      "en-US": () => ({
        question: "How do I choose the style or the opening?",
        answer:
          "You don’t have to: the AI director chooses both from your photos and your description. To decide yourself, choose them on the New video page before you write the script.",
        more: [
          `Styles come in groups: ${styleGroups("en-US")}. Each style says in a line what kind of video you get.`,
          `The opening decides the first seconds: ${openings("en-US")}.`,
          "The same product with a different opening makes a new video. It uses one of your videos, like any other.",
        ],
      }),
      "fr-CA": () => ({
        question: "Comment choisir le style ou le début de la vidéo?",
        answer:
          "Vous n’avez pas à le faire\u00a0: le réalisateur IA choisit les deux à partir de vos photos et de votre description. Pour décider vous-même, choisissez-les dans la page Nouvelle vidéo, avant d’écrire le scénario.",
        more: [
          `Les styles sont classés par groupes\u00a0: ${styleGroups("fr-CA")}. Chaque style dit en une ligne le genre de vidéo que vous obtenez.`,
          `Le début fixe les premières secondes\u00a0: ${openings("fr-CA")}.`,
          "Le même produit avec un autre début donne une nouvelle vidéo. Elle compte comme n’importe quelle autre.",
        ],
      }),
      "zh-CN": () => ({
        question: "风格和开头怎么选？",
        answer: "可以不选：AI 导演会看着你的照片和描述自己定。想自己定，就在「新建视频」页写脚本之前选好。",
        more: [
          `风格分几组：${styleGroups("zh-CN")}。每一种都有一句话说明拍出来是什么样。`,
          `开头决定最前面几秒：${openings("zh-CN")}。`,
          "同一件商品换个开头再拍，是新的一条，和别的视频一样用掉 1 条。",
        ],
      }),
    },
  },
  {
    slug: "waiting",
    group: "making",
    action: LIBRARY,
    copy: {
      "en-US": () => ({
        question: "How long does it take, and do I have to wait on the page?",
        answer:
          "The script takes 1 to 3 minutes, the opening frames another minute or two, and the video usually 10 to 15 minutes. You never have to wait on the page.",
        more: [
          "If you leave while the script is being written, it waits for you in your library.",
          "When the video is ready, or if it didn’t work, we tell you: by email, or the next time you open Aivora.",
          "A few videos take over half an hour. If one takes too long, we stop it, and it doesn’t count toward your videos this month.",
        ],
      }),
      "fr-CA": () => ({
        question: "Combien de temps faut-il, et dois-je rester sur la page?",
        answer:
          "Le scénario prend de 1 à 3\u00a0minutes, les images d’ouverture une minute ou deux de plus, et la vidéo habituellement de 10 à 15\u00a0minutes. Vous n’avez jamais à rester sur la page.",
        more: [
          "Si vous partez pendant l’écriture du scénario, il vous attend dans votre bibliothèque.",
          "Quand la vidéo est prête, ou si elle échoue, nous vous le disons\u00a0: par courriel, ou à votre prochaine visite dans Aivora.",
          "Quelques vidéos prennent plus d’une demi-heure. Si l’une d’elles prend trop de temps, nous l’arrêtons, et elle ne compte pas dans vos vidéos du mois.",
        ],
      }),
      "zh-CN": () => ({
        question: "要等多久？要一直开着页面吗？",
        answer: "写脚本一到三分钟，开场画面再要一两分钟，视频一般 10 到 15 分钟。哪一步都不用守着页面。",
        more: [
          "写脚本的时候离开也行，写好了在成品库里等你。",
          "视频做好了或者没做成，都会告诉你：发邮件，或者等你下次打开 Aivora。",
          "少数视频要半小时以上。拖得太久我们会停掉它，不算条数。",
        ],
      }),
    },
  },
  {
    slug: "download",
    group: "after",
    action: LIBRARY,
    copy: {
      "en-US": () => ({
        question: "How do I download my video and post it?",
        answer:
          "Open the video in your library and download it: one MP4 file with the voice, the music and the captions in it. Aivora doesn’t post for you; you upload the file in the app yourself.",
        more: [
          "The video’s page gives you a text and hashtags to copy. They are taken from the script; nothing is made up.",
          "TikTok, Instagram, Facebook and YouTube ask you to label realistic AI videos. The page shows where to switch the label on in each app.",
          "Your videos stay in your library. You can download one again at any time.",
        ],
      }),
      "fr-CA": () => ({
        question: "Comment télécharger ma vidéo et la publier?",
        answer:
          "Ouvrez la vidéo dans votre bibliothèque et téléchargez-la\u00a0: un seul fichier MP4, avec la voix, la musique et les sous-titres. Aivora ne publie pas à votre place; vous téléversez le fichier vous-même dans l’application.",
        more: [
          "La page de la vidéo vous donne un texte et des mots-clics à copier. Ils sont tirés du scénario; rien n’est inventé.",
          "TikTok, Instagram, Facebook et YouTube demandent d’indiquer qu’une vidéo réaliste a été créée par IA. La page montre où activer cette mention dans chaque application.",
          "Vos vidéos restent dans votre bibliothèque. Vous pouvez en télécharger une de nouveau à tout moment.",
        ],
      }),
      "zh-CN": () => ({
        question: "视频怎么下载、怎么发？",
        answer: "在成品库里打开那条视频，下载：一个 MP4 文件，口播、配乐、字幕都在里面。Aivora 不替你发，文件要你自己传到平台上。",
        more: [
          "视频那一页有写好的文案和话题，复制就能用。都是从脚本里取的，没有现编。",
          "各个平台都要求给逼真的 AI 视频打开「AI 标签」。那一页写着每个平台在哪里开。",
          "视频一直留在成品库里，随时可以再下载。",
        ],
      }),
    },
  },
  {
    slug: "something-wrong",
    group: "after",
    action: LIBRARY,
    copy: {
      "en-US": ({ filming }) => ({
        question: "Something in my video looks wrong. What can I do?",
        answer:
          "Open the video in your library. Captions, logo and end card can be changed there in a minute or two, and that doesn’t use up a video. If the picture itself is wrong, remake the video from the same page.",
        more: [
          `A remake doesn’t count as a new video, but new videos and remakes share one total: ${filming} a month.`,
          "While the new version is being made, you keep the old one. If the new one doesn’t work, nothing is lost.",
          "For a fresh take, make another video with the same photos: a different opening, or another language. That one counts as a new video.",
          "Press “Not good” on the video’s page and pick a reason. It tells us what went wrong and points you to the fix that fits.",
        ],
      }),
      "fr-CA": ({ filming }) => ({
        question: "Quelque chose cloche dans ma vidéo. Que faire?",
        answer:
          "Ouvrez la vidéo dans votre bibliothèque. Les sous-titres, le logo et la carte de fin s’y changent en une minute ou deux, sans compter comme une vidéo. Si c’est l’image elle-même qui cloche, refaites la vidéo à partir de la même page.",
        more: [
          `Une vidéo refaite ne compte pas comme une nouvelle vidéo, mais les nouvelles vidéos et les vidéos refaites partagent un même total\u00a0: ${filming} par mois.`,
          "Pendant que la nouvelle version se prépare, vous gardez la version actuelle. Si la nouvelle échoue, rien n’est perdu.",
          "Pour repartir autrement, créez une autre vidéo avec les mêmes photos\u00a0: un autre début, ou une autre langue. Celle-là compte comme une nouvelle vidéo.",
          "Dans la page de la vidéo, choisissez «\u00a0Je n’aime pas\u00a0» et une raison\u00a0: nous saurons ce qui n’a pas fonctionné, et la page vous proposera la correction qui convient.",
        ],
      }),
      "zh-CN": ({ filming }) => ({
        question: "视频里有地方不对，怎么办？",
        answer: "在成品库里打开那条视频。字幕、Logo、片尾落款在那里改，一两分钟就好，不算条数。画面本身不对，就在同一页重拍。",
        more: [
          `重拍不算新的一条，但新做和重拍加起来有上限：每月 ${filming} 次。`,
          "新的一版做出来之前，旧的一直在。新的没做成，也不会丢。",
          "想换个拍法，就用同样的照片再做一条：换个开头，或者换一种语言。这算新的一条。",
          "在视频那一页点「不满意」并选原因，我们就知道哪里出了问题，页面也会指给你对应的改法。",
        ],
      }),
    },
  },
  {
    slug: "brand",
    group: "after",
    action: BRAND,
    copy: {
      "en-US": () => ({
        question: "How do I get my name and logo on my videos?",
        answer:
          "Save them once under Brand: your name, a closing line and, if you have one, your logo. Then switch on the end card or the corner logo when you make a video, or add them to a finished video without using up another one.",
        more: [
          "Both are laid on top of the finished picture, not drawn by the AI. Your name is spelled the way you typed it, and your logo keeps its shape.",
          "The end card shows in the last two seconds. The corner logo stays in the top-right corner for the whole video.",
          "No logo file? Your name and a closing line are enough for an end card. A logo can be added later.",
        ],
      }),
      "fr-CA": () => ({
        question: "Comment mettre mon nom et mon logo dans mes vidéos?",
        answer:
          "Enregistrez-les une fois dans Marque\u00a0: votre nom, une phrase de fin et, si vous en avez un, votre logo. Activez ensuite la carte de fin ou le logo dans le coin au moment de créer une vidéo, ou ajoutez-les à une vidéo terminée sans que ça compte comme une vidéo de plus.",
        more: [
          "Les deux sont posés sur l’image terminée, pas dessinés par l’IA. Votre nom s’écrit comme vous l’avez tapé, et votre logo garde sa forme.",
          "La carte de fin apparaît dans les deux dernières secondes. Le logo reste dans le coin supérieur droit pendant toute la vidéo.",
          "Pas de fichier de logo? Votre nom et une phrase de fin suffisent pour une carte de fin. Vous pourrez ajouter un logo plus tard.",
        ],
      }),
      "zh-CN": () => ({
        question: "怎么让视频带上我的店名和 Logo？",
        answer: "在「品牌」里存一次：品牌名、结尾那句话，有 Logo 就加上。之后做视频时打开片尾落款或右上角 Logo；做好的视频也能补上，不算条数。",
        more: [
          "这两样是叠在做好的画面上的，不是 AI 画的：名字你怎么打就怎么写，Logo 不会变形。",
          "片尾落款出现在最后两秒。右上角 Logo 全程挂着。",
          "没有 Logo 文件也行：品牌名加结尾那句话就够做片尾落款，Logo 以后再补。",
        ],
      }),
    },
  },
  {
    slug: "limits",
    group: "account",
    action: null,
    copy: {
      "en-US": ({ videos, scripts, frames, redraws, filming, framesPerDay }) => ({
        question: "How many videos do I get a month?",
        answer: `${videos} videos a month with your account. You get new ones on the 1st.`,
        more: [
          `Scripts have their own limit: ${scripts} a month. Each script comes with ${frames} opening frames.`,
          `Each opening frame can be redrawn ${redraws} times.${framesPerDay ? ` With a free account, up to ${framesPerDay} frames are drawn a day.` : ""}`,
          `New videos and remakes together: ${filming} a month.`,
          "If you need more, write to us. We agree on the work and the price before anything starts.",
        ],
      }),
      "fr-CA": ({ videos, scripts, frames, redraws, filming, framesPerDay }) => ({
        question: "Combien de vidéos puis-je créer par mois?",
        answer: `${videos}\u00a0vidéos par mois avec votre compte. Vous en recevez de nouvelles le 1er de chaque mois.`,
        more: [
          `Les scénarios ont leur propre limite\u00a0: ${scripts} par mois. Chaque scénario vient avec ${frames}\u00a0images d’ouverture.`,
          `Chaque image d’ouverture peut être refaite ${redraws}\u00a0fois.${framesPerDay ? ` Un compte gratuit peut créer jusqu’à ${framesPerDay}\u00a0images d’ouverture par jour.` : ""}`,
          `Nouvelles vidéos et vidéos refaites, ensemble\u00a0: ${filming} par mois.`,
          "S’il vous en faut plus, écrivez-nous. Nous convenons du travail et du prix avant de commencer quoi que ce soit.",
        ],
      }),
      "zh-CN": ({ videos, scripts, frames, redraws, filming, framesPerDay }) => ({
        question: "每个月能做几条视频？",
        answer: `你的账号每月 ${videos} 条，下个月 1 日又有新的。`,
        more: [
          `脚本另有上限：每月 ${scripts} 份。每份脚本带 ${frames} 张开场画面。`,
          `每张开场画面能重画 ${redraws} 次。${framesPerDay ? `免费账号一天最多画 ${framesPerDay} 张。` : ""}`,
          `新做和重拍加起来：每月 ${filming} 次。`,
          "想多做几条，就写信给我们。做什么、多少钱，谈好了再开始。",
        ],
      }),
    },
  },
  {
    slug: "what-counts",
    group: "account",
    action: null,
    copy: {
      "en-US": () => ({
        question: "What counts as a video, and what doesn’t?",
        answer:
          "A video counts when you press “Make the video”. If it fails, or you cancel it before it is finished, it doesn’t count toward your videos this month.",
        more: [
          "These never use up a video: writing a script, opening frames and redrawing them, changing a spoken line, and changing captions, logo or end card on a finished video.",
          "You can cancel on the video’s page from the moment it starts until it is put together. Your photos and the script are kept.",
          "A remake doesn’t count as a new video. A second video of the same product does.",
        ],
      }),
      "fr-CA": () => ({
        question: "Qu’est-ce qui compte comme une vidéo, et qu’est-ce qui ne compte pas?",
        answer:
          "Une vidéo compte au moment où vous appuyez sur «\u00a0Créer la vidéo\u00a0». Une vidéo qui échoue ou que vous annulez avant la fin ne compte pas dans vos vidéos du mois.",
        more: [
          "Ceci ne compte jamais comme une vidéo\u00a0: écrire un scénario, créer et refaire les images d’ouverture, modifier une réplique, et changer les sous-titres, le logo ou la carte de fin d’une vidéo terminée.",
          "Vous pouvez annuler dans la page de la vidéo, du début de la création jusqu’au montage final. Vos photos et le scénario sont conservés.",
          "Une vidéo refaite ne compte pas comme une nouvelle vidéo. Une deuxième vidéo du même produit, oui.",
        ],
      }),
      "zh-CN": () => ({
        question: "什么算 1 条，什么不算条数？",
        answer: "点了「生成视频」才算 1 条。没做成，或者做完之前你取消了，这 1 条退给你。",
        more: [
          "这些都不算条数：写脚本、画开场画面和重画、改台词，还有给做好的视频改字幕、Logo、片尾落款。",
          "从开始做到合成好之前，都能在视频那一页取消。照片和脚本都留着。",
          "重拍不算新的一条。同一件商品再做一条，算。",
        ],
      }),
    },
  },
  {
    slug: "failed",
    group: "account",
    action: LIBRARY,
    copy: {
      "en-US": () => ({
        question: "My video didn’t work. What now?",
        answer:
          "It doesn’t count toward your videos this month. Open it in your library: the page says what went wrong and offers the next step, usually trying again with the same script.",
        more: [
          "If the content filter stopped it, trying again rarely helps. It can be a word in your description or one of your photos: change one, then start a new script.",
          "If the page says we don’t know yet whether the video started, wait a few minutes and open it again. We don’t send it a second time on our own.",
          "If it keeps failing, write to us and say which video. We can see what happened.",
        ],
      }),
      "fr-CA": () => ({
        question: "Ma vidéo a échoué. Que faire?",
        answer:
          "Elle ne compte pas dans vos vidéos du mois. Ouvrez-la dans votre bibliothèque\u00a0: la page dit ce qui s’est passé et propose la suite, le plus souvent de réessayer avec le même scénario.",
        more: [
          "Si le filtre de contenu l’a arrêtée, réessayer aide rarement. La cause peut être un mot de la description ou une photo\u00a0: changez l’un des deux, puis commencez un nouveau scénario.",
          "Si la page dit que nous ne savons pas encore si la vidéo a démarré, attendez quelques minutes et rouvrez-la. Nous ne l’envoyons pas une deuxième fois de notre propre chef.",
          "Si elle échoue encore, écrivez-nous en précisant de quelle vidéo il s’agit. Nous pouvons voir ce qui s’est passé.",
        ],
      }),
      "zh-CN": () => ({
        question: "视频没做成，怎么办？",
        answer: "这 1 条不算条数。在成品库里打开它：页面会写明是哪里出了问题、下一步做什么，多半是用同一份脚本再试一次。",
        more: [
          "如果是视频模型的安全检查没让它通过，再试多半也不行。可能是描述里的某个词，也可能是某张照片：换掉一样，重新写一份脚本。",
          "如果页面说还不知道视频有没有开始做，等几分钟再打开看。我们不会自己把它再发一遍。",
          "还是做不成，就写信告诉我们是哪一条，我们这边查得到。",
        ],
      }),
    },
  },
  {
    slug: "privacy",
    group: "account",
    action: null,
    copy: {
      "en-US": () => ({
        question: "Who sees my photos?",
        answer:
          "Your photos and your description are sent to the AI services that write the script, draw the opening frames and make the video. They are run by other companies, outside Canada. We don’t sell your files and don’t use them for advertising.",
        more: [
          "Where a photo was taken, and other details your phone stores in the file, are removed when you upload it.",
          "Files are kept at long, random web addresses. Anyone who has the exact address of a file can open it, so share links with care.",
          "Your files stay in your account until you ask us to delete them. Write to us for a copy of your data or to close your account.",
          "The Privacy Policy, in the account menu, names who receives what.",
        ],
      }),
      "fr-CA": () => ({
        question: "Qui voit mes photos?",
        answer:
          "Vos photos et votre description sont envoyées aux services d’IA qui écrivent le scénario, créent les images d’ouverture et la vidéo. Ils appartiennent à d’autres entreprises, à l’extérieur du Canada. Nous ne vendons pas vos fichiers et ne nous en servons pas pour de la publicité.",
        more: [
          "Le lieu de la prise de vue et les autres renseignements que votre téléphone inscrit dans le fichier sont retirés au téléversement.",
          "Les fichiers sont conservés à de longues adresses Web aléatoires. Toute personne qui a l’adresse exacte d’un fichier peut l’ouvrir\u00a0: partagez les liens avec prudence.",
          "Vos fichiers restent dans votre compte jusqu’à ce que vous nous demandiez de les supprimer. Écrivez-nous pour obtenir une copie de vos données ou fermer votre compte.",
          "La Politique de confidentialité, dans le menu du compte, précise qui reçoit quoi.",
        ],
      }),
      "zh-CN": () => ({
        question: "我的照片谁看得到？",
        answer: "照片和描述会交给写脚本、画开场画面、做视频的 AI 服务。它们是别的公司的，在加拿大境外。我们不卖你的文件，也不拿去做广告。",
        more: [
          "照片上传时，拍摄地点和手机写进文件里的其他信息会被去掉。",
          "文件存在很长的随机网址上。拿到确切网址的人就能打开，链接别随便转发。",
          "文件一直留在你的账号里，直到你让我们删除。要一份自己的数据，或者删除账号，写信给我们。",
          "谁会收到什么，隐私政策里写着，在账号菜单里能打开。",
        ],
      }),
    },
  },
];

export function guideArticles(locale: Locale, facts: GuideFacts): GuideArticle[] {
  return ARTICLES.map(({ slug, group, action, copy }) => ({
    slug,
    group,
    ...copy[locale](facts),
    action: action && { href: action.href, label: action.label[locale] },
  }));
}

export function guideArticle(slug: string, locale: Locale, facts: GuideFacts): GuideArticle | null {
  return guideArticles(locale, facts).find((article) => article.slug === slug) ?? null;
}

export interface GuidePageCopy {
  title: string;
  groups: Record<GuideGroup, string>;
  back: string;
  /** {email} = 联系邮箱 */
  contact: string;
  status: string;
}

export const GUIDE_PAGE_COPY: Record<Locale, GuidePageCopy> = {
  "en-US": {
    title: "Guide",
    groups: { making: "Making a video", after: "After it’s made", account: "Your account and limits" },
    back: "All questions",
    contact: "Didn’t find your answer? Write to us at {email}.",
    status: "Service status",
  },
  "fr-CA": {
    title: "Guide",
    groups: { making: "Créer une vidéo", after: "Une fois la vidéo prête", account: "Votre compte et vos limites" },
    back: "Toutes les questions",
    contact: "Vous n’avez pas trouvé la réponse? Écrivez-nous à {email}.",
    status: "État des services",
  },
  "zh-CN": {
    title: "使用指南",
    groups: { making: "做视频", after: "做好之后", account: "账号和条数" },
    back: "全部问题",
    contact: "没找到答案？写信给我们：{email}",
    status: "服务状态",
  },
};
