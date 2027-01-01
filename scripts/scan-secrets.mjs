#!/usr/bin/env node
/**
 * 密钥扫描：CI 每次都跑，提交前也可以自己跑（npm run scan:secrets）。
 *
 * 只报「文件:行 + 规则名」，从不打印命中的内容：仓库和 CI 日志都是公开的，印出来等于再泄一次。
 * 不装包、不联网。看两处：现在的文件；`--since <起点>` 时再看起点之后每个提交新增的行——
 * 后一个提交删掉了，前一个提交里照样公开着。
 *
 * 确实是假值却被认成真的：在那一行写上 secret-scan:ignore 和原因。
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/// 只收「形状本身就说明是真钥匙」的：测试里的假值、.env.example 的占位都不命中。误报多了就没人看了。
const RULES = [
  { name: "private-key", shape: /-----BEGIN [A-Z ]*PRIVATE KEY/ },
  { name: "openai-or-supplier-key", shape: /\b(sk-[A-Za-z0-9_-]{20,})/, real: (value) => value.length > 42 || looksGenerated(value) },
  { name: "payment-key", shape: /\b[sr]k_live_[A-Za-z0-9]{20,}/ },
  { name: "cloud-access-key", shape: /\bA[KS]IA[0-9A-Z]{16}\b|\bAKLT[A-Za-z0-9%_-]{12,}|\bAIza[0-9A-Za-z_-]{35}/ },
  { name: "github-token", shape: /\bgh[pousr]_[A-Za-z0-9]{36,}|\bgithub_pat_[A-Za-z0-9_]{40,}/ },
  { name: "slack-token", shape: /\bxox[abeprs]-[A-Za-z0-9-]{10,}|hooks\.slack\.com\/services\/T[A-Z0-9]+\// },
  { name: "mail-key", shape: /\bre_[A-Za-z0-9]{6,}_[A-Za-z0-9]{16,}/ },
  { name: "storage-token", shape: /\bvercel_blob_(?:rw|client)_[A-Za-z0-9]{6,}_[A-Za-z0-9]{24,}/ },
  { name: "signed-storage-link", shape: /X-(?:Tos|Amz)-Signature=[0-9a-f]{64}/i },
  { name: "session-token", shape: /\beyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]{16,}/ },
  { name: "database-password", shape: /\bnpg_[A-Za-z0-9]{10,}/ },
  {
    name: "database-address-with-password",
    shape: /\b(?:postgres(?:ql)?|mysql|rediss?):\/\/[^\s:/@"'<>`]+:([^\s@"'<>`]{8,})@(?![\w.-]*(?:example|\.test|\.invalid|\.local|localhost|127\.0\.0\.1))[\w-]+\.[\w.-]+/i,
    real: looksGenerated,
  },
  {
    name: "named-secret",
    /// 竖线和反引号：文档表格里的「| CRON_SECRET | `…` |」
    shape: /(?:api[_-]?key|secret|token|passw(?:or)?d)["'`]?\s*[:=|]\s*["'`]?([A-Za-z0-9+/_-]{24,})/i,
    real: looksGenerated,
  },
  /// 命令里直接写着的：curl -H "Authorization: Bearer …"、--token …
  { name: "token-in-command", shape: /(?:\bBearer\s+|--token[=\s]+["']?)([A-Za-z0-9._~+/=-]{16,})/, real: looksGenerated },
  /// 引号里的登录密码，短的、带标点的也算（测试自己编的不算）
  {
    name: "written-password",
    shape: /passw(?:or)?d\w*["']?\s*[:=]\s*(?:"([^"\s]{8,})"|'([^'\s]{8,})')/i,
    real: (value) => /[A-Za-z]/.test(value) && /\d/.test(value),
    in: /^(?!tests\/)/,
  },
  /// 验收记录里不该留下的：能直接打开客户文件的链接、真人的私人邮箱、数据库分支标识
  { name: "stored-file-link", shape: /https:\/\/[a-z0-9]{8,}\.(?:public|private)\.blob\.vercel-storage\.com\/[\w-]/, in: /^(?:qa|docs)\// },
  {
    name: "personal-email",
    shape: /[\w.%+-]+@(?:gmail|googlemail|outlook|hotmail|live|icloud|yahoo|qq|foxmail|163|126|proton|protonmail)\.(?:com|ca|cn|me)\b/i,
    in: /^(?:qa|docs)\//,
  },
  { name: "database-branch-id", shape: /\b(?:br|ep)-[a-z]+-[a-z]+-[a-z0-9]{8}\b/, in: /^(?:qa|docs)\// },
];

/// 手写的假值（"never-send-this-token…"）没什么数字，生成出来的有
function looksGenerated(value) {
  return (value.match(/\d/g) ?? []).length >= 4;
}

/** 这一行撞上了哪些规则（只给名字）。 */
export function secretRulesIn(path, line) {
  if (line.includes("secret-scan:ignore")) return [];
  return RULES.filter((rule) => {
    if (rule.in && !rule.in.test(path)) return false;
    const match = rule.shape.exec(line);
    return match !== null && (!rule.real || rule.real(match.slice(1).find(Boolean) ?? ""));
  }).map((rule) => rule.name);
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 1024 ** 3 });
}

/** 现在的文件：git 里的，加上还没 add 的新文件（被忽略的不看）。 */
export function scanFiles(root = process.cwd()) {
  const paths = git("-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0").filter(Boolean);
  return paths.flatMap((path) => {
    let bytes;
    try {
      bytes = readFileSync(`${root}/${path}`);
    } catch {
      return []; // 已删未提交，或指向目录的软链
    }
    if (bytes.includes(0)) return [];
    return bytes
      .toString("utf8")
      .split("\n")
      .flatMap((line, index) => secretRulesIn(path, line).map((rule) => `${path}:${index + 1}  ${rule}`));
  });
}

/** 某个起点之后，每个提交新增的行。参数是 `git log -p -U0` 的输出。 */
export function scanPatch(patch) {
  const found = [];
  let commit = "";
  let path = "";
  let number = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("commit ")) commit = line.slice(7, 15);
    else if (line.startsWith("+++ ")) path = line.slice(4).replace(/^b\//, "");
    else if (line.startsWith("@@ ")) number = Number(/\+(\d+)/.exec(line)?.[1] ?? 0);
    else if (line.startsWith("+")) {
      for (const rule of secretRulesIn(path, line.slice(1))) found.push(`${commit} ${path}:${number}  ${rule}`);
      number += 1;
    }
  }
  return found;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const since = process.argv[2] === "--since" ? process.argv[3] : null;
  const found = [
    ...scanFiles(),
    ...(since ? scanPatch(git("log", "-p", "-U0", "--no-color", "--no-ext-diff", `${since}..HEAD`)) : []),
  ];
  if (found.length > 0) {
    console.error(`疑似密钥或私人信息 ${found.length} 处（不打印内容）：\n  ${found.join("\n  ")}`);
    console.error("是真钥匙：先去发钥匙的后台作废它、换一把新的，再改掉这里——只删掉这一行没用，公开过的就当已经泄露。");
    process.exit(1);
  }
  console.log(`没有发现密钥${since ? `（含 ${since} 之后的每个提交）` : ""}。`);
}
