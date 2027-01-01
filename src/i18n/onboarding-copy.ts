import type { Locale } from "./config";
import type { BusinessIndustry } from "@/lib/onboarding/industries";

/**
 * 自助注册（补充字段）与上手向导 /app/welcome 的文案（1025 整合轮 C1），三种语言一份。纯数据：客户端组件可直接引用。
 * 不写价格、不写效果主张；试用额度的数字以服务端真实计量为准，这里只描述规则。
 * 品牌、询盘页两步眼下没有展示（lib/onboarding/steps.ts），组件还在，文案也就一起留着。
 */

/// 注册时同意的条款版本，存进注册记录：日期就是 public-copy 里两份文本的生效日期，
/// 改文本就得一起改（tests/onboarding-c1.test.ts 守着两边是同一天）。
export const TERMS_VERSION = "terms-2027-01-01";

export type RegisterErrorCode =
  | "INVALID_EMAIL"
  | "WEAK_PASSWORD"
  | "BUSINESS_REQUIRED"
  | "INDUSTRY_REQUIRED"
  | "TERMS_REQUIRED"
  | "EMAIL_TAKEN"
  | "RATE_LIMITED"
  | "INVALID_INPUT";

type StepCopy = { title: string; body: string };

interface OnboardingCopy {
  register: {
    lead: string;
    businessName: string;
    businessNamePlaceholder: string;
    industry: string;
    industryPlaceholder: string;
    city: string;
    cityPlaceholder: string;
    termsBefore: string;
    termsLink: string;
    termsJoin: string;
    privacyLink: string;
    termsAfter: string;
    trialNote: string;
    errors: Record<RegisterErrorCode, string>;
  };
  industries: Record<BusinessIndustry, string>;
  welcome: {
    title: string;
    subtitle: string;
    readingsLabel: string;
    readingSteps: string;
    readingQuota: string;
    readingQuotaCaption: string;
    scope: string;
    skip: string;
    finish: string;
    finishing: string;
    failed: string;
    business: StepCopy & {
      businessName: string;
      website: string;
      websitePlaceholder: string;
      oneLiner: string;
      oneLinerPlaceholder: string;
      save: string;
    };
    brand: StepCopy & {
      logo: string;
      logoHint: string;
      uploading: string;
      replaceLogo: string;
      brandName: string;
      contact: string;
      contactPlaceholder: string;
      cta: string;
      ctaDefaults: Record<BusinessIndustry, string>;
      preview: string;
      previewNote: string;
      save: string;
      logoRequired: string;
      ready: string;
      manage: string;
    };
    video: StepCopy & {
      quota: string;
      useTemplate: string;
      openCreate: string;
      started: string;
      done: string;
      library: string;
    };
    leadPage: StepCopy & {
      preview: string;
      previewNote: string;
      call: string;
      services: string;
      region: string;
      request: string;
      requesting: string;
      requested: string;
      live: string;
      manage: string;
      defaultHeadline: string;
      defaultServices: Record<BusinessIndustry, string[]>;
    };
  };
}

