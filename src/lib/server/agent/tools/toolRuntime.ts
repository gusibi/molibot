import type { ApprovalBroker } from "$lib/server/approval/approvalBroker.js";
import type { ApprovalRequest, ApprovalGrant } from "$lib/server/approval/approvalTypes.js";
import type {
  PolicyDecision,
  PreparedToolInvocation,
  ToolCallInput,
  ToolDefinition,
  ToolExecutionContext,
  ToolPreflightOutcome,
  ToolResult
} from "$lib/server/agent/tools/toolTypes.js";
import { getWorkspaceStore, type WorkspaceStore } from "$lib/server/workspaces/store.js";
import { buildHostBashApprovalPrompt } from "$lib/server/hostBash/index.js";
import type { HostBashApprovalRecord } from "$lib/server/hostBash/index.js";
import { BrokerApprovalService, type ApprovalService } from "$lib/server/approval/approvalService.js";
import { APPROVAL_INLINE_HANDSHAKE_WINDOW_MS, buildApprovalSuspensionResult, UNATTENDED_APPROVAL_DENIAL_TEXT } from "$lib/server/approval/suspendedResult.js";
import { classifyToolSideEffect } from "$lib/server/agent/tools/sideEffectClassification.js";
import { formatReuseNotice, markReusedResult, ResultReuseCache } from "$lib/server/agent/tools/resultReuse.js";
import { generateDiffString } from "@earendil-works/pi-coding-agent";
import { ToolExecutionTimeoutError } from "$lib/server/agent/tools/helpers.js";

/**
 * Build the Host-Bash-shaped approval record the ApprovalBroker path reuses to
 * render an approval card for a non-bash high-risk tool. Both the pending-card
 * and the rejected/expired-result sites previously hand-built this same envelope
 * (channel "", ephemeral mode, scratch-only permissions, fields derived from the
 * request). Consolidated here with zero behavior change as part of the
 * approval-convergence Phase 1 (one prompt construction site instead of two).
 */
export function buildBrokerApprovalRecord(input: {
  request: ApprovalRequest;
  actorId: string;
  toolId: string;
  displayName: string;
  command: string;
  status: HostBashApprovalRecord["status"];
  pendingAction?: HostBashApprovalRecord["pendingAction"];
}): HostBashApprovalRecord {
  const isPersistent = input.request.scopeOptions?.includes("persistent");
  const isSession = input.request.scopeOptions?.includes("session");
  const approvalMode = isPersistent ? "persistent" : isSession ? "session" : "ephemeral";
  const category = input.request.action?.type === "mcp_tool"
    ? "mcp"
    : input.request.action?.type === "file_write"
      ? "file_write"
      : input.toolId.startsWith("miniapp__")
        ? "miniapp"
        : "bash";

  return {
    id: input.request.id,
    toolId: input.toolId,
    category,
    displayName: input.displayName,
    command: input.command,
    reason: input.request.reason,
    channel: "",
    chatId: input.actorId,
    scopeId: input.request.runId,
    sessionId: input.request.sessionId,
    approvalMode,
    status: input.status,
    permissions: { envAllowlist: [], filesystem: "scratch-only", network: "none" },
    pendingAction: input.pendingAction,
    payload: input.request.action.payload,
    requestedAt: input.request.createdAt
  };
}

export type ToolPolicyDecider = (tool: ToolDefinition, input: unknown, ctx: ToolExecutionContext) => PolicyDecision;

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();

  register(tool: ToolDefinition): void {
    if (this.tools.has(tool.id)) {
      throw new Error(`Tool already registered: ${tool.id}`);
    }
    this.tools.set(tool.id, tool);
  }

  get(id: string): ToolDefinition | null {
    return this.tools.get(id) ?? null;
  }

  list(): ToolDefinition[] {
    return Array.from(this.tools.values());
  }
}

interface DebounceBatch {
  requestId: string;
  capability: string;
  requests: ApprovalRequest[];
  resolvers: Array<(decision: ApprovalResolution) => void>;
  timer: NodeJS.Timeout;
}

