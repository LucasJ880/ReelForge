import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { imageConfigDefault } from "next/dist/shared/lib/image-config";
import { ImageConfigContext } from "next/dist/shared/lib/image-config-context.shared-runtime";
import { hasRemoteMatch } from "next/dist/shared/lib/match-remote-pattern";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import nextConfig, { pictureSettings, storeHost } from "../next.config";
import { StoredPicture } from "../src/components/ui/stored-picture";
import { ownBlobPublicHost } from "../src/lib/providers/openai-vision-inline";

const HOST = "shopstore.public.blob.vercel-storage.com";
const PHOTO = `https://${HOST}/uploads/u1/mug.png`;

function render(src: string, host = HOST): string {
  const before = process.env.AIVORA_STORE_HOST;
  process.env.AIVORA_STORE_HOST = host;
  try {
    return renderToStaticMarkup(
      React.createElement(
        ImageConfigContext.Provider,
        { value: { ...imageConfigDefault, ...pictureSettings(host) } as React.ContextType<typeof ImageConfigContext> },
        React.createElement(StoredPicture, { src, alt: "Mug", fill: true, sizes: "72px" }),
      ),
    );
  } finally {
    if (before === undefined) delete process.env.AIVORA_STORE_HOST;
    else process.env.AIVORA_STORE_HOST = before;
  }
}

test("存储的主机名：构建配置里算的和服务端认的是同一个", () => {
  for (const token of ["vercel_blob_rw_ShopStore_abc123", " vercel_blob_rw_shopstore_x ", "vercel_blob_rw__x", "vercel_blob_rw_shop-store_x", "something-else", "", undefined]) {
    assert.equal(storeHost(token) || null, ownBlobPublicHost({ BLOB_READ_WRITE_TOKEN: token }), String(token));
  }
  assert.equal(storeHost("vercel_blob_rw_ShopStore_abc123"), HOST);
});

test("只缩自己存储里的图：别人的存储、别的网站、不加密的地址、带参数的都不收；没配存储就一张也不收", () => {
  const allowed = (url: string, host = HOST) => hasRemoteMatch([], pictureSettings(host).remotePatterns ?? [], new URL(url));
  assert.ok(allowed(PHOTO));
  for (const url of [
    "https://otherstore.public.blob.vercel-storage.com/uploads/u1/mug.png",
    `https://${HOST}.example.com/uploads/u1/mug.png`,
    `http://${HOST}/uploads/u1/mug.png`,
    `${PHOTO}?v=2`,
    "https://example.com/mug.png",
  ]) assert.ok(!allowed(url), url);
  assert.ok(!allowed(PHOTO, ""));
  assert.deepEqual(nextConfig.images, pictureSettings(nextConfig.env?.AIVORA_STORE_HOST ?? ""), "页面问的和服务端收的是同一个主机名");
});

test("自己存储里的照片取小图；本机刚选的、老地址的、没配存储的环境，放原图", () => {
  const small = render(PHOTO);
  const address = `/_next/image?url=${encodeURIComponent(PHOTO)}&amp;w=`;
  assert.ok(small.includes(`srcSet="${address}96&amp;q=75 96w, ${address}160&amp;q=75 160w, `), small);
  assert.doesNotMatch(small, /src="https:/);
  for (const [src, host] of [["blob:https://aivora.example/1", HOST], ["https://old-supplier.example/cover.jpg", HOST], [PHOTO, ""]]) {
    const original = render(src, host);
    assert.ok(original.includes(`src="${src}"`), src);
    assert.doesNotMatch(original, /_next\/image/);
  }
});

test("成品库、商品、新建视频这几处的照片和画面都走它，没有直接放原图的", () => {
  for (const folder of ["library", "products", "video-generation"]) {
    const dir = path.join(process.cwd(), "src/components", folder);
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".tsx"))) {
      /// 抖音发布包的封面是拿去发布的那一张，照原图给
      if (file === "douyin-publish-kit.tsx") continue;
      const source = readFileSync(path.join(dir, file), "utf8");
      assert.doesNotMatch(source, /<img\b|from "next\/image"/, `${folder}/${file}`);
    }
  }
});
