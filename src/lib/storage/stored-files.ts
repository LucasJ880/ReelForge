/**
 * 直接按路径管自己存储里的文件：列一个文件夹、删一批。每天的清理和隐私脚本用。
 * 上传、合成走 StorageProvider，不走这里。
 */

const DELETE_BATCH = 200;

const token = () => process.env.BLOB_READ_WRITE_TOKEN;

export async function listStoredFiles(folder: string): Promise<string[]> {
  const { list } = await import("@vercel/blob");
  const pathnames: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: folder, cursor, token: token() });
    pathnames.push(...page.blobs.map((blob) => blob.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return pathnames;
}

/** 已经不在的文件不算错，可以放心重跑。 */
export async function deleteStoredFiles(pathnames: string[]): Promise<void> {
  const { del } = await import("@vercel/blob");
  for (let start = 0; start < pathnames.length; start += DELETE_BATCH) {
    await del(pathnames.slice(start, start + DELETE_BATCH), { token: token() });
  }
}
