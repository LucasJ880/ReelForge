import assert from "node:assert/strict";
import test from "node:test";
import {
  detectMediaMime,
  validateMediaMagicBytes,
} from "../src/lib/upload/media-file-validation";

test("magic-byte validation accepts supported real signatures and rejects spoofed images", () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(detectMediaMime(png), "image/png");
  assert.deepEqual(validateMediaMagicBytes(png, "image/png"), {
    ok: true,
    detected: "image/png",
  });
  const spoof = new TextEncoder().encode("<script>alert(1)</script>");
  assert.equal(validateMediaMagicBytes(spoof, "image/png").ok, false);
});

test("shared upload validator accepts ISO media container for MP4 video and M4A audio", () => {
  const ftyp = Uint8Array.from([
    0x00, 0x00, 0x00, 0x18,
    0x66, 0x74, 0x79, 0x70,
    0x69, 0x73, 0x6f, 0x6d,
  ]);
  assert.equal(validateMediaMagicBytes(ftyp, "video/mp4").ok, true);
  assert.equal(validateMediaMagicBytes(ftyp, "audio/x-m4a").ok, true);
  assert.equal(validateMediaMagicBytes(ftyp, "image/png").ok, false);
});
