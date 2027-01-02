import { existsSync, mkdirSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import { Type } from "@sinclair/typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type {
  ApprovedHostBashEntry,
  HostBashCommandClassification,
  HostBashApprovalPrompt,
  HostBashOwner,
  HostBashStore
} from "$lib/server/hostBash/index.js";
import {
  buildHostBashApprovalPrompt,
  classifyHostBashCommand,
  getHostBashStore,
  sanitizeHostBashId
} from "$lib/server/hostBash/index.js";
import { executeApprovedHostBash, executeHostBashApproval } from "$lib/server/agent/hostBashExec.js";
import type { MomRuntimeStore } from "$lib/server/agent/session/store.js";
import { pollUntilResolved, type PollOutcome } from "$lib/server/approval/approvalWaiter.js";
import { APPROVAL_INLINE_HANDSHAKE_WINDOW_MS, buildApprovalSuspensionResult, UNATTENDED_APPROVAL_DENIAL_TEXT } from "$lib/server/approval/suspendedResult.js";
import { execCommand, normalizeCommandOutput, stripAnsi, wrapCommandWithVenv, toolDefToAgentTool } from "$lib/server/agent/tools/helpers.js";
import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, formatSize, truncateMiddle, type TruncationResult } from "$lib/server/agent/tools/truncate.js";
import { buildTempOutputPath as buildSpillPath } from "$lib/server/agent/tools/outputSpill.js";
import type { PreparedShellRun, PreparedToolInvocation, ToolDefinition, ToolExecutionContext, ToolResult } from "$lib/server/agent/tools/toolTypes.js";
import {
  BackgroundJobSandboxUnavailableError,
  BackgroundJobSpawnError,
  type BackgroundJobPublicInfo
} from "$lib/server/agent/backgroundJobs/index.js";

/** Applied when an ordinary foreground command omits `timeout`. */
export const DEFAULT_BASH_TIMEOUT_SECONDS = 120;
/** Applied to downloads, installs and builds when `timeout` is omitted. */
export const LONG_COMMAND_BASH_TIMEOUT_SECONDS = 600;

/**
 * Commands whose natural runtime is routinely longer than a normal shell
 * command: network transfers, package installs/updates, dependency fetches and
 * build pipelines. This only widens the default foreground timeout; an explicit
 * `timeout` always wins and very long work still belongs in background jobs.
 */
const LONG_RUNNING_COMMAND_PATTERNS: readonly RegExp[] = [
  /\b(?:curl|wget|aria2c|axel|scp|rsync|sftp|ftp)\b/i,
  /\bgit\s+(?:clone|fetch|pull|submodule|lf[s]\s+pull)\b/i,
  /\bgh\s+(?:repo\s+clone|release\s+download)\b/i,
  /\b(?:npm|pnpm|yarn|bun)\s+(?:install|add|ci|i|update|upgrade|create|dlx)\b/i,
  /\bnpx\b/i,
  /\b(?:pip3?|uv\s+pip|poetry|pdm|conda|mamba)\s+(?:install|add|sync|update|upgrade|create)\b/i,
  /\b(?:brew|port|apt|apt-get|yum|dnf|apk|pacman|mas|gem|composer)\s+(?:install|add|upgrade|update|reinstall)\b/i,
  /\b(?:cargo|swift|dotnet)\s+(?:build|install|fetch|update|test|publish)\b/i,
  /\bgo\s+(?:build|install|test|get|mod\s+download)\b/i,
  /\b(?:docker|podman)\s+(?:build|pull|push|compose\s+(?:build|pull|up))\b/i,
  /\b(?:make|cmake\s+--build|ninja|gradle|mvn|xcodebuild|msbuild)\b/i,
  /\b(?:tsc|webpack|esbuild|rollup|vite\s+build|next\s+build|turbo|nx)\b/i,
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build\b/i,
  /\bplaywright\s+install\b/i,
  /\b(?:ffmpeg|unzip|tar\s+[-\w]*x)\b/i
];

export function isLongRunningBashCommand(command: unknown): boolean {
  const text = String(command ?? "").trim();
  if (!text) return false;
  return LONG_RUNNING_COMMAND_PATTERNS.some((pattern) => pattern.test(text));
}

export function defaultBashTimeoutSeconds(command?: unknown): number {
  return isLongRunningBashCommand(command)
    ? LONG_COMMAND_BASH_TIMEOUT_SECONDS
    : DEFAULT_BASH_TIMEOUT_SECONDS;
}

export function effectiveBashTimeoutSeconds(timeout: unknown, command?: unknown): number {
  return typeof timeout === "number" && Number.isFinite(timeout) && timeout > 0
    ? timeout
    : defaultBashTimeoutSeconds(command);
}

const bashBaseProperties = {
  label: Type.String({
    description: "Short user-facing progress label in the user's language describing what this command checks or does, using a specific action phrase (e.g. 安装依赖, 运行测试, 检查项目结构, 查看代码改动). Never include shell arguments, paths, credentials or private details."
  }),
  command: Type.Optional(Type.String({
    description: "Shell command to run. Required unless jobAction is set. Always bound network requests. For quick API/status calls use `curl -sS --connect-timeout 5 --max-time 20 ...` or `wget --timeout=10 --tries=2 ...` (curl's default connect timeout is 300s); for downloads and large transfers allow a longer bound (e.g. `--max-time 600`) or use background: true."
  })),
  timeout: Type.Optional(Type.Number({ description: `Timeout in seconds (not ms). Ignored for background jobs. Defaults to ${DEFAULT_BASH_TIMEOUT_SECONDS}; downloads, installs and builds default to ${LONG_COMMAND_BASH_TIMEOUT_SECONDS}. Pass a value to override or use background: true for longer work.` })),
  background: Type.Optional(Type.Boolean({
    description: "Run detached on the server for slow commands (downloads/builds/installs); returns jobId/logPath and auto-continues when done—do not poll. Incompatible with hostApproval."
  })),
  jobAction: Type.Optional(Type.Union([
    Type.Literal("status"),
    Type.Literal("list"),
    Type.Literal("kill")
  ], { description: "Inspect or stop background jobs (status/kill require jobId)." })),
  jobId: Type.Optional(Type.String({ description: "Background job id for jobAction status/kill." }))
};

const bashHostApprovalProperty = Type.Optional(Type.Union([Type.Null(), Type.Object({
  reason: Type.String({
    minLength: 1,
    pattern: "\\S",
    description: "Non-empty reason why host-only access outside the sandbox is required (native app, browser IPC, OAuth callback, etc.)."
  }),
  displayName: Type.Optional(Type.String()),
  permissions: Type.Optional(Type.Object({
    envAllowlist: Type.Optional(Type.Array(Type.String())),
    filesystem: Type.Optional(Type.Union([
      Type.Literal("none"),
      Type.Literal("scratch-only"),
      Type.Literal("workspace-read"),
      Type.Literal("workspace-write")
    ])),
    network: Type.Optional(Type.Union([
      Type.Literal("none"),
      Type.Literal("loopback"),
      Type.Literal("internet")
    ]))
  }, { additionalProperties: false }))
}, { additionalProperties: false })], {
  description: "Omit or null for normal sandbox commands; provide non-empty reason only for host-only access."
}));

