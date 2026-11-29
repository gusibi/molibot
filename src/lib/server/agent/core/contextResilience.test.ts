import assert from "node:assert/strict";
import test from "node:test";
import { PhotonImage } from "@silvia-odwyer/photon-node";
import { prepareImageForModel } from "../imageRecognition/modelImageInput.js";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import {
  assertProviderPayloadSize,
  enforceContextPayloadByteBudget,
  isContextOverflowError,
  prepareCurrentInputImages,
  removeOrphanToolResultsFromContext
} from "$lib/server/agent/core/runnerHelpers.js";
import { capOversizedMessages } from "$lib/server/agent/session/compaction.js";
import { settleWithCooperativeTimeout } from "$lib/server/agent/core/cooperativeTimeout.js";
import {
  SOFT_TIMEOUT_RUNTIME_NOTICE,
  THINKING_ONLY_EMPTY_RETRY_NOTICE,
  stripTransientRuntimeNoticesFromMessages
} from "$lib/server/agent/core/runtimeNotices.js";

test("removeOrphanToolResultsFromContext heals dangling toolCalls and strips trailing failed assistant turns", () => {
  const context = {
    messages: [
      { role: "user", content: [{ type: "text", text: "run check" }] },
      {
        role: "assistant",
        stopReason: "toolUse",
        content: [
          { type: "toolCall", id: "call_1", name: "bash", arguments: { command: "ls" } },
          { type: "toolCall", id: "call_2", name: "read", arguments: { path: "a.md" } }
        ]
      },
      { role: "toolResult", toolCallId: "call_1", toolName: "bash", content: [{ type: "text", text: "ok" }] },
      // call_2 never returned before abort, followed by a new user turn and a failed assistant turn
      { role: "user", content: [{ type: "text", text: "continue" }] },
      { role: "assistant", stopReason: "error", errorMessage: "400 bad request", content: [] }
    ]
  };

  const repaired = removeOrphanToolResultsFromContext(context);
  const roles = repaired.messages.map((m: { role: string }) => m.role);
  assert.deepEqual(roles, ["user", "assistant", "toolResult", "toolResult", "user"]);
  assert.equal(repaired.messages[3].toolCallId, "call_2");
  assert.equal(repaired.messages[3].isError, true);
});

test("enforceContextPayloadByteBudget strips oldest images first and preserves the newest image when possible", () => {
  const bigImage = "A".repeat(200_000);
  const context = {
    messages: [
      { role: "toolResult", toolCallId: "c1", toolName: "read", content: [{ type: "image", mimeType: "image/png", data: bigImage }] },
      { role: "user", content: [{ type: "text", text: "analyze latest" }, { type: "image", mimeType: "image/png", data: bigImage }] }
    ]
  };

  // Budget allows 1 image (~200KB) but not 2 (~400KB)
  const result = enforceContextPayloadByteBudget(context, 300_000);
  assert.equal(result.strippedImageMessages, 1);
  assert.equal(result.context.messages[0].content[0].type, "text");
  assert.equal(result.context.messages[1].content[1].type, "image");
  // Original context object is untouched
  assert.equal(context.messages[0].content[0].type, "image");
});

test("isContextOverflowError recognizes 413 Request Entity Too Large and capOversizedMessages strips oversized images", () => {
  assert.equal(isContextOverflowError("413 <html><title>413 Request Entity Too Large</title></html>"), true);
  assert.equal(isContextOverflowError("400 Total tokens of image and text exceed max message tokens."), true);

  const hugeBase64 = "B".repeat(500_000);
  const messages = [
    {
      role: "toolResult",
      toolCallId: "c1",
      toolName: "read",
      content: [{ type: "image", mimeType: "image/png", data: hugeBase64 }],
      timestamp: 0
    }
  ] as unknown as AgentMessage[];

  const capped = capOversizedMessages(messages, 10_000);
  assert.equal(capped.cappedCount, 1);
  const content = (capped.messages[0] as unknown as { content: Array<{ type: string; text?: string }> }).content;
  assert.equal(content[0].type, "text");
  assert.match(content[0].text ?? "", /Image omitted by compaction/);
});

test("settleWithCooperativeTimeout triggers softTimeout before deadline and settles cleanly if task finishes", async () => {
  let softFired = false;
  let hardFired = false;
  let resolveRun!: (v: string) => void;
  const run = new Promise<string>((resolve) => { resolveRun = resolve; });

  const outcome = await settleWithCooperativeTimeout(run, {
    timeoutMs: 250,
    softTimeoutMs: 40,
    onSoftTimeout: () => {
      softFired = true;
      setTimeout(() => resolveRun("wrapped-up"), 20);
    },
    onTimeout: () => { hardFired = true; }
  });

  assert.equal(softFired, true);
  assert.equal(hardFired, false);
  assert.deepEqual(outcome, { status: "settled", value: "wrapped-up" });
});

