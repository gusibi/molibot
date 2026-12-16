import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ApprovedHostBashEntry, HostBashApprovalRecord, HostBashPermissions } from "$lib/server/hostBash/index.js";
import { commandOutputProgress, normalizeCommandOutput, stripAnsi } from "$lib/server/agent/tools/helpers.js";
import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_LINES,
  formatSize,
  truncateMiddle,
  type TruncationResult
} from "$lib/server/agent/tools/truncate.js";

export interface HostBashExecutionDetails {
  hostBash: true;
  toolId: string;
  command: string;
  args: string[];
  exitCode: number;
  timedOut?: boolean;
  timeoutSeconds?: number;
  truncation?: TruncationResult;
  fullOutputPath?: string;
}

interface HostRunResult {
  stdout: string;
  stderr: string;
  code: number;
  timedOut?: boolean;
  timeoutSeconds?: number;
}

export interface ApprovedHostBashRunOutput {
  /** False for a known terminal failure (timeout or non-zero exit); the envelope itself reached a verdict. */
  ok: boolean;
  error?: string;
  timedOut?: boolean;
  timeoutSeconds?: number;
  rendered: string;
  details: HostBashExecutionDetails;
}

export function hasVisibleHostBashOutput(rendered: string): boolean {
  const normalized = rendered.trim();
  return normalized.length > 0 && normalized !== "(no output)";
}

function buildTempOutputPath(cwd: string): string {
  const dir = join(cwd, ".mom-tool-output");
  mkdirSync(dir, { recursive: true });
  return join(dir, `host-bash-${Date.now()}-${randomBytes(4).toString("hex")}.log`);
}

async function buildHostEnv(permissions: HostBashPermissions): Promise<NodeJS.ProcessEnv> {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of permissions.envAllowlist) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  // Inject browser automation timeout + sandbox env-file secrets from runtime
  // settings (lazy import to break circular dependency). Skipped under the test
  // runner so host-bash unit tests never boot the runtime singleton (which would
  // touch the real settings DB and, before the runtime test-guard, hang on live
  // channel clients); the process.env fallback below is exactly what tests want.
  try {
    const { liveServicesDisabled } = await import("$lib/server/app/env.js");
    if (liveServicesDisabled()) return env;
    const { getRuntime } = await import("$lib/server/app/runtime.js");
    const settings = getRuntime().getSettings();
    env.AGENT_BROWSER_DEFAULT_TIMEOUT = String(settings.browserAutomation.defaultTimeoutMs);

    // When a sandboxed command is denied it auto-falls-back to Host Bash, so
    // secrets that live only in the configured sandbox env file must remain
    // reachable here (gated by the same sandbox env policy). Without this, the
    // fallback path silently loses the sandbox env and reports "missing token".
    const { buildSandboxEnvFileInjection } = await import("$lib/server/agent/tools/sandbox.js");
    Object.assign(env, buildSandboxEnvFileInjection(settings.toolSandbox));
  } catch {
    // Runtime may not be initialized during tests; fall through to process.env
  }
  return env;
}

async function runHostCommand(input: {
  command: string;
  permissions: HostBashPermissions;
  cwd: string;
  timeoutSeconds?: number;
  stdin?: string;
  signal?: AbortSignal;
  onOutput?: (output: string) => void;
}): Promise<HostRunResult> {
  const shell = process.env.SHELL || (process.platform === "win32" ? "cmd.exe" : "zsh");
  const shellArgs = process.platform === "win32" ? ["/d", "/s", "/c", input.command] : ["-lc", input.command];
  input.signal?.throwIfAborted();
  const env = await buildHostEnv(input.permissions);
  input.signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timeoutSeconds = input.timeoutSeconds && input.timeoutSeconds > 0
      ? Math.min(Math.round(input.timeoutSeconds), 600)
      : 60;
    const child = spawn(shell, shellArgs, {
      cwd: input.cwd,
      env,
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"],
      shell: false
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const progress = commandOutputProgress(input.onOutput, input.signal);
    const killChild = (): void => {
      try {
        if (process.platform === "win32") {
          child.kill("SIGKILL");
        } else if (child.pid) {
          process.kill(-child.pid, "SIGKILL");
        }
      } catch {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killChild();
    }, timeoutSeconds * 1000);

    const onAbort = (): void => {
      killChild();
    };
    if (input.signal) {
      if (input.signal.aborted) {
        onAbort();
      } else {
        input.signal.addEventListener("abort", onAbort, { once: true });
      }
    }

    child.stdout?.on("data", (chunk) => {
      stdout += chunk.toString();
      progress.push(chunk.toString());
      if (stdout.length > 10 * 1024 * 1024) stdout = stdout.slice(0, 10 * 1024 * 1024);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += chunk.toString();
      progress.push(chunk.toString());
      if (stderr.length > 10 * 1024 * 1024) stderr = stderr.slice(0, 10 * 1024 * 1024);
    });

    child.on("error", (error) => {
      progress.cancel();
      clearTimeout(timer);
      if (input.signal) input.signal.removeEventListener("abort", onAbort);
      reject(error);
    });
    child.on("close", (code) => {
      progress.flush();
      clearTimeout(timer);
      if (input.signal) input.signal.removeEventListener("abort", onAbort);
      if (input.signal?.aborted) {
        try { input.signal.throwIfAborted(); }
        catch (error) { reject(error); }
        return;
      }
      if (timedOut) {
        resolve({ stdout, stderr, code: 124, timedOut: true, timeoutSeconds });
        return;
      }
      resolve({ stdout, stderr, code: code ?? 0 });
    });

    if (input.stdin) child.stdin?.end(input.stdin); else child.stdin?.end();
  });
}