const activeDebounceBatches = new Map<string, DebounceBatch>();

/**
 * How long a run waits inline for an approval decision before suspending.
 *
 * This is a handshake window, not an approval deadline - the same contract as
 * Host Bash's inline window (bash.ts). Blocking longer than
 * this holds the caller's connection open while emitting nothing, and the whole
 * wait counts against every enclosing tool's execution timeout - which is how a
 * user answering six minutes late produced "approved, but stuck on 'Waiting for
 * user approval'" (session s-20260818-vtjv: the 300s `mcpInvoke` budget
 * swallowed both the wait and the actual call).
 *
 * Past the window the run ends cleanly with `waiting_for_approval` and the
 * out-of-band approve -> resume path takes over: the request is already durable
 * in the broker store, so the user can answer in seconds or in days. The window
 * only exists so a user watching the screen gets the tool result inline with no
 * extra model turn. It must stay comfortably above the 1.5s debounce interval
 * so low/medium-risk aggregation still completes inside it.
 */
const BROKER_APPROVAL_INLINE_WINDOW_MS = APPROVAL_INLINE_HANDSHAKE_WINDOW_MS;

/**
 * Hard ceiling for one tool handler promise when the caller does not override
 * `executionTimeoutMs`. See `executeToolCall` for why this is an hour, not the
 * historical 5 minutes.
 */
export const DEFAULT_TOOL_EXECUTION_TIMEOUT_MS = 60 * 60 * 1000;

/** The outcome of one approval wait, from the waiting tool's point of view. */
export type ApprovalResolution = "approved" | "rejected" | "expired" | "window_expired";

export class ToolRuntime {
  private readonly approvalService?: ApprovalService;
  private sideEffectTail: Promise<void> = Promise.resolve();
  private readonly resultReuse = new ResultReuseCache();

  constructor(
    private readonly registry: ToolRegistry,
    private readonly options: {
      approvalBroker?: ApprovalBroker;
      approvalService?: ApprovalService;
      decidePolicy?: ToolPolicyDecider;
      workspaceStore?: WorkspaceStore;
      /** Hard upper bound for one handler promise. Process-backed tools are also killed through the derived signal. */
      executionTimeoutMs?: number;
    } = {}
  ) {
    // Phase 2 façade: talk to the unified ApprovalService. Existing callers keep
    // passing `approvalBroker`; it is wrapped in the broker-backed adapter so
    // behavior is unchanged.
    this.approvalService = options.approvalService
      ?? (options.approvalBroker ? new BrokerApprovalService(options.approvalBroker) : undefined);
  }

  async executeToolCall(call: ToolCallInput): Promise<ToolResult> {
    const prepared = await this.prepareToolCall(call);
    return "execute" in prepared ? prepared.execute() : prepared;
  }

