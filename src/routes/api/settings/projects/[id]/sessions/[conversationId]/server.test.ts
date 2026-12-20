import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const dataDir = mkdtempSync(join(tmpdir(), "molibot-project-session-route-"));
process.env.DATA_DIR = dataDir;
const { getProjectStore } = await import("$lib/server/projects/store.js");
const { GET } = await import("./+server.js");
const globals = globalThis as any;

test.after(() => {
  delete globals.__molibotRuntime;
  rmSync(dataDir, { recursive: true, force: true });
});

test("GET usageOnly returns the project session usage summary without loading messages", async () => {
  const projectRoot = mkdtempSync(join(tmpdir(), "molibot-project-session-root-"));
  const project = getProjectStore().create({ name: "Usage", rootPath: projectRoot });
  const usage = {
    requests: 1,
    inputTokens: 10,
    outputTokens: 5,
    cacheReadTokens: 20,
    cacheWriteTokens: 2,
    totalTokens: 37,
    coverageStart: "2026-12-19T00:00:00.000Z"
  };
  let listMessagesCalls = 0;
  globals.__molibotRuntime = {
    sessions: {
      getProjectConversation: (projectId: string, conversationId: string) =>
        projectId === project.id && conversationId === "s-1" ? { id: "s-1", updatedAt: "2026-12-19T00:00:00.000Z" } : null,
      listMessages: () => {
        listMessagesCalls += 1;
        return [];
      }
    },
    usageTracker: {
      getSessionUsage: (id: string) => {
        assert.equal(id, "s-1");
        return usage;
      }
    }
  };

  try {
    const response = await GET({
      params: { id: project.id, conversationId: "s-1" },
      url: new URL(`http://isolated.invalid/api/settings/projects/${project.id}/sessions/s-1?usageOnly=1`)
    } as any);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { ok: true, usage: { available: true, ...usage } });
    assert.equal(listMessagesCalls, 0, "usage polling must not load the transcript");
  } finally {
    rmSync(projectRoot, { recursive: true, force: true });
  }
});