const ZH: OnboardingCopy = {
  register: {
    lead: "免费试做 3 条：建好工作区，下一步带你走完上手。",
    businessName: "店名 / 公司名",
    businessNamePlaceholder: "例如：暖窝家居",
    industry: "做什么生意",
    industryPlaceholder: "请选择",
    city: "所在城市（选填）",
    cityPlaceholder: "例如：温哥华",
    termsBefore: "我已阅读并同意",
    termsLink: "服务条款",
    termsJoin: "与",
    privacyLink: "隐私政策",
    termsAfter: "。",
    trialNote: "试用版：每月 3 条视频额度，不用绑卡；失败与取消返还额度。",
    errors: {
      INVALID_EMAIL: "请输入有效的邮箱。",
      WEAK_PASSWORD: "密码至少 8 位。",
      BUSINESS_REQUIRED: "请填写店名。",
      INDUSTRY_REQUIRED: "请选择你做什么生意。",
      TERMS_REQUIRED: "请先勾选同意服务条款与隐私政策。",
      EMAIL_TAKEN: "这个邮箱已经注册过了，请直接登录。",
      RATE_LIMITED: "注册太频繁了，请过一会儿再试。",
      INVALID_INPUT: "有一项填得不太对，请检查后再提交。",
    },
  },
  industries: {
    home_textiles: "家纺 / 床品",
    baby: "母婴用品",
    beauty: "美妆 / 个护",
    food: "食品 / 饮料",
    apparel: "服饰 / 鞋包",
    home_goods: "家居 / 日用",
    electronics: "数码 / 小家电",
    window_coverings: "窗帘 / 窗饰",
    renovation: "装修 / 翻新",
    cleaning: "清洁",
    landscaping: "园艺 / 景观",
    handyman: "水电 / 维修",
    moving: "搬家",
    other: "其他",
  },
  welcome: {
    title: "上手",
    subtitle: "一共两步：先说说你的生意，再做第一条视频。哪一步都可以先跳过。",
    readingsLabel: "上手进度",
    readingSteps: "已完成",
    readingQuota: "本月视频额度",
    readingQuotaCaption: "提交时预占，失败与取消返还",
    scope: "生意资料存好、第一条视频做好，对应的那一步就算完成",
    skip: "先跳过，去创作",
    finish: "完成上手，去创作",
    finishing: "正在进入创作…",
    failed: "没保存成功，请稍后再试。",
    business: {
      title: "你的生意",
      body: "店名会显示在你的工作台上。下一步选好风格，那一句介绍会自动填进视频描述，到时候还能改。",
      businessName: "店名 / 公司名",
      website: "网站或主页（选填）",
      websitePlaceholder: "例如：yourshop.ca",
      oneLiner: "一句话介绍（选填）",
      oneLinerPlaceholder: "例如：本地定制电动卷帘与百叶窗，免费上门量尺",
      save: "保存，下一步",
    },
    brand: {
      title: "品牌",
      body: "上传 Logo、留一个联系方式：成片结尾的联系卡用它，所有视频保持同一个样子。",
      logo: "Logo",
      logoHint: "PNG / JPG，透明底最好",
      uploading: "上传中…",
      replaceLogo: "换一张",
      brandName: "品牌名",
      contact: "联系电话或微信",
      contactPlaceholder: "例如：604-555-0123",
      cta: "结尾一句话",
      ctaDefaults: {
        home_textiles: "点主页看更多款式",
        baby: "点主页看更多款式",
        beauty: "点主页了解更多",
        food: "点主页下单尝鲜",
        apparel: "点主页看更多款式",
        home_goods: "点主页看更多好物",
        electronics: "点主页了解更多",
        window_coverings: "免费上门量尺",
        renovation: "免费上门报价",
        cleaning: "预约上门清洁",
        landscaping: "免费上门评估",
        handyman: "预约上门维修",
        moving: "免费估价",
        other: "欢迎来电咨询",
      },
      preview: "结尾联系卡预览",
      previewNote: "示意：实际尾卡按视频画幅渲染",
      save: "保存品牌包",
      logoRequired: "请先上传 Logo。",
      ready: "品牌包「{name}」已就绪",
      manage: "去品牌页编辑",
    },
    video: {
      title: "第一条视频",
      body: "选一种风格，上传商品实拍图；AI 先写好镜头脚本、出两张开场画面让你挑一张，再一次生成整条竖版成片，做好之前都能取消。",
      quota: "本月视频额度 {used} / {limit}",
      useTemplate: "用这个风格",
      openCreate: "直接去创作",
      started: "已经在生成第一条视频",
      done: "第一条成片已就绪",
      library: "去成品库看看",
    },
    leadPage: {
      title: "询盘页",
      body: "客人留电话的那一页：每条询盘都记下来源。先看预览，满意就申请开通，我们给你分配地址并联系你。",
      preview: "询盘页预览",
      previewNote: "示意：开通后访客看到的就是这些内容",
      call: "电话",
      services: "服务",
      region: "服务地区",
      request: "申请开通",
      requesting: "提交中…",
      requested: "已申请 · 我们开通后会联系你",
      live: "已开通",
      manage: "去询盘页设置",
      defaultHeadline: "{business} · 预约上门",
      defaultServices: {
        home_textiles: ["床品", "毛毯", "毛巾", "批发 / 定制"],
        baby: ["口水巾", "包被", "婴儿服", "批发 / 定制"],
        beauty: ["护肤", "彩妆", "个人护理"],
        food: ["零食", "饮品", "礼盒"],
        apparel: ["女装", "男装", "鞋包配饰"],
        home_goods: ["收纳", "厨房用品", "装饰"],
        electronics: ["小家电", "数码配件"],
        window_coverings: ["电动卷帘", "百叶窗", "斑马帘", "窗帘定制"],
        renovation: ["厨房翻新", "卫浴翻新", "地板", "全屋装修"],
        cleaning: ["日常保洁", "深度清洁", "搬家清洁"],
        landscaping: ["庭院设计", "草坪养护", "围栏与步道"],
        handyman: ["水电维修", "灯具安装", "家具组装"],
        moving: ["同城搬家", "长途搬家", "打包服务"],
        other: ["上门服务"],
      },
    },
  },
};

