import type { Locale } from "@/i18n/config";
import { getPlatformCopy } from "@/i18n/platform-copy";
import type { FilmFailureCause, FilmRetryBlock } from "@/lib/library/film-failure";
import type { FilmFollowState } from "@/lib/video-generation/film-follow-state";

/**
 * 成片页各个状态的话：在做、没做成、取消了、发出去；成品库「需要处理」用的是同一组说法。
 * 每句都对得上系统真做了的事：额度没退回就不说退回了，邮件没开就不说会发邮件。
 */
export interface FilmPageCopy {
  waiting: {
    making: string;
    finishing: string;
    queued: string;
    stepsLabel: string;
    steps: { script: string; filming: string; finishing: string };
    stepDone: string;
    /** 邮件开着、而且这个账号收得到，才能用这一句 */
    leaveWithEmail: string;
    leave: string;
    /** 还在做、但进度条说不出来的情况：查不到进度、在确认出没出错、自动重来过 */
    follow: Record<FilmFollowState, string>;
    checkProgress: string;
    /** 查完了还是老样子 */
    stillMaking: string;
    checkFailed: string;
  };
  problem: {
    happened: Record<FilmFailureCause, string>;
    retiredRoute: string;
    creditReturned: string;
    creditOnItsWay: string;
    creditLate: string;
    retry: string;
    /** 「再试一次」底下：这一次算不算额度 */
    retryCost: string;
    change: string;
    /** 照片读不出来时用这一句：要换的是照片 */
    changePhotos: string;
    contact: string;
    idLabel: string;
  };
  retry: { started: string; failed: string };
  cancelled: { title: string; kept: string; restart: string };
  mail: { subject: string; body: string };
  share: { action: string; preparing: string; tapAgain: string; failed: string };
  post: {
    title: string;
    hint: string;
    copy: string;
    copied: string;
    copyFailed: string;
    labelTitle: string;
    labelHint: string;
    labels: ReadonlyArray<{ platform: string; how: string; source: string }>;
    source: string;
  };
}

/// 各平台自己写着这条规矩的页面（2026-12-31 核过原文）
const LABEL_SOURCES = {
  tiktok: "https://ads.tiktok.com/business/library/AI_Safety_Essentials_for_Advertisers_on_TikTok.pdf",
  meta: "https://transparency.meta.com/enforcement/taking-action/transparency-for-ai-generated-media/",
  youtube: "https://support.google.com/youtube/answer/14328491",
} as const;

