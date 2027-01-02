import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPiPreparationEffects, PiPreparationRecoveryError } from "$lib/server/agent/durable/piPreparationEffects.js";
import { execCommand, ToolExecutionTimeoutError } from "$lib/server/agent/tools/helpers.js";
import {
  DEFAULT_BASH_TIMEOUT_SECONDS,
  LONG_COMMAND_BASH_TIMEOUT_SECONDS,
  defaultBashTimeoutSeconds,
  effectiveBashTimeoutSeconds,
  getBashToolDefinition,
  isLongRunningBashCommand
} from "$lib/server/agent/tools/bash.js";
import type { ToolExecutionContext } from "$lib/server/agent/tools/toolTypes.js";

function memoHarness() {
  const entries = new Map<string, unknown>();
  const writes: string[] = [];
  return {
    entries,
    writes,
    api: {
      memo: async function (key: string, valueOrContext: unknown, maybeContext?: unknown) {
        if (arguments.length >= 3) {
          writes.push(key);
          entries.set(key, valueOrContext);
          return valueOrContext;
        }
        return entries.has(key) ? structuredClone(entries.get(key)) : undefined;
      }
    }
  };
}

function effectContext(controller = new AbortController()) {
  return {
    controller,
    context: {
      abortSignal: controller.signal
    } as never
  };
}

test("execCommand resolves its own timeout as a structured known outcome", async () => {
  const startedAt = Date.now();
  const result = await execCommand("printf 'partial-before'; sleep 2; printf 'after'", {
    cwd: process.cwd(),
    timeoutSeconds: 0.4
  });
  assert.equal(result.timedOut, true);
  assert.equal(result.code, 124);
  assert.equal(result.timeoutSeconds, 0.4);
  assert.match(result.stdout, /partial-before/);
  assert.doesNotMatch(result.stdout, /after/);
  assert.ok(Date.now() - startedAt < 1500, "timed-out command should be killed promptly");
});

test("execCommand still rejects an owner Stop abort", async () => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("owner stopped")), 80);
  try {
    await assert.rejects(
      execCommand("sleep 2", { cwd: process.cwd(), signal: controller.signal }),
      /owner stopped/
    );
  } finally {
    clearTimeout(timer);
  }
});

test("execCommand treats a runtime timeout abort as a structured timeout", async () => {
  const controller = new AbortController();
  controller.abort(new ToolExecutionTimeoutError("tool ceiling"));
  const result = await execCommand("printf never", {
    cwd: process.cwd(),
    timeoutSeconds: 12,
    signal: controller.signal
  });
  assert.deepEqual(result, {
    stdout: "",
    stderr: "",
    code: 124,
    timedOut: true,
    timeoutSeconds: 12
  });
});

test("preparation hook failures are known refusals without an intent or recovery error", async () => {
  const memo = memoHarness();
  const ctx = effectContext();
  const effects = createPiPreparationEffects(memo.api as never, ctx.context, () => {});
  let executed = 0;
  await assert.rejects(
    effects.run("sandbox", { command: "x" }, async () => { executed += 1; return "ok"; }, {
      prepare: async () => { throw new Error("Sandbox unavailable: missing deps. Command was not executed."); }
    }),
    /Sandbox unavailable: missing deps/
  );
  assert.equal(executed, 0);
  assert.equal(memo.writes.some((key) => key.endsWith(":intent") || key.endsWith(":receipt")), false);
});

test("preparation succeeds before intent and the structured timeout result is retained as a receipt", async () => {
  const memo = memoHarness();
  const ctx = effectContext();
  const effects = createPiPreparationEffects(memo.api as never, ctx.context, () => {});
  const order: string[] = [];
  const result = await effects.run("sandbox", { command: "slow" }, async () => {
    order.push("execute");
    return { code: 124, timedOut: true, timeoutSeconds: 5 };
  }, {
    prepare: async () => { order.push("prepare"); }
  });
  assert.deepEqual(order, ["prepare", "execute"]);
  assert.equal(result.code, 124);
  assert.equal(result.timedOut, true);
  assert.equal(memo.writes.some((key) => key.endsWith(":intent")), true);
  assert.equal(memo.writes.some((key) => key.endsWith(":receipt")), true);
  let calledAgain = 0;
  const cached = await effects.run("sandbox", { command: "slow" }, async () => {
    calledAgain += 1;
    return { code: 0 };
  }, {
    prepare: async () => { calledAgain += 1; }
  });
  assert.equal(calledAgain, 0, "a completed preparation is served from its receipt");
  assert.equal((cached as { timedOut?: boolean }).timedOut, true);
});

