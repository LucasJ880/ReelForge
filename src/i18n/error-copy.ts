import type { Locale } from "./config";

/**
 * 接口错误码 → 给客户看的话，每种界面语言一份。
 *
 * 服务端只负责给出 code（必要时再给 reason 细分）；句子由界面按自己的语言说。
 * 每句都要回答三件事里用得上的：发生了什么、有没有扣额度、现在做什么。加新码 = 每种语言各加一行。
 */
const zhCN = {
  AUTH_REQUIRED: "登录已失效，请重新登录后再试。",
  FORBIDDEN: "当前账号不能做这个操作。",
  DEMO_BLOCKED: "演示账号只能看，不能改。注册一个自己的账号就能用了。",
  VALIDATION_FAILED: "有内容不完整或格式不对，请检查后再试。",
  NOT_FOUND: "找不到这个内容了，请刷新页面。",
  RESOURCE_NOT_FOUND: "找不到这个内容了，请刷新页面。",
  INVALID_STATE: "状态刚刚变了，请刷新页面看最新情况。",
  STATE_CHANGED: "状态刚刚变了，请再试一次。",
  REQUEST_IN_PROGRESS: "这一次已经在处理了，不用再点。",
  IDEMPOTENCY_KEY_REQUIRED: "页面状态过期了，请刷新后再试。",
  IDEMPOTENCY_CONFLICT: "这次提交和刚才那次不一样，请刷新后再试。",
  RATE_LIMITED: "操作太频繁了，请过一会儿再试。",
  SIGN_IN_THROTTLED: "输错太多次了。请过 15 分钟再试，或者用「忘记密码」换个新密码再登录。",
  QUOTA_EXCEEDED: "这个月的视频条数用完了。",
  /// 重拍不占条数，但和新片一起算在这个总量里：页面上还写着「2 / 3」时撞到的是它
  FILMING_LIMIT_REACHED: "这个月能拍的总量用完了（重拍也算在里面），下个月自动恢复。",
  QUOTA_CHECK_UNAVAILABLE: "暂时查不到剩余条数，没有扣额度，请稍后再试。",
  STORAGE_UNAVAILABLE: "文件存储暂时不可用，请稍后再试。",
  SERVICE_UNAVAILABLE: "这一步暂时用不了，没有扣额度，请过一会儿再试。",
  UNAVAILABLE: "这一步暂时用不了，请过一会儿再试。",
  INTERNAL_ERROR: "这边出了点问题，没有完成。请再试一次；还不行就联系我们。",
  ASSET_MISSING: "有一张图片用不了了，请换一张。",
  DIRECTOR_SCRIPT_FAILED: "AI 导演这次没写成脚本，没有扣额度。请再试一次；连续不行就过几分钟再来。",
  STORYBOARD_NOT_APPROVED: "请先选定开场画面。",
  STORYBOARD_INCOMPLETE: "开场画面还没画好，请等一下。",
  STORYBOARD_LIMIT_REACHED: "这个月能写的脚本次数用完了，下个月自动恢复；急用请联系我们。",
  FRAME_FAILED: "这张画面没画成，可以重画一张。",
  LINE_TOO_LONG: "这句在这个镜头里说不完，请短一点。",
  LINE_TEXT_INVALID: "台词不能空着，也不能带双引号或换行。",
  STORYBOARD_CANCELLED: "这一轮已经取消了，请重新开始一轮。",
  STORYBOARD_IN_DISPATCH: "这一轮已经交去出片，不能再取消脚本了。请到成品库看这条片。",
  STORYBOARD_IN_BATCH: "这份脚本属于一批视频，不能单独取消。",
  TRIAL_DAILY_LIMIT: "试用账号今天合用的名额用完了，不算你的条数。请明天再试；急用请联系我们。",
  TRIAL_ACCOUNT_DAILY_LIMIT: "试用账号每天能画的开场画面有限，你今天的用完了，不算你的条数。请明天再试；急用请联系我们。",
  FRAME_TIMED_OUT: "这张画得太久，我们停掉了，没有扣额度。可以重画一张。",
  FRAME_CHECKING: "这张的进度还在核对，不用操作，有结果会自己更新。",
  FRAME_REGENERATION_LIMIT:
    "这张已经重画 3 次了，再画多半也不会更好。换张更清楚的商品照片，或者把描述写具体些，再开新的一轮。",
  BILLING_STATE_UNCONFIRMED: "这张没画成，也不能单独重画。请用另一张，或者重新开始一轮；没有扣额度。",
  SUBMISSION_ACK_UNKNOWN: "视频模型没有回音，不知道这条片有没有开始做，所以没有再交第二次。它在成品库里，几分钟内额度会自动退回。",
  PROVIDER_ERROR: "这条片没做成，额度会退回。请再试一次。",
  PROVIDER_TIMEOUT: "这条片做得太久，我们停掉了，额度会退回。请再试一次。",
  QUALITY_BLOCKED: "描述还差一点内容，补上再提交就行。",
  EARLIER_ATTEMPT_UNCHECKED: "现在查不到上一次的结果，所以没有开始第二次，也没有扣额度。请过几分钟再试。",
  RESTITCH_FAILED: "这次没改成，成片保持原样，没有扣额度。请过几分钟再试。",
  STORYBOARD_ALREADY_USED: "这份脚本已经拿去出片了，请到成品库看那条片。想再做一条，就重新写一份脚本。",
  DISPATCH_INTERRUPTED: "这次没有提交成功，片子没有开始做。扣过的额度 20 分钟内会自动退回，到时再点一次就行。",
  FILM_NOT_ACCEPTED: "这条片没能开始做，额度会自动退回。它已经在成品库里，过几分钟打开它就能重试。",
  SCRIPT_RESTART_NEEDED: "这条片没能开始做，没有扣额度。请重新写一份脚本再试；还不行就联系我们。",
  PERSON_REFERENCE_NOT_SUPPORTED: "现在只照着商品照片拍，不收真人参考照。请去掉后再试。",
  NO_PRODUCT_PHOTO: "请先放至少一张商品实拍图。片子里的商品是照着你的图拍的。",
  DURATION_NOT_SUPPORTED: "现在只做 15 秒和 30 秒的片，请改一下时长。",
  STYLE_NOT_AVAILABLE: "这个风格已经下线，请换一个，或者用「自动匹配」。",
  DESCRIPTION_TOO_SHORT: "再多写几个字：这是什么、好在哪里。",
  NETWORK_ERROR: "网络断了一下，请检查后再试。",
  UPLOAD_FAILED: "没传上去，请检查网络后再试。",
  UPLOAD_STALLED: "上传卡住了，一直没有进展。请检查网络后再试。",
  FILE_TOO_LARGE: "文件太大了，请压缩后再传。",
  FILE_TYPE_NOT_SUPPORTED: "这种格式用不了，请换 JPG、PNG 或 WebP。",
  FILE_DAMAGED: "这张照片打不开，可能存坏了。请换一张，或者重新导出一次再传。",
  FILE_HEIC:
    "这是 iPhone 的 HEIC 照片，我们读不了。打开它截个图、传截图就行，或者导出成 JPG。以后想直接拍成 JPG：设置 → 相机 → 格式 → 兼容性最佳。",
  UPLOAD_QUOTA_EXCEEDED: "这个月的上传空间用完了。可以先用已经传好的图；要再传请联系我们。",
  REDO_NOT_AVAILABLE: "这条片不能再重拍了，照常可以看和下载。想换效果，请用同样的素材再做一条。",
  REDO_NOTE_TOO_LONG: "你写的要求太长，放不下了。请写短一点再试。",
} as const;

