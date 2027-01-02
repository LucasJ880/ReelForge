import type { Locale } from "@/i18n/config";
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
    /** 重拍没成：那条做好的片还在，说的是「新的一版」，不能叫人以为手里这条坏了 */
    remakeHappened: Record<FilmFailureCause, string>;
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
      making: "正在做这条视频",
      finishing: "快好了",
      queued: "已经排上了",
      stepsLabel: "做到哪一步了",
      steps: { script: "脚本和开场画面", filming: "生成画面", finishing: "配字幕、合成成片" },
      stepDone: "已完成",
      leaveWithEmail: "这页可以关掉。做好了会发邮件告诉你，没做成也会。",
      leave: "这页可以关掉。下次打开 Aivora 会告诉你结果，成片在成品库里。",
      follow: {
        progress_unreachable: "暂时查不到视频模型那边的进度。你的片子还在排队，我们每分钟都会再查一次。",
        failure_unconfirmed: "视频模型说这一条出了问题，我们正在核实。真做不成，这一条会自动退给你。",
        restarted: "第一次在视频模型那边没做成，我们已经自动重新开始，还算同一条，一般还要 10 到 20 分钟。",
      },
      checkProgress: "现在查一次进度",
      stillMaking: "查过了，还在做。",
      checkFailed: "没查到最新进度，过几分钟再试。",
    },
    problem: {
      happened: {
        video_model: "视频模型这次没能做完。",
        timeout: "视频模型做得太久，这一次已经停下。",
        content_check: "视频模型的安全检查没让这条通过，也没说是哪里不行。可能是描述里的某个词，也可能是某张照片。",
        photo_missing: "有一张商品照片读不出来。",
        finishing: "画面已经做好，最后一步（配字幕、合成）没成。",
        unusable_footage: "画面有损坏或者不完整，合不成视频。不是你照片的问题。",
        never_started: "还没开始做就停下了。",
        unconfirmed: "视频模型没有回音，这一条没做出来。为了不重复做，我们没有再交第二次。",
      },
      remakeHappened: {
        video_model: "视频模型没能做完新的一版。",
        timeout: "新的一版做得太久，这一次已经停下。",
        content_check: "视频模型的安全检查没让新的一版通过，也没说是哪里不行。可能是你写的要求里的某个词。",
        photo_missing: "有一张商品照片读不出来。",
        finishing: "新的画面已经做好，最后一步（配字幕、合成）没成。",
        unusable_footage: "新的画面有损坏或者不完整，用不了。",
        never_started: "新的一版还没开始做就停下了。",
        unconfirmed: "视频模型没有回音，新的一版没做出来。为了不重复做，我们没有再交第二次。",
      },
      retiredRoute: "这条是用已经停用的旧视频模型做的，没法照原样再做。",
      creditReturned: "这一条不算条数。",
      creditOnItsWay: "这一条几分钟内会自动退给你。",
      creditLate: "这一条还没退给你。联系我们，我们来处理。",
      retry: "照原脚本再试一次",
      retryCost: "再试一次算 1 条；还是没做成就不算。",
      change: "改照片或描述，重新来",
      changePhotos: "换照片，重新来",
      contact: "联系我们",
      idLabel: "视频编号",
    },
    retry: {
      started: "已经重新开始，这页会自动更新。",
      failed: "没能重新开始，再试一次；还不行就联系我们。",
    },
    cancelled: {
      title: "这条已经取消",
      kept: "照片和描述都还在；脚本和开场画面要重新做。",
      restart: "用同样的照片重新开始",
    },
    mail: { subject: "Aivora 视频 {id}", body: "视频编号：{id}\n\n遇到的问题：\n" },
    share: {
      action: "分享或保存",
      preparing: "正在准备文件…",
      tapAgain: "好了，再点一次就能分享",
      failed: "这里分享不了，改用下载。",
    },
    post: {
      copy: "复制文案和话题",
      copied: "复制好了，去平台里粘贴。",
      copyFailed: "没复制上。长按文字，自己复制。",
      labelTitle: "发布时打开平台的 AI 标签",
      labelHint: "看着像实拍的 AI 视频，这几个平台都要求标明。",
      labels: [
        { platform: "TikTok", how: "发布前打开「AI-generated content」。如果是在卖东西，推广内容那一项也要打开。", source: LABEL_SOURCES.tiktok },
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
      leaveWithEmail: "You can close this page. We’ll email you when it’s ready, or if something goes wrong.",
      leave: "You can close this page. The next time you open Aivora we’ll tell you how it went, and the video will be in your library.",
      follow: {
        progress_unreachable: "We can’t get an update from the video model right now. Your video is still in line, and we check again every minute.",
        failure_unconfirmed:
          "The video model reported a problem, and we’re confirming it. If this video can’t be made, it won’t count toward your videos this month.",
        restarted:
          "The first attempt failed on the video model’s side. We’ve started it again for you, and it still counts as one video. This usually takes another 10 to 20 minutes.",
      },
      checkProgress: "Check progress now",
      stillMaking: "Checked. It’s still being made.",
      checkFailed: "We couldn’t get the latest progress. Try again in a minute.",
    },
    problem: {
      happened: {
        video_model: "The video model couldn’t finish this one.",
        timeout: "The video model took too long, so we stopped this attempt.",
        content_check: "The video model’s content filter stopped this one and doesn’t say why. It can be a word in your description or one of your photos.",
        photo_missing: "One of your product photos couldn’t be read.",
        finishing: "Your footage is done, but the last step (captions and final cut) didn’t work.",
        unusable_footage: "The footage came back damaged or incomplete, so this one couldn’t be finished. Your photos aren’t the problem.",
        never_started: "This one stopped before we started making it.",
        unconfirmed: "The video model didn’t confirm that it received this one. We stopped here so it wouldn’t be made twice.",
      },
      remakeHappened: {
        video_model: "The video model couldn’t finish the new version.",
        timeout: "The new version took too long, so we stopped it.",
        content_check: "The video model’s content filter stopped the new version and doesn’t say why. A word in what you asked for may be the cause.",
        photo_missing: "One of your product photos couldn’t be read.",
        finishing: "The new footage is done, but the last step (captions and final cut) didn’t work.",
        unusable_footage: "The new footage came back damaged or incomplete, so we couldn’t use it.",
        never_started: "The new version stopped before we started making it.",
        unconfirmed: "The video model didn’t confirm that it received the remake. We stopped here so it wouldn’t be made twice.",
      },
      retiredRoute: "This one was made with an older video model we no longer use, so it can’t be made again as it was.",
      creditReturned: "It doesn’t count toward your videos this month.",
      creditOnItsWay: "Within a few minutes, it will stop counting toward your videos this month.",
      creditLate: "It’s still counted in your videos this month, and it shouldn’t be. Contact us and we’ll fix it.",
      retry: "Try again with the same script",
      retryCost: "Trying again counts toward your videos this month only if it works.",
      change: "Change the photos or description",
      changePhotos: "Change the photos and start over",
      contact: "Contact us",
      idLabel: "Video ID",
    },
    retry: {
      started: "Started again. You can follow it on this page.",
      failed: "That didn’t start. Try again, and contact us if it keeps happening.",
    },
    cancelled: {
      title: "You cancelled this video",
      kept: "Your photos and description are still here. You’ll need a new script and a new opening frame.",
      restart: "Start again with the same photos",
    },
    mail: { subject: "Aivora video {id}", body: "Video ID: {id}\n\nWhat went wrong:\n" },
    share: {
      action: "Share or save",
      preparing: "Getting your video…",
      tapAgain: "Ready. Tap again to share",
      failed: "Sharing doesn’t work here. Use the download instead.",
    },
    post: {
      copy: "Copy the text and hashtags",
      copied: "Copied. Now paste it into your post.",
      copyFailed: "That didn’t copy. Press and hold the text to copy it yourself.",
      labelTitle: "Turn on the AI label when you post",
      labelHint: "These apps ask you to say when a realistic video was made with AI.",
      labels: [
        { platform: "TikTok", how: "Turn on “AI-generated content” before you post. If you’re selling something, turn on the promotional content disclosure too.", source: LABEL_SOURCES.tiktok },
        { platform: "Instagram and Facebook", how: "Add the AI label when you post.", source: LABEL_SOURCES.meta },
        { platform: "YouTube Shorts", how: "In YouTube Studio, under Attributes, set “AI use” to Yes.", source: LABEL_SOURCES.youtube },
      ],
      source: "Official instructions",
    },
  },
  "fr-CA": {
    waiting: {
      making: "Votre vidéo est en création",
      finishing: "C’est presque prêt",
      queued: "Votre vidéo est en attente",
      stepsLabel: "Où en est la vidéo",
      steps: { script: "Scénario et image d’ouverture", filming: "Création de la vidéo", finishing: "Sous-titres et montage final" },
      stepDone: "Terminé",
      leaveWithEmail: "Vous pouvez fermer cette page. Nous vous enverrons un courriel quand la vidéo sera prête, ou si quelque chose ne va pas.",
      leave: "Vous pouvez fermer cette page. À votre prochaine visite, Aivora vous dira comment ça s’est passé, et la vidéo sera dans votre bibliothèque.",
      follow: {
        progress_unreachable: "L’IA qui crée les vidéos ne répond pas pour l’instant. Votre vidéo est toujours dans la file d’attente, et nous vérifions de nouveau chaque minute.",
        failure_unconfirmed:
          "L’IA signale un problème avec votre vidéo, et nous le vérifions. Si elle ne peut pas être créée, elle ne comptera pas dans vos vidéos du mois.",
        restarted:
          "Le premier essai a échoué. Nous avons relancé la création pour vous, et ça compte toujours comme une seule vidéo. Il faut habituellement encore de 10 à 20\u00a0minutes.",
      },
      checkProgress: "Vérifier la progression",
      stillMaking: "C’est vérifié\u00a0: la création est toujours en cours.",
      checkFailed: "Nous n’avons pas pu vérifier la progression. Réessayez dans un instant.",
    },
    problem: {
      happened: {
        video_model: "L’IA n’a pas réussi à terminer cette vidéo.",
        timeout: "La création prenait trop de temps; nous avons arrêté cet essai.",
        content_check: "Le filtre de contenu de l’IA a refusé cette vidéo. La cause peut être un mot de la description ou une photo.",
        photo_missing: "Une de vos photos de produit n’a pas pu être lue.",
        finishing: "La vidéo a été générée, mais la dernière étape (sous-titres et montage final) n’a pas fonctionné.",
        unusable_footage: "La vidéo nous est arrivée endommagée ou incomplète, et nous n’avons pas pu la terminer. Vos photos ne sont pas en cause.",
        never_started: "Cette vidéo s’est arrêtée avant le début de la création.",
        unconfirmed: "L’IA n’a pas confirmé qu’elle avait bien reçu votre demande. Pour ne pas créer la vidéo deux fois, nous ne l’avons pas envoyée de nouveau.",
      },
      remakeHappened: {
        video_model: "L’IA n’a pas réussi à terminer la nouvelle version.",
        timeout: "La nouvelle version prenait trop de temps; nous avons arrêté cet essai.",
        content_check: "Le filtre de contenu de l’IA a refusé la nouvelle version. La cause peut être un mot dans les changements demandés.",
        photo_missing: "Une de vos photos de produit n’a pas pu être lue.",
        finishing: "La nouvelle version a été générée, mais la dernière étape (sous-titres et montage final) n’a pas fonctionné.",
        unusable_footage: "La nouvelle version nous est arrivée endommagée ou incomplète, et nous n’avons pas pu l’utiliser.",
        never_started: "La nouvelle version s’est arrêtée avant le début de la création.",
        unconfirmed: "L’IA n’a pas confirmé qu’elle avait bien reçu votre demande. Pour ne pas créer la nouvelle version deux fois, nous ne l’avons pas envoyée de nouveau.",
      },
      retiredRoute: "Cette vidéo a été faite avec un ancien modèle d’IA que nous n’utilisons plus; on ne peut donc pas la refaire telle quelle.",
      creditReturned: "Ça ne compte pas dans vos vidéos du mois.",
      creditOnItsWay: "D’ici quelques minutes, ça ne comptera plus dans vos vidéos du mois.",
      creditLate: "Cette vidéo compte encore dans vos vidéos du mois, ce qui n’est pas normal. Écrivez-nous et nous allons corriger ça.",
      retry: "Réessayer avec le même scénario",
      retryCost: "Un nouvel essai compte dans vos vidéos du mois, sauf s’il échoue aussi.",
      change: "Modifier les photos ou la description",
      changePhotos: "Changer les photos et recommencer",
      contact: "Nous écrire",
      idLabel: "Numéro de la vidéo",
    },
    retry: {
      started: "C’est reparti. Cette page se mettra à jour.",
      failed: "Ça n’a pas démarré. Réessayez, et écrivez-nous si ça continue.",
    },
    cancelled: {
      title: "Vous avez annulé cette vidéo",
      kept: "Vos photos et votre description sont toujours là. Il faudra un nouveau scénario et une nouvelle image d’ouverture.",
      restart: "Recommencer avec les mêmes photos",
    },
    mail: { subject: "Vidéo Aivora {id}", body: "Numéro de la vidéo\u00a0: {id}\n\nCe qui n’a pas fonctionné\u00a0:\n" },
    share: {
      action: "Partager ou enregistrer",
      preparing: "Préparation de la vidéo…",
      tapAgain: "Prêt\u00a0: touchez de nouveau",
      failed: "Le partage ne fonctionne pas ici. Téléchargez plutôt la vidéo.",
    },
    post: {
      copy: "Copier le texte et les mots-clics",
      copied: "Copié. Collez-le maintenant dans votre publication.",
      copyFailed: "La copie n’a pas fonctionné. Maintenez le doigt sur le texte pour le copier vous-même.",
      labelTitle: "Activez la mention IA au moment de publier",
      labelHint: "Ces applications demandent d’indiquer qu’une vidéo réaliste a été faite avec l’IA.",
      /// 核过原文的是这几个平台的英文页面：法语界面里叫什么没核过，所以先说要做什么，再附上英文的选项名
      labels: [
        { platform: "TikTok", how: "Avant de publier, indiquez que le contenu est généré par l’IA (l’option «\u00a0AI-generated content\u00a0» en anglais). Si vous vendez quelque chose, indiquez aussi que la vidéo est promotionnelle.", source: LABEL_SOURCES.tiktok },
        { platform: "Instagram et Facebook", how: "Ajoutez la mention IA au moment de publier.", source: LABEL_SOURCES.meta },
        { platform: "YouTube Shorts", how: "Dans YouTube Studio, parmi les attributs de la vidéo, indiquez que l’IA a été utilisée (l’option «\u00a0AI use\u00a0» en anglais).", source: LABEL_SOURCES.youtube },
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
): { happened: string; credit: string | null; startOver: string; contactUs: boolean } {
  const copy = COPY[locale].problem;
  return {
    happened: film.retryBlocked === "retired_route" ? copy.retiredRoute : copy.happened[film.cause],
    credit: filmCreditText(locale, film),
    contactUs: film.retryBlocked !== null || isCreditLate(film),
    startOver:
      film.cause === "photo_missing"
        ? copy.changePhotos
        : film.retryBlocked
          ? COPY[locale].cancelled.restart
          : copy.change,
  };
}

/** 「联系我们」：编号已经写在标题和正文里，商家不用自己找。 */
export function filmContactHref(locale: Locale, email: string, videoId: string): string {
  const { subject, body } = COPY[locale].mail;
  const fill = (text: string) => encodeURIComponent(text.replace("{id}", videoId));
  return `mailto:${email}?subject=${fill(subject)}&body=${fill(body)}`;
}
