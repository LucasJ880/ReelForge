import type { Locale } from "./config";

/**
 * 账号页（/app/account）的文案，三种语言一份。纯数据：客户端组件可直接引用。
 * 占位符：{contact} 联系邮箱、{limit} 每月条数、{min} / {max} 密码和店名的长度，都由调用方从管这件事的代码里取数填上。
 * 「这个月还剩几条」那一句和侧栏是同一句（platform-copy 的 shell.videosLeft）。
 */

/// /api/account/* 的错误码
export type AccountErrorCode =
  | "INVALID_INPUT"
  | "INVALID_NAME"
  | "RATE_LIMITED"
  | "WRONG_PASSWORD"
  | "WEAK_PASSWORD"
  | "SAME_PASSWORD"
  | "SIGN_IN_THROTTLED";

interface AccountCopy {
  tab: string;
  /** 每一行存不上时的那一句（断网、服务端出错） */
  notSaved: string;
  shop: { label: string; rename: string; save: string; cancel: string; invalid: string };
  email: { label: string; change: string };
  videos: {
    label: string;
    /** 免费的那一档 / 其余各档：每月几条、什么时候有新的 */
    free: string;
    paid: string;
    more: string;
    call: string;
  };
  language: { label: string; hint: string };
  mail: { label: string; hint: string; unavailable: string };
  password: {
    label: string;
    change: string;
    current: string;
    next: string;
    note: string;
    save: string;
    done: string;
    /** 换好了，但这台设备没能自动重新登录 */
    signInAgain: string;
    forgot: string;
    errors: Record<"WRONG_PASSWORD" | "WEAK_PASSWORD" | "SAME_PASSWORD", string>;
  };
  data: { label: string; body: string; keep: string; privacy: string };
}

