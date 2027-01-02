import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeComputerUseActivityInfo } from "$lib/shared/computerUse";
import {
  ComputerUseActivityTracker,
  computerUseActivityTracker,
  computerUseActivityInfo,
  extractComputerUseScreenshot,
  resolveComputerUseCall
} from "./index.js";

test("resolves LCU js calls into a short Computer Use task and code preview", () => {
  const resolved = resolveComputerUseCall("mcp__computer-use-lcu__js", {
    code: "// open notes\nawait click({ x: 12, y: 34 });\nawait typeText('hello');"
  });
  assert.ok(resolved);
  assert.equal(resolved.engineId, "lcu");
  assert.equal(resolved.engineShortName, "LCU");
  assert.equal(resolved.action, "run");
  assert.equal(resolved.task, "await click({ x: 12, y: 34 });");
  assert.match(resolved.detail ?? "", /typeText/);
  assert.match(resolved.label, /^Computer Use · LCU/);
  assert.deepEqual(computerUseActivityInfo(resolved), {
    engineId: "lcu",
    engineName: "LCU (ChatGPT Computer Use)",
    engineShortName: "LCU",
    action: "run",
    task: "await click({ x: 12, y: 34 });",
    detail: "// open notes\nawait click({ x: 12, y: 34 });\nawait typeText('hello');"
  });

  assert.equal(resolveComputerUseCall("mcp__computer-use-lcu__js_reset")?.action, "reset");
});

test("resolves DeepSeek Harness CUA calls and their explicit descriptions", () => {
  const resolved = resolveComputerUseCall("mcp__computer-use-dsh__cua_run_code", {
    description: "Open System Settings and check screen recording",
    code: "const apps = await cua.getApps();"
  });
  assert.ok(resolved);
  assert.equal(resolved.engineId, "dsh-cua");
  assert.equal(resolved.engineShortName, "DeepSeek Harness");
  assert.equal(resolved.action, "run");
  assert.equal(resolved.task, "Open System Settings and check screen recording");
  assert.match(resolved.detail ?? "", /getApps/);

  assert.equal(resolveComputerUseCall("mcp__computer-use-dsh__cua_get_api_reference")?.action, "reference");
  assert.equal(resolveComputerUseCall("mcp__computer-use-dsh__cua_reset")?.action, "reset");
});

test("resolves Cua Driver packed and legacy tools", () => {
  const computer = resolveComputerUseCall("mcp__computer-use-cua__computer", {
    view: 7,
    actions: [{ tool: "click", args: { element_token: "s1:2" } }, { tool: "type_text", args: { text: "hi" } }]
  });
  assert.ok(computer);
  assert.equal(computer.engineId, "cua-driver");
  assert.equal(computer.engineShortName, "Cua Driver");
  assert.equal(computer.action, "run");
  assert.equal(computer.task, "click → type_text");
  assert.match(computer.detail ?? "", /element_token/);

  assert.equal(resolveComputerUseCall("mcp__computer-use-cua__apps", { launch: "Calculator" })?.task, "Launch Calculator");
  assert.equal(resolveComputerUseCall("mcp__computer-use-cua__apps", {})?.action, "other");
  assert.equal(resolveComputerUseCall("mcp__computer-use-cua__browser", { query: "Sign in" })?.task, 'Search page for "Sign in"');
  assert.equal(resolveComputerUseCall("mcp__computer-use-cua__computer", { stop: true })?.action, "reset");

  const legacy = resolveComputerUseCall("mcp__computer-use-cua__get_window_state", { query: "Save" });
  assert.equal(legacy?.task, "Inspect a window");
  assert.equal(resolveComputerUseCall("mcp__computer-use-cua__end_session")?.action, "reset");
  assert.equal(resolveComputerUseCall("mcp__computer-use-cua__browser_cdp", { method: "Page.navigate" })?.task, "Browser: Page.navigate");
});

test("ordinary tools are not treated as Computer Use", () => {
  assert.equal(resolveComputerUseCall("bash", { command: "ls" }), undefined);
  assert.equal(resolveComputerUseCall("mcp__other__js", { code: "1 + 1" }), undefined);
});

