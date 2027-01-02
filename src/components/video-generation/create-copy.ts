import type { Locale } from "@/i18n/config";
import type { PluralForms } from "@/i18n/format";
import type { SpokenLanguage } from "@/lib/video-generation/spoken-language";

/** 创作页自己说的话（各块界面的字在各自的文件里）。 */
export interface CreateCopy {
  title: string;
  machineTask: string;
  loadedFilm: PluralForms;
  /** {name} 是带好引号的商品名 */
  loadedProduct: PluralForms;
  /** 从「做一条法语版」进来的：这条新片用哪种语言念 */
  spokenIn: Record<SpokenLanguage, string>;
  scriptPaused: string;
  draftNeedsInput: string;
  draftNeedsUpload: string;
  draftFailed: string;
  restored: string;
  startOver: string;
  startedOver: string;
  undo: string;
  /** 只有一份在等：后面跟着它的名字（中文冒号后面不空格，所以空格写在句子里） */
  waitingOne: string;
  /** 不止一份：一条去成品库的链接 */
  waitingMany: PluralForms;
  waitingOpen: string;
  waitingGo: string;
  kept: string;
  keptBack: string;
  opening: string;
  filmed: string;
  closed: string;
  openLibrary: string;
  writeFailed: string;
  writingCancelled: string;
  scriptNotFound: string;
  scriptReady: string;
  redrawFailed: string;
  filmFailed: string;
  discardTitle: string;
  discardBody: string;
  discardConfirm: string;
  discardStay: string;
  discarded: string;
  discardFailed: string;
  gone: string;
}

