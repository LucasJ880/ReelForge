import type { Locale } from "./config";

/**
 * 密码找回（/forgot-password、/reset-password 与那封重置邮件）的文案（1025 整合轮），三种语言一份。
 * 纯数据：客户端组件可直接引用。占位符 {minutes} / {contact} 由调用方替换。邮件用申请时页面的那种语言写。
 *
 * 口径：申请页无论邮箱是否注册、是否停用，一律给同一句中性回执（不泄露账号是否存在）；
 * 只有「发信没开通」是全站配置问题，才改成给联系邮箱。
 */

/// /api/auth/password-reset/request 的错误码（与注册路由同一风格：大写下划线，前端按语言出文案）
export type PasswordResetRequestErrorCode = "INVALID_EMAIL" | "RATE_LIMITED" | "INVALID_INPUT";

/// /api/auth/password-reset/confirm 的错误码
export type PasswordResetConfirmErrorCode = "INVALID_OR_EXPIRED" | "WEAK_PASSWORD" | "INVALID_INPUT";

interface PasswordResetCopy {
  metadata: { forgotTitle: string; resetTitle: string };
  forgot: {
    title: string;
    lead: string;
    email: string;
    submit: string;
    submitting: string;
    sent: string;
    sentHint: string;
    tryAnother: string;
    unavailableBefore: string;
    unavailableAfter: string;
    /** 申请太频繁被挡住时，跟在那句话后面：等不了还有一条路。{contact} 由页面换成邮箱链接 */
    limitHelp: string;
    remembered: string;
    backToLogin: string;
    networkError: string;
    errors: Record<PasswordResetRequestErrorCode, string>;
  };
  reset: {
    title: string;
    lead: string;
    password: string;
    confirm: string;
    submit: string;
    submitting: string;
    mismatch: string;
    /** 链接失效：换成这一个标题、这一句话和「重新获取链接」一颗按钮 */
    deadTitle: string;
    deadBody: string;
    requestNew: string;
    backToLogin: string;
    networkError: string;
    errors: Record<PasswordResetConfirmErrorCode, string>;
  };
  email: {
    subject: string;
    intro: string;
    action: string;
    /** 邮件里那颗按钮上的字（纯文本那份没有按钮，只有链接） */
    button: string;
    ignore: string;
    help: string;
  };
}

const ZH: PasswordResetCopy = {
  metadata: {
    forgotTitle: "找回密码 · Aivora",
    resetTitle: "设置新密码 · Aivora",
  },
  forgot: {
    title: "找回密码",
    lead: "输入注册时用的邮箱，我们发一封邮件给你。点里面的链接就能换新密码，{minutes} 分钟内有效。",
    email: "邮箱",
    submit: "发送重置链接",
    submitting: "正在发送…",
    sent: "如果这个邮箱注册过 Aivora，重置链接已经发出：{minutes} 分钟内有效，只能用一次。",
    sentHint: "几分钟内没收到，先看看垃圾邮件箱；也可能是注册时用了别的邮箱。",
    tryAnother: "换个邮箱再试",
    unavailableBefore: "现在发不了重置邮件。请用注册时的邮箱写信到 ",
    unavailableAfter: "，我们核对是你本人，就帮你重设密码。",
    limitHelp: "等不了的话，用注册时的邮箱写信到 {contact}。",
    remembered: "想起来了？",
    backToLogin: "返回登录",
    networkError: "没发出去。检查一下网络，再点一次。",
    errors: {
      INVALID_EMAIL: "邮箱地址不太对，请检查一下。",
      RATE_LIMITED: "申请太频繁了，请过一会儿再试。",
      INVALID_INPUT: "有一项填得不太对，请检查后再提交。",
    },
  },
  reset: {
    title: "设置新密码",
    lead: "新密码至少 8 位。保存后用新密码重新登录，其他设备会在一分钟内退出登录。",
    password: "新密码（至少 8 位）",
    confirm: "再输一次",
    submit: "保存新密码",
    submitting: "正在保存…",
    mismatch: "两次输入的密码不一致。",
    deadTitle: "这个链接失效了",
    deadBody: "每个链接只能用一次，{minutes} 分钟内有效。重新要一个，我们发到你邮箱。",
    requestNew: "重新获取链接",
    backToLogin: "返回登录",
    networkError: "新密码没存上。检查一下网络，再点一次。",
    errors: {
      INVALID_OR_EXPIRED: "这个链接失效了：只能用一次，{minutes} 分钟内有效。重新要一个，我们再发给你。",
      WEAK_PASSWORD: "密码至少 8 位，最多 128 位。",
      INVALID_INPUT: "有一项填得不太对，请检查后再提交。",
    },
  },
  email: {
    subject: "重置你的 Aivora 密码",
    intro: "有人申请重置这个邮箱在 Aivora 的登录密码。",
    action: "是你的话，打开下面的链接设置新密码，{minutes} 分钟内有效，只能用一次：",
    button: "设置新密码",
    ignore: "不是你申请的，就不用管这封邮件，密码不会变。",
    help: "需要帮忙，写信到 {contact}。",
  },
};

