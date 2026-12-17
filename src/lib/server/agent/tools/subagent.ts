import { createPiPreparationEffects } from "$lib/server/agent/durable/piPreparationEffects.js";
import { currentPiInvocation } from "$lib/server/agent/durable/piInvocation.js";
import type { HookStage } from "$lib/server/agent/hooks/types.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, join } from "node:path";
import type { AgentMessage, ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, Model } from "@earendil-works/pi-ai";
import {
  createPiModelRuntime,
  getPiCatalogModels as getModels
} from "$lib/server/providers/piRuntime.js";
import { resolveBuiltinProviderModel } from "$lib/server/providers/builtinCatalog.js";
import { withDefaultThinkingLevels } from "$lib/server/providers/modelThinking.js";
import {
  type ModelRuntime
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
  buildCustomProviderCompat
} from "$lib/server/providers/customThinking.js";
import { DEFAULT_THINKING_LEVEL_MAP } from "$lib/server/providers/modelThinking.js";
import { resolveModelOutputTokens } from "$lib/server/providers/modelRegistry.js";
import {
  buildAnthropicBaseUrl,
  buildOpenAIBaseUrl,
  resolveCustomProviderProtocol
} from "$lib/server/providers/customProtocol.js";
import { currentModelKey } from "$lib/server/settings/modelSwitch.js";
import { isSameModelFamily } from "$lib/server/agent/tools/modelFamily.js";
import type { CustomProviderConfig, RuntimeSettings } from "$lib/server/settings/index.js";
import { isKnownProvider } from "$lib/server/settings/index.js";
import { KNOWN_PROVIDER_LIST } from "$lib/server/settings/schema.js";
import { resolveProviderApiKey } from "$lib/server/agent/identity/auth.js";
import { momLog, momWarn } from "$lib/server/agent/common/log.js";
import type { RunBudgetSnapshot } from "$lib/server/agent/core/runtimeBudget.js";
import { parseSkillFrontmatter } from "$lib/server/agent/skills/skillFrontmatter.js";
import type { RunnerUiEvent } from "$lib/server/agent/core/types.js";
import type { HostBashApprovalPrompt } from "$lib/server/hostBash/index.js";
import type { MomRuntimeStore } from "$lib/server/agent/session/store.js";
import type { BashToolHostApprovalOptions } from "$lib/server/agent/tools/bash.js";
import { resolveEffectiveExecutionPolicy, type EffectiveExecutionPolicy } from "$lib/server/agent/permissions/resolvePermissionMode.js";
import { settleWithCooperativeTimeout } from "$lib/server/agent/core/cooperativeTimeout.js";
import {
  computerUseActivityTracker,
  extractComputerUseScreenshot,
  resolveComputerUseCall
} from "$lib/server/agent/computerUse/index.js";
import {
  isBuiltinProviderId,
  resolveExternalProviderAlias
} from "#external-subagent";
import {
  assertExternalSubagentProviderEnabled,
  getExternalSubagentProviderPath,
  isExternalSubagentProviderEnabled,
  resolveExternalSubagentConfig
} from "$lib/server/plugins/externalSubagent/config.js";
import { translatePolicyForExternalSubagent } from "$lib/server/plugins/externalSubagent/policyTranslation.js";
import { getExternalSubagentSharedRuntime } from "$lib/server/plugins/externalSubagent/tools.js";
import {
  resolveSubagentBudgetLimits,
  resolveSubagentExecutionLimits,
  shouldFallbackToNextModel,
  SubagentExecutionGuard,
  type SubagentStopKind
} from "$lib/server/agent/tools/subagentRuntime.js";

const SUBAGENT_NAMES = [
  "scout",
  "planner",
  "worker",
  "reviewer",
  "skill-drafter",
  "antigravity",
  "claude-code",
  "codex"
] as const;
type SubagentName = (typeof SUBAGENT_NAMES)[number];
const SUBAGENT_MODEL_LEVELS = ["haiku", "sonnet", "opus", "thinking"] as const;
type SubagentModelLevel = (typeof SUBAGENT_MODEL_LEVELS)[number];

const taskItemSchema = Type.Object({
  agent: Type.String(),
  task: Type.String(),
  goal: Type.Optional(Type.String({ description: "One-line objective for this delegated task." })),
  knownSources: Type.Optional(Type.Array(Type.String(), {
    maxItems: 32,
    description: "Sources or paths the parent already gathered. The child must reuse these instead of re-fetching them."
  })),
  missingInfo: Type.Optional(Type.Array(Type.String(), {
    maxItems: 32,
    description: "Information the parent has not gathered. The child reads only this, not material already supplied."
  })),
  constraints: Type.Optional(Type.Array(Type.String(), {
    maxItems: 32,
    description: "Verified constraints (required format, allowed paths/tools, confirmed decisions) so the child does not rediscover them."
  })),
  deliverables: Type.Optional(Type.Array(Type.String(), { maxItems: 32, description: "Concrete outputs the child must produce." })),
  acceptance: Type.Optional(Type.Array(Type.String(), { maxItems: 32, description: "Completion criteria; the child stops when these are met." })),
  scope: Type.Optional(Type.String({ description: "What is in and out of scope for this task." }))
});

const subagentSchema = Type.Object({
  ...taskItemSchema.properties,
  agent: Type.Optional(Type.String()),
  task: Type.Optional(Type.String()),
  tasks: Type.Optional(Type.Array(taskItemSchema, { maxItems: 16 })),
  chain: Type.Optional(Type.Array(taskItemSchema, { maxItems: 16 })),
  maxConcurrency: Type.Optional(Type.Number({ minimum: 1, maximum: 4 }))
});

type SingleTaskInput = {
  agent: string;
  task: string;
  goal?: string;
  knownSources?: string[];
  missingInfo?: string[];
  constraints?: string[];
  deliverables?: string[];
  acceptance?: string[];
  scope?: string;
};

type SubagentInput = Partial<SingleTaskInput> & {
  tasks?: SingleTaskInput[];
  chain?: SingleTaskInput[];
  maxConcurrency?: number;
};

interface UsageStats {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  total: number;
  cost: number;
  turns: number;
}

export interface SubagentRunResult {
  agent: SubagentName;
  task: string;
  output: string;
  stopReason: string;
  /**
   * The persisted approval request a `waiting_for_approval` result is parked
   * on (issue #48: the wait must be attributable to a real request).
   */
  suspensionRequestId?: string;
  errorMessage?: string;
  usage: UsageStats;
  model?: string;
  budget?: RunBudgetSnapshot;
  runtimeStopKind?: SubagentStopKind;
  durationMs?: number;
  sessionId?: string;
  /**
   * Only set for roles that require independence (the reviewer). Records
   * whether the model that actually ran was outside the parent run's lineage,
   * so a degraded review is never silently presented as an independent one.
   */
  reviewIndependence?: "independent" | "same-family";
}

interface SubagentToolDetails {
  mode: "single" | "parallel" | "chain";
  results: SubagentRunResult[];
}

export interface SubagentDefinition {
  name: SubagentName;
  description: string;
  tools?: string[];
  modelHint?: string;
  modelLevel?: SubagentModelLevel;
  /** Declares that this role must not run on the parent run's model lineage. */
  independentReview?: boolean;
  systemPrompt: string;
}

export interface BuiltInSubagentInfo {
  name: SubagentName;
  description: string;
  tools: string[];
  modelHint?: string;
  modelLevel?: SubagentModelLevel;
  independentReview?: boolean;
}

const RUNTIME_PROMPT_APPEND = [
  "You are a delegated subagent running inside Molibot.",
  "- Another agent will consume your result. Do not address the end user directly.",
  "- Focus only on the delegated task and ignore unrelated work.",
  "- Reuse the parent's supplied paths, source and verified constraints. Read missing information once, continue only unread ranges after truncation, and avoid scanning unrelated examples when the requested format is already specified. Batch independent local checks and include all required tool fields.",
  "- Stay inside the current workspace and avoid touching unrelated files.",
  "- If blocked, state the concrete blocker and the safest next step."
].join("\n");

const REVIEW_BASH_ALLOWLIST = [
  /^git\s+diff(?:\s|$)/,
  /^git\s+show(?:\s|$)/,
  /^git\s+log(?:\s|$)/,
  /^rg(?:\s|$)/,
  /^grep(?:\s|$)/,
  /^find(?:\s|$)/,
  /^ls(?:\s|$)/,
  /^pwd(?:\s|$)/,
  /^date(?:\s|$)/,
  /^cat(?:\s|$)/,
  /^head(?:\s|$)/,
  /^tail(?:\s|$)/,
  /^wc(?:\s|$)/,
  /^sed\s+-n(?:\s|$)/,
  /^stat(?:\s|$)/
];

