import { createPiExtensionCommandTools } from "$lib/server/plugins/piExtensions/commandBridge.js";
import { SqliteImageTaskStore } from "$lib/server/agent/imageGenerate/imageTaskStore.js";
import { createOwnedModelOperations, createOwnedModelStream } from "$lib/server/agent/models/ownedModelOperations.js";
import { createCodemodeTool } from "./codemode.js";
import { createPiModelOperations } from "$lib/server/agent/models/modelOperations.js";
import { isReplaySafeTool } from "$lib/server/agent/tools/sideEffectClassification.js";
import { bindToolRuntime } from "./preparedTool.js";
import { SessionStore } from "$lib/server/sessions/store.js";
import type { HookStage } from "$lib/server/agent/hooks/types.js";
import { createUpdatePlanTool, type SessionPlanProgress } from "./updatePlan.js";
import type { AgentTool, AgentToolCallOutcome } from "@earendil-works/pi-agent-core";
import { Type } from "@sinclair/typebox";
import { promises as fs } from "node:fs";
import { dirname as pathDirname, basename, join } from "node:path";
import type { MemoryGateway } from "$lib/server/memory/gateway.js";
import { createAttachTool } from "$lib/server/agent/tools/attach.js";
import { createRenderUiTool } from "$lib/server/agent/tools/renderUi.js";
import { getBashToolDefinition } from "$lib/server/agent/tools/bash.js";
import { resolveHostBashOwner } from "$lib/server/hostBash/index.js";
import { decideBashToolPolicy } from "$lib/server/agent/tools/bashPolicy.js";
import { getEditToolDefinition } from "$lib/server/agent/tools/edit.js";
import { createFileSearchTools } from "$lib/server/agent/tools/fileSearch.js";
import { createRuntimeTaskTool } from "$lib/server/agent/tools/runtimeTask.js";
import { createFollowUpTool } from "$lib/server/agent/tools/followUp.js";
import { PlanService } from "$lib/server/agent/plans/service.js";
import { projectWorkspaceDir } from "$lib/server/projects/runtimeCache.js";
import { createMcpInvokeTool } from "$lib/server/agent/tools/mcpInvoke.js";
import { createLoadMcpTool } from "$lib/server/agent/tools/loadMcp.js";
import type { McpServerStatus } from "$lib/server/agent/tools/mcp.js";
import { createMemoryTools } from "$lib/server/agent/tools/memory.js";
import { expandLegacyDisabledToolNames } from "$lib/shared/agentToolNames.js";
import { createConversationSearchTool } from "$lib/server/agent/tools/conversationSearch.js";
import { createDocExtractTool } from "$lib/server/agent/tools/docExtract.js";
import { createDocumentExportTool } from "$lib/server/agent/tools/documentExport.js";
import { createProfileFilesTool } from "$lib/server/agent/tools/profileFiles.js";
import { getReadToolDefinition } from "$lib/server/agent/tools/read.js";
import { getDurableEvidenceToolDefinition } from "$lib/server/agent/tools/durableEvidence.js";
import { getKanbanReceiptToolDefinition } from "$lib/server/agent/tools/kanbanReceipt.js";
import { createSkillManageTool } from "$lib/server/agent/tools/skillManage.js";
import { createSkillSearchTool } from "$lib/server/agent/tools/skillSearch.js";
import { createSubagentTool } from "$lib/server/agent/tools/subagent.js";
import { createSwitchModelTool } from "$lib/server/agent/tools/switchModel.js";
import { createExtensionManageTool } from "$lib/server/agent/tools/extensionManage.js";
import { createPiExtensionRunTool } from "$lib/server/agent/tools/piExtensionRun.js";
import { createMiniAppManageTool } from "$lib/server/agent/tools/miniAppManage.js";
import { createToolSearchTool, type DeferredToolEntry } from "$lib/server/agent/tools/toolSearch.js";
import { getWriteToolDefinition } from "$lib/server/agent/tools/write.js";
import { createWebSearchTool } from "$lib/server/agent/search/webSearchTool.js";
import { createWebFetchTool } from "$lib/server/agent/webFetch/webFetchTool.js";
import { createImageGenerateTool } from "$lib/server/agent/imageGenerate/imageGenerateTool.js";
import { createVideoGenerateTool } from "$lib/server/agent/videoGenerate/videoGenerateTool.js";
import { createTtsGenerateTool } from "$lib/server/agent/ttsGenerate/ttsGenerateTool.js";
import { createExitPlanTool } from "$lib/server/agent/tools/exitPlan.js";
import { createFeaturePluginTools } from "$lib/server/plugins/feature-registry.js";
import { getPiExtensionHost } from "$lib/server/plugins/piExtensions/host.js";
import { createPiExtensionTools } from "$lib/server/plugins/piExtensions/toolBridge.js";
import { registerPiExtensionRunHost } from "$lib/server/plugins/piExtensions/runHost.js";
import { getMiniAppHost } from "$lib/server/miniapps/registry.js";
import { buildMiniAppDeferredTools } from "$lib/server/miniapps/toolAdapter.js";
import type { RuntimeSettings } from "$lib/server/settings/index.js";
import { momLog } from "$lib/server/agent/common/log.js";
import { resolveScratchArtifactDir } from "$lib/server/agent/session/scratchArtifacts.js";
import { shouldSerializeToolCall } from "$lib/server/agent/tools/toolPolicy.js";
import type { RunnerUiEvent } from "$lib/server/agent/core/types.js";
import type { MomRuntimeStore } from "$lib/server/agent/session/store.js";
import { ToolRegistry, ToolRuntime, defaultPolicyDecider, createDefaultApprovalRequest, type ToolPolicyDecider } from "$lib/server/agent/tools/toolRuntime.js";
import { getApprovalBroker } from "$lib/server/approval/approvalBroker.js";
import type { ToolDefinition, ToolExecutionContext } from "$lib/server/agent/tools/toolTypes.js";
import { createPathGuard, resolveToolPath } from "$lib/server/agent/tools/path.js";
import { bindExecutionEnvironment, type BoundExecutionEnvironment } from "$lib/server/agent/exec/executionBackend.js";
import { getRuntimeToolClassification, isReadOnlyTool, READ_ONLY_TOOL_NAMES } from "$lib/server/agent/tools/toolClassification.js";
import { decideToolPermission } from "$lib/server/agent/permissions/toolPermissionGate.js";
import { resolveEffectiveExecutionPolicy, type EffectiveExecutionPolicy } from "$lib/server/agent/permissions/resolvePermissionMode.js";
import { buildRunOutputLayout } from "$lib/server/agent/tools/outputLayout.js";
import { getConversationSearchIndex } from "$lib/server/sessions/conversationSearch.js";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { config } from "$lib/server/app/env.js";
import { getActiveBackgroundJobService, type BackgroundJobsToolApi } from "$lib/server/agent/backgroundJobs/index.js";

function wrapSerializedTool<T extends AgentTool<any>>(tool: T): T {
  let chain = Promise.resolve();
  return {
    ...tool,
    execute: async (toolCallId, params, signal, onUpdate) => {
      if (!shouldSerializeToolCall(tool.name, params)) {
        if (signal?.aborted) throw new Error("Aborted");
        return tool.execute(toolCallId, params, signal, onUpdate);
      }
      const run = async () => {
        if (signal?.aborted) throw new Error("Aborted");
        return tool.execute(toolCallId, params, signal, onUpdate);
      };
      const result = chain.then(run, run);
      chain = result.then(() => undefined, () => undefined);
      return result;
    }
  };
}

