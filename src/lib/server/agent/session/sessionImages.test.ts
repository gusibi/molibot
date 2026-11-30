import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { MomRuntimeStore } from "./store.js";
import { materializeSessionImages } from "./sessionImages.js";

test("new messages and compactions share one image across log and snapshot", t => {
  const dir = mkdtempSync(join(tmpdir(), "molibot-session-images-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new MomRuntimeStore(dir);
  const id = "s-image";
  const bytes = Buffer.from("session-image-fixture");
  const data = bytes.toString("base64");
  const message = { role: "toolResult" as const, toolCallId: "1", toolName: "read", isError: false,
    timestamp: 1, content: [{ type: "image" as const, mimeType: "image/png", data }] };
  const entry = store.appendContextMessage("chat", message, id);
  const file = store.getSessionEntriesPath("chat", id);
  const header = readFileSync(file, "utf8").split("\n")[0];
  for (let i = 0; i < 6; i++) store.appendCompaction("chat", "summary", [message], 100, 50, 1, "manual", id);
  assert.equal(readFileSync(file, "utf8").includes(data), false);
  assert.equal(readFileSync(file.replace(/\.jsonl$/, ".json"), "utf8").includes(data), false);
  const images = file.replace(/\.jsonl$/, ".images");
  const [digest] = readdirSync(images);
  assert.equal(readdirSync(images).length, 1);
  assert.deepEqual(readFileSync(join(images, digest)), bytes);
  const reopened = new MomRuntimeStore(dir);
  assert.deepEqual(reopened.loadContext("chat", id).at(-1), message);
  reopened.forkSessionBeforeEntry("chat", id, entry, "child");
  reopened.deleteSessionArtifacts("chat", id);
  assert.deepEqual(reopened.loadContext("chat", "child"), [message]);
  const legacy = header + "\n" + JSON.stringify({ type: "message", id: "old", message }) + "\n";
  writeFileSync(file, legacy);
  assert.deepEqual(reopened.loadContext("chat", id), [message]);
  assert.equal(readFileSync(file, "utf8"), legacy);
});

test("a corrupt image fails on access without resetting the session log", t => {
  const dir = mkdtempSync(join(tmpdir(), "molibot-session-images-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new MomRuntimeStore(dir);
  const image = { type: "image" as const, data: "YWJj", mimeType: "image/png" };
  store.appendContextMessage("chat", { role: "user", content: [image], timestamp: 1 }, "session");
  const file = store.getSessionEntriesPath("chat", "session");
  const log = readFileSync(file, "utf8");
  const images = file.replace(/\.jsonl$/, ".images");
  const [digest] = readdirSync(images);
  writeFileSync(join(images, digest), "corrupt");
  assert.throws(() => JSON.stringify(store.loadContext("chat", "session")), /checksum mismatch/);
  const [historicalMessage] = store.loadContext("chat", "session");
  assert.equal(historicalMessage?.role, "user");
  assert.throws(() => materializeSessionImages(historicalMessage), (error: unknown) =>
    error instanceof Error && error.message === "Failed to restore a historical session image"
    && error.cause instanceof Error && error.cause.message === "Session image checksum mismatch");
  assert.equal(readFileSync(file, "utf8"), log);
});

test("saving an initial image context writes exactly one model message", t => {
  const dir = mkdtempSync(join(tmpdir(), "molibot-session-images-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new MomRuntimeStore(dir);
  const message = { role: "user" as const, timestamp: 1,
    content: [{ type: "image" as const, mimeType: "image/png", data: "YWJj" }] };
  store.saveContext("chat", [message], "session");
  assert.deepEqual(new MomRuntimeStore(dir).loadContext("chat", "session"), [message]);
});
