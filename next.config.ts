import { readdirSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

/**
 * 「代码比库新」发布闸（2026-11-09）：11-08 部署带了迁移却没在生产库执行，没人发现。
 *
 * 构建时把仓库里的迁移名清单内联进产物；/api/health 拿它和库里 `_prisma_migrations`
 * 已完成的行比，缺一条就报 schema: "behind"，发布后冒烟据此判红。
 * prisma/migrations 不进函数包（见 runtimeTracingExcludes），所以只能构建时读。
 */
const MIGRATION_DIR_PATTERN = /^\d{8,14}_[a-z0-9_]+$/;

export function migrationNames(entries: readonly string[]): string[] {
  return entries.filter((name) => MIGRATION_DIR_PATTERN.test(name)).sort();
}

function readMigrationNames(): string {
  try {
    return migrationNames(readdirSync(path.join(process.cwd(), "prisma", "migrations"))).join(",");
  } catch {
    /// 读不到目录（非常规构建环境）：留空，health 报 not_checked 而不是误报落后
    return "";
  }
}

export const legacyPlatformRedirects = [
  { source: "/design", destination: "/app/create", permanent: true },
  { source: "/batch-create", destination: "/app/create", permanent: true },
  { source: "/batches/:id", destination: "/app/library", permanent: true },
  { source: "/personal", destination: "/app/create", permanent: true },
  { source: "/personal/agent", destination: "/app/create", permanent: true },
  { source: "/personal/create-video", destination: "/app/create", permanent: true },
  { source: "/personal/templates", destination: "/app/create", permanent: true },
  { source: "/personal/videos", destination: "/app/library", permanent: true },
  { source: "/personal/videos/:id", destination: "/app/library/:id", permanent: true },
  { source: "/personal/billing", destination: "/app/create", permanent: true },
  { source: "/business", destination: "/app/create", permanent: true },
  { source: "/business/create-ad-video", destination: "/app/create", permanent: true },
  { source: "/business/creative-studio", destination: "/app/create", permanent: true },
  { source: "/business/products", destination: "/app/library", permanent: true },
  { source: "/business/products/:id", destination: "/app/library/:id", permanent: true },
  { source: "/business/performance", destination: "/app/library", permanent: true },
  { source: "/business/recommendations", destination: "/app/library", permanent: true },
  { source: "/business/billing", destination: "/app/create", permanent: true },
  { source: "/business/integrations", destination: "/app/create", permanent: true },
  { source: "/business/digital-human-store-ad", destination: "/app/create", permanent: true },
] as const;

/**
 * 媒体运行时（4.1 / 4.2）：只给真正要在函数里跑 ffmpeg 的路由打包二进制与素材。
 *
 * - ffmpeg：ffmpeg-static 安装时按构建机平台下载的单个二进制（Vercel 构建机即
 *   linux-x64，约 80MB）。代码从不 import ffmpeg-static（见 src/lib/media/ffmpeg-bin.ts），
 *   所以它不会被文件追踪带进其它函数；这里按路由精确补进来。
 * - 中文字体：Noto Sans SC（OFL-1.1）静态 TTF + 授权文本；fontconfig 配置在运行时
 *   生成到 /tmp（src/lib/media/media-fonts.ts），不需要随包。
 * - BGM：字幕 / 混音后期引用的授权配乐（BGM_TRACKS）。
 *
 * cron 两个函数当初为帧质检（抽帧 + 影子检查）带二进制；质检 2026-11-16 整套删除，二进制先原样留着——
 * 它们还走得到 stitch-service，没逐条核实「再也不会在这两个函数里起 ffmpeg」之前不摘。品牌封装、健康探针与
 * 成片合成（C3：/api/cron/stitch-dispatch 在 STITCH_RUNTIME=inprocess 下就是生产合成器）
 * 要烧字幕、渲染尾卡、混 BGM，才带字体与配乐。
 */
const FFMPEG_STATIC_BINARY = "./node_modules/ffmpeg-static/ffmpeg";
const CJK_FONT_FILES = [
  "./node_modules/@expo-google-fonts/noto-sans-sc/400Regular/NotoSansSC_400Regular.ttf",
  "./node_modules/@expo-google-fonts/noto-sans-sc/700Bold/NotoSansSC_700Bold.ttf",
  "./node_modules/@expo-google-fonts/noto-sans-sc/LICENSE_FONT",
];
/// 曲库文件（目录在 src/lib/video-generation/bgm-catalog.ts）。这里不 import 源码模块——构建配置出错会让整次部署失败，
/// 所以写成固定的两条：最早那一首 + public/audio/bgm 下的整套；tests/bgm-catalog.test.ts 守着「目录里的每个文件都被这两条盖住」。
const BGM_FILES = ["./scripts/assets/pet-kit-bgm.mp3", "./public/audio/bgm/*.mp3"];
const MEDIA_RENDER_FILES = [FFMPEG_STATIC_BINARY, ...CJK_FONT_FILES, ...BGM_FILES];

export const mediaRuntimeTracingIncludes: Record<string, string[]> = {
  "/api/cron/poll-videos": [FFMPEG_STATIC_BINARY],
  "/api/brand-packaging": MEDIA_RENDER_FILES,
  "/api/health/media": MEDIA_RENDER_FILES,
  "/api/cron/stitch-dispatch": MEDIA_RENDER_FILES,
};

/**
 * 处理图片的 sharp 要的原生库，每个函数都带上（用到它的有四十多个：传照片、片尾、角标、封面……）。
 * 从 0.35 起接口文件名带版本号（sharp-linux-x64-0.35.6.node），Next 16.2 只认不带版本号的名字，配套的
 * libvips 就不进包：不在这里写明，本地、单测、构建全都正常，上线后凡是碰图片的功能都打不开
 * （2027-01-01 把打包产物单独拎出来跑才发现）。
 */
export const imageRuntimeTracingIncludes: Record<string, string[]> = {
  "*": ["./node_modules/@img/sharp-libvips-linux-x64/lib/*.so*"],
};

/**
 * 函数包里永远用不到的仓库目录（C3 上线时 /api/brand-packaging 299.6MB 超过 Vercel 250MB 上限）。
 *
 * 媒体代码里有 `process.cwd()` 拼路径，文件追踪会保守地把整个仓库带进去；这里显式排除：
 * public/ 走 CDN、运行时从不读盘；源码（已编译进包）/ 文档 / 代码索引 / 测试 / 本地产物都不在运行时。
 * 运行时真正读的仓库文件（assets/sunnyshutter、scripts/assets 的 BGM）不在排除之列。
 *
 * 依赖里也有一批别的环境才用的文件（2027-01-01 量过，上限 250 MiB：加粗体字之后，合成函数连同 Next 自带部分
 * 244 MiB，只剩 6；排掉下面这几组之后，最大的函数是 183）：Vercel 的函数是 glibc 的 linux-x64，用不到 musl 和 WASM 版的 sharp；
 * Prisma 走的是原生查询引擎（.prisma/client/libquery_engine-*.node），用不到各家数据库的 WASM 引擎。
 * 换部署环境（Alpine 镜像、Edge）或换成 driver adapter 时，这几行要跟着改。
 */
export const runtimeTracingExcludes: Record<string, string[]> = {
  "*": [
    "./node_modules/**/@img/sharp-linuxmusl-*/**",
    "./node_modules/**/@img/sharp-libvips-linuxmusl-*/**",
    "./node_modules/**/@img/sharp-wasm32/**",
    "./node_modules/@prisma/client/runtime/query_engine_bg.*",
    "./node_modules/@prisma/client/runtime/query_compiler_bg.*",
    "./node_modules/@prisma/client/runtime/*.map",
    "./public/**",
    "./docs/**",
    "./ai-context/**",
    "./tests/**",
    "./e2e/**",
    "./qa/**",
    "./tmp/**",
    "./test-results/**",
    "./playwright-report/**",
    "./prisma/migrations/**",
    "./.github/**",
    "./.claude/**",
    "./.cursor/**",
    "./.impeccable/**",
    "./src/**",
    "./package-lock.json",
    "./tsconfig.tsbuildinfo",
    "./*.md",
  ],
};

/**
 * 自己的存储对外的主机名：`vercel_blob_rw_<storeId>_<secret>` → `<storeid>.public.blob.vercel-storage.com`。
 * 和 src/lib/providers/openai-vision-inline.ts 的 ownBlobPublicHost 是同一条规则（这里不 import 源码，
 * 有测试比对）。没配存储就是空的。
 */
export function storeHost(token: string | undefined): string {
  const storeId = /^vercel_blob_rw_([a-z0-9]+)_/i.exec(token?.trim() ?? "")?.[1];
  return storeId ? `${storeId.toLowerCase()}.public.blob.vercel-storage.com` : "";
}

/**
 * 小图按摆出来的宽度现缩（src/components/ui/stored-picture.tsx）。只收自己存储里的图：放开主机名，谁都能拿我们的
 * 额度缩他的图。缩好的留 31 天：图片的地址从不重复使用（重画、重新合成都换新地址），不会一直放着旧图。
 */
export function pictureSettings(host: string): NonNullable<NextConfig["images"]> {
  return {
    remotePatterns: host ? [{ protocol: "https", hostname: host, port: "", pathname: "/**", search: "" }] : [],
    imageSizes: [96, 160, 256, 384],
    deviceSizes: [640, 828, 1200, 2048],
    minimumCacheTTL: 31 * 24 * 60 * 60,
  };
}

const STORE_HOST = storeHost(process.env.BLOB_READ_WRITE_TOKEN);

/**
 * 全站的浏览器安全响应头。
 *
 * 脚本只认自己站上的；图片、视频、上传目标只要求 https，不写死主机名：成片在对象存储，更早的成片
 * 还指着当时供应商的地址，写死会让旧片打不开。'unsafe-inline' 去不掉：Next 把页面数据写在内联脚本里，
 * 要去掉得让 middleware 给每次请求发随机数。开发模式多放行 eval、ws 与本机 http（热更新、联调用的本机存储）。
 */
export function securityHeaders(dev: boolean): Array<{ key: string; value: string }> {
  const local = dev ? " http: ws:" : "";
  const contentSecurityPolicy = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https:${local}`,
    `media-src 'self' data: blob: https:${local}`,
    `connect-src 'self' https:${local}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy },
    { key: "X-Frame-Options", value: "DENY" },
    /// 开发服务器把 Next 自己的一个脚本（_clientMiddlewareManifest.js）标成 JSON，带上这条浏览器会拒收它
    ...(dev ? [] : [{ key: "X-Content-Type-Options", value: "nosniff" }]),
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    /// 不带 includeSubDomains：同一个域名下别的子域是不是都有证书，这里不知道
    { key: "Strict-Transport-Security", value: "max-age=63072000" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  ];
}