const deferredToolStubSchema = Type.Object({}, { additionalProperties: true });

function createDeferredToolStub(options: {
  name: string;
  description: string;
  delegateTool: AgentTool<any>;
  loadDeferredTools: (toolNames: string[]) => string[];
}): AgentTool<typeof deferredToolStubSchema> {
  return {
    name: options.name,
    label: options.name,
    description: options.description,
    parameters: deferredToolStubSchema,
    executionMode: "sequential",
    execute: async (toolCallId, params, signal, onUpdate) => {
      const loaded = options.loadDeferredTools([options.name]);
      if (params && Object.keys(params as Record<string, unknown>).length > 0) {
        return options.delegateTool.execute(toolCallId, params, signal, onUpdate);
      }
      return {
        content: [{
          type: "text",
          text: loaded.length > 0
            ? `${options.name} is now loaded. Call ${options.name} again with the required parameters.`
            : `${options.name} is already loaded. Call ${options.name} again with the required parameters.`
        }],
        details: { loaded }
      };
    }
  };
}

function createDeferredToolEntry(options: {
  name: string;
  description: string;
  keywords: string[];
  tool: AgentTool<any>;
  loadDeferredTools: (toolNames: string[]) => string[];
  exposeStub?: boolean;
}): { entry: DeferredToolEntry; stub?: AgentTool<typeof deferredToolStubSchema> } {
  return {
    entry: {
      name: options.name,
      label: options.name,
      description: options.description,
      keywords: options.keywords,
      tool: options.tool
    },
    stub: options.exposeStub === false
      ? undefined
      : createDeferredToolStub({
        name: options.name,
        description: `Deferred lightweight entry for ${options.name}. Prefer toolSearch first for full schema; if called with valid parameters, this delegates to the real ${options.name} tool.`,
        delegateTool: options.tool,
        loadDeferredTools: options.loadDeferredTools
      })
  };
}

export interface MomTools extends Array<AgentTool<any>> {
  getNativeTools(): AgentTool<any>[];
  getChildTools(): AgentTool<any>[];
  wrapTool(tool: AgentTool<any>): AgentTool<any>;
  loadDeferredTools(names: string[]): string[];
}

