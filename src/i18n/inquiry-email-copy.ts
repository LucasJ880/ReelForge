import type { Locale } from "./config";

/**
 * 「有新询盘」那封邮件的文字，用商家自己的语言写，一封信只有一种语言。
 * 来源、渠道、方便的时间这些词从 growth-copy.ts 取：邮件和「询盘」页说法一致。
 */
interface InquiryEmailCopy {
  subject: string;
  heading: string;
  /** 一行一项。冒号前后怎么空，三种语言不一样 */
  line: string;
  name: string;
  phone: string;
  email: string;
  request: string;
  preferredTime: string;
  /** 客人自己说从哪里看到这家店 */
  heardFrom: string;
  /** 系统记下的来源：哪个页面、哪条追踪链接 */
  source: string;
  message: string;
  open: string;
}

const COPY: Record<Locale, InquiryEmailCopy> = {
  "en-US": {
    subject: "New inquiry: {name}",
    heading: "New inquiry for {business}",
    line: "{label}: {value}",
    name: "Name",
    phone: "Phone",
    email: "Email",
    request: "Request",
    preferredTime: "Best time",
    heardFrom: "Heard about you from",
    source: "Source",
    message: "Message",
    open: "See it on your Inquiries page:",
  },
  "fr-CA": {
    subject: "Nouvelle demande\u00a0: {name}",
    heading: "Nouvelle demande pour {business}",
    line: "{label}\u00a0: {value}",
    name: "Nom",
    phone: "Téléphone",
    email: "Courriel",
    request: "Besoin",
    preferredTime: "Meilleur moment",
    heardFrom: "A entendu parler de vous par",
    source: "Source",
    message: "Message",
    open: "Voir la demande dans votre page Demandes\u00a0:",
  },
  "zh-CN": {
    subject: "新询盘：{name}",
    heading: "{business} 收到一条新询盘",
    line: "{label}：{value}",
    name: "姓名",
    phone: "电话",
    email: "邮箱",
    request: "项目",
    preferredTime: "方便时间",
    heardFrom: "自报来源",
    source: "来源",
    message: "留言",
    open: "在「询盘」页查看：",
  },
};

export function getInquiryEmailCopy(locale: Locale): InquiryEmailCopy {
  return COPY[locale];
}
