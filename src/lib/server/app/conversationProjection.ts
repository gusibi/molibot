import { describesProjectFileMutationClaim } from "$lib/server/agent/core/runnerRetryState.js";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { SessionMessageEntry } from "$lib/server/agent/session/session.js";
import type { ConversationActivity, ConversationMessage, ConversationPlan, ConversationResultKind, ConversationStep } from "$lib/shared/types/message.js";
import type { A2uiSurface } from "$lib/shared/a2ui/types.js";
import { sanitizeA2uiSurface } from "$lib/shared/a2ui/sanitize.js";
import type { UiMessageMetadata } from "$lib/server/sessions/store.js";
import { stripMemoryCitations } from "$lib/server/memory/citation.js";

export interface ProjectedConversationMessage extends ConversationMessage {
  thinking?: string;
}

interface AgentDisplayMessage extends ProjectedConversationMessage {
  sourceEntryId: string;
}

type ConversationUsage = NonNullable<ConversationMessage["usage"]>;

export interface ConversationProjection {
  messages: ProjectedConversationMessage[];
  migratedMetadataIds: string[];
  /** Metadata rows whose resolved Agent `sourceEntryId` should be persisted (id-based matching from now on). */
  resolvedSourceEntries: Array<{ id: string; sourceEntryId: string }>;
  sourceEntryByMessageId: Map<string, string>;
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.flatMap((part) => {
    if (!part || typeof part !== "object") return [];
    const item = part as { type?: unknown; text?: unknown };
    return item.type === "text" && typeof item.text === "string" ? [item.text] : [];
  }).join("\n");
}

function thinkingText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content.flatMap((part) => {
    if (!part || typeof part !== "object") return [];
    const item = part as { type?: unknown; thinking?: unknown };
    return item.type === "thinking" && typeof item.thinking === "string" ? [item.thinking.trim()] : [];
  }).filter(Boolean).join("\n\n");
}

function messageUsage(message: AgentMessage): ConversationUsage {
  const usage = (message as AgentMessage & { usage?: Record<string, unknown> }).usage ?? {};
  const inputTokens = Number(usage.input ?? 0);
  const outputTokens = Number(usage.output ?? 0);
  const cacheReadTokens = Number(usage.cacheRead ?? 0);
  const cacheWriteTokens = Number(usage.cacheWrite ?? 0);
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    totalTokens: Number(usage.totalTokens ?? inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens)
  };
}

function addUsage(left: ConversationUsage | undefined, right: ConversationUsage): ConversationUsage {
  return {
    inputTokens: (left?.inputTokens ?? 0) + right.inputTokens,
    outputTokens: (left?.outputTokens ?? 0) + right.outputTokens,
    cacheReadTokens: (left?.cacheReadTokens ?? 0) + right.cacheReadTokens,
    cacheWriteTokens: (left?.cacheWriteTokens ?? 0) + right.cacheWriteTokens,
    totalTokens: (left?.totalTokens ?? 0) + right.totalTokens
  };
}

function orderedAssistantSteps(message: AgentMessage, entryId: string): ConversationStep[] {
  const content = (message as AgentMessage & { content?: unknown }).content;
  if (!Array.isArray(content)) return [];
  return content.flatMap((part, index): ConversationStep[] => {
    if (!part || typeof part !== "object") return [];
    const item = part as { type?: unknown; text?: unknown; thinking?: unknown; id?: unknown; name?: unknown; arguments?: unknown };
    const id = `${entryId}-${index}`;
    if (item.type === "thinking" && typeof item.thinking === "string" && item.thinking.trim()) {
      return [{ id, kind: "thinking", content: item.thinking.trim() }];
    }
    if (item.type === "text" && typeof item.text === "string") {
      const text = displayAssistantText(item.text).trim();
      return text ? [{ id, kind: "text", content: text }] : [];
    }
    if (item.type === "toolCall") {
      const tool = typeof item.name === "string" ? item.name : "tool";
      const key = typeof item.id === "string" && item.id ? item.id : id;
      if (tool === "exitPlan" && item.arguments && typeof item.arguments === "object") {
        const args = item.arguments as { title?: unknown; summary?: unknown; steps?: unknown; recommendedMode?: unknown };
        const planId = `plan-${key}`;
        const plan: ConversationPlan = {
          id: planId,
          title: String(args.title ?? "Plan").trim(),
          summary: String(args.summary ?? "").trim(),
          steps: (Array.isArray(args.steps) ? args.steps : []).map((text, stepIndex) => ({
            id: `${planId}-${stepIndex + 1}`,
            text: String(text),
            status: "pending"
          })),
          status: "proposed",
          recommendedMode: args.recommendedMode === "manual" ? "manual" : "accept_edits",
          artifactPath: ""
        };
        return [{ id, kind: "plan", plan }];
      }
      return [{
        id,
        kind: "activity",
        activity: { key, kind: "tool", tool, label: tool, state: "running" }
      }];
    }
    return [];
  });
}