const COPY: Record<Locale, AccountCopy> = {
  "en-US": {
    tab: "Account · Aivora",
    notSaved: "That wasn’t saved. Check your internet and try again.",
    shop: {
      label: "Business name",
      rename: "Rename",
      save: "Save",
      cancel: "Cancel",
      invalid: "Enter a name, up to {max} characters.",
    },
    email: {
      label: "Email",
      change: "You sign in with this address and we write to it. To change it, write to {contact}.",
    },
    videos: {
      label: "Videos",
      free: "{limit} free videos a month. You get new ones on the 1st.",
      paid: "{limit} videos a month. You get new ones on the 1st.",
      more: "If you need more, work with our team for 30 days. We agree on the price before anything starts.",
      call: "Ask for a call",
    },
    language: { label: "Language", hint: "Our emails to you use this language too." },
    mail: {
      label: "Email me when a video is ready",
      hint: "Also when one couldn’t be made.",
      unavailable: "We can’t send email right now, so no message will come when a video is ready. You’ll find it in your library.",
    },
    password: {
      label: "Password",
      change: "Change password",
      current: "Current password",
      next: "New password ({min} characters or more)",
      note: "Your other devices are signed out within a minute.",
      save: "Save new password",
      done: "Your password is changed.",
      signInAgain: "Your password is changed. Sign in again with the new one.",
      forgot: "Forgot your current password?",
      errors: {
        WRONG_PASSWORD: "That isn’t your current password.",
        WEAK_PASSWORD: "Use {min} to {max} characters for the new password.",
        SAME_PASSWORD: "That’s the password you already have. Choose a different one.",
      },
    },
    data: {
      label: "Your data",
      body: "To get a copy of your data or to delete your account, write to {contact} from the address above. We check that the request comes from you and answer within 30 days.",
      keep: "Deleting can’t be undone. Download the videos you want to keep first.",
      privacy: "Privacy Policy",
    },
  },
  "fr-CA": {
    tab: "Compte · Aivora",
    notSaved: "Ce n’est pas enregistré. Vérifiez votre accès Internet, puis réessayez.",
    shop: {
      label: "Nom de l’entreprise",
      rename: "Renommer",
      save: "Enregistrer",
      cancel: "Annuler",
      invalid: "Entrez un nom d’au plus {max}\u00a0caractères.",
    },
    email: {
      label: "Courriel",
      change: "C’est l’adresse de votre compte; nous vous écrivons à cette adresse. Pour la changer, écrivez à {contact}.",
    },
    videos: {
      label: "Vidéos",
      free: "{limit}\u00a0vidéos gratuites par mois. Vous en recevez de nouvelles le 1er de chaque mois.",
      paid: "{limit}\u00a0vidéos par mois. Vous en recevez de nouvelles le 1er de chaque mois.",
      more: "S’il vous en faut plus, travaillez avec notre équipe pendant 30\u00a0jours. Nous convenons du prix avant de commencer.",
      call: "Demander un appel",
    },
    language: { label: "Langue", hint: "Nos courriels vous sont aussi envoyés dans cette langue." },
    mail: {
      label: "M’écrire quand une vidéo est prête",
      hint: "Et aussi quand une vidéo n’a pas pu être créée.",
      unavailable:
        "Nous ne pouvons pas envoyer de courriels pour l’instant\u00a0: vous ne recevrez donc rien quand une vidéo sera prête. Vous la trouverez dans votre bibliothèque.",
    },
    password: {
      label: "Mot de passe",
      change: "Changer le mot de passe",
      current: "Mot de passe actuel",
      next: "Nouveau mot de passe ({min}\u00a0caractères ou plus)",
      note: "Vos autres appareils seront déconnectés d’ici une minute.",
      save: "Enregistrer le mot de passe",
      done: "Votre mot de passe a été changé.",
      signInAgain: "Votre mot de passe a été changé. Connectez-vous de nouveau avec le nouveau.",
      forgot: "Mot de passe actuel oublié?",
      errors: {
        WRONG_PASSWORD: "Ce n’est pas votre mot de passe actuel.",
        WEAK_PASSWORD: "Le nouveau mot de passe doit contenir de {min} à {max}\u00a0caractères.",
        SAME_PASSWORD: "C’est déjà votre mot de passe. Choisissez-en un autre.",
      },
    },
    data: {
      label: "Vos renseignements",
      body: "Pour obtenir une copie de vos renseignements ou supprimer votre compte, écrivez à {contact} à partir de l’adresse ci-dessus. Nous vérifions que la demande vient bien de vous et nous répondons dans un délai de 30\u00a0jours.",
      keep: "La suppression est définitive. Téléchargez d’abord les vidéos que vous voulez garder.",
      privacy: "Politique de confidentialité",
    },
  },
  "zh-CN": {
    tab: "账号 · Aivora",
    notSaved: "没存上。检查一下网络，再试一次。",
    shop: { label: "店名 / 公司名", rename: "改名", save: "保存", cancel: "取消", invalid: "填一个名字，最多 {max} 个字。" },
    email: { label: "邮箱", change: "登录用它，我们也往这里发信。要换邮箱，写信到 {contact}。" },
    videos: {
      label: "视频",
      free: "每月免费做 {limit} 条，下个月 1 日又有新的。",
      paid: "每月 {limit} 条，下个月 1 日又有新的。",
      more: "想多做几条，就和我们一起试 30 天。做什么、多少钱，谈好了再开始。",
      call: "约个电话",
    },
    language: { label: "语言", hint: "我们发给你的邮件也用这种语言。" },
    mail: {
      label: "视频做好了发邮件告诉我",
      hint: "没做成也会说一声。",
      unavailable: "现在发不了邮件，视频做好了不会有信。做好的都在成品库里。",
    },
    password: {
      label: "密码",
      change: "换密码",
      current: "现在的密码",
      next: "新密码（至少 {min} 位）",
      note: "别的设备会在一分钟内退出登录。",
      save: "保存新密码",
      done: "密码换好了。",
      signInAgain: "密码换好了，用新密码重新登录。",
      forgot: "现在的密码记不得了？",
      errors: {
        WRONG_PASSWORD: "现在的密码不对。",
        WEAK_PASSWORD: "新密码至少 {min} 位，最多 {max} 位。",
        SAME_PASSWORD: "这就是现在的密码，换一个不一样的。",
      },
    },
    data: {
      label: "你的数据",
      body: "要一份自己的数据，或者删除账号，用上面那个邮箱写信到 {contact}。我们核对是你本人，30 天内答复。",
      keep: "删了不能恢复，要留的视频先下载。",
      privacy: "隐私政策",
    },
  },
};

export function getAccountCopy(locale: Locale): AccountCopy {
  return COPY[locale];
}
