import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-metadata";

/**
 * 只关掉要登录的工作区和接口。商家的询盘页 /l/ 与追踪链接 /t/ 是发到社媒给客人点的，必须让机器人读得到：
 * X、LinkedIn 做链接预览之前先看这份文件，关掉它们，商家发出去的链接就没有卡片了。
 * /t/ 的每个回应都带 noindex，不会进搜索结果。
 */
export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/app$", "/app/", "/api/"] },
    sitemap: base && new URL("/sitemap.xml", base).href,
  };
}