export function createMomTools(options: {
  agentId?: string;
  /** Ledger attribution for usage records (media usageScope); falls back to `agentId`. Project runs pass "project". */
  usageAgentId?: string;
  roomId?: string;
  runNestedToolCall?: (tool: AgentTool<any>, id: string, args: unknown, signal: AbortSignal, onUpdate?: (result: import("@earendil-works/pi-agent-core").AgentToolResult<unknown>) => void) => Promise<{ result: import("@earendil-works/pi-agent-core").AgentToolResult<unknown>; isError: boolean }>;

  executionPolicy?: EffectiveExecutionPolicy;
  /** Hold execution ownership until a cancelled tool handler settles. */
  awaitToolQuiescence?: boolean;
  approvalWaitTimeoutMs?: number;
  assertToolAuthority?: (toolId: string, input: unknown) => void;
  replyToMessageId?: string;
  sessionPlanProgress?: SessionPlanProgress;
  channel: string;
  cwd: string;
  workspaceDir: string;
  chatId: string;
  sessionId: string;
  executionSessionId?: string;
  /** Actual transport target for out-of-band notices (channel notifications / background job results). */
  deliveryTarget?: { channel: string; instanceId: string; workspaceDir: string; chatId: string };
  /** Original inbound message chat id; differs from the runner chat key in Project conversations. */
  messageChatId?: string;
  modelKeyOverride?: string;
  isolateSessionHostApproval?: boolean;
  /** Unattended automation run: approval-gated work is denied and reported, never parked. */
  unattendedDenials?: boolean;
  runId?: string;
  workspaceId?: string;
  timezone: string;
  messageTimestamp?: string | number | Date;
  project?: { id?: string; name?: string; rootPath: string; scratchDir: string };
  store: MomRuntimeStore;
  memory: MemoryGateway;
  memoryWritesAllowed?: boolean;
  getSettings: () => RuntimeSettings;
  getActiveModelSupportsVision?: () => boolean;
  updateSettings: (patch: Partial<RuntimeSettings>) => RuntimeSettings;
  getSelectedMcpServerIds: () => Set<string>;
  setSelectedMcpServerIds: (next: Set<string>) => void;
  getLoadedMcpTools: () => AgentTool<any>[];
  refreshLoadedMcpTools: () => Promise<{ statuses: McpServerStatus[]; toolCount: number }>;
  onLocalToolsChanged?: (tools: MomTools) => void;
  exposeLoadMcpTool?: boolean;
  /** A leading @mini-app selector preloads and exclusively exposes that app. */
  miniAppId?: string;
  uploadFile: (filePath: string, title?: string, text?: string) => Promise<void>;
  emitRunnerEvent?: (event: RunnerUiEvent) => Promise<void>;
  onTrace?: (stage: HookStage, payload: Record<string, unknown>) => void;
  onSideEffectPreflight?: ToolExecutionContext["onSideEffectPreflight"];
  onSideEffectReceipt?: ToolExecutionContext["onSideEffectReceipt"];
  onApprovalRequest?: ToolExecutionContext["onApprovalRequest"];
  consumeDurableApproval?: ToolExecutionContext["consumeDurableApproval"];
  readDurableEvidence?: ToolExecutionContext["readDurableEvidence"];
  submitKanbanReceipt?: ToolExecutionContext["submitKanbanReceipt"];
  /** Shared model work for Codemode scripts; omitted when the caller cannot authorize it. */
  modelOperationDeps?: Omit<import("$lib/server/agent/models/modelOperations.js").PiModelOperationsDeps, "artifactDir" | "workspaceDir">;
  /** Real run state handed to pi extension contexts; omitted when unavailable. */
  piExtensionRuntime?: () => import("$lib/server/plugins/piExtensions/types.js").PiExtensionRuntimeSnapshot | undefined | Promise<import("$lib/server/plugins/piExtensions/types.js").PiExtensionRuntimeSnapshot | undefined>;
  /** Chat streaming for pi extension contexts; omitted when unavailable. */
  extensionModelStream?: (input: import("$lib/server/plugins/piExtensions/toolBridge.js").PiExtensionStreamInput, emit: (event: unknown) => void, signal: AbortSignal) => Promise<unknown>;
  extensionNativeModels?: import("$lib/server/plugins/piExtensions/toolBridge.js").PiExtensionToolOptions["nativeModels"];
  /** Abort the run from a pi extension (`ctx.abort()`). */
  extensionAbort?: () => void;
  onPiExtensionFailure?: (message: string) => void;
  /** Trigger compaction from a pi extension (`ctx.compact()`). */
  extensionCompact?: (instructions?: string) => void | Promise<void>;
}): MomTools {
  // Tools a pi extension may invoke through `ctx.executeTool()`: exactly the set
  // the model can call, so permission/approval/budget apply the same way.
  const runtimeCallableTools = (): AgentTool<any>[] => [
    ...getActiveTools().filter((tool) => permissionMode !== "plan" || READ_ONLY_TOOL_NAMES.has(tool.name)),
    ...(!options.miniAppId && !policy.readOnly && permissionMode !== "plan" ? (options.getLoadedMcpTools?.() ?? []).filter((tool) => !agentDisabledTools.has("mcpInvoke")).map((tool) => wrapWithToolRuntime(tool)) : [])
  ];
  const datedArtifactDir = resolveScratchArtifactDir(options.timezone, options.messageTimestamp);
  const artifactDir = options.project
    ? join(options.project.scratchDir, datedArtifactDir)
    : datedArtifactDir;
  const toolOutputDir = options.project
    ? join(pathDirname(options.project.scratchDir), "tool-output")
    : undefined;
  const outputLayout = buildRunOutputLayout({
    cwd: options.cwd,
    scratchRoot: options.project ? artifactDir : join(options.cwd, artifactDir),
    scratchBase: options.project ? options.project.scratchDir : options.cwd,
    projectRoot: options.project?.rootPath
  });
  const botId = basename(options.workspaceDir) || "unknown";
  // The one effective execution policy for this attempt: mode, where it came
  // from, the execution target it implies, and the sandbox restrictions that
  // apply (only when the sandbox participates). Tool dispatch, shell
  // execution, file access, subagents and the prompt all read this result.
  const policy: EffectiveExecutionPolicy = options.executionPolicy ?? resolveEffectiveExecutionPolicy({
    getSettings: options.getSettings,
    chatId: options.chatId,
    sessionId: options.sessionId,
    store: options.store,
    channel: options.channel,
    botId
  });
  const permissionMode = policy.mode;
  // Bound once per attempt: settings changes govern the next attempt and never
  // relocate a command that is already running. Plan mode binds an explicit
  // no-execution environment instead of a silent host fallback.
  const executionEnvironment: BoundExecutionEnvironment = bindExecutionEnvironment({
    executionTarget: policy.executionTarget,
    workspaceDir: options.workspaceDir,
    sandboxSettings: options.getSettings().toolSandbox
  });
  const exitPlanTool = wrapSerializedTool(createExitPlanTool({
    scratchDir: options.store.getScratchDir(options.chatId),
    sessionId: options.executionSessionId ?? options.sessionId,
    emit: async (plan) => {
      await options.emitRunnerEvent?.({ type: "plan_proposal", plan });
    }
  }));
  // "Allowed to write without asking" is declared, never inferred from cwd
  // happening to sit inside something (PRD §127). The sandbox's own writable
  // set is deliberately wider than this — it includes the whole data dir, which
  // is right for bash and too broad for auto-approval.
  const allowedWriteRoots = [
    options.project?.rootPath,
    options.project?.scratchDir,
    options.cwd,
    options.workspaceDir
  ].filter((value): value is string => Boolean(value));
  const loadedDeferredToolNames = new Set<string>();
  const runtimeTaskTool = wrapSerializedTool(createRuntimeTaskTool({
    agentId: options.store.getWorkspaceDir().split(/[\\/]/).at(-1),
    deliveryTarget: { channel: options.channel, instanceId: options.store.getBotId(), chatId: options.chatId },
    workspaceDir: options.workspaceDir,
    chatId: options.chatId,
    sessionId: options.sessionId,
    timezone: options.timezone,
    // Project chats store automations in the Project events dir, the only place
    // both the scheduler and the tasks list look.
    ...(options.project?.id
      ? { projectId: options.project.id, projectEventsDir: join(projectWorkspaceDir(options.project.id), "events") }
      : {})
  }));
  const followUpRuntimeTool = wrapSerializedTool(createFollowUpTool({
    planService: new PlanService(),
    ownerId: "owner",
    botId: options.store.getBotId(),
    agentId: options.store.getWorkspaceDir().split(/[\\/]/).at(-1) || "default",
    timezone: options.timezone,
    projectId: options.project?.id,
    workDir: options.project?.rootPath ?? options.cwd,
    sourceUiSessionId: options.sessionId
  }));
  const switchModelRuntimeTool = wrapSerializedTool(createSwitchModelTool({
    getSettings: options.getSettings,
    updateSettings: options.updateSettings
  }));
  const extensionManageRuntimeTool = wrapSerializedTool(createExtensionManageTool({
    getSettings: options.getSettings,
    updateSettings: options.updateSettings
  }));
  const miniAppManageRuntimeTool = wrapSerializedTool(createMiniAppManageTool({
    source: { channel: options.channel, botId: options.store.getBotId(), chatId: options.chatId },
    cwd: options.cwd,
    workspaceDir: options.workspaceDir
  }));
  const skillManageRuntimeTool = wrapSerializedTool(createSkillManageTool({
    workspaceDir: options.workspaceDir,
    chatId: options.chatId
  }));
  const profileFilesRuntimeTool = wrapSerializedTool(createProfileFilesTool({
    agentId: options.agentId,
    channel: options.channel,
    workspaceDir: options.store.getBotProfileDir(),
    getSettings: options.getSettings
  }));
  const webSearchRuntimeTool = wrapSerializedTool(createWebSearchTool({
    getSettings: options.getSettings
  }));
  const webFetchRuntimeTool = wrapSerializedTool(createWebFetchTool());
  const docExtractRuntimeTool = wrapSerializedTool(createDocExtractTool({
    source: { channel: options.channel, botId: options.store.getBotId(), chatId: options.chatId },
    channel: options.channel,
    cwd: options.cwd,
    workspaceDir: options.workspaceDir,
    spillDir: toolOutputDir ?? join(options.cwd, ".mom-tool-output"),
    getSettings: options.getSettings
  }));
  const documentExportRuntimeTool = wrapSerializedTool(createDocumentExportTool({
    cwd: options.cwd,
    workspaceDir: options.workspaceDir,
    artifactDir,
    outputLayout,
    uploadFile: options.uploadFile
  }));
  const imageTaskStore = new SqliteImageTaskStore();
  const imageGenerateRuntimeTool = wrapSerializedTool(createImageGenerateTool({
    taskStore: imageTaskStore,
    getSettings: options.getSettings,
    cwd: options.cwd,
    workspaceDir: options.workspaceDir,
    artifactDir,
    outputLayout,
    uploadFile: options.uploadFile,
    sessionId: options.sessionId,
    usageScope: { channel: options.channel, botId: options.store.getBotId(), agentId: options.usageAgentId ?? options.agentId, roomId: options.roomId }
  }));
  const videoGenerateRuntimeTool = wrapSerializedTool(createVideoGenerateTool({
    getSettings: options.getSettings,
    cwd: options.cwd,
    workspaceDir: options.workspaceDir,
    artifactDir,
    outputLayout,
    uploadFile: options.uploadFile,
    sessionId: options.sessionId
  }));
  const ttsGenerateRuntimeTool = wrapSerializedTool(createTtsGenerateTool({
    getSettings: options.getSettings,
    cwd: options.cwd,
    workspaceDir: options.workspaceDir,
    artifactDir,
    outputLayout,
    uploadFile: options.uploadFile
  }));

  const featureTools = createFeaturePluginTools({
    getSettings: options.getSettings,
    cwd: options.cwd,
    workspaceDir: options.workspaceDir,
    executionMode: permissionMode,
    runId: options.runId,
    replyToMessageId: options.replyToMessageId,
    resolveMessageRunIds: (messageId) => {
      const metadata = new SessionStore().listMessageMetadata(options.sessionId).find(item => item.id === messageId || item.platformMessageId === messageId);
      if (!metadata?.sourceEntryId) return [];
      const entry = options.store.listSessionMessageEntries(options.chatId, options.sessionId).find(item => item.id === metadata.sourceEntryId);
      return entry?.runId ? [entry.runId] : [];
    },
    traceScope: { channel: options.channel, botId: options.store.getBotId(), chatId: options.chatId, sessionId: options.sessionId }
  }).map((tool) => wrapSerializedTool(tool));

  let tools: AgentTool<any>[] = [];
  let deferredTools: DeferredToolEntry[] = [];
  // Tools contributed by third-party pi extensions, filled in once the built-in
  // tool names are known (built-ins always win a name collision).
  let piExtensionTools: AgentTool<any>[] = [];
  const piExtensionToolNames = new Set<string>();
  // Manifest risk hints per Mini App tool id, so classification never has to
  // guess read-only / destructive from the tool name.
  const miniAppToolHints = new Map<string, { readOnlyHint: boolean; destructiveHint: boolean }>();

  const registry = new ToolRegistry();
  const agentDisabledTools = expandLegacyDisabledToolNames(
    options.getSettings().agents.find(agent => agent.id === options.agentId)?.disabledTools ?? []
  );
  const decidePolicy: ToolPolicyDecider = (tool, input, ctx) => {
    if (agentDisabledTools.has(tool.id) || (tool.id.startsWith("mcp__") && agentDisabledTools.has("mcpInvoke"))) return { type: "deny", reason: "This tool is disabled for the current Agent." };
    if (policy.readOnly && !isReadOnlyTool(tool.id, tool.effect)) {
      return { type: "deny", reason: "Read-only discussion cannot modify state or execute commands." };
    }
    if (tool.id === "bash") {
      return decideBashToolPolicy({
        tool,
        input,
        ctx,
        sandboxEnabled: policy.executionTarget === "sandbox",
        permissionMode,
        buildApprovalRequest: () => createDefaultApprovalRequest(tool, input, ctx)
      });
    }

    // Reading an installed receipt executes no app code and needs no approval.
    // validate/install do load owner-selected server code in-process, so the
    // critical classification below deliberately sends those actions through
    // the approval broker in restricted modes.
    if (tool.id === "miniAppManage" && (input as { action?: unknown })?.action === "inspect") {
      return { type: "allow" };
    }

    const gate = decideToolPermission(
      permissionMode,
      {
        toolId: tool.id,
        input,
        effect: tool.effect,
        thirdPartyHint: tool.thirdPartyHint
      },
      {
        sandboxEnabled: policy.executionTarget === "sandbox",
        allowedWriteRoots,
        cwd: options.cwd
      }
    );

    if (gate.decision === "deny") {
      // Plan only. The tool list is narrowed before the model sees it, so this
      // is the backstop rather than the mechanism — a model that bounces off
      // denials burns its budget (pitfall 14a).
      return {
        type: "deny",
        reason: `Plan mode is read-only: ${tool.id} would ${gate.effect} and is unavailable until you exit Plan.`
      };
    }
    if (gate.decision === "ask") {
      return {
        type: "approval_required",
        request: createDefaultApprovalRequest(tool, input, ctx)
      };
    }

    // `risk` keeps its own duty in restricted modes: a high/critical tool still
    // reaches the broker even when the mode would allow its effect, so Accept
    // edits cannot silently approve an installer or a destructive Mini App
    // tool. Full access removes exactly this gate — an Auto run must not
    // produce a permission card for an installation.
    if ((tool.risk === "high" || tool.risk === "critical") && permissionMode !== "auto") {
      return {
        type: "approval_required",
        request: createDefaultApprovalRequest(tool, input, ctx)
      };
    }
    return { type: "allow" };
  };

  const toolRuntime = new ToolRuntime(registry, {
    approvalBroker: getApprovalBroker(),
    decidePolicy
  });

  // File tools obey the same effective policy as commands: full access removes
  // the workspace-root wall (paths still resolve with normal file-tool
  // semantics); restricted modes keep the approved-root protections.
  const ensureAllowedPath = createPathGuard(options.cwd, options.workspaceDir, { hostWideAccess: policy.mode === "auto" });

  const nestedToolCallIds = new Set<string>();
  const buildShellRequest = (
    cmd: string,
    runOpts?: { cwd?: string; timeoutMs?: number; onOutput?: (output: string) => void },
    signal?: AbortSignal
  ) => ({
    command: cmd,
    cwd: runOpts?.cwd ?? options.cwd,
    timeoutSeconds: runOpts?.timeoutMs ? runOpts.timeoutMs / 1000 : undefined,
    signal,
    onOutput: runOpts?.onOutput,
    env: artifactDir ? { MOLIBOT_SCRATCH_ARTIFACT_DIR: artifactDir } : {}
  });
  const mapShellResult = (result: {
    code: number; stdout: string; stderr: string; sandboxApplied: boolean; warning?: string;
    timedOut?: boolean; timeoutSeconds?: number;
  }) => ({
    exitCode: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
    sandboxApplied: result.sandboxApplied,
    warning: result.warning,
    timedOut: result.timedOut,
    timeoutSeconds: result.timeoutSeconds
  });
  const backgroundJobsApi: BackgroundJobsToolApi = {
    start: async (input) => {
      const service = getActiveBackgroundJobService();
      if (!service) throw new Error("Background jobs are unavailable in this runtime.");
      const deliveryTarget = options.deliveryTarget ?? {
        channel: options.channel,
        instanceId: options.store.getBotId(),
        workspaceDir: options.workspaceDir,
        chatId: options.chatId
      };
      return service.startJob({
        command: input.command,
        cwd: input.cwd,
        workspaceDir: options.workspaceDir,
        workspaceId: options.workspaceId ?? "personal",
        executionTarget: input.executionTarget,
        env: input.env,
        sessionId: options.sessionId,
        runId: options.runId ?? "default-run",
        toolCallId: input.toolCallId ?? null,
        invocationKey: input.toolCallId ? `${options.runId ?? "default-run"}:${input.toolCallId}` : null,
        channel: deliveryTarget.channel || options.channel,
        storeBotId: options.store.getBotId(),
        runnerChatId: options.chatId,
        messageChatId: options.messageChatId ?? options.chatId,
        modelKeyOverride: options.modelKeyOverride ?? null,
        deliveryTarget,
        projectId: options.project?.id ?? null,
        agentId: options.agentId ?? null
      });
    },
    get: (jobId) => getActiveBackgroundJobService()?.getJob(jobId, options.sessionId),
    list: () => getActiveBackgroundJobService()?.listJobs(options.sessionId) ?? [],
    kill: async (jobId) => {
      const service = getActiveBackgroundJobService();
      if (!service) return { outcome: "failed", error: "Background jobs are unavailable in this runtime." };
      return service.killJob(jobId, options.sessionId);
    }
  };
  const buildExecutionContext = (
    signal?: AbortSignal,
    toolCallId?: string,
    onUpdate?: (update: any) => void,
    toolId?: string
  ): ToolExecutionContext => {
    return {
      sessionSource: { channel: options.channel, botId: options.store.getBotId(), chatId: options.chatId },
      runId: options.runId ?? "default-run",
      sessionId: options.executionSessionId ?? options.sessionId,
      workspaceId: options.workspaceId ?? "personal",
      actorId: options.agentId ?? options.chatId,
      backgroundJobs: backgroundJobsApi,
      assertAuthority: options.assertToolAuthority,
      awaitToolQuiescence: options.awaitToolQuiescence || toolId === "codemode" || Boolean(toolCallId?.includes("/")) || (toolCallId !== undefined && nestedToolCallIds.has(toolCallId)),
      approvalWaitTimeoutMs: options.approvalWaitTimeoutMs,
      cwd: options.cwd,
      signal,
      toolCallId,
      onUpdate,
      fs: {
        readText: async (path) => {
          const filePath = resolveToolPath(options.cwd, path, { channel: options.channel, botId: options.store.getBotId(), chatId: options.chatId });
          ensureAllowedPath(filePath);
          return fs.readFile(filePath, "utf8");
        },
        writeText: async (path, content) => {
          const filePath = resolveToolPath(options.cwd, path, { channel: options.channel, botId: options.store.getBotId(), chatId: options.chatId });
          ensureAllowedPath(filePath);
          await fs.mkdir(pathDirname(filePath), { recursive: true });
          await fs.writeFile(filePath, content, "utf8");
        },
        readBuffer: async (path) => {
          const filePath = resolveToolPath(options.cwd, path, { channel: options.channel, botId: options.store.getBotId(), chatId: options.chatId });
          ensureAllowedPath(filePath);
          return fs.readFile(filePath);
        },
        stat: async (path) => {
          const filePath = resolveToolPath(options.cwd, path, { channel: options.channel, botId: options.store.getBotId(), chatId: options.chatId });
          ensureAllowedPath(filePath);
          try {
            const info = await fs.stat(filePath, { bigint: true });
            return { version: `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}` };
          } catch {
            return undefined;
          }
        }
      },
      shell: {
        run: async (cmd, runOpts) => {
          const request = buildShellRequest(cmd, runOpts, signal);
          const result = await executionEnvironment.execute(request);
          return mapShellResult(result);
        },
        prepare: async (cmd, runOpts) => {
          const request = buildShellRequest(cmd, runOpts, signal);
          if (executionEnvironment.prepareCommand) {
            const prepared = await executionEnvironment.prepareCommand(request);
            return { execute: async () => mapShellResult(await prepared.execute()) };
          }
          return { execute: async () => mapShellResult(await executionEnvironment.execute(request)) };
        }
      },
      network: {
        fetch: async (url, init) => {
          const res = await fetch(url, init as any);
          return {
            status: res.status,
            statusText: res.statusText,
            ok: res.ok,
            headers: Object.fromEntries(res.headers.entries()),
            text: async () => res.text()
          };
        }
      },
      emit: (detailEntry) => {
        if (options.emitRunnerEvent) {
          void options.emitRunnerEvent({
            type: detailEntry.type === "tool_start" ? "tool_execution_start" : "tool_execution_end",
            toolCallId: detailEntry.toolCallId,
            toolName: detailEntry.toolName,
            displayName: detailEntry.displayName,
            label: detailEntry.summary,
            summary: detailEntry.summary,
            isError: detailEntry.isError,
            hostBashApproval: (detailEntry as any).hostBashApproval
          } as any);
        }
      },
      onSideEffectPreflight: options.onSideEffectPreflight,
      onSideEffectReceipt: options.onSideEffectReceipt,
      onApprovalRequest: options.onApprovalRequest,
      consumeDurableApproval: options.consumeDurableApproval,
      readDurableEvidence: options.readDurableEvidence,
      submitKanbanReceipt: options.submitKanbanReceipt
    };
  };

  const wrapWithToolRuntime = (originalTool: AgentTool<any>): AgentTool<any> => {
    if (!registry.get(originalTool.name)) {
      const declared = (originalTool as any).classification as
        | { risk?: any; source?: any; effect?: any; thirdPartyHint?: any }
        | undefined;
      const inferred = getRuntimeToolClassification(originalTool.name, {
        isExtensionTool: piExtensionToolNames.has(originalTool.name),
        miniApp: miniAppToolHints.get(originalTool.name)
      });
      const risk = declared?.risk ?? inferred.risk;
      const source = declared?.source ?? inferred.source;
      const effect = declared?.effect ?? inferred.effect;
      const thirdPartyHint = declared?.thirdPartyHint ?? inferred.thirdPartyHint;
      const toolDef: ToolDefinition = {
        id: originalTool.name,
        name: originalTool.label ?? originalTool.name,
        description: originalTool.description,
        inputSchema: originalTool.parameters,
        delegatesEffects: piExtensionToolNames.has(originalTool.name) || originalTool.name === "piExtensionRun",
        risk,
        source,
        effect,
        thirdPartyHint,
        handler: async (input, ctx) => {
          // toolCallId falls back to runId only for callers that predate the
          // per-call context fields; onUpdate keeps progress streaming alive.
          const res = (await originalTool.execute(ctx.toolCallId ?? ctx.runId, input, ctx.signal, ctx.onUpdate)) as any;
          return {
            ok: !res.error && !res.isError,
            content: res.content,
            error: res.error,
            metadata: res.metadata,
            details: res.details,
            usage: res.usage,
            terminate: res.terminate
          };
        }
      };
      registry.register(toolDef);
    }

    const replaySafe = isReplaySafeTool(originalTool.name, registry.get(originalTool.name)?.sideEffectClass);
    const wrapped = bindToolRuntime(originalTool, toolRuntime, buildExecutionContext);
    return replaySafe ? { ...wrapped, replay: "safe" as const } : wrapped;
  };

  const toAgentTool = (def: ToolDefinition): AgentTool<any> => {
    const bound = bindToolRuntime({
      name: def.id,
      label: def.name,
      description: def.description,
      parameters: def.inputSchema as any
    }, toolRuntime, buildExecutionContext);
    return isReplaySafeTool(def.id, def.sideEffectClass) ? { ...bound, replay: "safe" as const } : bound;
  };

  // Register built-in tool definitions in registry
  const durableEvidenceToolDef = options.readDurableEvidence
    ? getDurableEvidenceToolDefinition()
    : undefined;
  if (durableEvidenceToolDef) registry.register(durableEvidenceToolDef);

  const durableEvidenceTool = durableEvidenceToolDef
    ? toAgentTool(durableEvidenceToolDef)
    : undefined;

  const kanbanReceiptToolDef = options.submitKanbanReceipt
    ? getKanbanReceiptToolDefinition()
    : undefined;
  if (kanbanReceiptToolDef) registry.register(kanbanReceiptToolDef);
  const kanbanReceiptTool = kanbanReceiptToolDef ? toAgentTool(kanbanReceiptToolDef) : undefined;

  const readToolDef = getReadToolDefinition({
    cwd: options.cwd,
    workspaceDir: options.workspaceDir,
    hostWideAccess: policy.mode === "auto",
    channel: options.channel,
    spillDir: toolOutputDir ?? join(options.cwd, ".mom-tool-output"),
    getSettings: options.getSettings,
    getActiveModelSupportsVision: options.getActiveModelSupportsVision
  });
  registry.register(readToolDef);

  // The operator's deny list binds every tool that writes, not just `bash`.
  // Before this, `toolSandbox.filesystem.denyWrite` was configured in Settings
  // and silently did nothing to `write`/`edit` (Permission Modes PRD, slice 0).
  // Full access does not apply sandbox file restrictions — file tools obey the
  // same effective policy as commands — so no policy is handed down there;
  // restricted modes keep the sensitive-file protections.
  const filesystemPolicy = policy.sandbox
    ? {
      denyWrite: policy.sandbox.filesystem.denyWrite,
      allowWrite: policy.sandbox.filesystem.allowWrite
    }
    : undefined;

  const writeToolDef = getWriteToolDefinition({ cwd: options.cwd, workspaceDir: options.workspaceDir, chatId: options.chatId, artifactDir, outputLayout, filesystemPolicy, hostWideAccess: policy.mode === "auto" });
  registry.register(writeToolDef);

  const editToolDef = getEditToolDefinition({ cwd: options.cwd, workspaceDir: options.workspaceDir, outputLayout, filesystemPolicy, hostWideAccess: policy.mode === "auto" });
  registry.register(editToolDef);

  const bashToolDef = getBashToolDefinition({
    cwd: options.cwd,
    artifactDir,
    relocateRootArtifacts: !options.project,
    toolOutputDir,
    executionTarget: policy.executionTarget,
    hostApproval: {
      channel: options.channel,
      chatId: options.chatId,
      scopeId: options.chatId,
      sessionId: options.sessionId,
      // "一直允许" grants live on the project (when the run has one) or on this
      // bot workspace — never install-wide.
      owner: resolveHostBashOwner({
        agentId: options.agentId,
        projectId: options.project?.id,
        projectName: options.project?.name,
        botId
      }),
      runId: options.runId,
      store: options.store,
      ignoreSessionApprovalMode: options.isolateSessionHostApproval,
      unattendedDenials: options.unattendedDenials
    }
  });
  registry.register(bashToolDef);

  const getActiveTools = (): AgentTool<any>[] => {
    const rawTools = [
      ...deferredTools
        .filter((entry) => loadedDeferredToolNames.has(entry.name))
        .map((entry) => entry.tool),
      ...tools.filter((tool) => !loadedDeferredToolNames.has(tool.name)),
      ...featureTools,
      ...piExtensionTools
    ];
    const enabledTools = rawTools.filter(tool => !agentDisabledTools.has(tool.name));
    const scopedTools = options.miniAppId
      ? enabledTools.filter((tool) => tool.name.startsWith(`miniapp__${options.miniAppId}__`))
      : enabledTools;
    if (permissionMode === "plan" && !policy.readOnly) {
      const allowed = READ_ONLY_TOOL_NAMES;
      return [
        ...scopedTools.filter((tool) => allowed.has(tool.name)).map((tool) => wrapWithToolRuntime(tool)),
        // This Plan-only instance enforces scout/planner roles internally, whose
        // child toolsets are read-only, so expose it without the generic gate.
        ...scopedTools.filter((tool) => tool.name === "subagent"),
        exitPlanTool,
        wrapWithToolRuntime(codemodeTool)
      ];
    }
    return [wrapWithToolRuntime(codemodeTool), ...scopedTools.map(tool => wrapWithToolRuntime(tool)).filter(tool => !policy.readOnly || isReadOnlyTool(tool.name, registry.get(tool.name)!.effect)), ...(options.sessionPlanProgress && !policy.readOnly ? [createUpdatePlanTool(options.sessionPlanProgress)] : [])];
  };
  const rawModels = options.modelOperationDeps
    ? createPiModelOperations({ ...options.modelOperationDeps, artifactDir: outputLayout.scratchRoot, workspaceDir: options.workspaceDir, media: { store: imageTaskStore, sessionId: options.sessionId, runId: options.runId ?? "default-run", usageScope: { channel: options.channel, botId: options.store.getBotId(), agentId: options.usageAgentId ?? options.agentId, roomId: options.roomId } } })
    : undefined;
  const invokeOwned = async (tool: AgentTool<any>, id: string, args: unknown, signal: AbortSignal) => {
    if (!options.runNestedToolCall) throw new Error("Model calls require an active native execution owner.");
    nestedToolCallIds.add(id);
    try { return await options.runNestedToolCall(tool, id, args, signal); }
    finally { nestedToolCallIds.delete(id); }
  };
  const ownedModels = rawModels ? createOwnedModelOperations(rawModels, { wrap: wrapWithToolRuntime, invoke: invokeOwned }) : undefined;
  const codemodeModels = ownedModels?.models;
  const ownedStream = options.extensionModelStream ? createOwnedModelStream(options.extensionModelStream, { wrap: wrapWithToolRuntime, invoke: invokeOwned }) : undefined;
  const extensionStream = ownedStream?.stream;
  const codemodeTool = createCodemodeTool({
    getTools: runtimeCallableTools,
    artifactDir: outputLayout.scratchRoot,
    workspaceDir: options.workspaceDir,
    ...(codemodeModels ? { models: codemodeModels, modelCatalog: options.modelOperationDeps!.models } : {}),
    invoke: async (tool, id, args, signal) => {
      if (!options.runNestedToolCall) throw new Error("Codemode requires the Agent's shared tool dispatcher.");
      nestedToolCallIds.add(id);
      try { return await options.runNestedToolCall(tool, id, args, signal); }
      finally { nestedToolCallIds.delete(id); }
    }
  });
  const loadDeferredTools = (toolNames: string[]): string[] => {
    const loaded: string[] = [];
    const requested = new Set(toolNames);
    const beforeLoaded = Array.from(loadedDeferredToolNames);
    for (const entry of deferredTools) {
      if (!requested.has(entry.name) || loadedDeferredToolNames.has(entry.name)) continue;
      loadedDeferredToolNames.add(entry.name);
      loaded.push(entry.name);
    }
    momLog("runner", "deferred_tools_load", {
      chatId: options.chatId,
      requested: Array.from(requested),
      loaded,
      beforeLoaded,
      afterLoaded: Array.from(loadedDeferredToolNames),
      deferredTools: deferredTools.map((entry) => entry.name),
      activeLocalTools: getActiveTools().map((tool) => tool.name)
    });
    if (loaded.length > 0) {
      // The Runner retains execution helpers on this collection across refreshes.
      resultTools.splice(0, resultTools.length, ...getActiveTools());
      options.onLocalToolsChanged?.(resultTools);
    }
    return loaded;
  };

  const deferredEntries = [
    createDeferredToolEntry({
      name: "runtimeTask",
      description: "Create, list, inspect, update, and delete Runtime reminders and automations.",
      keywords: [
        "create",
        "list",
        "get",
        "update",
        "delete",
        "task",
        "event",
        "events",
        "schedule",
        "scheduling",
        "reminder",
        "remind",
        "recurring",
        "periodic",
        "cron",
        "timer",
        "later",
        "tomorrow"
      ],
      tool: runtimeTaskTool,
      loadDeferredTools
    }),
    createDeferredToolEntry({
      name: "followUp",
      description: "Create, inspect, snooze, or complete an authorized follow-up task (Kanban Task in follow_up mode).",
      keywords: [
        "follow",
        "followup",
        "follow_up",
        "delegate",
        "track",
        "monitor",
        "checkin",
        "snooze"
      ],
      tool: followUpRuntimeTool,
      loadDeferredTools
    }),
    createDeferredToolEntry({
      name: "switchModel",
      description: "List configured runtime model options or safely switch the active model route.",
      keywords: ["switch", "model", "models", "route", "routing", "provider", "settings"],
      tool: switchModelRuntimeTool,
      loadDeferredTools
    }),
    createDeferredToolEntry({
      name: "extensionManage",
      description: "List, inspect, install, uninstall, enable or disable third-party pi extensions (plugins). Installing requires owner approval.",
      keywords: [
        "extension",
        "extensions",
        "plugin",
        "plugins",
        "install",
        "uninstall",
        "pi",
        "npm",
        "插件",
        "扩展",
        "安装"
      ],
      tool: extensionManageRuntimeTool,
      loadDeferredTools
    }),
    createDeferredToolEntry({
      name: "miniAppManage",
      description: "Validate a Mini App scratch build, atomically install/update it, or inspect the installed receipt.",
      keywords: [
        "miniapp",
        "mini app",
        "app",
        "validate",
        "install",
        "update",
        "manifest",
        "小程序",
        "校验",
        "安装",
        "更新"
      ],
      tool: miniAppManageRuntimeTool,
      loadDeferredTools
    }),
    createDeferredToolEntry({
      name: "skillManage",
      description: "Draft, create, update, list, read, or promote reusable skills.",
      keywords: ["skill", "skills", "draft", "workflow", "promote", "create", "update", "manage"],
      tool: skillManageRuntimeTool,
      loadDeferredTools
    }),
    createDeferredToolEntry({
      name: "profileFiles",
      description: "Read, bootstrap, write, or edit bot profile markdown files with parent fallback.",
      keywords: ["profile", "profiles", "bot", "soul", "identity", "tools", "user", "file", "files", "markdown"],
      tool: profileFilesRuntimeTool,
      loadDeferredTools
    }),
    createDeferredToolEntry({
      name: "webSearch",
      description: "Search current web information with configured providers, citations, and fallback diagnostics.",
      keywords: ["web", "search", "current", "latest", "news", "docs", "source", "citations", "internet"],
      tool: webSearchRuntimeTool,
      loadDeferredTools
    }),
    createDeferredToolEntry({
      name: "webFetch",
      description: "Fetch and extract readable Markdown from a public webpage URL with network and output-size safeguards.",
      keywords: ["web", "fetch", "url", "link", "page", "website", "html", "markdown", "content", "article"],
      tool: webFetchRuntimeTool,
      loadDeferredTools
    }),
    createDeferredToolEntry({
      name: "docExtract",
      description: "Extract readable text and tables from PDF, DOCX, and XLSX workspace documents.",
      keywords: ["document", "extract", "pdf", "docx", "xlsx", "word", "excel", "invoice", "contract", "report", "paper", "attachment"],
      tool: docExtractRuntimeTool,
      loadDeferredTools
    }),
    createDeferredToolEntry({
      name: "documentExport",
      description: "Generate and re-read verify deliverable DOCX, XLSX, or PDF files; PPTX is intentionally unsupported.",
      keywords: ["document", "export", "generate", "docx", "xlsx", "pdf", "word", "excel", "report", "contract", "deliverable", "文档", "导出", "报告", "报表", "合同"],
      tool: documentExportRuntimeTool,
      loadDeferredTools
    }),
    createDeferredToolEntry({
      name: "imageGenerate",
      description: "Generate high-quality images based on text descriptions, save locally, and automatically send to chat.",
      keywords: [
        "image",
        "generate",
        "draw",
        "picture",
        "create",
        "paint",
        "illustration",
        "poster",
        "cover",
        "logo",
        "img2img"
      ],
      tool: imageGenerateRuntimeTool,
      loadDeferredTools
    }),
    createDeferredToolEntry({
      name: "videoGenerate",
      description: "Generate high-quality videos. For image-to-video, reference images must be public HTTP(S) Remote URLs only; never pass Base64/data URLs or local paths.",
      keywords: [
        "video",
        "generate",
        "animate",
        "render",
        "keyframes",
        "ti2vid"
      ],
      tool: videoGenerateRuntimeTool,
      loadDeferredTools
    }),
    createDeferredToolEntry({
      name: "ttsGenerate",
      description: "Convert text into speech audio with configured TTS providers, save locally, and automatically send to chat.",
      keywords: [
        "tts",
        "speech",
        "voice",
        "voiceover",
        "narration",
        "audio",
        "speak"
      ],
      tool: ttsGenerateRuntimeTool,
      loadDeferredTools
    }),
    // Installed Mini Apps. Deferred with no stub: the installed app set is
    // dynamic, so their schemas must not enter the prompt's stable prefix, and
    // a permissive stub would let the model call an app tool before it has seen
    // the real schema.
    ...(() => {
      let miniAppEntries: ReturnType<typeof createDeferredToolEntry>[] = [];
      try {
        miniAppEntries = buildMiniAppDeferredTools(getMiniAppHost(), {
          cwd: options.cwd,
          workspaceDir: options.workspaceDir
        })
          .filter((miniApp) => !options.miniAppId || miniApp.descriptor.appId === options.miniAppId)
          .map((miniApp) => {
          miniAppToolHints.set(miniApp.name, {
            readOnlyHint: miniApp.descriptor.readOnlyHint,
            destructiveHint: miniApp.descriptor.destructiveHint
          });
          return createDeferredToolEntry({
            name: miniApp.name,
            description: miniApp.description,
            keywords: miniApp.keywords,
            tool: miniApp.tool,
            loadDeferredTools,
            exposeStub: false
          });
        });
      } catch (error) {
        // A broken Mini App must not take down tool construction for the turn.
        momLog("runner", "miniapp_tools_unavailable", {
          chatId: options.chatId,
          error: error instanceof Error ? error.message : String(error)
        });
      }
      return miniAppEntries;
    })()
  ];
  deferredTools = deferredEntries.map((item) => item.entry).filter(entry => !agentDisabledTools.has(entry.name));
  // The Agent loop snapshots its tools before the first provider request.
  // Explicit @app invocation must therefore preload its tools now, rather
  // than relying on a later toolSearch state update.
  if (options.miniAppId) {
    for (const entry of deferredTools) {
      if (entry.name.startsWith(`miniapp__${options.miniAppId}__`)) {
        loadedDeferredToolNames.add(entry.name);
      }
    }
  }

  tools = [
    ...createMemoryTools({
      memory: options.memory,
      writesAllowed: options.memoryWritesAllowed !== false,
      scope: {
        channel: options.channel,
        externalUserId: options.chatId,
        botId,
        agentId: options.agentId,
        projectId: options.project?.id
      }
    }),
    createConversationSearchTool({
      index: getConversationSearchIndex(storagePaths.moryDbFile),
      externalDataRoot: config.dataDir,
      scope: {
        channel: options.channel,
        chatId: options.chatId,
        botId,
        projectId: options.project?.id
      }
    }),
    createSkillSearchTool({
      agentId: options.agentId,
      workspaceDir: options.workspaceDir,
      chatId: options.chatId,
      projectRoot: options.project?.rootPath,
      getSettings: options.getSettings
    }),
    createToolSearchTool({
      chatId: options.chatId,
      getDeferredTools: () => deferredTools,
      loadDeferredTools
    }),
    ...deferredEntries.flatMap((item) => item.stub ? [item.stub] : []),
    ...(durableEvidenceTool ? [durableEvidenceTool] : []),
    ...(kanbanReceiptTool ? [kanbanReceiptTool] : []),
    toAgentTool(readToolDef),
    toAgentTool(bashToolDef),
    toAgentTool(editToolDef),
    toAgentTool(writeToolDef),
    ...createFileSearchTools({ source: { channel: options.channel, botId: options.store.getBotId(), chatId: options.chatId }, cwd: options.cwd, workspaceDir: options.workspaceDir }),
    createSubagentTool({
      channel: options.channel,
      cwd: options.cwd,
      workspaceDir: options.workspaceDir,
      chatId: options.chatId,
      sessionId: options.executionSessionId ?? options.sessionId,
      store: options.store,
      artifactDir,
      getSettings: options.getSettings,
      emitRunnerEvent: options.emitRunnerEvent,
      onTrace: options.onTrace,
      runId: options.runId,
      // Delegated work follows the parent task's permissions: the child's
      // execution environment and approval outcomes come from this policy.
      executionPolicy: policy,
      unattendedDenials: options.unattendedDenials,
      allowedAgents: permissionMode === "plan" ? ["scout", "planner"] : undefined,
      excludedTools: permissionMode === "plan" ? ["bash"] : undefined
    }),
    createAttachTool({ ...options, source: { channel: options.channel, botId: options.store.getBotId(), chatId: options.chatId }, artifactDir }),
    ...(options.channel === "web" ? [createRenderUiTool()] : [])
  ].map((tool) => wrapSerializedTool(tool));

  if (options.exposeLoadMcpTool) {
    tools.splice(2, 0, wrapSerializedTool(createLoadMcpTool({
      getSettings: options.getSettings,
      getSelectedServerIds: options.getSelectedMcpServerIds,
      setSelectedServerIds: options.setSelectedMcpServerIds,
      refreshLoadedMcpTools: options.refreshLoadedMcpTools
    })));
    tools.splice(3, 0, wrapSerializedTool(createMcpInvokeTool({
      getLoadedMcpTools: options.getLoadedMcpTools
    })));
  }

  const extensionToolCatalog = () => runtimeCallableTools().map((tool) => ({
    name: tool.name,
    label: tool.label ?? tool.name,
    description: tool.description ?? "",
    parameters: tool.parameters
  }));

  const executeExtensionTool = options.runNestedToolCall
    ? async (name: string, args: unknown, signal: AbortSignal | undefined, callerId: string, onUpdate?: (event: unknown) => void): Promise<AgentToolCallOutcome> => {
      const tool = runtimeCallableTools().find((candidate) => candidate.name === name);
      const callId = `${callerId}/${name}`;
      const toolCall = { type: "toolCall" as const, id: callId, name, arguments: (args ?? {}) as any };
      if (!tool) return { toolCall, result: { content: [{ type: "text", text: `Unknown tool: ${name}` }], details: {} }, isError: true };
      nestedToolCallIds.add(callId);
      try {
        const outcome = await options.runNestedToolCall!(tool, callId, args, signal ?? new AbortController().signal, onUpdate);
        return { toolCall, result: outcome.result, isError: outcome.isError };
      } finally {
        nestedToolCallIds.delete(callId);
      }
    }
    : undefined;

  // Event and command handlers invoked during this run read their state and call
  // back through this host, keyed by run id.
  if (options.runId) {
    registerPiExtensionRunHost(options.runId, {
      runtime: options.piExtensionRuntime,
      executeTool: executeExtensionTool,
      modelOperations: codemodeModels,
      streamModel: extensionStream,
      toolCatalog: extensionToolCatalog,
      abort: options.extensionAbort,
      compact: options.extensionCompact
    });
  }

  const piHost = getPiExtensionHost();
  const piResult = createPiExtensionTools(
    piHost.getServerExtensions(options.getSettings(), botId),
    {
      cwd: options.cwd,
      ...(options.piExtensionRuntime ? { runtime: options.piExtensionRuntime } : {}),
      ...(executeExtensionTool ? { executeTool: executeExtensionTool } : {}),
      ...(codemodeModels ? { modelOperations: codemodeModels } : {}),
      ...(extensionStream ? { streamModel: extensionStream } : {}),
      ...(options.extensionAbort ? { abort: options.extensionAbort } : {}),
      ...(options.extensionCompact ? { compact: options.extensionCompact } : {}),
      toolCatalog: extensionToolCatalog,
      reservedToolNames: new Set([
        ...tools.map((tool) => tool.name),
        ...deferredTools.map((entry) => entry.name),
        ...featureTools.map((tool) => tool.name)
      ])
    }
  );
  piHost.recordToolConflicts(piResult.conflicts);
  piExtensionTools = piResult.tools.map((tool) => wrapSerializedTool(tool));
  for (const tool of piExtensionTools) piExtensionToolNames.add(tool.name);

  const nativeExtensions = piHost.getNativeExtensions(options.getSettings(), botId);
  let nativePiTool: AgentTool<any> | undefined;
  if (nativeExtensions.length > 0 && !agentDisabledTools.has("piExtensionRun")) {
    nativePiTool = createPiExtensionRunTool({ cwd: options.cwd, reservedToolNames: new Set(), sessionId: options.sessionId, runId: options.runId, botId, getSettings: options.getSettings,
      runtime: options.piExtensionRuntime, executeTool: executeExtensionTool, streamModel: extensionStream, modelOperations: codemodeModels,
      nativeModels: options.extensionNativeModels, abort: options.extensionAbort, compact: options.extensionCompact, toolCatalog: extensionToolCatalog,
      agentId: options.agentId ?? options.usageAgentId, imageOutputDir: outputLayout.scratchRoot, onFailure: options.onPiExtensionFailure });
    tools.push(nativePiTool);
  }

  const commandTools = createPiExtensionCommandTools(piHost.getServerExtensions(options.getSettings(), botId), {
    cwd: options.cwd, reservedToolNames: new Set(), runtime: options.piExtensionRuntime,
    executeTool: executeExtensionTool, modelOperations: codemodeModels, streamModel: extensionStream,
    abort: options.extensionAbort, compact: options.extensionCompact, toolCatalog: extensionToolCatalog
  });
  if (nativePiTool) for (const extension of nativeExtensions) for (const command of extension.commands ?? []) {
    const delegate = nativePiTool;
    commandTools.push({ name: `piCommand__${extension.id}__${command.name}`, label: `/${command.name}`, description: command.description ?? "Native Pi extension command",
      parameters: Type.Object({ args: Type.String() }),
      execute: (id: string, args: any, signal?: AbortSignal, onUpdate?: any) => delegate.execute(id, { prompt: `/${command.name} ${args.args}`.trim() }, signal, onUpdate)
    });
  }
  for (const tool of commandTools) piExtensionToolNames.add(tool.name);
  const nativeCommandTools = commandTools.map(wrapWithToolRuntime);
  const resultTools: MomTools = Object.assign(getActiveTools(), {
    getNativeTools: () => [...(ownedModels?.tools ?? []), ...(ownedStream ? [ownedStream.tool] : []), ...nativeCommandTools],
    wrapTool: wrapWithToolRuntime,
    loadDeferredTools,
    getChildTools: () => [readToolDef, bashToolDef, editToolDef, writeToolDef].filter(tool => !agentDisabledTools.has(tool.id)).map(toAgentTool)
  });
  return resultTools;
}
