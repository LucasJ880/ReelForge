import type { Locale } from "./config";

/**
 * 登录、注册这几页的文案，三种语言一份。纯数据：客户端组件可直接引用。
 * 店名、行业、条款那几项在 onboarding-copy.ts，找回密码在 password-reset-copy.ts。
 *
 * 免登录时长（12 小时 / 7 天）和 session-policy.ts 的真实数字一致，tests/session-lifetime.test.ts 守着。
 */
interface AuthCopy {
  /** 浏览器标签页的标题 */
  loginTab: string;
  registerTab: string;
  /** 读屏和加载页上「Aivora」下面的一句 */
  tagline: string;
  opening: string;

  /** 左半屏。titleAccent 按意群分段，每段自己不折行（窄屏不会断成「那一｜条」） */
  titleLead: string;
  titleAccent: string[];
  subtitle: string;
  origin: string;
  pilotCta: string;
  pilotHint: string;
  privacy: string;
  terms: string;

  email: string;
  emailPlaceholder: string;
  password: string;
  passwordPlaceholder: string;

  loginTitle: string;
  loginDescription: string;
  forgotPassword: string;
  login: string;
  loggingIn: string;
  sessionHint: string;
  sessionExpired: string;
  passwordResetDone: string;
  invalidCredentials: string;
  noAccount: string;
  createAccount: string;

  registerTitle: string;
  newPassword: string;
  newPasswordPlaceholder: string;
  create: string;
  creating: string;
  registerFailed: string;
  autoLoginFailed: string;
  hasAccount: string;
  loginNow: string;
  randomnessNote: string;
}

