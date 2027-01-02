import type { Locale } from "./config";

/** 出错页的文字单独一份：错误页跟着每个页面进浏览器包，不能把整份政策条款一起带进去。 */
export const ERROR_PAGE_COPY: Record<
  Locale,
  { title: string; body: string; code: string; reload: string; home: string; library: string }
> = {
  "en-US": {
    title: "Something went wrong.",
    body: "Reload the page to try again. If it keeps happening, write to {contact}.",
    code: "Error code: {code}",
    reload: "Reload the page",
    home: "Home",
    library: "Go to your library",
  },
  "fr-CA": {
    title: "Un problème est survenu.",
    body: "Actualisez la page pour réessayer. Si cela se reproduit, écrivez-nous à {contact}.",
    code: "Code d’erreur\u00a0: {code}",
    reload: "Actualiser la page",
    home: "Accueil",
    library: "Aller à la bibliothèque",
  },
  "zh-CN": {
    title: "出了点问题。",
    body: "刷新页面再试一次。如果还是这样，请写信到 {contact}。",
    code: "错误编号：{code}",
    reload: "刷新页面",
    home: "回首页",
    library: "去成品库",
  },
};
