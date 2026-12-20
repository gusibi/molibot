import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { MomRuntimeStore } from "$lib/server/agent/session/store.js";

const CHAT = "chat1";
const SID = "s-envelope";

test("stored user model content is used for model context but never for display reads", () => {
  const dir = mkdtempSync(join(tmpdir(), "molibot-model-content-"));
  try {
    const plain = "继续";
    const envelope = "<env>\nmessage_received_at: 2026-12-19\n</env>\n<user_message>\n继续\n</user_message>";
    const message = { role: "user", content: [{ type: "text", text: plain }], timestamp: 1000 } as unknown as AgentMessage;
    const store = new MomRuntimeStore(dir);
    store.appendContextMessage(CHAT, message, SID, { runId: "run-1", modelContent: envelope });
    store.appendContextMessage(CHAT, {
      role: "assistant",
      content: [{ type: "text", text: "收到" }],
      timestamp: 1001
    } as unknown as AgentMessage, SID, { runId: "run-1" });

    const reopened = new MomRuntimeStore(dir);
    const entries = reopened.listSessionMessageEntries(CHAT, SID);
    assert.equal(entries[0]?.modelContent, envelope);

    const display = reopened.loadContext(CHAT, SID);
    assert.deepEqual((display[0] as { content?: unknown }).content, [{ type: "text", text: plain }]);

    const model = reopened.loadContext(CHAT, SID, { modelContent: true });
    assert.equal((model[0] as { content?: unknown }).content, envelope);

    const recorded = reopened.loadRecordedRunContext(CHAT, SID, "run-1", { modelContent: true });
    assert.equal((recorded[0] as { content?: unknown }).content, envelope);
    const runScoped = reopened.loadContextForRun(CHAT, SID, "run-1", { modelContent: true });
    assert.equal((runScoped[0] as { content?: unknown }).content, envelope);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
