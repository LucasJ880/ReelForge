/** 商品照片上传前看一眼：看文件头，不信名字和类型；iPhone 的 HEIC 要明说怎么换成 JPG。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { ProductPhotoField } from "../src/components/video-generation/product-photo-field";
import { photoRoom, type PhotoSlot, type ProductPhotos } from "../src/components/video-generation/use-product-photos";
import { DEFAULT_CREATE_OPTIONS } from "../src/lib/create/create-draft";
import { photoConcern, PRODUCT_IMAGES_USED, productPhotoAsset, productPhotoProblem, SHARP_ENOUGH_PX } from "../src/lib/create/product-photo";
import { MAX_UPLOAD_BYTES } from "../src/lib/upload/upload-policy";
import { DIRECTOR_LINE_MAX_PHOTOS } from "../src/lib/video-generation/director-line";
import { PHOTO, renderApp, renderCreatePage, textOf } from "./helpers/create-page";

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d];
const box = (brand: string) => [0, 0, 0, 24, ...Buffer.from(`ftyp${brand}`), 0, 0, 0, 0];
const slot = (over: Partial<PhotoSlot> = {}): PhotoSlot => ({ key: "k", asset: null, previewUrl: null, fileName: "a.jpg", progress: 0, problem: null, slow: false, concern: null, ...over });
const file = (bytes: number[], name: string, type = "") => new File([new Uint8Array(bytes)], name, { type });

test("能用的照片：JPG、PNG、WebP；手机不报类型、后缀和内容对不上都不影响", async () => {
  assert.equal(await productPhotoProblem(file(JPEG, "mug.jpg", "image/jpeg")), null);
  assert.equal(await productPhotoProblem(file(JPEG, "wechat.png", "image/png")), null);
  assert.equal(await productPhotoProblem(file(PNG, "photo", "")), null);
  const webp = [...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBPVP8 ")];
  assert.equal(await productPhotoProblem(file(webp, "mug.webp", "image/webp")), null);
});

test("HEIC 单独说；改了后缀的 HEIC 也认得出来", async () => {
  assert.equal(await productPhotoProblem(file(box("heic"), "IMG_0231.HEIC", "image/heic")), "FILE_HEIC");
  assert.equal(await productPhotoProblem(file(box("mif1"), "IMG_0231.jpg", "image/jpeg")), "FILE_HEIC");
  assert.equal(await productPhotoProblem(file([1, 2, 3], "IMG_0231.heif", "")), "FILE_HEIC");
});

test("不是照片的、空的、太大的各说各的", async () => {
  assert.equal(await productPhotoProblem(file(box("isom"), "clip.mp4", "video/mp4")), "FILE_TYPE_NOT_SUPPORTED");
  assert.equal(await productPhotoProblem(file([...Buffer.from("%PDF-1.7")], "list.jpg", "image/jpeg")), "FILE_TYPE_NOT_SUPPORTED");
  /// 空文件多半是没下载完的云端占位：有自己的说法，不说成「格式不对」（它明明叫 .jpg）
  assert.equal(await productPhotoProblem(file([], "empty.jpg", "image/jpeg")), "FILE_EMPTY");
  const huge = file(JPEG, "huge.jpg", "image/jpeg");
  Object.defineProperty(huge, "size", { value: MAX_UPLOAD_BYTES + 1 });
  assert.equal(await productPhotoProblem(huge), "FILE_TOO_LARGE");
});

test("传好的照片进创作请求：标成商品图，文件名按顺序编号", () => {
  const photo = { id: "asset-1", url: "https://blob.example.com/a.jpg", mimeType: "image/jpeg", width: 1200, height: 1600 };
  const asset = productPhotoAsset(photo, 1);
  assert.equal(asset.id, "asset-1");
  assert.equal(asset.assetId, "asset-1");
  assert.equal(asset.userAssignedRole, "product_image");
  assert.equal(asset.fileName, "product-image-2");
  assert.equal(asset.width, 1200);
});

test("写脚本、出画面、出片只看前 6 张，所以这里也只收 6 张；以前存了更多的照样带进来，在照片下面如实说", () => {
  assert.equal(PRODUCT_IMAGES_USED, DIRECTOR_LINE_MAX_PHOTOS);
  const page = (count: number) =>
    renderCreatePage("en-US", {
      initial: { prompt: "", options: DEFAULT_CREATE_OPTIONS, photos: Array.from({ length: count }, (_, n) => ({ ...PHOTO, id: `p${n}`, assetId: `p${n}` })) },
    });
  assert.match(page(7), /The first 6 photos are used\./);
  assert.doesNotMatch(page(6), /The first 6/);
  assert.equal(photoRoom(Array.from({ length: 5 }, () => slot())), 1);
  assert.equal(photoRoom(Array.from({ length: 7 }, () => slot())), 0);
});

test("能用、但做出来多半不好看的照片只提醒不拦：短边不到 600 像素算小，几乎全黑算暗", () => {
  assert.equal(SHARP_ENOUGH_PX, 600);
  assert.equal(photoConcern({ width: 480, height: 1600, luma: 120 }), "small");
  assert.equal(photoConcern({ width: 9000, height: 200, luma: 120 }), "small");
  assert.equal(photoConcern({ width: 600, height: 600, luma: 120 }), null);
  assert.equal(photoConcern({ width: 1200, height: 1600, luma: 8 }), "dark");
  assert.equal(photoConcern({ width: 1200, height: 1600, luma: null }), null, "量不了亮度就不说");
  /// 解不开的（后半截是坏的）当场说打不开；每张有问题的照片各说各的，一张一行
  const hook = readFileSync("src/components/video-generation/use-product-photos.ts", "utf8");
  assert.match(hook, /const look = await lookAtPhoto\(file\);\s+if \(look === "broken"\) \{\s+patch\(key, \{ problem: "FILE_DAMAGED" \}\);/);
  const photos = {
    slots: [slot({ key: "a", previewUrl: "blob:a", concern: { kind: "small", px: 480 } }), slot({ key: "b", previewUrl: "blob:b", slow: true }), slot({ key: "c", fileName: "empty.jpg", problem: "FILE_EMPTY" }), slot({ key: "d", fileName: "huge.jpg", problem: "FILE_TOO_LARGE" })],
    assets: [], uploading: true, leftOut: 0, news: null, add() {}, retry() {}, remove() {}, replace() {},
  } as ProductPhotos;
  const html = textOf(renderApp("en-US", React.createElement(ProductPhotoField, { photos, locale: "en-US", disabled: false, missing: false })));
  assert.match(html, /Photo 1 is small \(480 px\)\. A sharper photo gives a better video\./);
  assert.match(html, /empty\.jpg This file is empty, so it probably didn't download completely\./);
  assert.match(html, /huge\.jpg This file is over 100 MB\. Try a smaller version\./);
});
