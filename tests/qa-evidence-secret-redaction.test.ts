import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

import { scanFiles, scanPatch, secretRulesIn } from "../scripts/scan-secrets.mjs";

test("QA browser evidence never persists signed TOS URLs or credential identifiers", async () => {
  const evidence = await readFile("qa/evidence/phase0-route-scan.json", "utf8");

  assert.doesNotMatch(evidence, /ark-acg-cn-beijing\.tos-cn-beijing\.volces\.com/);
  assert.doesNotMatch(evidence, /X-Tos-(?:Credential|Signature|Security-Token)=/i);
  assert.doesNotMatch(evidence, /AKLT[A-Za-z0-9%_-]{12,}/);
  assert.match(evidence, /https:\/\/redacted\.invalid\/expired-tos-signed-url/);
});

/**
 * 仓库是公开的：代码、验收记录、文档里都不留密钥、登录态、能直接打开客户文件的链接、真人的私人邮箱。
 * 规则只有一份（scripts/scan-secrets.mjs），CI 里单独跑的也是它。下面的样本运行时才拼起来，免得这个文件自己撞上规则。
 */
const random = "4Kd9sX2mQ7vB1nR8tL5wZ3yC6hJ0pF4gA2eU7iO9";
const samples: Array<[rule: string, path: string, line: string]> = [
  ["openai-or-supplier-key", ".env.example", `OPENAI_API_KEY=sk-${"proj-"}${random}${random}`],
  ["cloud-access-key", "scripts/x.ts", `const id = "${"AKIA"}ABCDEFGH23456789"`],
  ["github-token", "README.md", `token ${"ghp_"}${random}`],
  ["storage-token", "docs/a.md", `BLOB=${"vercel_blob_rw_"}Store1234_${random}`],
  ["private-key", "certs/a.txt", `-----BEGIN RSA ${"PRIVATE"} KEY-----`],
  ["session-token", "qa/run.json", `cookie: next-auth.session-token=${"eyJ"}${random}..${random}.${random}`],
  ["database-password", ".env.example", `PASS=${"npg_"}${random.slice(0, 12)}`],
  ["database-address-with-password", "docs/a.md", `${"postgres"}://app:${random.slice(0, 16)}@ep-x.us-east-1.aws.neon.tech/db`],
  ["named-secret", "src/a.ts", `webhookSecret: "${random.slice(0, 32)}"`],
  ["named-secret", "docs/a.md", `| CRON_SECRET | \`${random.slice(0, 32)}\` |`],
  ["openai-or-supplier-key", "docs/a.md", `curl with sk-${random.slice(0, 24)}`],
  ["token-in-command", "docs/a.md", `curl -H "Authorization: Bearer ${random.slice(0, 24)}"`],
  ["token-in-command", "scripts/a.sh", `vercel pull --token ${random.slice(0, 20)}`],
  ["written-password", "scripts/a.ts", `const login = { password: "${random.slice(0, 7)}!" };`],
  ["stored-file-link", "docs/log.jsonl", `{"video":"https://abcdefgh12345678.public.${"blob"}.vercel-storage.com/final-videos/a.mp4"}`],
  ["personal-email", "qa/scan.json", `"text":"Jane jane.doe@${"gmail"}.com"`],
  ["database-branch-id", "docs/a.md", "restored from `br-quiet-river-a1b2c3d4`"],
];

test("密钥扫描：每条规则都认得出样本", () => {
  for (const [rule, path, line] of samples) {
    assert.ok(secretRulesIn(path, line).includes(rule), rule);
  }
});

test("密钥扫描：占位、手写的假值、公开首页自己的素材地址不误报", () => {
  for (const [path, line] of [
    [".env.example", "OPENAI_API_KEY=sk-proj-your-key-here"],
    [".env.example", 'DATABASE_URL="postgresql://user:password@host/db?sslmode=require"'],
    ["tests/a.test.ts", 'process.env.MACHINE_VIDEO_API_TOKEN = "never-a-real-token-for-tests"'],
    ["scripts/a.ts", "postgresql://postgres:postgres123456@127.0.0.1:5432/app"],
    ["src/lib/config/landing-media.ts", `https://abcdefgh12345678.public.${"blob"}.vercel-storage.com/home/a.mp4`],
    ["docs/a.md", "写信到 support@shop.example；成片在对象存储"],
    ["docs/a.md", 'curl -H "Authorization: Bearer $CRON_SECRET"'],
    ["src/a.ts", 'password: "Choose at least 8 characters"'],
    ["tests/a.test.ts", 'password: "offline-Pass-2026"'],
  ]) {
    assert.deepEqual(secretRulesIn(path, line), [], `${path} should pass`);
  }
});

test("密钥扫描：后一个提交删掉了，前一个提交里的照样报，而且只报位置", () => {
  const key = `sk-${"proj-"}${random}${random}`;
  const patch = [
    "commit 1111111122222222",
    "+++ b/src/config.ts",
    "@@ -3,0 +7,2 @@",
    "+// how we connect",
    `+const key = "${key}";`,
    "commit 3333333344444444",
    "+++ b/src/config.ts",
    "@@ -8 +8 @@",
    `-const key = "${key}";`,
    "+const key = process.env.KEY;",
  ].join("\n");
  const found = scanPatch(patch);
  assert.ok(found.length > 0);
  for (const line of found) {
    assert.match(line, /^11111111 src\/config\.ts:8 {2}[a-z-]+$/);
  }
});

test("🔴 现在的仓库里一处都没有", () => {
  assert.deepEqual(scanFiles(), [], "positions only; rotate the key before editing the file");
});