const COPY: Record<Locale, FilmPageCopy> = {
  "zh-CN": {
    waiting: {
      making: "正在做这条片",
      finishing: "快好了",
      queued: "已经排上了",
      stepsLabel: "做到哪一步了",
      steps: { script: "脚本和开场画面", filming: "拍摄画面", finishing: "配字幕、合成成片" },
      stepDone: "已完成",
      leaveWithEmail: "这页可以关掉。做好了会发邮件告诉你，没做成也会。",
      leave: "这页可以关掉。下次打开 Aivora 会告诉你结果，成片在成品库里。",
      follow: {
        progress_unreachable: "暂时查不到视频模型那边的进度。你的片子还在排队，我们每分钟都会再查一次。",
        failure_unconfirmed: "视频模型报告出了问题，我们正在确认。真做不成，额度会自动退回。",
        restarted: "第一次生成在视频模型那边失败了，我们已自动重新开始，不额外扣额度，通常还需 10–20 分钟。",
      },
      checkProgress: "现在查一次进度",
      stillMaking: "查过了，还在做。",
      checkFailed: "没能查到最新进度，请稍后再试。",
    },
    problem: {
      happened: {
        video_model: "视频模型这次没能做完。",
        timeout: "视频模型做得太久，这一次已经停下。",
        content_check: "视频模型的安全检查没让这条通过。",
        photo_missing: "有一张商品照片读不出来。",
        finishing: "画面已经拍好，最后一步（配字幕、合成）没成。",
        unusable_footage: "拍回来的画面有损坏或者不完整，没法合成成片。",
        never_started: "还没开始拍就停下了。",
        unconfirmed: "没能确认视频模型收到了这一条，为了不重复做，没有再提交第二次。",
      },
      retiredRoute: "这条是用已经停用的旧视频模型做的，没法照原样再做。",
      creditReturned: "额度已经退回。",
      creditOnItsWay: "额度几分钟内会自动退回。",
      creditLate: "额度还没退回来。请联系我们，我们来处理。",
      retry: "照原脚本再试一次",
      retryCost: "再试一次算 1 条额度；没做成会自动退回。",
      change: "改描述，重新来",
      changePhotos: "换照片，重新来",
      contact: "联系我们",
      idLabel: "视频编号",
    },
    retry: {
      started: "已经重新开始，这页会自动更新。",
      failed: "没能重新开始，请再试一次；还不行就联系我们。",
    },
    cancelled: {
      title: "这条已经取消",
      kept: "照片和描述都还在。",
      restart: "用同样的照片重新开始",
    },
    mail: { subject: "Aivora 视频 {id}", body: "视频编号：{id}\n\n遇到的问题：\n" },
    share: {
      action: "分享或保存",
      preparing: "正在取片…",
      tapAgain: "取好了，再点一次",
      failed: "这里分享不了，请改用下载。",
    },
    post: {
      title: "发布这条片",
      hint: "用片里说的话和你填过的名字拼的，没有替你多说一句。粘贴后可以再改。",
      copy: "复制文案和话题",
      copied: "复制好了，去平台里粘贴。",
      copyFailed: "没复制上，请长按文字自己复制。",
      labelTitle: "发布时打开 AI 标识",
      labelHint: "看着像真拍的 AI 视频，这几个平台都要求说明。",
      labels: [
        { platform: "TikTok", how: "发布前打开「AI-generated content」；是在卖东西，再打开推广内容说明。", source: LABEL_SOURCES.tiktok },
        { platform: "Instagram、Facebook", how: "发布时加上 AI 标签。", source: LABEL_SOURCES.meta },
        { platform: "YouTube Shorts", how: "在 YouTube Studio 的 Attributes 里，把「AI use」选成 Yes。", source: LABEL_SOURCES.youtube },
      ],
      source: "官方说明",
    },
  },
  "en-US": {
    waiting: {
      making: "Your video is being made",
      finishing: "Almost there",
      queued: "Your video is in line",
      stepsLabel: "Where it is now",
      steps: { script: "Script and opening frame", filming: "Making the footage", finishing: "Captions and final cut" },
      stepDone: "Done",
      leaveWithEmail: "You can close this page. We'll email you when it's ready, or if something goes wrong.",
      leave: "You can close this page. The next time you open Aivora we'll tell you how it went, and the video will be in your library.",
      follow: {
        progress_unreachable: "We can't get an update from the video model right now. Your video is still in line, and we check again every minute.",
        failure_unconfirmed:
          "The video model reported a problem, and we're confirming it. If this video can't be made, it won't count toward your videos this month.",
        restarted:
          "The first attempt failed on the video model's side. We've started it again for you, and it still counts as one video. This usually takes another 10 to 20 minutes.",
      },
      checkProgress: "Check progress now",
      stillMaking: "Checked. It's still being made.",
      checkFailed: "We couldn't get the latest progress. Try again shortly.",
    },
    problem: {
      happened: {
        video_model: "The video model couldn't finish this one.",
        timeout: "The video model took too long, so we stopped this attempt.",
        content_check: "The video model's safety check turned this one down.",
        photo_missing: "One of your product photos couldn't be read.",
        finishing: "Your footage is done, but the last step (captions and final cut) didn't work.",
        unusable_footage: "The footage came back damaged or incomplete, so this one couldn't be finished.",
        never_started: "This one stopped before we started making it.",
        unconfirmed: "We couldn't confirm that the video model received this one, so we haven't sent it a second time.",
      },
      retiredRoute: "This one was made with an older video model we no longer use, so it can't be made again as it was.",
      creditReturned: "It doesn't count toward your videos this month.",
      creditOnItsWay: "Within a few minutes, it will stop counting toward your videos this month.",
      creditLate: "It's still counted in your videos this month, and it shouldn't be. Contact us and we'll fix it.",
      retry: "Try again with the same script",
      retryCost: "Trying again counts as one of your videos this month. If it doesn't work out, it won't count.",
      change: "Change the description and start over",
      changePhotos: "Change the photos and start over",
      contact: "Contact us",
      idLabel: "Video ID",
    },
    retry: {
      started: "Started again. This page updates by itself.",
      failed: "That didn't start. Try again, and contact us if it keeps happening.",
    },
    cancelled: {
      title: "You cancelled this video",
      kept: "Your photos and description are still here.",
      restart: "Start again with the same photos",
    },
    mail: { subject: "Aivora video {id}", body: "Video ID: {id}\n\nWhat went wrong:\n" },
    share: {
      action: "Share or save",
      preparing: "Getting your video…",
      tapAgain: "Ready. Tap again to share",
      failed: "Sharing doesn't work here. Use the download instead.",
    },
    post: {
      title: "Post this video",
      hint: "Put together from what the video says and the names you gave us. Nothing else is added. Paste it, then change what you like.",
      copy: "Copy caption and hashtags",
      copied: "Copied. Now paste it into your post.",
      copyFailed: "That didn't copy. Press and hold the text to copy it yourself.",
      labelTitle: "Turn on the AI label when you post",
      labelHint: "These apps ask you to say when a realistic video was made with AI.",
      labels: [
        { platform: "TikTok", how: "Turn on “AI-generated content” before you post. If you're selling something, turn on the promotional content disclosure too.", source: LABEL_SOURCES.tiktok },
        { platform: "Instagram and Facebook", how: "Add the AI label when you post.", source: LABEL_SOURCES.meta },
        { platform: "YouTube Shorts", how: "In YouTube Studio, under Attributes, set “AI use” to Yes.", source: LABEL_SOURCES.youtube },
      ],
      source: "Official page",
    },
  },
  "fr-CA": {
    waiting: {
      making: "Votre vidéo est en création",
      finishing: "C'est presque prêt",
      queued: "Votre vidéo est en attente",
      stepsLabel: "Où en est la vidéo",
      steps: { script: "Scénario et image d'ouverture", filming: "Création des images", finishing: "Sous-titres et montage final" },
      stepDone: "Terminé",
      leaveWithEmail: "Vous pouvez fermer cette page. Nous vous enverrons un courriel quand la vidéo sera prête, ou si quelque chose ne va pas.",
      leave: "Vous pouvez fermer cette page. À votre prochaine visite, Aivora vous dira comment ça s'est passé, et la vidéo sera dans votre bibliothèque.",
      follow: {
        progress_unreachable: "Le modèle vidéo ne répond pas pour l'instant. Votre vidéo est toujours dans la file d'attente, et nous vérifions de nouveau chaque minute.",
        failure_unconfirmed:
          "Le modèle vidéo signale un problème, et nous sommes en train de le confirmer. Si cette vidéo ne peut pas être créée, elle ne comptera pas dans vos vidéos du mois.",
        restarted:
          "Le premier essai a échoué du côté du modèle vidéo. Nous avons relancé la création pour vous, et ça compte toujours comme une seule vidéo. Il faut habituellement encore de 10 à 20\u00a0minutes.",
      },
      checkProgress: "Vérifier la progression",
      stillMaking: "C'est vérifié\u00a0: la création est toujours en cours.",
      checkFailed: "Nous n'avons pas pu vérifier la progression. Réessayez dans un instant.",
    },
    problem: {
      happened: {
        video_model: "Le modèle vidéo n'a pas pu terminer cette vidéo.",
        timeout: "Le modèle vidéo prenait trop de temps; nous avons arrêté cet essai.",
        content_check: "Le contrôle de sécurité du modèle vidéo a refusé cette vidéo.",
        photo_missing: "Une de vos photos de produit n'a pas pu être lue.",
        finishing: "Les images sont prêtes, mais la dernière étape (sous-titres et montage final) n'a pas fonctionné.",
        unusable_footage: "Les images reçues étaient endommagées ou incomplètes; cette vidéo n'a donc pas pu être terminée.",
        never_started: "Cette vidéo s'est arrêtée avant le début de la création.",
        unconfirmed: "Nous n'avons pas pu confirmer que le modèle vidéo avait bien reçu cette vidéo. Pour ne pas la faire deux fois, nous ne l'avons pas renvoyée.",
      },
      retiredRoute: "Cette vidéo a été faite avec un ancien modèle que nous n'utilisons plus; on ne peut donc pas la refaire telle quelle.",
      creditReturned: "Elle ne compte pas dans vos vidéos du mois.",
      creditOnItsWay: "D'ici quelques minutes, elle ne comptera plus dans vos vidéos du mois.",
      creditLate: "Elle compte encore dans vos vidéos du mois, ce qui n'est pas normal. Écrivez-nous et nous allons corriger ça.",
      retry: "Réessayer avec le même scénario",
      retryCost: "Un nouvel essai compte dans vos vidéos du mois. S'il ne fonctionne pas, il ne comptera pas.",
      change: "Modifier la description et recommencer",
      changePhotos: "Changer les photos et recommencer",
      contact: "Nous écrire",
      idLabel: "Numéro de la vidéo",
    },
    retry: {
      started: "C'est reparti. Cette page se met à jour toute seule.",
      failed: "Ça n'a pas démarré. Réessayez, et écrivez-nous si ça continue.",
    },
    cancelled: {
      title: "Vous avez annulé cette vidéo",
      kept: "Vos photos et votre description sont toujours ici.",
      restart: "Recommencer avec les mêmes photos",
    },
    mail: { subject: "Vidéo Aivora {id}", body: "Numéro de la vidéo\u00a0: {id}\n\nCe qui n'a pas fonctionné\u00a0:\n" },
    share: {
      action: "Partager ou enregistrer",
      preparing: "Préparation de la vidéo…",
      tapAgain: "Prêt\u00a0: touchez de nouveau",
      failed: "Le partage ne fonctionne pas ici. Téléchargez plutôt la vidéo.",
    },
    post: {
      title: "Publier cette vidéo",
      hint: "Rédigé à partir de ce que dit la vidéo et des noms que vous nous avez donnés, rien de plus. Collez le texte, puis modifiez-le à votre goût.",
      copy: "Copier le texte et les mots-clics",
      copied: "Copié. Collez-le maintenant dans votre publication.",
      copyFailed: "La copie n'a pas fonctionné. Maintenez le doigt sur le texte pour le copier vous-même.",
      labelTitle: "Activez la mention IA au moment de publier",
      labelHint: "Ces applications demandent d'indiquer qu'une vidéo réaliste a été faite avec l'IA.",
      /// 核过原文的是这几个平台的英文页面：法语界面里叫什么没核过，所以先说要做什么，再附上英文的选项名
      labels: [
        { platform: "TikTok", how: "Avant de publier, indiquez que le contenu est généré par l'IA (l'option «\u00a0AI-generated content\u00a0» en anglais). Si vous vendez quelque chose, activez aussi la divulgation de contenu promotionnel.", source: LABEL_SOURCES.tiktok },
        { platform: "Instagram et Facebook", how: "Ajoutez la mention IA au moment de publier.", source: LABEL_SOURCES.meta },
        { platform: "YouTube Shorts", how: "Dans YouTube Studio, parmi les attributs de la vidéo, indiquez que l'IA a été utilisée (l'option «\u00a0AI use\u00a0» en anglais).", source: LABEL_SOURCES.youtube },
      ],
      source: "Page officielle",
    },
  },
};