function hostBashOutcome(input: {
  result: HostRunResult;
  rendered: string;
  details: HostBashExecutionDetails;
}): ApprovedHostBashRunOutput {
  const { result, rendered } = input;
  if (result.timedOut) {
    const timeoutSeconds = result.timeoutSeconds;
    return {
      ok: false,
      error: `${rendered}\n\nHost Bash timed out after ${timeoutSeconds} seconds and was terminated.`.trim(),
      timedOut: true,
      timeoutSeconds,
      rendered,
      details: { ...input.details, timedOut: true, timeoutSeconds }
    };
  }
  if (result.code !== 0) {
    return {
      ok: false,
      error: `${rendered}\n\nHost Bash exited with code ${result.code}`.trim(),
      rendered,
      details: input.details
    };
  }
  return { ok: true, rendered, details: input.details };
}

export async function executeApprovedHostBash(input: {
  tool: ApprovedHostBashEntry;
  cwd: string;
  originalCommand: string;
  args: string[];
  stdin?: string;
  timeoutSeconds?: number;
  signal?: AbortSignal;
  onOutput?: (output: string) => void;
}): Promise<ApprovedHostBashRunOutput> {
  const result = await runHostCommand({
    command: input.originalCommand,
    permissions: input.tool.permissions,
    cwd: input.cwd,
    timeoutSeconds: input.timeoutSeconds,
    stdin: input.stdin,
    onOutput: input.onOutput,
    signal: input.signal
  });

  let output = "";
  if (result.stdout) output += result.stdout;
  if (result.stderr) output += `${output ? "\n" : ""}${result.stderr}`;
  output = normalizeCommandOutput(stripAnsi(output));

  const truncation = truncateMiddle(output, { maxBytes: DEFAULT_MAX_BYTES, maxLines: DEFAULT_MAX_LINES });
  let rendered = truncation.content || "(no output)";
  const details: HostBashExecutionDetails = {
    hostBash: true,
    toolId: input.tool.toolId,
    command: input.tool.command,
    args: input.args,
    exitCode: result.code
  };

  if (truncation.truncated) {
    const fullOutputPath = buildTempOutputPath(input.cwd);
    writeFileSync(fullOutputPath, output, "utf8");
    rendered += `\n\n[Output compressed from ${truncation.totalLines} lines / ${formatSize(truncation.totalBytes)}. Full output: ${fullOutputPath}]`;
    details.truncation = truncation;
    details.fullOutputPath = fullOutputPath;
  }

  return hostBashOutcome({ result, rendered, details });
}