const MODEL_REASONING_HINTS: Partial<Record<SubagentName, ThinkingLevel>> = {
  scout: "low",
  planner: "medium",
  worker: "medium",
  reviewer: "medium",
  "skill-drafter": "low"
};

let cachedRegistry: Map<SubagentName, SubagentDefinition> | null = null;

function previewTask(text: string, max = 160): string {
  const normalized = String(text ?? "").replace(/\s+/g, " ").trim();
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max - 1)}…`;
}

export function normalizeSubagentStopReason(
  stopReason: string | undefined
): "stop" | "aborted" | "error" | "waiting_for_approval" {
  return stopReason === "stop" ||
    stopReason === "aborted" ||
    stopReason === "error" ||
    stopReason === "waiting_for_approval"
    ? stopReason
    : "error";
}

export function summarizeSubagentStopReason(
  results: Array<{ stopReason?: string }>
): "stop" | "aborted" | "error" | "waiting_for_approval" {
  if (results.some((result) => result.stopReason === "error")) return "error";
  if (results.some((result) => result.stopReason === "waiting_for_approval")) {
    return "waiting_for_approval";
  }
  if (results.some((result) => result.stopReason === "aborted")) return "aborted";
  return "stop";
}

function taskListKey(tasks: SingleTaskInput[]): string {
  return JSON.stringify(tasks.map((item) => [String(item.agent ?? "").trim(), String(item.task ?? "").trim()]));
}

/**
 * Decide whether redundant mode fields describe the *same* work.
 *
 * Models routinely restate one task in two shapes at once — `{agent, task}`
 * plus a one-element `{tasks}` holding that identical pair. Rejecting that is
 * a pure loss: the request is unambiguous, and the rejection costs a tool
 * failure (two, when the model emitted the call twice in parallel), which is
 * how a run reaches the failure budget and dies.
 *
 * Genuine ambiguity is still refused: `{tasks}` and `{chain}` carrying more
 * than one task differ in execution order even when the lists match, and any
 * disagreement between lists means we would have to guess.
 */
function reconcileRedundantModes(
  present: Array<{ mode: "single" | "parallel" | "chain"; tasks: SingleTaskInput[] }>
): { mode: "single" | "parallel" | "chain"; tasks: SingleTaskInput[] } | null {
  const keys = new Set(present.map((entry) => taskListKey(entry.tasks)));
  if (keys.size !== 1) return null;
  const multiTask = present.some((entry) => entry.tasks.length > 1);
  const hasParallel = present.some((entry) => entry.mode === "parallel");
  const hasChain = present.some((entry) => entry.mode === "chain");
  // Same list, but "run these concurrently" and "run these in order" are not
  // the same instruction once there is more than one task.
  if (multiTask && hasParallel && hasChain) return null;
  // Identical lists: keep the most explicit shape the caller supplied.
  return present.find((entry) => entry.mode === "chain")
    ?? present.find((entry) => entry.mode === "parallel")
    ?? present[0]!;
}

function normalizeTaskItem(item: SingleTaskInput): SingleTaskInput {
  const rawAgent = String(item.agent ?? "").trim();
  const normalized: SingleTaskInput = {
    agent: resolveExternalProviderAlias(rawAgent) ?? rawAgent,
    task: String(item.task ?? "").trim()
  };
  const list = (values: unknown): string[] | undefined => {
    if (!Array.isArray(values)) return undefined;
    const items = values.map((value) => String(value ?? "").trim()).filter(Boolean);
    return items.length ? items : undefined;
  };
  const goal = String(item.goal ?? "").trim();
  if (goal) normalized.goal = goal;
  const scope = String(item.scope ?? "").trim();
  if (scope) normalized.scope = scope;
  const knownSources = list(item.knownSources);
  if (knownSources) normalized.knownSources = knownSources;
  const missingInfo = list(item.missingInfo);
  if (missingInfo) normalized.missingInfo = missingInfo;
  const constraints = list(item.constraints);
  if (constraints) normalized.constraints = constraints;
  const deliverables = list(item.deliverables);
  if (deliverables) normalized.deliverables = deliverables;
  const acceptance = list(item.acceptance);
  if (acceptance) normalized.acceptance = acceptance;
  return normalized;
}

/**
 * Render the parent's structured task contract into the child's prompt.
 *
 * The child gets a compact, complete handoff — objective, what is already
 * known, what is missing, verified constraints, deliverables and completion
 * criteria — instead of being asked to rediscover all of it. Only the fields
 * the parent supplied are emitted; a task with no brief renders unchanged, so
 * handoff context never becomes an unrelated parent-history dump.
 */
export function renderDelegationBrief(item: SingleTaskInput, task: string): string {
  const rows: string[] = [];
  const line = (label: string, value: string | undefined): void => {
    const text = String(value ?? "").trim();
    if (text) rows.push(`- ${label}: ${text}`);
  };
  const section = (label: string, values: string[] | undefined): void => {
    const items = (values ?? []).map((value) => String(value ?? "").trim()).filter(Boolean);
    if (items.length === 0) return;
    rows.push(`- ${label}:`);
    for (const value of items) rows.push(`  - ${value}`);
  };
  line("Goal", item.goal);
  section("Known sources (already gathered — reuse these; do not re-fetch)", item.knownSources);
  section("Missing information to gather (read only this)", item.missingInfo);
  section("Verified constraints", item.constraints);
  section("Deliverables", item.deliverables);
  section("Acceptance criteria", item.acceptance);
  line("Scope", item.scope);

  if (rows.length === 0) return task;
  return ["## Delegation brief", ...rows, "", "## Task", task].join("\n");
}

export function parseSubagentMode(
  input: SubagentInput,
  limits: { maxTasks: number; maxConcurrency: number }
): {
  mode: "single" | "parallel" | "chain";
  tasks: SingleTaskInput[];
  maxConcurrency: number;
} {
  let hasSingle = Boolean(input.agent?.trim() && input.task?.trim());
  let hasParallel = Array.isArray(input.tasks) && input.tasks.length > 0;
  let hasChain = Array.isArray(input.chain) && input.chain.length > 0;
  const modeCount = [hasSingle, hasParallel, hasChain].filter(Boolean).length;

  if (modeCount === 0) {
    throw new Error("Provide exactly one subagent mode: {agent, task}, {tasks}, or {chain}.");
  }

  if (modeCount > 1) {
    const present: Array<{ mode: "single" | "parallel" | "chain"; tasks: SingleTaskInput[] }> = [];
    if (hasSingle) present.push({ mode: "single", tasks: [normalizeTaskItem({ ...input, agent: input.agent!, task: input.task! })] });
    if (hasParallel) present.push({ mode: "parallel", tasks: input.tasks! as SingleTaskInput[] });
    if (hasChain) present.push({ mode: "chain", tasks: input.chain! as SingleTaskInput[] });

    const reconciled = reconcileRedundantModes(present);
    if (!reconciled) {
      const supplied = present.map((entry) => entry.mode).join(", ");
      throw new Error(
        `Conflicting subagent modes supplied (${supplied}). Provide exactly one of {agent, task}, {tasks}, or {chain} — ` +
        "they described different work, so the request is ambiguous."
      );
    }
    hasSingle = reconciled.mode === "single";
    hasParallel = reconciled.mode === "parallel";
    hasChain = reconciled.mode === "chain";
  }

  const requestedTasks = hasSingle ? 1 : hasParallel ? input.tasks!.length : input.chain!.length;
  if (requestedTasks > limits.maxTasks) {
    throw new Error(
      `Subagent task limit exceeded: requested ${requestedTasks}, configured maximum ${limits.maxTasks}.`
    );
  }

  if (hasSingle) {
    return {
      mode: "single",
      tasks: [normalizeTaskItem({ ...input, agent: input.agent!, task: input.task! })],
      maxConcurrency: 1
    };
  }

  if (hasParallel) {
    return {
      mode: "parallel",
      tasks: input.tasks!.map(normalizeTaskItem),
      maxConcurrency: Math.max(
        1,
        Math.min(limits.maxConcurrency, Math.floor(input.maxConcurrency ?? limits.maxConcurrency))
      )
    };
  }

  return {
    mode: "chain",
    tasks: input.chain!.map(normalizeTaskItem),
    maxConcurrency: 1
  };
}

function extractBody(content: string): string {
  return content.replace(/^---\s*\r?\n[\s\S]*?\r?\n---\s*(?:\r?\n|$)/, "").trim();
}

function readSubagentSource(name: SubagentName): string {
  const bundledPath = new URL(`./subagent-agents/${name}.md`, import.meta.url);
  try {
    return readFileSync(bundledPath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err;
  }
  return readFileSync(join(process.cwd(), "src/lib/server/agent/tools/subagent-agents", `${name}.md`), "utf8");
}

function loadSubagentRegistry(): Map<SubagentName, SubagentDefinition> {
  if (cachedRegistry) return cachedRegistry;

  const next = new Map<SubagentName, SubagentDefinition>();
  for (const name of SUBAGENT_NAMES) {
    const raw = readSubagentSource(name);
    const frontmatter = parseSkillFrontmatter(raw);
    if (!frontmatter) {
      throw new Error(`Missing frontmatter for subagent '${name}'.`);
    }
    next.set(name, {
      name,
      description: String(frontmatter.description ?? "").trim(),
      tools: String(frontmatter.tools ?? "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      modelHint: String(frontmatter.model ?? "").trim() || undefined,
      modelLevel: parseSubagentModelLevel(frontmatter.model),
      independentReview: String(frontmatter.independent_review ?? "").trim().toLowerCase() === "true",
      systemPrompt: extractBody(raw)
    });
  }

  cachedRegistry = next;
  return next;
}

export function listBuiltInSubagents(): BuiltInSubagentInfo[] {
  return Array.from(loadSubagentRegistry().values()).map((agent) => ({
    name: agent.name,
    description: agent.description,
    tools: agent.tools ?? [],
    modelHint: agent.modelHint,
    modelLevel: agent.modelLevel,
    independentReview: agent.independentReview
  }));
}

function getSubagentDefinition(agent: string): SubagentDefinition {
  const registry = loadSubagentRegistry();
  const normalized = String(agent ?? "").trim().toLowerCase() as SubagentName;
  const found = registry.get(normalized);
  if (!found) {
    throw new Error(`Unknown subagent '${agent}'. Available: ${SUBAGENT_NAMES.join(", ")}.`);
  }
  return found;
}

function parseModelKey(key: string): { mode: "pi" | "custom"; provider: string; model: string } | null {
  const raw = String(key ?? "").trim();
  if (!raw) return null;
  const [mode, provider, ...rest] = raw.split("|");
  if ((mode !== "pi" && mode !== "custom") || !provider || rest.length === 0) return null;
  const model = rest.join("|").trim();
  if (!model) return null;
  return { mode, provider: provider.trim(), model };
}

function parseSubagentModelLevel(value: unknown): SubagentModelLevel | undefined {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "haiku" || normalized.includes("haiku")) return "haiku";
  if (normalized === "sonnet" || normalized.includes("sonnet")) return "sonnet";
  if (normalized === "opus" || normalized.includes("opus")) return "opus";
  if (normalized === "thinking" || normalized.includes("thinking")) return "thinking";
  return undefined;
}

function subagentModelLevelKey(settings: RuntimeSettings, level: SubagentModelLevel | undefined): string {
  if (level === "haiku") return settings.modelRouting.subagentHaikuModelKey;
  if (level === "sonnet") return settings.modelRouting.subagentSonnetModelKey;
  if (level === "opus") return settings.modelRouting.subagentOpusModelKey;
  if (level === "thinking") return settings.modelRouting.subagentThinkingModelKey;
  return "";
}

export function resolveSubagentModelHint(
  modelHint: string | undefined,
  settings: RuntimeSettings
): { mode: "pi" | "custom"; provider: string; model: string } | null {
  const normalized = String(modelHint ?? "").trim();
  if (!normalized) return null;

  const explicit = parseModelKey(normalized);
  if (explicit) {
    return explicit;
  }

  const customMatches = settings.customProviders
    .filter((provider) => provider.enabled !== false)
    .flatMap((provider) =>
      provider.models
        .filter((row) => row.id === normalized)
        .map(() => ({ mode: "custom" as const, provider: provider.id, model: normalized }))
    );
  if (customMatches.length === 1) {
    return customMatches[0] ?? null;
  }

  const builtInMatches = KNOWN_PROVIDER_LIST.flatMap((provider) =>
    getModels(provider)
      .filter((row) => row.id === normalized)
      .map(() => ({ mode: "pi" as const, provider, model: normalized }))
  );
  if (builtInMatches.length === 1) {
    return builtInMatches[0] ?? null;
  }
  if (builtInMatches.length > 1) {
    const preferred = builtInMatches.find((row) => row.provider === settings.piModelProvider);
    return preferred ?? builtInMatches[0] ?? null;
  }

  return null;
}

export function isSafeReadOnlySubagentCommand(command: string): boolean {
  const normalized = String(command ?? "").trim();
  if (!normalized) return false;
  if (hasShellControlOperator(normalized)) return false;
  return REVIEW_BASH_ALLOWLIST.some((pattern) => pattern.test(normalized));
}

function hasShellControlOperator(command: string): boolean {
  let quote: "'" | "\"" | "`" | null = null;

  for (let index = 0; index < command.length; index += 1) {
    const current = command[index];
    const next = command[index + 1];

    if (quote) {
      if (current === "\\" && quote !== "'") {
        index += 1;
        continue;
      }
      if (current === quote) {
        quote = null;
      }
      continue;
    }

    if (current === "'" || current === "\"" || current === "`") {
      quote = current;
      continue;
    }

    if (current === ";") return true;
    if (current === "|") return true;
    if (current === "&") return true;
    if (current === ">" || current === "<") return true;
    if (current === "$" && next === "(") return true;
  }

  return false;
}

