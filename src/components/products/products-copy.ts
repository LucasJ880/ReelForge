import type { Locale } from "@/i18n/config";
import type { PluralForms } from "@/i18n/format";

/** 接口按错误码回的几种情况：页面用自己语言的话说，不直接显示接口里的中文。 */
export const PRODUCT_ERROR_CODES = ["INVALID_INPUT", "INVALID_IMAGES", "LIMIT_REACHED", "NOT_IMPORTABLE", "NOT_FOUND", "UNAVAILABLE"] as const;
export type ProductErrorCode = (typeof PRODUCT_ERROR_CODES)[number];

export interface ProductsCopy {
  subtitle: string;
  newProduct: string;
  unavailable: string;
  empty: string;
  filter: string;
  /** {q} = 正在找的字 */
  filterNone: string;
  filterClear: string;
  videos: PluralForms;
  noVideos: string;
  /** 读屏：{videos} 是上面那句「3 条视频」，{name} 是商品名 */
  videosOf: string;
  makeVideo: string;
  edit: string;
  noPhotos: string;
  addPhotos: string;
  /** 拍过、还没存的那几格 */
  notSaved: string;
  keep: string;
  keeping: string;
  kept: string;
  archive: string;
  archiveTitle: string;
  archiveBody: string;
  archived: string;
  archivedTitle: string;
  putBack: string;
  putBackDone: string;
  cancel: string;
  formNew: string;
  formEdit: string;
  name: string;
  nameExample: string;
  what: string;
  whatExample: string;
  size: string;
  sizeExample: string;
  sizeHint: string;
  save: string;
  saved: string;
  nameMissing: string;
  /** {n} = 超出的字数 */
  tooLong: string;
  photosPending: string;
  saveFailed: string;
  leaveTitle: string;
  leaveBody: string;
  leaveConfirm: string;
  leaveKeep: string;
  errors: Record<ProductErrorCode, string>;
}

