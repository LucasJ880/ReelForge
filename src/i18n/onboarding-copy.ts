import type { Locale } from "./config";
import type { BusinessIndustry } from "@/lib/onboarding/industries";

/**
 * 自助注册（补充字段）与上手向导 /app/welcome 的文案（1025 整合轮 C1），三种语言一份。纯数据：客户端组件可直接引用。
 * 不写价格、不写效果主张；试用额度的数字以服务端真实计量为准，这里只描述规则。
 * 品牌、询盘页两步眼下没有展示（lib/onboarding/steps.ts），组件还在，文案也就一起留着。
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
    industry: string;
    industryPlaceholder: string;
    city: string;
    cityPlaceholder: string;
    /** 勾选框旁边的一整句；两个链接另起一行（termsLink、privacyLink） */
    accept: string;
    termsLink: string;
    privacyLink: string;
    errors: Record<RegisterErrorCode, string>;
  };
  industries: Record<BusinessIndustry, string>;
}

const ZH: OnboardingCopy = {
  register: {
    lead: "每月免费做 3 条，不用绑信用卡。",
    businessName: "店名 / 公司名",
    businessNamePlaceholder: "例如：暖窝家居",
    industry: "做什么生意",
    industryPlaceholder: "请选择",
    city: "所在城市（选填）",
    cityPlaceholder: "例如：温哥华",
    accept: "我已阅读并同意服务条款和隐私政策。",
    termsLink: "服务条款",
    privacyLink: "隐私政策",
    errors: {
      INVALID_EMAIL: "邮箱地址不太对，请检查一下。",
      WEAK_PASSWORD: "密码至少 8 位。",
      BUSINESS_REQUIRED: "请填写店名。",
      TERMS_REQUIRED: "请先勾选同意服务条款与隐私政策。",
      EMAIL_TAKEN: "这个邮箱已经注册过了，请直接登录。",
      RATE_LIMITED: "注册太频繁了，请过一会儿再试。",
      INVALID_INPUT: "有一项填得不太对，请检查后再提交。",
    },
  },
  industries: {
    home_textiles: "家纺 / 床品",
    baby: "母婴用品",
    beauty: "手工皂 / 美妆 / 个护",
    food: "食品 / 饮料",
    apparel: "服饰 / 鞋包",
    home_goods: "家居 / 装饰 / 日用",
    electronics: "数码 / 小家电",
    window_coverings: "窗帘 / 窗饰",
    renovation: "装修 / 翻新",
    cleaning: "清洁",
    landscaping: "园艺 / 景观",
    handyman: "水电 / 维修",
    moving: "搬家",
    other: "其他",
  },
};

const EN: OnboardingCopy = {
  register: {
    lead: "3 free videos a month, no credit card.",
    businessName: "Business name",
    businessNamePlaceholder: "e.g. Harbourside Candles",
    industry: "What your business does",
    industryPlaceholder: "Choose one",
    city: "City (optional)",
    cityPlaceholder: "e.g. Halifax",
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
      INVALID_INPUT: "Something doesn't look right. Check the form, then try again.",
    },
  },
  industries: {
    home_textiles: "Home textiles and bedding",
    baby: "Baby products",
    beauty: "Soap, beauty and personal care",
    food: "Food and drinks",
    apparel: "Clothing, shoes and bags",
    home_goods: "Home decor and housewares",
    electronics: "Electronics and small appliances",
    window_coverings: "Blinds and window coverings",
    renovation: "Renovation",
    cleaning: "Cleaning",
    landscaping: "Landscaping",
    handyman: "Handyman and repairs",
    moving: "Moving",
    other: "Something else",
  },
};

const FR: OnboardingCopy = {
  register: {
    lead: "3\u00a0vidéos gratuites par mois, sans carte de crédit.",
    businessName: "Nom de l'entreprise",
    businessNamePlaceholder: "p. ex. Savonnerie Belle-Vague",
    industry: "Ce que fait votre entreprise",
    industryPlaceholder: "Choisir",
    city: "Ville (facultatif)",
    cityPlaceholder: "p. ex. Rimouski",
    accept: "J'ai lu et j'accepte les conditions d'utilisation et la politique de confidentialité.",
    termsLink: "Conditions d'utilisation",
    privacyLink: "Politique de confidentialité",
    errors: {
      INVALID_EMAIL: "Entrez une adresse courriel valide.",
      WEAK_PASSWORD: "Votre mot de passe doit avoir au moins 8\u00a0caractères.",
      BUSINESS_REQUIRED: "Entrez le nom de votre entreprise.",
      TERMS_REQUIRED: "Cochez la case pour accepter les Conditions d'utilisation et la Politique de confidentialité.",
      EMAIL_TAKEN: "Un compte existe déjà avec cette adresse courriel. Connectez-vous.",
      RATE_LIMITED: "Trop d'inscriptions en ce moment. Réessayez un peu plus tard.",
      INVALID_INPUT: "Un champ semble incorrect. Vérifiez le formulaire, puis réessayez.",
    },
  },
  industries: {
    home_textiles: "Linge de maison et literie",
    baby: "Produits pour bébés",
    beauty: "Savons, beauté et soins personnels",
    food: "Aliments et boissons",
    apparel: "Vêtements, chaussures et sacs",
    home_goods: "Décoration et articles pour la maison",
    electronics: "Électronique et petits électroménagers",
    window_coverings: "Stores et habillage de fenêtres",
    renovation: "Rénovation",
    cleaning: "Entretien ménager",
    landscaping: "Aménagement paysager",
    handyman: "Petits travaux et réparations",
    moving: "Déménagement",
    other: "Autre chose",
  },
};

const ONBOARDING_COPY: Record<Locale, OnboardingCopy> = { "en-US": EN, "fr-CA": FR, "zh-CN": ZH };

export function getOnboardingCopy(locale: Locale): OnboardingCopy {
  return ONBOARDING_COPY[locale];
}
