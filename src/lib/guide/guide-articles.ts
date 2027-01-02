/**
 * 客户使用指南（2026-10-28，CEO 要的 user guide；版式学 LibTV「学院」：一张上手主卡 + 教程卡片墙）。
 *
 * 纯数据、无服务端依赖：服务端页面与客户端组件都能引用。三种语言各写各的，不是逐句对译；少写一种编译不过。
 * 引号里的名字与那种语言的界面逐字一致（`tests/guide-matches-ui.test.ts` 会比对），界面改名时同步改这里；
 * 风格和开场的名字直接取创作页菜单的那两张表，不在这里再抄一遍。
 * 封面是我们自己的测试片（毛毯）的画面拼的三联：商品图、开场画面、成片镜头，在 public/guide/；不放客户素材。
 */
import type { Locale } from "@/i18n/config";
import { interpolate } from "@/i18n/translate";
import { HOOK_ANGLES } from "@/lib/create/hook-angles";
import { DIRECTOR_STYLE_GROUPS, DIRECTOR_STYLES, directorStyleText, type DirectorStyle } from "@/lib/video-generation/director-line-policy";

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
  copy: Record<Locale, Omit<GuideArticle, "slug" | "minutes" | "cover" | "href">>;
};

/// 用间隔号分开：法语有一种风格的名字自己就带逗号。前面那个空格不换行，间隔号就不会落到行首
const names = (list: readonly string[]) => list.join("\u00a0· ");

const openings = (locale: Locale) => names(HOOK_ANGLES.map((angle) => angle[locale].label));

/** 风格分几组、每组有哪几种；`purposes` 写这一组拿来做什么，`{group}` `{names}` 换成菜单里的名字。 */
function styleGroups(locale: Locale, purposes: Record<DirectorStyle["group"], string>): string[] {
  return DIRECTOR_STYLE_GROUPS.map(({ id, name }) =>
    interpolate(purposes[id], {
      group: name[locale],
      names: names(DIRECTOR_STYLES.filter((style) => style.group === id).map((style) => directorStyleText(style, locale).name)),
    }),
  );
}

