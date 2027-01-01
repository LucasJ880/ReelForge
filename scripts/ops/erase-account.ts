/**
 * 删除一个人的数据：停用账号、删掉存储里的文件、清空各行里的个人内容。不能撤销。
 * 动手之前先读 docs/ops/privacy-requests.md：怎么核实身份，删什么、留什么、为什么，跑完之后还有哪几件事要手动做。
 *
 *   CONFIRM_PRODUCTION_DB=ops:erase-account npm run ops:erase-account -- --email someone@example.com
 *
 * 缺省只列出会删什么、一个字都不改；看过没问题再加 --apply。
 * 没有账号、只留过询盘或申请过试用的人也用 --email，或者 --phone。中途断了就用同样的参数再跑一遍。
 */
import {
  businessesToTell,
  collectPersonalData,
  erasePersonalData,
  erasureBlockers,
  findStoredFiles,
  otherHosts,
  ownFileStore,
  PrivacyRequestError,
  reloadPersonalData,
  rowsWithPersonalContent,
} from "@/lib/services/account-privacy-service";
import { describeData, readPrivacyCommand, runPrivacyScript } from "../lib/privacy-cli";

function list(title: string, lines: string[]) {
  if (lines.length > 0) console.log([`\n${title}`, ...lines.map((line) => `  ${line}`)].join("\n"));
}

void runPrivacyScript(async () => {
  const { request, apply } = readPrivacyCommand("ops:erase-account");
  const store = ownFileStore();
  const data = await collectPersonalData(request);
  console.log(describeData(data));

  const blockers = erasureBlockers(data, store.host);
  if (blockers.length > 0) throw new PrivacyRequestError(`\n现在不能删：\n${blockers.map((reason) => `- ${reason}`).join("\n")}`);

  const rowsToClear = (tables: typeof data.tables) => tables.reduce((sum, table) => sum + rowsWithPersonalContent(table), 0);
  const files = await findStoredFiles(data, store);
  console.log(`\n要清空个人内容的行 ${rowsToClear(data.tables)}，要删的文件 ${files.own.length}。`);
  list("这些文件会从存储里删掉：", files.own);
  list("他的记录里还提到这些文件，说不准是不是他的，不会删，请看一眼：", files.unsure);
  list(
    "记录里还提到这些别处的地址，不在我们的存储里，删不了：",
    otherHosts(data, store.host).map(([host, count]) => `${host} × ${count}`),
  );
  list(
    "他给这些商家留过询盘，清完要告诉他们：",
    (await businessesToTell(data)).map(({ name, email }) => `${name}（${email}）`),
  );
  if (!apply) {
    console.log("\n只看了一遍，什么都没改。没问题就在同一条命令末尾加 --apply。删了不能恢复。");
    return;
  }

  await erasePersonalData(data, files.own, store);

  /// 重新读一遍再下结论：清的那一会儿他可能刚好又存了东西
  const left = await reloadPersonalData(data);
  const rows = rowsToClear(left.tables);
  const leftFiles = (await findStoredFiles(left, store)).own.length;
  console.log(`\n清完了。重新查了一遍：还有个人内容的行 ${rows}，还在存储里的文件 ${leftFiles}。`);
  if (rows + leftFiles > 0) {
    throw new PrivacyRequestError(`没清干净，再跑一遍${data.account ? `（用 --user-id ${data.account.id}）` : ""}。`);
  }
  console.log("还有几件事脚本做不了，照 docs/ops/privacy-requests.md「跑完之后」那一节做。");
});