export type CustomerErrorTextCode = keyof typeof zhCN;
type ErrorCopy = Record<CustomerErrorTextCode, string>;

const enUS: ErrorCopy = {
  AUTH_REQUIRED: "You've been signed out. Sign in again and retry.",
  FORBIDDEN: "This account can't do that.",
  DEMO_BLOCKED: "The demo account is for looking around only. Create your own account to do this.",
  VALIDATION_FAILED: "Something is missing or not quite right. Check your entries and try again.",
  NOT_FOUND: "We can't find that any more. Refresh the page.",
  RESOURCE_NOT_FOUND: "We can't find that any more. Refresh the page.",
  INVALID_STATE: "This just changed. Refresh the page to see where it stands.",
  STATE_CHANGED: "This just changed. Try once more.",
  REQUEST_IN_PROGRESS: "We're already working on this one. No need to press again.",
  IDEMPOTENCY_KEY_REQUIRED: "This page is out of date. Refresh it and try again.",
  IDEMPOTENCY_CONFLICT: "This doesn't match your last request. Refresh the page and try again.",
  RATE_LIMITED: "That's a lot of requests in a short time. Please wait a little and try again.",
  SIGN_IN_THROTTLED:
    "Too many tries. Wait 15 minutes, or use “Forgot password?” to set a new password.",
  QUOTA_EXCEEDED: "You've used all your videos for this month.",
  FILMING_LIMIT_REACHED: "You've reached this month's limit on making videos, remakes included. It resets next month.",
  QUOTA_CHECK_UNAVAILABLE: "We couldn't check how many videos you have left, so nothing was started. Try again shortly.",
  STORAGE_UNAVAILABLE: "File storage is unavailable right now. Try again shortly.",
  SERVICE_UNAVAILABLE: "This isn't available right now. Nothing was counted toward your monthly videos. Please try again later.",
  UNAVAILABLE: "This isn't available right now. Please try again later.",
  INTERNAL_ERROR: "Something went wrong on our side. Try again, and contact us if it keeps happening.",
  ASSET_MISSING: "One of your photos can't be used any more. Please replace it.",
  DIRECTOR_SCRIPT_FAILED:
    "The AI director couldn't finish the script this time. It doesn't count toward your monthly videos. Please try again; if it keeps happening, wait a few minutes.",
  STORYBOARD_NOT_APPROVED: "Pick your opening frame first.",
  STORYBOARD_INCOMPLETE: "Your opening frame isn't ready yet. Give it a moment.",
  STORYBOARD_LIMIT_REACHED: "You've used all your scripts for this month. They reset next month; contact us if you need more now.",
  FRAME_FAILED: "This frame didn't come out. You can redraw it.",
  LINE_TOO_LONG: "That line is too long to say in this shot. Try something shorter.",
  LINE_TEXT_INVALID: "A line can't be empty, and it can't contain double quotes or line breaks.",
  STORYBOARD_CANCELLED: "This script was cancelled. Please start a new one.",
  STORYBOARD_IN_DISPATCH: "This script is already being made into a video, so it can't be cancelled here. The video is in your library.",
  STORYBOARD_IN_BATCH: "This script belongs to a group of videos and can't be cancelled on its own.",
  TRIAL_DAILY_LIMIT:
    "Trial accounts have reached their shared limit for today. This doesn't count toward your monthly videos. Try again tomorrow, or contact us if you need it sooner.",
  TRIAL_ACCOUNT_DAILY_LIMIT:
    "You've used today's opening frames for a trial account. This doesn't count toward your monthly videos. Try again tomorrow, or contact us if you need it sooner.",
  FRAME_TIMED_OUT: "This frame took too long, so we stopped it. It doesn't count toward your monthly videos. You can redraw it.",
  FRAME_CHECKING: "We're still checking on this frame. Nothing to do; it updates by itself.",
  FRAME_REGENERATION_LIMIT:
    "This frame has been redrawn 3 times, and one more rarely helps. Use a clearer photo or a more specific description, then start a new script.",
  BILLING_STATE_UNCONFIRMED:
    "This frame didn't come out and can't be redrawn on its own. Use the other one, or start a new script. It doesn't count toward your monthly videos.",
  SUBMISSION_ACK_UNKNOWN:
    "The video model didn't answer, so we can't tell whether this video was started, and we haven't sent it a second time. It's in your library. Within a few minutes it stops counting toward your monthly videos.",
  PROVIDER_ERROR: "This video didn't come out. It won't count toward your monthly videos. Please try again.",
  PROVIDER_TIMEOUT: "This video took too long, so we stopped it. It won't count toward your monthly videos. Please try again.",
  QUALITY_BLOCKED: "Your description needs a little more detail. Add it and submit again.",
  EARLIER_ATTEMPT_UNCHECKED:
    "We can't check your earlier attempt right now, so we haven't started another one. This try doesn't count toward your monthly videos. Try again in a few minutes.",
  RESTITCH_FAILED: "That change didn't go through. Your video is still the way it was, and this doesn't count toward your monthly videos. Try again in a few minutes.",
  STORYBOARD_ALREADY_USED: "This script has already been used for a video. You'll find it in your library. To make another one, start a new script.",
  DISPATCH_INTERRUPTED:
    "Your video wasn't started. If it was already counted toward your monthly videos, that is undone by itself within 20 minutes; then press the button once more.",
  FILM_NOT_ACCEPTED:
    "Your video couldn't be started, so it won't count toward your monthly videos. It's in your library: open it in a few minutes to try again.",
  SCRIPT_RESTART_NEEDED: "Your video couldn't be started, so it doesn't count toward your monthly videos. Please start a new script; contact us if it happens again.",
  PERSON_REFERENCE_NOT_SUPPORTED: "We work from product photos only for now. Remove the photo of the person and try again.",
  NO_PRODUCT_PHOTO: "Add at least one real photo of your product. The video copies the product from your photo.",
  DURATION_NOT_SUPPORTED: "Videos are 15 or 30 seconds for now. Please pick one of those.",
  STYLE_NOT_AVAILABLE: "That style is no longer available. Pick another one, or let us match it for you.",
  DESCRIPTION_TOO_SHORT: "Tell us a little more: what it is and what makes it good.",
  NETWORK_ERROR: "The connection dropped. Check your internet and try again.",
  UPLOAD_FAILED: "That didn't upload. Check your internet and try again.",
  UPLOAD_STALLED: "The upload got stuck. Check your internet and try again.",
  FILE_TOO_LARGE: "That file is too big. Try a smaller version.",
  FILE_TYPE_NOT_SUPPORTED: "We can't use that format. Choose a JPG, PNG or WebP photo.",
  FILE_DAMAGED: "We can't open this photo. The file may be damaged. Choose another one, or export it again.",
  FILE_HEIC:
    "This is an iPhone HEIC photo, which we can't read. Take a screenshot of it and upload that, or export it as JPG. To take JPG photos from now on: Settings, Camera, Formats, Most Compatible.",
  UPLOAD_QUOTA_EXCEEDED: "You've used this month's upload space. You can go on with the photos already here; contact us if you need more.",
  REDO_NOT_AVAILABLE:
    "This video can't be remade, but you can still watch and download it. For a new version, make another one with the same photos.",
  REDO_NOTE_TOO_LONG: "What you wrote is too long to fit. Shorten it and try again.",
};