test("stripTransientRuntimeNoticesFromMessages removes soft timeout and thinking-only retry notices", () => {
  const messages = [
    { role: "user", content: [{ type: "text", text: "hello" }], timestamp: 1 },
    { role: "user", content: [{ type: "text", text: SOFT_TIMEOUT_RUNTIME_NOTICE }], timestamp: 2 },
    { role: "user", content: [{ type: "text", text: THINKING_ONLY_EMPTY_RETRY_NOTICE }], timestamp: 3 }
  ] as unknown as AgentMessage[];

  const stripped = stripTransientRuntimeNoticesFromMessages(messages);
  assert.equal(stripped.length, 1);
});

test("payload budgeting retains the current image and rejects oversized serialized requests", () => {
  const current = { role: "user", content: [{ type: "image", data: "A".repeat(2000) }] };
  const control = { role: "user", content: [{ type: "text", text: SOFT_TIMEOUT_RUNTIME_NOTICE }] };
  const context = { messages: [current, control] };
  const result = enforceContextPayloadByteBudget(context, 1024);
  assert.equal(result.context, context);
  assert.ok(result.estimatedBytes > 1024);
  assert.throws(() => assertProviderPayloadSize(result.context, 1024), /413 Request Entity Too Large/);
  const payload = { messages: [], tools: [{ description: "图".repeat(400) }] };
  assert.throws(() => assertProviderPayloadSize(payload, 1024), /413 Request Entity Too Large/);
  assert.doesNotThrow(() => assertProviderPayloadSize(payload, Buffer.byteLength(JSON.stringify(payload))));
});

test("oversized PNGs preserve image dimensions and use a lossless encoding when it fits", () => {
  const pixels = new Uint8Array(128 * 128 * 4);
  let seed = 1;
  for (let index = 0; index < pixels.length; index += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels[index] = seed >>> 24;
    pixels[index + 1] = seed >>> 16;
    pixels[index + 2] = seed >>> 8;
    pixels[index + 3] = 255;
  }
  const source = new PhotonImage(pixels, 128, 128);
  try {
    const png = Buffer.from(source.get_bytes());
    const webpBytes = source.get_bytes_webp().length;
    const jpegBytes = source.get_bytes_jpeg(95).length;
    assert.ok(png.length > webpBytes && webpBytes > jpegBytes);
    const image = { type: "image" as const, mimeType: "image/png", data: png.toString("base64") };

    assert.equal(prepareImageForModel(image, png.length), image);
    const lossless = prepareImageForModel(image, webpBytes);
    assert.equal(lossless.mimeType, "image/webp");
    const decoded = PhotonImage.new_from_byteslice(Buffer.from(lossless.data, "base64"));
    try {
      assert.deepEqual(decoded.get_raw_pixels(), source.get_raw_pixels());
    } finally {
      decoded.free();
    }

    const fallback = prepareImageForModel(image, jpegBytes);
    assert.equal(fallback.mimeType, "image/jpeg");
    const jpeg = PhotonImage.new_from_byteslice(Buffer.from(fallback.data, "base64"));
    try {
      assert.equal(jpeg.get_width(), 128);
      assert.equal(jpeg.get_height(), 128);
    } finally {
      jpeg.free();
    }
    const sourceJpeg = Buffer.from(source.get_bytes_jpeg(100));
    const smallerJpeg = prepareImageForModel({
      type: "image", mimeType: "image/jpeg", data: sourceJpeg.toString("base64")
    }, sourceJpeg.length - 1);
    assert.ok(Buffer.from(smallerJpeg.data, "base64").length < sourceJpeg.length);

    assert.throws(() => prepareImageForModel(image, 32), /413 Image payload/);
    assert.equal(image.mimeType, "image/png");
    assert.equal(image.data, png.toString("base64"));
  } finally {
    source.free();
  }
});

test("current images share the request budget without changing the stored input", () => {
  const tile = new PhotonImage(new Uint8Array(64 * 64 * 4).fill(255), 64, 64);
  let png: Buffer;
  try {
    png = Buffer.from(tile.get_bytes());
  } finally {
    tile.free();
  }
  const image = { type: "image" as const, mimeType: "image/png", data: png.toString("base64") };
  const passthrough = { type: "image" as const, mimeType: "image/jpeg", data: "A".repeat(1024) };
  const context = {
    messages: [{ role: "user", content: [passthrough, image, { ...image }], timestamp: 0 }] as AgentMessage[]
  };
  const estimatedBytes = Buffer.byteLength(JSON.stringify(context));
  const imageSavings = 128;
  const prepared = prepareCurrentInputImages(context, estimatedBytes, 2048, 128 * 1024 + estimatedBytes - imageSavings);
  const content = prepared.messages[0];
  assert.equal(content.role, "user");
  assert.ok(Array.isArray(content.content));
  assert.equal(content.content[0], passthrough);
  assert.ok(Buffer.byteLength(JSON.stringify(prepared)) <= estimatedBytes - imageSavings);
  const original = context.messages[0];
  assert.equal(original.role, "user");
  assert.ok(Array.isArray(original.content));
  assert.equal(original.content[1], image);
});
