export const PLATFORM_PRIMARY_NAV = [
  /// 2026-10-28 瘦身（学 LibTV，只留 SunnyShutter 真实用过的主线）：「询盘」（/app/leads，含询盘页与追踪链接）
  /// A 级下线——只撤导航，路由与代码保留可直达，要用时放回这里。
  { id: "create", label: "创作", href: "/app/create" },
  { id: "library", label: "成品库", href: "/app/library" },
  /// 2026-11-10 商品档案：常拍的商品存一次（名字、卖点、尺寸、商品图），以后点一下就带进创作页。
  { id: "products", label: "商品", href: "/app/products" },
  { id: "brands", label: "品牌", href: "/app/brands" },
  /// 2026-10-28 CEO 要的客户使用指南（学 LibTV「学院」）：侧栏底部，顶栏问号也直达。
  { id: "guide", label: "使用指南", href: "/app/guide" },
] as const;

export type PlatformNavId = (typeof PLATFORM_PRIMARY_NAV)[number]["id"];

/** 账号页：不在导航里，从侧栏最下面和账号菜单进 */
export const ACCOUNT_HREF = "/app/account";