const COPY: Record<Locale, AuthCopy> = {
  "en-US": {
    loginTab: "Sign in · Aivora",
    registerTab: "Create an account · Aivora",
    tagline: "Video ads from your product photos",
    opening: "Opening Aivora…",

    titleLead: "Turn product photos",
    titleAccent: ["into a video ad"],
    subtitle:
      "Add photos of your product. Aivora writes the script and draws two opening frames. You pick one, and only then is the video made, with voice, music and captions.",
    origin: "Designed and developed in Canada.",
    pilotCta: "Ask for a call",
    pilotHint: "You can also work with our team for 30 days. We start with a call and agree on the price first.",
    privacy: "Privacy",
    terms: "Terms",

    email: "Email",
    emailPlaceholder: "you@example.com",
    password: "Password",
    passwordPlaceholder: "Your password",

    loginTitle: "Sign in to Aivora",
    loginDescription: "Pick up where you left off.",
    forgotPassword: "Forgot password?",
    login: "Sign in",
    loggingIn: "Signing in…",
    sessionHint: "To keep your account safe, we sign you out after 12 hours without activity, after 7 days, and whenever Aivora is updated.",
    sessionExpired:
      "You've been signed out: 12 hours without activity, 7 days since you signed in, or an Aivora update. Sign in and you'll be back where you were.",
    passwordResetDone: "Your password is changed. Sign in with the new one.",
    invalidCredentials: "That email or password isn't right.",
    noAccount: "New to Aivora?",
    createAccount: "Create an account",

    registerTitle: "Create your Aivora account",
    newPassword: "Password (8 characters or more)",
    newPasswordPlaceholder: "At least 8 characters",
    create: "Create my account",
    creating: "Creating your account…",
    registerFailed: "We couldn't create your account. Try again.",
    autoLoginFailed: "Your account is ready, but we couldn't sign you in. Use the sign-in link below.",
    hasAccount: "Already have an account?",
    loginNow: "Sign in",
    randomnessNote: "Videos are made by AI, so some details can come out wrong. Watch each one before you post it.",
  },
  "fr-CA": {
    loginTab: "Connexion · Aivora",
    registerTab: "Créer un compte · Aivora",
    tagline: "Des publicités vidéo à partir de vos photos",
    opening: "Ouverture d'Aivora…",

    titleLead: "De vos photos",
    titleAccent: ["à la pub", "vidéo."],
    subtitle:
      "Ajoutez des photos de votre produit. Aivora écrit le scénario et vous propose deux images d'ouverture. Choisissez-en une, et la vidéo est créée avec la voix, la musique et les sous-titres.",
    origin: "Conçu et développé au Canada.",
    pilotCta: "Demander un projet pilote",
    pilotHint: "Plus de vidéos, ou de l'aide pour les faire, pendant 30\u00a0jours. Nous convenons du prix avant de commencer.",
    privacy: "Confidentialité",
    terms: "Conditions",

    email: "Courriel",
    emailPlaceholder: "vous@exemple.com",
    password: "Mot de passe",
    passwordPlaceholder: "Votre mot de passe",

    loginTitle: "Se connecter à Aivora",
    loginDescription: "Reprenez vos vidéos là où vous les avez laissées.",
    forgotPassword: "Mot de passe oublié?",
    login: "Se connecter",
    loggingIn: "Connexion en cours…",
    sessionHint:
      "Pour protéger votre compte, nous vous déconnectons après 12\u00a0heures d'inactivité, au bout de 7\u00a0jours et à chaque mise à jour d'Aivora.",
    sessionExpired:
      "Votre session est terminée\u00a0: 12\u00a0heures d'inactivité, 7\u00a0jours depuis la connexion ou une mise à jour d'Aivora. Connectez-vous pour reprendre où vous étiez.",
    passwordResetDone: "Votre mot de passe a été changé. Connectez-vous avec le nouveau.",
    invalidCredentials: "L'adresse courriel ou le mot de passe est incorrect.",
    noAccount: "Pas encore de compte?",
    createAccount: "Créer un compte",

    registerTitle: "Créez votre compte Aivora",
    newPassword: "Mot de passe (8\u00a0caractères ou plus)",
    newPasswordPlaceholder: "Au moins 8\u00a0caractères",
    create: "Créer mon compte",
    creating: "Création du compte…",
    registerFailed: "Votre compte n'a pas pu être créé. Réessayez.",
    autoLoginFailed: "Votre compte est créé, mais la connexion n'a pas fonctionné. Utilisez le lien «\u00a0Se connecter\u00a0» ci-dessous.",
    hasAccount: "Vous avez déjà un compte?",
    loginNow: "Se connecter",
    randomnessNote: "Les vidéos sont générées par IA; certains détails peuvent être mal rendus. Regardez chaque vidéo avant de la publier.",
  },
  "zh-CN": {
    loginTab: "登录 · Aivora",
    registerTab: "注册 · Aivora",
    tagline: "用商品图做视频广告",
    opening: "正在打开 Aivora…",

    titleLead: "把你的商品照片，",
    titleAccent: ["做成", "视频广告。"],
    subtitle: "放上商品照片，Aivora 写好脚本、画两张开场画面。你挑好一张，才开始做视频。口播、字幕、配乐都有。",
    origin: "在加拿大设计开发。",
    pilotCta: "一起试 30 天",
    pilotHint: "想有人带着做，先约个电话。做什么、多少钱，谈好了再开始。",
    privacy: "隐私政策",
    terms: "服务条款",

    email: "邮箱",
    emailPlaceholder: "you@example.com",
    password: "密码",
    passwordPlaceholder: "输入密码",

    loginTitle: "登录 Aivora",
    loginDescription: "接着做你的视频。",
    forgotPassword: "忘记密码？",
    login: "登录",
    loggingIn: "正在登录…",
    sessionHint: "为了账号安全，12 小时没动、登录满 7 天，或者 Aivora 更新之后，会请你重新登录。",
    sessionExpired: "你已经退出登录：可能是 12 小时没动、登录满了 7 天，或者我们刚更新过。重新登录就回到刚才那一页。",
    passwordResetDone: "密码已更新，请用新密码登录。",
    invalidCredentials: "邮箱或密码不对。",
    noAccount: "还没有账号？",
    createAccount: "注册",

    registerTitle: "注册 Aivora",
    newPassword: "密码（至少 8 位）",
    newPasswordPlaceholder: "输入至少 8 位密码",
    create: "注册",
    creating: "正在注册…",
    registerFailed: "账号没建成，请过一会儿再试。",
    autoLoginFailed: "账号已经建好，只是没能自动登录。点下面的「登录」就能进去。",
    hasAccount: "已经有账号？",
    loginNow: "登录",
    randomnessNote: "视频由 AI 生成，商品细节可能和实物对不上，发布前请先看一遍。",
  },
};

export function getAuthCopy(locale: Locale): AuthCopy {
  return COPY[locale];
}
