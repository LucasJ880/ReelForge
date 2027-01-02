/**
 * AIVORA_DRY_RUN —— 全局计费保险丝。
 *
 * AIVORA_DRY_RUN=1（或 true/yes/on）时，进程内所有会产生费用的外部调用
 * 必须强制走 mock 或显式拒绝（fail-closed），绝不发出真实计费请求：
 *
 *   【计费】Seedance 视频生成（提交 + 状态查询一并 mock，防止误碰真实任务）
 *   【计费】Shuyu 出图（开场画面）
 *   【计费】OpenAI LLM / vision
 *   【计费】OpenAI 图像生成（AI Logo）
 *   【计费】OpenAI 语音识别（字幕对齐）
 *
 * 免费路径（dry-run 下不受影响）：ffmpeg、Prisma/Neon 读写、
 * Vercel Blob 上传、下载已付费的段 URL、缩略图生成。
 *
 * 各 provider 在自己的 mock 判定里调用 isDryRun()；新增计费 provider 时
 * 必须同样接入，这是硬性约定。
 */
export function isDryRun(): boolean {
  const v = process.env.AIVORA_DRY_RUN?.trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}
