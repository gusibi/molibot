import assert from "node:assert/strict";
import test from "node:test";
import { createRenderUiTool } from "./renderUi.js";
import { extractA2uiSurface } from "$lib/server/agent/core/runnerHelpers.js";
import { buildPromptChannelSections } from "$lib/server/agent/prompts/prompt-channel.js";
import { ConversationActivityCollector } from "$lib/server/app/conversationActivity.js";
import { READ_ONLY_TOOL_NAMES } from "./toolClassification.js";

test("render_ui tool validates, emits details.a2uiSurface, and returns markdown fallback", async () => {
  const tool = createRenderUiTool();
  assert.ok(READ_ONLY_TOOL_NAMES.has(tool.name));

  const result = await tool.execute("call-1", {
    surfaceId: "metrics-card",
    title: "Service health",
    root: "grid",
    components: {
      grid: { type: "grid", columns: 2, children: ["m1", "m2"] },
      m1: { type: "metric", label: "Uptime", value: "99.98%", tone: "positive" },
      m2: { type: "metric", label: "Errors", value: "2", delta: "-50%" }
    }
  });

  const surface = extractA2uiSurface(false, result);
  assert.ok(surface);
  assert.equal(surface.surfaceId, "metrics-card");
  assert.equal(surface.title, "Service health");

  // Also unwraps wrapped molibotExecution.details
  const wrapped = extractA2uiSurface(false, {
    details: { molibotExecution: { version: 1, details: result.details } }
  });
  assert.deepEqual(wrapped, surface);
  assert.equal(extractA2uiSurface(true, result), undefined);

  const firstText = result.content[0];
  assert.equal(firstText?.type, "text");
  if (firstText?.type === "text") {
    assert.match(firstText.text, /### Service health/);
    assert.match(firstText.text, /\*\*Uptime\*\*: 99\.98%/);
  }
});

test("render_ui rejects invalid payloads with an actionable error", async () => {
  const tool = createRenderUiTool();
  await assert.rejects(
    () =>
      tool.execute("call-2", {
        surfaceId: "broken",
        root: "missing",
        components: {}
      }),
    /Invalid A2UI surface/
  );
});

test("prompt channel sections expose render_ui only to web channel", () => {
  const webSections = buildPromptChannelSections("web");
  assert.ok(webSections.some((section) => section.includes("render_ui")));

  for (const channel of ["feishu", "telegram", "qq", "weixin"] as const) {
    assert.deepEqual(buildPromptChannelSections(channel), []);
  }
});

test("ConversationActivityCollector preserves a2uiSurface through tool_execution_end", () => {
  const collector = new ConversationActivityCollector(() => 1_700_000_000_000);
  collector.record({
    type: "tool_execution_start",
    toolCallId: "tc-ui-1",
    toolName: "render_ui",
    displayName: "Render UI",
    label: "Render UI"
  });
  const surface = {
    version: "a2ui/1.0" as const,
    surfaceId: "summary",
    title: "Summary",
    root: "root",
    components: {
      root: { type: "text" as const, content: "All checks passed.", variant: "body" as const }
    }
  };
  const ended = collector.record({
    type: "tool_execution_end",
    toolCallId: "tc-ui-1",
    toolName: "render_ui",
    displayName: "Render UI",
    isError: false,
    summary: "Rendered UI card",
    a2uiSurface: surface
  });

  assert.deepEqual(ended?.a2uiSurface, surface);
  assert.deepEqual(collector.finalSnapshot()[0]?.a2uiSurface, surface);
});