export function getFilmPageCopy(locale: Locale): FilmPageCopy {
  return COPY[locale];
}

/// 返还每分钟清扫一次：一小时还没退就是出了岔子，不能再说「几分钟内」；
/// 隔了一天还没打上返还标记的，是返还上线之前的老片，不提
const CREDIT_RETURN_EXPECTED_MS = 60 * 60_000;
const CREDIT_RETURN_WINDOW_MS = 24 * 60 * 60_000;

type FilmCredit = { creditReturned: boolean; at: Date };

/** 该退的额度过了时候还没退：页面请商家找我们，旁边就得有「联系我们」。 */
export function isCreditLate({ creditReturned, at }: FilmCredit, now: Date = new Date()): boolean {
  const waited = now.getTime() - at.getTime();
  return !creditReturned && waited >= CREDIT_RETURN_EXPECTED_MS && waited < CREDIT_RETURN_WINDOW_MS;
}

/** 额度现在怎么样了；说不准就是 null，页面上不写。 */
export function filmCreditText(locale: Locale, film: FilmCredit, now: Date = new Date()): string | null {
  const copy = COPY[locale].problem;
  if (film.creditReturned) return copy.creditReturned;
  if (isCreditLate(film, now)) return copy.creditLate;
  return now.getTime() - film.at.getTime() < CREDIT_RETURN_EXPECTED_MS ? copy.creditOnItsWay : null;
}