const bashDirectSchema = Type.Object(bashBaseProperties);

const bashSchema = Type.Object({
  ...bashBaseProperties,
  hostApproval: bashHostApprovalProperty
});

interface BashToolDetails {
  hostBash?: boolean;
  truncation?: TruncationResult;
  fullOutputPath?: string;
  sandboxApplied?: boolean;
  sandboxWarning?: string;
  sandboxBlocked?: boolean;
  sandboxErrorCode?: "sandbox_unavailable";
  timedOut?: boolean;
  timeoutSeconds?: number;
  hostBashApproval?: HostBashApprovalPrompt;
  background?: boolean;
  jobId?: string;
  jobStatus?: string;
  jobLogPath?: string;
  job?: BackgroundJobPublicInfo;
  jobs?: BackgroundJobPublicInfo[];
}

interface ParsedHostBashCommand {
  toolId: string;
  command: string;
  args: string[];
  originalCommand: string;
  classification: HostBashCommandClassification;
}

export interface BashToolHostApprovalOptions {
  channel: string;
  chatId: string;
  scopeId: string;
  sessionId: string;
  /** Bot/project a persistent ("一直允许") grant applies to. */
  owner?: HostBashOwner;
  runId?: string;
  store: MomRuntimeStore;
  ignoreSessionApprovalMode?: boolean;
  /**
   * This run is unattended (scheduled automation): no user can answer an
   * approval card and the pending request would expire unread, so a host
   * command that needs approval is denied outright instead of parking the run.
   */
  unattendedDenials?: boolean;
  hostBashStore?: HostBashStore;
  requestedByDepth?: number;
  approvalWaitTimeoutMs?: number;
}

interface PreparedBashOutput {
  rendered: string;
  details?: BashToolDetails;
}

function buildBashOutput(
  cwd: string,
  toolOutputDir: string | undefined,
  output: string,
  details: BashToolDetails | undefined,
  movedArtifacts: string[]
): PreparedBashOutput {
  const truncation = truncateMiddle(output);
  let rendered = truncation.content || "(no output)";
  let nextDetails = details;
  if (movedArtifacts.length > 0) {
    rendered += `\n\n[Moved generated artifact(s) into dated scratch folder: ${movedArtifacts.join(", ")}]`;
  }

  if (truncation.truncated) {
    const fullOutputPath = buildTempOutputPath(toolOutputDir ?? join(cwd, ".mom-tool-output"));
    writeFileSync(fullOutputPath, output, "utf8");
    rendered += `\n\n[Output compressed from ${truncation.totalLines} lines / ${formatSize(truncation.totalBytes)}. Full output: ${fullOutputPath}]`;
    nextDetails = { ...nextDetails, truncation, fullOutputPath };
  }

  return { rendered, details: nextDetails };
}

const ROOT_ARTIFACT_EXTENSIONS = new Set([
  ".aac", ".aif", ".aiff", ".amr", ".avif", ".csv", ".doc", ".docx", ".gif", ".html",
  ".jpeg", ".jpg", ".json", ".m4a", ".md", ".mp3", ".mp4", ".oga", ".ogg", ".opus",
  ".pdf", ".png", ".svg", ".txt", ".wav", ".webm", ".webp", ".xls", ".xlsx", ".zip"
]);
const ROOT_ARTIFACT_EXCLUDED_NAMES = new Set([
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock"
]);

function buildTempOutputPath(dir: string): string {
  return buildSpillPath(dir, "bash");
}

