import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { uploadBlobSuccessSchema } from "../src/lib/contracts/upload-blob";
import { DEFAULT_CREATE_OPTIONS } from "../src/lib/create/create-draft";
import { filmRequest, storyboardRequestBody } from "../src/lib/create/creation-request";
import { PHOTO } from "./helpers/create-page";

test("upload succeeds without invoking AI review", async () => {
  /// 另一条当时一起守着的路由（/api/product-images）2026-11-16 随产品图工作台删除
  const uploadRoute = await readFile("src/app/api/upload/blob/route.ts", "utf8");

  assert.doesNotMatch(uploadRoute, /reviewMediaOrThrow/);
  assert.match(uploadRoute, /createOwnedMediaAsset/);

  const response = uploadBlobSuccessSchema.parse({
    ok: true,
    asset: {
      id: "asset-owned-by-server",
      url: "https://assets.example.test/uploads/reference.png",
      mimeType: "image/png",
      width: 1,
      height: 1,
    },
  });
  assert.equal(response.ok, true);
  assert.ok(response.asset.id);
});

test("media asset persistence hashes bytes and inspects image dimensions", async () => {
  const {
    __setMediaAssetRepositoryForTests,
    createOwnedMediaAsset,
  } = await import("../src/lib/services/media-asset-service");

  const writes: Array<Record<string, unknown>> = [];
  __setMediaAssetRepositoryForTests({
    async create(args) {
      writes.push(args.data);
      return {
        id: "asset-1",
        ...args.data,
        createdAt: new Date("2026-07-22T19:00:00.000Z"),
        updatedAt: new Date("2026-07-22T19:00:00.000Z"),
      };
    },
    async findMany() {
      return [];
    },
  });

  try {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );
    const asset = await createOwnedMediaAsset({
      userId: "user-a",
      storageKey: "uploads/user-a/reference.png",
      url: "https://assets.example.test/uploads/user-a/reference.png",
      mimeType: "image/png",
      bytes: png,
    });

    assert.equal(asset.width, 1);
    assert.equal(asset.height, 1);
    /// 还靠方向标记摆正的图（转不了的、以前传的）：记的是看上去的宽高
    const sharp = (await import("sharp")).default;
    const flagged = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#b0522a" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const sideways = await createOwnedMediaAsset({ userId: "user-a", storageKey: "uploads/user-a/flagged.jpg", url: "https://assets.example.test/f.jpg", mimeType: "image/jpeg", bytes: flagged });
    assert.deepEqual([sideways.width, sideways.height], [30, 40]);
    assert.equal(writes[0]?.byteSize, png.byteLength);
    assert.equal(
      writes[0]?.sha256,
      "431ced6916a2a21a156e38701afe55bbd7f88969fbbfc56d7fe099d47f265460",
    );
  } finally {
    __setMediaAssetRepositoryForTests(null);
  }
});

test("active creation upload consumers use the server-issued asset ID", async () => {
  const [xhr, uploadAssets] = await Promise.all([
    readFile("src/lib/upload/blob-xhr.ts", "utf8"),
    readFile("src/components/personal/upload-assets.ts", "utf8"),
  ]);

  /// 10-30 起直传 + 登记（ticket → Blob → complete），两条路径都经 toUploadResult 取服务端资产 ID
  assert.match(xhr, /const asset = payload\.asset;/);
  assert.match(xhr, /if \(!asset\?\.id \|\| !asset\.url \|\| !asset\.mimeType\) return null;/);
  assert.match(xhr, /assetId: asset\.id,[\s\S]*url: asset\.url/);
  assert.doesNotMatch(xhr, /!payload\.url/);

  assert.match(uploadAssets, /assetId: asset\.id/);
  assert.match(uploadAssets, /id: asset\.id/);
  assert.match(uploadAssets, /url: asset\.url/);

  /// 创作页交上去的两份请求带的都是素材 id；出片那份不带地址，由服务端按归属去查
  const content = { prompt: "婴儿纱布口水巾，三条一包。", photos: [PHOTO], options: DEFAULT_CREATE_OPTIONS, spokenLanguage: "zh-CN" as const };
  assert.deepEqual(storyboardRequestBody(content, null).sourceAssetIds, [PHOTO.assetId]);
  const film = filmRequest(content, { logoAssetId: null, endCardPackage: null });
  assert.deepEqual(film.attachments.map((entry) => entry.assetId), [PHOTO.assetId]);
  assert.ok(!JSON.stringify(film).includes(PHOTO.url));
});