/**
 * 没做成的片：发生了什么、额度怎么样、从头再来的按钮叫什么。成片页和成品库「需要处理」说同样的话。
 * contactUs = 这条要找我们才有下文（不能再试，或者额度过了时候还没退）：成品库那一行跟着摆出「联系我们」。
 */
export function filmProblemText(
  locale: Locale,
  film: FilmCredit & { cause: FilmFailureCause; retryBlocked: FilmRetryBlock | null },
  now?: Date,
): { happened: string; credit: string | null; startOver: string; contactUs: boolean } {
  const copy = COPY[locale].problem;
  return {
    happened: film.retryBlocked === "retired_route" ? copy.retiredRoute : copy.happened[film.cause],
    credit: filmCreditText(locale, film, now),
    contactUs: film.retryBlocked !== null || isCreditLate(film, now),
    startOver:
      film.cause === "photo_missing"
        ? copy.changePhotos
        : film.retryBlocked
          ? getPlatformCopy(locale).library.makeAnother
          : copy.change,
  };
}

/** 「联系我们」：编号已经写在标题和正文里，商家不用自己找。 */
export function filmContactHref(locale: Locale, email: string, videoId: string): string {
  const { subject, body } = COPY[locale].mail;
  const fill = (text: string) => encodeURIComponent(text.replace("{id}", videoId));
  return `mailto:${email}?subject=${fill(subject)}&body=${fill(body)}`;
}
