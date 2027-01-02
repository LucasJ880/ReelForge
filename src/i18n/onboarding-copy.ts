import type { Locale } from "./config";

/**
 * 自助注册（补充字段）的文案（1025 整合轮 C1），三种语言一份。纯数据：客户端组件可直接引用。
 * 不写价格、不写效果主张；试用额度的数字以服务端真实计量为准，这里只描述规则。
 */

/// 注册时同意的条款版本，存进注册记录：日期就是 public-copy 里两份文本的生效日期，
/// 改文本就得一起改（tests/onboarding-c1.test.ts 守着两边是同一天）。
export const TERMS_VERSION = "terms-2027-01-02";

export type RegisterErrorCode =
  | "INVALID_EMAIL"
  | "WEAK_PASSWORD"
  | "BUSINESS_REQUIRED"
  | "TERMS_REQUIRED"
  | "EMAIL_TAKEN"
  | "RATE_LIMITED"
  | "INVALID_INPUT";

interface OnboardingCopy {
  register: {
    lead: string;
    businessName: string;
    businessNamePlaceholder: string;
    /** 勾选框旁边的一整句；两个链接另起一行（termsLink、privacyLink） */
    accept: string;
    termsLink: string;
    privacyLink: string;
    errors: Record<RegisterErrorCode, string>;
  };
}

const ZH: OnboardingCopy = {
  register: {
    lead: "每月免费做 3 条，不用绑信用卡。",
    businessName: "店名 / 公司名",
    businessNamePlaceholder: "例如：暖窝家居",
    accept: "我已阅读并同意服务条款和隐私政策。",
    termsLink: "服务条款",
    privacyLink: "隐私政策",
    errors: {
      INVALID_EMAIL: "邮箱地址不太对，检查一下。",
      WEAK_PASSWORD: "密码至少 8 位。",
      BUSINESS_REQUIRED: "填一下店名。",
      TERMS_REQUIRED: "先勾选同意服务条款与隐私政策。",
      EMAIL_TAKEN: "这个邮箱已经注册过了，直接登录就行。",
      RATE_LIMITED: "注册太频繁了，过一会儿再试。",
      INVALID_INPUT: "有一项填得不太对，改好再提交。",
    },
  },
};

const EN: OnboardingCopy = {
  register: {
    lead: "3 free videos a month, no credit card.",
    businessName: "Business name",
    businessNamePlaceholder: "e.g. Harbourside Candles",
    accept: "I have read and agree to the Terms of Service and the Privacy Policy.",
    termsLink: "Terms of Service",
    privacyLink: "Privacy Policy",
    errors: {
      INVALID_EMAIL: "Enter a valid email address.",
      WEAK_PASSWORD: "Your password needs at least 8 characters.",
      BUSINESS_REQUIRED: "Enter your business name.",
      TERMS_REQUIRED: "Tick the box to agree to the Terms of Service and the Privacy Policy.",
      EMAIL_TAKEN: "There is already an account with this email. Sign in instead.",
      RATE_LIMITED: "Too many sign-ups just now. Try again in a little while.",
      INVALID_INPUT: "Something doesn’t look right. Check the form, then try again.",
    },
  },
};

const FR: OnboardingCopy = {
  register: {
    lead: "3\u00a0vidéos gratuites par mois, sans carte de crédit.",
    businessName: "Nom de l’entreprise",
    businessNamePlaceholder: "p. ex. Savonnerie Belle-Vague",
    accept: "J’ai lu et j’accepte les conditions d’utilisation et la politique de confidentialité.",
    termsLink: "Conditions d’utilisation",
    privacyLink: "Politique de confidentialité",
    errors: {
      INVALID_EMAIL: "Entrez une adresse courriel valide.",
      WEAK_PASSWORD: "Votre mot de passe doit avoir au moins 8\u00a0caractères.",
      BUSINESS_REQUIRED: "Entrez le nom de votre entreprise.",
      TERMS_REQUIRED: "Cochez la case pour accepter les Conditions d’utilisation et la Politique de confidentialité.",
      EMAIL_TAKEN: "Un compte existe déjà avec cette adresse courriel. Connectez-vous.",
      RATE_LIMITED: "Trop d’inscriptions en ce moment. Réessayez un peu plus tard.",
      INVALID_INPUT: "Un champ semble incorrect. Vérifiez le formulaire, puis réessayez.",
    },
  },
};

const ONBOARDING_COPY: Record<Locale, OnboardingCopy> = { "en-US": EN, "fr-CA": FR, "zh-CN": ZH };

export function getOnboardingCopy(locale: Locale): OnboardingCopy {
  return ONBOARDING_COPY[locale];
}
