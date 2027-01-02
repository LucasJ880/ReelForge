/**
 * 「片子做好了 / 没做成」这两封邮件，以及「不再收到这类邮件」那一页的文案。
 *
 * 邮件语言单独成一组：先看账号用哪种界面语言（en-US），没记过再看这条片说哪种语言（en-CA），两边写法不同。
 * 口径：只说这一条片，不带任何推广；失败那封等额度真的退回之后才发，所以能直说「不占这个月的条数」。
 * 占位符 {title} / {contact} 由调用方替换。法语按魁北克的写法：问号前不空格，冒号前和 « » 里用不换行空格。
 */
export const EMAIL_LOCALES = ["en-CA", "fr-CA", "zh-CN"] as const;
export type EmailLocale = (typeof EMAIL_LOCALES)[number];

/** 界面语言（en-US）、订单里存的语言（en）→ 邮件语言；认不出回 null，由调用方往下找。 */
export function toEmailLocale(value: string | null | undefined): EmailLocale | null {
  const language = value?.trim().slice(0, 2).toLowerCase();
  return EMAIL_LOCALES.find((locale) => locale.slice(0, 2) === language) ?? null;
}

interface FilmEmailCopy {
  ready: { subject: string; heading: string; body: string; action: string };
  failed: { subject: string; heading: string; body: string; action: string };
  footer: { reason: string; contact: string; turnOff: string };
  page: {
    title: string;
    receiving: string;
    turnOff: string;
    stopped: string;
    turnOn: string;
    invalid: string;
    notSaved: string;
  };
}

const COPY: Record<EmailLocale, FilmEmailCopy> = {
  "en-CA": {
    ready: {
      subject: "Your video is ready: {title}",
      heading: "Your video is ready",
      body: "“{title}” is finished. Before you post it, check the product and any price in it: AI can get details wrong.",
      action: "Open your video",
    },
    failed: {
      subject: "We couldn’t make your video: {title}",
      heading: "We couldn’t make this video",
      body: "“{title}” didn’t work out. It doesn’t count toward your videos this month, and your photos and description are still there. Open it to see what you can do next.",
      action: "Open this video",
    },
    footer: {
      reason: "Aivora sent you this email because you asked for this video.",
      contact: "Questions? Reply to this email or write to {contact}.",
      turnOff: "Stop emails about your videos",
    },
    page: {
      title: "Emails about your videos",
      receiving: "We email you when a video is ready, or when we couldn’t make it. You can stop these emails here. Every video stays in your library either way.",
      turnOff: "Stop these emails",
      stopped: "These emails are stopped. Every video is still in your library, and you’ll still get emails you ask for, such as a password reset.",
      turnOn: "Start them again",
      invalid: "This link doesn’t work any more. Write to {contact} from the address that gets the emails, and we’ll stop them for you.",
      notSaved: "We couldn’t save that. Try again in a minute, or write to {contact} and we’ll do it for you.",
    },
  },
  "fr-CA": {
    ready: {
      subject: "Votre vidéo est prête\u00a0: {title}",
      heading: "Votre vidéo est prête",
      body: "Votre vidéo «\u00a0{title}\u00a0» est terminée. Regardez-la jusqu’au bout avant de la publier\u00a0: l’IA peut se tromper sur une couleur, un détail, un prix ou un mot de votre étiquette.",
      action: "Ouvrir votre vidéo",
    },
    failed: {
      subject: "Nous n’avons pas pu créer votre vidéo\u00a0: {title}",
      heading: "Nous n’avons pas pu créer cette vidéo",
      body: "La vidéo «\u00a0{title}\u00a0» ne compte pas dans vos vidéos du mois, et vos photos et votre description sont toujours là. Ouvrez-la pour voir ce qui s’est passé et ce que vous pouvez faire.",
      action: "Ouvrir cette vidéo",
    },
    footer: {
      reason: "Aivora vous envoie ce courriel parce que vous avez demandé cette vidéo.",
      contact: "Des questions? Répondez à ce courriel ou écrivez à {contact}.",
      turnOff: "Ne plus recevoir de courriels au sujet de vos vidéos",
    },
    page: {
      title: "Courriels au sujet de vos vidéos",
      receiving: "Nous vous écrivons quand une vidéo est prête ou n’a pas pu être créée. Vous pouvez cesser de recevoir ces courriels; toutes vos vidéos restent dans votre bibliothèque.",
      turnOff: "Ne plus recevoir ces courriels",
      stopped: "C’est fait\u00a0: vous ne recevrez plus ces courriels. Toutes vos vidéos restent dans votre bibliothèque, et vous recevrez toujours les courriels que vous demandez, comme celui qui sert à réinitialiser votre mot de passe.",
      turnOn: "Les recevoir de nouveau",
      invalid: "Ce lien ne fonctionne plus. Écrivez à {contact} à partir de l’adresse qui reçoit les courriels et nous ferons le changement pour vous.",
      notSaved: "Nous n’avons pas pu enregistrer ce choix. Réessayez dans une minute ou écrivez à {contact} et nous le ferons pour vous.",
    },
  },
  "zh-CN": {
    ready: {
      subject: "视频做好了：{title}",
      heading: "你的视频做好了",
      body: "「{title}」可以看、可以下载了。发之前，对着实物看看颜色和细节有没有走样，有价格也核对一下。字幕和片尾落款还能换，不算条数。",
      action: "打开视频",
    },
    failed: {
      subject: "这条视频没做成：{title}",
      heading: "这条视频没做成",
      body: "「{title}」这次没做成，不算条数。照片和描述都还在，打开就能看到原因，还有接下来能怎么做。",
      action: "打开这条视频",
    },
    footer: {
      reason: "你提交了这条视频，所以 Aivora 发来这封邮件。",
      contact: "有问题可以直接回复这封邮件，或写信到 {contact}。",
      turnOff: "不再接收视频邮件",
    },
    page: {
      title: "视频邮件",
      receiving: "视频做好了或者没做成，我们会发一封邮件告诉你。不想收，在这里停掉；视频照样都在成品库里。",
      turnOff: "不再接收",
      stopped: "已经停掉了。视频照样都在成品库里；你自己要的邮件（比如找回密码）还会收到。",
      turnOn: "重新接收",
      invalid: "这个链接已经失效。用收到邮件的那个邮箱写信到 {contact}，我们帮你停掉。",
      notSaved: "没有保存成功。过一分钟再试，或者写信到 {contact}，我们帮你处理。",
    },
  },
};

export function getFilmEmailCopy(locale: EmailLocale): FilmEmailCopy {
  return COPY[locale];
}
