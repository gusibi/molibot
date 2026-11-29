import { createHash } from "node:crypto";
import {
  buildDefaultDreamPrompt,
  parseDreamActionsJson,
  type DreamAction,
  type DreamBatchInput,
  type DreamEvidenceSnippet,
  type DreamPassResult,
  type PersistedMemoryNode
} from "#mory";
import type { SessionStore } from "$lib/server/sessions/store.js";
import type { MemoryGateway } from "./gateway.js";
import type { MemoryMaintenanceStore, MemoryMaintenanceTarget } from "./maintenance.js";
import { isSensitiveMemory } from "./memoryWriter.js";
import type { MemoryScope, MemorySourceRef } from "./types.js";

export interface MemoryDreamingRunOptions {
  triggerKey: string;
  maxNodes?: number;
  batchSize?: number;
  cooldownDays?: number;
  staleVolatileDays?: number;
  priorityIds?: string[];
  dryRun?: boolean;
}

export interface MemoryDreamingRunResult {
  status: "completed" | "skipped" | "disabled";
  scannedCount: number;
  selectedCount: number;
  batchCount: number;
  keptCount: number;
  rewrittenCount: number;
  mergedCount: number;
  archivedCount: number;
  topicUpsertedCount: number;
  proposedReviewCount: number;
  rejectedCount: number;
  healedLinksCount: number;
  results: DreamPassResult[];
}

const MAX_EVIDENCE_CHARS = 1200;
const EVIDENCE_WINDOW_RADIUS = 3;

function dreamScopeKey(target: MemoryMaintenanceTarget): string {
  return `dream:${createHash("sha256").update(JSON.stringify([target.ownerId, target.botId, target.sourceScopes])).digest("hex")}`;
}

function extractSourcesFromNode(node: PersistedMemoryNode): MemorySourceRef[] {
  if (!node.detail) return [];
  try {
    const parsed = JSON.parse(node.detail) as { sources?: unknown };
    if (!Array.isArray(parsed?.sources)) return [];
    return parsed.sources.filter(
      (item): item is MemorySourceRef =>
        Boolean(item && typeof item === "object" && typeof (item as MemorySourceRef).sessionId === "string")
    );
  } catch {
    return [];
  }
}

