import type { Locale } from "./config";

/**
 * 接口错误码 → 给客户看的话，每种界面语言一份。
 *
 * 服务端只负责给出 code（必要时再给 reason 细分）；句子由界面按自己的语言说。
 * 每句都要回答三件事里用得上的：发生了什么、有没有扣额度、现在做什么。加新码 = 每种语言各加一行。
 */
const zhCN = {
  AUTH_REQUIRED: "你已经退出登录，重新登录再试。",
  FORBIDDEN: "你的账号不能做这一步。",
  DEMO_BLOCKED: "演示账号只能看，不能改。注册一个自己的账号就能用了。",
  VALIDATION_FAILED: "有内容没填全，或者格式不对。改好再试。",
  NOT_FOUND: "找不到这个内容了，刷新一下页面。",
  RESOURCE_NOT_FOUND: "找不到这个内容了，刷新一下页面。",
  INVALID_STATE: "状态刚刚变了，刷新页面看最新情况。",
  STATE_CHANGED: "状态刚刚变了，再试一次。",
  REQUEST_IN_PROGRESS: "这一次已经在处理了，不用再点。",
  IDEMPOTENCY_KEY_REQUIRED: "这一页过期了，刷新一下再试。",
  IDEMPOTENCY_CONFLICT: "这一页过期了，刷新一下再试。",
  RATE_LIMITED: "操作太频繁了，过一会儿再试。",
  SIGN_IN_THROTTLED: "输错太多次了。过 15 分钟再试，或者用「忘记密码」换个新密码再登录。",
  QUOTA_EXCEEDED: "这个月的条数用完了，下个月 1 日又有新的。",
  /// 重拍不占条数，但和新片一起算在这个总量里：页面上还写着「2 / 3」时撞到的是它
  FILMING_LIMIT_REACHED: "这个月新做和重拍的次数用完了，下个月 1 日又有新的。",
  QUOTA_CHECK_UNAVAILABLE: "暂时查不到你还剩几条，所以没有开始。过一会儿再试。",
  STORAGE_UNAVAILABLE: "现在存不了文件，过几分钟再试。",
  SERVICE_UNAVAILABLE: "这一步暂时用不了，不算条数。过一会儿再试。",
  UNAVAILABLE: "这一步暂时用不了，过一会儿再试。",
  INTERNAL_ERROR: "我们这边出了点问题，没有完成。再试一次；还不行就联系我们。",
  ASSET_MISSING: "有一张图片用不了了，换一张。",
  DIRECTOR_SCRIPT_FAILED: "AI 导演这次没写成脚本，不算条数。再试一次；还不行就过几分钟再来。",
  STORYBOARD_NOT_APPROVED: "先挑一张开场画面。",
  STORYBOARD_INCOMPLETE: "开场画面还没画好，等一下。",
  STORYBOARD_LIMIT_REACHED: "这个月能写的脚本用完了，下个月 1 日又有新的；着急就联系我们。",
  FRAME_FAILED: "这张画面没画成，可以重画一张。",
  LINE_TOO_LONG: "这句在这个镜头里说不完，写短一点。",
  LINE_TEXT_INVALID: "台词不能空着，也不能带双引号或换行。",
  STORYBOARD_CANCELLED: "这份脚本已经取消了，重新写一份。",
  STORYBOARD_IN_DISPATCH: "这份脚本已经拿去做视频了，不能再取消。到成品库看这条视频。",
  STORYBOARD_IN_BATCH: "这份脚本属于一批视频，不能单独取消。",
  TRIAL_DAILY_LIMIT: "我们每天给免费账号画的开场画面有个总数，今天的画完了。不是你账号的问题，也不算条数。照片和描述都留着，明天再来；着急就联系我们。",
  TRIAL_ACCOUNT_DAILY_LIMIT: "免费账号每天能画的开场画面有限，你今天的画完了，不算条数。明天再来；着急就联系我们。",
  FRAME_TIMED_OUT: "这张画得太久，我们停掉了。可以重画一张，不算条数。",
  FRAME_CHECKING: "这张的进度还在核对，不用操作，有结果会自己更新。",
  FRAME_REGENERATION_LIMIT:
    "这张已经重画 3 次了，再画多半也不会更好。换张更清楚的商品照片，或者把描述写具体些，重新写一份脚本。",
  BILLING_STATE_UNCONFIRMED: "这张没画成，也没法重画。另一张画好了就用它；没有就重新写一份脚本，不算条数。",
  SUBMISSION_ACK_UNKNOWN: "视频模型没有回音，不知道它有没有开始做，所以没有再交第二次。过几分钟到成品库打开这一条：那时它已经退给你，可以用同样的照片重新开始。",
  PROVIDER_ERROR: "这条视频没做成，不算条数。再试一次。",
  PROVIDER_TIMEOUT: "这条视频做得太久，我们停掉了，不算条数。再试一次。",
  QUALITY_BLOCKED: "描述还差一点内容，补上再提交就行。",
  EARLIER_ATTEMPT_UNCHECKED: "现在查不到上一次的结果，所以没有开始第二次，也不算条数。过几分钟再试。",
  RESTITCH_FAILED: "这次没改成，成片还是原来那样，不算条数。过几分钟再试。",
  STORYBOARD_ALREADY_USED: "这份脚本已经用过了，视频在成品库里。想再做一条，就重新写一份脚本。",
  DISPATCH_INTERRUPTED: "没交上去，视频没有开始做。等 20 分钟再点一次；要是用掉了 1 条，到那时也退给你了。",
  FILM_NOT_ACCEPTED: "这条视频没能开始做，不算条数。它已经在成品库里，过几分钟打开它就能再试。",
  SCRIPT_RESTART_NEEDED: "这条视频没能开始做，不算条数。重新写一份脚本；还不行就联系我们。",
  PERSON_REFERENCE_NOT_SUPPORTED: "现在只照着商品照片做，不收人像照片。去掉再试。",
  NO_PRODUCT_PHOTO: "先放至少一张商品照片。片子里的商品是照着你的照片做的。",
  DURATION_NOT_SUPPORTED: "现在只做 15 秒和 30 秒的视频，改一下时长。",
  STYLE_NOT_AVAILABLE: "这个风格已经下线，换一个，或者由 AI 导演定。",
  DESCRIPTION_TOO_SHORT: "再多写几个字：这是什么、好在哪里。",
  NETWORK_ERROR: "网络断了一下，检查网络再试。",
  UPLOAD_FAILED: "没传上去，检查一下网络再试。",
  UPLOAD_STALLED: "上传卡住了，一直没有进展。检查一下网络再试。",
  FILE_TOO_LARGE: "文件太大了，压小一点再传。",
  FILE_TYPE_NOT_SUPPORTED: "这种格式用不了，换 JPG、PNG 或 WebP。",
  FILE_DAMAGED: "这张照片打不开，可能存坏了。换一张，或者重新导出一次再传。",
  FILE_HEIC:
    "这是 iPhone 的 HEIC 照片，我们读不了。打开它截个图、传截图就行，或者导出成 JPG。在 Mac 上：用「预览」打开，文件 → 导出，格式选 JPEG。以后想直接拍成 JPG：设置 → 相机 → 格式 → 兼容性最佳。",
  UPLOAD_QUOTA_EXCEEDED: "这个月的上传空间用完了。可以先用已经传好的图；要再传，就联系我们。",
  REDO_NOT_AVAILABLE: "这条视频不能再重拍了，照样能看、能下载。想换个样子，就用同样的照片再做一条。",
  REDO_NOTE_TOO_LONG: "你写的要求太长，放不下了。写短一点再试。",
} as const;