function hydratePlanSteps(steps: ConversationStep[] | undefined, plan: ConversationPlan | undefined): ConversationStep[] | undefined {
  if (!steps?.length || !plan) return steps;
  return steps.map((step) => step.kind === "plan" ? { ...step, plan } : step);
}

/**
 * A Plan is a turn-level decision, not raw tool chronology. Retry/continuation
 * paths can split one user turn across several assistant rows, so the durable
 * metadata Plan is canonical: remove reconstructed exitPlan blocks from that
 * turn and render the canonical decision once, after its last assistant row.
 */
function projectTurnPlans(messages: ProjectedConversationMessage[]): ProjectedConversationMessage[] {
  const projected = [...messages];
  let turnStart = 0;
  const projectTurn = (start: number, end: number) => {
    const indexes: number[] = [];
    let canonicalPlan: ConversationPlan | undefined;
    for (let index = start; index < end; index += 1) {
      const message = projected[index];
      if (message.role !== "assistant") continue;
      indexes.push(index);
      if (message.plan) canonicalPlan = message.plan;
    }
    if (!indexes.length || !canonicalPlan) return;
    for (const index of indexes) {
      const message = projected[index];
      projected[index] = {
        ...message,
        steps: message.steps?.filter((step) => step.kind !== "plan")
      };
    }
    const targetIndex = indexes.at(-1)!;
    const target = projected[targetIndex];
    projected[targetIndex] = {
      ...target,
      steps: [
        ...(target.steps ?? []),
        { id: `${target.id}-plan-${canonicalPlan.id}`, kind: "plan" as const, plan: canonicalPlan }
      ]
    };
  };

  for (let index = 0; index <= projected.length; index += 1) {
    if (index < projected.length && projected[index].role !== "user") continue;
    projectTurn(turnStart, index);
    turnStart = index;
  }
  return projected;
}

function hydrateActivitySteps(
  steps: ConversationStep[] | undefined,
  activities: ConversationActivity[] | undefined
): ConversationStep[] | undefined {
  if (!steps?.length && !activities?.some(activity => activity.retry)) return steps;
  const remaining = [...(activities ?? [])];
  const hydrated = (steps ?? []).map((step) => {
    if (step.kind !== "activity") return step;
    const exact = remaining.findIndex((activity) => activity.key === step.activity.key);
    const byTool = remaining.findIndex((activity) => activity.tool === step.activity.tool);
    const index = exact >= 0 ? exact : byTool;
    if (index < 0) return step;
    const [activity] = remaining.splice(index, 1);
    return { ...step, activity: activity.state === "running" && step.activity.state !== "running"
      ? { ...activity, state: step.activity.state } : activity };
  });
  // Transport recovery is not a model-authored step; retain its persisted activity independently of the native transcript.
  const recoverySteps: ConversationStep[] = remaining.filter(activity => activity.retry).map(activity => ({ id: activity.key, kind: "activity", activity }));
  const resultIndex = hydrated.findIndex(step => step.kind === "result");
  hydrated.splice(resultIndex < 0 ? hydrated.length : resultIndex, 0, ...recoverySteps);
  return hydrated;
}

function displayUserText(text: string): string {
  return text.replace(/\n*<channel_attachments>[\s\S]*?<\/channel_attachments>\n*/g, "").trim();
}

// Context-backed assistant rows re-read the raw model output, which may end in
// a memory-citation marker ([[mem:M1]]); it is model-facing bookkeeping and
// must never render in a transcript.
function displayAssistantText(text: string): string {
  const visible = stripMemoryCitations(text).text;
  return visible.trimStart().startsWith("[SILENT]") ? "" : visible;
}