export const PRODUCTS_COPY: Record<Locale, ProductsCopy> = {
  "en-US": {
    subtitle: "The products you advertise, saved with their photos. Making a video with one takes one tap.",
    newProduct: "New product",
    unavailable: "Products are still being set up. Check back soon. You can make videos as usual.",
    empty: "Nothing saved yet. Add a product with its photos, and the next video starts from it.",
    filter: "Find a product",
    filterNone: "No product matches “{q}”.",
    filterClear: "Show all",
    videos: { one: "{n} video", other: "{n} videos" },
    noVideos: "No videos yet",
    videosOf: "{videos} with {name}",
    makeVideo: "Make a video",
    edit: "Edit",
    noPhotos: "Its photos are gone. Add some to make a video with it.",
    addPhotos: "Add photos",
    notSaved: "Used in a video, not saved yet",
    keep: "Save",
    keeping: "Saving…",
    kept: "Saved to your products. You can edit it now.",
    archive: "Archive",
    archiveTitle: "Archive “{name}”?",
    archiveBody: "It leaves this page and the New video page. Videos made with it don’t change, and you can put it back from “Archived” below.",
    archived: "Archived. You’ll find it under “Archived” at the bottom of this page.",
    archivedTitle: "Archived",
    putBack: "Put back",
    putBackDone: "It’s back with your products.",
    cancel: "Cancel",
    formNew: "New product",
    formEdit: "Edit product",
    name: "Product name",
    nameExample: "e.g. Velvet lip tint, set of three",
    what: "What it is and why people buy it",
    whatExample: "e.g. Rose, coral and berry; matte without drying; one tube lasts a month.",
    size: "Actual size (optional)",
    sizeExample: "e.g. each tube is about 8 cm long",
    sizeHint: "Write it so someone could show it with their hands. It helps keep the product the right size on screen.",
    save: "Save",
    saved: "Saved.",
    nameMissing: "Add a product name.",
    tooLong: "Too long by {n}. Shorten it to save.",
    photosPending: "Your photos are still uploading. Save when they’re done.",
    saveFailed: "That didn’t save. Try again.",
    leaveTitle: "Close without saving?",
    leaveBody: "What you typed and the photos you just added won’t be kept.",
    leaveConfirm: "Close without saving",
    leaveKeep: "Keep editing",
    errors: {
      INVALID_INPUT: "Something is missing: a product needs a name and at least one photo.",
      INVALID_IMAGES: "Some photos can’t be used. Upload them again, then save.",
      LIMIT_REACHED: "You’ve reached the product limit. Archive a few you no longer use.",
      NOT_IMPORTABLE: "That video has no usable product photos, so it can’t be saved as a product.",
      NOT_FOUND: "We can’t find that product. It may have been archived. Refresh the page.",
      UNAVAILABLE: "Products are unavailable right now. Try again in a few minutes.",
    },
  },
  "fr-CA": {
    subtitle: "Vos produits, enregistrés avec leurs photos. Un seul geste suffit pour en faire une vidéo.",
    newProduct: "Nouveau produit",
    unavailable: "La page Produits n’est pas encore prête. Revenez bientôt; vous pouvez créer des vidéos comme d’habitude.",
    empty: "Rien d’enregistré pour l’instant. Ajoutez un produit avec ses photos, et la prochaine vidéo partira de là.",
    filter: "Trouver un produit",
    filterNone: "Aucun produit ne correspond à «\u00a0{q}\u00a0».",
    filterClear: "Tout afficher",
    videos: { one: "{n}\u00a0vidéo", other: "{n}\u00a0vidéos" },
    noVideos: "Pas encore de vidéo",
    videosOf: "{videos} avec {name}",
    makeVideo: "Créer une vidéo",
    edit: "Modifier",
    noPhotos: "Ses photos ne sont plus là. Ajoutez-en d’autres pour en faire une vidéo.",
    addPhotos: "Ajouter des photos",
    notSaved: "Déjà utilisé dans une vidéo, pas encore enregistré",
    keep: "Enregistrer",
    keeping: "Enregistrement…",
    kept: "Le produit est enregistré. Vous pouvez maintenant le modifier.",
    archive: "Archiver",
    archiveTitle: "Archiver «\u00a0{name}\u00a0»?",
    archiveBody: "Il quitte cette page et la page Nouvelle vidéo. Les vidéos déjà faites ne changent pas, et vous pourrez le remettre à partir de «\u00a0Archivés\u00a0», plus bas.",
    archived: "C’est archivé. Vous le retrouverez sous «\u00a0Archivés\u00a0», au bas de cette page.",
    archivedTitle: "Archivés",
    putBack: "Remettre",
    putBackDone: "Il est de retour parmi vos produits.",
    cancel: "Annuler",
    formNew: "Nouveau produit",
    formEdit: "Modifier le produit",
    name: "Nom du produit",
    nameExample: "p. ex. Teinte à lèvres, paquet de 3",
    what: "Ce que c’est et pourquoi on l’achète",
    whatExample: "p. ex. Rose, corail et petits fruits; fini mat qui n’assèche pas; un tube dure un mois.",
    size: "Dimensions réelles (facultatif)",
    sizeExample: "p. ex. tube d’environ 8\u00a0cm de long",
    sizeHint: "Écrivez-les comme si quelqu’un devait les montrer avec ses mains. Ça aide le produit à garder la bonne taille à l’écran.",
    save: "Enregistrer",
    saved: "C’est enregistré.",
    nameMissing: "Ajoutez le nom du produit.",
    tooLong: "Trop long de {n}. Raccourcissez pour enregistrer.",
    photosPending: "Vos photos sont encore en cours de téléversement. Enregistrez quand elles seront prêtes.",
    saveFailed: "L’enregistrement n’a pas fonctionné. Réessayez.",
    leaveTitle: "Fermer sans enregistrer?",
    leaveBody: "Ce que vous avez entré et les photos que vous venez d’ajouter ne seront pas conservés.",
    leaveConfirm: "Fermer sans enregistrer",
    leaveKeep: "Revenir au formulaire",
    errors: {
      INVALID_INPUT: "Il manque quelque chose\u00a0: un produit a besoin d’un nom et d’au moins une photo.",
      INVALID_IMAGES: "Certaines photos ne sont pas utilisables. Téléversez-les de nouveau, puis enregistrez.",
      LIMIT_REACHED: "Vous avez atteint la limite de produits. Archivez-en quelques-uns que vous n’utilisez plus.",
      NOT_IMPORTABLE: "Cette vidéo n’a aucune photo de produit utilisable; on ne peut donc pas en faire un produit enregistré.",
      NOT_FOUND: "Ce produit est introuvable. Il a peut-être été archivé. Actualisez la page.",
      UNAVAILABLE: "La page Produits n’est pas disponible pour l’instant. Réessayez bientôt.",
    },
  },
  "zh-CN": {
    subtitle: "常拍的商品连照片存一次，下次点一下就能开拍。",
    newProduct: "新建商品",
    unavailable: "「商品」暂时用不了，过一会儿再来。做视频不受影响。",
    empty: "还没有存过商品。存一件，连同它的照片，下一条视频就从它开始。",
    filter: "找商品",
    filterNone: "没有叫「{q}」的商品。",
    filterClear: "看全部",
    videos: { other: "{n} 条视频" },
    noVideos: "还没拍过",
    videosOf: "{name}的 {videos}",
    makeVideo: "拍一条",
    edit: "编辑",
    noPhotos: "商品图已经不在了，补上图才能拍。",
    addPhotos: "补商品图",
    notSaved: "拍过，还没存",
    keep: "存下来",
    keeping: "正在存…",
    kept: "存成商品了，现在可以改。",
    archive: "归档",
    archiveTitle: "归档「{name}」？",
    archiveBody: "它不再出现在这里和新建视频页。用它拍过的视频不变，以后可以从下面的「已归档」放回来。",
    archived: "已归档。在这一页最下面的「已归档」里能找到。",
    archivedTitle: "已归档",
    putBack: "放回来",
    putBackDone: "放回来了。",
    cancel: "取消",
    formNew: "新建商品",
    formEdit: "编辑商品",
    name: "商品名",
    nameExample: "例如：三支装丝绒唇釉",
    what: "是什么、卖点是什么",
    whatExample: "例如：玫瑰、珊瑚、浆果三个颜色，哑光不拔干，一支能用一个月。",
    size: "实际大小（选填）",
    sizeExample: "例如：每支长约 8 厘米",
    sizeHint: "写得能比划出来，画面里的商品大小才稳。",
    save: "保存",
    saved: "已保存。",
    nameMissing: "填一下商品名。",
    tooLong: "多了 {n} 个字，删短才能保存。",
    photosPending: "照片还在上传，传完再保存。",
    saveFailed: "没存上，再试一次。",
    leaveTitle: "还没保存，要关掉吗？",
    leaveBody: "填的内容和刚加的照片都不会留下。",
    leaveConfirm: "不保存，关掉",
    leaveKeep: "接着填",
    errors: {
      INVALID_INPUT: "商品信息不完整：需要名字和至少一张商品图。",
      INVALID_IMAGES: "有商品图用不了，重新上传再保存。",
      LIMIT_REACHED: "商品已经存满了，先归档几件不常拍的。",
      NOT_IMPORTABLE: "这一条没有可用的商品图，存不成商品。",
      NOT_FOUND: "找不到这件商品，可能已经归档了。刷新页面看看。",
      UNAVAILABLE: "「商品」暂时用不了，过一会儿再试。",
    },
  },
};
