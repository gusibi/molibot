import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { agentFileAliases, createSessionFileEvidenceMatcher, createSessionFileReferenceMatcher } from "./agentFileReferences.js";

test("agentFileAliases deduplicates identical channel/bot/chat scopes and matcher stays fast on unreferenced files", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-file-refs-perf-"));
  try {
    const workspaceDir = path.join(root, "sessions", "default");
    mkdirSync(path.join(root, "runtime", "agent-storage-migration"), { recursive: true });
    mkdirSync(path.join(workspaceDir, "attachments"), { recursive: true });

    const sessions = Array.from({ length: 80 }, (_, index) => ({
      agentId: "default",
      targetId: `s-20261031-${index}`,
      source: { channel: "weixin", botId: "weixin-momo-2", chatId: "chat-1@im.wechat", sessionId: `old-${index}` }
    }));

    const files = Array.from({ length: 200 }, (_, index) => ({
      source: `moli-wx/bots/weixin-momo-2/chat-1@im.wechat/attachments/file-${index}.png`,
      target: `sessions/default/attachments/file-${index}.png`
    }));
    const published = Object.fromEntries(files.map((item) => [item.target, true]));

    writeFileSync(
      path.join(root, "runtime", "agent-storage-migration", "manifest.json"),
      JSON.stringify({ phase: "completed", sessions, files, published }),
      "utf8"
    );

    const aliases = agentFileAliases(workspaceDir, { channel: "weixin", botId: "weixin-momo-2", chatId: "chat-1@im.wechat" });
    // With 80 sessions in the same chat scope, deduplication keeps at most 3 distinct references per file, not 80 * 3.
    assert.ok(aliases.length <= files.length * 4, `expected deduplicated aliases, got ${aliases.length}`);

    const body = [
      JSON.stringify({
        type: "message",
        timestamp: "2026-10-31T10:00:00.000Z",
        message: { role: "user", content: "see <channel_attachments>attachments/file-42.png</channel_attachments>" }
      }),
      ...Array.from({ length: 200 }, (_, index) => JSON.stringify({
        type: "message",
        timestamp: "2026-10-31T10:01:00.000Z",
        message: { role: "assistant", content: `turn ${index} ${"x".repeat(500)}` }
      }))
    ].join("\n");

    const started = performance.now();
    const match = createSessionFileEvidenceMatcher(workspaceDir, body, {
      channel: "weixin",
      botId: "weixin-momo-2",
      chatId: "chat-1@im.wechat"
    });
    const matched: string[] = [];
    for (let i = 0; i < 200; i++) {
      const local = `attachments/file-${i}.png`;
      if (match(local) !== null) matched.push(local);
    }
    const elapsedMs = performance.now() - started;

    assert.deepEqual(matched, ["attachments/file-42.png"]);
    assert.deepEqual(match("attachments/file-42.png"), { origin: "uploaded", createdAt: "2026-10-31T10:00:00.000Z" });
    assert.ok(elapsedMs < 200, `expected matcher to finish well under 200ms, took ${elapsedMs.toFixed(1)}ms`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("session file matchers scale linearly on multi-megabyte transcripts with thousands of workspace files", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-file-refs-large-body-"));
  try {
    const workspaceDir = path.join(root, "sessions", "default");
    mkdirSync(path.join(root, "runtime", "agent-storage-migration"), { recursive: true });
    mkdirSync(path.join(workspaceDir, "scratch"), { recursive: true });
    mkdirSync(path.join(workspaceDir, "attachments"), { recursive: true });

    const fileCount = 3000;
    const files = Array.from({ length: fileCount }, (_, index) => ({
      source: `moli-wx/bots/weixin-momo-2/chat-1@im.wechat/scratch/item-${index}.txt`,
      target: `sessions/default/scratch/item-${index}.txt`
    }));
    const published = Object.fromEntries(files.map((item) => [item.target, true]));

    writeFileSync(
      path.join(root, "runtime", "agent-storage-migration", "manifest.json"),
      JSON.stringify({
        phase: "completed",
        sessions: [
          {
            agentId: "default",
            targetId: "s-20261031-big",
            source: { channel: "weixin", botId: "weixin-momo-2", chatId: "chat-1@im.wechat", sessionId: "old-big" }
          }
        ],
        files,
        published
      }),
      "utf8"
    );

    // Build a ~16 MB session transcript where only two files are referenced (one directly, one via legacy chat alias).
    const fillerChunk = "A".repeat(160_000);
    const body = [
      JSON.stringify({
        type: "message",
        timestamp: "2026-10-31T10:00:00.000Z",
        message: { role: "user", content: "uploaded <channel_attachments>attachments/direct-hit.png</channel_attachments>" }
      }),
      JSON.stringify({
        type: "message",
        timestamp: "2026-10-31T10:01:00.000Z",
        message: {
          role: "toolResult",
          toolName: "write",
          isError: false,
          content: [{ type: "text", text: "wrote chat-1@im.wechat/scratch/item-1999.txt" }]
        }
      }),
      ...Array.from({ length: 100 }, (_, index) => JSON.stringify({
        type: "message",
        timestamp: "2026-10-31T10:02:00.000Z",
        message: { role: "assistant", content: `turn ${index} ${fillerChunk}` }
      }))
    ].join("\n");

    const source = { channel: "weixin", botId: "weixin-momo-2", chatId: "chat-1@im.wechat" };

    const started = performance.now();
    const evidence = createSessionFileEvidenceMatcher(workspaceDir, body, source);
    const refMatcher = createSessionFileReferenceMatcher(workspaceDir, body, source);

    const evidenceHits: string[] = [];
    const refHits: string[] = [];
    for (let i = 0; i < fileCount; i++) {
      const local = `scratch/item-${i}.txt`;
      if (evidence(local) !== null) evidenceHits.push(local);
      if (refMatcher(local)) refHits.push(local);
    }
    if (evidence("attachments/direct-hit.png") !== null) evidenceHits.push("attachments/direct-hit.png");
    if (refMatcher("attachments/direct-hit.png")) refHits.push("attachments/direct-hit.png");
    const elapsedMs = performance.now() - started;

    assert.deepEqual(evidenceHits, ["scratch/item-1999.txt", "attachments/direct-hit.png"]);
    assert.deepEqual(refHits, ["scratch/item-1999.txt", "attachments/direct-hit.png"]);
    assert.deepEqual(evidence("scratch/item-1999.txt"), { origin: "generated", createdAt: "2026-10-31T10:01:00.000Z" });
    assert.deepEqual(evidence("attachments/direct-hit.png"), { origin: "uploaded", createdAt: "2026-10-31T10:00:00.000Z" });
    assert.equal(evidence("custom-unanchored-note.txt"), null);
    assert.ok(elapsedMs < 350, `expected large-body matchers to finish under 350ms, took ${elapsedMs.toFixed(1)}ms`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("anchor matcher secondary bucketing stays exact when body repeats the same anchor many times", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-file-refs-buckets-"));
  try {
    const workspaceDir = path.join(root, "sessions", "default");
    mkdirSync(path.join(workspaceDir, "scratch"), { recursive: true });

    const lines = Array.from({ length: 150 }, (_, index) => JSON.stringify({
      type: "message",
      timestamp: "2026-10-31T10:00:00.000Z",
      message: { role: "assistant", content: `mention scratch/noise-${index}.txt` }
    }));
    lines.push(JSON.stringify({
      type: "message",
      timestamp: "2026-10-31T10:05:00.000Z",
      message: { role: "user", content: "<channel_attachments>scratch/a</channel_attachments> and scratch/target-file.md" }
    }));
    const body = lines.join("\n");

    const evidence = createSessionFileEvidenceMatcher(workspaceDir, body);
    const refMatcher = createSessionFileReferenceMatcher(workspaceDir, body);

    assert.equal(refMatcher("scratch/target-file.md"), true);
    assert.equal(refMatcher("scratch/a"), true);
    assert.equal(refMatcher("scratch/noise-149.txt"), true);
    assert.equal(refMatcher("scratch/missing-file.md"), false);
    assert.deepEqual(evidence("scratch/a"), { origin: "uploaded", createdAt: "2026-10-31T10:05:00.000Z" });
    assert.equal(evidence("scratch/missing-file.md"), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
