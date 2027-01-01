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

    titleLead: "One product photo,",
    titleAccent: ["one ad", "ready to post."],
    subtitle:
      "Add real photos of your product. Aivora writes the script and proposes an opening frame; the video is made once you approve. Captions and music included.",
    origin: "Designed and developed in Canada.",
    pilotCta: "Apply for the pilot",
    pilotHint: "Want a hand getting started? Apply for the 30-day pilot and we'll set up a call.",
    privacy: "Privacy",
    terms: "Terms",

    email: "Email",
    emailPlaceholder: "you@example.com",
    password: "Password",
    passwordPlaceholder: "Your password",

    loginTitle: "Sign in to Aivora",
    loginDescription: "Pick up your videos where you left off.",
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
    registerFailed: "We couldn't create your account. Please try again.",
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

    titleLead: "Une photo de produit,",
    titleAccent: ["une publicité", "prête à publier."],
    subtitle:
      "Ajoutez de vraies photos de votre produit. Aivora écrit le scénario et propose une image d'ouverture; la vidéo est produite une fois que vous l'avez approuvée. Sous-titres et musique compris.",
    origin: "Conçu et développé au Canada.",
    pilotCta: "Participer au projet pilote",
    pilotHint: "Vous aimeriez un coup de main? Inscrivez-vous au projet pilote de 30\u00a0jours et nous organiserons un appel.",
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
    invalidCredentials: "Le courriel ou le mot de passe est incorrect.",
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
    tagline: "短视频工作室",
    opening: "正在打开工作台…",

    titleLead: "一张商品图，",
    titleAccent: ["拍成一条", "能直接发的广告。"],
    subtitle: "放上商品实拍，Aivora 写好脚本、给出开场画面，你确认之后才开始做。字幕和音乐都带上。",
    origin: "在加拿大设计开发。",
    pilotCta: "申请试点",
    pilotHint: "想有人带着做？申请 30 天试点，我们约个时间通话。",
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
    loggingIn: "登录中",
    sessionHint: "12 小时无操作自动退出 · 每次登录最长 7 天 · 系统更新后需重新登录",
    sessionExpired: "登录已失效（12 小时没有操作、登录已满 7 天，或系统刚更新），重新登录后会回到你刚才的位置。",
    passwordResetDone: "密码已更新，请用新密码登录。",
    invalidCredentials: "账号或密码错误",
    noAccount: "想先自己试试？",
    createAccount: "自助注册",

    registerTitle: "创建 Aivora 账号",
    newPassword: "密码（至少 8 位）",
    newPasswordPlaceholder: "输入至少 8 位密码",
    create: "创建账号",
    creating: "创建中",
    registerFailed: "注册失败，请稍后再试",
    autoLoginFailed: "注册成功但自动登录失败，请前往登录页手动登录",
    hasAccount: "已经有账号？",
    loginNow: "立即登录",
    randomnessNote: "视频由 AI 生成，商品细节可能拍错，发布前请先看一遍。",
  },
};

export function getAuthCopy(locale: Locale): AuthCopy {
  return COPY[locale];
}
