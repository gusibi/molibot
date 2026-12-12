import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "molibot-session-plan-"));

test("approved plan streams through the original Session and feedback reuses that Session", async () => {
  const { getRuntime } = await import("$lib/server/app/runtime.js");
  const { resolveRuntimeContext } = await import("$lib/server/web/runtimeContext.js");
  const { POST } = await import("./+server.js");
  const runtime = getRuntime();
  const externalUserId = "web:personal:web-anonymous";
  const conversation = runtime.sessions.createWebConversation(externalUserId, undefined, "default");
  runtime.sessions.appendMessage(conversation.id, "assistant", "Approved plan", { plan: {
    id: "p", title: "Build", summary: "Build then verify", status: "accepted", recommendedMode: "accept_edits", artifactPath: "plans/p.md",
    steps: [{ id: "a", text: "Build", status: "pending" }]
  } });
  const { pool } = resolveRuntimeContext({ profileId: "personal", agentId: "default" });
  const runner = pool.get(externalUserId, conversation.id);
  const originalRun = runner.run;
  const inputs: string[] = [];
  runner.run = async (ctx) => {
    assert.equal(ctx.message.sessionId, conversation.id);
    assert.ok(ctx.sessionPlanProgress);
    inputs.push(ctx.message.text);
    await ctx.sessionPlanProgress.update({ steps: [{ id: "a", status: "in_progress" }], status: "executing", summary: "Building" });
    await ctx.respond("Changed the requested file.");
    await ctx.sessionPlanProgress.update({ steps: [{ id: "a", status: "completed" }], status: "completed", summary: "Verified the output" });
    return { stopReason: "stop" };
  };
  try {
    for (const body of [{ resumePlanId: "p" }, { message: "Change the heading too" }]) {
      const response = await POST({ request: new Request("http://localhost/api/stream", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId: "personal", conversationId: conversation.id, ...body })
      }) } as Parameters<typeof POST>[0]);
      const stream = await response.text();
      assert.equal(response.status, 200);
      assert.match(stream, /event: plan_progress/);
      assert.match(stream, /Changed the requested file/);
      assert.doesNotMatch(stream, /durableExecution/);
      assert.equal(runtime.sessions.listMessages(conversation.id).find((message) => message.plan)?.plan?.status, "completed");
    }
    assert.match(inputs[0], /Build then verify/);
    assert.equal(inputs[1], "Change the heading too");
    assert.equal(runtime.sessions.listMessages(conversation.id).find((message) => message.plan)?.plan?.durableExecutionId, undefined);
  } finally {
    runner.run = originalRun;
  }
});

test("conversation with a deleted durable plan still accepts new messages without 500", async () => {
  const { getRuntime } = await import("$lib/server/app/runtime.js");
  const { resolveRuntimeContext } = await import("$lib/server/web/runtimeContext.js");
  const { POST } = await import("./+server.js");
  const runtime = getRuntime();
  const externalUserId = "web:personal:web-anonymous";
  const conversation = runtime.sessions.createWebConversation(externalUserId, undefined, "default");
  runtime.sessions.appendMessage(conversation.id, "assistant", "Deleted plan", {
    plan: {
      id: "plan-deleted-missing",
      durableExecutionId: "plan-deleted-missing",
      title: "Old plan",
      summary: "Deleted from durable store",
      status: "executing",
      recommendedMode: "accept_edits",
      artifactPath: "plans/deleted.md",
      steps: [{ id: "a", text: "Step 1", status: "in_progress" }]
    }
  });
  const { pool } = resolveRuntimeContext({ profileId: "personal", agentId: "default" });
  const runner = pool.get(externalUserId, conversation.id);
  const originalRun = runner.run;
  runner.run = async (ctx) => {
    await ctx.respond("Fresh reply after plan deletion.");
    return { stopReason: "stop" };
  };
  try {
    const response = await POST({
      request: new Request("http://localhost/api/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: "personal",
          conversationId: conversation.id,
          message: "Start a new plan"
        })
      })
    } as Parameters<typeof POST>[0]);
    const stream = await response.text();
    assert.equal(response.status, 200);
    assert.match(stream, /Fresh reply after plan deletion/);
  } finally {
    runner.run = originalRun;
  }
});

