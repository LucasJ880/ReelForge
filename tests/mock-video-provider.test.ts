import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { MockVideoProvider } from "../src/lib/video-generation/providers/mock-video-provider";

function mockEnv(t: TestContext, values: Record<string, string>) {
  const originals = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(values)) {
    originals.set(key, process.env[key]);
    process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of originals) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test("MockProvider：external id 自包含，换实例后仍能恢复状态", async (t) => {
  mockEnv(t, {
    MOCK_LATENCY_MS: "0",
    MOCK_OUTPUT_VIDEO_URL: "https://cdn.test/mock.mp4",
  });
  const first = new MockVideoProvider();
  const created = await first.createVideoJob({
    prompt: "deterministic template prompt",
    seed: 42,
    mockHints: { briefId: "batch_restart" },
  });
  const afterRestart = new MockVideoProvider();
  const result = await afterRestart.getVideoJobStatus(created.providerJobId);
  assert.equal(result.normalizedStatus, "succeeded");
  assert.equal(result.videoUrl, "https://cdn.test/mock.mp4");
});

test("MockProvider：processing 进度来自真实 elapsed/latency", async (t) => {
  mockEnv(t, {
    MOCK_LATENCY_MS: "10000",
    MOCK_LATENCY_JITTER: "0",
  });
  const provider = new MockVideoProvider();
  const created = await provider.createVideoJob({
    prompt: "template only",
    seed: 1,
    mockHints: { briefId: "batch_progress" },
  });
  const result = await provider.getVideoJobStatus(created.providerJobId);
  assert.equal(result.normalizedStatus, "processing");
  assert.ok((result.progress ?? -1) >= 0);
  assert.ok((result.progress ?? 100) < 100);
});