async function buildModelFromRoute(
  settings: RuntimeSettings,
  route: SubagentModelRoute,
  modelRuntime: ModelRuntime
): Promise<Model<any> | null> {
  if (route.mode === "pi" || isKnownProvider(route.provider)) {
    const providerId = route.provider;
    const configured = settings.customProviders.find((provider) => provider.id === providerId);
    const found = resolveBuiltinProviderModel(providerId, route.model, {
      configured: configured?.models.find((row) => row.id === route.model) ?? null,
      maxOutputTokens: settings.maxOutputTokens
    });
    if (found) {
      const apiKey = configured?.apiKey?.trim();
      if (apiKey) {
        await modelRuntime.setRuntimeApiKey(providerId, apiKey);
      }
      return found;
    }
  }

  const customProvider = settings.customProviders.find((provider) => provider.id === route.provider);
  if (customProvider && customProvider.enabled !== false && customProvider.baseUrl.trim() && route.model) {
    const apiKey = await resolveProviderApiKey(customProvider.id, () => customProvider.apiKey.trim());
    const configuredModel = customProvider.models.find((row) => row.id === route.model);
    const protocol = resolveCustomProviderProtocol(customProvider.protocol);
    const model: Model<any> = {
      id: route.model,
      name: customProvider.name || route.model,
      api: protocol === "anthropic" ? "anthropic-messages" : "openai-completions",
      provider: customProvider.id,
      baseUrl: protocol === "anthropic"
        ? buildAnthropicBaseUrl(customProvider.baseUrl, customProvider.path)
        : buildOpenAIBaseUrl(customProvider.baseUrl, customProvider.path),
      reasoning: true,
      thinkingLevelMap: DEFAULT_THINKING_LEVEL_MAP,
      input: configuredModel?.tags?.includes("vision") ? ["text", "image"] : ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: configuredModel?.contextWindow || 200000,
      maxTokens: resolveModelOutputTokens(route.model, settings.maxOutputTokens),
      compat: protocol === "anthropic"
        ? undefined
        : buildSubagentCustomCompat(customProvider, configuredModel)
    };
    modelRuntime.registerProvider(customProvider.id, {
      name: customProvider.name || customProvider.id,
      baseUrl: model.baseUrl,
      api: model.api,
      models: [{
        id: model.id,
        name: model.name,
        api: model.api,
        baseUrl: model.baseUrl,
        reasoning: model.reasoning,
        thinkingLevelMap: model.thinkingLevelMap,
        input: model.input,
        cost: model.cost,
        contextWindow: model.contextWindow,
        maxTokens: model.maxTokens,
        compat: model.compat
      }]
    });
    if (apiKey) {
      await modelRuntime.setRuntimeApiKey(customProvider.id, apiKey);
    }
    return modelRuntime.getModel(customProvider.id, model.id) ?? model;
  }

  return null;
}

export function buildSubagentCustomCompat(
  provider: Pick<CustomProviderConfig, "thinkingFormat">,
  configuredModel?: CustomProviderConfig["models"][number]
): Model<"openai-completions">["compat"] {
  return {
    ...buildCustomProviderCompat(provider),
    supportsDeveloperRole: configuredModel?.supportedRoles?.includes("developer") === true
  };
}

async function buildSubagentFallbackModel(
  settings: RuntimeSettings,
  modelRuntime: ModelRuntime
): Promise<Model<any> | null> {
  const fallbackProvider = settings.piModelProvider;
  const configured = settings.customProviders.find((provider) => provider.id === fallbackProvider);
  const fallbackModel = resolveBuiltinProviderModel(fallbackProvider, settings.piModelName, {
    configured: configured?.models.find((row) => row.id === settings.piModelName) ?? null,
    maxOutputTokens: settings.maxOutputTokens
  }) ?? (getModels(fallbackProvider)[0] ? withDefaultThinkingLevels(getModels(fallbackProvider)[0]) : null);
  if (!fallbackModel) return null;
  const apiKey = configured?.apiKey?.trim();
  if (apiKey) {
    await modelRuntime.setRuntimeApiKey(fallbackProvider, apiKey);
  }
  return fallbackModel;
}

