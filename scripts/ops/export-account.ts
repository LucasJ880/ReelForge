/**
 * 把一个人在系统里的数据导成一个 JSON 文件，给提出「查看 / 导出我的数据」的客户。处理步骤见 docs/ops/privacy-requests.md。
 *
 *   CONFIRM_PRODUCTION_DB=ops:export-account npm run ops:export-account -- --email someone@example.com
 *
 * 缺省只数有多少、不写文件；看过没问题再加 --apply，写到 .aivora-private/privacy/（不进 git）。
 * 没有账号、只留过询盘或申请过试用的人也用 --email，或者 --phone。只读数据库。
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  buildExport,
  collectPersonalData,
  ownFileStore,
  PrivacyRequestError,
} from "@/lib/services/account-privacy-service";
import { describeData, readPrivacyCommand, runPrivacyScript } from "../lib/privacy-cli";

const OUTPUT_DIR = path.join(".aivora-private", "privacy");

void runPrivacyScript(async () => {
  const { request, apply } = readPrivacyCommand("ops:export-account");
  const { host } = ownFileStore();
  if (!host) throw new PrivacyRequestError("没有配置存储密钥（BLOB_READ_WRITE_TOKEN），认不出哪些是我们存的文件，导出会缺一块。");
  const data = await collectPersonalData(request);
  const now = new Date();
  const content = buildExport(data, now, host);
  console.log(describeData(data));
  console.log(`文件地址：${content.files.length} 个`);
  if (!apply) {
    console.log("\n只看了一遍，没有写文件。没问题就在同一条命令末尾加 --apply。");
    return;
  }
  await mkdir(OUTPUT_DIR, { recursive: true, mode: 0o700 });
  const file = path.join(OUTPUT_DIR, `export-${now.toISOString().slice(0, 10)}-${data.account?.id ?? "contact"}.json`);
  await writeFile(file, `${JSON.stringify(content, null, 2)}\n`, { mode: 0o600 });
  console.log(`\n已写到 ${file}。发给本人之后把它删掉。`);
});