test("owner Stop during preparation still propagates the abort reason", async () => {
  const memo = memoHarness();
  const ctx = effectContext();
  const effects = createPiPreparationEffects(memo.api as never, ctx.context, () => {});
  await assert.rejects(
    effects.run("sandbox", { command: "x" }, async () => "never", {
      prepare: async () => {
        ctx.controller.abort(new Error("owner stop"));
      }
    }),
    /owner stop/
  );
  assert.equal(memo.writes.some((key) => key.endsWith(":intent")), false);
});

test("owner Stop during execute propagates instead of becoming recovery unknown", async () => {
  const memo = memoHarness();
  const ctx = effectContext();
  const effects = createPiPreparationEffects(memo.api as never, ctx.context, () => {});
  await assert.rejects(
    effects.run("sandbox", { command: "x" }, async () => {
      ctx.controller.abort(new Error("owner stop during execute"));
      throw new Error("command aborted");
    }),
    (error: unknown) => error instanceof Error && /owner stop during execute/.test(error.message)
      && !(error instanceof PiPreparationRecoveryError)
  );
});

test("an ordinary command failure after intent is still unknown for recovery", async () => {
  const memo = memoHarness();
  const ctx = effectContext();
  const effects = createPiPreparationEffects(memo.api as never, ctx.context, () => {});
  await assert.rejects(
    effects.run("sandbox", { command: "x" }, async () => { throw new Error("transport vanished"); }),
    (error: unknown) => error instanceof PiPreparationRecoveryError && /outcome is unknown/.test(error.message)
  );
  assert.equal(memo.writes.some((key) => key.endsWith(":intent")), true);
  assert.equal(memo.writes.some((key) => key.endsWith(":receipt")), false);
});

function bashContext(overrides: Partial<ToolExecutionContext> = {}): ToolExecutionContext {
  return {
    runId: "run-1",
    sessionId: "session-1",
    workspaceId: "personal",
    actorId: "owner",
    cwd: process.cwd(),
    fs: { readText: async () => "", writeText: async () => {} },
    shell: { run: async () => ({ exitCode: 0, stdout: "", stderr: "" }) },
    network: { fetch: async () => ({}) },
    emit: () => {},
    ...overrides
  };
}

test("bash sandbox preparation refusal is returned before any intent is recorded", async () => {
  const memo = memoHarness();
  const { context } = effectContext();
  const effects = createPiPreparationEffects(memo.api as never, context, () => {});
  const def = getBashToolDefinition({ cwd: process.cwd(), executionTarget: "sandbox" });
  const result = await def.handler({ label: "bash", command: "sh install.sh" }, bashContext({
    preparationEffects: effects,
    shell: {
      run: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
      prepare: async () => { throw new Error("Sandbox unavailable: missing dependency. Command was not executed."); }
    }
  }));
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /Sandbox unavailable/);
  assert.equal((result.details as { sandboxBlocked?: boolean }).sandboxBlocked, true);
  assert.equal((result.details as { sandboxErrorCode?: string }).sandboxErrorCode, "sandbox_unavailable");
  assert.equal(memo.entries.has("molibot.preparation:sandbox:intent"), false);
});

test("a bash command timeout returns a structured failure and records its receipt", async () => {
  const memo = memoHarness();
  const { context } = effectContext();
  const effects = createPiPreparationEffects(memo.api as never, context, () => {});
  const def = getBashToolDefinition({ cwd: process.cwd(), executionTarget: "sandbox" });
  const result = await def.handler({ label: "bash", command: "sh install.sh", timeout: 3 }, bashContext({
    preparationEffects: effects,
    shell: {
      run: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
      prepare: async () => ({
        execute: async () => ({
          exitCode: 124,
          stdout: "downloading...",
          stderr: "",
          sandboxApplied: true,
          timedOut: true,
          timeoutSeconds: 3
        })
      })
    }
  }));
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /timed out after 3 seconds/);
  assert.equal((result.details as { timedOut?: boolean }).timedOut, true);
  assert.equal((result.details as { timeoutSeconds?: number }).timeoutSeconds, 3);
  assert.equal(memo.entries.has("molibot.preparation:sandbox:intent"), true);
  assert.match(String([...memo.entries.keys()].find((key) => key.endsWith(":receipt")) ?? ""), /molibot\.preparation:sandbox:receipt/);
});