export type CustomerErrorTextCode = keyof typeof zhCN;
type ErrorCopy = Record<CustomerErrorTextCode, string>;

const enUS: ErrorCopy = {
  AUTH_REQUIRED: "You’ve been signed out. Sign in, then try again.",
  FORBIDDEN: "This account can’t do that.",
  DEMO_BLOCKED: "The demo account is for looking around only. Create your own account to do this.",
  VALIDATION_FAILED: "Something is missing or not quite right. Check your entries and try again.",
  NOT_FOUND: "We can’t find that any more. Refresh the page.",
  RESOURCE_NOT_FOUND: "We can’t find that any more. Refresh the page.",
  INVALID_STATE: "This just changed. Refresh the page to see where it stands.",
  STATE_CHANGED: "This just changed. Try once more.",
  REQUEST_IN_PROGRESS: "We’re already working on this one. No need to press again.",
  IDEMPOTENCY_KEY_REQUIRED: "This page is out of date. Refresh it and try again.",
  IDEMPOTENCY_CONFLICT: "This page is out of date. Refresh it and try again.",
  RATE_LIMITED: "That’s a lot of requests in a short time. Wait a little and try again.",
  SIGN_IN_THROTTLED:
    "Too many tries. Wait 15 minutes, or use “Forgot password?” to set a new password.",
  QUOTA_EXCEEDED: "You’ve used all your videos for this month. You get new ones on the 1st.",
  FILMING_LIMIT_REACHED: "You’ve reached this month’s limit for new videos and remakes together. It starts over on the 1st.",
  QUOTA_CHECK_UNAVAILABLE: "We couldn’t check how many videos you have left, so nothing was started. Try again in a few minutes.",
  STORAGE_UNAVAILABLE: "We can’t save files right now. Try again in a few minutes.",
  SERVICE_UNAVAILABLE: "This isn’t available right now, and it didn’t use up a video. Try again later.",
  UNAVAILABLE: "This isn’t available right now. Try again later.",
  INTERNAL_ERROR: "Something went wrong on our side. Try again, and contact us if it keeps happening.",
  ASSET_MISSING: "One of your photos can’t be used any more. Replace it, then try again.",
  DIRECTOR_SCRIPT_FAILED:
    "The AI director couldn’t finish the script this time, and that didn’t use up a video. Try again, or give it a few minutes.",
  STORYBOARD_NOT_APPROVED: "Pick your opening frame first.",
  STORYBOARD_INCOMPLETE: "Your opening frame isn’t ready yet. Give it a moment.",
  STORYBOARD_LIMIT_REACHED: "You’ve used all your scripts for this month. You get new ones on the 1st; contact us if you need more now.",
  FRAME_FAILED: "This frame didn’t come out. You can redraw it.",
  LINE_TOO_LONG: "That line is too long to say in this shot. Try something shorter.",
  LINE_TEXT_INVALID: "A line can’t be empty, and it can’t contain double quotes or line breaks.",
  STORYBOARD_CANCELLED: "This script was cancelled. Start a new one.",
  STORYBOARD_IN_DISPATCH: "This script is already being made into a video, so it can’t be cancelled here. The video is in your library.",
  STORYBOARD_IN_BATCH: "This script belongs to a group of videos and can’t be cancelled on its own.",
  TRIAL_DAILY_LIMIT:
    "Free accounts share a daily limit for opening frames, and today’s is used up. This didn’t use up a video, and your photos and text stay on this device. Try again tomorrow, or contact us if it can’t wait.",
  TRIAL_ACCOUNT_DAILY_LIMIT:
    "You’ve used all the opening frames a free account gets in a day. This didn’t use up a video, and your photos and text stay on this device. Try again tomorrow, or contact us if it can’t wait.",
  FRAME_TIMED_OUT: "This frame took too long, so we stopped it. You can redraw it.",
  FRAME_CHECKING: "We’re still checking on this frame. The page will update.",
  FRAME_REGENERATION_LIMIT:
    "This frame has been redrawn 3 times, and one more rarely helps. Use a clearer photo or a more specific description, then start a new script.",
  BILLING_STATE_UNCONFIRMED:
    "This frame didn’t come out, and it can’t be redrawn. If the other one is ready, use that. If not, start a new script; that doesn’t use up a video.",
  SUBMISSION_ACK_UNKNOWN:
    "The video model didn’t answer, so we don’t know whether it started on your video. We haven’t sent it a second time. Open it in your library in a few minutes: by then it no longer counts toward your videos this month, and you can start again with the same photos.",
  PROVIDER_ERROR: "This video didn’t come out, and it won’t count toward your videos this month. Try again.",
  PROVIDER_TIMEOUT: "This video took too long, so we stopped it. It won’t count toward your videos this month. Try again.",
  QUALITY_BLOCKED: "Your description needs a little more detail. Add it, then try again.",
  EARLIER_ATTEMPT_UNCHECKED:
    "We can’t check your earlier attempt right now, so we haven’t started another one, and nothing was counted. Try again in a few minutes.",
  RESTITCH_FAILED: "That change didn’t go through. Your video is still the way it was, and you haven’t used up another one. Try again in a few minutes.",
  STORYBOARD_ALREADY_USED: "This script has already been used for a video. You’ll find it in your library. To make another one, start a new script.",
  DISPATCH_INTERRUPTED:
    "Your video didn’t start. Wait 20 minutes, then try again. If this attempt used up a video, you’ll have it back by then.",
  FILM_NOT_ACCEPTED:
    "Your video couldn’t be started, and it won’t count toward your videos this month. It’s in your library: open it in a few minutes to try again.",
  SCRIPT_RESTART_NEEDED: "Your video couldn’t be started, and it doesn’t count toward your videos this month. Start a new script, and contact us if it happens again.",
  PERSON_REFERENCE_NOT_SUPPORTED: "We work from product photos only for now. Remove the photo of the person and try again.",
  NO_PRODUCT_PHOTO: "Add at least one real photo of your product. The video is made from your photos.",
  DURATION_NOT_SUPPORTED: "Videos are 15 or 30 seconds for now. Pick one of those.",
  STYLE_NOT_AVAILABLE: "That style is no longer available. Pick another one, or let the AI director decide.",
  DESCRIPTION_TOO_SHORT: "Tell us a little more: what it is and what makes it good.",
  NETWORK_ERROR: "The connection dropped. Check your internet and try again.",
  UPLOAD_FAILED: "That didn’t upload. Check your internet and try again.",
  UPLOAD_STALLED: "The upload got stuck. Check your internet and try again.",
  FILE_TOO_LARGE: "That file is too big. Try a smaller version.",
  FILE_TYPE_NOT_SUPPORTED: "We can’t use that format. Choose a JPG, PNG or WebP photo.",
  FILE_DAMAGED: "We can’t open this photo. The file may be damaged. Choose another one, or export it again.",
  FILE_HEIC:
    "This is an iPhone HEIC photo, which we can’t read. Take a screenshot of it and upload that, or export it as JPG. On a Mac: open it in Preview, then File, Export, and choose JPEG. To take JPG photos from now on: Settings, Camera, Formats, Most Compatible.",
  UPLOAD_QUOTA_EXCEEDED: "You’ve used this month’s upload space. You can keep using the photos already here; contact us if you need more.",
  REDO_NOT_AVAILABLE:
    "This video can’t be remade, but you can still watch and download it. For a new version, make another one with the same photos.",
  REDO_NOTE_TOO_LONG: "What you wrote is too long to fit. Shorten it and try again.",
};