  /** Authorize without creating an execution intent; the returned invocation is single-use. */
  async prepareToolCall(call: ToolCallInput): Promise<ToolResult | { execute(): Promise<ToolResult>; cancel(): void }> {
    call = { ...call, input: structuredClone(call.input), context: { ...call.context } };
    const workspaceId = call.context.workspaceId;
    if (workspaceId) {
      const workspace = (this.options.workspaceStore ?? getWorkspaceStore()).getWorkspace(workspaceId);
      if (workspace) {
        const whitelisted = workspace.enabledToolIds;
        if (whitelisted.length > 0 && !whitelisted.includes("*") && !whitelisted.includes(call.toolId)) {
          return { ok: false, error: "Tool execution is rejected by workspace security policy." };
        }
      }
    }

    const tool = this.registry.get(call.toolId);
    if (!tool) {
      return { ok: false, error: `Unknown tool: ${call.toolId}` };
    }

    const decision = (this.options.decidePolicy ?? defaultPolicyDecider)(tool, call.input, call.context);
    if (decision.type === "deny") {
      return { ok: false, error: decision.reason };
    }

    if (decision.type === "approval_required") {
      if (call.context.resumeApprovalRequestId) {
        const original = this.approvalService?.getRequest(call.context.resumeApprovalRequestId);
        if (original) {
          if (original.runId !== call.context.runId || original.sessionId !== call.context.sessionId ||
              original.actorId !== call.context.actorId || original.workspaceId !== call.context.workspaceId ||
              original.capability !== decision.request.capability || original.actionFingerprint !== decision.request.actionFingerprint) {
            return { ok: false, error: "The persisted approval belongs to a different operation or execution scope." };
          }
          if (original.status === "rejected" || original.status === "expired") {
            return { ok: false, error: `Tool execution was ${original.status} by the original approval decision.` };
          }
          decision.request = original;
        }
      }
      const grant = this.approvalService?.checkGrant({
        capability: decision.request.capability,
        actorId: decision.request.actorId,
        workspaceId: decision.request.workspaceId,
        sessionId: decision.request.sessionId,
        runId: decision.request.runId,
        actionFingerprint: decision.request.actionFingerprint
      });

      // Derived once and reused for both the durable-consumption key and the
      // prompt: the Durable Execution records its approval key from this exact
      // prompt, so a resumed attempt must consume with the same derivation or a
      // previously approved persistent action is never reused.
      const pendingPrompt = buildHostBashApprovalPrompt(buildBrokerApprovalRecord({
        request: decision.request,
        actorId: call.context.actorId,
        toolId: tool.id,
        displayName: tool.name,
        command: decision.request.action.command ?? decision.request.action.path ?? tool.name,
        status: "pending"
      }));

      const durableApprovalScope = !grant
        ? await call.context.consumeDurableApproval?.({
            backend: "approval_broker",
            actionKey: [pendingPrompt.request.toolId, pendingPrompt.request.command, pendingPrompt.request.approvalMode].filter(Boolean).join(":"),
            toolId: tool.id,
            command: pendingPrompt.request.command
          })
        : false;

      if (!grant && !durableApprovalScope) {
        let resolution: ApprovalResolution;
        // The request an out-of-band resolve (and a later resume) will target.
        // For the debounce batch that is the consolidated id, not the per-call
        // one - the card the user answers carries the consolidated id.
        let waitingRequestId = decision.request.id;
        // Risk decides *how* we ask (an individual card vs. a debounced batch),
        // never *whether* the caller may decline to wait. Permission modes made
        // that distinction load-bearing: Manual asks before a medium-risk
        // `write`, and an unattended automation run must be able to suspend
        // instead of blocking on `pollApprovalRequest` — a blocked run holds its
        // execution lease in `running` forever (docs/pitfalls.md pitfall 23).
        const deferred = await call.context.onApprovalRequest?.({
          backend: "approval_broker",
          requestId: decision.request.id,
          prompt: pendingPrompt,
          request: decision.request
        });
        if (deferred === "deny") {
          // Unattended automation run: no card can ever be answered, so fail
          // the call without persisting a request that would only expire.
          return { ok: false, error: UNATTENDED_APPROVAL_DENIAL_TEXT };
        }
        if (deferred === "defer") {
          // Recorded before returning, so the request the caller was handed is
          // the one an out-of-band resolve will find.
          this.approvalService?.createRequest(decision.request);
          return buildApprovalSuspensionResult({ requestId: decision.request.id, prompt: pendingPrompt });
        }

        const isHighRisk = tool.risk === "high" || tool.risk === "critical";

        if (isHighRisk || deferred === "wait") {
          // The caller chose to wait (or has no opinion): one card, one answer.
          this.approvalService?.createRequest(decision.request);
          resolution = await this.pollApprovalRequest(decision.request, call.context);
        } else {
          // Low/medium risk debounce aggregation (1.5 seconds)
          const batchKey = `${decision.request.sessionId}::${decision.request.capability}`;
          let batch = activeDebounceBatches.get(batchKey);

          if (!batch) {
            batch = {
              requestId: `${decision.request.runId}-debounce-${decision.request.capability}-${Date.now()}`,
              capability: decision.request.capability,
              requests: [],
              resolvers: [],
              timer: null as any
            };
            activeDebounceBatches.set(batchKey, batch);

            const currentBatch = batch;
            batch.timer = setTimeout(() => {
              activeDebounceBatches.delete(batchKey);
              const consolidatedReason = `Aggregated approval request for ${tool.name} and related tools.`;
              const consolidatedRequest: ApprovalRequest = {
                ...decision.request,
                id: currentBatch.requestId,
                reason: consolidatedReason,
                action: {
                  type: decision.request.action.type,
                  toolName: `${decision.request.action.toolName} (x${currentBatch.requests.length} aggregated)`
                },
                actionFingerprint: JSON.stringify({
                  fingerprints: currentBatch.requests.map((r) => r.actionFingerprint)
                })
              };

              this.approvalService?.createRequest(consolidatedRequest);

              void (async () => {
                const res = await this.pollApprovalRequest(consolidatedRequest, call.context);
                for (const resolve of currentBatch.resolvers) {
                  resolve(res);
                }
              })();
            }, 1500);
          }

          batch.requests.push(decision.request);
          waitingRequestId = batch.requestId;
          resolution = await new Promise<ApprovalResolution>((resolve) => {
            batch!.resolvers.push(resolve);
          });
        }

        if (resolution === "approved") {
          // Approved! Fall through to tool handler execution.
        } else if (resolution === "window_expired") {
          // The inline handshake window elapsed. The run suspends cleanly here
          // (no lease, no connection held) and the out-of-band approve ->
          // resume path takes over; the request stays pending in the broker so
          // the user can answer however long they take.
          return buildApprovalSuspensionResult({ requestId: waitingRequestId, prompt: pendingPrompt });
        } else {
          const status = resolution === "rejected" ? "rejected" : "expired";
          const errorMsg = resolution === "rejected"
            ? "Tool execution is rejected by user approval."
            : "Tool execution was aborted while waiting for user approval.";
          // A terminal decision is not a wait: label the result with its real
          // status so consumers never read a settled outcome as still-pending
          // (issue #48). The card stays in details for the transcript record.
          return {
            ok: false,
            error: errorMsg,
            metadata: {
              approvalRequestId: waitingRequestId,
              status
            },
            details: {
              hostBashApproval: buildHostBashApprovalPrompt(buildBrokerApprovalRecord({
                request: decision.request,
                actorId: call.context.actorId,
                toolId: tool.id,
                displayName: tool.name,
                command: decision.request.action.command ?? decision.request.action.path ?? tool.name,
                status: status === "expired" ? "failed" : status
              }))
            }
          };
        }
      }
    }

    call.context.signal?.throwIfAborted();
    call.context.assertAuthority?.(tool.id, call.input);
    const invocation = await tool.prepare?.(call.input, call.context);
    if (invocation && !("execute" in invocation)) return invocation;
    let consumed = false;
    let finalized = false;
    const cancel = () => {
      if (finalized) return;
      finalized = true;
      consumed = true;
      invocation?.cancel?.();
    };
    return { cancel, execute: async () => {
      if (consumed) throw new Error("Prepared tool invocation is already consumed.");
      consumed = true;
      try {
        call.context.signal?.throwIfAborted();
        call.context.assertAuthority?.(tool.id, call.input);
        return await this.executeAuthorizedToolCall(call, tool, invocation);
      } finally { cancel(); }
    } };
  }

