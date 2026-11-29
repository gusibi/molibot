/**
 * moryDream.ts
 *
 * Offline sleep-time consolidation ("Dreaming Pass") core engine:
 *   1. Select high-value candidate memories (disputed/conflict -> duplicates -> stale volatile -> hot/unreviewed)
 *   2. Cluster into bounded batches
 *   3. Request host-provided transcript evidence (ground truth) + dreamer decisions
 *   4. Validate actions against anti-hallucination & safety guardrails (pinned, valid IDs, evidence)
 *   5. Apply versioned updates (supersedes chain), merges, topic page upserts, and link healing
 */

import type { PersistedMemoryNode, StorageAdapter } from "./moryAdapter.js";
import { normalizeMoryPath } from "./moryPath.js";
import { ALL_MEMORY_TYPES, type MemoryType } from "./morySchema.js";
import { buildTopicPath, normalizeTopicLinks, slugifyTopic } from "./moryTopic.js";

export type DreamPriorityReason =
  | "disputed_or_conflict"
  | "explicit_priority"
  | "duplicate_cluster"
  | "stale_volatile"
  | "hot_or_topic_refresh";

export interface DreamCandidate {
  node: PersistedMemoryNode;
  priority: number;
  reasons: DreamPriorityReason[];
  clusterKey: string;
}

export interface DreamEvidenceSnippet {
  memoryId: string;
  sessionId?: string;
  excerpt: string;
  observedAt?: string;
}

export interface DreamBatchInput {
  userId: string;
  clusterKey: string;
  candidates: DreamCandidate[];
  evidence: DreamEvidenceSnippet[];
  existingTopicPaths: string[];
  now: string;
}

export type DreamAction =
  | {
      kind: "keep";
      memoryId: string;
      reason: string;
      verified?: boolean;
      evidence?: string;
    }
  | {
      kind: "rewrite";
      memoryId: string;
      newContent: string;
      newTitle?: string;
      newDetail?: string;
      newType?: MemoryType;
      newSubject?: string;
      links?: string[];
      evidence: string;
      verified?: boolean;
      reason: string;
    }
  | {
      kind: "merge";
      sourceMemoryIds: string[];
      mergedContent: string;
      title?: string;
      detail?: string;
      type?: MemoryType;
      subject?: string;
      links?: string[];
      evidence: string;
      verified?: boolean;
      reason: string;
    }
  | {
      kind: "archive";
      memoryId: string;
      reason: string;
      evidence?: string;
    }
  | {
      kind: "upsert_topic";
      slug: string;
      title: string;
      summary: string;
      detail: string;
      sourceMemoryIds?: string[];
      archiveSources?: boolean;
      links?: string[];
      evidence: string;
      reason: string;
    }
  | {
      kind: "propose_review";
      memoryIds: string[];
      suggestedContent?: string;
      reason: string;
      evidence?: string;
    };

export interface DreamGuardContext {
  userId: string;
  batch: DreamBatchInput;
  nodesById: ReadonlyMap<string, PersistedMemoryNode>;
  pinnedIds: ReadonlySet<string>;
}

export interface MoryDreamDeps {
  storage: StorageAdapter;
  embedder?: (text: string) => Promise<number[]>;
  now?: () => string;
  loadEvidence?: (nodes: PersistedMemoryNode[]) => Promise<DreamEvidenceSnippet[]>;
  dreamer: (input: DreamBatchInput) => Promise<DreamAction[]>;
  policyGuard?: (action: DreamAction, ctx: DreamGuardContext) => DreamAction;
  onProposeReview?: (action: Extract<DreamAction, { kind: "propose_review" }>, ctx: DreamGuardContext) => Promise<void> | void;
}

export interface DreamSelectOptions {
  maxNodes?: number;
  batchSize?: number;
  cooldownDays?: number;
  staleVolatileDays?: number;
  priorityIds?: Iterable<string>;
  duplicateClusterIds?: Iterable<string>;
  pinnedIds?: Iterable<string>;
  nowMs?: number;
}

export interface DreamPassOptions extends DreamSelectOptions {
  userId: string;
  trigger?: string;
  dryRun?: boolean;
}

export interface DreamAuditEntry {
  action: DreamAction["kind"];
  status: "applied" | "rejected" | "dry_run" | "proposed";
  memoryIds: string[];
  createdMemoryId?: string;
  path?: string;
  title?: string;
  preview?: string;
  reason: string;
}

export interface DreamPassResult {
  userId: string;
  trigger: string;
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
  audit: DreamAuditEntry[];
}