/// 魁北克法语：! ? ; 前面不空格，冒号前用不断行空格。上线前要请魁北克母语者过一遍
const frCA: ErrorCopy = {
  AUTH_REQUIRED: "Votre session est terminée. Connectez-vous de nouveau, puis réessayez.",
  FORBIDDEN: "Ce compte ne permet pas cette action.",
  VALIDATION_FAILED: "Il manque quelque chose, ou une information n’est pas valide. Vérifiez ce que vous avez entré, puis réessayez.",
  NOT_FOUND: "Ce contenu est introuvable. Actualisez la page.",
  RESOURCE_NOT_FOUND: "Ce contenu est introuvable. Actualisez la page.",
  INVALID_STATE: "Quelque chose vient de changer. Actualisez la page pour voir où en sont les choses.",
  STATE_CHANGED: "Quelque chose vient de changer. Réessayez.",
  REQUEST_IN_PROGRESS: "C’est déjà en cours. Pas besoin d’appuyer de nouveau.",
  IDEMPOTENCY_KEY_REQUIRED: "Cette page n’est plus à jour. Actualisez-la, puis réessayez.",
  IDEMPOTENCY_CONFLICT: "Cette page n’est plus à jour. Actualisez-la, puis réessayez.",
  RATE_LIMITED: "Ça fait beaucoup de demandes en peu de temps. Attendez un peu, puis réessayez.",
  QUOTA_EXCEEDED: "Vous avez utilisé toutes vos vidéos du mois. Vous en aurez de nouvelles le 1er\u00a0du mois prochain.",
  FILMING_LIMIT_REACHED: "Vous avez atteint la limite du mois, vidéos refaites comprises. Vous pourrez créer d’autres vidéos dès le 1er\u00a0du mois prochain.",
  QUOTA_CHECK_UNAVAILABLE: "Impossible de vérifier combien de vidéos il vous reste; rien n’a donc été lancé. Réessayez dans un instant.",
  STORAGE_UNAVAILABLE: "Nous ne pouvons pas enregistrer de fichiers pour l’instant. Réessayez dans quelques minutes.",
  SERVICE_UNAVAILABLE: "Ce n’est pas possible pour l’instant. Ça ne compte pas dans vos vidéos du mois. Réessayez plus tard.",
  UNAVAILABLE: "Ce n’est pas possible pour l’instant. Réessayez plus tard.",
  INTERNAL_ERROR: "Un problème est survenu de notre côté. Réessayez, et écrivez-nous si ça continue.",
  ASSET_MISSING: "Une de vos photos n’est plus utilisable. Remplacez-la.",
  DIRECTOR_SCRIPT_FAILED:
    "Le réalisateur IA n’a pas pu terminer le scénario cette fois-ci. Ça ne compte pas dans vos vidéos du mois. Réessayez; si ça continue, attendez quelques minutes.",
  STORYBOARD_NOT_APPROVED: "Choisissez d’abord votre image d’ouverture.",
  STORYBOARD_INCOMPLETE: "Votre image d’ouverture n’est pas encore prête. Patientez un instant.",
  STORYBOARD_LIMIT_REACHED:
    "Vous avez utilisé tous vos scénarios du mois. Vous pourrez en créer d’autres le 1er\u00a0du mois prochain; écrivez-nous s’il vous en faut plus d’ici là.",
  FRAME_FAILED: "Cette image n’a pas pu être créée. Vous pouvez la refaire.",
  LINE_TOO_LONG: "Cette réplique est trop longue pour ce plan. Essayez plus court.",
  NO_PRODUCT_PHOTO: "Ajoutez au moins une vraie photo de votre produit. La vidéo est créée à partir de vos photos.",
  DURATION_NOT_SUPPORTED: "Les vidéos durent 15 ou 30\u00a0secondes pour l’instant. Choisissez l’une des deux durées.",
  STYLE_NOT_AVAILABLE: "Ce style n’est plus offert. Choisissez-en un autre, ou laissez le réalisateur IA décider.",
  DESCRIPTION_TOO_SHORT: "Dites-en un peu plus\u00a0: ce que c’est, et pourquoi on l’achète.",
  NETWORK_ERROR: "La connexion a été interrompue. Vérifiez votre accès Internet, puis réessayez.",
  UPLOAD_FAILED: "Le fichier n’a pas été téléversé. Vérifiez votre accès Internet, puis réessayez.",
  UPLOAD_STALLED: "Le téléversement est bloqué. Vérifiez votre accès Internet, puis réessayez.",
  FILE_TOO_LARGE: "Ce fichier est trop volumineux. Essayez une version plus légère.",
  FILE_TYPE_NOT_SUPPORTED: "Ce format n’est pas pris en charge. Choisissez une photo JPG, PNG ou WebP.",
  FILE_DAMAGED: "Impossible d’ouvrir cette photo\u00a0: le fichier est peut-être endommagé. Choisissez-en une autre, ou exportez-la de nouveau.",
  DEMO_BLOCKED: "Le compte de démonstration permet seulement de regarder. Créez votre propre compte pour aller plus loin.",
  SIGN_IN_THROTTLED:
    "Trop d’essais. Attendez 15\u00a0minutes, ou choisissez un nouveau mot de passe avec «\u00a0Mot de passe oublié?\u00a0».",
  LINE_TEXT_INVALID: "Une réplique ne peut pas être vide ni contenir de guillemets droits ou de saut de ligne.",
  STORYBOARD_CANCELLED: "Ce scénario a été annulé. Commencez-en un nouveau.",
  STORYBOARD_IN_DISPATCH:
    "La vidéo est déjà en cours de création à partir de ce scénario; on ne peut donc plus l’annuler ici. Vous la trouverez dans votre bibliothèque.",
  STORYBOARD_IN_BATCH: "Ce scénario fait partie d’un groupe de vidéos et ne peut pas être annulé seul.",
  TRIAL_DAILY_LIMIT:
    "Les comptes gratuits se partagent un nombre limité d’images d’ouverture par jour, et il n’en reste plus aujourd’hui. Rien n’est compté, et vos photos et votre description sont toujours là. Revenez demain, ou écrivez-nous si c’est pressant.",
  TRIAL_ACCOUNT_DAILY_LIMIT:
    "Vous avez utilisé toutes les images d’ouverture offertes aujourd’hui avec un compte gratuit. Ça ne compte pas dans vos vidéos du mois. Réessayez demain, ou écrivez-nous si c’est pressant.",
  FRAME_TIMED_OUT:
    "Cette image prenait trop de temps; nous avons arrêté cet essai. Vous pouvez la refaire.",
  FRAME_CHECKING: "Nous vérifions encore où en est cette image. La page se mettra à jour.",
  FRAME_REGENERATION_LIMIT:
    "Cette image a déjà été refaite 3\u00a0fois, et un essai de plus aide rarement. Choisissez une photo plus nette ou précisez votre description, puis commencez un nouveau scénario.",
  BILLING_STATE_UNCONFIRMED:
    "Cette image n’a pas pu être créée et ne peut pas être refaite. Utilisez l’autre si elle est prête, ou commencez un nouveau scénario. Ça ne compte pas dans vos vidéos du mois.",
  SUBMISSION_ACK_UNKNOWN:
    "Nous n’avons pas eu la confirmation que votre vidéo a été lancée. Pour ne pas la créer deux fois, nous ne l’avons pas envoyée de nouveau. Dans quelques minutes, ouvrez-la dans votre bibliothèque\u00a0: elle ne comptera plus, et vous pourrez recommencer avec les mêmes photos.",
  PROVIDER_ERROR: "Cette vidéo n’a pas pu être créée. Elle ne comptera pas dans vos vidéos du mois. Réessayez.",
  PROVIDER_TIMEOUT: "Cette vidéo prenait trop de temps; nous avons arrêté cet essai. Elle ne comptera pas dans vos vidéos du mois. Réessayez.",
  QUALITY_BLOCKED: "Il manque quelques détails dans votre description. Ajoutez-les, puis envoyez-la de nouveau.",
  EARLIER_ATTEMPT_UNCHECKED:
    "Impossible de vérifier votre essai précédent pour l’instant; nous n’en avons donc pas lancé d’autre. Rien de plus n’est compté dans vos vidéos du mois. Réessayez dans quelques minutes.",
  RESTITCH_FAILED:
    "Ce changement n’a pas fonctionné. Votre vidéo est restée telle quelle, et ça ne compte pas dans vos vidéos du mois. Réessayez dans quelques minutes.",
  STORYBOARD_ALREADY_USED:
    "Ce scénario a déjà servi à une vidéo, que vous trouverez dans votre bibliothèque. Pour en faire une autre, commencez un nouveau scénario.",
  DISPATCH_INTERRUPTED:
    "Votre vidéo n’a pas été lancée. Attendez 20\u00a0minutes, puis réessayez. Si cet essai a compté dans vos vidéos du mois, il ne comptera plus à ce moment-là.",
  FILM_NOT_ACCEPTED:
    "Votre vidéo n’a pas pu être lancée; elle ne comptera pas dans vos vidéos du mois. Elle est dans votre bibliothèque\u00a0: ouvrez-la dans quelques minutes pour réessayer.",
  SCRIPT_RESTART_NEEDED:
    "Votre vidéo n’a pas pu être lancée; elle ne compte donc pas dans vos vidéos du mois. Commencez un nouveau scénario; écrivez-nous si ça se reproduit.",
  PERSON_REFERENCE_NOT_SUPPORTED:
    "Pour l’instant, nous travaillons seulement à partir de photos de produits. Retirez la photo de la personne, puis réessayez.",
  FILE_HEIC:
    "C’est une photo HEIC d’iPhone, que nous ne pouvons pas lire. Faites-en une capture d’écran et téléversez-la, ou exportez la photo en JPG. Sur un Mac\u00a0: ouvrez-la dans Aperçu, puis Fichier, Exporter, et choisissez JPEG. Pour photographier en JPG dorénavant\u00a0: Réglages, Appareil photo, Formats, Le plus compatible.",
  UPLOAD_QUOTA_EXCEEDED:
    "Vous avez utilisé tout votre espace de téléversement du mois. Vous pouvez continuer avec les photos déjà téléversées; écrivez-nous s’il vous en faut plus.",
  REDO_NOT_AVAILABLE:
    "Cette vidéo ne peut plus être refaite, mais vous pouvez toujours la regarder et la télécharger. Pour une nouvelle version, faites-en une autre avec les mêmes photos.",
  REDO_NOTE_TOO_LONG: "Votre texte est trop long. Raccourcissez-le, puis réessayez.",
};

export const CUSTOMER_ERROR_COPY: Record<Locale, ErrorCopy> = { "zh-CN": zhCN, "en-US": enUS, "fr-CA": frCA };