  private async executeAuthorizedToolCall(call: ToolCallInput, tool: ToolDefinition, invocation?: PreparedToolInvocation): Promise<ToolResult> {
    const sideEffect = classifyToolSideEffect(tool.id, call.input, call.context.toolCallId, tool.sideEffectClass);
    const hasSideEffectBoundary = sideEffect.sideEffectClass !== "pure";
    const releaseSideEffectSlot = hasSideEffectBoundary && !tool.delegatesEffects
      ? await this.acquireSideEffectSlot(call.context.signal)
      : undefined;
    try {
      call.context.signal?.throwIfAborted();
      call.context.assertAuthority?.(tool.id, call.input);
      let preflight: ToolPreflightOutcome | void = undefined;
      if (hasSideEffectBoundary) {
        preflight = await call.context.onSideEffectPreflight?.(sideEffect);
      }
      if (preflight?.terminate) {
        return {
          ok: false,
          error: preflight.reason ?? `Tool ${tool.id} was stopped before execution.`,
          details: {
            ...(preflight.details ?? {}),
            durablePromotion: true
          },
          terminate: true
        };
      }

    call.context.emit({
      timestamp: new Date().toISOString(),
      workspaceId: call.context.workspaceId,
      type: "tool_start",
      toolName: tool.id,
      toolCallId: call.context.toolCallId,
      displayName: tool.name,
      summary: `Tool started: ${tool.name}`
    });

    // One hour by default: a legitimately long delegated step (subagent bash,
    // slow MCP call) is not a hang, and the old 5-minute default killed the
    // whole subagent mid-task (session s-20260819-hdaw: inner bash held 4m55s,
    // the timeout aborted the delegation, and the client's activity card never
    // received its terminal frame). Stop/abort signals still wind a run down
    // immediately - this is only the no-output hard ceiling.
    const timeoutMs = Math.max(
      1,
      this.options.executionTimeoutMs ?? DEFAULT_TOOL_EXECUTION_TIMEOUT_MS
    );
    const timeoutController = new AbortController();
    const executionSignal = call.context.signal
      ? AbortSignal.any([call.context.signal, timeoutController.signal])
      : timeoutController.signal;
    const executionContext: ToolExecutionContext = { ...call.context, signal: executionSignal };
    let timer: NodeJS.Timeout | undefined;
    let cleanupAbort: (() => void) | undefined;
    executionSignal.throwIfAborted();
    call.context.assertAuthority?.(tool.id, call.input);

    // A pure read whose source is provably unchanged is served from the
    // execution-scoped reuse cache instead of a second physical read. The
    // result still carries a notice naming the source and how to force a
    // refresh, so reuse is evidence rather than a silent "already read".
    const reuse = tool.resultReuse;
    const reuseKey = reuse && sideEffect.sideEffectClass === "pure" ? reuse.key(call.input, call.context) : null;
    const reuseVersion = reuse && reuseKey ? await reuse.version(call.input, call.context) : null;
    executionSignal.throwIfAborted();
    call.context.assertAuthority?.(tool.id, call.input);
    if (reuse && reuseKey && reuseVersion) {
      const cached = this.resultReuse.get(reuseKey, reuseVersion);
      if (cached) {
        const notice = formatReuseNotice({ path: reuse.label?.(call.input, call.context) ?? reuseKey });
        call.context.emit({
          timestamp: new Date().toISOString(),
          workspaceId: call.context.workspaceId,
          type: "tool_end",
          toolName: tool.id,
          toolCallId: call.context.toolCallId,
          displayName: tool.name,
          summary: `Tool ${tool.name} reused an unchanged cached result.`,
          isError: false
        });
        return markReusedResult(cached, notice);
      }
    }

    const handler = (invocation ? invocation.execute(executionContext) : tool.handler(call.input, executionContext)).then(
      (value) => ({ type: "result" as const, value }),
      (error) => ({ type: "error" as const, error })
    );
    const deadline = new Promise<{ type: "timeout" }>((resolve) => {
      timer = setTimeout(() => {
        timeoutController.abort(new ToolExecutionTimeoutError(`Tool ${tool.id} timed out after ${timeoutMs}ms.`));
        resolve({ type: "timeout" });
      }, timeoutMs);
    });
    const aborted = new Promise<{ type: "aborted" }>((resolve) => {
      const upstream = call.context.signal;
      if (!upstream) return;
      const onAbort = () => resolve({ type: "aborted" });
      if (upstream.aborted) onAbort();
      else {
        upstream.addEventListener("abort", onAbort, { once: true });
        cleanupAbort = () => upstream.removeEventListener("abort", onAbort);
      }
    });
    let settled = await Promise.race([handler, deadline, aborted]);
    // A scheduler-owned writer must not hand its lease to another run while
    // this handler can still mutate the workspace, even if it ignores abort.
    if (call.context.awaitToolQuiescence && (settled.type === "aborted" || settled.type === "timeout")) settled = await handler;
    if (timer) clearTimeout(timer);
    cleanupAbort?.();
    let result: ToolResult;
    if (settled.type === "result") {
      result = settled.value;
    } else if (settled.type === "error") {
      if (hasSideEffectBoundary) {
        await call.context.onSideEffectReceipt?.(sideEffect, {
          ok: false,
          error: settled.error instanceof Error ? settled.error.message : String(settled.error)
        });
      }
      throw settled.error;
    } else {
      result = {
        ok: false,
        error: settled.type === "timeout"
          ? `Tool ${tool.id} timed out after ${timeoutMs}ms.`
          : `Tool ${tool.id} was aborted.`
      };
    }
    if (hasSideEffectBoundary) {
      await call.context.onSideEffectReceipt?.(sideEffect, result);
    }
    // Record successful pure reads for reuse, and drop cached reads that a
    // successful write/edit just invalidated. Failures are never recorded, so a
    // failed operation can never masquerade as a reusable success.
    if (result.ok && reuse && reuseKey && reuseVersion &&
        await reuse.version(call.input, call.context) === reuseVersion) {
      this.resultReuse.set(reuseKey, reuseVersion, reuse.sources(call.input, call.context), result);
    }
    if (result.ok && tool.invalidatesSources) {
      this.resultReuse.invalidateSources(tool.invalidatesSources(call.input, call.context));
    }
    call.context.emit({
      timestamp: new Date().toISOString(),
      workspaceId: call.context.workspaceId,
      type: "tool_end",
      toolName: tool.id,
      toolCallId: call.context.toolCallId,
      displayName: tool.name,
      summary: result.ok ? `Tool finished: ${tool.name}` : result.error ?? `Tool failed: ${tool.name}`,
      isError: !result.ok
    });
      return result;
    } finally {
      releaseSideEffectSlot?.();
    }
  }