const EN: PasswordResetCopy = {
  metadata: {
    forgotTitle: "Reset password · Aivora",
    resetTitle: "Set a new password · Aivora",
  },
  forgot: {
    title: "Reset your password",
    lead: "Enter the email you signed up with, and we'll send you a reset link. It works for {minutes} minutes.",
    email: "Email",
    submit: "Send reset link",
    submitting: "Sending…",
    sent: "If that email has an Aivora account, we sent a reset link. It works once, for {minutes} minutes.",
    sentHint: "If nothing arrives in a few minutes, check your spam folder. You may also have signed up with a different email.",
    tryAnother: "Try a different email",
    unavailableBefore: "We can't send reset emails right now. Write to ",
    unavailableAfter: " from the address you signed up with. We'll check that it's you, then reset your password.",
    limitHelp: "If you can't wait, write to {contact} from the address you signed up with.",
    remembered: "Remembered it?",
    backToLogin: "Back to sign in",
    networkError: "Your request didn't go through. Check your internet and try again.",
    errors: {
      INVALID_EMAIL: "Enter a valid email.",
      RATE_LIMITED: "Too many requests just now. Try again later.",
      INVALID_INPUT: "Something doesn't look right. Check the form and try again.",
    },
  },
  reset: {
    title: "Set a new password",
    lead: "Use at least 8 characters. Save it, then sign in with the new password. Your other devices are signed out within a minute.",
    password: "New password (8+ characters)",
    confirm: "Confirm password",
    submit: "Save new password",
    submitting: "Saving…",
    mismatch: "The two passwords don't match.",
    deadTitle: "This link no longer works",
    deadBody: "Each reset link works once, for {minutes} minutes. Request a new one and we'll email it to you.",
    requestNew: "Request a new link",
    backToLogin: "Back to sign in",
    networkError: "Your new password wasn't saved. Check your internet and try again.",
    errors: {
      INVALID_OR_EXPIRED: "This reset link no longer works: links work once, for {minutes} minutes. Request a new one.",
      WEAK_PASSWORD: "Use 8 to 128 characters for the password.",
      INVALID_INPUT: "Something doesn't look right. Check the form and try again.",
    },
  },
  email: {
    subject: "Reset your Aivora password",
    intro: "Someone (hopefully you) asked to reset the Aivora password for this email address.",
    action: "Open the link below to set a new password. It works once, for {minutes} minutes:",
    button: "Set a new password",
    ignore: "If this wasn't you, ignore this email and your password stays the same.",
    help: "Need help? Write to {contact}.",
  },
};

