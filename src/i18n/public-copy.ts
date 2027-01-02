import { LOCALE_TAG, type Locale } from "./config";

/**
 * 隐私政策与服务条款。只写代码里真的在发生、创始人确认过的事：换了供应商、多收了一样信息、改了保存方式，
 * 三种语言一起改，同时改下面的生效日期和 onboarding-copy 的 TERMS_VERSION（测试核对两边是同一天）。
 */
export const LEGAL_EFFECTIVE_DATE = "2027-01-02";

export interface LegalSectionCopy {
  title: string;
  /** 一行一段，连着的「- 」行是一份清单；{contact} 和 [文字](网址) 在页面上变成链接（见 legal-sections.tsx） */
  body: string;
}

export interface LegalPageCopy {
  metadata: { title: string; description: string };
  title: string;
  versionLabel: string;
  intro: string;
  /** 页首的几句话摘要：每一句在正文里都找得到，不多说一件事 */
  summaryTitle: string;
  summary: string[];
  contact: LegalSectionCopy;
  signInLink: string;
}

interface PublicPageCopy {
  /** 左上角标识的读屏名字 */
  home: string;
  /** 链接预览图 public/og/<语言>.jpg（1200×630）的文字说明。图上那句话是画进去的：改了图，这里跟着改。 */
  previewAlt: string;
  privacy: LegalPageCopy & {
    information: LegalSectionCopy;
    purpose: LegalSectionCopy;
    processors: LegalSectionCopy;
    retention: LegalSectionCopy;
    security: LegalSectionCopy;
    rights: LegalSectionCopy;
    complaints: LegalSectionCopy;
    cookies: LegalSectionCopy;
    termsLink: string;
  };
  terms: LegalPageCopy & {
    account: LegalSectionCopy;
    inputs: LegalSectionCopy;
    output: LegalSectionCopy;
    prohibited: LegalSectionCopy;
    plans: LegalSectionCopy;
    liability: LegalSectionCopy;
    ending: LegalSectionCopy;
    language: LegalSectionCopy;
    privacyLink: string;
  };
}