export function loadTranscriptEvidenceForNodes(
  sessions: Pick<SessionStore, "listMessages">,
  nodes: PersistedMemoryNode[]
): DreamEvidenceSnippet[] {
  const snippets: DreamEvidenceSnippet[] = [];
  const seen = new Set<string>();

  for (const node of nodes) {
    const sources = extractSourcesFromNode(node);
    for (const source of sources.slice(0, 2)) {
      const dedupeKey = `${node.id}:${source.sessionId}:${source.conversationMessageId ?? ""}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      let messages;
      try {
        messages = sessions.listMessages(source.sessionId);
      } catch {
        continue;
      }
      if (!messages || messages.length === 0) continue;

      let centerIdx = source.conversationMessageId
        ? messages.findIndex((m) => m.id === source.conversationMessageId)
        : -1;
      if (centerIdx < 0) centerIdx = messages.length - 1;

      const start = Math.max(0, centerIdx - EVIDENCE_WINDOW_RADIUS);
      const end = Math.min(messages.length, centerIdx + EVIDENCE_WINDOW_RADIUS + 1);
      const excerpt = messages
        .slice(start, end)
        .map((m) => `[${m.role}] ${String(m.content ?? "").replace(/\s+/g, " ").trim()}`)
        .join("\n")
        .slice(0, MAX_EVIDENCE_CHARS);

      if (excerpt) {
        snippets.push({
          memoryId: node.id,
          sessionId: source.sessionId,
          observedAt: source.observedAt ?? messages[centerIdx]?.createdAt,
          excerpt
        });
      }
    }
  }

  return snippets;
}

export function createLlmMemoryDreamer(
  complete: (prompt: string) => Promise<string>
): (input: DreamBatchInput) => Promise<DreamAction[]> {
  return async (input: DreamBatchInput) => {
    const prompt = buildDefaultDreamPrompt(input);
    try {
      const raw = await complete(prompt);
      return parseDreamActionsJson(raw);
    } catch {
      return [];
    }
  };
}

export class MemoryDreamingService {
  constructor(
    private readonly gateway: Pick<MemoryGateway, "isEnabled" | "runDream" | "createScopedCandidate">,
    private readonly sessions: Pick<SessionStore, "listMessages">,
    private readonly store: Pick<MemoryMaintenanceStore, "acquire" | "release" | "listPendingDuplicateReviews">,
    private readonly dreamer: (input: DreamBatchInput) => Promise<DreamAction[]>,
    private readonly feedbackPriorityIds?: () => string[]
  ) {}

  async run(
    target: MemoryMaintenanceTarget,
    options: MemoryDreamingRunOptions
  ): Promise<MemoryDreamingRunResult> {
    if (!this.gateway.isEnabled()) {
      return emptyDreamingResult("disabled");
    }

    const leaseKey = dreamScopeKey(target);
    if (!this.store.acquire(leaseKey, options.triggerKey)) {
      return emptyDreamingResult("skipped");
    }

    try {
      const duplicateIds = new Set<string>();
      for (const review of this.store.listPendingDuplicateReviews()) {
        duplicateIds.add(review.memoryId);
        duplicateIds.add(review.relatedMemoryId);
      }

      const priorityIds = new Set<string>([
        ...(options.priorityIds ?? []),
        ...(this.feedbackPriorityIds?.() ?? [])
      ]);

      const aggregated: DreamPassResult[] = [];
      for (const rawScope of target.sourceScopes) {
        const scope: MemoryScope = {
          ...rawScope,
          ownerId: target.ownerId,
          botId: target.botId
        };

        const scopeResults = await this.gateway.runDream(
          scope,
          {
            trigger: options.triggerKey,
            maxNodes: options.maxNodes ?? 24,
            batchSize: options.batchSize ?? 8,
            cooldownDays: options.cooldownDays ?? 7,
            staleVolatileDays: options.staleVolatileDays ?? 7,
            priorityIds,
            duplicateClusterIds: duplicateIds,
            dryRun: options.dryRun
          },
          {
            loadEvidence: async (nodes) => loadTranscriptEvidenceForNodes(this.sessions, nodes),
            dreamer: this.dreamer,
            policyGuard: (action, ctx) => {
              if (action.kind === "rewrite") {
                const existing = ctx.nodesById.get(action.memoryId);
                const subject = action.newSubject ?? existing?.subject ?? "memory";
                if (isSensitiveMemory({ subject, value: action.newContent })) {
                  return {
                    kind: "propose_review",
                    memoryIds: [action.memoryId],
                    suggestedContent: action.newContent,
                    reason: `Sensitive memory rewrite requires user review: ${action.reason}`,
                    evidence: action.evidence
                  };
                }
              }
              if (action.kind === "merge") {
                const subject = action.subject ?? "memory";
                if (isSensitiveMemory({ subject, value: action.mergedContent })) {
                  return {
                    kind: "propose_review",
                    memoryIds: action.sourceMemoryIds,
                    suggestedContent: action.mergedContent,
                    reason: `Sensitive memory merge requires user review: ${action.reason}`,
                    evidence: action.evidence
                  };
                }
              }
              return action;
            },
            onProposeReview: (action, ctx) => {
              const primary = ctx.nodesById.get(action.memoryIds[0]);
              if (!primary) return;
              const value = action.suggestedContent ?? primary.value;
              const domain = (primary.domain as "owner" | "project" | "agent_self" | "content") ?? "owner";
              const type = (primary.memoryType as "user_fact") ?? "user_fact";
              const extractedSources = extractSourcesFromNode(primary);
              const sources: MemorySourceRef[] = extractedSources.length > 0
                ? extractedSources
                : [{
                    channel: scope.channel,
                    sessionId: scope.conversationId ?? scope.externalUserId,
                    conversationMessageId: `dream:${options.triggerKey}:${primary.id}`
                  }];
              this.gateway.createScopedCandidate(scope, {
                namespace: primary.userId as `owner:${string}`,
                domain,
                type,
                subject: primary.subject,
                path: primary.path,
                value,
                confidence: primary.confidence,
                reason: `dream_review: ${action.reason}`,
                sources,
                layer: primary.memoryType === "event" ? "daily" : "long_term",
                runKey: `dream:${options.triggerKey}`,
                supersedesMemoryId: primary.id
              });
            }
          }
        );

        aggregated.push(...scopeResults);
      }

      return summarizeDreamingResults(aggregated);
    } finally {
      this.store.release(leaseKey, options.triggerKey);
    }
  }
}

function emptyDreamingResult(status: MemoryDreamingRunResult["status"]): MemoryDreamingRunResult {
  return {
    status,
    scannedCount: 0,
    selectedCount: 0,
    batchCount: 0,
    keptCount: 0,
    rewrittenCount: 0,
    mergedCount: 0,
    archivedCount: 0,
    topicUpsertedCount: 0,
    proposedReviewCount: 0,
    rejectedCount: 0,
    healedLinksCount: 0,
    results: []
  };
}

function summarizeDreamingResults(results: DreamPassResult[]): MemoryDreamingRunResult {
  return {
    status: "completed",
    scannedCount: results.reduce((sum, r) => sum + r.scannedCount, 0),
    selectedCount: results.reduce((sum, r) => sum + r.selectedCount, 0),
    batchCount: results.reduce((sum, r) => sum + r.batchCount, 0),
    keptCount: results.reduce((sum, r) => sum + r.keptCount, 0),
    rewrittenCount: results.reduce((sum, r) => sum + r.rewrittenCount, 0),
    mergedCount: results.reduce((sum, r) => sum + r.mergedCount, 0),
    archivedCount: results.reduce((sum, r) => sum + r.archivedCount, 0),
    topicUpsertedCount: results.reduce((sum, r) => sum + r.topicUpsertedCount, 0),
    proposedReviewCount: results.reduce((sum, r) => sum + r.proposedReviewCount, 0),
    rejectedCount: results.reduce((sum, r) => sum + r.rejectedCount, 0),
    healedLinksCount: results.reduce((sum, r) => sum + r.healedLinksCount, 0),
    results
  };
}
