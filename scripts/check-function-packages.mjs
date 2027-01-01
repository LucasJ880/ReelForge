/**
 * 发布前检查每个接口、页面打包成的函数（`npm run build` 之后跑）。按 Next 写下的文件清单（*.nft.json）看两件事，
 * 有一件不对退出码就是 1：
 *
 *  1. 大小：Vercel 一个函数缺省最多 250 MB，超了部署会失败。Next 自带的那一份也算在内，重复的文件只算一次。
 *     合成那个带着 ffmpeg 和中文字体，离上限最近。
 *  2. 图片库 sharp 的原生文件带全了没有：只带一半时构建照样成功，上线后凡是碰图片的功能都打不开。
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const LIMIT_MB = 250;
const root = path.resolve(".next/server/app");
if (!existsSync(root)) {
  console.error("没有构建产物，先跑 npm run build");
  process.exit(2);
}

const sizeOf = (file) => {
  const stat = statSync(file, { throwIfNoEntry: false });
  return stat?.isFile() ? stat.size : 0;
};
const filesIn = (list) => JSON.parse(readFileSync(list, "utf8")).files.map((file) => path.resolve(path.dirname(list), file));
const nextServer = filesIn(path.resolve(".next/next-server.js.nft.json"));

const functions = readdirSync(root, { recursive: true })
  .filter((name) => name.endsWith(".js.nft.json"))
  .map((name) => {
    const list = path.join(root, name);
    const entry = list.replace(/\.nft\.json$/, "");
    const own = filesIn(list);
    const has = (file) => own.some((item) => item.startsWith(path.resolve("node_modules/@img")) && item.includes(file));
    return {
      route: `/${path.relative(root, path.dirname(entry))}`,
      mb: [...new Set([...own, ...nextServer, entry])].reduce((total, file) => total + sizeOf(file), 0) / 1024 / 1024,
      imagesBroken: has("sharp-linux-x64/lib/sharp-linux-x64") && !has("libvips-cpp.so"),
    };
  })
  .sort((a, b) => b.mb - a.mb);

for (const { route, mb } of functions.slice(0, 8)) console.log(`${mb.toFixed(1).padStart(7)} MB  ${route}`);

const problems = [
  [`超过 ${LIMIT_MB} MB`, functions.filter(({ mb }) => mb > LIMIT_MB)],
  ["缺图片库的原生文件（next.config.ts 的 imageRuntimeTracingIncludes）", functions.filter(({ imagesBroken }) => imagesBroken)],
];
for (const [what, list] of problems) {
  if (list.length === 0) continue;
  console.error(`${what}：${list.map(({ route }) => route).join("、")}`);
  process.exitCode = 1;
}
