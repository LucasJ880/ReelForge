import type { Locale } from "./config";

/**
 * 「有新询盘」那封邮件的文字，用商家自己的语言写，一封信只有一种语言。
 * 来源、渠道、方便的时间这些词从 growth-copy.ts 取：邮件和「询盘」页说法一致。
 */
interface InquiryEmailCopy {
  subject: string;
  heading: string;
  /** 同一位客人几天内又填了一次表：那封信的标题和第一行 */
  againSubject: string;
  againHeading: string;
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
  /** 在邮件里点「回复」会写给谁：客人留了邮箱就直接到他那里，只留电话时要说清楚回信到不了 */
  replyReaches: string;
  replyReachesNobody: string;
  open: string;
  /** 带版式的那一份：按钮上的字，和页脚里为什么收到这封信 */
  button: string;
  footer: string;
}

const COPY: Record<Locale, InquiryEmailCopy> = {
  "en-US": {
    subject: "New inquiry: {name}",
    heading: "New inquiry for {business}",
    againSubject: "Wrote again: {name}",
    againHeading: "{name} wrote to {business} again",
    line: "{label}: {value}",
    name: "Name",
    phone: "Phone",
    email: "Email",
    request: "Request",
    preferredTime: "Best time",
    heardFrom: "Heard about you from",
    source: "Source",
    message: "Message",
    replyReaches: "If you reply to this email, your answer goes to {email}.",
    replyReachesNobody: "They left only a phone number. Replies to this email don’t reach them.",
    open: "See it on your Inquiries page:",
    button: "Open your Inquiries page",
    footer: "Aivora sent you this email because someone filled in the form on your inquiry page.",
  },
  "fr-CA": {
    subject: "Nouvelle demande\u00a0: {name}",
    heading: "Nouvelle demande pour {business}",
    againSubject: "{name} vous a écrit de nouveau",
    againHeading: "{name} a réécrit à {business}",
    line: "{label}\u00a0: {value}",
    name: "Nom",
    phone: "Téléphone",
    email: "Adresse courriel",
    request: "Besoin",
    preferredTime: "Meilleur moment",
    heardFrom: "Comment cette personne a entendu parler de vous",
    source: "Source",
    message: "Message",
    replyReaches: "Si vous répondez à ce courriel, votre réponse va à {email}.",
    replyReachesNobody: "Cette personne n’a laissé qu’un numéro de téléphone. Une réponse à ce courriel ne lui parviendra pas.",
    open: "Voir la demande dans votre page Demandes\u00a0:",
    button: "Ouvrir la page Demandes",
    footer: "Aivora vous envoie ce courriel parce qu’une personne a rempli le formulaire de votre page de demandes.",
  },
  "zh-CN": {
    subject: "新询盘：{name}",
    heading: "{business} 收到一条新询盘",
    againSubject: "又来留言：{name}",
    againHeading: "{name} 又给 {business} 留言了",
    line: "{label}：{value}",
    name: "称呼",
    phone: "电话",
    email: "邮箱",
    request: "项目",
    preferredTime: "方便的时间",
    heardFrom: "从哪里知道你",
    source: "来源",
    message: "留言",
    replyReaches: "直接回复这封邮件，会发到客人的邮箱 {email}。",
    replyReachesNobody: "客人只留了电话，回复这封邮件他收不到。",
    open: "在「询盘」页查看：",
    button: "打开「询盘」页",
    footer: "有客人在你的询盘页填了表，所以 Aivora 发来这封邮件。",
  },
};

export function getInquiryEmailCopy(locale: Locale): InquiryEmailCopy {
  return COPY[locale];
}