test("activity tracker exposes the latest active call and stores result screenshots", () => {
  let now = Date.parse("2026-12-15T10:00:00.000Z");
  const tracker = new ComputerUseActivityTracker(() => now);
  const lcu = resolveComputerUseCall("mcp__computer-use-lcu__js", { code: "await click(1, 2)" })!;
  tracker.toolStarted({ ...lcu, toolCallId: "call-1", toolName: "mcp__computer-use-lcu__js", runId: "run-1" });
  assert.deepEqual(tracker.snapshot(), {
    active: true,
    engineId: "lcu",
    engineName: "LCU (ChatGPT Computer Use)",
    engineShortName: "LCU",
    toolName: "mcp__computer-use-lcu__js",
    action: "run",
    task: "await click(1, 2)",
    detail: "await click(1, 2)",
    startedAt: "2026-12-15T10:00:00.000Z",
    updatedAt: "2026-12-15T10:00:00.000Z",
    activeCount: 1
  });

  now += 1000;
  const dsh = resolveComputerUseCall("mcp__computer-use-dsh__cua_run_code", {
    description: "Open Finder",
    code: "await openApp('Finder')"
  })!;
  tracker.toolStarted({ ...dsh, toolCallId: "call-2", toolName: "mcp__computer-use-dsh__cua_run_code", runId: "run-1" });
  const snapshot = tracker.snapshot();
  assert.equal(snapshot.engineId, "dsh-cua");
  assert.equal(snapshot.activeCount, 2);

  now += 500;
  assert.equal(tracker.toolEnded("call-2", { mimeType: "image/png", data: "aGVsbG8=" }), true);
  const withScreenshot = tracker.snapshot();
  assert.equal(withScreenshot.active, true);
  assert.equal(withScreenshot.engineId, "lcu");
  assert.equal(withScreenshot.screenshotKey, "call-2");
  assert.deepEqual(tracker.getScreenshot("call-2"), {
    key: "call-2",
    mimeType: "image/png",
    data: "aGVsbG8=",
    updatedAt: "2026-12-15T10:00:01.500Z"
  });

  tracker.toolEnded("call-1");
  const lingering = tracker.snapshot();
  assert.equal(lingering.active, true);
  assert.equal(lingering.activeCount, 0);
  assert.equal(lingering.screenshotKey, "call-2");

  now += 4_000;
  assert.deepEqual(tracker.snapshot(), { active: false });
});

test("activity tracker keeps brief calls visible across poll intervals and updates progress text", () => {
  let now = Date.parse("2026-12-15T10:00:00.000Z");
  const tracker = new ComputerUseActivityTracker(() => now);
  const dsh = resolveComputerUseCall("mcp__computer-use-dsh__cua_run_code", {
    description: "Inspect front window",
    code: "await cua.snapshot()"
  })!;
  tracker.toolStarted({ ...dsh, toolCallId: "brief-1", toolName: "mcp__computer-use-dsh__cua_run_code", runId: "run-brief" });
  tracker.toolUpdated("brief-1", { task: "  Clicking submit button\nsecond line  " });
  now += 15;
  tracker.toolEnded("brief-1", { mimeType: "image/png", data: "c2hvdA==" });
  // Normal run completion calls clearRun; already-ended brief call must still linger for the HUD.
  tracker.clearRun("run-brief");

  now += 500;
  const visible = tracker.snapshot();
  assert.equal(visible.active, true);
  assert.equal(visible.activeCount, 0);
  assert.equal(visible.task, "Clicking submit button");
  assert.equal(visible.screenshotKey, "brief-1");

  now += 3_600;
  assert.deepEqual(tracker.snapshot(), { active: false });
});

test("activity tracker clears interrupted run calls and rejects oversized screenshots", () => {
  const tracker = new ComputerUseActivityTracker();
  const call = resolveComputerUseCall("mcp__computer-use-lcu__js", { code: "1" })!;
  tracker.toolStarted({ ...call, toolCallId: "call-aborted", toolName: "mcp__computer-use-lcu__js", runId: "run-aborted" });
  tracker.clearRun("run-aborted");
  assert.deepEqual(tracker.snapshot(), { active: false });

  tracker.toolStarted({ ...call, toolCallId: "call-big", toolName: "mcp__computer-use-lcu__js" });
  assert.equal(tracker.toolEnded("call-big", { mimeType: "image/png", data: "a".repeat(6_000_001) }), false);
  assert.equal(tracker.getScreenshot("call-big"), undefined);
});

test("shared Computer Use metadata sanitizer drops malformed payloads and bounds fields", () => {
  assert.equal(sanitizeComputerUseActivityInfo({ engineId: "lcu" }), undefined);
  assert.equal(sanitizeComputerUseActivityInfo({ engineId: "x", engineName: "LCU", engineShortName: "LCU", action: "weird" })?.action, "other");
  const sanitized = sanitizeComputerUseActivityInfo({
    engineId: "lcu",
    engineName: "LCU",
    engineShortName: "LCU",
    action: "run",
    task: ` ${"a".repeat(300)} `,
    screenshot: true
  });
  assert.ok(sanitized);
  assert.equal(sanitized.task?.length, 160);
  assert.equal(sanitized.screenshot, true);
  computerUseActivityTracker.reset();
});

test("extracts the latest screenshot image block and strips a base64 data URL prefix", () => {
  const extracted = extractComputerUseScreenshot({
    content: [
      { type: "text", text: "done" },
      { type: "image", data: "old", mimeType: "image/png" },
      { type: "image", data: "data:image/jpeg;base64,ZnJlc2g=", mimeType: "image/jpeg" }
    ]
  });
  assert.deepEqual(extracted, { mimeType: "image/jpeg", data: "ZnJlc2g=" });
  assert.equal(extractComputerUseScreenshot({ content: [{ type: "text", text: "no image" }] }), undefined);
  assert.equal(extractComputerUseScreenshot({ content: [{ type: "image", data: "x", mimeType: "text/plain" }] }), undefined);
});
