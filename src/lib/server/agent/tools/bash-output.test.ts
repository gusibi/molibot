import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createBashTool, getBashToolDefinition } from "$lib/server/agent/tools/bash.js";
import { commandOutputProgress, normalizeCommandOutput } from "$lib/server/agent/tools/helpers.js";
import { truncateMiddle } from "$lib/server/agent/tools/truncate.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { RuntimeSettings } from "$lib/server/settings/index.js";
import { getHostBashStore, createHostBashApprovalRecord, type ApprovedHostBashEntry, type HostBashApprovalRecord } from "$lib/server/hostBash/index.js";
import type { ToolExecutionContext } from "$lib/server/agent/tools/toolTypes.js";

function hostApprovalStore(sessionMode: "default" | "session" = "default"): any {
  return {
    getSessionHostApprovalMode: () => sessionMode
  };
}

function firstText(result: Awaited<ReturnType<ReturnType<typeof createBashTool>["execute"]>>): string {
  const item = result.content[0];
  return item?.type === "text" ? item.text : "";
}

function capturingHostBashStore(pending: HostBashApprovalRecord[]): any {
  return {
    requestApproval: (input: Parameters<typeof createHostBashApprovalRecord>[0]) => {
      const approval = createHostBashApprovalRecord(input);
      pending.push(approval);
      return { kind: "created", approval };
    },
    getApprovedEntry: () => undefined
  };
}

function approvedHostBashEntry(toolId: string, command = toolId): ApprovedHostBashEntry {
  return {
    id: `hbw-${toolId}`,
    toolId,
    displayName: toolId,
    command,
    reason: "approved for host execution",
    permissions: {
      envAllowlist: ["PATH"],
      filesystem: "scratch-only",
      network: "none"
    },
    approvedAt: "2026-05-13T00:00:00.000Z",
    approvedFromRecordId: `hba-${toolId}`,
    channel: "telegram",
    chatId: "chat-1",
    scopeId: "chat-1",
    enabled: true
  };
}

test("normalizeCommandOutput keeps final carriage-return update", () => {
  const raw = "start\nprogress 10%\rprogress 50%\rprogress 100%\nend";
  const normalized = normalizeCommandOutput(raw);
  assert.equal(normalized, "start\nprogress 100%\nend");
});

test("truncateMiddle preserves both opening and closing context", () => {
  const raw = Array.from({ length: 12 }, (_, index) => `line-${index + 1}`).join("\n");
  const truncated = truncateMiddle(raw, { maxLines: 6, maxBytes: 200, headLines: 2, tailLines: 3 });
  assert.equal(truncated.truncated, true);
  assert.match(truncated.content, /^line-1\nline-2\n\[\.\.\. 7 lines omitted \.\.\.\]\nline-10\nline-11\nline-12$/);
});

test("bash tool definition keeps sandbox guidance concise", () => {
  const def = getBashToolDefinition({ cwd: "/tmp", executionTarget: "sandbox" });
  assert.match(def.description, /sandboxed/);
  assert.match(def.description, /hostApproval/);
  assert.doesNotMatch(def.description, /sandbox-exec|bubblewrap/);

  const hostDef = getBashToolDefinition({ cwd: "/tmp", executionTarget: "host" });
  assert.doesNotMatch(hostDef.description, /hostApproval/);
  assert.equal("hostApproval" in (hostDef.inputSchema as any).properties, false);
});