/**
 * Resolve the ordered list of usable subagent models from the candidate routes,
 * de-duplicated by provider+id, with the host pi model appended as the ultimate
 * fallback. A shared ModelRuntime carries each model's runtime key so a
 * later candidate can be tried without rebuilding auth.
 */
async function resolveSubagentModelCandidates(
  settings: RuntimeSettings,
  modelHint?: string,
  options?: { independentReview?: boolean }
): Promise<{ models: Model<any>[]; modelRuntime: ModelRuntime }> {
  const modelRuntime = await createPiModelRuntime();
  const models: Model<any>[] = [];
  const seen = new Set<string>();
  const pushModel = (model: Model<any> | null): void => {
    if (!model) return;
    const key = `${model.provider}|${model.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    models.push(model);
  };

  for (const route of buildSubagentModelCandidates(settings, modelHint, options)) {
    pushModel(await buildModelFromRoute(settings, route, modelRuntime));
  }
  pushModel(await buildSubagentFallbackModel(settings, modelRuntime));

  if (models.length === 0) {
    throw new Error(`No subagent model available for provider '${settings.piModelProvider}'.`);
  }
  return { models, modelRuntime };
}

type SubagentModelRoute = { mode: "pi" | "custom"; provider: string; model: string };

/**
 * Build the ordered, de-duplicated list of model routes a subagent may use.
 * The first entry matches {@link resolveSubagentModelRoute} (backward
 * compatible); later entries are fallbacks so a failed primary model call can
 * recover instead of aborting the whole delegated task. The main text route is
 * always appended last as a final safety net.
 */
export function buildSubagentModelCandidates(
  settings: RuntimeSettings,
  modelHint?: string,
  options?: { independentReview?: boolean }
): SubagentModelRoute[] {
  const level = parseSubagentModelLevel(modelHint);
  const ordered: Array<SubagentModelRoute | null> = [
    parseModelKey(subagentModelLevelKey(settings, level)),
    parseModelKey(settings.modelRouting.subagentModelKey),
    level ? null : resolveSubagentModelHint(modelHint, settings),
    parseModelKey(currentModelKey(settings, "text"))
  ];

  const seen = new Set<string>();
  const candidates: SubagentModelRoute[] = [];
  for (const route of ordered) {
    if (!route) continue;
    const key = `${route.mode}|${route.provider}|${route.model}`;
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(route);
  }

  if (!options?.independentReview) return candidates;
  // Reviewing your own work with your own model reproduces your own blind
  // spots, so a reviewer tries every independent lineage first. Same-family
  // routes are demoted rather than removed: a same-model review is still
  // worth more than no review, and the caller discloses the difference.
  const independent = candidates.filter((route) => isIndependentReviewRoute(settings, route));
  if (independent.length === 0) return candidates;
  return [...independent, ...candidates.filter((route) => !independent.includes(route))];
}

/**
 * Whether a route's model lineage differs from the parent run's text model —
 * the concrete meaning of "independent" for the reviewer subagent.
 */
export function isIndependentReviewRoute(
  settings: RuntimeSettings,
  route: { provider: string; model: string }
): boolean {
  const parent = parseModelKey(currentModelKey(settings, "text"));
  if (!parent) return true;
  return !isSameModelFamily(parent, route);
}

export function resolveSubagentModelRoute(
  settings: RuntimeSettings,
  modelHint?: string,
  options?: { independentReview?: boolean }
): SubagentModelRoute | null {
  return buildSubagentModelCandidates(settings, modelHint, options)[0] ?? null;
}

function buildUsage(messages: AgentMessage[]): UsageStats {
  const usage: UsageStats = {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    total: 0,
    cost: 0,
    turns: 0
  };

  for (const message of messages) {
    if (message.role !== "assistant") continue;
    const assistant = message as AssistantMessage;
    usage.turns += 1;
    if (!assistant.usage) continue;
    usage.input += assistant.usage.input ?? 0;
    usage.output += assistant.usage.output ?? 0;
    usage.cacheRead += assistant.usage.cacheRead ?? 0;
    usage.cacheWrite += assistant.usage.cacheWrite ?? 0;
    usage.total += assistant.usage.totalTokens ?? 0;
    usage.cost += assistant.usage.cost?.total ?? 0;
  }

  return usage;
}

function getLastAssistant(messages: AgentMessage[]): AssistantMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role === "assistant") {
      return message as AssistantMessage;
    }
  }
  return null;
}

function getAssistantText(message: AssistantMessage | null): string {
  if (!message) return "";
  return message.content
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("")
    .trim();
}

export function summarizeSubagentResultsForParent(mode: "single" | "parallel" | "chain", results: SubagentRunResult[]): string {
  if (results.length === 0) return "Subagent finished with no output.";

  const compressOutput = (text: string): string => {
    const body = text || "(no text output)";
    const max = 6000;
    if (body.length <= max) return body;
    const head = body.slice(0, 4000).trimEnd();
    const tail = body.slice(-1500).trimStart();
    return [
      head,
      "",
      `[... subagent output compressed for parent context; omitted ${body.length - head.length - tail.length} characters ...]`,
      "",
      tail
    ].join("\n");
  };

  // A reviewer that fell back to the author's own model family still produced a
  // useful review, but not an independent one. The parent has to see that
  // caveat next to the findings to weigh them correctly.
  const withCaveat = (result: SubagentRunResult, body: string): string => {
    if (result.reviewIndependence !== "same-family") return body;
    const model = result.model ? ` (\`${result.model}\`)` : "";
    return [
      `> Independence caveat: no model outside this run's own family was available, so this review ran on the same model family${model}. Treat shared blind spots as unchecked.`,
      "",
      body
    ].join("\n");
  };

  const describe = (result: SubagentRunResult): string => {
    const body = compressOutput(result.output);
    if (result.stopReason === "stop") return body;
    return [
      `Task: ${result.task}`,
      `Status: ${result.stopReason}; not completed.`,
      `Stop reason: ${result.errorMessage ?? result.runtimeStopKind ?? result.stopReason}`,
      `Child session: ${result.sessionId ?? "unavailable"}`,
      "Progress and last execution evidence:", body,
      "Parent agent: continue within the remaining authorized budget when feasible. Always provide a final status explaining what completed, where execution stopped, why it stopped, and what remains unfinished. A child stopping is not task completion. Inspect existing effects before retrying; do not repeat completed writes."
    ].join("\n\n");
  };

  if (mode === "single") {
    const [result] = results;
    if (!result) return "Subagent finished with no output.";
    return withCaveat(result, describe(result));
  }

  return results
    .map((result, index) => {
      const body = withCaveat(result, describe(result));
      return `## ${index + 1}. ${result.agent}\n\n${body}`;
    })
    .join("\n\n");
}

function buildStatusText(mode: "single" | "parallel" | "chain", completed: number, total: number): string {
  if (mode === "single") return "Subagent running...";
  return `Subagents running: ${completed}/${total} completed.`;
}

interface RunSingleSubagentOptions {
  cwd: string;
  workspaceDir: string;
  chatId: string;
  settings: RuntimeSettings;
  artifactDir?: string;
  hostApproval?: BashToolHostApprovalOptions;
  /** The parent attempt's effective execution policy; child work inherits it. */
  executionPolicy?: EffectiveExecutionPolicy;
  emitRunnerEvent?: (event: RunnerUiEvent) => Promise<void>;
  onTrace?: (stage: HookStage, payload: Record<string, unknown>) => void;
  signal?: AbortSignal;
  subagentSessionId?: string;
  parentRunId?: string;
  delegationId?: string;
  subagentTaskId?: string;
}

export function buildSubagentPiSettings(settings: RuntimeSettings): {
  compaction: { enabled: boolean; reserveTokens: number; keepRecentTokens: number };
} {
  return {
    compaction: {
      enabled: settings.subagentRuntime.compactionEnabled,
      reserveTokens: settings.compaction.reserveTokens,
      keepRecentTokens: settings.compaction.keepRecentTokens
    }
  };
}

interface SubagentAttemptRuntime {
  model: Model<any>;
  models: readonly Model<any>[];
  guard: SubagentExecutionGuard;
  startedAt: number;
}

function buildStoppedChildEvidence(messages: AgentMessage[]): string {
  return messages.slice(-8).map(message => {
    if (message.role === "toolResult") return `${message.toolName} (${message.isError ? "failed" : "succeeded"}): ${extractTextFromToolResult(message)}`;
    if (message.role === "assistant") return getAssistantText(message);
    return "";
  }).filter(Boolean).join("\n").slice(-6000) || "No completed work was reported; inspect the child session before resuming.";
}

/**
 * Run the delegated task once against a single resolved model. The execution
 * guard and start time are injected so a fallback retry shares the same budget
 * and overall deadline across model candidates.
 */
async function runSubagentOnce(
  agent: SubagentDefinition,
  task: string,
  options: RunSingleSubagentOptions,
  runtime: SubagentAttemptRuntime
): Promise<SubagentRunResult> {
  const { model, models, guard, startedAt } = runtime;
  const logContext = {
    runId: options.parentRunId,
    delegationId: options.delegationId,
    subagentTaskId: options.subagentTaskId,
    subagentSessionId: options.subagentSessionId
  };
  momLog("runner", "subagent_model_resolved", {
    ...logContext,
    chatId: options.chatId,
    agent: agent.name,
    modelId: model.id,
    provider: model.provider,
    api: model.api
  });

  const artifactPrompt = options.artifactDir
    ? [
      `Default generated artifact directory: ${options.artifactDir}`,
      "- Put ordinary generated files in that directory, relative to the scratch working directory.",
      "- Plain file names passed to write and new root-level bash artifacts are automatically routed there.",
      "- Report output paths using the routed relative path so the parent agent can read them."
    ].join("\n")
    : "";
  const invocation = currentPiInvocation();
  if (!invocation) throw new Error("Internal subagents require a native execution owner.");
  const session = await invocation.child({
    key: options.subagentTaskId ?? agent.name,
    model, allowedModels: models, thinkingLevel: MODEL_REASONING_HINTS[agent.name],
    instructions: [RUNTIME_PROMPT_APPEND, artifactPrompt, agent.systemPrompt].filter(Boolean).join("\n\n"),
    tools: agent.tools?.length ? agent.tools : ["read", "bash", "edit", "write"],
    readOnlyShell: agent.name !== "worker", deadlineMs: guard.remainingMs()
  });

  const sessionUsage = (): UsageStats => {
    const usage = session.state.usage;
    return usage ? { input: usage.input, output: usage.output, cacheRead: usage.cacheRead, cacheWrite: usage.cacheWrite,
      total: usage.totalTokens, cost: usage.cost.total, turns: session.state.budget?.modelTurns ?? buildUsage(session.state.messages).turns } : buildUsage(session.state.messages);
  };

  momLog("runner", "subagent_session_created", {
    chatId: options.chatId,
    agent: agent.name,
    modelId: model.id
  });

  const onAbort = () => {
    void session.abort();
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  let hostBashApproval: HostBashApprovalPrompt | undefined;
  let subagentToolCallCount = 0;
  let subagentLlmCallCount = 0;
  const subagentComputerUseRunId = `subagent:${randomUUID()}`;
  const subagentComputerUseCalls = new Map<string, string>();
  const resolveSubagentToolKey = (event: { toolCallId?: unknown }, fallbackId: string): string =>
    typeof event.toolCallId === "string" && event.toolCallId.trim() ? event.toolCallId : fallbackId;
  const unsubscribe = session.subscribe((event: any) => {
    const deadline = guard.checkDeadline();
    const evaluation = { abort: !deadline.ok, reason: deadline.reason };
    if (evaluation.abort) {
      momWarn("runner", "subagent_budget_abort", {
        ...logContext,
        chatId: options.chatId,
        agent: agent.name,
        stopKind: guard.getStopReason()?.kind,
        reason: evaluation.reason,
        budget: guard.snapshot()
      });
      void session.abort();
    }

    if (event.type === "message_start" && event.message?.role === "assistant") {
      subagentLlmCallCount += 1;
      momLog("runner", "subagent_llm_call_start", {
        ...logContext,
        chatId: options.chatId,
        agent: agent.name,
        callIndex: subagentLlmCallCount,
        modelCallId: `${options.subagentTaskId ?? options.subagentSessionId ?? agent.name}:llm:${subagentLlmCallCount}`
      });
      return;
    }

    if (event.type === "message_end" && event.message?.role === "assistant") {
      const msg = event.message as { stopReason?: string; usage?: { input?: number; output?: number; totalTokens?: number } };
      momLog("runner", "subagent_llm_call_end", {
        ...logContext,
        chatId: options.chatId,
        agent: agent.name,
        callIndex: subagentLlmCallCount,
        stopReason: msg.stopReason,
        usageTotal: msg.usage?.totalTokens,
        modelCallId: `${options.subagentTaskId ?? options.subagentSessionId ?? agent.name}:llm:${subagentLlmCallCount}`
      });
      return;
    }

    if (event.type === "tool_execution_start") {
      subagentToolCallCount += 1;
      const syntheticId = `${options.subagentTaskId ?? options.subagentSessionId ?? agent.name}:tool:${subagentToolCallCount}`;
      const computerUse = resolveComputerUseCall(String(event.toolName ?? ""), event.args);
      if (computerUse) {
        const key = resolveSubagentToolKey(event, syntheticId);
        const trackedId = `${subagentComputerUseRunId}:${key}`;
        subagentComputerUseCalls.set(key, trackedId);
        computerUseActivityTracker.toolStarted({
          ...computerUse,
          toolCallId: trackedId,
          toolName: String(event.toolName ?? ""),
          runId: subagentComputerUseRunId
        });
      }
      momLog("runner", "subagent_tool_start", {
        ...logContext,
        chatId: options.chatId,
        agent: agent.name,
        tool: event.toolName,
        toolIndex: subagentToolCallCount,
        llmCallIndex: subagentLlmCallCount,
        toolCallId: syntheticId
      });
      return;
    }

    if (event.type === "tool_execution_update") {
      const syntheticId = `${options.subagentTaskId ?? options.subagentSessionId ?? agent.name}:tool:${subagentToolCallCount}`;
      const trackedId = subagentComputerUseCalls.get(resolveSubagentToolKey(event, syntheticId));
      if (trackedId) {
        const partial = event.partialResult as { content?: Array<{ type: string; text?: string }> };
        const summary = partial?.content?.filter(block => block.type === "text").map(block => block.text ?? "").join("\n") ?? "";
        computerUseActivityTracker.toolUpdated(trackedId, summary ? { task: summary } : undefined);
      }
      return;
    }

    if (event.type !== "tool_execution_end") return;

    const toolName = String((event as { toolName?: unknown }).toolName ?? "unknown");
    const syntheticId = `${options.subagentTaskId ?? options.subagentSessionId ?? agent.name}:tool:${subagentToolCallCount}`;
    const computerUseKey = resolveSubagentToolKey(event, syntheticId);
    const trackedComputerUseId = subagentComputerUseCalls.get(computerUseKey);
    if (trackedComputerUseId) {
      subagentComputerUseCalls.delete(computerUseKey);
      computerUseActivityTracker.toolEnded(trackedComputerUseId, extractComputerUseScreenshot(event.result));
    }
    const isError = Boolean((event as { isError?: unknown }).isError);
    momLog("runner", "subagent_tool_end", {
      ...logContext,
      chatId: options.chatId,
      agent: agent.name,
      tool: toolName,
      isError,
      toolIndex: subagentToolCallCount,
      toolCallId: `${options.subagentTaskId ?? options.subagentSessionId ?? agent.name}:tool:${subagentToolCallCount}`
    });

    const prompt = extractHostBashApprovalPrompt(event.result);
    if (!prompt) return;
    hostBashApproval = prompt;
    void options.emitRunnerEvent?.({
      type: "tool_execution_end",
      toolCallId: `${options.subagentTaskId ?? options.subagentSessionId ?? agent.name}:tool:${subagentToolCallCount}`,
      toolName,
      displayName: "subagent bash",
      isError: true,
      summary: extractTextFromToolResult(event.result),
      hostBashApproval: prompt
    });
    void session.abort();
  });

  let promptPromise: Promise<void> | undefined;
  let hardTimedOut = false;

  try {
    momLog("runner", "subagent_prompt_start", {
      chatId: options.chatId,
      agent: agent.name,
      taskPreview: previewTask(task, 200)
    });
    promptPromise = session.prompt(task);
    const promptOutcome = await settleWithCooperativeTimeout(promptPromise, {
      timeoutMs: guard.remainingMs() ?? resolveSubagentExecutionLimits(options.settings).deadlineMs,
      onTimeout: () => {
        guard.checkDeadline();
        momWarn("runner", "subagent_deadline_timeout", {
          ...logContext,
          chatId: options.chatId,
          agent: agent.name,
          modelId: model.id,
          budget: guard.snapshot()
        });
        return session.abort();
      }
    });
    if (promptOutcome.status === "timeout") {
      hardTimedOut = true;
      const guardStop = guard.getStopReason() ?? {
        kind: "timeout" as const,
        reason: `Subagent exceeded its time budget (${resolveSubagentExecutionLimits(options.settings).deadlineMs}ms).`
      };
      return {
        agent: agent.name,
        task,
        output: buildStoppedChildEvidence(session.state.messages),
        stopReason: "error",
        errorMessage: guardStop.reason,
        usage: sessionUsage(),
        model: session.model?.id,
        budget: session.state.budget ?? guard.snapshot(),
        runtimeStopKind: "timeout",
        durationMs: Date.now() - startedAt,
        sessionId: session.sessionId
      };
    }
    momLog("runner", "subagent_prompt_end", {
      chatId: options.chatId,
      agent: agent.name,
      llmCalls: subagentLlmCallCount,
      toolCalls: subagentToolCallCount
    });

    const messages = session.state.messages;
    const lastAssistant = getLastAssistant(messages);
    const guardStop = hostBashApproval ? undefined : session.state.runtimeStop ?? guard.getStopReason();
    return {
      agent: agent.name,
      task,
      output: guardStop ? buildStoppedChildEvidence(session.state.messages) : getAssistantText(lastAssistant),
      stopReason: hostBashApproval
        ? "waiting_for_approval"
        : guardStop
          ? "error"
          : lastAssistant?.stopReason ?? "stop",
      suspensionRequestId: hostBashApproval?.requestId,
      errorMessage: hostBashApproval
        ? undefined
        : guardStop?.reason ?? lastAssistant?.errorMessage,
      usage: sessionUsage(),
      model: session.model?.id,
      budget: session.state.budget ?? guard.snapshot(),
      runtimeStopKind: guardStop?.kind,
      durationMs: Date.now() - startedAt,
      sessionId: session.sessionId
    };
  } catch (error) {
    momLog("runner", "subagent_prompt_error", {
      ...logContext,
      chatId: options.chatId,
      agent: agent.name,
      llmCalls: subagentLlmCallCount,
      toolCalls: subagentToolCallCount,
      error: error instanceof Error ? error.message : String(error)
    });
    if (hostBashApproval) {
      const messages = session.state.messages;
      const lastAssistant = getLastAssistant(messages);
      return {
        agent: agent.name,
        task,
        output: getAssistantText(lastAssistant),
        stopReason: "waiting_for_approval",
        suspensionRequestId: hostBashApproval?.requestId,
        usage: sessionUsage(),
        model: session.model?.id,
        budget: session.state.budget ?? guard.snapshot(),
        durationMs: Date.now() - startedAt,
        sessionId: session.sessionId
      };
    }
    const guardStop = session.state.runtimeStop ?? guard.getStopReason();
    if (guardStop) {
      return {
        agent: agent.name,
        task,
        output: buildStoppedChildEvidence(session.state.messages),
        stopReason: "error",
        errorMessage: guardStop.reason,
        usage: sessionUsage(),
        model: session.model?.id,
        budget: session.state.budget ?? guard.snapshot(),
        runtimeStopKind: guardStop.kind,
        durationMs: Date.now() - startedAt,
        sessionId: session.sessionId
      };
    }
    throw error;
  } finally {
    const cleanup = async () => {
      options.signal?.removeEventListener("abort", onAbort);
      unsubscribe();
      try { computerUseActivityTracker.clearRun(subagentComputerUseRunId); } catch { /* ignore cleanup error */ }
      await session.dispose();
      if (options.settings.subagentRuntime.persistSessions) {
        const directory = join(options.workspaceDir, "subagent-sessions");
        mkdirSync(directory, { recursive: true, mode: 0o700 });
        let parentId: string | null = null;
        const entries = session.state.messages.map(message => {
          const id = randomUUID();
          const entry = { type: "message", id, parentId, timestamp: new Date(message.timestamp ?? Date.now()).toISOString(), message };
          parentId = id;
          return entry;
        });
        const header = { type: "session", version: 3, id: session.sessionId, timestamp: new Date(startedAt).toISOString(), cwd: options.cwd };
        writeFileSync(join(directory, `${session.sessionId}.jsonl`), [header, ...entries].map(entry => JSON.stringify(entry)).join("\n") + "\n", { mode: 0o600 });
      }
      momLog("runner", "subagent_session_disposed", {
        chatId: options.chatId,
        agent: agent.name,
        llmCalls: subagentLlmCallCount,
        toolCalls: subagentToolCallCount
      });
    };
    if (hardTimedOut && promptPromise) {
      void promptPromise.then(cleanup, cleanup).catch(cause => momWarn("runner", "subagent_cleanup_failed", { error: String(cause) }));
    } else {
      await cleanup();
    }
  }
}

/**
 * Run a delegated task with model fallback. Resolves the ordered model
 * candidates, then tries each in turn under a single shared execution guard
 * (budget + deadline). Falls back to the next model only on a plain model error
 * — not on success, abort, approval, or a budget/timeout stop.
 */
/**
 * Record whether an independence-requiring role actually got an independent
 * model. Model routing can be reconfigured at any time, so this is decided from
 * the model that really ran, not from the candidate list built beforehand. A
 * degraded review stays a review — it is disclosed, never dropped.
 */
function stampReviewIndependence(
  result: SubagentRunResult,
  agent: SubagentDefinition,
  options: RunSingleSubagentOptions,
  model: Model<any>
): SubagentRunResult {
  if (!agent.independentReview) return result;
  const independent = isIndependentReviewRoute(options.settings, {
    provider: model.provider,
    model: model.id
  });
  if (!independent) {
    momWarn("runner", "subagent_review_not_independent", {
      chatId: options.chatId,
      agent: agent.name,
  model: model.id,
      provider: model.provider,
      parentModelKey: currentModelKey(options.settings, "text")
    });
  }
  return { ...result, reviewIndependence: independent ? "independent" : "same-family" };
}

async function runSingleSubagent(
  agent: SubagentDefinition,
  task: string,
  options: RunSingleSubagentOptions
): Promise<SubagentRunResult> {
  if (isBuiltinProviderId(agent.name)) {
    const providerId = agent.name;
    const pluginSettings = resolveExternalSubagentConfig(options.settings);
    assertExternalSubagentProviderEnabled(pluginSettings, providerId);
    const permissionMode = translatePolicyForExternalSubagent(
      providerId,
      options.executionPolicy?.mode
    );
    const customPath = getExternalSubagentProviderPath(pluginSettings, providerId);

    const runtime = getExternalSubagentSharedRuntime();
    const execute = () => runtime.run(providerId, {
      task,
      cwd: options.cwd,
      signal: options.signal,
      timeoutMs: resolveSubagentExecutionLimits(options.settings).deadlineMs || 600_000,
      permissionMode,
      customPath
    });
    const invocation = currentPiInvocation();
    if (!invocation) throw new Error("External subagents require a native execution owner.");
    const effects = createPiPreparationEffects(invocation.api, invocation.context, () => {
      invocation.context.abortSignal?.throwIfAborted();
    });
    const result = await effects.run(`external-subagent:${options.subagentTaskId ?? agent.name}`, { providerId, task, cwd: options.cwd, permissionMode }, execute);

    const responseText =
      result.output.trim().length > 0
        ? result.output
        : result.diagnostic
          ? `${agent.name} subagent execution ended with no output. Diagnostic: ${result.diagnostic}`
          : `${agent.name} subagent finished with no output.`;

    return {
      agent: agent.name,
      task,
      output: responseText,
      stopReason: result.stopReason === "completed" ? "stop" : result.stopReason,
      errorMessage: result.diagnostic,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, cost: 0, turns: 1 },
      model: result.provider,
      durationMs: result.durationMs
    };
  }

  const { models } = await resolveSubagentModelCandidates(
    options.settings,
    agent.modelHint,
    { independentReview: agent.independentReview }
  );
  const invocation = currentPiInvocation();
  if (!invocation) throw new Error("Internal subagents require a native execution owner.");
  const startedAt = await invocation.api.memo(`subagent:${options.subagentTaskId ?? agent.name}:started`, Date.now(), invocation.context);
  const guard = new SubagentExecutionGuard({
    limits: resolveSubagentBudgetLimits(options.settings), startedAt,
    deadlineMs: resolveSubagentExecutionLimits(options.settings).deadlineMs
  });

  let lastError: unknown;
  for (let index = 0; index < models.length; index += 1) {
    const isLast = index === models.length - 1;
    const model = models[index];
    try {
      const result = await runSubagentOnce(agent, task, options, {
        model,
        models,
        guard,
        startedAt
      });
      if (!isLast && shouldFallbackToNextModel(result)) {
        momWarn("runner", "subagent_model_fallback", {
          chatId: options.chatId,
          agent: agent.name,
          failedModel: model.id,
          nextModel: models[index + 1]?.id,
          stopReason: result.stopReason,
          errorMessage: result.errorMessage
        });
        continue;
      }
      return stampReviewIndependence(result, agent, options, model);
    } catch (error) {
      lastError = error;
      if (options.signal?.aborted || isLast) {
        throw error;
      }
      momWarn("runner", "subagent_model_fallback", {
        chatId: options.chatId,
        agent: agent.name,
        failedModel: model.id,
        nextModel: models[index + 1]?.id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  throw lastError ?? new Error("No subagent model candidates were available to run.");
}

function extractHostBashApprovalPrompt(result: unknown): HostBashApprovalPrompt | undefined {
  if (!result || typeof result !== "object") return undefined;
  const details = (result as { details?: unknown }).details;
  if (!details || typeof details !== "object") return undefined;
  const prompt = (details as { hostBashApproval?: unknown }).hostBashApproval;
  if (!prompt || typeof prompt !== "object") return undefined;
  return prompt as HostBashApprovalPrompt;
}

function extractTextFromToolResult(result: unknown): string {
  if (typeof result === "string") return result;
  if (!result || typeof result !== "object") return JSON.stringify(result);
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return JSON.stringify(result);
  return content
    .map((item) => {
      if (!item || typeof item !== "object") return "";
      const text = (item as { text?: unknown }).text;
      return typeof text === "string" ? text : "";
    })
    .filter(Boolean)
    .join("\n") || JSON.stringify(result);
}

export async function runBuiltInSubagentTask(options: {
  agent: string;
  task: string;
  cwd: string;
  workspaceDir: string;
  chatId: string;
  settings: RuntimeSettings;
  artifactDir?: string;
  signal?: AbortSignal;
  executionPolicy?: EffectiveExecutionPolicy;
  beforeGeneration?: (id: string) => void;
  onChildUsage?: import("$lib/server/agent/durable/piConversation.js").PiConversationOptions["onChildUsage"];
  childTools?: () => readonly AgentTool[];
}): Promise<SubagentRunResult> {
  const agent = getSubagentDefinition(options.agent);
  if (!currentPiInvocation()) {
    const { PiRunSession } = await import("$lib/server/agent/core/piRunSession.js");
    const { createAssistantMessageEventStream } = await import("@earendil-works/pi-ai");
    const { streamWithPiRuntime } = await import("$lib/server/providers/piRuntime.js");
    const { ensureServiceOwnership, verifyServiceOwnership } = await import("$lib/server/app/serviceOwnership.js");
    const id = `internal-subagent-${randomUUID()}`;
    const model: Model<"openai-completions"> = { id, name: "Internal delegation", provider: id, api: "openai-completions",
      baseUrl: "http://internal.invalid", input: ["text"], reasoning: false, contextWindow: 128000, maxTokens: 1024,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
    if (!options.childTools) throw new Error("Internal delegation has no admitted tool catalog.");
    let result: SubagentRunResult | undefined;
    const delegate: AgentTool = { name: "delegate", label: "Delegate", description: "Run internal delegated work", parameters: Type.Object({}), replay: "safe",
      execute: async () => {
        result = await runBuiltInSubagentTask(options);
        return { content: [{ type: "text", text: result.output }], details: {} };
      } };
    let requests = 0;
    const run = new PiRunSession({ initialState: { model, tools: [delegate], systemPrompt: "Internal delegation", messages: [] },
      getApiKey: provider => resolveProviderApiKey(provider, () => options.settings.customProviders.find(custom => custom.id === provider)?.apiKey),
      streamFn: (selected, context, streamOptions) => {
        if (selected.provider !== id) return streamWithPiRuntime(selected, context, streamOptions);
        const first = ++requests === 1;
        const message: AssistantMessage = { role: "assistant", api: model.api, provider: id, model: id, timestamp: Date.now(),
          content: first ? [{ type: "toolCall", id: "delegate", name: "delegate", arguments: {} }] : [{ type: "text", text: "Completed" }],
          stopReason: first ? "toolUse" : "stop", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
        const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: first ? "toolUse" : "stop", message }); stream.end(); return stream;
      } });
    const abort = () => run.abort();
    options.signal?.addEventListener("abort", abort, { once: true });
    try {
      run.startTurn();
      run.bindRun({ storagePath: join(options.workspaceDir, "runtime", "pi", `${id}.sqlite`), requestId: id, admissionKey: id,
        models: [model], scope: { ownerId: options.chatId, executionId: id, stepId: "delegation", planVersion: 1, authorityKey: id },
        childCompaction: buildSubagentPiSettings(options.settings).compaction,
        childTools: options.childTools, onChildUsage: options.onChildUsage, childBudgetLimits: resolveSubagentBudgetLimits(options.settings),
        beforeGeneration: id => { if (id.includes(":child:")) options.beforeGeneration?.(id); },
        assertStorageOwnership: () => { if (!ensureServiceOwnership().owned || !verifyServiceOwnership()) throw new Error("Internal delegation lost service ownership."); },
        assertAuthority: () => options.signal?.throwIfAborted() });
      options.signal?.throwIfAborted();
      await run.prompt(options.task);
      if (!result) throw new Error("Native internal delegation did not complete.");
      return result;
    } finally { options.signal?.removeEventListener("abort", abort); await run.close(); }
  }
  return runSingleSubagent(agent, options.task, {
    cwd: options.cwd,
    workspaceDir: options.workspaceDir,
    chatId: options.chatId,
    settings: options.settings,
    artifactDir: options.artifactDir,
    executionPolicy: options.executionPolicy,
    signal: options.signal
  });
}

async function mapWithConcurrency<TIn, TOut>(
  rows: TIn[],
  concurrency: number,
  fn: (row: TIn, index: number) => Promise<TOut>
): Promise<TOut[]> {
  if (rows.length === 0) return [];
  const out: TOut[] = new Array(rows.length);
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, rows.length));

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < rows.length) {
        const index = cursor;
        cursor += 1;
        const row = rows[index];
        out[index] = await fn(row, index);
      }
    })
  );

  return out;
}