const EN: OnboardingCopy = {
  register: {
    lead: "Make 3 videos free. Once your account is ready, we'll walk you through the first steps.",
    businessName: "Business name",
    businessNamePlaceholder: "e.g. Harbourside Candles",
    industry: "What your business does",
    industryPlaceholder: "Choose one",
    city: "City (optional)",
    cityPlaceholder: "e.g. Halifax",
    termsBefore: "I have read and agree to the ",
    termsLink: "Terms of Service",
    termsJoin: " and the ",
    privacyLink: "Privacy Policy",
    termsAfter: ".",
    trialNote: "Free trial: 3 videos a month, no credit card. A video that fails or that you cancel doesn't count.",
    errors: {
      INVALID_EMAIL: "Enter a valid email address.",
      WEAK_PASSWORD: "Your password needs at least 8 characters.",
      BUSINESS_REQUIRED: "Enter your business name.",
      INDUSTRY_REQUIRED: "Choose what your business does.",
      TERMS_REQUIRED: "Tick the box to agree to the Terms of Service and the Privacy Policy.",
      EMAIL_TAKEN: "There is already an account with this email. Sign in instead.",
      RATE_LIMITED: "Too many sign-ups just now. Try again in a little while.",
      INVALID_INPUT: "Something doesn't look right. Check the form, then try again.",
    },
  },
  industries: {
    home_textiles: "Home textiles and bedding",
    baby: "Baby products",
    beauty: "Beauty and personal care",
    food: "Food and drinks",
    apparel: "Clothing, shoes and bags",
    home_goods: "Home goods",
    electronics: "Electronics and small appliances",
    window_coverings: "Blinds and window coverings",
    renovation: "Renovation",
    cleaning: "Cleaning",
    landscaping: "Landscaping",
    handyman: "Handyman and repairs",
    moving: "Moving",
    other: "Something else",
  },
  welcome: {
    title: "Get started",
    subtitle: "Two short steps: tell us about your business, then make your first video. You can skip either one.",
    readingsLabel: "Your progress",
    readingSteps: "Steps done",
    readingQuota: "Videos this month",
    readingQuotaCaption: "Failed or cancelled videos don't count",
    scope: "A step is done once your details are saved, or once your first video is ready",
    skip: "Skip and create a video",
    finish: "Finish and create a video",
    finishing: "Opening the Create page…",
    failed: "That didn't save. Try again.",
    business: {
      title: "Your business",
      body: "Your business name appears in your account. When you choose a style in the next step, your sentence about what you sell is already filled in, and you can still change it.",
      businessName: "Business name",
      website: "Website or social media page (optional)",
      websitePlaceholder: "e.g. yourshop.ca",
      oneLiner: "What you sell, in one sentence (optional)",
      oneLinerPlaceholder: "e.g. Hand-poured soy candles in small batches, with scents from the coast",
      save: "Save and continue",
    },
    brand: {
      title: "Brand",
      body: "Upload your logo and add one way to reach you. The contact card at the end of your videos uses both, so they all look like they come from you.",
      logo: "Logo",
      logoHint: "PNG or JPG; a transparent background works best",
      uploading: "Uploading…",
      replaceLogo: "Replace",
      brandName: "Brand name",
      contact: "Phone number or username",
      contactPlaceholder: "e.g. 902-555-0123",
      cta: "Closing line",
      ctaDefaults: {
        home_textiles: "See more styles on our page",
        baby: "See more styles on our page",
        beauty: "Learn more on our page",
        food: "Order from our page",
        apparel: "See more styles on our page",
        home_goods: "See more on our page",
        electronics: "Learn more on our page",
        window_coverings: "Free in-home measure",
        renovation: "Free in-home quote",
        cleaning: "Book a cleaning",
        landscaping: "Free on-site assessment",
        handyman: "Book a repair",
        moving: "Free moving estimate",
        other: "Call us today",
      },
      preview: "Contact card preview",
      previewNote: "An example: the real card takes the shape of your video",
      save: "Save brand package",
      logoRequired: "Upload a logo first.",
      ready: "Brand package “{name}” is ready",
      manage: "Edit on the Brand page",
    },
    video: {
      title: "Your first video",
      body: "Pick a style and add real photos of your product. Our AI director writes the script and proposes two opening frames. You choose one, and the whole vertical video is made in one go. You can cancel until it's ready.",
      quota: "Videos used this month: {used} of {limit}",
      useTemplate: "Use this style",
      openCreate: "Start without choosing a style",
      started: "Your first video is being made",
      done: "Your first video is ready",
      library: "Open the library",
    },
    leadPage: {
      title: "Inquiry page",
      body: "The page where customers leave their number. Each inquiry says where it came from. Look at the preview, then ask us to turn the page on: we'll choose its address and get in touch.",
      preview: "Inquiry page preview",
      previewNote: "An example of what visitors will see",
      call: "Phone",
      services: "Services",
      region: "Service area",
      request: "Ask to turn it on",
      requesting: "Sending…",
      requested: "Request sent. We'll get in touch once the page is on.",
      live: "On",
      manage: "Inquiry page settings",
      defaultHeadline: "{business} · Book a visit",
      defaultServices: {
        home_textiles: ["Bedding", "Blankets", "Towels", "Wholesale and custom"],
        baby: ["Bibs", "Swaddles", "Baby clothes", "Wholesale and custom"],
        beauty: ["Skincare", "Makeup", "Personal care"],
        food: ["Snacks", "Drinks", "Gift boxes"],
        apparel: ["Womenswear", "Menswear", "Shoes and accessories"],
        home_goods: ["Storage", "Kitchenware", "Decor"],
        electronics: ["Small appliances", "Accessories"],
        window_coverings: ["Motorized shades", "Blinds", "Zebra blinds", "Custom drapery"],
        renovation: ["Kitchens", "Bathrooms", "Flooring", "Whole-home renovation"],
        cleaning: ["Regular cleaning", "Deep cleaning", "Move-out cleaning"],
        landscaping: ["Garden design", "Lawn care", "Fences and paths"],
        handyman: ["Plumbing and electrical", "Light fixtures", "Furniture assembly"],
        moving: ["Local moves", "Long-distance moves", "Packing"],
        other: ["In-home services"],
      },
    },
  },
};