function modelLabel(message: AgentMessage): string | undefined {
  const row = message as AgentMessage & { provider?: unknown; model?: unknown };
  const provider = typeof row.provider === "string" ? row.provider.trim() : "";
  const model = typeof row.model === "string" ? row.model.trim() : "";
  return [provider, model].filter(Boolean).join("/") || undefined;
}

function assistantStatus(message: AgentMessage): { stopReason?: string; errorMessage?: string } {
  const row = message as AgentMessage & { stopReason?: unknown; errorMessage?: unknown };
  const stopReason = typeof row.stopReason === "string" ? row.stopReason.trim() : "";
  const errorMessage = typeof row.errorMessage === "string" ? row.errorMessage.trim() : "";
  return { stopReason: stopReason || undefined, errorMessage: errorMessage || undefined };
}

/**
 * Collapse one user turn into one answer container: an ordered process record
 * plus an explicitly recorded result. The runtime stamps entry `delivery`
 * marks when the turn outcome is known ("final" deliverable, "partial" answer
 * formed before an unfinished end); this projection only reads those marks —
 * it never re-derives answer semantics from text or tool positions
 * (conversation answer visibility spec). Unmarked turns are legacy: `content`
 * is the recorded tail segment, flagged `resultKind: "legacy"` so the UI can
 * say the result was not fully recorded instead of faking a complete one.
 */
