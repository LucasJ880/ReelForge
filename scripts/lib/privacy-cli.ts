import { parseArgs } from "node:util";
import { type PersonalData, type PrivacyRequest, PrivacyRequestError } from "@/lib/services/account-privacy-service";

/** 两个隐私脚本共用的开头：确认变量、参数、说清楚连的是哪个库、列出找到了什么。 */

export interface PrivacyCommand {
  request: PrivacyRequest;
  apply: boolean;
}

/// npm 脚本那层已经有确认闸；这里再查一遍，直接用 tsx 跑文件也绕不过去
export function readPrivacyCommand(scriptName: string, argv = process.argv.slice(2), env = process.env): PrivacyCommand {
  if (env.CONFIRM_PRODUCTION_DB !== scriptName) {
    throw new PrivacyRequestError(`会读写客户的个人数据，要先确认：CONFIRM_PRODUCTION_DB=${scriptName} npm run ${scriptName} -- …`);
  }
  let values: { email?: string; phone?: string; "user-id"?: string; apply?: boolean };
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        email: { type: "string" },
        phone: { type: "string" },
        "user-id": { type: "string" },
        apply: { type: "boolean" },
      },
    }));
  } catch (error) {
    throw new PrivacyRequestError(`参数不对：${error instanceof Error ? error.message : error}`);
  }
  const given = Object.entries({ email: values.email, phone: values.phone, userId: values["user-id"] }).flatMap(
    ([key, value]) => (value?.trim() ? [[key, value.trim()]] : []),
  );
  if (given.length !== 1) throw new PrivacyRequestError("要且只要给一个：--email、--phone 或 --user-id。");
  return { request: Object.fromEntries(given), apply: values.apply ?? false };
}

export function describeData({ account, tables }: PersonalData): string {
  const address = process.env.DATABASE_URL ?? "";
  const database = URL.canParse(address) ? new URL(address).host : "未知";
  return [
    `数据库：${database}`,
    account
      ? `账号：${account.id}（${account.createdAt.toISOString().slice(0, 10)} 注册${account.disabledAt ? "，已停用" : ""}）`
      : "没有账号，只有下面这些以访客身份留下的记录",
    ...tables.map(({ record, rows }) => `  ${record.label.padEnd(30)} ${rows.length} 行`),
  ].join("\n");
}

/** 跑完断开数据库；拒绝的理由原样打印，别的错误只打类型和消息。 */
export async function runPrivacyScript(main: () => Promise<void>): Promise<void> {
  const { db } = await import("@/lib/db");
  try {
    await main();
  } catch (error) {
    console.error(error instanceof PrivacyRequestError ? error.message : error);
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
