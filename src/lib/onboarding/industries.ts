/**
 * 生意档案里「行业」认得的值。注册接口还收这一项（注册页现在不摆行业那一格）；老账号存的值都还认。
 * 2026-11-17：出片方式定成「照着商品实拍图拍」之后，把卖商品的几类排到前面（之前只有上门服务，卖家纺、母婴的商家没有可选的）；
 * 上门服务几类照旧保留，老账号存的值都还认。
 */
export const BUSINESS_INDUSTRIES = [
  "home_textiles",
  "baby",
  "beauty",
  "food",
  "apparel",
  "home_goods",
  "electronics",
  "window_coverings",
  "renovation",
  "cleaning",
  "landscaping",
  "handyman",
  "moving",
  "other",
] as const;