  private async acquireSideEffectSlot(signal?: AbortSignal): Promise<() => void> {
    signal?.throwIfAborted();
    const previous = this.sideEffectTail;
    let release!: () => void;
    this.sideEffectTail = new Promise<void>((resolve) => { release = resolve; });
    let onAbort: (() => void) | undefined;
    try {
      if (!signal) await previous;
      else await Promise.race([previous, new Promise<never>((_resolve, reject) => {
        onAbort = () => reject(signal.reason);
        signal.addEventListener("abort", onAbort, { once: true });
        if (signal.aborted) onAbort();
      })]);
      return release;
    } catch (cause) {
      // A cancelled waiter exits now, but its successor must still wait for the current owner.
      void previous.then(release);
      throw cause;
    } finally {
      if (onAbort) signal?.removeEventListener("abort", onAbort);
    }
  }

  private async pollApprovalRequest(
    request: ApprovalRequest,
    context: ToolExecutionContext
  ): Promise<ApprovalResolution> {
    // Emit runner event with hostBashApproval to trigger client approval cards immediately
    context.emit({
      timestamp: new Date().toISOString(),
      workspaceId: context.workspaceId,
      type: "tool_end",
      toolName: request.action.toolName || "tool",
      toolCallId: context.toolCallId,
      displayName: request.action.toolName || "tool",
      summary: `Waiting for user approval: ${request.reason}`,
      hostBashApproval: buildHostBashApprovalPrompt(buildBrokerApprovalRecord({
        request,
        actorId: context.actorId,
        toolId: request.action.toolName || "tool",
        displayName: request.action.toolName || "tool",
        command: request.action.command ?? request.action.path ?? request.action.toolName ?? "tool",
        status: "pending",
        pendingAction: {
          kind: "run_one_time_host_script",
          originalCommand: request.action.command ?? request.action.path ?? request.action.toolName ?? "tool",
          args: [],
          timeout: 300
        }
      }))
    } as any);

    if (!this.approvalService) return "expired";
    return this.approvalService.waitForDecision({
      request,
      // The inline handshake window only. Past it the run suspends with
      // `waiting_for_approval` and the out-of-band approve -> resume path takes
      // over - the wait itself never counts against any execution timeout.
      timeoutMs: context.approvalWaitTimeoutMs ?? BROKER_APPROVAL_INLINE_WINDOW_MS,
      pollMs: 500,
      signal: context.signal
    });
  }
}