export function createSubagentTool(options: {
  channel?: string;
  cwd: string;
  workspaceDir: string;
  chatId: string;
  sessionId?: string;
  store?: MomRuntimeStore;
  artifactDir?: string;
  getSettings: () => RuntimeSettings;
  emitRunnerEvent?: (event: RunnerUiEvent) => Promise<void>;
  onTrace?: (stage: HookStage, payload: Record<string, unknown>) => void;
  runId?: string;
  requestedByDepth?: number;
  /** The parent attempt's effective execution policy; delegated work inherits it. */
  executionPolicy?: EffectiveExecutionPolicy;
  /** Unattended parent run: the child's approval-gated calls are denied, never parked. */
  unattendedDenials?: boolean;
  /** Restrict delegation roles for read-only contexts such as Plan mode. */
  allowedAgents?: readonly SubagentName[];
  /** Remove tools that a restricted parent mode must not delegate indirectly. */
  excludedTools?: readonly string[];
  /** Injectable subagent runner; defaults to {@link runSingleSubagent}. Used by tests to exercise per-mode behavior without a live model. */
  runSubagent?: (
    agent: SubagentDefinition,
    task: string,
    runOptions: RunSingleSubagentOptions
  ) => Promise<SubagentRunResult>;
}): AgentTool<typeof subagentSchema> {
  const runSubagent = options.runSubagent ?? runSingleSubagent;
  const allowedAgents = options.allowedAgents
    ? new Set<SubagentName>(options.allowedAgents)
    : null;
  const excludedTools = new Set(options.excludedTools ?? []);
  const settings = options.getSettings();
  const externalPlugin = resolveExternalSubagentConfig(settings);
  const availableNames = SUBAGENT_NAMES.filter((name) => {
    if (name === "skill-drafter") return false;
    if (isBuiltinProviderId(name)) {
      return isExternalSubagentProviderEnabled(externalPlugin, name);
    }
    return true;
  });
  const advertisedAgents = allowedAgents
    ? Array.from(allowedAgents)
    : availableNames;
  return {
    name: "subagent",
    label: "subagent",
    description:
      `Delegate work to an isolated internal or external subagent. Available roles: ${advertisedAgents.map((name) => `\`${name}\``).join(", ")}. Supports one task, parallel tasks, or a chain with \`{previous}\` placeholder. Each task item accepts an optional structured brief — \`goal\`, \`knownSources\`, \`missingInfo\`, \`constraints\`, \`deliverables\`, \`acceptance\`, \`scope\` — so the delegate reuses what you already gathered and reads only what is missing instead of re-exploring. A delegated task has a bounded output budget, so split long source material (a book chapter, a multi-thousand-word article) into sections and delegate each section instead of asking one task to produce a very long document in a single pass.`,
    parameters: subagentSchema,
    replay: "safe",
    execute: async (toolCallId, params, signal, onUpdate): Promise<AgentToolResult<SubagentToolDetails>> => {
      const settings = options.getSettings();
      const parsed = parseSubagentMode(
        params as SubagentInput,
        resolveSubagentExecutionLimits(settings)
      );
      const currentExternalPlugin = resolveExternalSubagentConfig(settings);
      const disabledExternal = parsed.tasks.find(
        (item) =>
          isBuiltinProviderId(item.agent) &&
          !isExternalSubagentProviderEnabled(currentExternalPlugin, item.agent)
      );
      if (disabledExternal && isBuiltinProviderId(disabledExternal.agent)) {
        assertExternalSubagentProviderEnabled(currentExternalPlugin, disabledExternal.agent);
      }
      if (allowedAgents) {
        const disallowed = parsed.tasks.find((item) => !allowedAgents.has(item.agent as SubagentName));
        if (disallowed) {
          throw new Error(
            `Subagent '${disallowed.agent}' is not available in this mode. Available: ${Array.from(allowedAgents).join(", ")}.`
          );
        }
      }
      let endEventSent = false;
      const delegationId = String(toolCallId);
      momLog("runner", "subagent_start", {
        runId: options.runId,
        delegationId,
        chatId: options.chatId,
        mode: parsed.mode,
        taskCount: parsed.tasks.length,
        agents: parsed.tasks.map((item) => item.agent),
        tasksPreview: parsed.tasks.map((item) => ({
          agent: item.agent,
          task: previewTask(item.task, 120)
        }))
      });
      await options.emitRunnerEvent?.({
        type: "subagent_execution",
        phase: "start",
        mode: parsed.mode,
        taskCount: parsed.tasks.length
      });

      onUpdate?.({
        content: [{ type: "text", text: buildStatusText(parsed.mode, 0, parsed.tasks.length) }],
        details: {
          mode: parsed.mode,
          results: []
        }
      });

      const finished: SubagentRunResult[] = [];
      const emitProgress = (): void => {
        onUpdate?.({
          content: [{ type: "text", text: buildStatusText(parsed.mode, finished.length, parsed.tasks.length) }],
          details: {
            mode: parsed.mode,
            results: [...finished]
          }
        });
      };

      const emitEndEvent = async (
        stopReason: "stop" | "aborted" | "error" | "waiting_for_approval",
        approvalRequestId?: string
      ): Promise<void> => {
        endEventSent = true;
        await options.emitRunnerEvent?.({
          type: "subagent_execution",
          phase: "end",
          mode: parsed.mode,
          taskCount: parsed.tasks.length,
          stopReason,
          approvalRequestId
        });
      };

      const runTask = async (item: SingleTaskInput, index: number, task: string): Promise<SubagentRunResult> => {
        const registeredAgent = getSubagentDefinition(item.agent);
        const agent = excludedTools.size
          ? {
              ...registeredAgent,
              tools: registeredAgent.tools?.filter((tool) => !excludedTools.has(tool))
            }
          : registeredAgent;
        const subagentTaskId = `${delegationId}:${index + 1}:${agent.name}`;
        const subagentSessionId = `${options.runId ?? options.chatId}-${subagentTaskId}`;
        let started = false;
        const traceTask = (
          stage: HookStage,
          stopReason?: string,
          extra?: { resultPreview?: string; errorMessage?: string; model?: string }
        ) => options.onTrace?.(stage, {
          agent: agent.name,
          subagentTaskId,
          parentFactId: `tool_call:${delegationId}`,
          taskIndex: index + 1,
          stopReason,
          taskPreview: previewTask(task, 200),
          ...extra
        });
        try {
          momLog("runner", "subagent_task_start", {
            runId: options.runId,
            delegationId,
            subagentTaskId,
            subagentSessionId,
            chatId: options.chatId,
            mode: parsed.mode,
            agent: agent.name,
            taskIndex: index + 1,
            taskCount: parsed.tasks.length,
            taskPreview: previewTask(task)
          });
          await options.emitRunnerEvent?.({
            type: "subagent_execution",
            phase: "task_start",
            mode: parsed.mode,
            agent: agent.name,
            task,
            taskIndex: index + 1,
            taskCount: parsed.tasks.length
          });
          started = true;
          traceTask("subagent.task.before");
          const hostApproval = options.channel && options.sessionId && options.store
            ? {
              channel: options.channel,
              chatId: options.chatId,
              scopeId: options.runId ?? options.chatId,
              sessionId: options.sessionId,
              store: options.store,
              requestedByDepth: (options.requestedByDepth ?? 0) + 1,
              unattendedDenials: options.unattendedDenials
            }
            : undefined;

          if ((options as any)._testHostApprovalCallback) {
            (options as any)._testHostApprovalCallback(hostApproval);
          }

          const result = await runSubagent(agent, renderDelegationBrief(item, task), {
            cwd: options.cwd,
            workspaceDir: options.workspaceDir,
            chatId: options.chatId,
            settings,
            artifactDir: options.artifactDir,
            hostApproval,
            executionPolicy: options.executionPolicy,
            emitRunnerEvent: options.emitRunnerEvent,
            onTrace: options.onTrace,
            signal,
            subagentSessionId,
            parentRunId: options.runId,
            delegationId,
            subagentTaskId
          });
          momLog("runner", "subagent_task_end", {
            runId: options.runId,
            delegationId,
            subagentTaskId,
            subagentSessionId,
            chatId: options.chatId,
            mode: parsed.mode,
            agent: result.agent,
            taskIndex: index + 1,
            taskCount: parsed.tasks.length,
            taskPreview: previewTask(task),
            stopReason: result.stopReason,
            model: result.model,
            usageTotal: result.usage.total,
            outputPreview: previewTask(result.output, 200),
            errorMessage: result.errorMessage
          });
          await options.emitRunnerEvent?.({
            type: "subagent_execution",
            phase: "task_end",
            mode: parsed.mode,
            agent: result.agent,
            task,
            taskIndex: index + 1,
            taskCount: parsed.tasks.length,
            stopReason: normalizeSubagentStopReason(result.stopReason),
            errorMessage: result.errorMessage,
            progress: result.output.slice(-2000),
            budget: result.budget,
            model: result.model,
            sessionId: result.sessionId
          });
          traceTask("subagent.task.after", result.stopReason, {
            resultPreview: previewTask(result.output, 300),
            ...(result.errorMessage ? { errorMessage: result.errorMessage } : {}),
            ...(result.model ? { model: result.model } : {})
          });
          return result;
        } catch (error) {
          if (started) {
            traceTask("subagent.task.after", signal?.aborted ? "aborted" : "error", {
              errorMessage: error instanceof Error ? error.message : String(error)
            });
            await options.emitRunnerEvent?.({
              type: "subagent_execution",
              phase: "task_end",
              mode: parsed.mode,
              agent: agent.name,
              task,
              taskIndex: index + 1,
              taskCount: parsed.tasks.length,
              stopReason: signal?.aborted ? "aborted" : "error",
              errorMessage: error instanceof Error ? error.message : String(error)
            });
          }
          throw error;
        }
      };

      try {
        let results: SubagentRunResult[];
        if (parsed.mode === "single") {
          const item = parsed.tasks[0];
          if (!item) throw new Error("Missing subagent task.");
          const result = await runTask(item, 0, item.task);
          finished.push(result);
          results = [result];
        } else if (parsed.mode === "parallel") {
          results = await mapWithConcurrency(parsed.tasks, parsed.maxConcurrency, async (item, index) => {
            const result = await runTask(item, index, item.task);
            finished.push(result);
            emitProgress();
            return result;
          });
        } else {
          const chainResults: SubagentRunResult[] = [];
          let previousOutput = "";
          for (const [index, item] of parsed.tasks.entries()) {
            const task = item.task.includes("{previous}")
              ? item.task.replaceAll("{previous}", previousOutput)
              : item.task;
            const result = await runTask(item, index, task);
            chainResults.push(result);
            finished.push(result);
            previousOutput = result.output;
            emitProgress();
            if (result.stopReason !== "stop") {
              break;
            }
          }
          results = chainResults;
        }

        const endStopReason = summarizeSubagentStopReason(results);
        const suspensionRequestId = results.find((result) => result.stopReason === "waiting_for_approval")?.suspensionRequestId;
        momLog("runner", "subagent_end", {
          chatId: options.chatId,
          mode: parsed.mode,
          taskCount: results.length,
          hasFailure: endStopReason !== "stop",
          stopReasons: results.map((result) => result.stopReason)
        });
        await emitEndEvent(endStopReason, suspensionRequestId);

        return {
          content: [{ type: "text", text: summarizeSubagentResultsForParent(parsed.mode, results) }],
          isError: endStopReason === "error" || endStopReason === "aborted",
          details: {
            mode: parsed.mode,
            results
          }
        };
      } catch (error) {
        if (!endEventSent) {
          await emitEndEvent(signal?.aborted ? "aborted" : "error");
        }
        throw error;
      }
    }
  };
}
