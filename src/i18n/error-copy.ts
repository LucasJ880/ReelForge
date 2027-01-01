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
  VALIDATION_FAILED: "有内容不完整或格式不对，请检查后再试。",
  NOT_FOUND: "找不到这个内容了，请刷新页面。",
  RESOURCE_NOT_FOUND: "找不到这个内容了，请刷新页面。",
  INVALID_STATE: "状态刚刚变了，请刷新页面看最新情况。",
  STATE_CHANGED: "状态刚刚变了，请再试一次。",
  REQUEST_IN_PROGRESS: "这一次已经在处理了，不用再点。",
  IDEMPOTENCY_KEY_REQUIRED: "页面状态过期了，请刷新后再试。",
  IDEMPOTENCY_CONFLICT: "这次提交和刚才那次不一样，请刷新后再试。",
  RATE_LIMITED: "操作太频繁了，请过一会儿再试。",
  QUOTA_EXCEEDED: "这个月的视频条数用完了。",
  QUOTA_CHECK_UNAVAILABLE: "暂时查不到剩余条数，没有扣额度，请稍后再试。",
  STORAGE_UNAVAILABLE: "文件存储暂时不可用，请稍后再试。",
  SERVICE_UNAVAILABLE: "服务暂时繁忙，没有扣额度，请过几分钟再试。",
  UNAVAILABLE: "服务暂时繁忙，请过几分钟再试。",
  INTERNAL_ERROR: "这边出了点问题，没有完成。请再试一次；还不行就联系我们。",
  ASSET_MISSING: "有一张图片用不了了，请换一张。",
  DIRECTOR_SCRIPT_FAILED: "AI 导演这次没写成脚本，没有扣额度。请再试一次；连续不行就过几分钟再来。",
  STORYBOARD_NOT_APPROVED: "请先选定开场画面。",
  STORYBOARD_INCOMPLETE: "开场画面还没画好，请等一下。",
  STORYBOARD_LIMIT_REACHED: "这个月能写的脚本次数用完了，下个月自动恢复；急用请联系我们。",
  FRAME_FAILED: "这张画面没画成，可以重画一张。",
  LINE_TOO_LONG: "这句在这个镜头里说不完，请短一点。",
  NO_PRODUCT_PHOTO: "请先放至少一张商品实拍图。片子里的商品是照着你的图拍的。",
  DURATION_NOT_SUPPORTED: "现在只做 15 秒和 30 秒的片，请改一下时长。",
  STYLE_NOT_AVAILABLE: "这个风格已经下线，请换一个，或者用「自动匹配」。",
  DESCRIPTION_TOO_SHORT: "再多写几个字：这是什么、好在哪里。",
  NETWORK_ERROR: "网络断了一下，请检查后再试。",
  UPLOAD_FAILED: "没传上去，请检查网络后再试。",
  UPLOAD_STALLED: "上传卡住了，一直没有进展。请检查网络后再试。",
  FILE_TOO_LARGE: "文件太大了，请压缩后再传。",
  FILE_TYPE_NOT_SUPPORTED: "这种格式用不了，请换 JPG、PNG 或 WebP。",
} as const;

export type CustomerErrorTextCode = keyof typeof zhCN;
type ErrorCopy = Record<CustomerErrorTextCode, string>;

const enUS: ErrorCopy = {
  AUTH_REQUIRED: "You've been signed out. Sign in again and retry.",
  FORBIDDEN: "This account can't do that.",
  VALIDATION_FAILED: "Something is missing or not quite right. Check your entries and try again.",
  NOT_FOUND: "We can't find that any more. Refresh the page.",
  RESOURCE_NOT_FOUND: "We can't find that any more. Refresh the page.",
  INVALID_STATE: "This just changed. Refresh the page to see where it stands.",
  STATE_CHANGED: "This just changed. Try once more.",
  REQUEST_IN_PROGRESS: "We're already working on this one. No need to press again.",
  IDEMPOTENCY_KEY_REQUIRED: "This page is out of date. Refresh it and try again.",
  IDEMPOTENCY_CONFLICT: "This doesn't match your last request. Refresh the page and try again.",
  RATE_LIMITED: "That's a lot of requests in a short time. Please wait a little and try again.",
  QUOTA_EXCEEDED: "You've used all your videos for this month.",
  QUOTA_CHECK_UNAVAILABLE: "We couldn't check how many videos you have left. Nothing was used. Try again shortly.",
  STORAGE_UNAVAILABLE: "File storage is unavailable right now. Try again shortly.",
  SERVICE_UNAVAILABLE: "We're very busy right now. Nothing was used. Try again in a few minutes.",
  UNAVAILABLE: "We're very busy right now. Try again in a few minutes.",
  INTERNAL_ERROR: "Something went wrong on our side. Try again, and contact us if it keeps happening.",
  ASSET_MISSING: "One of your photos can't be used any more. Please replace it.",
  DIRECTOR_SCRIPT_FAILED:
    "The AI director couldn't finish the script this time. Nothing was used. Please try again; if it keeps happening, wait a few minutes.",
  STORYBOARD_NOT_APPROVED: "Pick your opening frame first.",
  STORYBOARD_INCOMPLETE: "Your opening frame isn't ready yet. Give it a moment.",
  STORYBOARD_LIMIT_REACHED: "You've used all your scripts for this month. They reset next month; contact us if you need more now.",
  FRAME_FAILED: "This frame didn't come out. You can redraw it.",
  LINE_TOO_LONG: "That line is too long to say in this shot. Try something shorter.",
  NO_PRODUCT_PHOTO: "Add at least one real photo of your product. The film copies the product from your photo.",
  DURATION_NOT_SUPPORTED: "Films are 15 or 30 seconds for now. Please pick one of those.",
  STYLE_NOT_AVAILABLE: "That style is no longer available. Pick another one, or let us match it for you.",
  DESCRIPTION_TOO_SHORT: "Tell us a little more: what it is and what makes it good.",
  NETWORK_ERROR: "The connection dropped. Check your internet and try again.",
  UPLOAD_FAILED: "That didn't upload. Check your internet and try again.",
  UPLOAD_STALLED: "The upload got stuck. Check your internet and try again.",
  FILE_TOO_LARGE: "That file is too big. Try a smaller version.",
  FILE_TYPE_NOT_SUPPORTED: "We can't use that format. Choose a JPG, PNG or WebP photo.",
};