async function runOneTimeHostScript(input: {
  record: HostBashApprovalRecord;
  cwd: string;
  signal?: AbortSignal;
  onOutput?: (output: string) => void;
}): Promise<ApprovedHostBashRunOutput> {
  const pendingAction = input.record.pendingAction;
  if (!pendingAction || pendingAction.kind !== "run_one_time_host_script") {
    throw new Error("Missing one-time host script payload.");
  }
  const result = await runHostCommand({
    command: pendingAction.originalCommand,
    permissions: input.record.permissions,
    cwd: input.cwd,
    timeoutSeconds: pendingAction.timeout,
    stdin: pendingAction.stdin,
    onOutput: input.onOutput,
    signal: input.signal
  });

  let output = "";
  if (result.stdout) output += result.stdout;
  if (result.stderr) output += `${output ? "\n" : ""}${result.stderr}`;
  output = normalizeCommandOutput(stripAnsi(output));

  const truncation = truncateMiddle(output, { maxBytes: DEFAULT_MAX_BYTES, maxLines: DEFAULT_MAX_LINES });
  let rendered = truncation.content || "(no output)";
  const details: HostBashExecutionDetails = {
    hostBash: true,
    toolId: input.record.toolId,
    command: input.record.command,
    args: [],
    exitCode: result.code
  };

  if (truncation.truncated) {
    const fullOutputPath = buildTempOutputPath(input.cwd);
    writeFileSync(fullOutputPath, output, "utf8");
    rendered += `\n\n[Output compressed from ${truncation.totalLines} lines / ${formatSize(truncation.totalBytes)}. Full output: ${fullOutputPath}]`;
    details.truncation = truncation;
    details.fullOutputPath = fullOutputPath;
  }

  return hostBashOutcome({ result, rendered, details });
}

async function runApprovedRecordHostBash(input: {
  record: HostBashApprovalRecord;
  cwd: string;
  signal?: AbortSignal;
  onOutput?: (output: string) => void;
}): Promise<ApprovedHostBashRunOutput> {
  const pendingAction = input.record.pendingAction;
  if (!pendingAction || pendingAction.kind !== "run_approved_host_bash") {
    throw new Error("Missing approved host bash payload.");
  }
  const result = await runHostCommand({
    command: pendingAction.originalCommand,
    permissions: input.record.permissions,
    cwd: input.cwd,
    timeoutSeconds: pendingAction.timeout,
    stdin: pendingAction.stdin,
    onOutput: input.onOutput,
    signal: input.signal
  });

  let output = "";
  if (result.stdout) output += result.stdout;
  if (result.stderr) output += `${output ? "\n" : ""}${result.stderr}`;
  output = normalizeCommandOutput(stripAnsi(output));

  const truncation = truncateMiddle(output, { maxBytes: DEFAULT_MAX_BYTES, maxLines: DEFAULT_MAX_LINES });
  let rendered = truncation.content || "(no output)";
  const details: HostBashExecutionDetails = {
    hostBash: true,
    toolId: input.record.toolId,
    command: input.record.command,
    args: pendingAction.args ?? [],
    exitCode: result.code
  };

  if (truncation.truncated) {
    const fullOutputPath = buildTempOutputPath(input.cwd);
    writeFileSync(fullOutputPath, output, "utf8");
    rendered += `\n\n[Output compressed from ${truncation.totalLines} lines / ${formatSize(truncation.totalBytes)}. Full output: ${fullOutputPath}]`;
    details.truncation = truncation;
    details.fullOutputPath = fullOutputPath;
  }

  return hostBashOutcome({ result, rendered, details });
}

export async function executeHostBashApproval(input: {
  record: HostBashApprovalRecord;
  approvedTool?: ApprovedHostBashEntry;
  cwd: string;
  signal?: AbortSignal;
  onOutput?: (output: string) => void;
}): Promise<ApprovedHostBashRunOutput> {
  if (!input.record.pendingAction) {
    throw new Error("Missing pending host action payload.");
  }
  if (input.record.pendingAction.kind === "run_one_time_host_script") {
    return runOneTimeHostScript({
      record: input.record,
      cwd: input.cwd,
      onOutput: input.onOutput,
      signal: input.signal
    });
  }
  if (!input.approvedTool) {
    return runApprovedRecordHostBash({
      record: input.record,
      cwd: input.cwd,
      onOutput: input.onOutput,
      signal: input.signal
    });
  }
  return executeApprovedHostBash({
    tool: input.approvedTool,
    cwd: input.cwd,
    originalCommand: input.record.pendingAction.originalCommand,
    args: input.record.pendingAction.args ?? [],
    stdin: input.record.pendingAction.stdin,
    timeoutSeconds: input.record.pendingAction.timeout,
    onOutput: input.onOutput,
    signal: input.signal
  });
}

export function rewriteApprovalToolResultInContext(
  messages: any[],
  requestId: string,
  renderedOutput: string
): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.role === "toolResult" && message.details?.hostBashApproval?.requestId === requestId) {
      message.content = [{ type: "text", text: renderedOutput }];
      delete message.details.hostBashApproval;
      return true;
    }
  }
  return false;
}