export function defaultPolicyDecider(tool: ToolDefinition, input: unknown, ctx: ToolExecutionContext): PolicyDecision {
  if (tool.risk === "high" || tool.risk === "critical") {
    return {
      type: "approval_required",
      request: createDefaultApprovalRequest(tool, input, ctx)
    };
  }
  return { type: "allow" };
}

export function createDefaultApprovalRequest(
  tool: ToolDefinition,
  input: unknown,
  ctx: ToolExecutionContext
): ApprovalRequest {
  const now = new Date().toISOString();
  const params = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const command = typeof params.command === "string" ? params.command.slice(0, 4000) : undefined;
  const path = typeof params.file_path === "string"
    ? params.file_path
    : typeof params.path === "string" ? params.path : undefined;
  const oldText = typeof params.oldText === "string" ? params.oldText : undefined;
  const newText = typeof params.newText === "string" ? params.newText : undefined;
  const content = typeof params.content === "string" ? params.content : undefined;
  const diff = oldText != null && newText != null
    ? generateDiffString(oldText, newText, 4).diff
    : content != null
      ? `--- /dev/null\n+++ ${path ?? "new file"}\n@@ -0,0 +1,${content.split(/\r?\n/).length} @@\n${content.split(/\r?\n/).map((line) => `+${line}`).join("\n")}`
      : undefined;
  return {
    id: `${ctx.runId}-${tool.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    runId: ctx.runId,
    sessionId: ctx.sessionId,
    workspaceId: ctx.workspaceId,
    actorId: ctx.actorId,
    // bash:* is reserved for HostBashStore requests that carry a host action.
    // Broker-gated host tools must remain readable through the broker store.
    capability: `${tool.source}:${tool.id}`,
    riskLevel: tool.risk,
    action: {
      type: tool.source === "mcp" ? "mcp_tool" : tool.source === "host" ? "bash" : "file_write",
      toolName: tool.id,
      command,
      path,
      payload: {
        ...(path ? { path } : {}),
        ...(diff ? { diff: diff.slice(0, 40_000) } : {}),
        parameters: Object.fromEntries(Object.entries(params)
          .filter(([key]) => !["content", "oldText", "newText"].includes(key))
          .map(([key, value]) => [key, typeof value === "string" ? value.slice(0, 2_000) : value]))
      }
    },
    reason: `Tool ${tool.name} is marked ${tool.risk} risk.`,
    status: "pending",
    requestedBy: {
      agentId: ctx.actorId,
      depth: 0
    },
    // `persistent` is what makes a strict mode livable: without a lasting
    // grant, Manual is an endless prompt and people switch to Auto for the
    // wrong reason (PRD §132). The scopes existed already; only Host Bash ever
    // offered them, so the broker's own cards could not remember an answer.
    //
    // Installing code is excluded on purpose. `manage` asks in every mode
    // precisely because the request can come from content the agent read, and
    // a persistent grant there would let one approval authorize every future
    // install — the trust would become circular (pitfall 21d).
    scopeOptions: tool.effect === "manage"
      ? ["once"]
      : ["once", "turn", "session", "persistent"],
    // A grant matches on this, so it must describe the action and not just the
    // tool: keyed on the tool alone, approving one write would grant them all.
    actionFingerprint: JSON.stringify({ toolId: tool.id, input }),
    createdAt: now
  };
}