function agentDisplayMessages(entries: SessionMessageEntry[], conversationId: string): AgentDisplayMessage[] {
  const out: AgentDisplayMessage[] = [];
  let assistant: AgentDisplayMessage | null = null;
  let terminalCommitted = false;
  let runClosed = false;
  // Per-turn answer bookkeeping in emission order.
  let finalTexts: string[] = [];
  let partialTexts: string[] = [];
  let finalEntryIds: string[] = [];
  let partialEntryIds: string[] = [];
  let tailText = "";
  let hasDeliverySemantics = false;

  const applyEntryText = (entry: SessionMessageEntry, content: string) => {
    if (entry.delivery) hasDeliverySemantics = true;
    if (content) tailText = content;
    if (entry.delivery === "final" && content) {
      finalTexts.push(content);
      finalEntryIds.push(entry.id);
    } else if (entry.delivery === "partial" && content) {
      partialTexts.push(content);
      partialEntryIds.push(entry.id);
    }
  };

  const flushAssistant = () => {
    if (assistant) {
      const resultKind: ConversationResultKind = finalTexts.length ? "final" : partialTexts.length ? "partial" : hasDeliverySemantics ? "none" : "legacy";
      const resultText = finalTexts.length ? finalTexts.join("\n\n") : partialTexts.length ? partialTexts.join("\n\n") : hasDeliverySemantics ? "" : tailText;
      assistant.content = resultText;
      assistant.resultKind = resultKind;
      // Deliverable entries' text steps carry result semantics; a partial that
      // a later final superseded stays process narration (it was replaced, not
      // stacked). Step ids are `${entryId}-${index}`, so ownership is a prefix.
      const resultEntryIds = finalEntryIds.length ? finalEntryIds : partialEntryIds;
      if (resultEntryIds.length && assistant.steps?.length) {
        assistant.steps = assistant.steps.map((step) =>
          step.kind === "text" && resultEntryIds.some((id) => step.id.startsWith(`${id}-`))
            ? { id: step.id, kind: "result" as const, content: step.content }
            : step
        );
      }
      if (!hasDeliverySemantics && !resultEntryIds.length && tailText && assistant.steps?.length) {
        // Legacy turn (recorded before result semantics): keep the recorded
        // tail segment visible as the answer body — flagged `legacy` above so
        // the UI can say the full result was not recorded, never fake one.
        let tailIndex = -1;
        assistant.steps.forEach((step, index) => { if (step.kind === "text") tailIndex = index; });
        if (tailIndex >= 0) {
          const tail = assistant.steps[tailIndex];
          if (tail.kind === "text") assistant.steps[tailIndex] = { id: tail.id, kind: "result", content: tail.content };
        }
      }
      // An error is a *status*, not a reply. It only stands in as the bubble
      // body when the turn produced no text at all — otherwise the transcript
      // shows the answer and renders the error alongside it.
      if (!hasDeliverySemantics && !assistant.content.trim() && assistant.errorMessage?.trim()) {
        assistant.content = assistant.errorMessage.trim();
        assistant.steps = [...(assistant.steps ?? []), {
          id: `${assistant.sourceEntryId}-error`,
          kind: "result",
          content: assistant.content
        }];
      }
      if (assistant.content.trim() || assistant.thinking?.trim() || assistant.errorMessage?.trim() || assistant.steps?.length || ["stop", "aborted", "waiting_for_approval"].includes(assistant.stopReason ?? "")) out.push(assistant);
    }
    assistant = null;
    terminalCommitted = false;
    runClosed = false;
    finalTexts = [];
    partialTexts = [];
    finalEntryIds = [];
    partialEntryIds = [];
    tailText = "";
    hasDeliverySemantics = false;
  };

  const toolResults = new Map<string, { state: "success" | "error"; a2uiSurface?: A2uiSurface }>();
  for (const entry of entries) {
    if (entry.message.role === "toolResult" && entry.message.toolCallId) {
      const details = (entry.message as { details?: unknown }).details;
      const rawSurface =
        !entry.message.isError && details && typeof details === "object"
          ? (details as { a2uiSurface?: unknown }).a2uiSurface
          : undefined;
      const a2uiSurface = rawSurface !== undefined ? (sanitizeA2uiSurface(rawSurface) ?? undefined) : undefined;
      toolResults.set(entry.message.toolCallId, {
        state: entry.message.isError ? "error" : "success",
        ...(a2uiSurface ? { a2uiSurface } : {})
      });
    }
  }

  for (const entry of entries) {
    const role = entry.message.role;
    if (role === "user") {
      flushAssistant();
      const content = displayUserText(contentText(entry.message.content));
      if (!content || content.startsWith("[runtime notice:")) continue;
      out.push({
        id: entry.id,
        sourceEntryId: entry.id,
        traceRunIds: entry.runId ? [entry.runId] : undefined,
        conversationId,
        role: "user",
        content,
        createdAt: entry.timestamp,
        retention: entry.retention
      });
      continue;
    }
    if (role !== "assistant") continue;
    // Each Kanban round is an independent attempt delivered to the UI conversation.
    // Back-to-back attempts (such as auto-continue or auto-retry without an intervening
    // user prompt) must stay on their own display message instead of merging text or traceRunIds.
    if (assistant && entry.runId?.startsWith("kanban-attempt-") && assistant.traceRunIds?.length && !assistant.traceRunIds.includes(entry.runId)) {
      flushAssistant();
    }
    // A separately recorded run (e.g. a background-job completion reply)
    // starts its own assistant message once this container already committed a
    // final answer from another run. A resumed run keeps the suspended runId,
    // and in-run continuations share the runId, so they stay in one answer.
    if (assistant && (terminalCommitted || runClosed) && entry.runId && !(assistant.traceRunIds ?? []).includes(entry.runId)) {
      flushAssistant();
    }
    const status = assistantStatus(entry.message);
    if (status.stopReason && status.stopReason !== "toolUse") runClosed = true;
    // Deliberately NOT falling back to `status.errorMessage` here. A turn ends
    // with a content-less assistant entry whenever the run was aborted (budget
    // guard, user Stop, provider abort). Treating that entry's error string as
    // "content" made it overwrite the real answer the same turn had already
    // produced — the user lost the reply and got a bare "Request aborted".
    const displayed = entry.delivery === "final" && entry.deliveredText !== undefined
      ? { ...entry.message, content: [...entry.message.content.filter(part => part.type !== "text"), { type: "text" as const, text: entry.deliveredText }] }
      : entry.message;
    const content = displayAssistantText(contentText(displayed.content).trim());
    const thinking = thinkingText(entry.message.content);
    const steps = orderedAssistantSteps(displayed, entry.id).map(step => {
      const tr = step.kind === "activity" ? toolResults.get(step.activity.key) : undefined;
      return step.kind === "activity" && tr
        ? {
            ...step,
            activity: {
              ...step.activity,
              state: tr.state,
              ...(tr.a2uiSurface ? { a2uiSurface: tr.a2uiSurface } : {})
            }
          }
        : step;
    });
    const usage = messageUsage(entry.message);
    const isTerminalReply = status.stopReason === "stop" && Boolean(content);
    applyEntryText(entry, content);
    if (!assistant) {
      assistant = {
        id: entry.id,
        sourceEntryId: entry.id,
        traceRunIds: entry.runId ? [entry.runId] : undefined,
        conversationId,
        role: "assistant",
        content,
        createdAt: entry.timestamp,
        retention: entry.retention,
        model: modelLabel(entry.message),
        thinking: thinking || undefined,
        steps,
        usage,
        contextBreakdown: entry.contextBreakdown,
        ...status
      };
      terminalCommitted = isTerminalReply;
      continue;
    }
    // A provider/runtime continuation may emit another terminal assistant
    // message without another user prompt. Keep one answer container for the
    // turn; result semantics come from the runtime's delivery marks, so a
    // later entry can never overwrite the committed answer's text.
    if (isTerminalReply || (content && !terminalCommitted)) {
      assistant.sourceEntryId = entry.id;
      assistant.createdAt = entry.timestamp;
    }
    if (entry.runId && !assistant.traceRunIds?.includes(entry.runId)) assistant.traceRunIds = [...(assistant.traceRunIds ?? []), entry.runId];
    const model = modelLabel(entry.message);
    if (model) assistant.model = model;
    if (thinking) assistant.thinking = [assistant.thinking, thinking].filter(Boolean).join("\n\n");
    assistant.steps = [...(assistant.steps ?? []), ...steps];
    assistant.usage = addUsage(assistant.usage, usage);
    // Each model call refreshes the snapshot; the last one describes the
    // context the turn finally answered from.
    if (entry.contextBreakdown) assistant.contextBreakdown = entry.contextBreakdown;
    if (status.stopReason && (!terminalCommitted || status.stopReason !== "toolUse")) {
      assistant.stopReason = status.stopReason;
    }
    if (status.errorMessage) assistant.errorMessage = status.errorMessage;
    if (isTerminalReply) terminalCommitted = true;
  }
  flushAssistant();
  return out;
}