const ARTICLES: readonly ArticleSource[] = [
  {
    slug: "quick-start",
    minutes: 3,
    cover: "/guide/quick-start.jpg",
    /// 带 guide=open：进创作页时重开页内的新手指引
    href: "/app/create?guide=open",
    copy: {
      "zh-CN": {
        title: "做出第一条视频",
        summary: "六步：放照片、写几句话、选语言和时长、看脚本、挑开场画面、下载。",
        features: ["商品图", "台词语言", "生成脚本", "开场画面", "下载"],
        sections: [
          {
            heading: "1. 放上商品照片",
            body: "点「新建视频」，放上商品照片，正面、侧面、细节各来一张最好。片子里的商品是照着这些照片做的，所以至少要一张；最多能放 9 张，只用最前面的 6 张。",
            tip: "照片越清楚、角度越多，片子里的商品越像。怎么拍，见「拍好商品图」那一篇。",
          },
          {
            heading: "2. 说说你的商品",
            body: "像跟摄影师说话一样写：这是什么、谁在用、在哪、想让人记住哪一点。几句就行，例如「宝宝吃辅食总漏一身，戴上口水巾，衣服干干净净」。不知道怎么写就点「帮我写」，AI 看着商品图先替你写一版；已经写了字，同一个按钮就变成「帮我润色」。",
          },
          {
            heading: "3. 看一眼语言、时长和画幅",
            body: "「台词语言」是片子里说的话，字幕也用它：英语（加拿大）、法语（魁北克）或普通话。选你客人说的语言，描述照样用中文写。没选过就跟着描述的语言走，选过就记住你上次选的。再选「时长」（15 或 30 秒）和「画幅」（竖屏、横屏、方形）。竖屏的片子再看一眼「发到哪里」，字幕会让开那个平台的按钮。",
            tip: `别的都替你选好了，可以不动。想自己定，就打开「更多设置」，在「风格」里选拍法，在「换个开头」里选开场（${openings("zh-CN")}）。`,
          },
          {
            heading: "4. 点「生成脚本」",
            body: "AI 导演会看你的商品图，写好一份脚本：每个镜头拍什么、说哪句话。写脚本约 1–3 分钟，请先别关这一页。接着画两张开场画面，一般一两分钟；这时可以先离开，脚本留在成品库的「还没开拍」里，点开就能接着做。",
            tip: "这一步不算条数，中途可以取消。网络断了也不用重来，Aivora 会找到那份脚本接着做。",
          },
          {
            heading: "5. 挑好画面，点「用这一张，生成视频」",
            body: "商品画得更准的那张，点「选这一张」。台词也看一眼，不对就点「改台词」。再点「用这一张，生成视频」，才开始做。一般 10–15 分钟出片，少数要半小时以上。",
            tip: "页面可以关掉。关之前它会写明怎么告诉你结果：发邮件，或者等你下次打开 Aivora。",
          },
          {
            heading: "6. 下载、发出去",
            body: "做好的成片在「成品库」。发之前从头看一遍：AI 会弄错细节。「下载成片」拿到带口播、配乐和字幕的 MP4；「发布这条视频」里有写好的文案和话题，复制就能用，还写着各个平台的 AI 标签在哪里打开。",
          },
        ],
        cta: "去做第一条",
      },
      "en-US": {
        title: "Make your first video",
        summary: "Six steps, with the name of every button you press.",
        features: ["Photos", "Spoken language", "Script", "Opening frame", "Download"],
        sections: [
          {
            heading: "1. Add your product photos",
            body: "On the New video page, add at least one real photo of your product. Front, side and a close-up work best. The video is made from these photos; with more than 6, only the first 6 are used.",
            tip: "Sharp photos from several angles help the product look right. There is a guide about photos too.",
          },
          {
            heading: "2. Describe your product",
            body: "Say what it is, who uses it, and why people like it. Add your idea for the video if you have one. A few sentences are enough: “Muslin baby bibs, three in a pack. With the bib on, the puree lands on the bib and the shirt stays clean.” If you'd rather not write, “Write it for me” makes a first version from your photos. Once there is some text, the same button becomes “Polish my words”.",
          },
          {
            heading: "3. Check the language, length and shape",
            body: "“Spoken language” is what people say in the video, and the captions use it too: English (Canada), French (Québec) or Chinese (Mandarin). It follows your description until you pick one; after that, your last choice is kept. Then set “Length” (15 or 30 seconds) and “Shape” (vertical, wide or square). For a vertical video, “Where you'll post it” keeps the captions clear of the app's buttons.",
            tip: `Good settings are already chosen, so you can leave the rest alone. To decide more yourself, open “More options”: “Video style” sets what kind of video you get, and “Change the opening” sets how it starts (${openings("en-US")}).`,
          },
          {
            heading: "4. Choose “Write the script”",
            body: "The AI director studies your photos and writes a script: what each shot shows and what is said. This takes about 1 to 3 minutes; please keep the page open. Two opening frames are then drawn, usually in a minute or two. You can leave while that happens: your script waits in your library under “Not made yet”.",
            tip: "This step doesn't use up a video, and you can cancel it. If your connection drops, Aivora finds the script and carries on.",
          },
          {
            heading: "5. Pick a frame and make the video",
            body: "On the frame where your product looks right, choose “Use this one”. Read the spoken lines too; “Edit line” lets you change one. Then choose “Use this frame and make the video”. Most videos take 10 to 15 minutes; a few take over half an hour.",
            tip: "You can close the page. It tells you how you'll hear from us: by email, or the next time you open Aivora.",
          },
          {
            heading: "6. Download and post",
            body: "Your finished video is in your library. Watch it to the end before you post it: AI can get a detail wrong. “Download video” gives you an MP4 with the voice, music and captions in it. “Post this video” gives you a text and hashtags to copy, and shows where to turn on the AI label in each app.",
          },
        ],
        cta: "Make your first video",
      },
      "fr-CA": {
        title: "Créer votre première vidéo",
        summary: "Six étapes, avec le nom de chaque bouton.",
        features: ["Photos", "Langue de la narration", "Scénario", "Image d'ouverture", "Téléchargement"],
        sections: [
          {
            heading: "1. Ajoutez vos photos de produit",
            body: "Choisissez «\u00a0Nouvelle vidéo\u00a0» («\u00a0Créer\u00a0» au bas de l'écran sur un téléphone), puis ajoutez au moins une vraie photo de votre produit, et jusqu'à\u00a09. De face, de côté et de près, c'est l'idéal. La vidéo est créée à partir de ces photos; s'il y en a plus de\u00a06, seules les 6\u00a0premières servent.",
            tip: "Des photos nettes, prises sous plusieurs angles, aident à bien rendre le produit. Un article du guide leur est consacré.",
          },
          {
            heading: "2. Décrivez votre produit",
            body: "Dites ce que c'est, qui s'en sert, où, et la seule chose à retenir. Quelques phrases suffisent\u00a0: «\u00a0Bavoirs en mousseline pour bébé, paquet de trois. Le bavoir attrape la purée, et le chandail reste propre.\u00a0» Si vous ne savez pas par où commencer, «\u00a0Rédiger avec l'IA\u00a0» écrit une première version à partir de vos photos. Dès qu'il y a du texte, le même bouton devient «\u00a0Améliorer mon texte\u00a0».",
          },
          {
            heading: "3. Vérifiez la langue, la durée et le format",
            body: "«\u00a0Langue de la narration\u00a0», c'est la langue parlée dans la vidéo, et celle des sous-titres\u00a0: anglais (Canada), français (Québec) ou chinois (mandarin). Elle suit votre description jusqu'à ce que vous en choisissiez une; ensuite, votre dernier choix est conservé. Réglez aussi «\u00a0Durée\u00a0» (15 ou 30\u00a0secondes) et «\u00a0Format\u00a0» (vertical, horizontal ou carré). Pour une vidéo verticale, «\u00a0Pour publier sur\u00a0» garde les sous-titres à l'écart des boutons de l'application.",
            tip: `De bons réglages sont déjà choisis; vous pouvez laisser le reste tel quel. Pour décider vous-même, ouvrez «\u00a0Plus d'options\u00a0»\u00a0: «\u00a0Style de vidéo\u00a0» donne le ton, et «\u00a0Début de la vidéo\u00a0» fixe les premières secondes (${openings("fr-CA")}).`,
          },
          {
            heading: "4. Choisissez «\u00a0Obtenir le scénario\u00a0»",
            body: "Le réalisateur IA étudie vos photos et écrit le scénario\u00a0: ce que montre chaque plan et ce qu'on y dit. Ça prend de 1 à 3\u00a0minutes; gardez la page ouverte. Deux images d'ouverture sont ensuite créées, habituellement en une minute ou deux. Vous pouvez alors quitter la page\u00a0: vous retrouverez votre scénario dans votre bibliothèque, sous «\u00a0À terminer\u00a0».",
            tip: "Cette étape ne compte pas dans vos vidéos du mois, et vous pouvez l'annuler. Si la connexion est coupée, Aivora retrouve le scénario et reprend à partir de là. Pas besoin de recommencer.",
          },
          {
            heading: "5. Choisissez une image et créez la vidéo",
            body: "Sous l'image où votre produit est le mieux rendu, choisissez «\u00a0Utiliser celle-ci\u00a0». Lisez aussi les répliques; «\u00a0Modifier\u00a0» permet d'en changer une. Choisissez ensuite «\u00a0Créer la vidéo avec cette image\u00a0»\u00a0: la création commence. La plupart des vidéos prennent de 10 à 15\u00a0minutes; quelques-unes, plus d'une demi-heure.",
            tip: "Vous pouvez fermer la page. Elle vous dit comment vous aurez des nouvelles\u00a0: par courriel, ou à votre prochaine visite dans Aivora.",
          },
          {
            heading: "6. Téléchargez et publiez",
            body: "Votre vidéo terminée est dans votre bibliothèque. Regardez-la jusqu'au bout, puis choisissez «\u00a0Télécharger la vidéo\u00a0»\u00a0: vous obtenez un MP4 avec la voix, la musique et les sous-titres. «\u00a0Publier cette vidéo\u00a0» vous donne un texte et des mots-clics prêts à copier, et vous montre où activer la mention IA dans chaque application.",
          },
        ],
        cta: "Créer ma première vidéo",
      },
    },
  },
  {
    slug: "storyboard",
    minutes: 2,
    cover: "/guide/storyboard.jpg",
    href: "/app/create",
    copy: {
      "zh-CN": {
        title: "看脚本，改台词",
        summary: "开拍之前先看 AI 打算怎么拍。台词不对当场改，画面不对重画一张，都不算条数。",
        features: ["脚本", "改台词", "开场画面"],
        sections: [
          {
            heading: "写好之后你会看到什么",
            body: "两张开场画面，和一份脚本。片子从你挑的那张开始，照着脚本一次做完；每个镜头在第几秒、说哪句话、拍什么，都写在里面。哪张先画好都可以直接点「选这一张」，不用等另一张。",
          },
          {
            heading: "改台词",
            body: "引号里的话会念出来，也会做成字幕，价钱、店名、优惠都核对一遍。不对就点「改台词」，改好点「保存」；边写就会告诉你这个镜头里说不说得完。",
            tip: "字幕、右上角 Logo 和片尾落款，现在能在「更多设置」里改，视频做好之后也能改。「AI 生成」那行小字只能在生成视频之前选。",
          },
          {
            heading: "画面不满意，重画一张",
            steps: ["点那张下面的「重画这一张」", "写一句要怎么改（比如「镜头再近一点，露出拉链细节」），不写也行", "再点一次「重画这一张」：只重画这一张，另一张和脚本都不变"],
            tip: "选商品和你的照片更一致的那张；两张都走样就先重画，别带着走样的画面开拍。重画不算条数。",
          },
          {
            heading: "脚本不对路，重新写",
            body: "拍的不是你想要的场景、卖点没讲到，就点「放弃这份脚本」：照片和描述都留着。把描述写具体一点（谁在用、在哪用、最想让人记住哪一点），再点「生成脚本」。想从自己写的话开始，在「更多设置」里填「你自己的口播稿」：AI 导演照着它写，放不下时会缩短。每句台词都还能用「改台词」逐字定。",
          },
          {
            heading: "想过几天再拍",
            body: "不用当场做完。点「先做另一条」，这份脚本就留在成品库的「还没开拍」里，14 天内点开都能接着做。脚本还没写就离开也没关系：照片、描述和选项，这台设备会记 14 天。",
          },
        ],
        cta: "去做视频",
      },
      "en-US": {
        title: "Check your script and pick an opening frame",
        summary: "See how the video will go and fix anything here, before it uses up a video.",
        features: ["Script", "Spoken lines", "Opening frame"],
        sections: [
          {
            heading: "What you see",
            body: "Two opening frames and a script. Your video starts on the frame you pick, then follows the script shot by shot. For each shot you see when it plays, what is said and what it shows. You don't have to wait for both frames: as soon as one is ready, you can choose “Use this one”.",
          },
          {
            heading: "Change a spoken line",
            body: "The words in quotation marks are spoken and shown as captions, so check prices, names and offers. To change one, choose “Edit line”, write your own, then choose “Save”. As you type, the page tells you whether the line fits the shot.",
            tip: "You can change the captions, the corner logo and the end card now, under “More options”, or later, once the video is finished. The AI label can only be set before the video is made.",
          },
          {
            heading: "Redraw a frame",
            steps: [
              "Choose “Redraw” under the frame",
              "Say what should change, such as “closer, so the zipper shows”, or leave it empty",
              "Choose “Redraw” once more. Only this frame changes; the other one and the script stay as they are",
            ],
            tip: "Use the frame where the product matches your photos best. If neither one does, redraw before you make the video. Redrawing doesn't use up a video.",
          },
          {
            heading: "Start over with another idea",
            body: "If the scene is wrong or the main point is missing, choose “Discard this script”. Your photos and description stay. Say more clearly who uses the product, where, and what to remember, then choose “Write the script” again. To start from your own words, fill in “Your own voice-over script” under “More options”: the AI director follows it, and may shorten it to fit. You can still change any line with “Edit line”.",
          },
          {
            heading: "Come back to it later",
            body: "You don't have to make the video today. Choose “Start another video”, and this script waits in your library under “Not made yet”. It's kept there for 14 days. If you leave before you have a script, this device remembers your photos, text and settings for 14 days.",
          },
        ],
        cta: "Make a video",
      },
      "fr-CA": {
        title: "Lire le scénario et choisir l'image d'ouverture",
        summary: "Voyez comment la vidéo va se dérouler et corrigez-la ici, avant qu'elle compte dans vos vidéos du mois.",
        features: ["Scénario", "Répliques", "Image d'ouverture"],
        sections: [
          {
            heading: "Ce que vous voyez",
            body: "Deux images d'ouverture et un scénario. La vidéo commence sur l'image que vous choisissez, puis enchaîne les plans. Pour chaque plan, vous voyez à quel moment il passe, ce qu'on y dit et ce qu'il montre. Pas besoin d'attendre les deux images\u00a0: dès que l'une est prête, vous pouvez choisir «\u00a0Utiliser celle-ci\u00a0».",
          },
          {
            heading: "Changer une réplique",
            body: "Les mots entre guillemets sont dits à voix haute et affichés en sous-titres; vérifiez donc les prix, les noms et les offres. Pour en changer, choisissez «\u00a0Modifier\u00a0», écrivez votre réplique, puis choisissez «\u00a0Enregistrer\u00a0». Pendant que vous écrivez, la page vous dit si la réplique entre dans le plan.",
            tip: "Les sous-titres, le logo et la carte de fin peuvent encore changer, maintenant dans «\u00a0Plus d'options\u00a0» ou une fois la vidéo prête. Seule la mention «\u00a0Généré par IA\u00a0» se choisit avant.",
          },
          {
            heading: "Refaire une image",
            steps: [
              "Choisissez «\u00a0Refaire\u00a0» sous l'image",
              "Dites ce qu'il faut changer, par exemple «\u00a0plus près, pour qu'on voie la fermeture éclair\u00a0», ou laissez le champ vide",
              "Choisissez «\u00a0Refaire\u00a0» encore une fois. Seule cette image change; l'autre et le scénario restent tels quels",
            ],
            tip: "Prenez l'image où le produit ressemble le plus à vos photos. Si aucune ne convient, refaites-en une avant de créer la vidéo. Ça ne compte pas dans vos vidéos du mois.",
          },
          {
            heading: "Repartir d'une autre idée",
            body: "Si ce n'est pas la bonne scène, ou si l'essentiel manque, choisissez «\u00a0Abandonner ce scénario\u00a0». Vos photos et votre description sont conservées. Précisez qui se sert du produit, où, et ce qu'il faut retenir, puis choisissez de nouveau «\u00a0Obtenir le scénario\u00a0». Pour partir de votre propre texte, remplissez «\u00a0Votre propre texte de narration\u00a0» dans «\u00a0Plus d'options\u00a0»\u00a0: le réalisateur IA le suit, quitte à le raccourcir pour qu'il tienne. Vous pouvez toujours fixer chaque mot avec «\u00a0Modifier\u00a0».",
          },
          {
            heading: "Y revenir plus tard",
            body: "Vous n'avez pas à créer la vidéo aujourd'hui. Choisissez «\u00a0Commencer une autre vidéo\u00a0»\u00a0: ce scénario vous attend dans votre bibliothèque, sous «\u00a0À terminer\u00a0». Vous pouvez le reprendre pendant 14\u00a0jours. Si vous partez avant d'avoir un scénario, cet appareil garde en mémoire vos photos, votre texte et vos réglages pendant 14\u00a0jours.",
          },
        ],
        cta: "Créer une vidéo",
      },
    },
  },
  {
    slug: "templates",
    minutes: 2,
    cover: "/guide/styles.jpg",
    href: "/app/create",
    copy: {
      "zh-CN": {
        title: "选一种风格",
        summary: "二十来种风格，每一种都是一套拍法。拿不准就留「自动匹配」，让 AI 导演按商品来定。",
        features: ["风格", "换个开头"],
        sections: [
          {
            heading: "五组风格，各管一种目的",
            body: "在创作页打开「更多设置」，第一项就是「风格」。",
            steps: styleGroups("zh-CN", {
              sell: "{group}：{names}。讲清它好在哪、为什么值得买。",
              seed: "{group}：{names}。让人想拥有。",
              texture: "{group}：{names}。慢一点、近一点，卖用料和做工。",
              story: "{group}：{names}。用一个小故事带出商品。",
              place: "{group}：{names}。放上场地照片，AI 照着它们做一段走进厂房或门店的画面，最后落到商品。",
            }),
            tip: "选中一种，下面会写一句它拍出来是什么感觉。优惠写在描述里：价格会念出来、做成字幕，不会画进画面。",
          },
          {
            heading: "换个开头",
            body: `风格管整条视频怎么拍，「换个开头」管前两秒怎么抓人：${openings("zh-CN")}。同一件商品换个开头，就是另一条视频。`,
          },
          {
            heading: "同一件商品多拍几条",
            body: "在成片详情里点「用同样的素材再做一条」，换一种风格就是一条新的；也可以在「换个开头再做一条」里直接挑一种开场。",
          },
        ],
        cta: "去选风格",
      },
      "en-US": {
        title: "Pick a style",
        summary: "About twenty styles, from a fast ad to a quiet close-up. If you're not sure, leave it to the AI director.",
        features: ["Video style", "Change the opening"],
        sections: [
          {
            heading: "The five groups",
            body: "On the New video page, open “More options”. “Video style” is the first choice there. Leave it on “Let the AI director decide” and it picks a style that suits your product.",
            steps: styleGroups("en-US", {
              sell: "{group}: {names}. To show what it does and why to buy it.",
              seed: "{group}: {names}. To show it in everyday life.",
              texture: "{group}: {names}. Slower and closer, for materials and workmanship.",
              story: "{group}: {names}. A short story with your product in it.",
              place: "{group}: {names}. A visit to where it's made or sold, made from your photos of the place.",
            }),
            tip: "When you pick one, the line under the menu says what to expect. Write any offer in your description: prices are spoken and shown in the captions, never drawn into the picture.",
          },
          {
            heading: "Change the opening",
            body: `The style sets the whole video; “Change the opening” sets the first two seconds: ${openings("en-US")}.`,
          },
          {
            heading: "More videos of the same product",
            body: "Open a finished video and choose “Make another with the same photos”, then pick another style. Or pick an opening right there, under “Make another with a different opening”.",
          },
        ],
        cta: "Pick a style",
      },
      "fr-CA": {
        title: "Choisir un style",
        summary: "Une vingtaine de styles, de la pub rythmée au gros plan tout en douceur. Si vous hésitez, le réalisateur IA choisit pour vous.",
        features: ["Style de vidéo", "Début de la vidéo"],
        sections: [
          {
            heading: "Cinq familles de styles",
            body: "Au moment de créer une vidéo, ouvrez «\u00a0Plus d'options\u00a0»\u00a0: «\u00a0Style de vidéo\u00a0» est le premier choix. Laissez «\u00a0Choix automatique\u00a0» et le réalisateur IA choisit un style qui convient à votre produit.",
            steps: styleGroups("fr-CA", {
              sell: "{group}\u00a0: {names}. Pour montrer ce que le produit change et donner envie de commander.",
              seed: "{group}\u00a0: {names}. Pour que les gens s'imaginent avec le produit.",
              texture: "{group}\u00a0: {names}. Plus lent et plus près, pour les belles matières et le travail soigné.",
              story: "{group}\u00a0: {names}. Une courte histoire où votre produit a son rôle.",
              place: "{group}\u00a0: {names}. Une visite de l'endroit où le produit est fait ou vendu, créée à partir de vos photos du lieu.",
            }),
            tip: "Quand vous choisissez un style, la ligne sous le menu vous dit à quoi vous attendre. Écrivez vos offres dans la description\u00a0: les prix sont dits à voix haute et affichés en sous-titres, jamais dessinés dans l'image.",
          },
          {
            heading: "Début de la vidéo",
            body: `Le style donne le ton à toute la vidéo; «\u00a0Début de la vidéo\u00a0» décide des premières secondes\u00a0: ${openings("fr-CA")}.`,
          },
          {
            heading: "D'autres vidéos du même produit",
            body: "Ouvrez une vidéo terminée et choisissez «\u00a0En faire une autre avec les mêmes photos\u00a0», puis changez de style. Vous pouvez aussi choisir directement sous «\u00a0En faire une autre avec un début différent\u00a0».",
          },
        ],
        cta: "Choisir un style",
      },
    },
  },
  {
    slug: "brand",
    minutes: 2,
    cover: "/guide/brand.jpg",
    href: "/app/create",
    copy: {
      "zh-CN": {
        title: "加上 Logo 和片尾落款",
        summary: "两种带品牌的方式，都在合成时加上去，不让 AI 去画：名字不会写错，Logo 不会变形。",
        features: ["品牌", "右上角 Logo", "片尾落款"],
        sections: [
          {
            heading: "先把品牌存一次",
            body: "在「品牌」页点「新建品牌包」，填品牌名和结尾那句话，上传 Logo，再勾上「默认用这个品牌包」。Logo 用透明底的 PNG 最好，白底深色线稿也可以。",
          },
          {
            heading: "右上角 Logo",
            body: "创作页「更多设置」里打开「全程在右上角挂上 Logo」，成片右上角会一直挂着你的 Logo：文字和线条的变成白色，整块颜色的徽章保留原色。每条单独开，默认不带。",
          },
          {
            heading: "片尾落款",
            steps: [
              "做视频时在「更多设置」里打开「片尾落款」；已经做好的视频，在成片详情的「换字幕 / Logo / 片尾落款」里加",
              "填品牌名；还可以加结尾那句话（比如「主页看更多」），在品牌名上方带上 Logo",
              "已经做好的视频再点「更新成片」，一般不到一分钟",
            ],
            tip: "落款在最后两秒压在画面上，视频不会变长，不算条数；随时可以关掉，再更新一次。",
          },
          {
            heading: "商品上本来就有的 Logo",
            body: "商品上印着的字和图形，是照着你的照片做的。想让它清楚：Logo 正对镜头、光线均匀、多给一张特写。很小的字在成片里可能有细微变形，价格、促销这类字建议放在片尾落款或发布文案里。",
          },
        ],
        cta: "去做视频",
      },
      "en-US": {
        title: "Show your brand: corner logo and end card",
        summary: "Both are added when the video is put together, not drawn by the AI: your name is spelled right and your logo keeps its shape.",
        features: ["Brand page", "Corner logo", "End card"],
        sections: [
          {
            heading: "Save your brand once",
            body: "On the Brand page, choose “New brand kit”. Add your brand name, your logo and a closing line, then tick “Use this kit by default”. A PNG logo with a transparent background works best; dark lines on white also work.",
          },
          {
            heading: "Corner logo",
            body: "On the New video page, open “More options” and turn on “Keep your logo in the top-right corner”. It stays there for the whole video. Lettering and line logos turn white; coloured badges keep their colours. It's off to start with, and you decide for each video.",
          },
          {
            heading: "End card",
            steps: [
              "When you make a video, turn on “End card” under “More options”. For a finished video, open it and go to “Change captions, logo or end card”",
              "Enter your brand name. You can also add a closing line, such as “See more on our profile”, and show your logo above the name",
              "On a finished video, choose “Update the video”. It usually takes under a minute",
            ],
            tip: "The end card appears over the picture for the last two seconds. It doesn't make the video longer or use up another video, and you can turn it off again at any time.",
          },
          {
            heading: "A logo printed on the product",
            body: "The words and marks on your product come from your photos. Keep the logo facing the camera, in even light, and add a close-up. Very small text can come out slightly different in the video, so put prices and offers on the end card or in your post.",
          },
        ],
        cta: "Make a video",
      },
      "fr-CA": {
        title: "Montrer votre marque\u00a0: le logo et la carte de fin",
        summary: "Les deux s'ajoutent au montage, sans être dessinés par l'IA\u00a0: votre nom est bien écrit et votre logo garde sa forme.",
        features: ["Page Marque", "Logo", "Carte de fin"],
        sections: [
          {
            heading: "Enregistrer votre marque une seule fois",
            body: "Dans la page Marque, choisissez «\u00a0Ajouter une marque\u00a0». Ajoutez le nom de votre marque, votre logo et une phrase de fin, puis cochez «\u00a0Utiliser cette marque par défaut\u00a0». Un logo en PNG à fond transparent donne le meilleur résultat; un dessin foncé sur fond blanc fonctionne aussi.",
          },
          {
            heading: "Le logo dans le coin",
            body: "Au moment de créer une vidéo, ouvrez «\u00a0Plus d'options\u00a0» et activez «\u00a0Afficher votre logo dans le coin supérieur droit\u00a0». Il y reste pendant toute la vidéo. Les lettres et les dessins au trait deviennent blancs; un écusson en couleur garde ses couleurs. L'option est désactivée au départ, et vous décidez pour chaque vidéo.",
          },
          {
            heading: "La carte de fin",
            steps: [
              "Au moment de créer une vidéo, activez «\u00a0Carte de fin\u00a0» dans «\u00a0Plus d'options\u00a0». Si la vidéo est déjà terminée, ouvrez-la et allez à «\u00a0Changer les sous-titres, le logo ou la carte de fin\u00a0»",
              "Entrez le nom de votre marque. Vous pouvez aussi ajouter une courte phrase, comme «\u00a0Voyez-en plus sur notre profil\u00a0», et afficher votre logo au-dessus du nom",
              "Si la vidéo est déjà terminée, choisissez «\u00a0Mettre la vidéo à jour\u00a0». Ça prend habituellement moins d'une minute",
            ],
            tip: "La carte apparaît sur l'image pendant les deux dernières secondes. Elle n'allonge pas la vidéo et ne compte pas comme une vidéo de plus. Vous pouvez la retirer en tout temps.",
          },
          {
            heading: "Le logo imprimé sur le produit",
            body: "Les mots et les dessins qui figurent sur votre produit viennent de vos photos. Placez le logo face à l'appareil, dans une lumière égale, et ajoutez un gros plan. Les très petits caractères peuvent changer un peu dans la vidéo; mettez plutôt les prix et les offres sur la carte de fin ou dans votre publication.",
          },
        ],
        cta: "Créer une vidéo",
      },
    },
  },
  {
    slug: "library",
    minutes: 2,
    cover: "/guide/library.jpg",
    href: "/app/library",
    copy: {
      "zh-CN": {
        title: "成品库怎么用",
        summary: "做好的视频都在这里。字幕和片尾落款可以换，不算条数；画面不满意就整条重拍，或者再做一条。",
        features: ["下载", "发布", "换字幕", "再做一条"],
        sections: [
          {
            heading: "下载和分享",
            body: "「下载成片」拿 MP4，口播、配乐和字幕都在里面；「下载字幕（SRT）」拿单独的字幕文件。手机上点「分享或保存」，可以直接交给别的应用。做好的视频不会自动删掉，不用急着全部下载。",
          },
          {
            heading: "发出去",
            body: "「发布这条视频」里有写好的文案和话题，只用视频里的台词和你填过的名字，复制后可以再改；下面写着各个平台的 AI 标签在哪里打开。",
          },
          {
            heading: "换字幕、Logo 或片尾落款",
            body: "「换字幕 / Logo / 片尾落款」里可以开关字幕、换样式和位置，加上或去掉右上角 Logo 和片尾落款，再点「更新成片」，一般不到一分钟。画面不重拍，不算条数；没换成，就还是现在这条。口播和配乐是随片子一起做出来的，这里不能单独换。",
          },
          {
            heading: "画面不满意：整条重拍",
            steps: ["在成片详情里点「重拍整条」", "写一句想怎么改，不写也行", "点「开始重拍」，照同一份脚本重新做一遍"],
            tip: "不算新的一条；试用版每月新拍和重拍加起来最多 6 次。新的做好之前，现在这条一直在；没做成，就还是现在这条，这次也不算。",
          },
          {
            heading: "同一件商品再拍一条",
            body: "点「用同样的素材再做一条」，商品图、描述、时长和画幅都会带回创作页。「换个开头再做一条」也一样，开场直接换好。「做一条法语版」「做一条英语版」是换一种台词语言，脚本重新写。每做一条都用掉本月的 1 条。",
          },
          {
            heading: "告诉我们这条怎么样",
            body: "在「这条成片怎么样？」里点「满意」或「不满意」。不满意就选一下哪里不对（商品不像、画面或动作不自然、没按我说的拍、口播或字幕有问题），页面会告诉你接下来可以怎么做。评价只用来改进出片质量，随时可以改。",
          },
        ],
        cta: "打开成品库",
      },
      "en-US": {
        title: "Library: download, post, make changes",
        summary: "Every video you make is here. Change the captions or the end card, remake a video, or make another one.",
        features: ["Download", "Post", "Captions", "Make another"],
        sections: [
          {
            heading: "Download or share",
            body: "“Download video” gives you an MP4 with the voice, music and captions in it. “Download captions (SRT)” gives you the captions in a separate file. On a phone, “Share or save” sends the video straight to your other apps. Finished videos aren't deleted automatically, so there's no rush.",
          },
          {
            heading: "Post it",
            body: "“Post this video” gives you a text and hashtags to copy. They only use what the video says and the names you gave us, so change what you like. Below them, you'll see where to turn on the AI label in each app.",
          },
          {
            heading: "Change the captions, the logo or the end card",
            body: "Under “Change captions, logo or end card”, turn the captions on or off, change their style and position, and add or remove the corner logo or the end card. Then choose “Update the video”; it usually takes under a minute. The footage stays the same, and it doesn't use up another video. The voice and the music are made together with the picture, so they can't be changed here.",
          },
          {
            heading: "The picture isn't right: remake the video",
            steps: ["On the video's page, choose “Remake the video”", "Say what should change, if you like", "Choose “Start the remake”. The whole video is made again from the same script"],
            tip: "It doesn't use up a video, but new videos and remakes share one monthly limit. You keep the video you have until the new one is ready, and you keep it if the remake fails.",
          },
          {
            heading: "Make another one",
            body: "“Make another with the same photos” takes your photos, description, length and shape back to the New video page. “Make another with a different opening” does the same and changes how the video starts. “Make this in French” or “Make this in English” gives you the other language, with a new script. Each one uses one more of your videos this month.",
          },
          {
            heading: "Tell us how it turned out",
            body: "Under “How did this video turn out?”, choose “Good” or “Not good”. If something is off, say what: “The product looks wrong”, “Looks or moves unnaturally”, “Not what I described”, “The voice or the captions”. The page then shows what you can do next. We only use your answer to make better videos, and you can change it anytime.",
          },
        ],
        cta: "Open your library",
      },
      "fr-CA": {
        title: "Bibliothèque\u00a0: télécharger, publier, modifier",
        summary: "Toutes vos vidéos sont ici. Changez les sous-titres ou la carte de fin, refaites une vidéo ou créez-en une autre.",
        features: ["Téléchargement", "Publication", "Sous-titres", "Autre version"],
        sections: [
          {
            heading: "Télécharger ou partager",
            body: "«\u00a0Télécharger la vidéo\u00a0» vous donne un MP4 avec la voix, la musique et les sous-titres. «\u00a0Télécharger les sous-titres (SRT)\u00a0» vous donne les sous-titres dans un fichier à part. Sur un téléphone, «\u00a0Partager ou enregistrer\u00a0» envoie la vidéo directement à vos autres applications. Vos vidéos terminées ne sont pas supprimées automatiquement\u00a0: rien ne presse.",
          },
          {
            heading: "Publier",
            body: "«\u00a0Publier cette vidéo\u00a0» vous donne un texte et des mots-clics prêts à copier. Ils reprennent les répliques de la vidéo et les noms que vous nous avez donnés; changez ce que vous voulez. Plus bas, vous voyez où activer la mention IA dans chaque application.",
          },
          {
            heading: "Changer les sous-titres, le logo ou la carte de fin",
            body: "Sous «\u00a0Changer les sous-titres, le logo ou la carte de fin\u00a0», affichez ou masquez les sous-titres, changez leur style et leur position, ajoutez ou retirez le logo dans le coin ou la carte de fin. Choisissez ensuite «\u00a0Mettre la vidéo à jour\u00a0»; ça prend habituellement moins d'une minute. Le reste ne change pas, et ça ne compte pas comme une vidéo de plus. La voix et la musique sont créées avec la vidéo; on ne peut pas les changer ici.",
          },
          {
            heading: "L'image ne convient pas\u00a0: refaire la vidéo",
            steps: ["Dans la page de la vidéo, choisissez «\u00a0Refaire la vidéo\u00a0»", "Dites ce qu'il faut changer, si vous le voulez", "Choisissez «\u00a0Lancer la nouvelle version\u00a0». Toute la vidéo est refaite à partir du même scénario"],
            tip: "Ça ne compte pas comme une nouvelle vidéo, mais les nouvelles et les refaites partagent une même limite chaque mois. Vous gardez la version actuelle tant que la nouvelle n'est pas prête, et aussi si la création échoue.",
          },
          {
            heading: "En faire une autre",
            body: "«\u00a0En faire une autre avec les mêmes photos\u00a0» reprend vos photos, votre description, la durée et le format. «\u00a0En faire une autre avec un début différent\u00a0» fait la même chose et change les premières secondes. «\u00a0Créer la version anglaise\u00a0» ou «\u00a0Créer la version française\u00a0» vous donne l'autre langue, avec un nouveau scénario. Chacune compte comme une vidéo de plus ce mois-ci.",
          },
          {
            heading: "Nous dire ce que vous en pensez",
            body: "Sous «\u00a0Que pensez-vous de cette vidéo?\u00a0», choisissez «\u00a0J'aime\u00a0» ou «\u00a0Je n'aime pas\u00a0». Si quelque chose cloche, dites quoi\u00a0: «\u00a0Le produit est mal rendu\u00a0», «\u00a0Image ou mouvements peu naturels\u00a0», «\u00a0Pas ce que j'ai décrit\u00a0», «\u00a0La voix ou les sous-titres\u00a0». La page vous montre ensuite ce que vous pouvez faire. Votre avis sert seulement à améliorer les vidéos, et vous pouvez le modifier en tout temps.",
          },
        ],
        cta: "Ouvrir votre bibliothèque",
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
        title: "条数怎么算",
        summary: "什么时候算一条，没做成怎么办，怎么取消。",
        features: ["本月已用", "没做成", "取消"],
        sections: [
          {
            heading: "什么时候算一条",
            body: "点「用这一张，生成视频」开拍，就用掉本月的 1 条。创作页上写着本月用了几条，每月 1 日重新算。生成脚本、重画开场画面、换字幕和片尾落款都不算。",
            tip: "试用版每月能写 10 份脚本。新拍和整条重拍加起来最多 6 次：做满 3 条新的，还能重拍 3 次；重拍得更多，新的就做不满 3 条。",
          },
          {
            heading: "等的时候",
            body: "一般 10–15 分钟出片，少数要半小时以上。页面可以关掉，也可以接着做别的视频。页面上会写会不会发邮件；不管发不发，下次打开 Aivora 都会告诉你结果。不想收邮件，点邮件最下面的「不再接收视频邮件」。",
          },
          {
            heading: "没做成",
            body: "点开那条就能看到原因。没做成不算条数，用掉的那一条一般几分钟内自动退给你。多数情况点「照原脚本再试一次」就行；没过安全检查、照片读不出来的，先改描述或换照片。照片和描述都留着。",
          },
          {
            heading: "做好之前随时可以取消",
            body: "点开那条，选「取消这条」。这一条马上退给你，照片和描述都留着；脚本和开场画面要重新做。",
          },
          {
            heading: "标明是 AI 做的",
            body: "片子是 AI 生成的，TikTok、Instagram、Facebook 和 YouTube 都要求标明。发布时打开平台自己的 AI 标签，「发布这条视频」里写着在哪里开；想让画面角上一直标着「AI 生成」，要在生成视频之前到「更多设置」里打开。",
          },
        ],
        cta: "去做视频",
      },
      "en-US": {
        title: "What counts toward your videos each month",
        summary: "When a video counts, what happens if it fails, and how to cancel.",
        features: ["What counts", "Failed videos", "Cancelling"],
        sections: [
          {
            heading: "What counts",
            body: "A video counts once you choose “Use this frame and make the video”. The New video page shows how many you've used, and the count starts over on the 1st of each month. Writing a script, redrawing a frame, and changing the captions or the end card don't count.",
            tip: "On the free trial you get 10 scripts a month. New videos and remakes share a limit of 6, so with 3 new videos you still have 3 remakes.",
          },
          {
            heading: "While a video is being made",
            body: "Most videos take 10 to 15 minutes; a few take over half an hour. You can close the page, or make other videos in the meantime. The page says whether we'll email you; either way, Aivora tells you how it went the next time you open it. To stop the emails, use “Stop emails about your videos” at the bottom of any of them.",
          },
          {
            heading: "If a video fails",
            body: "Open it to see what happened. It stops counting, usually within a few minutes. Most of the time you can choose “Try again with the same script”. If the content filter stopped it, or a photo couldn't be read, change the description or the photos first. Your photos and description are kept.",
          },
          {
            heading: "Cancel any time before it's ready",
            body: "Open the video and choose “Cancel this video”. It stops counting right away. Your photos and description are kept, but you'll need a new script and a new opening frame.",
          },
          {
            heading: "Say it was made with AI",
            body: "Your videos are made with AI, and TikTok, Instagram, Facebook and YouTube ask you to say so. Turn on their AI label when you post; “Post this video” shows where. To show an “AI-generated” label in the video itself, turn it on under “More options” before you make the video.",
          },
        ],
        cta: "Make a video",
      },
      "fr-CA": {
        title: "Comment vos vidéos du mois sont comptées",
        summary: "À partir de quand une vidéo compte, ce qui se passe si elle échoue et comment l'annuler.",
        features: ["Vidéos du mois", "Échecs", "Annulation"],
        sections: [
          {
            heading: "Quand une vidéo est comptée",
            body: "Une vidéo compte dès que vous choisissez «\u00a0Créer la vidéo avec cette image\u00a0». La page où vous créez vos vidéos affiche combien vous en avez utilisé, et le compteur repart à zéro le 1er\u00a0du mois. Écrire un scénario, refaire une image, changer les sous-titres ou la carte de fin\u00a0: rien de tout ça ne compte.",
            tip: "Pendant l'essai gratuit, vous avez droit à 10\u00a0scénarios par mois. Les nouvelles vidéos et les refaites partagent une limite de 6\u00a0: après 3\u00a0nouvelles vidéos, vous pouvez encore en refaire\u00a03.",
          },
          {
            heading: "Pendant la création",
            body: "La plupart des vidéos prennent de 10 à 15\u00a0minutes; quelques-unes, plus d'une demi-heure. Vous pouvez fermer la page, ou créer d'autres vidéos entre-temps. La page vous dit si vous recevrez un courriel; dans tous les cas, Aivora vous donne des nouvelles à votre prochaine visite. Si vous ne voulez plus de courriels, choisissez «\u00a0Ne plus recevoir de courriels au sujet de vos vidéos\u00a0» au bas de l'un d'eux.",
          },
          {
            heading: "Si une vidéo échoue",
            body: "Ouvrez-la pour voir ce qui s'est passé. D'habitude, elle n'est plus comptée après quelques minutes; vous n'avez rien à faire. La plupart du temps, vous pouvez choisir «\u00a0Réessayer avec le même scénario\u00a0». Si le filtre de contenu l'a refusée ou si une photo n'a pas pu être lue, changez d'abord la description ou les photos. Vos photos et votre description sont conservées.",
          },
          {
            heading: "Annuler tant qu'elle n'est pas prête",
            body: "Ouvrez la vidéo et choisissez «\u00a0Annuler cette vidéo\u00a0». Dès ce moment, elle n'est plus comptée. Vos photos et votre description sont conservées, mais il faudra un nouveau scénario et une nouvelle image d'ouverture.",
          },
          {
            heading: "Dire que c'est fait avec l'IA",
            body: "Vos vidéos sont faites avec l'IA, et TikTok, Instagram, Facebook et YouTube demandent de l'indiquer. Activez leur mention IA au moment de publier; «\u00a0Publier cette vidéo\u00a0» vous montre où. Pour afficher la mention «\u00a0Généré par IA\u00a0» dans la vidéo elle-même, activez-la dans «\u00a0Plus d'options\u00a0» avant de créer la vidéo.",
          },
        ],
        cta: "Créer une vidéo",
      },
    },
  },
  {
    slug: "photo-tips",
    minutes: 1,
    cover: "/guide/photo-tips.jpg",
    href: "/app/create",
    copy: {
      "zh-CN": {
        title: "拍好商品图",
        summary: "片子里的商品是照着你的照片做的。照片上看不到的，AI 只能猜。",
        features: ["商品图", "商品尺寸", "商品"],
        sections: [
          {
            heading: "怎么拍",
            steps: [
              "正面、侧面、细节各一张，光线均匀",
              "商品占画面一半以上，背景干净",
              "带真实使用场景的照片再加一两张",
              "一条视频只放同一款商品（颜色、配件一致）",
              "最好的放前面：超过 6 张时只用最前面的 6 张",
            ],
          },
          {
            heading: "避免什么",
            body: "别用带大段文字、水印或拼图的图；不同款式混在一起上传，AI 会把它们混成一个不存在的商品。片子里的人都是 AI 做的，你或店员的人像照不会出现在片子里。没有使用权的照片、没得到同意的人像，都不要放。",
          },
          {
            heading: "写上实际大小",
            body: "在「更多设置」里填「商品尺寸」，比如「直径约 8 厘米，一只手能握住」，商品在画面里才不会忽大忽小。",
          },
          {
            heading: "存下来，下次接着用",
            body: "在「商品」页把名字、卖点、尺寸和照片存一次，以后点「拍一条」就全带进创作页。",
          },
        ],
        cta: "去上传",
      },
      "en-US": {
        title: "Take good product photos",
        summary: "The video is made from your photos. What they don't show, the AI guesses.",
        features: ["Product photos", "Product size", "Products page"],
        sections: [
          {
            heading: "How to take them",
            steps: [
              "Take one from the front, one from the side and a close-up, in even light",
              "Let the product fill at least half the picture, on a plain background",
              "Add one or two photos of it in use",
              "Show one product per video: same colour, same parts",
              "Put the best photos first: with more than 6, only the first 6 are used",
            ],
          },
          {
            heading: "What to avoid",
            body: "Leave out collages and photos with large text or watermarks. Don't mix several versions of a product: the AI blends them into one that doesn't exist. Skip photos you don't have the right to use, or of people who haven't agreed. You and your staff can't appear in the video: the AI makes up the people in it.",
          },
          {
            heading: "Add the real size",
            body: "Under “More options”, fill in “Product size”, for example “about 8 cm across, fits in one hand”. It helps the product keep the same size from shot to shot.",
          },
          {
            heading: "Save them for next time",
            body: "On the Products page, save the name, selling points, size and photos once. “Make a video” then brings them all into a new video.",
          },
        ],
        cta: "Add photos",
      },
      "fr-CA": {
        title: "Réussir vos photos de produit",
        summary: "La vidéo est créée à partir de vos photos. Ce qu'elles ne montrent pas, l'IA le devine.",
        features: ["Photos du produit", "Dimensions", "Page Produits"],
        sections: [
          {
            heading: "Comment les prendre",
            steps: [
              "Prenez-en une de face, une de côté et un gros plan, dans une lumière égale",
              "Cadrez serré\u00a0: le produit occupe au moins la moitié de l'image, sur un fond uni",
              "Ajoutez une ou deux photos du produit en action",
              "Montrez un seul produit par vidéo\u00a0: même couleur, mêmes pièces",
              "Mettez les meilleures photos en premier\u00a0: s'il y en a plus de\u00a06, seules les 6\u00a0premières servent",
            ],
          },
          {
            heading: "Ce qu'il faut éviter",
            body: "Les photos avec de gros textes, des filigranes ou des collages. Plusieurs versions d'un même produit ensemble\u00a0: l'IA les mélange et crée un produit qui n'existe pas. Les photos que vous n'avez pas le droit d'utiliser, ou celles de personnes qui n'ont pas donné leur accord. Vous et votre équipe ne pouvez pas paraître dans la vidéo\u00a0: les personnes qu'on y voit sont créées par l'IA.",
          },
          {
            heading: "Indiquer les vraies dimensions",
            body: "Dans «\u00a0Plus d'options\u00a0», remplissez «\u00a0Dimensions du produit\u00a0», par exemple «\u00a0environ 8\u00a0cm de large, tient dans la main\u00a0». Le produit garde ainsi plus facilement la même taille d'un plan à l'autre.",
          },
          {
            heading: "Les garder pour la prochaine fois",
            body: "Dans la page Produits, enregistrez une seule fois le nom, les points forts, les dimensions et les photos. «\u00a0Créer une vidéo\u00a0» les reprend ensuite dans une nouvelle vidéo.",
          },
        ],
        cta: "Ajouter des photos",
      },
    },
  },
];

