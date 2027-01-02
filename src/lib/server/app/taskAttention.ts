import type { EventExecutionLease } from "$lib/server/agent/eventsLeaseStore.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import { normalizeTimeZone } from "$lib/server/time.js";
import {
  attentionTitleFromInstruction,
  classifyTaskAttention,
  digestWindow,
  evaluateConditionalAttention,
  summarizeAttentionText,
  type AttentionItem,
  type AttentionSeverity
} from "./attentionPolicy.js";
import type { HomeNotificationStore } from "./homeNotifications.js";

const INTERNAL_KIND_LABELS: Record<string, string> = {
  "memory-reflection": "记忆反思",
  "memory-maintenance": "记忆维护",
  "daily-materials": "每日素材",
  "session-auto-archive": "会话归档",
  "session-trash-expiry": "回收站清理",
  "github-issues-poll": "GitHub Issues 轮询",
  "plugin-trigger": "插件轮询",
  "durable-execution": "持久执行"
};

/** Only signals that imply the owner may need to look; routine counts stay quiet. */
function attentionStructuredSignals(result: unknown): number {
  if (!result || typeof result !== "object") return 0;
  const r = result as Record<string, unknown>;
  let signals = 0;
  for (const key of ["failedTargets", "pendingReviewCount", "skillDraftCount", "failed"] as const) {
    const value = Number(r[key]);
    if (Number.isFinite(value) && value > 0) signals += value;
  }
  if (Array.isArray(r.createdFiles)) signals += r.createdFiles.filter(item => typeof item === "string" && item.trim()).length;
  return signals;
}

function taskLabelFromLease(lease: EventExecutionLease): string {
  try {
    const parsed = JSON.parse(lease.eventPayloadJson) as { internal?: { kind?: string }; text?: string; taskId?: string };
    if (parsed.internal?.kind) {
      return INTERNAL_KIND_LABELS[parsed.internal.kind] ?? parsed.internal.kind;
    }
    if (typeof parsed.text === "string" && parsed.text.trim()) {
      return attentionTitleFromInstruction(parsed.text, "自动任务");
    }
    if (typeof parsed.taskId === "string" && parsed.taskId.trim()) return parsed.taskId.trim();
  } catch { /* malformed payload falls back to the lease identity */ }
  return "自动任务";
}

export interface TaskAttentionDeps {
  homeNotifications: HomeNotificationStore;
  getSettings: () => RuntimeSettings;
  listFinishedSince: (sinceIso: string, limit?: number) => EventExecutionLease[];
  /** Read the final assistant answer of a finished task session, when available. */
  readResultText?: (executionId: string, sessionId: string) => string | undefined;
  /** Extra attention-worthy items from external sources (GitHub Actions, mail). */
  extraItems?: readonly AttentionItem[];
  now?: () => Date;
  /** Lookback window for finished leases; a 24h window covers the local day in any timezone. */
  lookbackMs?: number;
}

export interface DailyAttentionDigestResult {
  status: "disabled" | "silent" | "quiet_hours" | "daily_cap" | "source_cooldown" | "coalesced" | "delivered";
  localDate: string;
  items: AttentionItem[];
}

/**
 * Rebuilds (or creates) one daily attention-digest card from finished scheduled
 * tasks and optional external-source signals. Deterministic — no model call —
 * and silent when nothing needs the owner's attention.
 *
 * Existing task-result/task-failed cards for every run are intentionally
 * replaced by this single reconciled card: the pointer to the original run is
 * kept inside the item, so details remain reachable without duplicate noise.
 */