function mkDreamId(): string {
  return `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function parseMs(iso?: string): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function daysSince(iso: string | undefined, nowMs: number): number {
  const ts = parseMs(iso);
  if (ts <= 0) return Number.POSITIVE_INFINITY;
  return Math.max(0, (nowMs - ts) / 86_400_000);
}

function clusterKeyFor(node: PersistedMemoryNode): string {
  const subjectRoot = (node.subject || node.path.split("/").pop() || "general")
    .toLowerCase()
    .split(/[.:/_-]/)[0] || "general";
  return `${node.domain ?? "default"}::${node.memoryType === "topic" ? "topic" : subjectRoot}`;
}

export function selectDreamCandidates(
  nodes: PersistedMemoryNode[],
  options: DreamSelectOptions = {}
): DreamCandidate[] {
  const maxNodes = Math.max(1, options.maxNodes ?? 24);
  const cooldownDays = options.cooldownDays ?? 7;
  const staleVolatileDays = options.staleVolatileDays ?? 7;
  const nowMs = options.nowMs ?? Date.now();
  const priorityIds = new Set(options.priorityIds ?? []);
  const duplicateClusterIds = new Set(options.duplicateClusterIds ?? []);

  const activeOrDisputed = nodes.filter(
    (node) => !node.archivedAt && (node.lifecycleState === "active" || node.lifecycleState === "disputed")
  );

  // Detect natural duplicate clusters sharing the same (memoryType + subject root)
  const bucketCounts = new Map<string, number>();
  for (const node of activeOrDisputed) {
    const key = `${node.memoryType}::${clusterKeyFor(node)}`;
    bucketCounts.set(key, (bucketCounts.get(key) ?? 0) + 1);
  }

  const scored: DreamCandidate[] = [];
  for (const node of activeOrDisputed) {
    const reasons: DreamPriorityReason[] = [];
    let priority = 0;

    const isDisputedOrConflict =
      node.lifecycleState === "disputed" ||
      node.conflictFlag ||
      node.verificationStatus === "disputed";
    if (isDisputedOrConflict) {
      reasons.push("disputed_or_conflict");
      priority += 100;
    }

    if (priorityIds.has(node.id)) {
      reasons.push("explicit_priority");
      priority += 90;
    }

    const bucketKey = `${node.memoryType}::${clusterKeyFor(node)}`;
    const inDuplicateCluster =
      duplicateClusterIds.has(node.id) || (bucketCounts.get(bucketKey) ?? 0) >= 2;
    if (inDuplicateCluster) {
      reasons.push("duplicate_cluster");
      priority += 60;
    }

    const isVolatile = node.memoryType === "task" || node.memoryType === "event";
    if (isVolatile && daysSince(node.updatedAt, nowMs) >= staleVolatileDays) {
      reasons.push("stale_volatile");
      priority += 45;
    }

    const dreamedDays = daysSince(node.lastDreamedAt, nowMs);
    const isHotOrTopic =
      node.injectionCount >= 2 ||
      node.accessCount >= 3 ||
      node.nodeKind === "topic" ||
      node.memoryType === "topic";
    if (isHotOrTopic && dreamedDays >= cooldownDays) {
      reasons.push("hot_or_topic_refresh");
      priority += 25 + Math.min(20, Math.log1p(node.injectionCount + node.accessCount) * 5);
    }

    // Skip recently dreamed stable nodes unless they are disputed or explicitly prioritized
    if (priority === 0) continue;
    if (dreamedDays < cooldownDays && !isDisputedOrConflict && !priorityIds.has(node.id)) {
      continue;
    }

    scored.push({
      node,
      priority,
      reasons,
      clusterKey: clusterKeyFor(node),
    });
  }

  return scored
    .sort((a, b) => b.priority - a.priority || parseMs(b.node.updatedAt) - parseMs(a.node.updatedAt))
    .slice(0, maxNodes);
}

export function groupCandidatesIntoBatches(
  candidates: DreamCandidate[],
  batchSize = 8
): Array<{ clusterKey: string; candidates: DreamCandidate[] }> {
  const size = Math.max(1, batchSize);
  const byCluster = new Map<string, DreamCandidate[]>();
  for (const candidate of candidates) {
    const list = byCluster.get(candidate.clusterKey) ?? [];
    list.push(candidate);
    byCluster.set(candidate.clusterKey, list);
  }

  const batches: Array<{ clusterKey: string; candidates: DreamCandidate[] }> = [];
  let current: DreamCandidate[] = [];
  let currentKey = "";

  for (const [clusterKey, items] of byCluster.entries()) {
    if (items.length >= size) {
      for (let i = 0; i < items.length; i += size) {
        batches.push({ clusterKey, candidates: items.slice(i, i + size) });
      }
      continue;
    }
    if (current.length + items.length > size && current.length > 0) {
      batches.push({ clusterKey: currentKey, candidates: current });
      current = [];
      currentKey = "";
    }
    if (!currentKey) currentKey = clusterKey;
    else if (currentKey !== clusterKey) currentKey = "mixed";
    current.push(...items);
  }

  if (current.length > 0) {
    batches.push({ clusterKey: currentKey, candidates: current });
  }
  return batches;
}

export function buildDefaultDreamPrompt(batch: DreamBatchInput): string {
  const memoryLines = batch.candidates.map((c) => {
    const n = c.node;
    return JSON.stringify({
      id: n.id,
      path: n.path,
      type: n.memoryType,
      nodeKind: n.nodeKind ?? "atomic",
      subject: n.subject,
      title: n.title,
      value: n.value,
      detail: n.detail,
      verificationStatus: n.verificationStatus ?? "unverified",
      conflictFlag: n.conflictFlag,
      injectionCount: n.injectionCount,
      updatedAt: n.updatedAt,
      reasons: c.reasons,
    });
  });

  const evidenceLines = batch.evidence.map((e) =>
    JSON.stringify({
      memoryId: e.memoryId,
      sessionId: e.sessionId,
      observedAt: e.observedAt,
      excerpt: e.excerpt,
    })
  );

  return [
    "You are performing an offline Memory Dreaming Pass (code-review style memory consolidation).",
    "Review the candidate memories against the transcript evidence (ground truth), fix mistakes, deduplicate overlapping items, archive outdated tasks/events, and aggregate related project/domain notes into structured topic pages.",
    "Write all human-readable fields (`reason`, `newContent`, `mergedContent`, `title`, `summary`, `detail`) in the same language as the candidate memories (Simplified Chinese if memories are in Chinese).",
    "",
    "Strict Output Schema — return ONLY a JSON object: {\"actions\": [ ... ]}.",
    "Every item in `actions` MUST use the exact field name `kind` with one of these 6 shapes:",
    '1. Keep unchanged (or mark verified): {"kind":"keep","memoryId":"<id>","verified":true,"reason":"..."}',
    '2. Correct or refine a memory: {"kind":"rewrite","memoryId":"<id>","newContent":"<corrected statement>","evidence":"<transcript quote or fact>","verified":true,"reason":"..."}',
    '3. Merge 2+ duplicate/overlapping memories: {"kind":"merge","sourceMemoryIds":["<id1>","<id2>"],"mergedContent":"<clean unified statement>","evidence":"<why these overlap>","verified":true,"reason":"..."}',
    '4. Archive outdated/superseded volatile memory: {"kind":"archive","memoryId":"<id>","reason":"..."}',
    '5. Build or update a structured topic/wiki page from related memories: {"kind":"upsert_topic","slug":"<snake_or_dot_slug>","title":"<short title>","summary":"<1-sentence index summary>","detail":"<structured Markdown body>","sourceMemoryIds":["<id1>"],"archiveSources":false,"evidence":"<basis>","reason":"..."}',
    '6. Escalate genuine conflict for human review: {"kind":"propose_review","memoryIds":["<id1>"],"suggestedContent":"<optional>","reason":"..."}',
    "",
    "Rules:",
    "- Only reference `id` values present in Candidates below. Never invent IDs or unsupported facts.",
    "- If 2+ memories describe the same project, investment, workflow, or personal domain, prefer emitting an `upsert_topic` page (with `archiveSources: false` unless the atomic notes are pure duplicates).",
    "- Omit trivial `keep` actions when a memory needs no change, or emit `keep` only for items you explicitly verified.",
    "- Output raw JSON only, with no prose before or after.",
    "",
    `Current time: ${batch.now}`,
    batch.existingTopicPaths.length > 0
      ? `Existing topic paths: ${batch.existingTopicPaths.join(", ")}`
      : "Existing topic paths: (none)",
    "",
    "Candidates:",
    ...memoryLines,
    "",
    "Transcript evidence:",
    ...(evidenceLines.length > 0 ? evidenceLines : ["(no transcript snippets available)"]),
  ].join("\n");
}

export function parseDreamActionsJson(text: string): DreamAction[] {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : trimmed).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  const jsonText = start >= 0 && end > start ? candidate.slice(start, end + 1) : candidate;
  const parsed = JSON.parse(jsonText) as unknown;
  if (Array.isArray(parsed)) return parsed as DreamAction[];
  if (parsed && typeof parsed === "object" && Array.isArray((parsed as { actions?: unknown }).actions)) {
    return (parsed as { actions: DreamAction[] }).actions;
  }
  return [];
}

export interface ValidatedDreamAction {
  ok: boolean;
  action?: DreamAction;
  memoryIds: string[];
  reason: string;
}

export function validateDreamAction(
  action: unknown,
  ctx: DreamGuardContext
): ValidatedDreamAction {
  if (!action || typeof action !== "object") {
    return { ok: false, memoryIds: [], reason: "Action must be an object" };
  }
  const raw = action as Record<string, unknown>;
  const rawKind = String(raw.kind ?? raw.action ?? raw.op ?? raw.type ?? "").trim().toLowerCase();
  const kindMap: Record<string, DreamAction["kind"]> = {
    keep: "keep",
    retain: "keep",
    noop: "keep",
    rewrite: "rewrite",
    update: "rewrite",
    correct: "rewrite",
    edit: "rewrite",
    merge: "merge",
    deduplicate: "merge",
    consolidate: "merge",
    archive: "archive",
    delete: "archive",
    remove: "archive",
    upsert_topic: "upsert_topic",
    create_topic: "upsert_topic",
    topic: "upsert_topic",
    propose_review: "propose_review",
    review: "propose_review",
  };
  const kind = kindMap[rawKind] ?? rawKind;
  const hasNode = (id: string) => ctx.nodesById.has(id);
  const isPinned = (id: string) => ctx.pinnedIds.has(id);

  switch (kind) {
    case "keep": {
      const memoryId = String(raw.memoryId ?? raw.memory_id ?? raw.id ?? "").trim();
      if (!memoryId || !hasNode(memoryId)) {
        return { ok: false, memoryIds: memoryId ? [memoryId] : [], reason: `Unknown memoryId: ${memoryId}` };
      }
      return {
        ok: true,
        memoryIds: [memoryId],
        reason: String(raw.reason ?? "Kept"),
        action: {
          kind: "keep",
          memoryId,
          reason: String(raw.reason ?? "Kept").trim() || "Kept",
          verified: typeof raw.verified === "boolean" ? raw.verified : undefined,
          evidence: typeof raw.evidence === "string" ? raw.evidence.trim() || undefined : undefined,
        },
      };
    }
    case "rewrite": {
      const memoryId = String(raw.memoryId ?? raw.memory_id ?? raw.id ?? "").trim();
      const newContent = String(raw.newContent ?? raw.new_content ?? raw.content ?? raw.value ?? "").trim();
      const evidence = String(raw.evidence ?? raw.reason ?? "").trim();
      if (!memoryId || !hasNode(memoryId)) {
        return { ok: false, memoryIds: memoryId ? [memoryId] : [], reason: `Unknown memoryId: ${memoryId}` };
      }
      if (isPinned(memoryId)) {
        return { ok: false, memoryIds: [memoryId], reason: "Pinned memory cannot be rewritten automatically" };
      }
      if (!newContent) {
        return { ok: false, memoryIds: [memoryId], reason: "rewrite requires non-empty newContent" };
      }
      if (!evidence) {
        return { ok: false, memoryIds: [memoryId], reason: "rewrite requires transcript evidence" };
      }
      const newTypeRaw = typeof (raw.newType ?? raw.new_type) === "string" ? String(raw.newType ?? raw.new_type).trim() : "";
      const newType = ALL_MEMORY_TYPES.includes(newTypeRaw as MemoryType)
        ? (newTypeRaw as MemoryType)
        : undefined;
      return {
        ok: true,
        memoryIds: [memoryId],
        reason: String(raw.reason ?? "Rewritten").trim() || "Rewritten",
        action: {
          kind: "rewrite",
          memoryId,
          newContent,
          newTitle: typeof (raw.newTitle ?? raw.new_title ?? raw.title) === "string" ? String(raw.newTitle ?? raw.new_title ?? raw.title).trim() || undefined : undefined,
          newDetail: typeof (raw.newDetail ?? raw.new_detail ?? raw.detail) === "string" ? String(raw.newDetail ?? raw.new_detail ?? raw.detail).trim() || undefined : undefined,
          newType,
          newSubject: typeof (raw.newSubject ?? raw.new_subject ?? raw.subject) === "string" ? String(raw.newSubject ?? raw.new_subject ?? raw.subject).trim() || undefined : undefined,
          links: Array.isArray(raw.links) ? normalizeTopicLinks(raw.links as string[]) : undefined,
          evidence,
          verified: typeof raw.verified === "boolean" ? raw.verified : true,
          reason: String(raw.reason ?? "Rewritten").trim() || "Rewritten",
        },
      };
    }
    case "merge": {
      const rawIds = raw.sourceMemoryIds ?? raw.source_memory_ids ?? raw.memoryIds ?? raw.memory_ids ?? raw.ids;
      const sourceMemoryIds = Array.isArray(rawIds)
        ? [...new Set(rawIds.map((id) => String(id ?? "").trim()).filter(Boolean))]
        : [];
      const mergedContent = String(raw.mergedContent ?? raw.merged_content ?? raw.newContent ?? raw.content ?? raw.value ?? "").trim();
      const evidence = String(raw.evidence ?? raw.reason ?? "").trim();
      if (sourceMemoryIds.length < 2) {
        return { ok: false, memoryIds: sourceMemoryIds, reason: "merge requires at least 2 sourceMemoryIds" };
      }
      if (!sourceMemoryIds.every(hasNode)) {
        return { ok: false, memoryIds: sourceMemoryIds, reason: "merge references unknown memoryId" };
      }
      if (sourceMemoryIds.some(isPinned)) {
        return { ok: false, memoryIds: sourceMemoryIds, reason: "merge cannot archive pinned memories" };
      }
      if (!mergedContent || !evidence) {
        return { ok: false, memoryIds: sourceMemoryIds, reason: "merge requires mergedContent and evidence" };
      }
      const typeRaw = typeof raw.type === "string" && raw.type !== rawKind ? raw.type.trim() : "";
      const type = ALL_MEMORY_TYPES.includes(typeRaw as MemoryType) ? (typeRaw as MemoryType) : undefined;
      return {
        ok: true,
        memoryIds: sourceMemoryIds,
        reason: String(raw.reason ?? "Merged").trim() || "Merged",
        action: {
          kind: "merge",
          sourceMemoryIds,
          mergedContent,
          title: typeof raw.title === "string" ? raw.title.trim() || undefined : undefined,
          detail: typeof raw.detail === "string" ? raw.detail.trim() || undefined : undefined,
          type,
          subject: typeof raw.subject === "string" ? raw.subject.trim() || undefined : undefined,
          links: Array.isArray(raw.links) ? normalizeTopicLinks(raw.links as string[]) : undefined,
          evidence,
          verified: typeof raw.verified === "boolean" ? raw.verified : true,
          reason: String(raw.reason ?? "Merged").trim() || "Merged",
        },
      };
    }
    case "archive": {
      const memoryId = String(raw.memoryId ?? raw.memory_id ?? raw.id ?? "").trim();
      if (!memoryId || !hasNode(memoryId)) {
        return { ok: false, memoryIds: memoryId ? [memoryId] : [], reason: `Unknown memoryId: ${memoryId}` };
      }
      if (isPinned(memoryId)) {
        return { ok: false, memoryIds: [memoryId], reason: "Pinned memory cannot be archived automatically" };
      }
      return {
        ok: true,
        memoryIds: [memoryId],
        reason: String(raw.reason ?? "Archived").trim() || "Archived",
        action: {
          kind: "archive",
          memoryId,
          reason: String(raw.reason ?? "Archived").trim() || "Archived",
          evidence: typeof raw.evidence === "string" ? raw.evidence.trim() || undefined : undefined,
        },
      };
    }
    case "upsert_topic": {
      const title = String(raw.title ?? "").trim();
      const slug = slugifyTopic(String(raw.slug ?? title));
      const summary = String(raw.summary ?? raw.value ?? "").trim();
      const detail = String(raw.detail ?? raw.content ?? summary).trim();
      const evidence = String(raw.evidence ?? raw.reason ?? "").trim();
      const rawSourceIds = raw.sourceMemoryIds ?? raw.source_memory_ids ?? raw.memoryIds ?? raw.memory_ids;
      const sourceMemoryIds = Array.isArray(rawSourceIds)
        ? [...new Set(rawSourceIds.map((id) => String(id ?? "").trim()).filter(Boolean))]
        : [];
      if (!title || !summary || !detail || !evidence) {
        return {
          ok: false,
          memoryIds: sourceMemoryIds,
          reason: "upsert_topic requires title, summary, detail, and evidence",
        };
      }
      if (sourceMemoryIds.some((id) => !hasNode(id))) {
        return { ok: false, memoryIds: sourceMemoryIds, reason: "upsert_topic references unknown sourceMemoryId" };
      }
      const archiveSources = Boolean(raw.archiveSources ?? raw.archive_sources) && !sourceMemoryIds.some(isPinned);
      return {
        ok: true,
        memoryIds: sourceMemoryIds,
        reason: String(raw.reason ?? "Upserted topic").trim() || "Upserted topic",
        action: {
          kind: "upsert_topic",
          slug,
          title,
          summary,
          detail,
          sourceMemoryIds,
          archiveSources,
          links: Array.isArray(raw.links) ? normalizeTopicLinks(raw.links as string[]) : undefined,
          evidence,
          reason: String(raw.reason ?? "Upserted topic").trim() || "Upserted topic",
        },
      };
    }
    case "propose_review": {
      const rawIds = raw.memoryIds ?? raw.memory_ids ?? (raw.memoryId ? [raw.memoryId] : []);
      const memoryIds = Array.isArray(rawIds)
        ? [...new Set(rawIds.map((id) => String(id ?? "").trim()).filter(Boolean))]
        : [];
      if (memoryIds.length === 0 || !memoryIds.every(hasNode)) {
        return { ok: false, memoryIds, reason: "propose_review requires valid memoryIds" };
      }
      return {
        ok: true,
        memoryIds,
        reason: String(raw.reason ?? "Proposed for review").trim() || "Proposed for review",
        action: {
          kind: "propose_review",
          memoryIds,
          suggestedContent: typeof (raw.suggestedContent ?? raw.suggested_content) === "string"
            ? String(raw.suggestedContent ?? raw.suggested_content).trim() || undefined
            : undefined,
          reason: String(raw.reason ?? "Proposed for review").trim() || "Proposed for review",
          evidence: typeof raw.evidence === "string" ? raw.evidence.trim() || undefined : undefined,
        },
      };
    }
    default: {
      const keys = Object.keys(raw).slice(0, 6).join(", ");
      return {
        ok: false,
        memoryIds: [],
        reason: `Unsupported dream action kind: "${rawKind || "(missing)"}" (keys: ${keys || "none"})`,
      };
    }
  }
}

async function nextVersionForPath(
  storage: StorageAdapter,
  userId: string,
  path: string
): Promise<number> {
  const all = await storage.readByPath(userId, path, true);
  if (all.length === 0) return 1;
  return Math.max(...all.map((row) => row.version)) + 1;
}

/**
 * Second-pass link healing: remove dangling links or repoint links whose target
 * path was superseded/renamed to an existing active path with matching slug.
 */
async function healDanglingTopicLinks(
  storage: StorageAdapter,
  userId: string,
  now: string
): Promise<number> {
  const active = await storage.list(userId, { includeArchived: false, limit: 500 });
  const activePathSet = new Set(active.map((n) => n.path));
  const pathBySlug = new Map<string, string>();
  for (const node of active) {
    const tail = node.path.split("/").pop()?.toLowerCase();
    if (tail && !pathBySlug.has(tail)) pathBySlug.set(tail, node.path);
  }

  let healed = 0;
  for (const node of active) {
    if (!node.links || node.links.length === 0) continue;
    let changed = false;
    const nextLinks: string[] = [];
    for (const link of node.links) {
      if (activePathSet.has(link)) {
        nextLinks.push(link);
        continue;
      }
      const tail = link.split("/").pop()?.toLowerCase();
      const repointed = tail ? pathBySlug.get(tail) : undefined;
      if (repointed && repointed !== node.path) {
        nextLinks.push(repointed);
        changed = true;
        healed += 1;
      } else {
        changed = true;
        healed += 1;
      }
    }
    if (changed) {
      await storage.update(userId, node.id, {
        links: [...new Set(nextLinks)],
        updatedAt: now,
      });
    }
  }
  return healed;
}

export async function executeDreamPass(
  deps: MoryDreamDeps,
  options: DreamPassOptions
): Promise<DreamPassResult> {
  const now = deps.now ? deps.now() : new Date().toISOString();
  const nowMs = parseMs(now) || Date.now();
  const trigger = options.trigger ?? "manual";
  const pinnedIds = new Set(options.pinnedIds ?? []);

  const allNodes = await deps.storage.list(options.userId, {
    includeArchived: false,
    limit: 500,
  });

  const candidates = selectDreamCandidates(allNodes, {
    ...options,
    nowMs,
  });

  const existingTopicPaths = allNodes
    .filter((n) => n.nodeKind === "topic" || n.memoryType === "topic")
    .map((n) => n.path);

  const batches = groupCandidatesIntoBatches(candidates, options.batchSize ?? 8);

  const result: DreamPassResult = {
    userId: options.userId,
    trigger,
    scannedCount: allNodes.length,
    selectedCount: candidates.length,
    batchCount: batches.length,
    keptCount: 0,
    rewrittenCount: 0,
    mergedCount: 0,
    archivedCount: 0,
    topicUpsertedCount: 0,
    proposedReviewCount: 0,
    rejectedCount: 0,
    healedLinksCount: 0,
    audit: [],
  };

  if (batches.length === 0) {
    return result;
  }

  for (const batchGroup of batches) {
    const nodes = batchGroup.candidates.map((c) => c.node);
    const nodesById = new Map(nodes.map((n) => [n.id, n]));
    const evidence = deps.loadEvidence ? await deps.loadEvidence(nodes) : [];
    const batchInput: DreamBatchInput = {
      userId: options.userId,
      clusterKey: batchGroup.clusterKey,
      candidates: batchGroup.candidates,
      evidence,
      existingTopicPaths,
      now,
    };

    const rawActions = await deps.dreamer(batchInput);
    const ctx: DreamGuardContext = {
      userId: options.userId,
      batch: batchInput,
      nodesById,
      pinnedIds,
    };

    const touchedIds = new Set<string>();

    for (const candidateAction of rawActions) {
      const guarded = deps.policyGuard ? deps.policyGuard(candidateAction, ctx) : candidateAction;
      const checked = validateDreamAction(guarded, ctx);
      if (!checked.ok || !checked.action) {
        result.rejectedCount += 1;
        result.audit.push({
          action: (candidateAction?.kind ?? "keep") as DreamAction["kind"],
          status: "rejected",
          memoryIds: checked.memoryIds,
          reason: checked.reason,
        });
        continue;
      }

      const action = checked.action;

      if (options.dryRun) {
        if (action.kind === "keep") result.keptCount += 1;
        else if (action.kind === "rewrite") result.rewrittenCount += 1;
        else if (action.kind === "merge") result.mergedCount += 1;
        else if (action.kind === "archive") result.archivedCount += 1;
        else if (action.kind === "upsert_topic") result.topicUpsertedCount += 1;
        else if (action.kind === "propose_review") result.proposedReviewCount += 1;

        const firstNode = checked.memoryIds[0] ? nodesById.get(checked.memoryIds[0]) : undefined;
        const preview =
          action.kind === "rewrite" ? action.newContent
          : action.kind === "merge" ? action.mergedContent
          : action.kind === "upsert_topic" ? action.summary
          : action.kind === "propose_review" ? (action.suggestedContent ?? firstNode?.value)
          : firstNode?.value;
        const path =
          action.kind === "upsert_topic" ? buildTopicPath(action.slug)
          : firstNode?.path;
        const title =
          action.kind === "upsert_topic" ? action.title
          : firstNode?.title;

        result.audit.push({
          action: action.kind,
          status: "dry_run",
          memoryIds: checked.memoryIds,
          path,
          title,
          preview,
          reason: checked.reason,
        });
        continue;
      }

      if (action.kind === "keep") {
        const node = nodesById.get(action.memoryId)!;
        touchedIds.add(node.id);
        await deps.storage.update(options.userId, node.id, {
          lastDreamedAt: now,
          verificationStatus: action.verified ? "confirmed" : node.verificationStatus,
          evidenceSummary: action.evidence ?? node.evidenceSummary,
          conflictFlag: action.verified ? false : node.conflictFlag,
          lifecycleState: action.verified && node.lifecycleState === "disputed" ? "active" : node.lifecycleState,
        });
        result.keptCount += 1;
        result.audit.push({
          action: "keep",
          status: "applied",
          memoryIds: [node.id],
          path: node.path,
          reason: action.reason,
        });
        continue;
      }

      if (action.kind === "archive") {
        const node = nodesById.get(action.memoryId)!;
        touchedIds.add(node.id);
        await deps.storage.archive(options.userId, [node.id]);
        result.archivedCount += 1;
        result.audit.push({
          action: "archive",
          status: "applied",
          memoryIds: [node.id],
          path: node.path,
          title: node.title,
          preview: node.value,
          reason: action.reason,
        });
        continue;
      }

      if (action.kind === "propose_review") {
        for (const id of action.memoryIds) touchedIds.add(id);
        await deps.onProposeReview?.(action, ctx);
        for (const id of action.memoryIds) {
          await deps.storage.update(options.userId, id, { lastDreamedAt: now });
        }
        const first = nodesById.get(action.memoryIds[0]);
        result.proposedReviewCount += 1;
        result.audit.push({
          action: "propose_review",
          status: "proposed",
          memoryIds: action.memoryIds,
          path: first?.path,
          title: first?.title,
          preview: action.suggestedContent ?? first?.value,
          reason: action.reason,
        });
        continue;
      }

      if (action.kind === "rewrite") {
        const oldNode = nodesById.get(action.memoryId)!;
        touchedIds.add(oldNode.id);
        const nextType = action.newType ?? (oldNode.memoryType as MemoryType);
        const nextSubject = action.newSubject ?? oldNode.subject;
        const nextPath = action.newType || action.newSubject
          ? normalizeMoryPath(`mory://${nextType}/${nextSubject}`)
          : oldNode.path;
        const nextVersion = await nextVersionForPath(deps.storage, options.userId, nextPath);
        const embedding = deps.embedder ? await deps.embedder(action.newContent) : oldNode.embedding;

        await deps.storage.archive(options.userId, [oldNode.id]);
        const created = await deps.storage.insert({
          ...oldNode,
          id: mkDreamId(),
          path: nextPath,
          memoryType: nextType,
          subject: nextSubject,
          title: action.newTitle ?? oldNode.title,
          value: action.newContent,
          detail: action.newDetail ?? oldNode.detail,
          nodeKind: nextType === "topic" ? "topic" : oldNode.nodeKind ?? "atomic",
          links: action.links ?? oldNode.links,
          embedding,
          version: nextVersion,
          supersedes: oldNode.id,
          conflictFlag: false,
          lifecycleState: "active",
          archivedAt: undefined,
          verificationStatus: action.verified === false ? "unverified" : "confirmed",
          evidenceSummary: action.evidence,
          updatedAt: now,
          lastDreamedAt: now,
        });

        result.rewrittenCount += 1;
        result.audit.push({
          action: "rewrite",
          status: "applied",
          memoryIds: [oldNode.id],
          createdMemoryId: created.id,
          path: created.path,
          title: created.title,
          preview: created.value,
          reason: action.reason,
        });
        continue;
      }

      if (action.kind === "merge") {
        const sources = action.sourceMemoryIds.map((id) => nodesById.get(id)!);
        for (const src of sources) touchedIds.add(src.id);
        const primary = sources.slice().sort((a, b) => b.importance - a.importance || b.confidence - a.confidence)[0];
        const nextType = action.type ?? (primary.memoryType as MemoryType);
        const nextSubject = action.subject ?? primary.subject;
        const nextPath = action.type || action.subject
          ? normalizeMoryPath(`mory://${nextType}/${nextSubject}`)
          : primary.path;
        const nextVersion = await nextVersionForPath(deps.storage, options.userId, nextPath);
        const embedding = deps.embedder ? await deps.embedder(action.mergedContent) : primary.embedding;
        const mergedLinks = normalizeTopicLinks([
          ...(action.links ?? []),
          ...sources.flatMap((s) => s.links ?? []),
        ]);

        await deps.storage.archive(options.userId, sources.map((s) => s.id));
        const created = await deps.storage.insert({
          ...primary,
          id: mkDreamId(),
          path: nextPath,
          memoryType: nextType,
          subject: nextSubject,
          title: action.title ?? primary.title,
          value: action.mergedContent,
          detail: action.detail ?? primary.detail,
          nodeKind: nextType === "topic" ? "topic" : primary.nodeKind ?? "atomic",
          links: mergedLinks.length > 0 ? mergedLinks : undefined,
          confidence: Math.min(1, Math.max(...sources.map((s) => s.confidence))),
          importance: Math.min(1, Math.max(...sources.map((s) => s.importance))),
          accessCount: sources.reduce((sum, s) => sum + s.accessCount, 0),
          injectionCount: sources.reduce((sum, s) => sum + s.injectionCount, 0),
          embedding,
          version: nextVersion,
          supersedes: primary.id,
          conflictFlag: false,
          lifecycleState: "active",
          archivedAt: undefined,
          verificationStatus: action.verified === false ? "unverified" : "confirmed",
          evidenceSummary: action.evidence,
          updatedAt: now,
          lastDreamedAt: now,
        });

        result.mergedCount += 1;
        result.audit.push({
          action: "merge",
          status: "applied",
          memoryIds: action.sourceMemoryIds,
          createdMemoryId: created.id,
          path: created.path,
          title: created.title,
          preview: created.value,
          reason: action.reason,
        });
        continue;
      }

      if (action.kind === "upsert_topic") {
        const topicPath = buildTopicPath(action.slug);
        const existingTopics = await deps.storage.readByPath(options.userId, topicPath, false);
        const prev = existingTopics[0];
        const nextVersion = await nextVersionForPath(deps.storage, options.userId, topicPath);
        const embedding = deps.embedder
          ? await deps.embedder(`${action.title}\n${action.summary}\n${action.detail}`)
          : prev?.embedding;

        if (prev) {
          await deps.storage.archive(options.userId, [prev.id]);
        }
        const sourceIds = action.sourceMemoryIds ?? [];
        for (const id of sourceIds) touchedIds.add(id);
        if (action.archiveSources && sourceIds.length > 0) {
          await deps.storage.archive(options.userId, sourceIds);
        }

        const primarySource = sourceIds.length > 0 ? nodesById.get(sourceIds[0]) : undefined;
        const created = await deps.storage.insert({
          id: mkDreamId(),
          userId: options.userId,
          path: topicPath,
          domain: prev?.domain ?? primarySource?.domain,
          memoryType: "topic",
          subject: slugifyTopic(action.slug),
          title: action.title,
          value: action.summary,
          detail: action.detail,
          nodeKind: "topic",
          links: action.links && action.links.length > 0 ? action.links : prev?.links,
          confidence: Math.max(prev?.confidence ?? 0.85, 0.85),
          importance: Math.max(prev?.importance ?? 0.8, 0.8),
          utility: Math.max(prev?.utility ?? 0.85, 0.85),
          accessCount: prev?.accessCount ?? 0,
          injectionCount: prev?.injectionCount ?? 0,
          createdAt: prev?.createdAt ?? now,
          updatedAt: now,
          lastAccessedAt: prev?.lastAccessedAt,
          lastInjectedAt: prev?.lastInjectedAt,
          embedding,
          version: nextVersion,
          supersedes: prev?.id,
          conflictFlag: false,
          lifecycleState: "active",
          archivedAt: undefined,
          verificationStatus: "confirmed",
          evidenceSummary: action.evidence,
          lastDreamedAt: now,
        });

        if (!existingTopicPaths.includes(topicPath)) {
          existingTopicPaths.push(topicPath);
        }
        result.topicUpsertedCount += 1;
        result.audit.push({
          action: "upsert_topic",
          status: "applied",
          memoryIds: sourceIds,
          createdMemoryId: created.id,
          path: created.path,
          title: created.title,
          preview: created.value,
          reason: action.reason,
        });
      }
    }

    // Mark untouched candidates in this batch as dreamed so cooldown takes effect
    if (!options.dryRun) {
      for (const node of nodes) {
        if (!touchedIds.has(node.id)) {
          await deps.storage.update(options.userId, node.id, { lastDreamedAt: now });
        }
      }
    }
  }

  if (!options.dryRun && (result.topicUpsertedCount > 0 || result.archivedCount > 0 || result.mergedCount > 0)) {
    result.healedLinksCount = await healDanglingTopicLinks(deps.storage, options.userId, now);
  }

  return result;
}
