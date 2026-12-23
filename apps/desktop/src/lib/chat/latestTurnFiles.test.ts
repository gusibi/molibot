import test from "node:test";
import assert from "node:assert/strict";
import { collectLatestTurnFiles, resolveFilesBadgeState } from "./latestTurnFiles";

test("collectLatestTurnFiles returns only files from the latest assistant turn", () => {
  const filesMap = new Map([
    ["uploads/a.html", { id: "f1", local: "uploads/a.html" }],
    ["uploads/b.png", { id: "f2", local: "uploads/b.png" }]
  ]);

  const messages = [
    { role: "user", id: "u1" },
    {
      role: "assistant",
      id: "a1",
      attachments: [{ original: "a.html", local: "uploads/a.html" }]
    },
    { role: "user", id: "u2" },
    {
      role: "assistant",
      id: "a2",
      attachments: [{ original: "b.png", local: "uploads/b.png" }]
    }
  ];

  const snapshot = collectLatestTurnFiles(messages, filesMap);
  assert.equal(snapshot.turnId, "a2");
  assert.equal(snapshot.files.length, 1);
  assert.equal(snapshot.files[0].name, "b.png");
});

test("collectLatestTurnFiles clears when the latest assistant reply is plain text", () => {
  const filesMap = new Map([["uploads/a.html", { id: "f1", local: "uploads/a.html" }]]);
  const messages = [
    { role: "user", id: "u1" },
    {
      role: "assistant",
      id: "a1",
      attachments: [{ original: "a.html", local: "uploads/a.html" }]
    },
    { role: "user", id: "u2" },
    { role: "assistant", id: "a2" }
  ];

  const snapshot = collectLatestTurnFiles(messages, filesMap);
  assert.equal(snapshot.turnId, "a2");
  assert.equal(snapshot.files.length, 0);
});

test("collectLatestTurnFiles clears once a new user message starts the next turn", () => {
  const messages = [
    {
      role: "assistant",
      id: "a1",
      activities: [
        {
          id: "act-1",
          key: "write:src/app.ts",
          kind: "tool" as const,
          label: "write",
          state: "success" as const,
          fileOutput: { path: "src/app.ts", action: "modified" as const, rootKind: "project" as const }
        }
      ]
    },
    { role: "user", id: "u2" }
  ];

  const snapshot = collectLatestTurnFiles(messages);
  assert.equal(snapshot.files.length, 0);
});

test("resolveFilesBadgeState transitions from unread accent to muted after viewing", () => {
  const snapshot = {
    turnId: "a1",
    files: [
      { key: "project:src/a.ts", name: "src/a.ts", path: "src/a.ts", action: "modified" as const, source: "project" as const }
    ]
  };

  const unreadState = resolveFilesBadgeState("project:p1:s1", snapshot, new Set());
  assert.equal(unreadState.count, 1);
  assert.equal(unreadState.unread, true);
  assert.ok(unreadState.seenKey.length > 0);

  const seenState = resolveFilesBadgeState("project:p1:s1", snapshot, new Set([unreadState.seenKey]));
  assert.equal(seenState.count, 1);
  assert.equal(seenState.unread, false);
});

test("resolveFilesBadgeState hides badge when count is zero", () => {
  const state = resolveFilesBadgeState("chat:p:s1", { turnId: "a2", files: [] }, new Set());
  assert.equal(state.count, 0);
  assert.equal(state.unread, false);
  assert.equal(state.seenKey, "");
});