function normalized(value: string | undefined): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function isNearbyLegacyMessage(candidate: ProjectedConversationMessage, metadata: UiMessageMetadata): boolean {
  const distance = Math.abs(Date.parse(candidate.createdAt) - Date.parse(metadata.createdAt));
  return Number.isFinite(distance) && distance <= 5 * 60_000;
}

/**
 * Deep projection seam: callers provide Agent entries plus UI-only metadata;
 * normal message content is returned from Agent entries exactly once.
 *
 * Matching is anchored on the Agent `sourceEntryId` (persisted onto metadata via
 * `resolvedSourceEntries`) so a stable id, not list position, decides the pairing.
 * Rows without a stored id yet fall back to an order-respecting scan: a `cursor`
 * forbids a later metadata row from stealing an earlier unused Agent row, which is
 * what scrambled hybrid sessions that predate this migration (a legacy display-only
 * row breaks 1:1 alignment and every later reply shifts by one).
 */
export function projectConversationMessages(input: {
  conversationId: string;
  entries: SessionMessageEntry[];
  metadata: UiMessageMetadata[];
  runSummaries?: Array<Record<string, unknown>>;
  activeRunId?: string;
}): ConversationProjection {
  const agentMessages = agentDisplayMessages(input.entries, input.conversationId);
  const inputTime = (entry: SessionMessageEntry): number => typeof entry.message.timestamp === "number"
    ? entry.message.timestamp : Date.parse(entry.timestamp);
  const turnTimeByEntryId = new Map<string, number>();
  const turnIdByEntryId = new Map<string, string>();
  let turnTime = NaN;
  let turnId = "";
  for (const entry of input.entries) {
    if (entry.message.role === "user") { turnTime = inputTime(entry); turnId = entry.id; }
    turnTimeByEntryId.set(entry.id, turnTime);
    turnIdByEntryId.set(entry.id, turnId);
  }
  const summaries = new Map((input.runSummaries ?? []).map(summary => [String(summary.runId), summary]));
  const indexByEntryId = new Map<string, number>();
  agentMessages.forEach((message, index) => indexByEntryId.set(message.sourceEntryId, index));

  const used = new Set<number>();
  const migratedMetadataIds: string[] = [];
  const unboundMetadataIds = new Set<string>();
  const sourceEntryIdClaims = new Map<string, number>();
  for (const row of input.metadata) {
    if (row.sourceEntryId) sourceEntryIdClaims.set(row.sourceEntryId, (sourceEntryIdClaims.get(row.sourceEntryId) ?? 0) + 1);
  }
  const resolvedSourceEntries: Array<{ id: string; sourceEntryId: string }> = [];
  const sourceEntryByMessageId = new Map<string, string>();
  const messages: ProjectedConversationMessage[] = [];

  let cursor = 0;
  const scanFromCursor = (predicate: (candidate: AgentDisplayMessage) => boolean): number => {
    for (let index = cursor; index < agentMessages.length; index += 1) {
      if (!used.has(index) && predicate(agentMessages[index])) return index;
    }
    return -1;
  };

  let metadataTurnTime = NaN;
  let metadataTurnId: string | undefined;
  let metadataRunId: string | undefined;
  for (const [metadataIndex, metadata] of input.metadata.entries()) {
    if (metadata.role === "user") {
      metadataTurnTime = Date.parse(metadata.createdAt);
      metadataTurnId = undefined;
      metadataRunId = undefined;
    }
    const nextReply = metadata.role === "user" ? input.metadata.slice(metadataIndex + 1).find(row => row.role === "assistant") : undefined;
    const upperTime = Date.parse(metadata.role === "user" ? nextReply?.createdAt ?? metadata.createdAt : metadata.createdAt);
    // Admission may follow intake after queueing or preprocessing. Match within
    // the recorded input-to-reply interval, then bind assistants to that input id.
    const belongsToTurn = (candidate: AgentDisplayMessage): boolean => {
      if (metadata.role === "assistant" && metadataTurnId) return turnIdByEntryId.get(candidate.sourceEntryId) === metadataTurnId;
      const sourceTime = turnTimeByEntryId.get(candidate.sourceEntryId);
      // Channel intake can precede UI persistence. Extend the lower bound only
      // for matching text or its persisted source binding after migration.
      const sameUser = metadata.role === "user" && (metadata.sourceEntryId === candidate.sourceEntryId
        || (metadata.content?.trim() && normalized(metadata.content) === normalized(candidate.content)));
      const intakeTolerance = sameUser ? 5000 : 1000;
      return !Number.isFinite(metadataTurnTime) || sourceTime === undefined || !Number.isFinite(sourceTime)
        || (sourceTime >= metadataTurnTime - intakeTolerance && sourceTime <= upperTime + 1000);
    };
    let matchIndex = -1;
    // Phase 1: authoritative id match — order-independent, survives reordering.
    if (metadata.sourceEntryId) {
      const byId = indexByEntryId.get(metadata.sourceEntryId);
      // Duplicate stored claims mean an older projection mis-bound one of
      // them; only a row created after the source entry can legitimately own it.
      const duplicateClaim = (sourceEntryIdClaims.get(metadata.sourceEntryId) ?? 0) > 1;
      const claimedAt = Date.parse(metadata.createdAt);
      const sourceAt = byId != null ? Date.parse(agentMessages[byId].createdAt) : NaN;
      const validClaim = !duplicateClaim || (Number.isFinite(claimedAt) && Number.isFinite(sourceAt) && claimedAt >= sourceAt);
      if (byId != null && !used.has(byId) && validClaim && agentMessages[byId].role === metadata.role && belongsToTurn(agentMessages[byId])) matchIndex = byId;
    }
    // Phase 2: context-backed rows carry no content of their own — bind to the
    // next in-order Agent row of the same role.
    if (matchIndex < 0 && (metadata.contextBacked || metadata.content == null)) {
      matchIndex = scanFromCursor((candidate) => candidate.role === metadata.role && belongsToTurn(candidate));
    }
    // Phase 3: legacy display-only rows migrate only onto a nearby identical Agent row.
    if (matchIndex < 0 && metadata.content != null) {
      matchIndex = scanFromCursor((candidate) =>
        candidate.role === metadata.role
        && belongsToTurn(candidate)
        && isNearbyLegacyMessage(candidate, metadata)
        && normalized(candidate.content) === normalized(metadata.content));
    }

    // Recover old false positives only when the same run recorded the exact
    // warning as its final output and the original answer passes today's guard.
    if (matchIndex < 0 && metadata.role === "assistant" && metadataRunId && metadataTurnId
        && metadata.content?.startsWith("⚠️ 运行时校验：本轮没有成功的文件写入回执")
        && summaries.get(metadataRunId)?.finalText === metadata.content) {
      const runId = metadataRunId;
      matchIndex = scanFromCursor(candidate => candidate.role === "assistant" && belongsToTurn(candidate)
        && candidate.traceRunIds?.includes(runId) === true && !!candidate.content.trim()
        && !describesProjectFileMutationClaim(candidate.content));
    }
    if (matchIndex < 0) {
      // Never silently drop a row: keep display-only content, or an empty
      // placeholder for a context-backed row whose Agent source has rotated away.
      unboundMetadataIds.add(metadata.id);
      const content = metadata.content ?? "";
      messages.push({
        ...metadata,
        content,
        traceRunIds: metadata.role === "assistant" && metadataRunId ? [metadataRunId] : undefined,
        steps: metadata.role === "assistant"
          ? [...(metadata.activities ?? []).map(activity => ({ id: `${metadata.id}-${activity.key}`, kind: "activity" as const, activity })),
            ...(content ? [{ id: `${metadata.id}-text`, kind: "result" as const, content }] : [])]
          : undefined
      });
      continue;
    }

    used.add(matchIndex);
    cursor = Math.max(cursor, matchIndex + 1);
    const source = agentMessages[matchIndex];
    if (metadata.role === "user") {
      metadataTurnId = source.sourceEntryId;
      metadataRunId = source.traceRunIds?.[0];
    }
    sourceEntryByMessageId.set(metadata.id, source.sourceEntryId);
    if (metadata.sourceEntryId !== source.sourceEntryId) {
      resolvedSourceEntries.push({ id: metadata.id, sourceEntryId: source.sourceEntryId });
    }
    if (!metadata.contextBacked) migratedMetadataIds.push(metadata.id);
    const activities = metadata.activities;
    messages.push({
      ...source,
      id: metadata.id,
      createdAt: metadata.createdAt || source.createdAt,
      model: metadata.model || source.model,
      durationMs: metadata.durationMs ?? source.durationMs,
      thinking: metadata.thinking ?? source.thinking,
      stopReason: metadata.stopReason ?? source.stopReason,
      resultKind: metadata.resultKind ?? source.resultKind,
      platformMessageId: metadata.platformMessageId,
      attachments: metadata.attachments,
      activities,
      steps: hydratePlanSteps(hydrateActivitySteps(source.steps, activities), metadata.plan),
      plan: metadata.plan,
      retention: metadata.retention ?? source.retention
    });
  }

  agentMessages.forEach((message, index) => {
    if (used.has(index)) return;
    sourceEntryByMessageId.set(message.id, message.sourceEntryId);
    messages.push(message);
  });
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    const summary = message.traceRunIds?.map(id => summaries.get(id)).filter(Boolean).at(-1);
    if (!summary) {
      if (input.activeRunId && message.traceRunIds?.at(-1) === input.activeRunId &&
          message.stopReason !== "waiting_for_approval") {
        message.stopReason = "running";
        message.errorMessage = undefined;
      }
      continue;
    }
    if (typeof summary.stopReason === "string") message.stopReason = summary.stopReason;
    if (typeof summary.errorMessage === "string") message.errorMessage = summary.errorMessage;
    // An unbound placeholder must never borrow this turn's finalText — its own
    // content has no Agent source, and replaying the turn summary here would
    // render the same answer once per orphan row.
    if (!unboundMetadataIds.has(message.id) && !message.content.trim() && typeof summary.finalText === "string" && summary.finalText.trim()) {
      message.content = summary.finalText;
      message.steps = [...(message.steps ?? []), { id: `${message.id}-result`, kind: "result", content: message.content }];
    }
  }
  const { activeRunId } = input;
  const activeUser = activeRunId && messages.findLast(message =>
    message.role === "user" && message.traceRunIds?.includes(activeRunId));
  if (activeRunId && activeUser && !messages.some(message => message.role === "assistant" && message.traceRunIds?.includes(activeRunId))) {
    messages.push({
      id: `${activeRunId}:progress`, conversationId: input.conversationId, role: "assistant",
      content: "", createdAt: activeUser.createdAt, stopReason: "running"
    });
  }
  messages.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { messages: projectTurnPlans(messages), migratedMetadataIds, resolvedSourceEntries, sourceEntryByMessageId };
}