export function guideArticles(locale: Locale): GuideArticle[] {
  return ARTICLES.map(({ copy, ...article }) => ({ ...article, ...copy[locale] }));
}

export function guideArticle(slug: string, locale: Locale): GuideArticle | null {
  return guideArticles(locale).find((article) => article.slug === slug) ?? null;
}

export interface GuidePageCopy {
  title: string;
  subtitle: string;
  all: string;
  read: string;
  minutes: string;
  features: string;
  back: string;
  next: string;
  contact: string;
}

export const GUIDE_PAGE_COPY: Record<Locale, GuidePageCopy> = {
  "zh-CN": {
    title: "使用指南",
    subtitle: "从放照片到发出去，每一步怎么做、要等多久。",
    all: "全部教程",
    read: "开始阅读",
    minutes: "阅读 {n} 分钟",
    features: "涉及功能",
    back: "返回使用指南",
    next: "下一篇",
    contact: "还有问题就写信给我们：{email}",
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
    contact: "If you're still stuck, email us at {email}.",
  },
  "fr-CA": {
    title: "Guide d'utilisation",
    subtitle: "De la première photo à la vidéo publiée.",
    all: "Tous les articles",
    read: "Lire l'article",
    minutes: "Lecture\u00a0: {n}\u00a0min",
    features: "Sujets",
    back: "Retour au guide",
    next: "À lire ensuite",
    contact: "Il vous reste une question? Écrivez-nous à {email}.",
  },
};