export const CREATE_COPY: Record<Locale, CreateCopy> = {
  "en-US": {
    title: "New video",
    machineTask: "This request is saved, and the video hasn’t been started yet. Check the script, pick an opening frame, then make the video.",
    loadedFilm: {
      one: "{n} photo, the description and the settings of that video are here. Change what you like.",
      other: "{n} photos, the description and the settings of that video are here. Change what you like.",
    },
    loadedProduct: {
      one: "{n} photo of {name} and what you saved about it are here. Add your idea for this video if you have one.",
      other: "{n} photos of {name} and what you saved about it are here. Add your idea for this video if you have one.",
    },
    spokenIn: {
      "en-CA": "The new video will be spoken in English.",
      "fr-CA": "The new video will be spoken in French.",
      "zh-CN": "The new video will be spoken in Mandarin.",
    },
    scriptPaused: "Script writing is paused right now. It will come back on its own.",
    draftNeedsInput: "Add a product photo or write a few words first, so the AI knows what to write about.",
    draftNeedsUpload: "Your photos are still uploading. Try again when the first one is in.",
    draftFailed: "We couldn’t write it this time. Your own words are still here. Try again.",
    restored: "This is what you were working on.",
    startOver: "Start fresh",
    startedOver: "Cleared.",
    undo: "Undo",
    waitingOne: "A script is waiting: ",
    waitingMany: { one: "{n} script is waiting", other: "{n} scripts are waiting" },
    waitingOpen: "Continue · {title}",
    waitingGo: "Continue",
    kept: "That script is saved in your library for {days} days.",
    keptBack: "Go back to it",
    opening: "Opening your script…",
    filmed: "Your last video was started. You’ll find it in your library.",
    closed: "That script is no longer open. It was made into a video, discarded, or left too long.",
    openLibrary: "Library",
    writeFailed: "The script wasn’t written this time, and that didn’t use up a video. Try again.",
    writingCancelled: "Cancelled. Your photos and description are still here.",
    scriptNotFound: "We couldn’t find the script you started. That didn’t use up a video. Choose “Write the script” to try again.",
    scriptReady: "Your script is ready. The opening frames are being drawn.",
    redrawFailed: "Redrawing didn’t start. The frame you had is still here. Try again.",
    filmFailed: "Your video didn’t start. The script and frames are still here. Press the button again; you won’t get two videos.",
    discardTitle: "Change the description?",
    discardBody: "This script and its opening frames will be thrown away. Your photos and your words stay, and you haven’t used up a video.",
    discardConfirm: "Throw the script away",
    discardStay: "Keep the script",
    discarded: "The script is gone. Your photos and description are here to change.",
    discardFailed: "We couldn’t stop this one, so the script and frames are still here. Try again.",
    gone: "This script was closed somewhere else. Your photos and description are still here.",
  },
  "fr-CA": {
    title: "Nouvelle vidéo",
    machineTask: "Cette demande est enregistrée, mais la vidéo n’est pas encore lancée. Lisez le scénario, choisissez une image d’ouverture, puis créez la vidéo.",
    loadedFilm: {
      one: "{n}\u00a0photo, la description et les réglages de cette vidéo sont ici. Changez ce que vous voulez.",
      other: "{n}\u00a0photos, la description et les réglages de cette vidéo sont ici. Changez ce que vous voulez.",
    },
    loadedProduct: {
      one: "{n}\u00a0photo de {name} et sa description sont ici. Ajoutez votre idée pour cette vidéo si vous en avez une.",
      other: "{n}\u00a0photos de {name} et sa description sont ici. Ajoutez votre idée pour cette vidéo si vous en avez une.",
    },
    spokenIn: {
      "en-CA": "La narration de la nouvelle vidéo sera en anglais.",
      "fr-CA": "La narration de la nouvelle vidéo sera en français.",
      "zh-CN": "La narration de la nouvelle vidéo sera en mandarin.",
    },
    scriptPaused: "L’écriture des scénarios est en pause pour l’instant. Elle reviendra d’elle-même.",
    draftNeedsInput: "Ajoutez d’abord une photo du produit ou écrivez quelques mots, pour que l’IA sache de quoi parler.",
    draftNeedsUpload: "Vos photos sont encore en cours de téléversement. Réessayez dès que la première sera reçue.",
    draftFailed: "Impossible d’écrire le texte cette fois-ci. Vos mots sont toujours là. Réessayez.",
    restored: "Voici ce que vous aviez commencé.",
    startOver: "Repartir de zéro",
    startedOver: "Tout est effacé.",
    undo: "Annuler",
    waitingOne: "Un scénario vous attend\u00a0: ",
    waitingMany: { one: "{n}\u00a0scénario vous attend", other: "{n}\u00a0scénarios vous attendent" },
    waitingOpen: "Continuer · {title}",
    waitingGo: "Continuer",
    kept: "Ce scénario est gardé {days}\u00a0jours dans votre bibliothèque.",
    keptBack: "Y retourner",
    opening: "Ouverture de votre scénario…",
    filmed: "Votre dernière vidéo est lancée. Vous la trouverez dans votre bibliothèque.",
    closed: "Ce scénario n’est plus disponible\u00a0: il a servi à une vidéo, il a été abandonné ou il a attendu trop longtemps.",
    openLibrary: "Bibliothèque",
    writeFailed: "Le scénario n’a pas pu être écrit cette fois-ci. Ça ne compte pas dans vos vidéos du mois. Réessayez.",
    writingCancelled: "C’est annulé. Vos photos et votre description sont toujours là.",
    scriptNotFound: "Nous n’avons pas retrouvé votre scénario. Ça ne compte pas dans vos vidéos du mois. Choisissez «\u00a0Écrire le scénario\u00a0» pour réessayer.",
    scriptReady: "Votre scénario est prêt. Les images d’ouverture sont en cours de création.",
    redrawFailed: "La création de la nouvelle image n’a pas démarré. Celle que vous aviez est toujours là. Réessayez.",
    filmFailed: "Votre vidéo n’a pas été lancée. Le scénario et les images sont toujours là. Appuyez de nouveau sur le bouton\u00a0: une seule vidéo sera créée.",
    discardTitle: "Modifier la description?",
    discardBody: "Ce scénario et ses images d’ouverture seront supprimés. Vos photos et votre description restent, et ça ne compte pas dans vos vidéos du mois.",
    discardConfirm: "Supprimer le scénario",
    discardStay: "Garder le scénario",
    discarded: "Le scénario est supprimé. Vos photos et votre description sont là, prêtes à être modifiées.",
    discardFailed: "Impossible d’arrêter ce scénario; il est toujours là, avec ses images. Réessayez.",
    gone: "Ce scénario a été fermé ailleurs. Vos photos et votre description sont toujours là.",
  },
  "zh-CN": {
    title: "新建视频",
    machineTask: "这个任务已经存好，还没有开拍。看过脚本、挑好开场画面，再生成视频。",
    loadedFilm: { other: "那条视频的 {n} 张照片、描述和设置都带过来了，想改就改。" },
    loadedProduct: { other: "{name}的 {n} 张照片和存好的介绍都带过来了。这次想怎么拍，有想法就加上。" },
    spokenIn: { "en-CA": "新片的台词用英语。", "fr-CA": "新片的台词用法语。", "zh-CN": "新片的台词用普通话。" },
    scriptPaused: "现在写不了脚本，恢复后就能用，不用你动手。",
    draftNeedsInput: "先放一张商品照片，或者写几个字，AI 才知道写什么。",
    draftNeedsUpload: "照片还在上传，传好一张就能写了。",
    draftFailed: "这次没写出来，你原来的字都还在，可以再点一次。",
    restored: "这是你上次没做完的。",
    startOver: "重新开始",
    startedOver: "已清空。",
    undo: "撤销",
    waitingOne: "有一份脚本在等你：",
    waitingMany: { other: "有 {n} 份脚本在等你" },
    waitingOpen: "接着做 · {title}",
    waitingGo: "接着做",
    kept: "刚才那份脚本存在成品库里，留 {days} 天。",
    keptBack: "回去接着做",
    opening: "正在打开你的脚本…",
    filmed: "你上一条视频已经提交好了，在成品库里。",
    closed: "那份脚本已经不在了：可能已经做成视频、放弃了，或者放得太久。",
    openLibrary: "成品库",
    writeFailed: "这次没写成脚本，不算条数。再点一次就行。",
    writingCancelled: "已取消，照片和描述都留着。",
    scriptNotFound: "没找到刚才那份脚本，不算条数。再点一次「写脚本」就行。",
    scriptReady: "脚本写好了，开场画面正在画。",
    redrawFailed: "没能开始重画，原来的画面还在。再点一次就行。",
    filmFailed: "没能开始生成视频，画面和脚本都留着。再点一次就行，不会多做一条。",
    discardTitle: "改描述，重写脚本？",
    discardBody: "这份脚本和它的开场画面就不要了。照片和你写的字都留着，不算条数。",
    discardConfirm: "不要这份脚本",
    discardStay: "留着",
    discarded: "脚本已经不要了，照片和描述都在，可以改了。",
    discardFailed: "没能停下来，脚本和画面都还在。再点一次就行。",
    gone: "这份脚本在别处关掉了，照片和描述都还在。",
  },
};
