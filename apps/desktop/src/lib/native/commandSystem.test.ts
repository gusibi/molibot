import assert from "node:assert/strict";
import test from "node:test";
import {
  CommandSystem,
  CallbackCommandHostAdapter,
  MemoryCommandHostAdapter,
  commandIdForSettings,
  type CommandContext
} from "./commandSystem";

const context = (overrides: Partial<CommandContext> = {}): CommandContext => ({
  locale: "en",
  runtime: "browser",
  workspace: "chat",
  service: { restartAvailable: true },
  ...overrides
});

test("CommandSystem projects stable localized commands and settings destinations", () => {
  const system = new CommandSystem(new MemoryCommandHostAdapter());
  const snapshot = system.snapshot(context());

  assert.deepEqual(
    snapshot.find((command) => command.id === "app.open-settings"),
    {
      id: "app.open-settings",
      label: "Open Settings",
      keywords: ["preferences", "settings"],
      shortcut: "Cmd+,",
      scope: "application",
      recommendedRank: 3,
      enabled: true,
      disabledReason: undefined
    }
  );
  assert.equal(snapshot.find((command) => command.id === commandIdForSettings("memory"))?.label, "Memory");
  assert.equal(snapshot.find((command) => command.id === "workspace.automations")?.label, "Automations");
  assert.equal(snapshot.find((command) => command.id === "workspace.plans")?.label, "Plans");
  // 22 destinations: `profiles` was retired from settings, leaving the shared
  // `settingsDestinations` catalog in commandSystem.ts as the source of truth.
  assert.equal(snapshot.filter((command) => command.id.startsWith("settings.")).length, 22);

  const chinese = system.snapshot(context({ locale: "zh-CN" }));
  assert.equal(chinese.find((command) => command.id === "app.open-settings")?.label, "打开设置");
  assert.equal(chinese.find((command) => command.id === commandIdForSettings("memory"))?.label, "记忆");
});

test("CommandSystem recommends current workspace actions without creating a second catalog", () => {
  const system = new CommandSystem(new MemoryCommandHostAdapter());
  const snapshot = system.snapshot(context({ workspace: "automations" }));

  assert.equal(snapshot.find((command) => command.id === "workspace.automations")?.recommendedRank, 0);
  assert.equal(snapshot.find((command) => command.id === "workspace.skills")?.recommendedRank, 2);
  assert.equal(snapshot.find((command) => command.id === "chat.new")?.recommendedRank, 4);

  const plans = system.snapshot(context({ workspace: "plans" }));
  assert.equal(plans.find((command) => command.id === "workspace.plans")?.recommendedRank, 0);
});

test("CommandSystem exposes disabled actions with a readable reason", () => {
  const system = new CommandSystem(new MemoryCommandHostAdapter());
  const restart = system.snapshot(context({
    runtime: "desktop",
    service: { restartAvailable: false }
  }))
    .find((command) => command.id === "service.restart");

  assert.equal(restart?.enabled, false);
  assert.equal(restart?.disabledReason, "The desktop-managed service is not available to restart.");
});

test("CommandSystem disables desktop-only actions in browser preview", () => {
  const system = new CommandSystem(new MemoryCommandHostAdapter());
  const snapshot = system.snapshot(context());

  assert.equal(snapshot.find((command) => command.id === "app.quit")?.enabled, false);
  assert.equal(snapshot.find((command) => command.id === "diagnostics.open")?.enabled, false);
  assert.equal(snapshot.find((command) => command.id === "service.restart")?.enabled, false);
  assert.equal(snapshot.find((command) => command.id === "app.open-chat")?.enabled, false);
  assert.equal(snapshot.find((command) => command.id === "app.open-chat")?.shortcut, undefined);
  assert.equal(
    snapshot.find((command) => command.id === "app.open-chat")?.disabledReason,
    "This action is available only in the desktop app."
  );
});

test("CommandSystem does not offer or execute the retired Web command", async () => {
  const host = new MemoryCommandHostAdapter();
  const system = new CommandSystem(host);
  const desktop = context({ runtime: "desktop" });

  assert.equal(system.snapshot(desktop).some((command) => String(command.id) === "app.open-web"), false);
  assert.deepEqual(await system.execute("app.open-web", desktop), { id: "app.open-web", status: "unknown" });
  assert.deepEqual(host.executed, []);
});

test("CommandSystem delegates execution to the configured host exactly once", async () => {
  const host = new MemoryCommandHostAdapter();
  const system = new CommandSystem(host);

  const result = await system.execute("chat.new", context());

  assert.deepEqual(result, { id: "chat.new", status: "executed" });
  assert.deepEqual(host.executed, ["chat.new"]);
});

test("CommandSystem never executes disabled or unknown IDs", async () => {
  const host = new MemoryCommandHostAdapter();
  const system = new CommandSystem(host);

  assert.deepEqual(
    await system.execute("service.restart", context({
      runtime: "desktop",
      service: { restartAvailable: false }
    })),
    {
      id: "service.restart",
      status: "disabled",
      reason: "The desktop-managed service is not available to restart."
    }
  );
  assert.deepEqual(await system.execute("unknown.command", context()), {
    id: "unknown.command",
    status: "unknown"
  });
  assert.deepEqual(host.executed, []);
});

test("CommandSystem returns a safe failure result when its host rejects", async () => {
  const system = new CommandSystem(new CallbackCommandHostAdapter(async () => {
    throw new Error("native operation failed");
  }));

  assert.deepEqual(await system.execute("chat.new", context()), {
    id: "chat.new",
    status: "failed"
  });
});
