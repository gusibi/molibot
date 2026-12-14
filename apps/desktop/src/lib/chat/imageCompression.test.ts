import assert from "node:assert/strict";
import test from "node:test";
import { compressedFileName, fitWithin, isCompressibleImage } from "./imageCompression";

test("only large raster images are re-encoded", () => {
  const large = (type: string, size: number) => ({ type, size });
  assert.equal(isCompressibleImage(large("image/png", 2_500_000)), true);
  assert.equal(isCompressibleImage(large("image/jpeg", 800_000)), true);
  assert.equal(isCompressibleImage(large("image/webp", 512 * 1024)), false);
  assert.equal(isCompressibleImage(large("image/png", 100_000)), false);
  // Animation and vector formats stay untouched.
  assert.equal(isCompressibleImage(large("image/gif", 5_000_000)), false);
  assert.equal(isCompressibleImage(large("image/svg+xml", 5_000_000)), false);
  assert.equal(isCompressibleImage(large("application/pdf", 5_000_000)), false);
});

test("scaling fits the long edge without upscaling", () => {
  assert.deepEqual(fitWithin(4000, 2000, 2048), { width: 2048, height: 1024 });
  assert.deepEqual(fitWithin(2880, 1800, 2048), { width: 2048, height: 1280 });
  assert.deepEqual(fitWithin(1000, 500, 2048), { width: 1000, height: 500 });
  assert.deepEqual(fitWithin(0, 500, 2048), { width: 0, height: 0 });
});

test("encoded files keep a matching extension and are renamed otherwise", () => {
  assert.equal(compressedFileName("Screenshot 2026.png", "image/jpeg"), "Screenshot 2026.jpg");
  assert.equal(compressedFileName("photo.jpeg", "image/jpeg"), "photo.jpeg");
  assert.equal(compressedFileName("shot.webp", "image/png"), "shot.png");
  assert.equal(compressedFileName("shot.png", "image/png"), "shot.png");
  assert.equal(compressedFileName("clip", "image/jpeg"), "clip.jpg");
});
