/**
 * 把拍好的原片取回来：断一下就地再取，没收全不当成收好了，地址失效不白等。
 * 真的起一个本机服务器，按次数断线 / 报 503 / 少给字节。
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { ClipSourceGoneError, downloadToFile, setDownloadRetryDelaysForTests } from "../src/lib/media/clip-download";
import { createMediaBudget, StitchBudgetExceededError } from "../src/lib/media/stitch-pipeline";
import { isClipUnusable } from "../src/lib/video-generation/stitch-failure";

const CLIP = Buffer.alloc(200_000, 7);
type Answer = (req: IncomingMessage, res: ServerResponse) => void;

const whole: Answer = (_req, res) => {
  res.writeHead(200, { "content-length": CLIP.length });
  res.end(CLIP);
};
const status = (code: number): Answer => (_req, res) => {
  res.writeHead(code);
  res.end();
};
/** 说好给全部，传到一半就断。 */
const droppedHalfway: Answer = (_req, res) => {
  res.writeHead(200, { "content-length": CLIP.length });
  res.write(CLIP.subarray(0, 50_000));
  setTimeout(() => res.destroy(), 10);
};
/** 少给一大截，却客客气气地收了尾。 */
const cutShort: Answer = (req) => {
  req.socket.write(`HTTP/1.1 200 OK\r\nContent-Length: ${CLIP.length}\r\nConnection: close\r\n\r\n`);
  req.socket.end(CLIP.subarray(0, 50_000));
};
const refused: Answer = (req) => void req.socket.destroy();

/** 第 n 次请求按第 n 个回答，用完了一直用最后一个。 */
async function serve(t: TestContext, ...answers: Answer[]) {
  let requests = 0;
  const server = createServer((req, res) => {
    const answer = answers[Math.min(requests, answers.length - 1)];
    requests += 1;
    answer(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const dir = mkdtempSync(path.join(tmpdir(), "clip-download-"));
  const logs: string[] = [];
  t.mock.method(console, "warn", (line: string) => void logs.push(line));
  t.after(setDownloadRetryDelaysForTests([0, 0, 0]));
  t.after(() => {
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/clip.mp4?signature=secret`,
    dest: path.join(dir, "in.mp4"),
    requests: () => requests,
    logs,
  };
}

test("断线、报 503、少给字节：都就地再取，最后收到完整的原片", async (t) => {
  const source = await serve(t, refused, status(503), cutShort, whole);
  await downloadToFile(source.url, source.dest, { index: 0 });
  assert.equal(source.requests(), 4);
  assert.deepEqual(readFileSync(source.dest), CLIP);
  assert.equal(source.logs.length, 3);
  assert.doesNotMatch(source.logs.join("\n"), /secret|http:/, "日志里不带地址");
});

test("一直断：再试三次后报错，不留半个文件", async (t) => {
  const source = await serve(t, droppedHalfway);
  await assert.rejects(downloadToFile(source.url, source.dest, { index: 2 }), (error: Error) => {
    assert.match(error.message, /clip #2/);
    assert.doesNotMatch(error.message, /secret|http:/);
    assert.equal(isClipUnusable(error.message), false, "过一会儿还能再来");
    return true;
  });
  assert.equal(source.requests(), 4);
  assert.equal(existsSync(source.dest), false);
});

test("地址已经失效（401 / 403 / 404 / 410）：不就地再取，认得出是片段拿不到了", async (t) => {
  for (const code of [401, 403, 404, 410]) {
    await t.test(String(code), async (t) => {
      const source = await serve(t, status(code));
      await assert.rejects(downloadToFile(source.url, source.dest, { index: 0 }), (error: Error) => {
        assert.ok(error instanceof ClipSourceGoneError);
        assert.equal(isClipUnusable(error.message), true);
        return true;
      });
      assert.equal(source.requests(), 1);
    });
  }
});

test("Logo 这类点缀只试一次，不拿成片的时间去等", async (t) => {
  const source = await serve(t, status(503), whole);
  await assert.rejects(downloadToFile(source.url, source.dest, { index: 0, once: true }), /503/);
  assert.equal(source.requests(), 1);
});

test("函数剩的时间用完了还没取完：算时间不够，不算下载失败", async (t) => {
  const source = await serve(t, (_req, res) => {
    res.writeHead(200, { "content-length": CLIP.length });
    res.write(CLIP.subarray(0, 1000));
    /// 之后一直不给：正文读到一半卡住
  });
  const now = Date.now();
  const budget = createMediaBudget({ deadlineAt: now + 3_300, reserveMs: 0 });
  await assert.rejects(downloadToFile(source.url, source.dest, { index: 0, budget }), StitchBudgetExceededError);
  assert.equal(source.requests(), 1);
});
