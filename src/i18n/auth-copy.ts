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
  privacy: string;
  terms: string;

  email: string;
  emailPlaceholder: string;
  password: string;

  loginTitle: string;
  loginDescription: string;
  forgotPassword: string;
  login: string;
  loggingIn: string;
  sessionExpired: string;
  /** 登录在页面开着的时候失效：就在这一页上重新输密码，页面不换（SessionEndedDialog） */
  sessionEnded: { title: string; body: string; otherAccount: string };
  passwordResetDone: string;
  invalidCredentials: string;
  noAccount: string;
  createAccount: string;

  registerTitle: string;
  newPassword: string;
  create: string;
  creating: string;
  registerFailed: string;
  autoLoginFailed: string;
  hasAccount: string;
  loginNow: string;
  /** 换语言之后页面重开，别的字都放回去了，密码不存：请人再输一次 */
  passwordAgain: string;
  /** 没开 JavaScript 的浏览器里，表单永远停在「正在打开」：这一句说明要怎么办 */
  noScript: string;
  /** 英文、中文注册页上给法语读者的一行（法文写的，不翻译）：条款和隐私政策的法文版。法文页面不用 */
  frenchVersion: { lead: string; terms: string; privacy: string } | null;
}

const COPY: Record<Locale, AuthCopy> = {
  "en-US": {
    loginTab: "Sign in · Aivora",
    registerTab: "Create an account · Aivora",
    privacy: "Privacy",
    terms: "Terms",

    email: "Email",
    emailPlaceholder: "you@example.com",
    password: "Password",

    loginTitle: "Sign in to Aivora",
    loginDescription: "Pick up where you left off.",
    forgotPassword: "Forgot password?",
    login: "Sign in",
    loggingIn: "Signing in…",
    sessionExpired:
      "You've been signed out: 12 hours without activity, 7 days since you signed in, or an Aivora update. Sign in and you'll be back where you were.",
    sessionEnded: {
      title: "You've been signed out",
      body: "Enter your password to carry on. This page stays as it is, with everything you typed.",
      otherAccount: "Use another account",
    },
    passwordResetDone: "Your password is changed. Sign in with the new one.",
    invalidCredentials: "That email or password isn't right.",
    noAccount: "New to Aivora?",
    createAccount: "Create an account",

    registerTitle: "Create your Aivora account",
    newPassword: "Password (8 characters or more)",
    create: "Create my account",
    creating: "Creating your account…",
    registerFailed: "We couldn't create your account. Try again.",
    autoLoginFailed: "Your account is ready, but we couldn't sign you in. Use the sign-in link below.",
    hasAccount: "Already have an account?",
    loginNow: "Sign in",
    passwordAgain: "Enter your password again.",
    noScript: "This page needs JavaScript. Turn it on in your browser, then reload the page.",
    frenchVersion: { lead: "En français\u00a0:", terms: "Conditions", privacy: "Confidentialité" },
  },
  "fr-CA": {
    loginTab: "Connexion · Aivora",
    registerTab: "Créer un compte · Aivora",
    privacy: "Confidentialité",
    terms: "Conditions",

    email: "Courriel",
    emailPlaceholder: "vous@exemple.com",
    password: "Mot de passe",

    loginTitle: "Se connecter à Aivora",
    loginDescription: "Reprenez vos vidéos là où vous les avez laissées.",
    forgotPassword: "Mot de passe oublié?",
    login: "Se connecter",
    loggingIn: "Connexion en cours…",
    sessionExpired:
      "Votre session est terminée\u00a0: 12\u00a0heures d'inactivité, 7\u00a0jours depuis la connexion ou une mise à jour d'Aivora. Connectez-vous pour reprendre où vous étiez.",
    sessionEnded: {
      title: "Votre session est terminée",
      body: "Entrez votre mot de passe pour continuer. La page reste telle quelle, avec tout ce que vous avez écrit.",
      otherAccount: "Utiliser un autre compte",
    },
    passwordResetDone: "Votre mot de passe a été changé. Connectez-vous avec le nouveau.",
    invalidCredentials: "L'adresse courriel ou le mot de passe est incorrect.",
    noAccount: "Pas encore de compte?",
    createAccount: "Créer un compte",

    registerTitle: "Créez votre compte Aivora",
    newPassword: "Mot de passe (8\u00a0caractères ou plus)",
    create: "Créer mon compte",
    creating: "Création du compte…",
    registerFailed: "Votre compte n'a pas pu être créé. Réessayez.",
    autoLoginFailed: "Votre compte est créé, mais la connexion n'a pas fonctionné. Utilisez le lien «\u00a0Se connecter\u00a0» ci-dessous.",
    hasAccount: "Vous avez déjà un compte?",
    loginNow: "Se connecter",
    passwordAgain: "Entrez votre mot de passe de nouveau.",
    noScript: "Cette page a besoin de JavaScript. Activez-le dans votre navigateur, puis actualisez la page.",
    frenchVersion: null,
  },
  "zh-CN": {
    loginTab: "登录 · Aivora",
    registerTab: "注册 · Aivora",
    privacy: "隐私政策",
    terms: "服务条款",

    email: "邮箱",
    emailPlaceholder: "you@example.com",
    password: "密码",

    loginTitle: "登录 Aivora",
    loginDescription: "接着做你的视频。",
    forgotPassword: "忘记密码？",
    login: "登录",
    loggingIn: "正在登录…",
    sessionExpired: "你已经退出登录：可能是 12 小时没动、登录满了 7 天，或者我们刚更新过。重新登录就回到刚才那一页。",
    sessionEnded: {
      title: "登录过期了",
      body: "输入密码就能接着用。这一页不会动，打过的字都在。",
      otherAccount: "换个账号",
    },
    passwordResetDone: "密码已更新，请用新密码登录。",
    invalidCredentials: "邮箱或密码不对。",
    noAccount: "还没有账号？",
    createAccount: "注册",

    registerTitle: "注册 Aivora",
    newPassword: "密码（至少 8 位）",
    create: "注册",
    creating: "正在注册…",
    registerFailed: "账号没建成，请过一会儿再试。",
    autoLoginFailed: "账号已经建好，只是没能自动登录。点下面的「登录」就能进去。",
    hasAccount: "已经有账号？",
    loginNow: "登录",
    passwordAgain: "密码要再输一次。",
    noScript: "这一页要开着 JavaScript 才能用。在浏览器设置里打开它，再刷新一下。",
    frenchVersion: { lead: "En français\u00a0:", terms: "Conditions", privacy: "Confidentialité" },
  },
};

export function getAuthCopy(locale: Locale): AuthCopy {
  return COPY[locale];
}