test("bash exposes dated artifact directory to shell commands", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  try {
    const tool = createBashTool(cwd, { artifactDir: "2026/05/10" });
    const result = await tool.execute("tool-1", {
      label: "bash",
      command: "printf '%s' \"$MOLIBOT_SCRATCH_ARTIFACT_DIR\""
    });

    assert.equal(firstText(result), "2026/05/10");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash relocates newly generated root artifacts into dated artifact directory", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  try {
    const tool = createBashTool(cwd, { artifactDir: "2026/05/10" });
    const result = await tool.execute("tool-1", {
      label: "bash",
      command: "printf 'image' > flying_pig_cartoon.png"
    });

    assert.equal(existsSync(join(cwd, "flying_pig_cartoon.png")), false);
    assert.equal(readFileSync(join(cwd, "2026/05/10/flying_pig_cartoon.png"), "utf8"), "image");
    assert.match(firstText(result), /Moved generated artifact\(s\).*2026\/05\/10\/flying_pig_cartoon\.png/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash relocates modified existing root artifacts into dated artifact directory", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  try {
    writeFileSync(join(cwd, "gold_daily_20260524_momo.html"), "old", "utf8");
    const tool = createBashTool(cwd, { artifactDir: "2026/05/24" });
    const result = await tool.execute("tool-1", {
      label: "bash",
      command: "sleep 0.01; printf 'new' > gold_daily_20260524_momo.html"
    });

    assert.equal(existsSync(join(cwd, "gold_daily_20260524_momo.html")), false);
    assert.equal(readFileSync(join(cwd, "2026/05/24/gold_daily_20260524_momo.html"), "utf8"), "new");
    assert.match(firstText(result), /Moved generated artifact\(s\).*2026\/05\/24\/gold_daily_20260524_momo\.html/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("project bash leaves modified project files in place", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-project-bash-"));
  const toolOutputDir = mkdtempSync(join(tmpdir(), "molibot-project-output-"));
  try {
    writeFileSync(join(cwd, "README.md"), "before", "utf8");
    const tool = createBashTool(cwd, {
      artifactDir: "2026/07/11",
      relocateRootArtifacts: false,
      toolOutputDir
    });
    await tool.execute("tool-1", {
      label: "bash",
      command: "printf 'after' > README.md"
    });

    assert.equal(readFileSync(join(cwd, "README.md"), "utf8"), "after");
    assert.equal(existsSync(join(cwd, "2026/07/11/README.md")), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
    rmSync(toolOutputDir, { recursive: true, force: true });
  }
});

test("project bash stores truncated full output outside the project root", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-project-bash-"));
  const toolOutputDir = mkdtempSync(join(tmpdir(), "molibot-project-output-"));
  try {
    const tool = createBashTool(cwd, {
      relocateRootArtifacts: false,
      toolOutputDir
    });
    const result = await tool.execute("tool-1", {
      label: "bash",
      command: "for i in $(seq 1 700); do printf 'line-%s-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\\n' \"$i\"; done"
    });
    const details = result.details as { fullOutputPath?: string } | undefined;

    assert.ok(details?.fullOutputPath?.startsWith(toolOutputDir));
    assert.equal(existsSync(details?.fullOutputPath ?? ""), true);
    assert.equal(existsSync(join(cwd, ".mom-tool-output")), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
    rmSync(toolOutputDir, { recursive: true, force: true });
  }
});

test("bash leaves non-artifact root support files in place", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  try {
    const tool = createBashTool(cwd, { artifactDir: "2026/05/10" });
    await tool.execute("tool-1", {
      label: "bash",
      command: "printf '{}' > package.json"
    });

    assert.equal(readFileSync(join(cwd, "package.json"), "utf8"), "{}");
    assert.equal(existsSync(join(cwd, "2026/05/10/package.json")), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash keeps host env inheritance when execution targets the host", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  const previous = process.env.MOLIBOT_BASH_HOST_ENV_TEST;
  process.env.MOLIBOT_BASH_HOST_ENV_TEST = "host-visible";
  try {
    const tool = createBashTool(cwd, {
      executionTarget: "host"
    });
    const result = await tool.execute("tool-1", {
      label: "bash",
      command: "printf '%s' \"$MOLIBOT_BASH_HOST_ENV_TEST\""
    });

    assert.equal(firstText(result), "host-visible");
  } finally {
    if (previous === undefined) {
      delete process.env.MOLIBOT_BASH_HOST_ENV_TEST;
    } else {
      process.env.MOLIBOT_BASH_HOST_ENV_TEST = previous;
    }
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash can request host tool approval without a separate approval tool", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  const pendingApprovals: HostBashApprovalRecord[] = [];
  let settings: RuntimeSettings = structuredClone(defaultRuntimeSettings);
  try {
    const tool = createBashTool(cwd, {
      hostApproval: {
        channel: "telegram",
        chatId: "chat-1",
        scopeId: "chat-1",
        sessionId: "session-1",
        runId: "automation-run-2",
        store: hostApprovalStore(),
        hostBashStore: capturingHostBashStore(pendingApprovals),
        getSettings: () => settings,
        updateSettings: (patch: any) => {
          settings = { ...settings, ...patch } as RuntimeSettings;
          return settings;
        }
      } as any
    });
    const result = await tool.execute("tool-1", {
      label: "bash",
      command: "agent-browser --open",
      hostApproval: {
        reason: "Requires browser IPC outside the sandbox.",
        permissions: {
          filesystem: "scratch-only",
          network: "internet"
        }
      }
    });

    assert.equal(pendingApprovals.length, 1);
    assert.equal(pendingApprovals[0]?.command, "agent-browser");
    assert.equal(pendingApprovals[0]?.approvalMode, "persistent");
    assert.equal(pendingApprovals[0]?.pendingAction?.kind, "run_approved_host_bash");
    assert.equal(pendingApprovals[0]?.pendingAction?.runId, "automation-run-2");
    assert.deepEqual(pendingApprovals[0]?.pendingAction?.args, ["--open"]);
    assert.match(firstText(result), /Host Bash approval requested/);
    assert.equal(Boolean(result.details && "hostBashApproval" in result.details), true);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash requests persistent host approval for longbridge pipeline with safe helper", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  const pendingApprovals: HostBashApprovalRecord[] = [];
  let settings: RuntimeSettings = structuredClone(defaultRuntimeSettings);
  try {
    const tool = createBashTool(cwd, {
      hostApproval: {
        channel: "telegram",
        chatId: "chat-1",
        scopeId: "chat-1",
        sessionId: "session-1",
        store: hostApprovalStore(),
        hostBashStore: capturingHostBashStore(pendingApprovals),
        getSettings: () => settings,
        updateSettings: (patch: any) => {
          settings = { ...settings, ...patch } as RuntimeSettings;
          return settings;
        }
      } as any
    });
    const result = await tool.execute("tool-1", {
      label: "bash",
      command: "longbridge news FIG.US 2>&1 | head -30",
      hostApproval: { reason: "Needs host longbridge access." }
    });

    assert.equal(pendingApprovals.length, 1);
    assert.equal(pendingApprovals[0]?.approvalMode, "persistent");
    assert.equal(pendingApprovals[0]?.toolId, "longbridge");
    assert.equal(pendingApprovals[0]?.command, "longbridge");
    assert.equal(pendingApprovals[0]?.pendingAction?.originalCommand, "longbridge news FIG.US 2>&1 | head -30");
    assert.equal(pendingApprovals[0]?.classification?.kind, "persistent-capability");
    assert.match(firstText(result), /Host Bash approval requested/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash ignores hostApproval and runs directly in full access", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  const pendingApprovals: HostBashApprovalRecord[] = [];
  try {
    const tool = createBashTool(cwd, {
      executionTarget: "host",
      hostApproval: {
        channel: "telegram",
        chatId: "chat-1",
        scopeId: "chat-1",
        sessionId: "session-1",
        store: hostApprovalStore(),
        hostBashStore: capturingHostBashStore(pendingApprovals)
      } as any
    });
    const result = await tool.execute("tool-1", {
      label: "bash",
      command: "printf '%s' host-full-access",
      hostApproval: {
        reason: "Host full access is already enabled.",
        permissions: {
          filesystem: "workspace-write",
          network: "internet"
        }
      }
    });

    assert.equal(firstText(result), "host-full-access");
    assert.equal(pendingApprovals.length, 0);
    assert.equal(Boolean(result.details && "hostBashApproval" in result.details), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash can request one-time host approval for compound shell commands", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  let settings: RuntimeSettings = structuredClone(defaultRuntimeSettings);
  const dbStore = getHostBashStore() as any;
  dbStore.db.exec("DELETE FROM approvals");
  try {
    const tool = createBashTool(cwd, {
      hostApproval: {
        channel: "telegram",
        chatId: "chat-1",
        scopeId: "chat-1",
        sessionId: "session-1",
        store: hostApprovalStore(),
        // The blocking approval wait would poll the real store for minutes;
        // collapse it so this test exercises the pending-request fallback.
        approvalWaitTimeoutMs: 1,
        getSettings: () => settings,
        updateSettings: (patch: any) => {
          settings = { ...settings, ...patch } as RuntimeSettings;
          return settings;
        }
      } as any
    });
    const result = await tool.execute("tool-1", {
      label: "bash",
      command: "mkdir -p ~/.molibot/skills\nmv ./weread-skills ~/.molibot/skills/",
      hostApproval: { reason: "Needs one-time install flow." }
    });

    const pending = getHostBashStore().listPending("chat-1");
    assert.equal(pending.length, 1);
    assert.equal(pending[0]?.approvalMode, "ephemeral");
    assert.equal(pending[0]?.pendingAction?.kind, "run_one_time_host_script");
    assert.equal(settings.hostTools.approvedTools.length, 0);
    assert.match(firstText(result), /Host (Bash|tool) approval requested/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash blocks on host approval and executes inline once the request is approved", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  let settings: RuntimeSettings = structuredClone(defaultRuntimeSettings);
  const dbStore = getHostBashStore() as any;
  dbStore.db.exec("DELETE FROM approvals");
  try {
    const tool = createBashTool(cwd, {
      hostApproval: {
        channel: "telegram",
        chatId: "chat-1",
        scopeId: "chat-1",
        sessionId: "session-1",
        store: hostApprovalStore(),
        approvalWaitTimeoutMs: 10_000,
        getSettings: () => settings,
        updateSettings: (patch: any) => {
          settings = { ...settings, ...patch } as RuntimeSettings;
          return settings;
        }
      } as any
    });
    const pendingResult = tool.execute("tool-1", {
      label: "bash",
      command: "echo blocked-approve-test\ntrue",
      hostApproval: { reason: "Needs one-time host echo." }
    });

    // Approve the request while the bash tool call is blocked on it.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const pending = getHostBashStore().listPending("chat-1");
    assert.equal(pending.length, 1);
    getHostBashStore().approve("chat-1", pending[0]!.id, { scope: "once" });

    const result = await pendingResult;
    assert.match(firstText(result), /blocked-approve-test/);
    assert.equal(getHostBashStore().getApprovalRecord(pending[0]!.id)?.status, "executed");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash executes approved Host Bash without calling sandbox shell", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  const approvedHostBash: ApprovedHostBashEntry = {
    id: "hbw-printf",
    toolId: "printf",
    displayName: "printf",
    command: "printf",
    reason: "approved for host execution",
    permissions: {
      envAllowlist: ["PATH"],
      filesystem: "scratch-only",
      network: "none"
    },
    approvedAt: "2026-05-13T00:00:00.000Z",
    approvedFromRecordId: "hba-printf",
    channel: "telegram",
    chatId: "chat-1",
    scopeId: "chat-1",
    enabled: true
  };
  let shellCalled = false;
  try {
    const def = getBashToolDefinition({
      cwd,
      executionTarget: "sandbox",
      hostApproval: {
        channel: "telegram",
        chatId: "chat-1",
        scopeId: "chat-1",
        sessionId: "session-1",
        store: hostApprovalStore(),
        hostBashStore: {
          getApprovedEntry: (toolId: string) => toolId === "printf" ? approvedHostBash : undefined
        } as any
      }
    });
    const result = await def.handler({
      label: "bash",
      command: "printf '%s' approved-host"
    }, {
      runId: "tool-1",
      sessionId: "session-1",
      workspaceId: "personal",
      actorId: "chat-1",
      cwd,
      fs: {
        readText: async () => "",
        writeText: async () => {}
      },
      shell: {
        run: async () => {
          shellCalled = true;
          return { exitCode: 1, stdout: "", stderr: "sandbox should not run" };
        }
      },
      network: {
        fetch: async () => ({})
      },
      emit: () => {}
    } satisfies ToolExecutionContext);

    assert.equal(result.ok, true);
    const item = Array.isArray(result.content) ? result.content[0] : undefined;
    assert.equal(item?.type === "text" ? item.text : "", "approved-host");
    assert.equal(shellCalled, false);
    assert.equal((result.details as { hostBash?: boolean } | undefined)?.hostBash, true);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash executes approved host pipeline with safe helper without calling sandbox shell", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  const approvedHostBash = approvedHostBashEntry("printf");
  let shellCalled = false;
  try {
    const def = getBashToolDefinition({
      cwd,
      executionTarget: "sandbox",
      hostApproval: {
        channel: "telegram",
        chatId: "chat-1",
        scopeId: "chat-1",
        sessionId: "session-1",
        store: hostApprovalStore(),
        hostBashStore: {
          getApprovedEntry: (toolId: string) => toolId === "printf" ? approvedHostBash : undefined
        } as any
      }
    });
    const result = await def.handler({
      label: "bash",
      command: "printf 'alpha\\nbeta\\n' 2>&1 | head -1"
    }, {
      runId: "tool-1",
      sessionId: "session-1",
      workspaceId: "personal",
      actorId: "chat-1",
      cwd,
      fs: {
        readText: async () => "",
        writeText: async () => {}
      },
      shell: {
        run: async () => {
          shellCalled = true;
          return { exitCode: 1, stdout: "", stderr: "sandbox should not run" };
        }
      },
      network: {
        fetch: async () => ({})
      },
      emit: () => {}
    } satisfies ToolExecutionContext);

    assert.equal(result.ok, true);
    const item = Array.isArray(result.content) ? result.content[0] : undefined;
    assert.equal(item?.type === "text" ? item.text : "", "alpha\n");
    assert.equal(shellCalled, false);
    assert.equal((result.details as { hostBash?: boolean } | undefined)?.hostBash, true);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash reports an unavailable enabled sandbox as a structured blocked result", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  try {
    const def = getBashToolDefinition({ cwd });
    const result = await def.handler({ label: "bash", command: "printf unsafe" }, {
      runId: "tool-1",
      sessionId: "session-1",
      workspaceId: "personal",
      actorId: "chat-1",
      cwd,
      fs: { readText: async () => "", writeText: async () => {} },
      shell: {
        run: async () => {
          throw new Error("Sandbox unavailable: Sandbox dependencies are missing. Command was not executed.");
        }
      },
      network: { fetch: async () => ({}) },
      emit: () => {}
    } satisfies ToolExecutionContext);

    assert.equal(result.ok, false);
    assert.match(result.error ?? "", /Command was not executed/);
    assert.deepEqual(result.details, {
      sandboxApplied: false,
      sandboxBlocked: true,
      sandboxErrorCode: "sandbox_unavailable"
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash executes approved same-tool chained commands with safe helper through host bash", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  const approvedHostBash = approvedHostBashEntry("printf");
  let shellCalled = false;
  try {
    const def = getBashToolDefinition({
      cwd,
      executionTarget: "sandbox",
      hostApproval: {
        channel: "telegram",
        chatId: "chat-1",
        scopeId: "chat-1",
        sessionId: "session-1",
        store: hostApprovalStore(),
        hostBashStore: {
          getApprovedEntry: (toolId: string) => toolId === "printf" ? approvedHostBash : undefined
        } as any
      }
    });
    const result = await def.handler({
      label: "bash",
      command: "printf 'opened\\n' && sleep 0 && printf 'closed\\n'"
    }, {
      runId: "tool-1",
      sessionId: "session-1",
      workspaceId: "personal",
      actorId: "chat-1",
      cwd,
      fs: {
        readText: async () => "",
        writeText: async () => {}
      },
      shell: {
        run: async () => {
          shellCalled = true;
          return { exitCode: 1, stdout: "", stderr: "sandbox should not run" };
        }
      },
      network: {
        fetch: async () => ({})
      },
      emit: () => {}
    } satisfies ToolExecutionContext);

    assert.equal(result.ok, true);
    const item = Array.isArray(result.content) ? result.content[0] : undefined;
    assert.equal(item?.type === "text" ? item.text : "", "opened\nclosed\n");
    assert.equal(shellCalled, false);
    assert.equal((result.details as { hostBash?: boolean } | undefined)?.hostBash, true);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash runs approved host tools through shell before sandbox/plain execution", async () => {
  const cwd = process.cwd();
  process.env.MOLIBOT_APPROVED_BASH_TOKEN = "expanded";
  const approvedHostBash: ApprovedHostBashEntry = {
    id: "hbw-printf",
    toolId: "printf",
    displayName: "printf",
    command: "printf",
    reason: "approved for host execution",
    permissions: {
      envAllowlist: ["PATH"],
      filesystem: "scratch-only",
      network: "none"
    },
    approvedAt: "2026-05-13T00:00:00.000Z",
    approvedFromRecordId: "hba-printf",
    channel: "telegram",
    chatId: "chat-1",
    scopeId: "chat-1",
    enabled: true
  };
  let settings: RuntimeSettings = {
    ...structuredClone(defaultRuntimeSettings),
    hostTools: {
      pendingApprovals: [],
      approvalHistory: [],
      approvedTools: [{
        toolId: "printf",
        displayName: "printf",
        command: "printf",
        reason: "approved for host execution",
        permissions: {
          envAllowlist: ["PATH"],
          filesystem: "scratch-only",
          network: "none"
        },
        approvedAt: "2026-05-13T00:00:00.000Z",
        approvedFromRequestId: "hta-printf",
        channel: "telegram",
        chatId: "chat-1",
        scopeId: "chat-1",
        enabled: true
      }]
    }
  };
  try {
    const tool = createBashTool(cwd, {
      hostApproval: {
        channel: "telegram",
        chatId: "chat-1",
        scopeId: "chat-1",
        sessionId: "session-1",
        store: hostApprovalStore(),
        hostBashStore: {
          getApprovedEntry: (toolId: string) => toolId === "printf" ? approvedHostBash : undefined
        } as any,
        getSettings: () => settings,
        updateSettings: (patch: any) => {
          settings = { ...settings, ...patch } as RuntimeSettings;
          return settings;
        }
      } as any
    });
    const result = await tool.execute("tool-1", {
      label: "bash",
      command: "printf 'hello %s' \"$MOLIBOT_APPROVED_BASH_TOKEN\""
    });

    assert.equal(firstText(result), "hello expanded");
    assert.equal((result.details as { hostBash?: boolean } | undefined)?.hostBash, true);
  } finally {
    delete process.env.MOLIBOT_APPROVED_BASH_TOKEN;
  }
});

test("bash auto-requests host approval after sandbox permission failure for single commands", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  const blockedFile = join(cwd, "blocked.txt");
  writeFileSync(blockedFile, "secret", "utf8");
  let settings: RuntimeSettings = structuredClone(defaultRuntimeSettings);
  const dbStore = getHostBashStore() as any;
  dbStore.db.exec("DELETE FROM approvals");
  try {
    const tool = createBashTool(cwd, {
      executionTarget: "sandbox",
      hostApproval: {
        channel: "telegram",
        chatId: "chat-1",
        scopeId: "chat-1",
        sessionId: "session-1",
        store: hostApprovalStore(),
        // The blocking approval wait would poll the real store for minutes;
        // collapse it so this test exercises the pending-request fallback.
        approvalWaitTimeoutMs: 1,
        getSettings: () => settings,
        updateSettings: (patch: any) => {
          settings = { ...settings, ...patch } as RuntimeSettings;
          return settings;
        }
      } as any
    });
    const result = await tool.execute("tool-1", {
      label: "bash",
      command: `cat ${JSON.stringify(blockedFile)}`
    });

    if ((result.details as { sandboxApplied?: boolean; sandboxWarning?: string } | undefined)?.sandboxApplied !== true) {
      return;
    }
    assert.match(firstText(result), /host approval was requested automatically/i);
    const pending = getHostBashStore().listPending("chat-1");
    assert.equal(pending.length, 1);
    assert.equal(pending[0]?.command, "cat");
    assert.equal(Boolean(result.details && "hostBashApproval" in result.details), true);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/Sandbox is not supported|sandbox-runtime|dependencies/i.test(message)) {
      return;
    }
    throw error;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bash falls back to host bash after sandbox denial when session approval mode is enabled", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  const blockedFile = join(cwd, "blocked.txt");
  writeFileSync(blockedFile, "secret", "utf8");
  let settings: RuntimeSettings = structuredClone(defaultRuntimeSettings);
  const dbStore = getHostBashStore() as any;
  dbStore.db.exec("DELETE FROM approvals");
  try {
    const tool = createBashTool(cwd, {
      executionTarget: "sandbox",
      hostApproval: {
        channel: "telegram",
        chatId: "chat-1",
        scopeId: "chat-1",
        sessionId: "session-1",
        store: hostApprovalStore("session") as any,
        getSettings: () => settings,
        updateSettings: (patch: any) => {
          settings = { ...settings, ...patch } as RuntimeSettings;
          return settings;
        }
      } as any
    });
    const result = await tool.execute("tool-1", {
      label: "bash",
      command: `cat ${JSON.stringify(blockedFile)}`
    });

    const details = result.details as { sandboxApplied?: boolean; sandboxWarning?: string } | undefined;
    if (!details?.sandboxWarning?.includes("session-approved host bash fallback")) {
      return;
    }
    assert.equal((result.details as { hostBash?: boolean } | undefined)?.hostBash, true);
    assert.match(firstText(result), /secret/);
    assert.match(firstText(result), /\[SESSION\] Sandbox was bypassed for this session/);
    assert.equal(getHostBashStore().listPending("chat-1").length, 0);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/Sandbox is not supported|sandbox-runtime|dependencies/i.test(message)) {
      return;
    }
    throw error;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("full access executes a host command directly: no sandbox first, no approval card", async () => {
  // The unified Auto promise: the command never runs inside a sandbox, so
  // there is no denial to parse and re-run; a failed host command reports its
  // actual error instead of requesting sandbox approval.
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  const dbStore = getHostBashStore() as any;
  dbStore.db.exec("DELETE FROM approvals");
  try {
    const tool = createBashTool(cwd, {
      executionTarget: "host",
      hostApproval: {
        channel: "web",
        chatId: "chat-1",
        scopeId: "chat-1",
        sessionId: "session-1",
        store: hostApprovalStore("default") as any
      }
    });

    const ok = await tool.execute("tool-1", {
      label: "bash",
      command: "printf 'host-ran-directly'"
    });
    assert.equal(firstText(ok), "host-ran-directly");
    assert.equal(getHostBashStore().listPending("chat-1").length, 0);

    // An explicit hostApproval request obeys Auto too: same direct execution,
    // still no pending permission request.
    const explicit = await tool.execute("tool-2", {
      label: "bash",
      command: "printf 'explicit-host-access'",
      hostApproval: { reason: "Model asked for host access explicitly." }
    });
    assert.equal(firstText(explicit), "explicit-host-access");
    assert.equal(getHostBashStore().listPending("chat-1").length, 0);
    assert.equal(Boolean(explicit.details && "hostBashApproval" in explicit.details), false);

    // A failing host command reports its real error; no approval is created.
    // The standalone tool wrapper surfaces failures as thrown errors.
    await assert.rejects(
      tool.execute("tool-3", { label: "bash", command: "exit 9" }),
      /exited with code 9/
    );
    assert.equal(getHostBashStore().listPending("chat-1").length, 0);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("approving a multi-capability pipeline stays one-time and grants no global tools", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  let settings: RuntimeSettings = structuredClone(defaultRuntimeSettings);
  const dbStore = getHostBashStore() as any;
  dbStore.db.exec("DELETE FROM approvals");
  try {
    const tool = createBashTool(cwd, {
      hostApproval: {
        channel: "telegram",
        chatId: "chat-pipe",
        scopeId: "chat-pipe",
        sessionId: "session-1",
        store: hostApprovalStore(),
        approvalWaitTimeoutMs: 1,
        getSettings: () => settings,
        updateSettings: (patch: any) => {
          settings = { ...settings, ...patch } as RuntimeSettings;
          return settings;
        }
      } as any
    });

    await tool.execute("tool-1", {
      label: "bash",
      // Two real capabilities joined by a pipe. `curl … | jq …` would not
      // exercise this path: `jq` is a safe helper, so that command already
      // classifies as a single capability.
      command: "mkdir -p ./out | mv ./a ./out",
      hostApproval: { reason: "Call the API." }
    });

    const pending = getHostBashStore().listPending("chat-pipe");
    assert.equal(pending.length, 1);
    assert.equal(pending[0]?.approvalMode, "ephemeral");

    getHostBashStore().approve("chat-pipe", pending[0]!.id);

    assert.equal(Boolean(getHostBashStore().getApprovedEntry("mkdir")?.enabled), false);
    assert.equal(Boolean(getHostBashStore().getApprovedEntry("mv")?.enabled), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("a bound execution environment owns the standalone bash tool's shell runs", async () => {
  // Regression (unified execution modes review): passing only executionTarget
  // left the subagent bash on the legacy direct-host wrapper — a simulated
  // unavailable sandbox never blocked it. The bound backend is the mechanism.
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  try {
    const viaBackend: string[] = [];
    const scripted = {
      backend: { id: "scripted", displayName: "Scripted", executionTarget: "sandbox" as const, supportsNetworkDomainRestrictions: true, supportsFilesystemRestrictions: true, supportsEnvInjection: true },
      workspaceDir: cwd,
      execute: async (request: { command: string; cwd: string }) => {
        viaBackend.push(request.command);
        return { code: 0, stdout: "sandbox-ran", stderr: "", sandboxApplied: true };
      }
    };
    const sandboxed = createBashTool(cwd, { executionTarget: "sandbox", executionEnvironment: scripted as never });
    const result = await sandboxed.execute("tool-1", { label: "bash", command: "echo probe" });
    assert.equal(firstText(result), "sandbox-ran");
    assert.deepEqual(viaBackend, ["echo probe"], "the command must run through the bound backend, never the host wrapper");

    // Fail closed: a Plan-mode environment refuses instead of escaping to host.
    const planEnvironment = {
      backend: scripted.backend,
      workspaceDir: cwd,
      execute: async () => { throw new Error("Plan mode is read-only: shell execution is unavailable."); }
    };
    const planTool = createBashTool(cwd, { executionTarget: "none", executionEnvironment: planEnvironment as never });
    await assert.rejects(
      planTool.execute("tool-2", { label: "bash", command: "echo must-not-run" }),
      /Plan mode is read-only/
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("a subagent-bound sandbox environment fails closed when the provider is unavailable", async () => {
  // Reviewer repro: with the sandbox simulated unavailable, the subagent bash
  // entry used to create the file anyway on the host. The bound backend is the
  // only shell path, so an unavailable provider must fail the call.
  const { bindExecutionEnvironment } = await import("$lib/server/agent/exec/executionBackend.js");
  const { setSandboxProvider, getSandboxProvider } = await import("$lib/server/agent/tools/sandbox.js");
  const { defaultToolSandboxSettings } = await import("$lib/server/settings/toolSandbox.js");
  const unavailable = {
    name: "missing-subagent-sandbox",
    checkDependencies: () => false,
    async initialize() {},
    async reset() {},
    async wrapWithSandbox(command: string) { return command; },
    isInitialized: () => false,
    getLastError: () => "dependencies missing"
  };
  const originalProvider = getSandboxProvider();
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  const target = join(cwd, "must-not-exist.txt");
  try {
    setSandboxProvider(unavailable);
    const environment = bindExecutionEnvironment({
      executionTarget: "sandbox",
      workspaceDir: cwd,
      sandboxSettings: defaultToolSandboxSettings
    });
    const tool = createBashTool(cwd, { executionTarget: "sandbox", executionEnvironment: environment });
    await assert.rejects(
      tool.execute("tool-1", { label: "bash", command: `printf x > ${JSON.stringify(target)}` }),
      /Sandbox unavailable/
    );
    assert.equal(existsSync(target), false, "no file may be created when the sandbox cannot start");
  } finally {
    setSandboxProvider(originalProvider);
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("bound-environment sandbox denials still escalate into a Host Bash approval", async () => {
  // Reviewer repro: the bound backend wrapper dropped sandboxApplied, so the
  // bash handler could not recognize a sandbox denial and the approval request
  // count stayed at 0. The metadata must survive the environment boundary.
  const cwd = mkdtempSync(join(tmpdir(), "molibot-bash-"));
  const pendingApprovals: HostBashApprovalRecord[] = [];
  let settings: RuntimeSettings = structuredClone(defaultRuntimeSettings);
  try {
    const denialEnvironment = {
      backend: { id: "scripted", displayName: "Scripted", executionTarget: "sandbox" as const, supportsNetworkDomainRestrictions: true, supportsFilesystemRestrictions: true, supportsEnvInjection: true },
      workspaceDir: cwd,
      execute: async () => ({
        code: 1, stdout: "", stderr: "longbridge: Operation not permitted",
        sandboxApplied: true, warning: undefined
      })
    };
    const tool = createBashTool(cwd, {
      executionTarget: "sandbox",
      executionEnvironment: denialEnvironment as never,
      hostApproval: {
        channel: "telegram",
        chatId: "chat-1",
        scopeId: "chat-1",
        sessionId: "session-1",
        store: hostApprovalStore(),
        hostBashStore: capturingHostBashStore(pendingApprovals),
        // Collapse the inline wait so the test exercises the recorded request.
        approvalWaitTimeoutMs: 1,
        getSettings: () => settings,
        updateSettings: (patch: any) => {
          settings = { ...settings, ...patch } as RuntimeSettings;
          return settings;
        }
      } as any
    });
    const result = await tool.execute("tool-1", {
      label: "bash",
      command: "longbridge news FIG.US",
      hostApproval: undefined
    });

    assert.equal(pendingApprovals.length, 1, "the sandbox denial must raise exactly one approval request");
    assert.equal(pendingApprovals[0]?.command, "longbridge");
    assert.match(firstText(result), /host approval was requested automatically/i, "the denial requests approval instead of returning the raw EPERM");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});


test("command progress coalesces chunks, keeps recent output and stops after abort", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = new AbortController();
  const updates: string[] = [];
  const progress = commandOutputProgress(output => updates.push(output), controller.signal);
  progress.push("x".repeat(5000));
  progress.push("\x1b[32mRun Tests\x1b[0m");
  assert.equal(updates.length, 0);
  t.mock.timers.tick(500);
  assert.equal(updates.length, 1);
  assert.ok(updates[0].endsWith("Run Tests"));
  assert.ok(updates[0].length <= 4000);
  progress.flush();
  assert.equal(updates.length, 1);
  progress.push("late");
  controller.abort();
  progress.flush();
  t.mock.timers.tick(1000);
  assert.equal(updates.length, 1);
});
