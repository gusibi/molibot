import assert from "node:assert/strict";
import test from "node:test";
import {
  MINIAPP_HOST_CAPABILITY_PROTOCOL,
  parseMiniAppHostCapabilityMessage
} from "$lib/shared/miniappHostCapability.js";

test("accepts bounded audio capture requests", () => {
  const parsed = parseMiniAppHostCapabilityMessage({
    protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
    version: 1,
    requestId: "request_1",
    action: "audio.start",
    meetingId: "meeting_1",
    trackId: "microphone"
  });
  assert.equal(parsed.ok, true);

  for (const action of ["audio.pause", "audio.resume"] as const) {
    const transition = parseMiniAppHostCapabilityMessage({
      protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
      version: 1,
      requestId: `request_${action.replace(".", "_")}`,
      action
    });
    assert.equal(transition.ok, true, `${action} must be a first-class host action`);
  }

  const fileSave = parseMiniAppHostCapabilityMessage({
    protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
    version: 1,
    requestId: "request_save_1",
    action: "file.save",
    filename: "test_note.png",
    dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
  });
  assert.equal(fileSave.ok, true, "file.save must be a valid host capability request");
});

test("rejects unknown actions, versions, and malformed identifiers", () => {
  for (const message of [
    { protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL, version: 2, requestId: "r", action: "audio.stop" },
    { protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL, version: 1, requestId: "r", action: "filesystem.write" },
    { protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL, version: 1, requestId: "r", action: "audio.start", meetingId: "../x", trackId: "mic" }
  ]) {
    assert.equal(parseMiniAppHostCapabilityMessage(message).ok, false);
  }
});


test("accepts audio source and bounded caption window requests", () => {
  const sourced = parseMiniAppHostCapabilityMessage({
    protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
    version: 1,
    requestId: "request_source",
    action: "audio.start",
    meetingId: "meeting_1",
    trackId: "track_1",
    source: "system"
  });
  assert.equal(sourced.ok, true);
  if (sourced.ok && sourced.value.action === "audio.start") assert.equal(sourced.value.source, "system");

  const invalidSource = parseMiniAppHostCapabilityMessage({
    protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
    version: 1,
    requestId: "request_bad_source",
    action: "audio.start",
    meetingId: "meeting_1",
    trackId: "track_1",
    source: "desktop"
  });
  assert.equal(invalidSource.ok, false);

  const captions = parseMiniAppHostCapabilityMessage({
    protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
    version: 1,
    requestId: "request_captions",
    action: "captions.show",
    title: "Weekly sync",
    lines: [
      { speaker: "Alice", text: "Hello", translation: "你好" },
      { text: "Second line" }
    ]
  });
  assert.equal(captions.ok, true);
  if (captions.ok && captions.value.action === "captions.show") {
    assert.equal(captions.value.lines.length, 2);
    assert.equal(captions.value.lines[0].translation, "你好");
  }

  assert.equal(parseMiniAppHostCapabilityMessage({
    protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
    version: 1,
    requestId: "request_hide",
    action: "captions.hide"
  }).ok, true);

  for (const lines of [[], Array.from({ length: 5 }, () => ({ text: "x" })), [{ text: "" }], [{ text: "x".repeat(601) }]]) {
    assert.equal(parseMiniAppHostCapabilityMessage({
      protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
      version: 1,
      requestId: "request_bad_captions",
      action: "captions.show",
      lines
    }).ok, false);
  }
});