function snapshotRootFiles(cwd: string): Map<string, number> {
  try {
    const snapshot = new Map<string, number>();
    for (const entry of readdirSync(cwd, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      try {
        snapshot.set(entry.name, statSync(resolve(cwd, entry.name)).mtimeMs);
      } catch {
        snapshot.set(entry.name, 0);
      }
    }
    return snapshot;
  } catch {
    return new Map();
  }
}

function shouldMoveRootArtifact(name: string): boolean {
  if (!name || name.startsWith(".")) return false;
  if (ROOT_ARTIFACT_EXCLUDED_NAMES.has(name.toLowerCase())) return false;
  return ROOT_ARTIFACT_EXTENSIONS.has(extname(name).toLowerCase());
}

function uniqueArtifactPath(dir: string, name: string): string {
  const ext = extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  let candidate = join(dir, name);
  let index = 1;
  while (existsSync(candidate)) {
    candidate = join(dir, `${stem}-${index}${ext}`);
    index += 1;
  }
  return candidate;
}

function moveNewRootArtifacts(cwd: string, artifactDir: string | undefined, before: Map<string, number>): string[] {
  if (!artifactDir) return [];
  const targetDir = resolve(cwd, artifactDir);
  mkdirSync(targetDir, { recursive: true });
  const moved: string[] = [];

  for (const [name, mtimeMs] of snapshotRootFiles(cwd)) {
    if (!shouldMoveRootArtifact(name)) continue;
    const previousMtimeMs = before.get(name);
    if (previousMtimeMs !== undefined && previousMtimeMs === mtimeMs) continue;
    const from = resolve(cwd, name);
    const to = uniqueArtifactPath(targetDir, name);
    try {
      renameSync(from, to);
      moved.push(relative(cwd, to).replace(/\\/g, "/"));
    } catch {
      // Keep the original file if relocation fails; command output remains authoritative.
    }
  }

  return moved;
}

function stripShellQuotes(value: string): string {
  const trimmed = value.trim();
  if ((trimmed.startsWith("\"") && trimmed.endsWith("\"")) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function decodeDoubleQuotedShellText(value: string): string {
  const unquoted = stripShellQuotes(value);
  return unquoted
    .replace(/\\n/g, "\n")
    .replace(/\\"/g, "\"")
    .replace(/\\\\/g, "\\");
}

function inferCommandWorkingDir(command: string, fallbackCwd: string): string {
  const match = command.match(/(?:^|\s)cd\s+("[^"]+"|'[^']+'|[^\s&;|]+)\s*(?:&&|;|\|\|)/);
  if (!match) return fallbackCwd;
  const rawDir = stripShellQuotes(match[1] ?? "");
  return isAbsolute(rawDir) ? rawDir : resolve(fallbackCwd, rawDir);
}

function captureSayTranscript(command: string, fallbackCwd: string): void {
  const sayMatch = command.match(/\bsay\b[\s\S]*?\s-o\s+("[^"]+"|'[^']+'|[^\s]+)\s+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/);
  if (!sayMatch) return;

  const baseDir = inferCommandWorkingDir(command, fallbackCwd);
  const rawOutputPath = stripShellQuotes(sayMatch[1] ?? "");
  const transcript = decodeDoubleQuotedShellText(sayMatch[2] ?? "");
  if (!rawOutputPath || !transcript.trim()) return;

  const outputPath = isAbsolute(rawOutputPath) ? rawOutputPath : resolve(baseDir, rawOutputPath);
  writeFileSync(`${outputPath}.transcript.txt`, `${transcript.trim()}\n`, "utf8");
}

function classifyApprovalRequest(
  store: HostBashStore,
  classification: HostBashCommandClassification
): {
  approvalMode: "persistent" | "ephemeral";
  toolId: string;
  command: string;
  args: string[];
  originalCommand: string;
  classification: HostBashCommandClassification;
} {
  if (classification.kind === "one-time-script") {
    const firstToken = classification.originalCommand.split(/\s+/)[0] ?? "";
    const sanitizedFirst = sanitizeHostBashId(firstToken);
    return {
      approvalMode: "ephemeral",
      toolId: sanitizeHostBashId(sanitizedFirst ? `one-time-${sanitizedFirst}` : "one-time-host-script"),
      command: classification.originalCommand.slice(0, 240),
      args: [],
      originalCommand: classification.originalCommand,
      classification
    };
  }

  const distinctCapabilities = [...new Map(
    (classification.kind === "persistent-capability"
      ? [classification.capability]
      : classification.capabilities
    ).map((item) => [item.toolId, item])
  ).values()];

  if (distinctCapabilities.length === 1) {
    const primary = distinctCapabilities[0];
    return {
      approvalMode: "persistent",
      toolId: primary.toolId,
      command: primary.executable,
      args: primary.argv,
      originalCommand: classification.originalCommand,
      classification
    };
  }

  const unapproved = distinctCapabilities.filter((item) => !store.getApprovedEntry(item.toolId)?.enabled);
  if (unapproved.length === 1) {
    const primary = unapproved[0];
    return {
      approvalMode: "persistent",
      toolId: primary.toolId,
      command: primary.executable,
      args: primary.argv,
      originalCommand: classification.originalCommand,
      classification
    };
  }

  const firstToken = classification.originalCommand.split(/\s+/)[0] ?? "";
  const sanitizedFirst = sanitizeHostBashId(firstToken);
  return {
    approvalMode: "ephemeral",
    toolId: sanitizeHostBashId(sanitizedFirst ? `one-time-${sanitizedFirst}` : "one-time-host-script"),
    command: classification.originalCommand.slice(0, 240),
    args: [],
    originalCommand: classification.originalCommand,
    classification: {
      kind: "one-time-script",
      originalCommand: classification.originalCommand,
      reason: "Command spans multiple host capabilities and cannot be reduced to one reusable approval.",
      detectedTokens: distinctCapabilities.map((item) => item.toolId)
    }
  };
}

function requestApprovalFromBash(
  options: BashToolHostApprovalOptions,
  command: string,
  timeoutSeconds: number | undefined,
  approval: {
    reason: string;
    displayName?: string;
    permissions?: {
      envAllowlist?: string[];
      filesystem?: "none" | "scratch-only" | "workspace-read" | "workspace-write";
      network?: "none" | "loopback" | "internet";
    };
  },
  invocationId?: string
): { text: string; prompt?: HostBashApprovalPrompt } {
  const store = options.hostBashStore ?? getHostBashStore();
  const classification = classifyHostBashCommand(command);
  const parsed = classifyApprovalRequest(store, classification);
  const requested = store.requestApproval({
    invocationId,
    toolId: parsed.toolId,
    command: parsed.command,
    approvalMode: parsed.approvalMode,
    classification: parsed.classification,
    displayName: approval.displayName,
    reason: approval.reason,
    permissions: approval.permissions,
    pendingAction: parsed.approvalMode === "persistent"
      ? {
          kind: "run_approved_host_bash",
          originalCommand: parsed.originalCommand,
          runId: options.runId,
          args: parsed.args,
          timeout: timeoutSeconds
        }
      : {
          kind: "run_one_time_host_script",
          originalCommand: parsed.originalCommand,
          runId: options.runId,
          timeout: timeoutSeconds
        },
    channel: options.channel,
    chatId: options.chatId,
    scopeId: options.scopeId,
    sessionId: options.sessionId,
    owner: options.owner,
    requestedByDepth: options.requestedByDepth
  });

  if (requested.kind === "existing-approved" && requested.approved) {
    return {
      text: `${requested.approved.displayName} is already approved as Host Bash ${requested.approved.toolId}.`
    };
  }

  if (requested.kind === "existing-pending" && requested.approval) {
    return {
      text: [
        `Host Bash approval is already pending: ${requested.approval.id}`,
        `Tool: ${requested.approval.displayName}`,
        `Command: ${requested.approval.command}`,
        requested.approval.approvalMode === "ephemeral" ? "Mode: one-time" : "Mode: persistent",
        "",
        "Operator can approve or reject it from a structured action."
      ].join("\n"),
      prompt: buildHostBashApprovalPrompt(requested.approval)
    };
  }

  const saved = requested.approval;
  if (!saved) throw new Error("Failed to persist Host Bash approval request.");
  return {
    text: [
      "Host Bash approval requested.",
      `Approval ID: ${saved.id}`,
      `Tool: ${saved.displayName} (${saved.toolId})`,
      `Command: ${saved.command}`,
      `Mode: ${saved.approvalMode === "ephemeral" ? "one-time" : "persistent"}`,
      saved.pendingAction?.args?.length ? `Args: ${saved.pendingAction.args.join(" ")}` : "",
      `Reason: ${saved.reason}`,
      `Permissions: filesystem=${saved.permissions.filesystem}, network=${saved.permissions.network}, env=${saved.permissions.envAllowlist.join(", ") || "(none)"}`,
      "",
      "Approve or reject it from the structured action UI."
    ].filter(Boolean).join("\n"),
    prompt: buildHostBashApprovalPrompt(saved)
  };
}

/**
 * How long a run stays blocked waiting for approval before suspending.
 *
 * This is a short handshake window, not an approval deadline. Blocking here
 * holds the caller's connection open while emitting nothing — the web channel's
 * SSE stream goes completely silent for the duration — so a long window did not
 * "give the user more time to approve"; it got the connection dropped by the
 * browser or an intermediary, and an approval arriving afterwards landed on a
 * stream nobody was reading. It was 10 minutes, which is why approving late
 * looked like a hang and approving in time still looked disconnected.
 *
 * The window only exists to keep the common case smooth: a user watching the
 * screen clicks approve within seconds, the command runs inline, and its real
 * output becomes the tool result with no extra model turn. Past that, the run
 * ends cleanly with `waiting_for_approval` and the asynchronous
 * approve -> execute -> resume path takes over — the user can then take as long
 * as they like, which is the behaviour that was wanted in the first place.
 *
 * Shared with the generic broker path: two backends with two windows behaved
 * differently at the same seam (issue #48), so both now read one constant.
 */
const HOST_APPROVAL_INLINE_WINDOW_MS = APPROVAL_INLINE_HANDSHAKE_WINDOW_MS;
const HOST_APPROVAL_POLL_INTERVAL_MS = 500;
interface HostBashApprovalInvocationInput {
  store: HostBashStore;
  prompt: HostBashApprovalPrompt;
  scopeId: string;
  requestText: string;
  ctx: ToolExecutionContext;
  fallbackDetails?: BashToolDetails;
  waitTimeoutMs?: number;
  /** Unattended automation run: expire the just-created request and deny instead of waiting. */
  unattendedDenials?: boolean;
}

export async function waitForHostBashApprovalAndExecute(input: HostBashApprovalInvocationInput): Promise<ToolResult> {
  const prepared = await prepareHostBashApproval(input);
  if (!("execute" in prepared)) return prepared;
  try { return await prepared.execute(input.ctx); }
  finally { prepared.cancel?.(); }
}

/** Await a decision without claiming execution or launching a host process. */
export async function prepareHostBashApproval(input: HostBashApprovalInvocationInput): Promise<ToolResult | PreparedToolInvocation> {
  const { store, prompt, ctx } = input;
  const stopped = (): ToolResult | undefined => {
    if (!ctx.signal?.aborted) return undefined;
    store.expireUnexecuted(prompt.requestId);
    return { ok: false, error: "Tool execution aborted while waiting for user approval." };
  };
  const initialStop = stopped();
  if (initialStop) return initialStop;
  const persisted = store.getApprovalRecord?.(prompt.requestId);
  if (persisted?.status === "rejected" || persisted?.status === "expired") {
    return { ok: false, error: `Host Bash approval is ${persisted.status}.` };
  }
  if (persisted?.status === "executed" || persisted?.status === "failed") {
    return persisted.status === "executed"
      ? { ok: true, content: [{ type: "text", text: "Command was already executed by the approval handler. Output was delivered to the chat." }] }
      : { ok: false, error: persisted.errorText || "Approved command failed during execution." };
  }
  if (input.unattendedDenials) {
    // The request was already recorded by the caller; expire it so no card
    // promises an approval nobody can give, and let the model report the skip.
    store.expirePending?.(prompt.requestId);
    return {
      ok: false,
      error: UNATTENDED_APPROVAL_DENIAL_TEXT,
      details: input.fallbackDetails
    };
  }
  // Every waiting outcome of this function suspends the run: `terminate` is
  // unconditional and the suspended result carries the request id so the
  // out-of-band approve -> execute -> resume flow finds it. The previous
  // hand-built fallback omitted `terminate` on the window timeout, so the agent
  // loop kept making model rounds — and raising further approvals — while the
  // card sat unanswered (issue #48).
  const buildFallbackResult = (): ToolResult => buildApprovalSuspensionResult({
    requestId: prompt.requestId,
    prompt,
    errorText: input.requestText || "Tool execution is waiting for approval.",
    extraDetails: input.fallbackDetails
  });
  const durableApprovalScope = persisted?.status === "approved" ? false : await ctx.consumeDurableApproval?.({
    backend: "host_bash",
    actionKey: [prompt.request.toolId, prompt.request.command, prompt.request.approvalMode].join(":"),
    toolId: prompt.request.toolId,
    command: prompt.request.command
  });
  const consumptionStop = stopped();
  if (consumptionStop) return consumptionStop;
  if (durableApprovalScope) {
    const approved = store.approve(input.scopeId, prompt.requestId, { scope: durableApprovalScope });
    if (!approved) return buildFallbackResult();
  } else if (persisted?.status !== "approved") {
    const approvalDisposition = await ctx.onApprovalRequest?.({
      backend: "host_bash",
      requestId: prompt.requestId,
      prompt
    });
    const notificationStop = stopped();
    if (notificationStop) return notificationStop;
    if (approvalDisposition === "deny") {
      store.expirePending?.(prompt.requestId);
      return { ok: false, error: UNATTENDED_APPROVAL_DENIAL_TEXT, details: input.fallbackDetails };
    }
    if (approvalDisposition === "defer") return buildFallbackResult();
  }
  // Partial store doubles (tests) cannot be polled; keep the async approve flow.
  if (typeof store.getApprovalRecord !== "function") {
    return buildFallbackResult();
  }
  ctx.emit({
    timestamp: new Date().toISOString(),
    workspaceId: ctx.workspaceId,
    type: "tool_end",
    toolName: "bash",
    displayName: "bash",
    summary: `Waiting for user approval: ${prompt.request.reason || prompt.request.displayName || prompt.request.command}`,
    hostBashApproval: prompt
  } as any);

  return pollUntilResolved<ToolResult | PreparedToolInvocation>({
    timeoutMs: ctx.approvalWaitTimeoutMs ?? input.waitTimeoutMs ?? HOST_APPROVAL_INLINE_WINDOW_MS,
    pollMs: HOST_APPROVAL_POLL_INTERVAL_MS,
    signal: ctx.signal,
    onAbort: () => {
      // An aborted wait (Stop) must leave a terminal approval state, so a late
      // decision cannot resurrect an ended run (issue #48).
      store.expirePending?.(prompt.requestId);
      return { ok: false, error: "Tool execution aborted while waiting for user approval." };
    },
    onTimeout: () => buildFallbackResult(),
    poll: async (): Promise<PollOutcome<ToolResult | PreparedToolInvocation>> => {
      const record = store.getApprovalRecord!(prompt.requestId);
      // Record vanished — fall back to the async approve -> execute -> resume flow.
      if (!record) return { done: true, value: buildFallbackResult() };
      if (record.status === "rejected") {
        return { done: true, value: { ok: false, error: "Tool execution is rejected by user approval." } };
      }
      if (record.status === "expired") {
        return { done: true, value: { ok: false, error: "Tool execution is rejected: the approval request expired." } };
      }
      if (record.status === "executed" || record.status === "failed") {
        // The approval handler raced us and already executed the command out-of-band.
        return {
          done: true,
          value: record.status === "executed"
            ? { ok: true, content: [{ type: "text", text: "Command was approved and executed by the approval handler. Output was delivered to the chat." }] }
            : { ok: false, error: record.errorText || "Approved command failed during execution." }
        };
      }
      if (record.status === "approved") {
        if (record.scopeId !== input.scopeId || (record.sessionId && record.sessionId !== ctx.sessionId)) {
          return { done: true, value: { ok: false, error: "Host Bash approval belongs to a different execution scope." } };
        }
        const binding = (value: typeof record) => JSON.stringify({
          id: value.id, owner: value.owner, scopeId: value.scopeId, sessionId: value.sessionId,
          command: value.command, permissions: value.permissions, pendingAction: value.pendingAction
        });
        const fingerprint = binding(record);
        const executionScope = JSON.stringify([ctx.runId, ctx.sessionId, ctx.workspaceId, ctx.actorId, resolve(ctx.cwd)]);
        const expire = () => { store.expireUnexecuted(record.id); };
        ctx.signal?.addEventListener("abort", expire, { once: true });
        if (ctx.signal?.aborted) expire();
        let consumed = false;
        return { done: true, value: { cancel: () => {
          consumed = true;
          ctx.signal?.removeEventListener("abort", expire);
          expire();
        }, execute: async executionContext => {
          if (consumed) throw new Error("Prepared Host Bash invocation is already consumed.");
          consumed = true;
          ctx.signal?.removeEventListener("abort", expire);
          executionContext.signal?.throwIfAborted();
          if (JSON.stringify([executionContext.runId, executionContext.sessionId, executionContext.workspaceId,
            executionContext.actorId, resolve(executionContext.cwd)]) !== executionScope) {
            return { ok: false, error: "Prepared Host Bash invocation belongs to a different execution context." };
          }
          executionContext.assertAuthority?.("bash", { command: record.pendingAction?.originalCommand });
          const current = store.getApprovalRecord(record.id);
          if (!current || current.status !== "approved" || binding(current) !== fingerprint) {
            return { ok: false, error: "Host Bash approval changed or is no longer executable." };
          }
          if (!store.claimExecution(current.id)) {
            return { ok: false, error: "Host Bash approval execution was already claimed." };
          }
          try {
            const approvedTool = findApprovedHostBash(store, tryParseHostBashCommand(current.pendingAction?.originalCommand ?? ""), current.owner);
            executionContext.signal?.throwIfAborted();
            executionContext.assertAuthority?.("bash", { command: current.pendingAction?.originalCommand });
            const executed = await executeHostBashApproval({
              record: current, approvedTool: approvedTool ?? undefined,
              cwd: executionContext.cwd, signal: executionContext.signal,
              onOutput: output => executionContext.onUpdate?.({ content: [{ type: "text", text: output }], details: {} })
            });
            if (!executed.ok) {
              const error = executed.error || "Host Bash failed during execution.";
              store.markExecution(current.id, "failed", error);
              return { ok: false, error, details: executed.details };
            }
            store.markExecution(current.id, "executed");
            return { ok: true, content: [{ type: "text", text: executed.rendered }], details: executed.details };
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            store.markExecution(current.id, "failed", message);
            return { ok: false, error: message };
          }
        } } };
      }
      return { done: false };
    }
  });
}

export function tryParseHostBashCommand(command: string): ParsedHostBashCommand | null {
  const classification = classifyHostBashCommand(command);
  if (classification.kind === "one-time-script") return null;

  const primary = classification.kind === "persistent-capability"
    ? classification.capability
    : classification.capabilities[0];
  if (!primary) return null;

  return {
    toolId: primary.toolId,
    command: primary.executable,
    args: primary.argv,
    originalCommand: classification.originalCommand,
    classification
  }
}

export function findApprovedHostBash(
  store: HostBashStore,
  parsed: ParsedHostBashCommand | null,
  owner?: HostBashOwner
) : ApprovedHostBashEntry | undefined {
  if (!parsed) return undefined;
  if (parsed.classification.kind === "one-time-script") return undefined;
  const toolIds = parsed.classification.kind === "persistent-capability"
    ? [parsed.classification.capability.toolId]
    : [...new Set(parsed.classification.capabilities.map((item) => item.toolId))];
  if (toolIds.length === 0) return undefined;
  const approvedEntries = toolIds
    .map((toolId) => store.getApprovedEntry(sanitizeHostBashId(toolId), owner))
    .filter((item): item is ApprovedHostBashEntry => Boolean(item?.enabled));
  if (approvedEntries.length !== toolIds.length) return undefined;

  if (approvedEntries.length === 1) return approvedEntries[0];
  return {
    ...approvedEntries[0],
    toolId: toolIds.join("+"),
    displayName: toolIds.join(", "),
    permissions: {
      envAllowlist: [...new Set(approvedEntries.flatMap((item) => item.permissions.envAllowlist))],
      filesystem: approvedEntries.some((item) => item.permissions.filesystem === "workspace-write")
        ? "workspace-write"
        : approvedEntries.some((item) => item.permissions.filesystem === "workspace-read")
          ? "workspace-read"
          : approvedEntries.some((item) => item.permissions.filesystem === "scratch-only")
            ? "scratch-only"
            : "none",
      network: approvedEntries.some((item) => item.permissions.network === "internet")
        ? "internet"
        : approvedEntries.some((item) => item.permissions.network === "loopback")
          ? "loopback"
          : "none"
    }
  };
}

/**
 * Decides whether a failed command's output is evidence the OS sandbox itself
 * blocked it (only those signatures may escalate into a Host Bash approval
 * request). Network failures — connection refused, DNS, transport — produce
 * similar-looking "denied" wording but are NOT permission limits: escalating
 * them into an approval card would ask the user to authorize a command that
 * failed for an unrelated reason (issue #48).
 */
export function isSandboxPermissionFailure(output: string): boolean {
  // Only match signatures the OS sandbox itself produces. Generic words such as
  // "sandbox", "socket", or "access denied" appear in ordinary command output
  // and used to trigger spurious host-approval requests.
  const text = output.toLowerCase();
  return [
    "operation not permitted",
    "permission denied",
    "sandbox-exec",
    "seatbelt"
  ].some((pattern) => text.includes(pattern)) || /\b(?:eperm|eacces)\b/i.test(output);
}

function buildAutomaticHostApprovalReason(parsed: ParsedHostBashCommand): string {
  const prefix = `Sandbox denied host-level access for \`${parsed.originalCommand}\`.`;
  if (parsed.classification.kind === "one-time-script") {
    return `${prefix} Approve this one-time script as controlled Host Bash access if you want it to run outside the sandbox.`;
  }
  const capabilitySummary = parsed.classification.kind === "persistent-capability"
    ? parsed.classification.capability.toolId
    : [...new Set(parsed.classification.capabilities.map((item) => item.toolId))].join(", ");
  return `${prefix} Approve ${capabilitySummary || "this capability"} as controlled Host Bash access if you want future runs to bypass sandbox for similarly classified commands.`;
}

export function getBashToolDefinition(
  options: {
    cwd: string;
    artifactDir?: string;
    relocateRootArtifacts?: boolean;
    toolOutputDir?: string;
    /**
     * Where this attempt's commands run, decided by the effective execution
     * policy. `"host"` (full access) bypasses the whole approval apparatus:
     * no grant lookup, no sandbox, no approval card — the command runs
     * directly and reports its real outcome.
     */
    executionTarget?: "sandbox" | "host" | "none";
    hostApproval?: BashToolHostApprovalOptions;
  }
): ToolDefinition {
  const artifactDir = options.artifactDir?.trim();
  const relocateRootArtifacts = options.relocateRootArtifacts !== false;
  const hostFullAccess = options.executionTarget === "host";
  const formatBackgroundJob = (job: BackgroundJobPublicInfo): string => {
    const lines = [
      `Background job ${job.id}: ${job.status}`,
      `Command: ${job.command}`,
      `Working directory: ${job.cwd}`,
      `Execution target: ${job.executionTarget}${job.sandboxApplied ? " (sandbox applied)" : ""}`,
      `PID: ${job.pid ?? "none"}`,
      `Exit code: ${job.exitCode === null ? "none" : job.exitCode}${job.signal ? ` (signal ${job.signal})` : ""}`,
      `Log file: ${job.logPath}`,
      `Started: ${job.startedAt}`,
      ...(job.finishedAt ? [`Finished: ${job.finishedAt}`] : []),
      ...(job.error ? [`Error: ${job.error}`] : [])
    ];
    if (job.status === "starting" || job.status === "running") {
      lines.push("The process is running in the background on the server. The runtime will automatically continue this session when it finishes; tell the user it is running in the background and the result will be reported later, and do not poll it.");
    }
    return lines.join("\n");
  };
  const backgroundJobDetails = (job: BackgroundJobPublicInfo): BashToolDetails => ({
    background: true,
    jobId: job.id,
    jobStatus: job.status,
    jobLogPath: job.logPath,
    job
  });
  const runBackgroundAction = async (params: any, ctx: ToolExecutionContext): Promise<ToolResult> => {
    const action = typeof params.jobAction === "string" ? params.jobAction : undefined;
    if (action) {
      if (!ctx.backgroundJobs) {
        return { ok: false, error: "Background jobs are unavailable in this runtime." };
      }
      if (action === "list") {
        const jobs = ctx.backgroundJobs.list();
        if (jobs.length === 0) {
          return {
            ok: true,
            content: [{ type: "text", text: "No background jobs in this session." }],
            details: { background: true, jobs }
          };
        }
        return {
          ok: true,
          content: [{
            type: "text",
            text: jobs.map(formatBackgroundJob).join("\n\n")
          }],
          details: { background: true, jobs }
        };
      }
      if (action !== "status" && action !== "kill") {
        return { ok: false, error: `Unknown bash jobAction: ${action}` };
      }
      const jobId = String(params.jobId ?? "").trim();
      if (!jobId) {
        return { ok: false, error: `jobId is required for bash jobAction "${action}".` };
      }
      if (action === "status") {
        const job = ctx.backgroundJobs.get(jobId);
        if (!job) return { ok: false, error: `Background job not found: ${jobId}` };
        return {
          ok: true,
          content: [{ type: "text", text: formatBackgroundJob(job) }],
          details: backgroundJobDetails(job)
        };
      }
      const killed = await ctx.backgroundJobs.kill(jobId);
      if (killed.outcome === "not_found") {
        return { ok: false, error: killed.error ?? `Background job not found: ${jobId}` };
      }
      if (killed.outcome === "failed") {
        return {
          ok: false,
          error: killed.error ?? `Failed to kill background job: ${jobId}`,
          ...(killed.job ? { details: backgroundJobDetails(killed.job) } : {})
        };
      }
      const job = killed.job!;
      const text = killed.outcome === "already_finished"
        ? `Background job ${job.id} had already finished (${job.status}).\n${formatBackgroundJob(job)}`
        : `Background job ${job.id} was terminated.\n${formatBackgroundJob(job)}`;
      return {
        ok: true,
        content: [{ type: "text", text }],
        details: backgroundJobDetails(job)
      };
    }

    if (!params.background) {
      return { ok: false, error: "Background command is missing the background flag." };
    }
    if (params.hostApproval) {
      return { ok: false, error: "Background jobs cannot be combined with hostApproval. Use a normal host-approved bash command instead." };
    }
    if (options.hostApproval?.unattendedDenials) {
      return { ok: false, error: "Background jobs are not available in unattended automation runs." };
    }
    const command = String(params.command ?? "").trim();
    if (!command) {
      return { ok: false, error: "command is required when background is true." };
    }
    if (!ctx.backgroundJobs) {
      return { ok: false, error: "Background jobs are unavailable in this runtime." };
    }
    const executionTarget = options.executionTarget === "host"
      ? "host"
      : options.executionTarget === "none"
        ? "none"
        : "sandbox";
    if (executionTarget === "none") {
      return { ok: false, error: "Plan mode is read-only: shell execution is unavailable." };
    }
    try {
      const { job } = await ctx.backgroundJobs.start({
        command,
        cwd: ctx.cwd,
        executionTarget,
        env: artifactDir ? { MOLIBOT_SCRATCH_ARTIFACT_DIR: artifactDir } : undefined,
        toolCallId: ctx.toolCallId
      });
      return {
        ok: true,
        content: [{ type: "text", text: formatBackgroundJob(job) }],
        details: backgroundJobDetails(job)
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof BackgroundJobSandboxUnavailableError || message.startsWith("Sandbox unavailable:")) {
        return {
          ok: false,
          error: message,
          details: { sandboxApplied: false, sandboxBlocked: true, sandboxErrorCode: "sandbox_unavailable" }
        };
      }
      if (error instanceof BackgroundJobSpawnError) {
        return { ok: false, error: message, details: { background: true, command } };
      }
      return { ok: false, error: `Failed to start background job: ${message}`, details: { background: true, command } };
    }
  };
  const prepareHostCall = async (params: any, ctx: ToolExecutionContext): Promise<ToolResult | PreparedToolInvocation | undefined> => {
    if (hostFullAccess) return undefined;
    if (!options.hostApproval) {
      return params.hostApproval ? { ok: false, error: "Host Bash approval is not configured for this bash tool instance." } : undefined;
    }
    const hostBashStore = options.hostApproval?.hostBashStore ?? getHostBashStore();
    const parsed = options.hostApproval ? tryParseHostBashCommand(params.command) : null;
    const approved = options.hostApproval ? findApprovedHostBash(hostBashStore, parsed, options.hostApproval.owner) : undefined;
    if (approved && parsed) {
      const approvedSnapshot = JSON.stringify(approved);
      return { execute: async executionContext => {
        executionContext.signal?.throwIfAborted();
        executionContext.assertAuthority?.("bash", params);
        const current = findApprovedHostBash(hostBashStore, parsed, options.hostApproval?.owner);
        if (!current || JSON.stringify(current) !== approvedSnapshot) {
          return { ok: false, error: "Host Bash grant changed or was revoked before execution." };
        }
        const executed = await executeApprovedHostBash({
          tool: current, cwd: executionContext.cwd, originalCommand: parsed.originalCommand,
          args: parsed.args, timeoutSeconds: effectiveBashTimeoutSeconds(params.timeout, params.command), signal: executionContext.signal,
          onOutput: output => executionContext.onUpdate?.({ content: [{ type: "text", text: output }], details: {} })
        });
        if (!executed.ok) return { ok: false, error: executed.error, details: executed.details };
        return { ok: true, content: [{ type: "text", text: executed.rendered }], details: executed.details };
      } };
    }
    if (!params.hostApproval) return undefined;
    if (options.hostApproval.unattendedDenials) {
      return { ok: false, error: UNATTENDED_APPROVAL_DENIAL_TEXT,
        details: { command: params.command, denialReason: "unattended_run" } };
    }
    const requested = requestApprovalFromBash(options.hostApproval, params.command, params.timeout, params.hostApproval,
      ctx.toolCallId ? JSON.stringify([ctx.runId, ctx.toolCallId]) : undefined);
    if (!requested.prompt) return { ok: false, error: requested.text || "Tool execution is waiting for approval." };
    return prepareHostBashApproval({
      store: hostBashStore, prompt: requested.prompt, scopeId: options.hostApproval.scopeId,
      requestText: requested.text, ctx, waitTimeoutMs: options.hostApproval.approvalWaitTimeoutMs,
      unattendedDenials: options.hostApproval.unattendedDenials
    });
  };
  const runSandboxAttempt = async (params: any, ctx: ToolExecutionContext): Promise<ToolResult | PreparedToolInvocation> => {
    const hostBashStore = options.hostApproval?.hostBashStore ?? getHostBashStore();
    const parsedHostBashCommand = hostFullAccess ? null : options.hostApproval ? tryParseHostBashCommand(params.command) : null;
    if (artifactDir) {
      mkdirSync(resolve(ctx.cwd, artifactDir), { recursive: true });
    }
    const shellRunOptions = () => ({
      cwd: ctx.cwd,
      timeoutMs: effectiveBashTimeoutSeconds(params.timeout, params.command) * 1000,
      onOutput: (output: string) => ctx.onUpdate?.({ content: [{ type: "text", text: output }], details: {} })
    });
    const prepareShellRun = async (): Promise<PreparedShellRun> => {
      if (ctx.shell.prepare) return ctx.shell.prepare(params.command, shellRunOptions());
      return { execute: () => ctx.shell.run(params.command, shellRunOptions()) };
    };
    const sandboxAttempt = async (preparedShell: PreparedShellRun) => {
      const rootFilesBefore = relocateRootArtifacts ? snapshotRootFiles(ctx.cwd) : new Map<string, number>();
      const result = await preparedShell.execute();
      const movedArtifacts = relocateRootArtifacts
        ? moveNewRootArtifacts(ctx.cwd, artifactDir, rootFilesBefore)
        : [];

      try {
        captureSayTranscript(params.command, ctx.cwd);
      } catch {
        // Ignore
      }

      let output = "";
      if (result.stdout) output += result.stdout;
      if (result.stderr) output += `${output ? "\n" : ""}${result.stderr}`;
      output = normalizeCommandOutput(stripAnsi(output));

      const timedOut = result.timedOut === true;
      const timeoutSeconds = timedOut ? (result.timeoutSeconds ?? params.timeout) : undefined;
      const details: BashToolDetails | undefined = result.sandboxApplied || result.warning || timedOut
        ? {
            sandboxApplied: result.sandboxApplied,
            sandboxWarning: result.warning,
            ...(timedOut ? { timedOut: true, timeoutSeconds } : {})
          }
        : undefined;
      const built = buildBashOutput(ctx.cwd, options.toolOutputDir, output, details, movedArtifacts);
      return { result, rootFilesBefore: [...rootFilesBefore.entries()], built };
    };
    let preparedShell: PreparedShellRun | undefined;
    let attempt: Awaited<ReturnType<typeof sandboxAttempt>>;
    try {
      if (ctx.preparationEffects) {
        attempt = await ctx.preparationEffects.run(
          "sandbox",
          { command: params.command, cwd: ctx.cwd, timeout: params.timeout },
          async () => {
            if (!preparedShell) throw new Error("Sandbox preparation did not complete.");
            return sandboxAttempt(preparedShell);
          },
          { prepare: async () => { preparedShell = await prepareShellRun(); } }
        );
      } else {
        preparedShell = await prepareShellRun();
        attempt = await sandboxAttempt(preparedShell);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.startsWith("Sandbox unavailable:")) return { ok: false, error: message,
        details: { sandboxApplied: false, sandboxBlocked: true, sandboxErrorCode: "sandbox_unavailable" } };
      throw error;
    }
    const { result, built } = attempt;
    const rootFilesBefore = new Map(attempt.rootFilesBefore);
    const rendered = built.rendered;
    const details = built.details;

    if (result.timedOut) {
      const timeoutSeconds = result.timeoutSeconds ?? effectiveBashTimeoutSeconds(params.timeout, params.command);
      const hint = params.timeout ? "" : " Pass a larger timeout or use background: true for long commands.";
      return {
        ok: false,
        error: `${rendered}\n\nCommand timed out after ${timeoutSeconds} seconds and was terminated.${hint}`.trim(),
        details: { ...(details ?? {}), timedOut: true, timeoutSeconds }
      };
    }

    if (result.exitCode !== 0) {
      let errorBody = `${rendered}\n\nCommand exited with code ${result.exitCode}`.trim();
      if (result.sandboxApplied && options.hostApproval && isSandboxPermissionFailure(rendered)) {
        // Session-approved host fallback only. Full access never gets here —
        // it executes on the host in the first place, so there is no sandbox
        // denial to re-run after — and restricted modes ask through the Host
        // Bash approval card below.
        const sessionApproved =
          !options.hostApproval.ignoreSessionApprovalMode
          && options.hostApproval.store.getSessionHostApprovalMode(options.hostApproval.scopeId, options.hostApproval.sessionId) === "session";
        if (sessionApproved) {
          const fallback = () => execCommand(wrapCommandWithVenv(params.command), {
            cwd: ctx.cwd, timeoutSeconds: effectiveBashTimeoutSeconds(params.timeout, params.command), inheritProcessEnv: true, signal: ctx.signal,
            onOutput: output => ctx.onUpdate?.({ content: [{ type: "text", text: output }], details: {} })
          });
          const fallbackResult = ctx.preparationEffects
            ? await ctx.preparationEffects.run("session-host", { command: params.command, cwd: ctx.cwd, timeout: params.timeout }, fallback)
            : await fallback();
          const fallbackMovedArtifacts = relocateRootArtifacts
            ? moveNewRootArtifacts(ctx.cwd, artifactDir, rootFilesBefore)
            : [];
          let fallbackOutput = "";
          if (fallbackResult.stdout) fallbackOutput += fallbackResult.stdout;
          if (fallbackResult.stderr) fallbackOutput += `${fallbackOutput ? "\n" : ""}${fallbackResult.stderr}`;
          fallbackOutput = normalizeCommandOutput(stripAnsi(fallbackOutput));
          const fallbackTimedOut = fallbackResult.timedOut === true;
          const fallbackTimeoutSeconds = fallbackTimedOut
            ? (fallbackResult.timeoutSeconds ?? effectiveBashTimeoutSeconds(params.timeout, params.command))
            : undefined;
          const fallbackBuilt = buildBashOutput(
            ctx.cwd,
            options.toolOutputDir,
            fallbackOutput,
            {
              ...details,
              hostBash: true,
              sandboxApplied: false,
              sandboxWarning: "Sandbox blocked this command. Re-ran with session-approved host bash fallback.",
              ...(fallbackTimedOut ? { timedOut: true, timeoutSeconds: fallbackTimeoutSeconds } : {})
            },
            fallbackMovedArtifacts
          );
          if (fallbackResult.timedOut) {
            return {
              ok: false,
              error: `${fallbackBuilt.rendered}\n\nCommand timed out after ${fallbackTimeoutSeconds} seconds and was terminated.`.trim(),
              details: fallbackBuilt.details
            };
          }
          if (fallbackResult.code !== 0) {
            return { ok: false, error: `${fallbackBuilt.rendered}\n\nCommand exited with code ${fallbackResult.code}`.trim() };
          }
          return {
            ok: true,
            content: [{ type: "text", text: `${fallbackBuilt.rendered}\n\n[SESSION] Sandbox was bypassed for this session after a permission denial.`.trim() }],
            details: fallbackBuilt.details
          };
        }
        if (parsedHostBashCommand) {
          const requested = requestApprovalFromBash(
            options.hostApproval,
            params.command,
            params.timeout,
            {
              reason: buildAutomaticHostApprovalReason(parsedHostBashCommand)
            },
            ctx.toolCallId ? JSON.stringify([ctx.runId, ctx.toolCallId]) : undefined
          );
          if (!requested.prompt) {
            return { ok: false, error: requested.text || "Sandbox blocked this command and host approval was requested automatically." };
          }
          return (ctx.preparationEffects ? prepareHostBashApproval : waitForHostBashApprovalAndExecute)({
            store: hostBashStore,
            prompt: requested.prompt,
            scopeId: options.hostApproval.scopeId,
            requestText: "Sandbox blocked this command and host approval was requested automatically.",
            ctx,
            fallbackDetails: details,
            waitTimeoutMs: options.hostApproval.approvalWaitTimeoutMs,
            unattendedDenials: options.hostApproval.unattendedDenials
          });
        }
        const reason = (() => {
          const classification = classifyHostBashCommand(params.command);
          return classification.kind === "one-time-script"
            ? classification.reason
            : "Automatic approval could not reduce this command to a reusable Host Bash capability.";
        })();
        errorBody += `\n\n[SANDBOX] This command appears to need host-level access, but automatic approval kept it as one-time only: ${reason}`;
      } else if (result.sandboxApplied) {
        errorBody += "\n\n[SANDBOX] This command ran inside the OS sandbox. If it failed due to filesystem or network restrictions (e.g. \"Operation not permitted\", \"Permission denied\", socket/IPC errors), request host access through `bash` with `hostApproval.reason`. Once approved, runtime will execute the stored host action automatically. Do not retry the same command through plain bash.";
      }
      return { ok: false, error: errorBody, details };
    }

    return {
      ok: true,
      content: [{ type: "text", text: rendered }],
      details
    };
  };
  const exposeHostApproval = !hostFullAccess && options.executionTarget !== "none";
  return {
    id: "bash",
    name: "bash",
    description:
      `Execute shell commands for scripts, builds, tests, installs, and data processing. Do NOT use bash for ordinary file reading, writing, or editing — use read, write, edit, grep, or find instead. Foreground commands time out after ${DEFAULT_BASH_TIMEOUT_SECONDS} seconds by default; downloads, installs and builds default to ${LONG_COMMAND_BASH_TIMEOUT_SECONDS} seconds. Pass timeout to override, or set background: true for slower work (returns jobId/logPath; do not poll; use jobAction status/list/kill to manage). Always bound network requests: for quick API/status calls use --connect-timeout and --max-time (e.g. curl -sS --connect-timeout 5 --max-time 20 <url>); for downloads or large transfers allow a longer --max-time (e.g. 600) or use background: true.${exposeHostApproval ? " Commands run sandboxed; pass hostApproval (with non-empty reason) only for host-only capabilities, omit or null otherwise." : ""} Output is truncated to ${DEFAULT_MAX_LINES} lines or ${formatSize(DEFAULT_MAX_BYTES)}.`,
    inputSchema: exposeHostApproval ? bashSchema : bashDirectSchema,
    risk: "high",
    source: "host",
    sideEffectClass: "non_idempotent",
    prepare: async (params: any, ctx) => {
      if (params.jobAction || params.background) {
        return { execute: async (executionContext) => runBackgroundAction(params, executionContext ?? ctx) };
      }
      if (!String(params.command ?? "").trim()) {
        return { ok: false, error: "command is required unless jobAction is set." };
      }
      const host = await prepareHostCall(params, ctx);
      if (host || !ctx.preparationEffects || hostFullAccess) return host;
      const result = await runSandboxAttempt(params, ctx);
      if (!("execute" in result) && result.terminate && result.metadata?.status === "waiting_for_approval") return result;
      return "execute" in result ? result : { execute: async () => result };
    },
    handler: async (params: any, ctx) => {
      if (params.jobAction || params.background) {
        return runBackgroundAction(params, ctx);
      }
      if (!String(params.command ?? "").trim()) {
        return { ok: false, error: "command is required unless jobAction is set." };
      }
      const prepared = await prepareHostCall(params, ctx);
      if (prepared) {
        if (!("execute" in prepared)) return prepared;
        try { return await prepared.execute(ctx); }
        finally { prepared.cancel?.(); }
      }

      const result = await runSandboxAttempt(params, ctx);
      if (!("execute" in result)) return result;
      try { return await result.execute(ctx); }
      finally { result.cancel?.(); }
    }
  };
}

export function createBashTool(cwd: string, options?: {
  artifactDir?: string;
  relocateRootArtifacts?: boolean;
  toolOutputDir?: string;
  executionTarget?: "sandbox" | "host" | "none";
  /** Bound backend for this attempt; when set, shell runs route through it. */
  executionEnvironment?: import("$lib/server/agent/exec/executionBackend.js").BoundExecutionEnvironment;
  hostApproval?: BashToolHostApprovalOptions;
}): AgentTool<typeof bashSchema> {
  const def = getBashToolDefinition({ cwd, ...options });
  const env = options?.artifactDir ? { MOLIBOT_SCRATCH_ARTIFACT_DIR: options.artifactDir } : undefined;
  return toolDefToAgentTool(def, cwd, env, {
    executionEnvironment: options?.executionEnvironment,
    runId: options?.hostApproval?.runId,
    sessionId: options?.hostApproval?.sessionId
  });
}