export function reconcileDailyAttentionDigest(deps: TaskAttentionDeps): DailyAttentionDigestResult {
  const now = deps.now?.() ?? new Date();
  const settings = deps.getSettings();
  const policy = settings.attentionDigest;
  const timezone = normalizeTimeZone(settings.timezone);
  const window = digestWindow(now, timezone, policy.quietHoursStart);
  const localDate = window.key;
  const dedupeKey = `attention-digest:owner:${localDate}`;
  if (!policy.enabled) return { status: "disabled", localDate, items: [] };

  const existing = deps.homeNotifications.getByDedupe(dedupeKey);
  if (existing?.status === "resolved") {
    return { status: "silent", localDate, items: [] };
  }

  const since = window.start.toISOString();
  const leases = policy.includeTaskResults ? deps.listFinishedSince(since, 300) : [];
  const items: AttentionItem[] = [];

  if (policy.includeTaskResults) {
    for (const lease of leases) {
      const finishedAt = lease.finishedAt ?? lease.startedAt;
      if (finishedAt && Date.parse(finishedAt) < window.start.getTime()) continue;
      // Direct text reminders already reached the user; they are fixed reminders,
      // not conditional attention suggestions.
      try {
        const parsed = JSON.parse(lease.eventPayloadJson) as { delivery?: string };
        if (parsed.delivery === "text") continue;
      } catch { /* inspect result normally */ }

      const failed = lease.status === "failed" || lease.status === "aborted" || lease.status === "interrupted";
      const resultText = deps.readResultText?.(lease.id, lease.sessionId) ?? "";
      const classification = classifyTaskAttention({
        status: failed ? "error" : "success",
        error: lease.lastError,
        resultText,
        structuredSignals: attentionStructuredSignals(lease.result)
      });
      if (!classification.worthAttention) continue;

      const title = taskLabelFromLease(lease);
      const summary = summarizeAttentionText(failed ? (lease.lastError ?? "") : resultText) || title;
      const severity: AttentionSeverity = classification.severity;
      items.push({
        source: lease.eventType === "periodic" || lease.eventType === "one-shot" ? "task" : "system",
        sourceKey: `lease:${lease.id}`,
        title,
        summary,
        severity,
        at: finishedAt,
        refId: lease.id,
        sessionId: lease.sessionId || undefined,
        taskId: lease.taskId || undefined
      });
    }
  }

  for (const item of deps.extraItems ?? []) {
    const atMs = Date.parse(item.at || now.toISOString());
    if (!Number.isFinite(atMs) || atMs < window.start.getTime() || atMs >= window.end.getTime()) continue;
    items.push(item);
  }

  // Stable order: newest first, then sourceKey to avoid churning the payload on reconcile.
  items.sort((a, b) => (Date.parse(b.at) - Date.parse(a.at)) || a.sourceKey.localeCompare(b.sourceKey));
  const unique = items.slice(0, 20);

  if (unique.length === 0) {
    if (existing && existing.status === "unread") deps.homeNotifications.resolveByDedupe(dedupeKey);
    return { status: "silent", localDate, items: [] };
  }

  const todayRows = deps.homeNotifications.list({ status: "all", limit: 200 });
  const deliveriesToday = todayRows.filter(row =>
    row.type === "attention-digest" &&
    digestWindow(new Date(row.createdAt), timezone, policy.quietHoursStart).key === localDate
  ).length;
  const lastDeliveredAt = new Map<string, string>();
  for (const row of todayRows) {
    if (row.type !== "attention-digest") continue;
    if (!lastDeliveredAt.has("daily-digest") || lastDeliveredAt.get("daily-digest")! < row.createdAt) {
      lastDeliveredAt.set("daily-digest", row.createdAt);
    }
    const sourceKeys = Array.isArray(row.payload.items)
      ? (row.payload.items as Array<{ sourceKey?: unknown }>).map(item => String(item.sourceKey ?? ""))
      : [];
    for (const key of sourceKeys) {
      if (key && (!lastDeliveredAt.has(key) || lastDeliveredAt.get(key)! < row.createdAt)) {
        lastDeliveredAt.set(key, row.createdAt);
      }
    }
  }

  // Updating an existing digest row is a coalesce, not a new conditional delivery.
  if (!existing) {
    const decision = evaluateConditionalAttention({
      now,
      timezone,
      policy,
      deliveriesToday,
      lastDeliveredAt,
      sourceKey: "daily-digest"
    });
    if (!decision.allow) {
      return { status: decision.reason === "allow" ? "silent" : decision.reason, localDate, items: unique };
    }
  }

  deps.homeNotifications.record({
    type: "attention-digest",
    dedupeKey,
    payload: {
      localDate,
      count: unique.length,
      items: unique
    }
  });
  return { status: existing ? "coalesced" : "delivered", localDate, items: unique };
}