/**
 * 旧地址重定向：已删页面的旧书签一律落到还在的页面（/app、/app/create、/app/library…）。
 * /internal、/business、/personal 这些旧面都已删除，它们只作为「来源」出现在下面，不再是目的地。
 *
 * 308 vs 301: 308 在 method 改变方面更严格（GET/POST 都保留 method）；
 * 这些路径都是页面 GET，影响等价。
 */
const nextConfig: NextConfig = {
  /// 会话「发布即失效」的版本号（src/lib/session-policy.ts）：构建时内联，middleware（edge）
  /// 与 NextAuth（node）拿到同一个值。Vercel 构建时注入 VERCEL_GIT_COMMIT_SHA；
  /// 本地构建没有 → 空串 → 不按发布失效（闲置超时与绝对上限照常生效）。
  env: {
    AIVORA_SESSION_RELEASE: process.env.VERCEL_GIT_COMMIT_SHA ?? "",
    /// 这次构建带的迁移名清单（逗号分隔），/api/health 的 schema 字段用它核对生产库
    AIVORA_EXPECTED_MIGRATIONS: readMigrationNames(),
    /// 哪些图可以取小的：存储的主机名本来就写在每张图的地址里，不是秘密
    AIVORA_STORE_HOST: STORE_HOST,
  },
  images: pictureSettings(STORE_HOST),
  /// 运行时 require 的包不进打包产物（ffmpeg-static 的入口按 __dirname 定位二进制）
  serverExternalPackages: ["ffmpeg-static"],
  outputFileTracingIncludes: { ...imageRuntimeTracingIncludes, ...mediaRuntimeTracingIncludes },
  outputFileTracingExcludes: runtimeTracingExcludes,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders(process.env.NODE_ENV === "development") },
      /// 首页的照片、短片和曲库一年换不了几次：浏览器留一天，再来时不用逐个回来问。换了内容就换文件名
      ...["/landing/:path*", "/audio/bgm/:path*"].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      })),
    ];
  },
  async redirects() {
    return [
      ...legacyPlatformRedirects,
      // 旧代运营中台 2026-10-28 删除，最后一页（帧质检运维页）2026-11-16 随成片画面质检一起删：
      // 旧入口与 /internal 下的任何页面一律落到工作台（/api/internal/* 是接口，不在这条规则里）
      /// 工作区没有首页，进来就是创作页；上手页撤掉之后，旧邮件里的地址也落到这里
      { source: "/app", destination: "/app/create", permanent: false },
      { source: "/app/welcome", destination: "/app/create", permanent: false },
      { source: "/internal", destination: "/app/create", permanent: false },
      { source: "/internal/:path*", destination: "/app/create", permanent: false },
      ...["/orders", "/rounds", "/briefs", "/qa", "/publish", "/metrics", "/distillation", "/demo-leads", "/admin", "/settings"].flatMap(
        (path) => [
          { source: path, destination: "/app/create", permanent: false },
          { source: `${path}/:path*`, destination: "/app/create", permanent: false },
        ],
      ),
      // 2026-11-16 删除的四个早已撤出导航的页面（本周内容、战绩、投放赛马、产品图工作台）：旧书签落到还在的页面
      { source: "/app/plan", destination: "/app/create", permanent: false },
      { source: "/app/wins", destination: "/app/library", permanent: false },
      { source: "/app/racing", destination: "/app/library", permanent: false },
      { source: "/app/create/images", destination: "/app/create", permanent: false },
      // 2026-11-17 删除的批量生产、模板库与行情大屏：旧书签落到创作页 / 成品库（以前做的批量成片仍在成品库里）
      { source: "/app/batches", destination: "/app/library", permanent: false },
      { source: "/app/batches/new", destination: "/app/create", permanent: false },
      { source: "/app/batches/:id", destination: "/app/library", permanent: false },
      { source: "/app/templates", destination: "/app/create", permanent: false },
      { source: "/wall", destination: "/app/library", permanent: false },
      // 旧 wizard：书签落到创作页（以前回一句英文 JSON）
      { source: "/wizard", destination: "/app/create", permanent: false },
      { source: "/wizard/:path*", destination: "/app/create", permanent: false },
      // 公开旧页 /persona、/showcase 2026-10-28 删除
      { source: "/persona", destination: "/app/create", permanent: false },
      { source: "/showcase", destination: "/", permanent: false },
      // 2027-01 之前的分享图只有一张：已经发出去的链接里还是旧地址。指到冬天那张；文件名跟着季节，所以不写成永久
      ...["en-CA", "fr-CA", "zh-Hans"].map((lang) => ({ source: `/og/${lang}.jpg`, destination: `/og/${lang}-winter.jpg`, permanent: false })),

      // 更早的 /projects、/videos：落到成品库
      { source: "/projects", destination: "/app/library", permanent: true },
      { source: "/projects/:path*", destination: "/app/library/:path*", permanent: true },
      { source: "/videos", destination: "/app/library", permanent: true },
      { source: "/videos/:path*", destination: "/app/library/:path*", permanent: true },
    ];
  },
};

export default nextConfig;