test("resuming an approved durable-bound plan observes the durable execution and never starts a foreground turn", async () => {
  const { getRuntime } = await import("$lib/server/app/runtime.js");
  const { resolveRuntimeContext } = await import("$lib/server/web/runtimeContext.js");
  const { PlanService } = await import("$lib/server/agent/plans/service.js");
  const { ensureSessionPlanRecord } = await import("$lib/server/agent/plans/sessionIntegration.js");
  const { projectDurableConversationPlan } = await import("$lib/server/agent/durable/planProjection.js");
  const { POST } = await import("./+server.js");
  const runtime = getRuntime();
  const externalUserId = "web:personal:web-anonymous";
  const conversation = runtime.sessions.createWebConversation(externalUserId, undefined, "default");
  const planService = new PlanService();
  const saved = ensureSessionPlanRecord({
    plan: {
      id: "plan-durable-observe-1",
      title: "Three step plan",
      summary: "Run via durable execution only",
      status: "proposed",
      recommendedMode: "accept_edits",
      artifactPath: "plans/durable-observe.md",
      steps: [
        { id: "plan-durable-observe-1-1", text: "Step 1", status: "pending" },
        { id: "plan-durable-observe-1-2", text: "Step 2", status: "pending" }
      ]
    },
    botId: "default",
    sourceUiSessionId: conversation.id
  }, planService);
  assert.ok(saved?.durableExecutionId);
  const current = planService.read("owner", saved.durableExecutionId);
  const approved = planService.approve({
    ownerId: "owner",
    planId: saved.durableExecutionId,
    expectedVersion: current.execution.version,
    sessionId: conversation.id,
    agentId: "default",
    mode: "accept_edits"
  });
  const projected = projectDurableConversationPlan(saved, approved);
  runtime.sessions.appendMessage(conversation.id, "assistant", "Proposed plan", { plan: projected });

  const { pool } = resolveRuntimeContext({ profileId: "personal", agentId: "default" });
  const runner = pool.get(externalUserId, conversation.id);
  const originalRun = runner.run;
  let foregroundRuns = 0;
  runner.run = async () => {
    foregroundRuns += 1;
    return { stopReason: "stop" };
  };
  try {
    const response = await POST({
      request: new Request("http://localhost/api/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: "personal",
          conversationId: conversation.id,
          resumePlanId: projected.id
        })
      })
    } as Parameters<typeof POST>[0]);
    assert.equal(response.status, 200);
    const reader = response.body?.getReader();
    assert.ok(reader);
    const firstChunk = await reader.read();
    await reader.cancel();
    const sseText = new TextDecoder().decode(firstChunk.value);
    assert.match(sseText, /event: durable_start/);
    assert.match(sseText, /activation=plan_resume/);
    assert.equal(foregroundRuns, 0);
    assert.equal(
      runtime.sessions.listMessages(conversation.id).some((entry) => entry.role === "user" && entry.content.includes("执行已批准的计划：")),
      false
    );
  } finally {
    runner.run = originalRun;
  }
});

test("resuming a deleted durable-bound plan fails closed instead of falling back to a foreground turn", async () => {
  const { getRuntime } = await import("$lib/server/app/runtime.js");
  const { resolveRuntimeContext } = await import("$lib/server/web/runtimeContext.js");
  const { POST } = await import("./+server.js");
  const runtime = getRuntime();
  const externalUserId = "web:personal:web-anonymous";
  const conversation = runtime.sessions.createWebConversation(externalUserId, undefined, "default");
  runtime.sessions.appendMessage(conversation.id, "assistant", "Missing durable plan", {
    plan: {
      id: "plan-durable-missing-1",
      durableExecutionId: "plan-durable-missing-1",
      title: "Deleted durable plan",
      summary: "Must not fall back to foreground turn",
      status: "accepted",
      recommendedMode: "accept_edits",
      artifactPath: "plans/missing.md",
      steps: [{ id: "step-1", text: "Step 1", status: "pending" }]
    }
  });
  const { pool } = resolveRuntimeContext({ profileId: "personal", agentId: "default" });
  const runner = pool.get(externalUserId, conversation.id);
  const originalRun = runner.run;
  let foregroundRuns = 0;
  runner.run = async () => {
    foregroundRuns += 1;
    return { stopReason: "stop" };
  };
  try {
    const response = await POST({
      request: new Request("http://localhost/api/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: "personal",
          conversationId: conversation.id,
          resumePlanId: "plan-durable-missing-1"
        })
      })
    } as Parameters<typeof POST>[0]);
    assert.equal(response.status, 404);
    assert.equal(foregroundRuns, 0);
    assert.equal(
      runtime.sessions.listMessages(conversation.id).some((entry) => entry.role === "user" && entry.content.includes("执行已批准的计划：")),
      false
    );
  } finally {
    runner.run = originalRun;
  }
});
