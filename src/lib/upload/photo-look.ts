/**
 * 在浏览器里把一张照片真的解开看一眼：多大、亮不亮。解不开（后半截是坏的、其实不是图）→ "broken"。
 * 只在客户端用；量亮度时缩到 32 像素见方，几 MB 的原图也只花几毫秒。
 */
export async function lookAtPhoto(file: Blob): Promise<{ width: number; height: number; luma: number | null } | "broken"> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return "broken";
  }
  const { width, height } = bitmap;
  const side = 32;
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context?.drawImage(bitmap, 0, 0, side, side);
  bitmap.close();
  if (!context) return { width, height, luma: null };
  const { data } = context.getImageData(0, 0, side, side);
  let sum = 0;
  for (let index = 0; index < data.length; index += 4) {
    sum += 0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];
  }
  return { width, height, luma: sum / (side * side) };
}