/// 魁北克法语：! ? ; 前面不空格，冒号前用不断行空格。上线前要请魁北克母语者过一遍
const frCA: ErrorCopy = {
  AUTH_REQUIRED: "Votre session est terminée. Connectez-vous de nouveau, puis réessayez.",
  FORBIDDEN: "Ce compte ne permet pas cette action.",
  VALIDATION_FAILED: "Il manque quelque chose, ou une information n'est pas valide. Vérifiez ce que vous avez entré, puis réessayez.",
  NOT_FOUND: "Ce contenu est introuvable. Actualisez la page.",
  RESOURCE_NOT_FOUND: "Ce contenu est introuvable. Actualisez la page.",
  INVALID_STATE: "Quelque chose vient de changer. Actualisez la page pour voir où en sont les choses.",
  STATE_CHANGED: "Quelque chose vient de changer. Réessayez.",
  REQUEST_IN_PROGRESS: "C'est déjà en cours. Pas besoin d'appuyer de nouveau.",
  IDEMPOTENCY_KEY_REQUIRED: "Cette page n'est plus à jour. Actualisez-la, puis réessayez.",
  IDEMPOTENCY_CONFLICT: "Cette demande ne correspond pas à la précédente. Actualisez la page, puis réessayez.",
  RATE_LIMITED: "Ça fait beaucoup de demandes en peu de temps. Attendez un peu, puis réessayez.",
  QUOTA_EXCEEDED: "Vous avez utilisé toutes vos vidéos du mois.",
  FILMING_LIMIT_REACHED: "Vous avez atteint la limite de création du mois; les vidéos refaites comptent aussi. Elle repart à zéro le mois prochain.",
  QUOTA_CHECK_UNAVAILABLE: "Impossible de vérifier combien de vidéos il vous reste; rien n'a donc été lancé. Réessayez dans un instant.",
  STORAGE_UNAVAILABLE: "Le stockage de fichiers n'est pas disponible pour l'instant. Réessayez dans un moment.",
  SERVICE_UNAVAILABLE: "Ce n'est pas possible pour l'instant. Ça ne compte pas dans vos vidéos du mois. Réessayez plus tard.",
  UNAVAILABLE: "Ce n'est pas possible pour l'instant. Réessayez plus tard.",
  INTERNAL_ERROR: "Un problème est survenu de notre côté. Réessayez, et écrivez-nous si ça continue.",
  ASSET_MISSING: "Une de vos photos n'est plus utilisable. Remplacez-la.",
  DIRECTOR_SCRIPT_FAILED:
    "Le réalisateur IA n'a pas pu terminer le scénario cette fois-ci. Ça ne compte pas dans vos vidéos du mois. Réessayez; si ça continue, attendez quelques minutes.",
  STORYBOARD_NOT_APPROVED: "Choisissez d'abord votre image d'ouverture.",
  STORYBOARD_INCOMPLETE: "Votre image d'ouverture n'est pas encore prête. Patientez un instant.",
  STORYBOARD_LIMIT_REACHED:
    "Vous avez utilisé tous vos scénarios du mois. Le compte repart à zéro le mois prochain; écrivez-nous s'il vous en faut plus d'ici là.",
  FRAME_FAILED: "Cette image n'a pas pu être créée. Vous pouvez la refaire.",
  LINE_TOO_LONG: "Cette réplique est trop longue pour ce plan. Essayez plus court.",
  NO_PRODUCT_PHOTO: "Ajoutez au moins une vraie photo de votre produit. La vidéo reproduit le produit à partir de votre photo.",
  DURATION_NOT_SUPPORTED: "Les vidéos durent 15 ou 30\u00a0secondes pour l'instant. Choisissez l'une des deux durées.",
  STYLE_NOT_AVAILABLE: "Ce style n'est plus offert. Choisissez-en un autre ou laissez-nous trouver le bon.",
  DESCRIPTION_TOO_SHORT: "Dites-en un peu plus\u00a0: ce que c'est et ce qui fait sa force.",
  NETWORK_ERROR: "La connexion a été interrompue. Vérifiez votre accès Internet, puis réessayez.",
  UPLOAD_FAILED: "Le fichier n'a pas été téléversé. Vérifiez votre accès Internet, puis réessayez.",
  UPLOAD_STALLED: "Le téléversement est bloqué. Vérifiez votre accès Internet, puis réessayez.",
  FILE_TOO_LARGE: "Ce fichier est trop volumineux. Essayez une version plus légère.",
  FILE_TYPE_NOT_SUPPORTED: "Ce format n'est pas pris en charge. Choisissez une photo JPG, PNG ou WebP.",
  FILE_DAMAGED: "Impossible d'ouvrir cette photo\u00a0: le fichier est peut-être endommagé. Choisissez-en une autre, ou exportez-la de nouveau.",
  DEMO_BLOCKED: "Le compte de démonstration permet seulement de regarder. Créez votre propre compte pour aller plus loin.",
  SIGN_IN_THROTTLED:
    "Trop d'essais. Attendez 15\u00a0minutes, ou choisissez un nouveau mot de passe avec «\u00a0Mot de passe oublié?\u00a0».",
  LINE_TEXT_INVALID: "Une réplique ne peut pas être vide ni contenir de guillemets droits ou de saut de ligne.",
  STORYBOARD_CANCELLED: "Ce scénario a été annulé. Commencez-en un nouveau.",
  STORYBOARD_IN_DISPATCH:
    "La vidéo est déjà en cours de création à partir de ce scénario; on ne peut donc plus l'annuler ici. Vous la trouverez dans votre bibliothèque.",
  STORYBOARD_IN_BATCH: "Ce scénario fait partie d'un groupe de vidéos et ne peut pas être annulé seul.",
  TRIAL_DAILY_LIMIT:
    "Les comptes d'essai ont atteint leur limite commune pour aujourd'hui. Ça ne compte pas dans vos vidéos du mois. Réessayez demain, ou écrivez-nous si c'est pressant.",
  TRIAL_ACCOUNT_DAILY_LIMIT:
    "Vous avez utilisé toutes les images d'ouverture offertes aujourd'hui avec un compte d'essai. Ça ne compte pas dans vos vidéos du mois. Réessayez demain, ou écrivez-nous si c'est pressant.",
  FRAME_TIMED_OUT:
    "Cette image prenait trop de temps; nous avons arrêté cet essai. Ça ne compte pas dans vos vidéos du mois. Vous pouvez la refaire.",
  FRAME_CHECKING: "Nous vérifions encore où en est cette image. Rien à faire\u00a0: la page se met à jour toute seule.",
  FRAME_REGENERATION_LIMIT:
    "Cette image a déjà été refaite 3\u00a0fois, et un essai de plus aide rarement. Prenez une photo plus nette ou une description plus précise, puis commencez un nouveau scénario.",
  BILLING_STATE_UNCONFIRMED:
    "Cette image n'a pas pu être créée et ne peut pas être refaite seule. Prenez l'autre, ou commencez un nouveau scénario. Ça ne compte pas dans vos vidéos du mois.",
  SUBMISSION_ACK_UNKNOWN:
    "Le modèle vidéo n'a pas répondu. Nous ne savons pas si cette vidéo a été lancée, et nous ne l'avons pas envoyée une deuxième fois. Elle est dans votre bibliothèque; d'ici quelques minutes, elle ne comptera plus dans vos vidéos du mois.",
  PROVIDER_ERROR: "Cette vidéo n'a pas pu être créée. Elle ne comptera pas dans vos vidéos du mois. Réessayez.",
  PROVIDER_TIMEOUT: "Cette vidéo prenait trop de temps; nous avons arrêté cet essai. Elle ne comptera pas dans vos vidéos du mois. Réessayez.",
  QUALITY_BLOCKED: "Il manque quelques détails dans votre description. Ajoutez-les, puis envoyez-la de nouveau.",
  EARLIER_ATTEMPT_UNCHECKED:
    "Impossible de vérifier votre essai précédent pour l'instant; nous n'en avons donc pas lancé un autre. Ce nouvel essai ne compte pas dans vos vidéos du mois. Réessayez dans quelques minutes.",
  RESTITCH_FAILED:
    "Ce changement n'a pas fonctionné. Votre vidéo est restée telle quelle, et ça ne compte pas dans vos vidéos du mois. Réessayez dans quelques minutes.",
  STORYBOARD_ALREADY_USED:
    "Ce scénario a déjà servi à une vidéo, que vous trouverez dans votre bibliothèque. Pour en faire une autre, commencez un nouveau scénario.",
  DISPATCH_INTERRUPTED:
    "Votre vidéo n'a pas été lancée. Si elle a déjà été comptée dans vos vidéos du mois, ce sera corrigé automatiquement d'ici 20\u00a0minutes; appuyez alors de nouveau sur le bouton.",
  FILM_NOT_ACCEPTED:
    "Votre vidéo n'a pas pu être lancée; elle ne comptera pas dans vos vidéos du mois. Elle est dans votre bibliothèque\u00a0: ouvrez-la dans quelques minutes pour réessayer.",
  SCRIPT_RESTART_NEEDED:
    "Votre vidéo n'a pas pu être lancée; elle ne compte donc pas dans vos vidéos du mois. Commencez un nouveau scénario; écrivez-nous si ça se reproduit.",
  PERSON_REFERENCE_NOT_SUPPORTED:
    "Pour l'instant, nous travaillons seulement à partir de photos de produits. Retirez la photo de la personne, puis réessayez.",
  FILE_HEIC:
    "C'est une photo HEIC d'iPhone, que nous ne pouvons pas lire. Faites-en une capture d'écran et téléversez-la, ou exportez la photo en JPG. Pour photographier en JPG dorénavant\u00a0: Réglages, Appareil photo, Formats, Le plus compatible.",
  UPLOAD_QUOTA_EXCEEDED:
    "Vous avez utilisé tout votre espace de téléversement du mois. Vous pouvez continuer avec les photos déjà téléversées; écrivez-nous s'il vous en faut plus.",
  REDO_NOT_AVAILABLE:
    "Cette vidéo ne peut plus être refaite, mais vous pouvez toujours la regarder et la télécharger. Pour une nouvelle version, faites-en une autre avec les mêmes photos.",
  REDO_NOTE_TOO_LONG: "Votre texte est trop long. Raccourcissez-le, puis réessayez.",
};

export const CUSTOMER_ERROR_COPY: Record<Locale, ErrorCopy> = { "zh-CN": zhCN, "en-US": enUS, "fr-CA": frCA };
