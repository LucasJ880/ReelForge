/**
 * 「片子做好了 / 没做成」这两封邮件，以及「不再收到这类邮件」那一页的文案。
 *
 * 邮件语言单独成一组、不跟界面的 LOCALES 走：界面还没有法语时，邮件就已经可以是法语。
 * 口径：只说这一条片，不带任何推广；失败那封等额度真的退回之后才发，所以能直说「没有用掉额度」。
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
      body: "“{title}” is finished. You can watch it and download it now.",
      action: "Open your video",
    },
    failed: {
      subject: "Your video could not be made: {title}",
      heading: "This video could not be made",
      body: "Something went wrong while we were making “{title}”. It did not use up a credit: anything taken for it is back in your account. You can try again from the video’s page. Your photos and your text are still there.",
      action: "Open it and try again",
    },
    footer: {
      reason: "Aivora sent you this email because you asked for this video.",
      contact: "Questions? Reply to this email or write to {contact}.",
      turnOff: "Stop emails about your videos",
    },
    page: {
      title: "Emails about your videos",
      receiving: "We email you when a video is ready, or when it could not be made. You can stop these emails here. Every video stays in your library either way.",
      turnOff: "Stop these emails",
      stopped: "These emails are stopped. Every video is still in your library, and you will still get emails you ask for, such as a password reset.",
      turnOn: "Start them again",
      invalid: "This link does not work any more. Write to {contact} from the address that gets the emails and we will stop them for you.",
      notSaved: "We could not save that. Try again in a minute, or write to {contact} and we will do it for you.",
    },
  },
  "fr-CA": {
    ready: {
      subject: "Votre vidéo est prête\u00a0: {title}",
      heading: "Votre vidéo est prête",
      body: "Votre vidéo «\u00a0{title}\u00a0» est terminée. Vous pouvez la regarder et la télécharger dès maintenant.",
      action: "Ouvrir votre vidéo",
    },
    failed: {
      subject: "Votre vidéo n’a pas pu être créée\u00a0: {title}",
      heading: "Cette vidéo n’a pas pu être créée",
      body: "Un problème est survenu pendant la création de la vidéo «\u00a0{title}\u00a0». Elle ne vous a pas coûté de crédit\u00a0: tout crédit utilisé est de retour dans votre compte. Vous pouvez réessayer à partir de la page de la vidéo. Vos photos et votre texte y sont toujours.",
      action: "Ouvrir et réessayer",
    },
    footer: {
      reason: "Aivora vous envoie ce courriel parce que vous avez demandé cette vidéo.",
      contact: "Des questions? Répondez à ce courriel ou écrivez à {contact}.",
      turnOff: "Ne plus recevoir de courriels sur vos vidéos",
    },
    page: {
      title: "Courriels sur vos vidéos",
      receiving: "Nous vous écrivons quand une vidéo est prête ou n’a pas pu être créée. Vous pouvez arrêter ces courriels ici. Toutes vos vidéos restent dans votre bibliothèque.",
      turnOff: "Arrêter ces courriels",
      stopped: "Ces courriels sont arrêtés. Toutes vos vidéos sont encore dans votre bibliothèque, et vous recevrez toujours les courriels que vous demandez, comme la réinitialisation du mot de passe.",
      turnOn: "Les recevoir de nouveau",
      invalid: "Ce lien ne fonctionne plus. Écrivez à {contact} à partir de l’adresse qui reçoit les courriels et nous les arrêterons pour vous.",
      notSaved: "Nous n’avons pas pu enregistrer ce choix. Réessayez dans une minute ou écrivez à {contact} et nous le ferons pour vous.",
    },
  },
  "zh-CN": {
    ready: {
      subject: "视频做好了：{title}",
      heading: "你的视频做好了",
      body: "「{title}」已经做好，现在就可以观看和下载。",
      action: "打开视频",
    },
    failed: {
      subject: "这条视频没做成：{title}",
      heading: "这条视频没做成",
      body: "做「{title}」的时候出了问题。这一条没有用掉你的额度：扣过的已经退回账户。在这条视频的页面上就能再试一次，照片和文字都还在。",
      action: "打开并再试一次",
    },
    footer: {
      reason: "你提交了这条视频，所以 Aivora 发来这封邮件。",
      contact: "有问题可以直接回复这封邮件，或写信到 {contact}。",
      turnOff: "不再接收视频邮件",
    },
    page: {
      title: "视频邮件",
      receiving: "视频做好了、或者没做成，我们会发一封邮件告诉你。不想收可以在这里停掉；视频照样都在成品库里。",
      turnOff: "不再接收",
      stopped: "已经停掉了。视频照样都在成品库里；你自己要的邮件（比如找回密码）还会收到。",
      turnOn: "重新接收",
      invalid: "这个链接已经失效。请用收到邮件的那个邮箱写信到 {contact}，我们帮你停掉。",
      notSaved: "没有保存成功。请过一分钟再试，或写信到 {contact}，我们帮你处理。",
    },
  },
};

export function getFilmEmailCopy(locale: EmailLocale): FilmEmailCopy {
  return COPY[locale];
}