/// 魁北克法语：! ? ; 前面不空格，冒号前用不断行空格。上线前要请魁北克母语者过一遍
const frCA: ErrorCopy = {
  AUTH_REQUIRED: "Votre session est terminée. Connectez-vous de nouveau, puis réessayez.",
  FORBIDDEN: "Ce compte ne permet pas de faire ça.",
  VALIDATION_FAILED: "Il manque quelque chose ou une information n'est pas valide. Vérifiez vos entrées, puis réessayez.",
  NOT_FOUND: "Ce contenu est introuvable. Actualisez la page.",
  RESOURCE_NOT_FOUND: "Ce contenu est introuvable. Actualisez la page.",
  INVALID_STATE: "Ça vient de changer. Actualisez la page pour voir où c'en est.",
  STATE_CHANGED: "Ça vient de changer. Réessayez.",
  REQUEST_IN_PROGRESS: "C'est déjà en cours. Pas besoin d'appuyer de nouveau.",
  IDEMPOTENCY_KEY_REQUIRED: "Cette page n'est plus à jour. Actualisez-la, puis réessayez.",
  IDEMPOTENCY_CONFLICT: "Cette demande ne correspond pas à la précédente. Actualisez la page, puis réessayez.",
  RATE_LIMITED: "Ça fait beaucoup de demandes en peu de temps. Attendez un peu, puis réessayez.",
  QUOTA_EXCEEDED: "Vous avez utilisé toutes vos vidéos du mois.",
  QUOTA_CHECK_UNAVAILABLE: "Impossible de vérifier combien de vidéos il vous reste. Rien n'a été utilisé. Réessayez dans un instant.",
  STORAGE_UNAVAILABLE: "Le stockage de fichiers n'est pas disponible pour l'instant. Réessayez bientôt.",
  SERVICE_UNAVAILABLE: "Nous sommes très occupés en ce moment. Rien n'a été utilisé. Réessayez dans quelques minutes.",
  UNAVAILABLE: "Nous sommes très occupés en ce moment. Réessayez dans quelques minutes.",
  INTERNAL_ERROR: "Un problème est survenu de notre côté. Réessayez, et écrivez-nous si ça continue.",
  ASSET_MISSING: "Une de vos photos n'est plus utilisable. Remplacez-la.",
  DIRECTOR_SCRIPT_FAILED:
    "Le réalisateur IA n'a pas pu terminer le scénario cette fois-ci. Rien n'a été utilisé. Réessayez; si ça continue, attendez quelques minutes.",
  STORYBOARD_NOT_APPROVED: "Choisissez d'abord votre image d'ouverture.",
  STORYBOARD_INCOMPLETE: "Votre image d'ouverture n'est pas encore prête. Un instant.",
  STORYBOARD_LIMIT_REACHED:
    "Vous avez utilisé tous vos scénarios du mois. Le compte repart à zéro le mois prochain; écrivez-nous s'il vous en faut plus d'ici là.",
  FRAME_FAILED: "Cette image n'a pas fonctionné. Vous pouvez la refaire.",
  LINE_TOO_LONG: "Cette réplique est trop longue pour ce plan. Essayez plus court.",
  NO_PRODUCT_PHOTO: "Ajoutez au moins une vraie photo de votre produit. La vidéo reproduit le produit à partir de votre photo.",
  DURATION_NOT_SUPPORTED: "Les vidéos durent 15 ou 30 secondes pour l'instant. Choisissez l'une des deux.",
  STYLE_NOT_AVAILABLE: "Ce style n'est plus offert. Choisissez-en un autre ou laissez-nous trouver le bon.",
  DESCRIPTION_TOO_SHORT: "Dites-en un peu plus\u00a0: ce que c'est et ce qui fait sa force.",
  NETWORK_ERROR: "La connexion a été interrompue. Vérifiez votre accès Internet, puis réessayez.",
  UPLOAD_FAILED: "Le fichier n'a pas été téléversé. Vérifiez votre accès Internet, puis réessayez.",
  UPLOAD_STALLED: "Le téléversement est bloqué. Vérifiez votre accès Internet, puis réessayez.",
  FILE_TOO_LARGE: "Ce fichier est trop gros. Essayez une version plus légère.",
  FILE_TYPE_NOT_SUPPORTED: "Ce format ne fonctionne pas ici. Choisissez une photo JPG, PNG ou WebP.",
};

export const CUSTOMER_ERROR_COPY: Record<Locale, ErrorCopy> = { "zh-CN": zhCN, "en-US": enUS, "fr-CA": frCA };
