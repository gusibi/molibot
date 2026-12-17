import assert from "node:assert/strict";
import test from "node:test";
import type { TraceFactRecord } from "$lib/server/agent/hooks/traceStore.js";
import type { BackgroundJobSessionSource } from "./desktopBackgroundJobs.js";
import { projectDesktopSubagentTasks } from "./desktopSubagentTasks.js";

function fact(overrides: Partial<TraceFactRecord> = {}): TraceFactRecord {
  return {
    id: "f-1",
    factType: "subagent_task",
    runId: "run-1",
    factId: "scout:1",
    channel: "web",
    chatId: "owner",
    sessionId: "s-momo",
    name: "scout",
    status: "success",
    startedAt: "2026-01-01T10:00:00.000Z",
    finishedAt: "2026-01-01T10:01:00.000Z",
    durationMs: 60_000,
    payload: {},
    createdAt: "2026-01-01T10:00:00.000Z",
    updatedAt: "2026-01-01T10:01:00.000Z",
    ...overrides
  };
}

test("projectDesktopSubagentTasks isolates by agent, excludes trashed, dedupes, and sorts working first", () => {
  const resolver = (source: BackgroundJobSessionSource) => ({
    sessionId: source.sessionId,
    title: `Title ${source.sessionId}`,
    projectId: null,
    roomId: null,
    agentId: source.sessionId === "s-momo" || source.sessionId === "s-trashed" ? "momo" : "momo1"
  });
  const facts: TraceFactRecord[] = [
    fact({ id: "tool-1", factType: "tool_call", factId: "t1" }),
    fact({
      id: "f-done-old",
      runId: "run-1",
      factId: "lead-repo:1",
      name: "Lead repo",
      status: "started",
      startedAt: "2026-01-01T09:00:00.000Z",
      updatedAt: "2026-01-01T09:00:00.000Z",
      payload: { taskPreview: "check lead repo" }
    }),
    fact({
      id: "f-done-new",
      runId: "run-1",
      factId: "lead-repo:1",
      name: "Lead repo",
      status: "success",
      startedAt: "2026-01-01T09:00:00.000Z",
      finishedAt: "2026-01-01T09:02:00.000Z",
      updatedAt: "2026-01-01T09:02:00.000Z",
      resultPreview: "All 5 tests passed",
      payload: { taskPreview: "check lead repo", model: "gemini-2.5-pro" }
    }),
    fact({
      id: "f-working",
      runId: "run-2",
      factId: "lead-logs:1",
      name: "Lead logs",
      status: "started",
      startedAt: "2026-01-01T08:00:00.000Z",
      updatedAt: "2026-01-01T08:00:00.000Z",
      payload: { taskPreview: "inspect logs" }
    }),
    fact({ id: "f-other-agent", sessionId: "s-momo1", runId: "run-3", factId: "other:1", name: "Other" }),
    fact({ id: "f-trashed", sessionId: "s-trashed", runId: "run-4", factId: "gone:1", name: "Gone" })
  ];

  const items = projectDesktopSubagentTasks(facts, { agentId: "momo" }, resolver, (id) => id === "s-trashed");
  assert.deepEqual(items.map((item) => [item.name, item.status]), [
    ["Lead logs", "working"],
    ["Lead repo", "completed"]
  ]);
  assert.equal(items[1].resultPreview, "All 5 tests passed");
  assert.equal(items[1].taskPreview, "check lead repo");
  assert.equal(items[1].model, "gemini-2.5-pro");
  assert.equal(items[1].sessionTitle, "Title s-momo");

  const momo1Items = projectDesktopSubagentTasks(facts, { agentId: "momo1" }, resolver, (id) => id === "s-trashed");
  assert.deepEqual(momo1Items.map((item) => item.name), ["Other"]);
});
