import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * 仓库是公开的，谁都能提 PR、CI 会跑他改过的代码。所以这份工作流里不能有任何钥匙，也不能碰生产；
 * 拆成几份跑的测试，合起来要正好是 npm test 那一套。
 */

const workflow = readFileSync(".github/workflows/ci.yml", "utf8");
/// 注释里会提到 Secret 和部署，只看真正执行的部分
const steps = workflow.replace(/^\s*#.*$/gm, "");
const manifest = JSON.parse(readFileSync("package.json", "utf8"));

test("CI 里没有钥匙、没有生产地址、不部署，令牌只读", () => {
  assert.doesNotMatch(steps, /\$\{\{[^}]*\b(?:secrets|github\.token)\b/);
  assert.doesNotMatch(steps, /DATABASE_URL|CRON_SECRET|_TOKEN|vercel|migrate|db:|pull_request_target/i);
  assert.match(steps, /\npermissions:\n {2}contents: read\n/);
  assert.equal(steps.match(/permissions:/g)?.length, 1, "单个任务不另外放宽权限");
  assert.equal(
    steps.match(/persist-credentials: false/g)?.length,
    steps.match(/actions\/checkout@/g)?.length,
    "取完代码就把令牌扔掉",
  );
});

test("装依赖时不跑安装脚本：被投毒的新版本大多靠它在安装那一刻就执行", () => {
  const installs = steps.match(/npm (?:ci|install)\b.*/g) ?? [];
  assert.ok(installs.length > 0);
  assert.ok(installs.every((command) => command.startsWith("npm ci --ignore-scripts")), installs.join("\n"));
});

test("测试拆成几份，合起来就是 npm test；份数和除数一致，Node 版本和 package.json 一致", () => {
  const parts = steps.match(/part: \[([\d, ]+)\]/)?.[1].split(",").map(Number) ?? [];
  const command = steps.match(/node --import tsx --test --test-shard=\$\{\{ matrix\.part \}\}\/(\d+) (.+)/);
  assert.deepEqual(parts, Array.from({ length: Number(command?.[1]) }, (_, index) => index + 1));
  assert.equal(`node --import tsx --test ${command?.[2]}`, manifest.scripts.test);
  for (const script of ["typecheck", "lint"]) {
    assert.ok(manifest.scripts[script] && steps.includes(`run: npm run ${script}\n`), script);
  }
  const versions = new Set([...steps.matchAll(/node-version: "(\d+)"/g)].map(([, version]) => `${version}.x`));
  assert.deepEqual([...versions], [manifest.engines.node]);
});

test("每个 PR 都跑，合进 main 之后再跑一遍；PR 的分支不会同时跑两遍", () => {
  assert.match(steps, /\non:\n {2}pull_request: \{\}\n {2}push:\n {4}branches: \[main\]\n/);
});