/** 生效日期的长写法。法语的每月一号写「1er」，Intl 只给「1」。 */
export function legalDate(locale: Locale): string {
  const text = new Intl.DateTimeFormat(LOCALE_TAG[locale].html, { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(LEGAL_EFFECTIVE_DATE),
  );
  return locale === "fr-CA" ? text.replace(/^1 /, "1er ") : text;
}

const paragraphs = (...lines: string[]) => lines.join("\n");

export const PUBLIC_PAGE_COPY: Record<Locale, PublicPageCopy> = {
  "en-US": {
    home: "Aivora home",
    previewAlt:
      "A desk by a window. On the phone plays a video ad for the blanket lying next to it. The words say: Turn product photos into a video ad.",
    privacy: {
      metadata: {
        title: "Privacy Policy · Aivora",
        description:
          "What Aivora collects, why, who processes it and where, how long it is kept, and how to ask for access, correction or deletion.",
      },
      title: "Privacy Policy",
      versionLabel: `Effective ${legalDate("en-US")}`,
      intro:
        "This policy applies to Aivora, operated from Ontario, Canada. The date above changes whenever this text does.",
      summaryTitle: "In short",
      summary: [
        "We collect what you give us to make your videos: your account details, your photos and descriptions, and the videos themselves.",
        "Other companies process your photos and descriptions for us, in the United States and possibly elsewhere outside Canada.",
        "We do not sell this information, and we do not use it for advertising.",
        "Nothing is deleted automatically. It is kept until you ask us to delete it.",
        "To see, correct or delete what we hold about you, write to {contact}. We answer within 30 days.",
      ],
      information: {
        title: "What we collect",
        body: paragraphs(
          "- Your account: your email, your name if you give it, your password in a scrambled form nobody can read, your language, your email choices, and the date you accepted the terms.",
          "- Your business: shop name, industry, city, website, logo, products and the text of your inquiry page.",
          "- What you upload and make: photos, video and audio files, descriptions, scripts, opening frames, finished videos, and your ratings and comments. Photos and videos can show people. We remove the location from photos as you upload them. Photos uploaded before January 2027, photos we can’t clean, and videos can still contain it.",
          "- How you use the service: the videos you made, how many you made each month, and technical logs that can include your IP address.",
          "- Inquiries, applications and requests: the name, phone number, email, message and other answers left on a business’s inquiry page or the form for working with our team, and what you write when you send us a request or report a video. On an inquiry page, the business is the one collecting them; we store them and pass them on to that business, which may keep its own copy. They are kept until you ask us to delete them.",
          "- Visits to a business’s tracked link: the date and time, the site you came from, your type of browser and whether the visit looked automated. We do not keep your IP address; we turn it into a one-way code so that the same visit is not counted twice.",
        ),
      },
      purpose: {
        title: "Why we use it",
        body: paragraphs(
          "We use this information to sign you in, make and deliver your videos, pass inquiries on to the business, email you about your account and your videos, count what you have used, prevent abuse, fix problems and answer your questions. You can turn off the emails about your videos.",
          "We use your ratings and comments on a video to make better videos.",
          "Details left on an inquiry page or an application form are used only to handle that inquiry or application.",
          "We do not sell this information, and we do not use it for advertising.",
        ),
      },
      processors: {
        title: "Who processes it, and where",
        body: paragraphs(
          "These companies process data for us:",
          "- Vercel hosts the site, puts the videos together and stores your files, in the United States.",
          "- Neon hosts our database, in the United States.",
          "- OpenAI, an American company, looks at your photos and descriptions to write the scripts. It may also listen to a finished video to time its captions.",
          "- Resend, an American company, sends our emails: password resets, news about your videos, new inquiries to the business, and applications and requests to us.",
          "- Shuyu gives us access to the Seedance\u00a02.5 video model and the GPT\u00a0Image\u00a02 image model. It receives your photos, the script and our instructions, and they may be processed outside Canada and the United States.",
          "So your photos, descriptions and account details may be stored or processed outside Québec and outside Canada, including in the United States. The laws there are different, and authorities there may be able to see this information. Each company may also keep what it receives for a time under its own rules.",
        ),
      },
      retention: {
        title: "How long we keep it",
        body: paragraphs(
          "We do not delete your account, files, scripts or videos automatically. They are kept until you ask us to delete them. Removing something in the app hides it; it does not erase it.",
          "Only two things are removed on their own: files whose upload was never completed, about a day later, and the counters we use to prevent abuse, once they have not changed for 31 days.",
          "When we delete an account, we keep the dates, usage and cost of its videos and the record of the terms you accepted, without your name, email or content. Copies in backups and technical logs last a little longer, until they are overwritten.",
        ),
      },
      security: {
        title: "How files are protected",
        body: "The connection to the site is encrypted. Photos and finished videos are stored at long, random web addresses. Anyone who has the exact address can open the file until it is deleted, so share those addresses with care.",
      },
      rights: {
        title: "Your rights",
        body: paragraphs(
          "You can ask us to:",
          "- show you the personal information we hold about you",
          "- correct it",
          "- send you a copy of it",
          "- delete it",
          "- stop using it, by withdrawing your consent",
          "Write to {contact}. We check that the request really comes from you, and we answer within 30 days. If we have to keep a record for legal or security reasons, we tell you which one and why.",
          "If you appear in a photo or a video made with Aivora and did not agree to it, write to us too.",
        ),
      },
      complaints: {
        title: "If you have a complaint",
        body: "Write to us first at {contact} and we will look into it. You can also complain to the [Office of the Privacy Commissioner of Canada](https://www.priv.gc.ca) or, in Québec, to the [Commission d’accès à l’information](https://www.cai.gouv.qc.ca).",
      },
      cookies: {
        title: "Cookies",
        body: "We use only the cookies needed to keep you signed in and to remember your language. Your browser also keeps unfinished work and small display choices on your own device. We use no advertising cookies and no analytics trackers.",
      },
      contact: {
        title: "Contact",
        body: paragraphs(
          "You can reach the person in charge of protecting personal information at Aivora at {contact}.",
          "Need this policy in another format? Write to us and we will provide it at no extra cost.",
        ),
      },
      termsLink: "Terms of Service",
      signInLink: "Sign in",
    },
    terms: {
      metadata: {
        title: "Terms of Service · Aivora",
        description:
          "The rules for using Aivora: what you may upload, what to check before you post, plans, limits and governing law.",
      },
      title: "Terms of Service",
      versionLabel: `Effective ${legalDate("en-US")}`,
      intro: "These terms apply to Aivora, operated from Ontario, Canada. You accept them when you create an account.",
      summaryTitle: "In short",
      summary: [
        "Upload only photos and files you have the right to use.",
        "Videos are made by AI and can be wrong. Check each one before you post it: you are responsible for what you publish.",
        "A video that fails, or that you cancel, does not count. There is no online payment today.",
        "The service is provided as is, and our liability is limited.",
        "You or we may close the account at any time.",
      ],
      account: {
        title: "Your account",
        body: "Give accurate information when you sign up, keep your password to yourself, and use Aivora only for lawful business purposes.",
      },
      inputs: {
        title: "What you upload",
        body: paragraphs(
          "Upload only photos and other files you have the right to use, with permission from every person who can be recognized in them. The same goes for brands, music and text.",
          "You keep your rights in what you upload. You allow us, and the companies named in the Privacy Policy, to store and process it so that we can make and deliver your videos.",
        ),
      },
      output: {
        title: "What AI makes",
        body: paragraphs(
          "Scripts, pictures and videos are made by AI, and they can be wrong. A colour, a detail or a claim may not match your product, and a result can look like someone else’s work. Watch every video and check it before you post it: you are responsible for what you publish.",
          "Label a video as AI-generated wherever the platform or the law requires it, and keep any AI label that has to stay on it.",
        ),
      },
      prohibited: {
        title: "What is not allowed",
        body: "Do not use Aivora to make content that is illegal, deceptive, abusive or sexually exploitative, or that infringes someone’s rights, invades their privacy or impersonates them. Do not try to get around safety controls, upload malware, reach other customers’ data or overload the service. We may stop a video, remove content or suspend an account to protect customers and the service.",
      },
      plans: {
        title: "Plans, limits and availability",
        body: paragraphs(
          "Your plan says how many videos you can make each month. A video that fails, or that you cancel, does not count. The number, and any fee for working with our team, are stated on the page or in your agreement with us. There is no online payment today.",
          "The AI models we use can change or be busy. We may queue or pause a video to keep the service safe and reliable.",
        ),
      },
      liability: {
        title: "Warranty and liability",
        body: paragraphs(
          "The service is provided as is. We work to keep it running and to make results match your description, but we do not promise that it will be free of interruptions or errors, or that a result will suit a particular purpose.",
          "To the extent the law allows, Aivora is not liable for indirect losses or lost profits arising from the use of the service, and our total liability is limited to the fees you actually paid for the service in the three months before the claim, or $100\u00a0CAD if you paid nothing. You are responsible for what you upload and publish, and for claims by others that arise from it.",
        ),
      },
      ending: {
        title: "Ending and governing law",
        body: paragraphs(
          "You or we may stop the service or close the account at any time. After that, you can still ask for a copy of your data or for its deletion under the Privacy Policy.",
          "These terms are governed by the laws of Ontario, Canada. If you have signed a separate written agreement with us, that agreement prevails.",
        ),
      },
      language: {
        title: "Languages",
        body: "Each language version of these terms is a full version. Read and accept the one you prefer.",
      },
      contact: {
        title: "Questions",
        body: "Write to {contact}. Need these terms in another format? We will provide them at no extra cost.",
      },
      privacyLink: "Privacy Policy",
      signInLink: "Sign in",
    },
  },
  "fr-CA": {
    home: "Aivora, accueil",
    previewAlt:
      "Un bureau près d’une fenêtre. Le téléphone diffuse une publicité vidéo pour la couverture posée à côté. Le texte dit\u00a0: Transformez vos photos de produits en publicité vidéo.",
    privacy: {
      metadata: {
        title: "Politique de confidentialité · Aivora",
        description:
          "Ce qu’Aivora recueille, pourquoi, qui traite ces renseignements et où, combien de temps ils sont gardés, et comment demander à les consulter, à les corriger ou à les supprimer.",
      },
      title: "Politique de confidentialité",
      versionLabel: `En vigueur le ${legalDate("fr-CA")}`,
      intro:
        "Cette politique s’applique à Aivora, un service exploité depuis l’Ontario, au Canada. La date affichée en haut change chaque fois que ce texte est modifié.",
      summaryTitle: "En bref",
      summary: [
        "Nous recueillons ce que vous nous confiez pour créer vos vidéos\u00a0: les renseignements de votre compte, vos photos, vos descriptions et les vidéos elles-mêmes.",
        "D’autres entreprises traitent vos photos et vos descriptions pour nous, aux États-Unis et peut-être ailleurs à l’extérieur du Canada.",
        "Nous ne vendons pas ces renseignements et nous ne les utilisons pas à des fins publicitaires.",
        "Rien n’est supprimé automatiquement. Tout est conservé jusqu’à ce que vous demandiez sa suppression.",
        "Pour consulter, corriger ou faire supprimer ce que nous détenons à votre sujet, écrivez à {contact}. Nous répondons dans un délai de 30\u00a0jours.",
      ],
      information: {
        title: "Ce que nous recueillons",
        body: paragraphs(
          "- Votre compte\u00a0: votre adresse courriel, votre nom si vous le donnez, votre mot de passe sous une forme brouillée que personne ne peut lire, votre langue, vos préférences pour les courriels et la date à laquelle vous avez accepté les conditions.",
          "- Votre commerce\u00a0: nom, secteur, ville, site Web, logo, produits et texte de votre page de demandes.",
          "- Ce que vous téléversez et créez\u00a0: photos, fichiers vidéo et audio, descriptions, scénarios, images d’ouverture, vidéos terminées, évaluations et commentaires. Des personnes peuvent apparaître sur ces photos et dans ces vidéos. Nous retirons les données de localisation des photos au moment du téléversement. Les photos téléversées avant janvier\u00a02027, celles que nous n’arrivons pas à nettoyer et les vidéos peuvent encore en contenir.",
          "- Votre utilisation du service\u00a0: les vidéos créées, leur nombre par mois et des journaux techniques, qui peuvent contenir votre adresse IP.",
          "- Les demandes et les candidatures\u00a0: le nom, le téléphone, le courriel, le message et les autres réponses laissés sur la page de demandes d’un commerce ou dans notre formulaire de projet pilote, ainsi que ce que vous nous écrivez quand vous nous envoyez une demande ou signalez une vidéo. Sur la page d’un commerce, c’est ce commerce qui recueille ces renseignements; nous les conservons et les lui transmettons, et il peut en garder une copie. Ils sont gardés jusqu’à ce que vous demandiez leur suppression.",
          "- Les visites sur le lien de suivi d’un commerce\u00a0: la date et l’heure, le site d’où vous venez, le type de navigateur et si la visite semble automatisée. Nous ne gardons pas votre adresse IP\u00a0: nous la transformons en un code à sens unique pour ne pas compter deux fois la même visite.",
        ),
      },
      purpose: {
        title: "Pourquoi nous les utilisons",
        body: paragraphs(
          "Ces renseignements servent à vous connecter, à créer et à livrer vos vidéos, à transmettre les demandes au commerce concerné, à vous écrire au sujet de votre compte et de vos vidéos, à compter ce que vous avez utilisé, à prévenir les abus, à régler les problèmes et à répondre à vos questions. Vous pouvez cesser de recevoir les courriels au sujet de vos vidéos.",
          "Vos évaluations et vos commentaires sur une vidéo servent à améliorer les vidéos.",
          "Les renseignements laissés sur une page de demandes ou dans un formulaire de projet pilote servent uniquement à traiter cette demande ou cette candidature.",
          "Nous ne vendons pas ces renseignements et nous ne les utilisons pas à des fins publicitaires.",
        ),
      },
      processors: {
        title: "Qui les traite, et où",
        body: paragraphs(
          "Ces entreprises traitent des données pour nous\u00a0:",
          "- Vercel héberge le site, assemble les vidéos et conserve vos fichiers, aux États-Unis.",
          "- Neon héberge notre base de données, aux États-Unis.",
          "- OpenAI, une entreprise américaine, analyse vos photos et vos descriptions pour écrire les scénarios. Elle peut aussi écouter une vidéo terminée pour synchroniser les sous-titres.",
          "- Resend, une entreprise américaine, envoie nos courriels\u00a0: réinitialisation du mot de passe, nouvelles de vos vidéos, demandes transmises au commerce, candidatures et demandes qui nous sont adressées.",
          "- Shuyu nous donne accès au modèle vidéo Seedance\u00a02.5 et au modèle d’image GPT\u00a0Image\u00a02. Cette entreprise reçoit vos photos, le scénario et nos instructions, qui peuvent être traités à l’extérieur du Canada et des États-Unis.",
          "Vos photos, vos descriptions et les renseignements de votre compte peuvent donc être conservés ou traités à l’extérieur du Québec et du Canada, notamment aux États-Unis. Les lois y sont différentes, et les autorités de ces pays pourraient avoir accès à ces renseignements. Chaque entreprise peut aussi garder ce qu’elle reçoit pendant un certain temps, selon ses propres règles.",
        ),
      },
      retention: {
        title: "Combien de temps nous les gardons",
        body: paragraphs(
          "Nous ne supprimons pas automatiquement votre compte, vos fichiers, vos scénarios ni vos vidéos. Ils sont gardés jusqu’à ce que vous nous demandiez de les supprimer. Retirer un élément dans l’application le masque, mais ne l’efface pas.",
          "Deux choses seulement sont supprimées d’elles-mêmes\u00a0: les fichiers dont le téléversement n’a jamais été terminé, environ un jour plus tard, et les compteurs qui servent à prévenir les abus, quand ils n’ont pas changé depuis 31\u00a0jours.",
          "Quand nous supprimons un compte, nous gardons les dates, l’utilisation et le coût des vidéos, ainsi que la trace des conditions acceptées, sans votre nom, votre courriel ni votre contenu. Des copies restent un peu plus longtemps dans les sauvegardes et les journaux techniques, jusqu’à ce qu’elles soient remplacées.",
        ),
      },
      security: {
        title: "Comment les fichiers sont protégés",
        body: "La connexion au site est chiffrée. Les photos et les vidéos terminées sont conservées à de longues adresses Web aléatoires. Toute personne qui a l’adresse exacte peut ouvrir le fichier tant qu’il n’est pas supprimé\u00a0: partagez ces adresses avec prudence.",
      },
      rights: {
        title: "Vos droits",
        body: paragraphs(
          "Vous pouvez demander\u00a0:",
          "- à consulter les renseignements personnels que nous avons sur vous",
          "- à les faire corriger",
          "- à en recevoir une copie",
          "- à les faire supprimer",
          "- que nous cessions de les utiliser, en retirant votre consentement",
          "Écrivez à {contact}. Nous vérifions que la demande vient bien de vous et nous répondons dans un délai de 30\u00a0jours. Si nous devons garder un renseignement pour des raisons juridiques ou de sécurité, nous vous disons lequel et pourquoi.",
          "Si vous apparaissez sur une photo ou dans une vidéo créée avec Aivora sans avoir donné votre accord, écrivez-nous aussi.",
        ),
      },
      complaints: {
        title: "Si vous avez une plainte",
        body: "Écrivez-nous d’abord à {contact} et nous examinerons la situation. Vous pouvez aussi porter plainte auprès du [Commissariat à la protection de la vie privée du Canada](https://www.priv.gc.ca) ou, au Québec, auprès de la [Commission d’accès à l’information](https://www.cai.gouv.qc.ca).",
      },
      cookies: {
        title: "Témoins (cookies)",
        body: "Nous utilisons seulement les témoins nécessaires pour maintenir votre connexion et retenir votre langue. Votre navigateur garde aussi, sur votre appareil, votre travail en cours et de petits choix d’affichage. Nous n’utilisons ni témoins publicitaires ni outils de mesure d’audience.",
      },
      contact: {
        title: "Nous joindre",
        body: paragraphs(
          "Vous pouvez joindre la personne responsable de la protection des renseignements personnels chez Aivora à {contact}.",
          "Vous avez besoin de cette politique dans un autre format? Écrivez-nous; nous vous la fournirons sans frais supplémentaires.",
        ),
      },
      termsLink: "Conditions d’utilisation",
      signInLink: "Se connecter",
    },
    terms: {
      metadata: {
        title: "Conditions d’utilisation · Aivora",
        description:
          "Les règles pour utiliser Aivora\u00a0: ce que vous pouvez téléverser, ce qu’il faut vérifier avant de publier, les forfaits, les limites et le droit applicable.",
      },
      title: "Conditions d’utilisation",
      versionLabel: `En vigueur le ${legalDate("fr-CA")}`,
      intro:
        "Ces conditions s’appliquent à Aivora, un service exploité depuis l’Ontario, au Canada. Vous les acceptez en créant un compte.",
      summaryTitle: "En bref",
      summary: [
        "Téléversez seulement des photos et des fichiers que vous avez le droit d’utiliser.",
        "Les vidéos sont générées par IA et peuvent contenir des erreurs. Vérifiez chacune avant de la publier\u00a0: vous êtes responsable de ce que vous publiez.",
        "Une vidéo qui échoue ou que vous annulez ne compte pas. Il n’y a pas de paiement en ligne pour le moment.",
        "Le service est fourni tel quel, et notre responsabilité est limitée.",
        "Vous pouvez fermer votre compte en tout temps, et nous pouvons aussi mettre fin au service.",
      ],
      account: {
        title: "Votre compte",
        body: "Donnez des renseignements exacts à l’inscription, gardez votre mot de passe pour vous et utilisez Aivora seulement à des fins commerciales légales.",
      },
      inputs: {
        title: "Ce que vous téléversez",
        body: paragraphs(
          "Téléversez seulement des photos et d’autres fichiers que vous avez le droit d’utiliser, avec la permission de chaque personne qu’on peut y reconnaître. Cela vaut aussi pour les marques, la musique et les textes.",
          "Vous conservez vos droits sur ce que vous téléversez. Vous nous autorisez, ainsi que les entreprises nommées dans la politique de confidentialité, à conserver et à traiter ces fichiers pour créer et livrer vos vidéos.",
        ),
      },
      output: {
        title: "Ce que l’IA produit",
        body: paragraphs(
          "Les scénarios, les images et les vidéos sont produits par l’IA et peuvent contenir des erreurs. Une couleur, un détail ou une affirmation peut ne pas correspondre à votre produit, et un résultat peut ressembler à l’œuvre de quelqu’un d’autre. Regardez et vérifiez chaque vidéo avant de la publier\u00a0: vous êtes responsable de ce que vous publiez.",
          "Indiquez qu’une vidéo est générée par IA partout où la plateforme ou la loi l’exige, et gardez les mentions d’IA qui doivent y rester.",
        ),
      },
      prohibited: {
        title: "Ce qui est interdit",
        body: "N’utilisez pas Aivora pour créer du contenu illégal, trompeur, injurieux ou d’exploitation sexuelle, ni du contenu qui viole les droits ou la vie privée de quelqu’un ou qui usurpe son identité. N’essayez pas de contourner les contrôles de sécurité, de téléverser un logiciel malveillant, d’accéder aux données d’autres clients ou de surcharger le service. Nous pouvons arrêter une vidéo, retirer du contenu ou suspendre un compte pour protéger les clients et le service.",
      },
      plans: {
        title: "Forfaits, limites et disponibilité",
        body: paragraphs(
          "Votre forfait fixe le nombre de vidéos que vous pouvez créer par mois. Une vidéo qui échoue ou que vous annulez ne compte pas. Ce nombre et les frais d’un projet pilote, s’il y en a, sont indiqués sur la page ou dans votre entente avec nous. Il n’y a pas de paiement en ligne pour le moment.",
          "Les modèles d’IA que nous utilisons peuvent changer ou être très sollicités. Nous pouvons mettre une vidéo en file d’attente ou en pause pour que le service reste sûr et fiable.",
        ),
      },
      liability: {
        title: "Garantie et responsabilité",
        body: paragraphs(
          "Le service est fourni tel quel. Nous travaillons pour qu’il reste disponible et pour que les résultats correspondent à votre description, mais nous ne promettons pas qu’il sera sans interruption ni erreur, ni qu’un résultat conviendra à un usage particulier.",
          "Dans la mesure permise par la loi, Aivora n’est pas responsable des pertes indirectes ni des pertes de profits liées à l’utilisation du service, et sa responsabilité totale se limite aux frais que vous avez réellement payés pour le service au cours des trois mois précédant la réclamation, ou à 100\u00a0$\u00a0CA si vous n’avez rien payé. Vous êtes responsable de ce que vous téléversez et publiez, ainsi que des réclamations de tiers qui en découlent.",
        ),
      },
      ending: {
        title: "Fin du service et droit applicable",
        body: paragraphs(
          "Vous pouvez cesser d’utiliser le service ou fermer votre compte en tout temps, et nous pouvons aussi y mettre fin. Vous pourrez encore demander une copie ou la suppression de vos données, comme le prévoit la politique de confidentialité.",
          "Ces conditions sont régies par les lois de l’Ontario, au Canada. Si vous avez signé une entente écrite distincte avec nous, cette entente prévaut.",
        ),
      },
      language: {
        title: "Langue",
        body: "Vous pouvez lire et accepter ces conditions en français\u00a0: la version française est une version à part entière, au même titre que les autres.",
      },
      contact: {
        title: "Des questions?",
        body: "Écrivez à {contact}. Vous avez besoin de ces conditions dans un autre format? Nous vous les fournirons sans frais supplémentaires.",
      },
      privacyLink: "Politique de confidentialité",
      signInLink: "Se connecter",
    },
  },
  "zh-CN": {
    home: "Aivora 首页",
    previewAlt: "窗边的桌上，手机正在放旁边那条毛毯的视频广告。上面写着：把你的商品照片，做成视频广告。",
    privacy: {
      metadata: {
        title: "隐私政策 · Aivora",
        description: "Aivora 收集什么、为什么用、谁在处理、在哪里处理、保存多久，以及怎么要求查看、更正或删除。",
      },
      title: "隐私政策",
      versionLabel: `${legalDate("zh-CN")}起生效`,
      intro: "适用于 Aivora，由加拿大安大略省的团队运营。这份文字每次改动，上面的日期都会跟着改。",
      summaryTitle: "先看这几条",
      summary: [
        "我们收集的是你为了做视频交给我们的东西：账号信息、照片、描述，还有做出来的视频。",
        "照片和描述会交给别的公司替我们处理，在美国，也可能在加拿大以外的其他地方。",
        "我们不出售这些信息，也不拿去打广告。",
        "没有什么会自动删除，都保存到你要求删除为止。",
        "想查看、更正或删除我们手里关于你的信息，写信到 {contact}，我们 30 天内答复。",
      ],
      information: {
        title: "我们收集什么",
        body: paragraphs(
          "- 你的账号：邮箱、你填的称呼、打乱后谁也看不懂的密码、你选的语言、要不要收邮件，以及你同意条款的日期。",
          "- 你的生意：店名、行业、城市、网站、Logo、商品，以及询盘页上写的内容。",
          "- 你上传和做出来的东西：照片、视频和音频文件、描述、脚本、开场画面、成片，以及你给成片的评价和留言。照片和视频里可能有人。照片上传时，我们会去掉里面的位置信息。2027 年 1 月以前传的照片、个别处理不了的照片，还有视频里，可能还有。",
          "- 使用情况：做了哪些视频、用了多少额度，以及技术日志，里面可能有你的 IP 地址。",
          "- 询盘、申请和请求：在商家询盘页或「一起试 30 天」的申请表里留下的称呼、电话、邮箱、留言和其他回答，以及你向我们提出请求、举报视频时写的内容。询盘页上的信息由那家商家收集，我们代为保存并转给商家，商家自己也可能留一份。这些信息会一直保存到你申请删除为止。",
          "- 打开商家的追踪链接：打开的时间、从哪个网站过来、浏览器类型、是不是机器访问。我们不保存你的 IP 地址，只把它变成一个还原不了的代码，免得同一次访问算两遍。",
        ),
      },
      purpose: {
        title: "为什么要用这些信息",
        body: paragraphs(
          "这些信息用来：让你登录；做视频、交给你；把询盘转给对应的商家；给你发账号和视频方面的邮件；统计用量；防止滥用；排查问题；回答你的提问。视频方面的邮件可以关掉。你给成片的评价和留言，我们用来改进出片质量。",
          "在询盘页或申请表里留下的信息，只用来处理那一次询盘或申请。",
          "我们不出售这些信息，也不拿它们做广告投放。",
        ),
      },
      processors: {
        title: "谁在处理，在哪里处理",
        body: paragraphs(
          "这些公司替我们处理数据：",
          "- Vercel 托管网站、合成视频、存放你的文件，在美国。",
          "- Neon 托管数据库，在美国。",
          "- OpenAI（美国公司）看你的照片和描述来写脚本，也可能听成片的声音，给字幕对时间。",
          "- Resend（美国公司）替我们发邮件：重设密码、视频的进展、转给商家的新询盘，以及发给我们的申请。",
          "- 我们通过 Shuyu 使用 Seedance 2.5 视频模型与 GPT Image 2 图片模型。它会收到你的照片、脚本和我们的制作要求，这些内容可能在加拿大和美国以外的地区处理。",
          "所以你的照片、描述和账号资料，可能在魁北克以外、加拿大以外保存或处理，包括在美国。当地的法律不一样，当地政府部门也可能看到这些信息。每家公司还可能按自己的规定，把收到的内容保留一段时间。",
        ),
      },
      retention: {
        title: "保存多久",
        body: paragraphs(
          "我们不会自动删除你的账号、文件、脚本和视频，它们会一直保存，直到你要求我们删除。在产品里移除一样东西，只是不再显示，并没有删掉。",
          "只有两样会自动清掉：没传完的文件，大约一天后；防滥用的计数，31 天没有变化之后。",
          "删除账号时，我们会留下做过视频的日期、用量和成本，以及你同意过哪一版条款的记录，里面没有你的名字、邮箱和内容。备份和技术日志里的副本会再留一小段时间，直到被覆盖。",
        ),
      },
      security: {
        title: "文件怎么保护",
        body: "网站使用加密连接。照片和成片存放在很长的随机网址上，拿到准确网址的人在文件删除之前都能打开，所以请不要随便转发这些网址。",
      },
      rights: {
        title: "你的权利",
        body: paragraphs(
          "你可以要求我们：",
          "- 让你看到我们手里关于你的个人信息",
          "- 更正这些信息",
          "- 给你一份副本",
          "- 删除它们",
          "- 不再使用它们，也就是撤回同意",
          "写信到 {contact}。我们会核对是不是你本人提出的，并在 30 天内答复。因为法律或安全原因必须保留的记录，我们会告诉你是哪一条、为什么。",
          "如果你没有同意，却出现在用 Aivora 做的照片或视频里，也请写信给我们。",
        ),
      },
      complaints: {
        title: "投诉",
        body: "请先写信到 {contact}，我们会处理。你也可以向[加拿大隐私专员办公室](https://www.priv.gc.ca)投诉；在魁北克，可以向[信息获取委员会（CAI）](https://www.cai.gouv.qc.ca)投诉。",
      },
      cookies: {
        title: "Cookie",
        body: "我们只用必需的 cookie：保持登录，以及记住你选的语言。没做完的内容和一些显示习惯存在你自己的设备上。我们不用广告 cookie，也不用统计访客的跟踪工具。",
      },
      contact: {
        title: "联系我们",
        body: paragraphs(
          "Aivora 负责保护个人信息的人，可以写信到 {contact} 联系。",
          "需要其他格式的版本？写信给我们，免费提供。",
        ),
      },
      termsLink: "服务条款",
      signInLink: "登录",
    },
    terms: {
      metadata: {
        title: "服务条款 · Aivora",
        description: "使用 Aivora 的规则：可以上传什么、发布前要核对什么，以及额度、限制和适用法律。",
      },
      title: "服务条款",
      versionLabel: `${legalDate("zh-CN")}起生效`,
      intro: "适用于 Aivora，由加拿大安大略省的团队运营。注册账号，就表示你接受这些条款。",
      summaryTitle: "先看这几条",
      summary: [
        "只上传你有权使用的照片和文件。",
        "视频是 AI 做的，会出错。发布前每条都要看一遍，发出去的内容由你负责。",
        "没做成的、你取消的视频不算数。目前没有在线支付。",
        "服务按现状提供，我们的赔偿责任有上限。",
        "你和我们都可以随时关闭账号。",
      ],
      account: {
        title: "你的账号",
        body: "注册时请填写真实的信息，自己保管好密码，只把 Aivora 用在合法的生意上。",
      },
      inputs: {
        title: "你上传的内容",
        body: paragraphs(
          "只上传你有权使用的照片和其他文件；里面认得出来的每一个人，都要先同意。品牌、音乐和文字也一样。",
          "你上传的内容，权利仍然归你。你允许我们和隐私政策里列出的公司保存、处理它们，用来制作和交付你的视频。",
        ),
      },
      output: {
        title: "AI 做出来的结果",
        body: paragraphs(
          "脚本、图片和视频都由 AI 生成，可能出错：颜色、细节或说法可能和你的商品对不上，结果也可能和别人的作品相似。发布之前，每条视频都请看一遍、核对一遍；你发布的内容由你负责。",
          "平台或法律要求标明「AI 生成」的地方，请照要求标明；必须保留的 AI 标识不要去掉。",
        ),
      },
      prohibited: {
        title: "不能做什么",
        body: "不得用 Aivora 制作违法、欺骗、侮辱或性剥削的内容，也不得制作侵犯他人权利、侵犯隐私或冒充他人的内容。不得绕过安全控制、上传恶意软件、查看其他客户的数据，或让服务过载。为了保护客户和服务，我们可以停止制作、移除内容或暂停账号。",
      },
      plans: {
        title: "额度、套餐与可用性",
        body: paragraphs(
          "没做成的视频和你取消的视频不算条数。每月能做多少条、一起试 30 天要不要收费，以页面上写的或你和我们签的协议为准。目前没有在线支付。",
          "我们用的 AI 模型可能更换，也可能很忙。为了让服务安全可靠，我们可以让视频排队或暂停。",
        ),
      },
      liability: {
        title: "保证与责任",
        body: paragraphs(
          "服务按「现状」提供。我们会尽力让它保持可用、让结果符合你的描述，但不保证不中断、不出错，也不保证结果适合某一种特定用途。",
          "在法律允许的范围内，Aivora 对因使用本服务产生的间接损失和利润损失不承担责任，赔偿总额以你在索赔前三个月内为本服务实际支付的费用为限；没有付过费的，以 100 加元为限。你对自己上传和发布的内容，以及由此引起的第三方索赔负责。",
        ),
      },
      ending: {
        title: "终止与适用法律",
        body: paragraphs(
          "你和我们都可以随时停止服务或关闭账号。之后，你仍然可以按隐私政策要求拿到数据副本或删除数据。",
          "这些条款受加拿大安大略省法律管辖。你和我们另外签了书面协议的，以那份协议为准。",
        ),
      },
      language: {
        title: "语言版本",
        body: "每种语言的版本都是完整版本，你可以按自己看得懂的那一版阅读和接受。",
      },
      contact: {
        title: "联系我们",
        body: "有问题请写信到 {contact}。需要其他格式的条款？我们免费提供。",
      },
      privacyLink: "隐私政策",
      signInLink: "登录",
    },
  },
};

export function getPublicPageCopy(locale: Locale): PublicPageCopy {
  return PUBLIC_PAGE_COPY[locale];
}