const FR: PasswordResetCopy = {
  metadata: {
    forgotTitle: "Mot de passe oublié · Aivora",
    resetTitle: "Nouveau mot de passe · Aivora",
  },
  forgot: {
    title: "Mot de passe oublié?",
    lead: "Entrez l'adresse courriel de votre compte. Nous vous enverrons un lien pour choisir un nouveau mot de passe; il est valide pendant {minutes}\u00a0minutes.",
    email: "Courriel",
    submit: "Envoyer le lien",
    submitting: "Envoi en cours…",
    sent: "Si cette adresse correspond à un compte Aivora, le lien est en route. Il fonctionne une seule fois, pendant {minutes}\u00a0minutes.",
    sentHint: "Rien reçu après quelques minutes? Vérifiez votre dossier de pourriels. Vous avez peut-être aussi créé votre compte avec une autre adresse.",
    tryAnother: "Essayer une autre adresse",
    unavailableBefore: "Nous ne pouvons pas envoyer de courriels pour l'instant. Écrivez à ",
    unavailableAfter: " à partir de l'adresse de votre compte. Nous vérifierons que c'est bien vous, puis nous réinitialiserons votre mot de passe.",
    limitHelp: "Si vous ne pouvez pas attendre, écrivez à {contact} à partir de l'adresse de votre compte.",
    remembered: "Vous vous en souvenez?",
    backToLogin: "Retour à la connexion",
    networkError: "La demande n'a pas été envoyée. Vérifiez votre accès Internet, puis réessayez.",
    errors: {
      INVALID_EMAIL: "Entrez une adresse courriel valide.",
      RATE_LIMITED: "Trop de demandes en peu de temps. Réessayez un peu plus tard.",
      INVALID_INPUT: "Un champ semble incorrect. Vérifiez le formulaire, puis réessayez.",
    },
  },
  reset: {
    title: "Choisissez un nouveau mot de passe",
    lead: "Utilisez au moins 8\u00a0caractères. Connectez-vous ensuite avec ce nouveau mot de passe; vos autres appareils seront déconnectés d'ici une minute.",
    password: "Nouveau mot de passe (8\u00a0caractères ou plus)",
    confirm: "Confirmer le mot de passe",
    submit: "Enregistrer le mot de passe",
    submitting: "Enregistrement…",
    mismatch: "Les deux mots de passe ne sont pas identiques.",
    deadTitle: "Ce lien ne fonctionne plus",
    deadBody: "Chaque lien sert une seule fois, pendant {minutes}\u00a0minutes. Demandez-en un nouveau et nous vous l'enverrons par courriel.",
    requestNew: "Demander un nouveau lien",
    backToLogin: "Retour à la connexion",
    networkError: "Le mot de passe n'a pas été enregistré. Vérifiez votre accès Internet, puis réessayez.",
    errors: {
      INVALID_OR_EXPIRED: "Ce lien ne fonctionne plus. Chaque lien sert une seule fois, pendant {minutes}\u00a0minutes. Demandez-en un nouveau.",
      WEAK_PASSWORD: "Le mot de passe doit contenir de 8 à 128\u00a0caractères.",
      INVALID_INPUT: "Un champ semble incorrect. Vérifiez le formulaire, puis réessayez.",
    },
  },
  email: {
    subject: "Réinitialisez votre mot de passe Aivora",
    intro: "Quelqu'un (vous, espérons-le) a demandé à réinitialiser le mot de passe Aivora associé à cette adresse courriel.",
    action: "Ouvrez ce lien pour choisir un nouveau mot de passe. Il fonctionne une seule fois, pendant {minutes}\u00a0minutes\u00a0:",
    button: "Choisir un nouveau mot de passe",
    ignore: "Ce n'était pas vous? Ignorez ce courriel\u00a0: votre mot de passe ne changera pas.",
    help: "Besoin d'aide? Écrivez à {contact}.",
  },
};

const COPY: Record<Locale, PasswordResetCopy> = { "en-US": EN, "fr-CA": FR, "zh-CN": ZH };

export function getPasswordResetCopy(locale: Locale): PasswordResetCopy {
  return COPY[locale];
}