const FR: OnboardingCopy = {
  register: {
    lead: "Créez 3\u00a0vidéos gratuitement. Une fois votre compte prêt, nous vous guiderons pour les premiers pas.",
    businessName: "Nom de l'entreprise",
    businessNamePlaceholder: "p. ex. Savonnerie Belle-Vague",
    industry: "Ce que fait votre entreprise",
    industryPlaceholder: "Choisir",
    city: "Ville (facultatif)",
    cityPlaceholder: "p. ex. Rimouski",
    termsBefore: "J'ai lu et j'accepte les ",
    termsLink: "Conditions d'utilisation",
    termsJoin: " et la ",
    privacyLink: "Politique de confidentialité",
    termsAfter: ".",
    trialNote: "Essai gratuit\u00a0: 3\u00a0vidéos par mois, sans carte de crédit. Une vidéo qui échoue ou que vous annulez ne compte pas.",
    errors: {
      INVALID_EMAIL: "Entrez une adresse courriel valide.",
      WEAK_PASSWORD: "Votre mot de passe doit avoir au moins 8\u00a0caractères.",
      BUSINESS_REQUIRED: "Entrez le nom de votre entreprise.",
      INDUSTRY_REQUIRED: "Choisissez ce que fait votre entreprise.",
      TERMS_REQUIRED: "Cochez la case pour accepter les Conditions d'utilisation et la Politique de confidentialité.",
      EMAIL_TAKEN: "Un compte existe déjà avec ce courriel. Connectez-vous plutôt.",
      RATE_LIMITED: "Trop d'inscriptions en ce moment. Réessayez un peu plus tard.",
      INVALID_INPUT: "Un champ semble incorrect. Vérifiez le formulaire, puis réessayez.",
    },
  },
  industries: {
    home_textiles: "Linge de maison et literie",
    baby: "Produits pour bébés",
    beauty: "Beauté et soins personnels",
    food: "Aliments et boissons",
    apparel: "Vêtements, chaussures et sacs",
    home_goods: "Articles pour la maison",
    electronics: "Électronique et petits électroménagers",
    window_coverings: "Stores et habillage de fenêtres",
    renovation: "Rénovation",
    cleaning: "Entretien ménager",
    landscaping: "Aménagement paysager",
    handyman: "Petits travaux et réparations",
    moving: "Déménagement",
    other: "Autre chose",
  },
  welcome: {
    title: "Premiers pas",
    subtitle: "Deux courtes étapes\u00a0: parlez-nous de votre entreprise, puis créez votre première vidéo. Vous pouvez sauter l'une ou l'autre.",
    readingsLabel: "Où vous en êtes",
    readingSteps: "Étapes terminées",
    readingQuota: "Vidéos ce mois-ci",
    readingQuotaCaption: "Une vidéo ratée ou annulée ne compte pas",
    scope: "Une étape est terminée quand vos renseignements sont enregistrés ou que votre première vidéo est prête",
    skip: "Passer et créer une vidéo",
    finish: "Terminer et créer une vidéo",
    finishing: "Ouverture de la page Créer…",
    failed: "L'enregistrement n'a pas fonctionné. Réessayez.",
    business: {
      title: "Votre entreprise",
      body: "Le nom de votre entreprise s'affiche dans votre compte. Quand vous choisirez un style à l'étape suivante, votre phrase sur ce que vous vendez sera déjà là, et vous pourrez encore la modifier.",
      businessName: "Nom de l'entreprise",
      website: "Site Web ou page de réseau social (facultatif)",
      websitePlaceholder: "p. ex. votreboutique.ca",
      oneLiner: "Ce que vous vendez, en une phrase (facultatif)",
      oneLinerPlaceholder: "p. ex. Savons doux faits à la main en petites quantités, aux parfums du fleuve",
      save: "Enregistrer et continuer",
    },
    brand: {
      title: "Marque",
      body: "Téléversez votre logo et ajoutez une façon de vous joindre. La carte de coordonnées à la fin de vos vidéos reprend les deux\u00a0: on voit tout de suite qu'elles viennent de vous.",
      logo: "Logo",
      logoHint: "PNG ou JPG; un fond transparent, c'est l'idéal",
      uploading: "Téléversement…",
      replaceLogo: "Remplacer",
      brandName: "Nom de la marque",
      contact: "Téléphone ou nom d'utilisateur",
      contactPlaceholder: "p. ex. 418\u00a0555-0123",
      cta: "Phrase de fin",
      ctaDefaults: {
        home_textiles: "Voyez d'autres modèles sur notre page",
        baby: "Voyez d'autres modèles sur notre page",
        beauty: "Apprenez-en plus sur notre page",
        food: "Commandez sur notre page",
        apparel: "Voyez d'autres modèles sur notre page",
        home_goods: "Voyez-en plus sur notre page",
        electronics: "Apprenez-en plus sur notre page",
        window_coverings: "Prise de mesures gratuite à domicile",
        renovation: "Soumission gratuite à domicile",
        cleaning: "Réservez un ménage",
        landscaping: "Évaluation gratuite sur place",
        handyman: "Réservez une réparation",
        moving: "Estimation gratuite",
        other: "Appelez-nous",
      },
      preview: "Aperçu de la carte de coordonnées",
      previewNote: "Un exemple\u00a0: la vraie carte prend le format de votre vidéo",
      save: "Enregistrer la trousse de marque",
      logoRequired: "Téléversez d'abord un logo.",
      ready: "La trousse de marque «\u00a0{name}\u00a0» est prête",
      manage: "Modifier dans la page Marque",
    },
    video: {
      title: "Votre première vidéo",
      body: "Choisissez un style et ajoutez de vraies photos de votre produit. Notre réalisateur IA écrit le scénario et propose deux images d'ouverture. Vous en choisissez une, et la vidéo verticale est créée d'un seul coup. Vous pouvez l'annuler tant qu'elle n'est pas prête.",
      quota: "Vidéos utilisées ce mois-ci\u00a0: {used} sur {limit}",
      useTemplate: "Choisir ce style",
      openCreate: "Commencer sans choisir de style",
      started: "Votre première vidéo est en création",
      done: "Votre première vidéo est prête",
      library: "Ouvrir la bibliothèque",
    },
    leadPage: {
      title: "Page de demandes",
      body: "C'est la page où vos clients laissent leur numéro. Pour chaque demande, vous voyez d'où elle vient. Regardez l'aperçu, puis demandez-nous de l'activer\u00a0: nous choisirons son adresse et nous vous écrirons.",
      preview: "Aperçu de la page de demandes",
      previewNote: "Un exemple de ce que verront vos visiteurs",
      call: "Téléphone",
      services: "Services",
      region: "Région desservie",
      request: "Demander l'activation",
      requesting: "Envoi en cours…",
      requested: "C'est envoyé. Nous vous écrirons quand la page sera en ligne.",
      live: "En ligne",
      manage: "Réglages de la page de demandes",
      defaultHeadline: "{business} · Prenez rendez-vous",
      defaultServices: {
        home_textiles: ["Literie", "Couvertures", "Serviettes", "Vente en gros et sur mesure"],
        baby: ["Bavoirs", "Couvertures d'emmaillotage", "Vêtements pour bébés", "Vente en gros et sur mesure"],
        beauty: ["Soins de la peau", "Maquillage", "Soins personnels"],
        food: ["Collations", "Boissons", "Boîtes-cadeaux"],
        apparel: ["Vêtements pour femmes", "Vêtements pour hommes", "Chaussures et accessoires"],
        home_goods: ["Rangement", "Articles de cuisine", "Décoration"],
        electronics: ["Petits électroménagers", "Accessoires"],
        window_coverings: ["Toiles motorisées", "Stores", "Toiles alternées", "Rideaux sur mesure"],
        renovation: ["Cuisines", "Salles de bain", "Planchers", "Rénovation complète"],
        cleaning: ["Ménage régulier", "Grand ménage", "Ménage après déménagement"],
        landscaping: ["Aménagement de jardins", "Entretien de pelouse", "Clôtures et allées"],
        handyman: ["Plomberie et électricité", "Pose de luminaires", "Assemblage de meubles"],
        moving: ["Déménagement local", "Déménagement longue distance", "Emballage"],
        other: ["Services à domicile"],
      },
    },
  },
};

const ONBOARDING_COPY: Record<Locale, OnboardingCopy> = { "en-US": EN, "fr-CA": FR, "zh-CN": ZH };

export function getOnboardingCopy(locale: Locale): OnboardingCopy {
  return ONBOARDING_COPY[locale];
}