test("a bash command timeout through the real shell helper reports details", async () => {
  const root = mkdtempSync(join(tmpdir(), "molibot-bash-timeout-"));
  try {
    const def = getBashToolDefinition({ cwd: root, executionTarget: "host" });
    const starts = Date.now();
    const shell = {
      run: async (command: string, opts?: { cwd?: string; timeoutMs?: number }) => {
        const res = await execCommand(command, {
          cwd: opts?.cwd ?? root,
          timeoutSeconds: opts?.timeoutMs ? opts.timeoutMs / 1000 : undefined
        });
        return {
          exitCode: res.code,
          stdout: res.stdout,
          stderr: res.stderr,
          timedOut: res.timedOut,
          timeoutSeconds: res.timeoutSeconds
        };
      }
    };
    const result = await def.handler(
      { label: "bash", command: "printf 'before'; sleep 3; printf 'after'", timeout: 0.15 },
      bashContext({ cwd: root, shell })
    );
    assert.equal(result.ok, false);
    assert.match(result.error ?? "", /timed out after 0\.15 seconds/);
    assert.equal((result.details as { timedOut?: boolean }).timedOut, true);
    assert.ok(Date.now() - starts < 2000, "host bash timeout should stop the command");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("bash bounds foreground commands by default and documents network request bounds", async () => {
  const def = getBashToolDefinition({ cwd: process.cwd(), executionTarget: "sandbox" });
  assert.equal(DEFAULT_BASH_TIMEOUT_SECONDS, 120);
  assert.equal(LONG_COMMAND_BASH_TIMEOUT_SECONDS, 600);
  assert.match(def.description, /--connect-timeout/);
  assert.match(def.description, /--max-time/);
  let capturedTimeoutMs: number | undefined;
  const result = await def.handler({ label: "bash", command: "echo ok" }, bashContext({
    shell: {
      run: async () => ({ exitCode: 0, stdout: "ok", stderr: "" }),
      prepare: async (_command: string, opts?: { timeoutMs?: number }) => {
        capturedTimeoutMs = opts?.timeoutMs;
        return {
          execute: async () => ({ exitCode: 0, stdout: "ok", stderr: "", sandboxApplied: true })
        };
      }
    }
  }));
  assert.equal(result.ok, true);
  assert.equal(capturedTimeoutMs, DEFAULT_BASH_TIMEOUT_SECONDS * 1000);
});

test("downloads, installs and builds get a longer default timeout while explicit timeout wins", async () => {
  for (const command of [
    "curl -L -o archive.zip https://example.com/archive.zip",
    "wget https://example.com/archive.zip",
    "pnpm install",
    "npm ci",
    "pip install requests",
    "git clone https://example.com/repo.git",
    "make -j4",
    "pnpm build"
  ]) {
    assert.equal(isLongRunningBashCommand(command), true, command);
    assert.equal(defaultBashTimeoutSeconds(command), LONG_COMMAND_BASH_TIMEOUT_SECONDS, command);
    assert.equal(effectiveBashTimeoutSeconds(undefined, command), LONG_COMMAND_BASH_TIMEOUT_SECONDS, command);
  }
  assert.equal(isLongRunningBashCommand("echo ok"), false);
  assert.equal(defaultBashTimeoutSeconds("ls -la"), DEFAULT_BASH_TIMEOUT_SECONDS);
  assert.equal(effectiveBashTimeoutSeconds(15, "curl -L https://example.com/file"), 15);

  const def = getBashToolDefinition({ cwd: process.cwd(), executionTarget: "sandbox" });
  let capturedTimeoutMs: number | undefined;
  const result = await def.handler(
    { label: "bash", command: "curl -L -o file.bin https://example.com/file.bin" },
    bashContext({
      shell: {
        run: async () => ({ exitCode: 0, stdout: "ok", stderr: "" }),
        prepare: async (_command: string, opts?: { timeoutMs?: number }) => {
          capturedTimeoutMs = opts?.timeoutMs;
          return {
            execute: async () => ({ exitCode: 0, stdout: "ok", stderr: "", sandboxApplied: true })
          };
        }
      }
    })
  );
  assert.equal(result.ok, true);
  assert.equal(capturedTimeoutMs, LONG_COMMAND_BASH_TIMEOUT_SECONDS * 1000);
});
