// Memory settings — state + orchestration.
import { loadDesktopMemory, loadDesktopMemoryRejections, runDesktopMemoryAction } from "../api";
import type {
  DesktopMemoryCandidate,
  DesktopMemoryDreamReport,
  DesktopMemoryItem,
  DesktopMemoryProfile,
  DesktopMemoryRejection,
  DesktopMemorySummary
} from "@molibot/desktop-contract";
import { session, setError } from "./session.svelte";

export const memoryStore = $state({
  memory: null as DesktopMemorySummary | null,
  loading: false,
  endpoint: "",
  items: [] as DesktopMemoryItem[],
  profile: null as DesktopMemoryProfile | null,
  candidates: [] as DesktopMemoryCandidate[],
  candidateEdit: null as DesktopMemoryCandidate | null,
  candidateSaveError: "",
  candidateActionError: "",
  memoryEdit: null as DesktopMemoryItem | null,
  memoryVersions: [] as DesktopMemoryItem[],
  sourcePreview: null as null | { sessionId: string; messages: Array<{ id: string; role: string; content: string; createdAt: string; selected: boolean }> },
  rejections: [] as DesktopMemoryRejection[],
  dreamReport: null as DesktopMemoryDreamReport | null,
  dreamError: "",
  channel: "",
  userId: "",
  query: "",
  allScopes: true,
  busyAction: "",
  actionMessage: "",
  rejectionQuery: "",
  rejectionsLoading: false,
  rejectionsError: false
});

let memoryLoadGeneration = 0;

export async function loadMemory(endpoint: string): Promise<void> {
  const generation = ++memoryLoadGeneration;
  const endpointChanged = memoryStore.endpoint !== endpoint;
  memoryStore.endpoint = endpoint;
  memoryStore.loading = true;
  if (endpointChanged) {
    memoryStore.memory = null;
    memoryStore.items = [];
    memoryStore.profile = null;
    memoryStore.candidates = [];
    memoryStore.candidateActionError = "";
    memoryStore.rejections = [];
    memoryStore.rejectionsError = false;
  }
  session.error = "";
  const summaryPromise = loadDesktopMemory(endpoint);
  const recordPromise = runDesktopMemoryAction(endpoint, { action: "list", allScopes: true, limit: 200 });
  const candidatePromise = runDesktopMemoryAction(endpoint, { action: "list-candidates", limit: 200 });
  const profilePromise = runDesktopMemoryAction(endpoint, { action: "profile", includeOwner: true, includeAgentSelf: true });
  const secondaryPromise = Promise.allSettled([recordPromise, candidatePromise]);
  try {
    const summary = await summaryPromise;
    if (generation !== memoryLoadGeneration) return;
    memoryStore.memory = summary;
    memoryStore.loading = false;

    const [records, candidates] = await secondaryPromise;
    if (generation !== memoryLoadGeneration) return;
    if (records.status === "fulfilled") memoryStore.items = records.value.items ?? [];
    if (candidates.status === "fulfilled") memoryStore.candidates = candidates.value.candidates ?? [];

    // The LLM-synthesized profile is the slowest dataset. Let records and
    // candidates paint the overview first, then settle the profile on its own
    // so a slow or failed synthesis never blanks the rest of the page.
    try {
      const profile = await profilePromise;
      if (generation !== memoryLoadGeneration) return;
      memoryStore.profile = profile.profile ?? null;
    } catch {
      // Profile synthesis is best-effort: a failure leaves the overview showing
      // records/candidates without a synthesized summary, not a blank page.
    }
  } catch (cause) {
    if (generation !== memoryLoadGeneration) return;
    memoryStore.endpoint = "";
    setError(cause);
  } finally {
    if (generation === memoryLoadGeneration) memoryStore.loading = false;
  }
}

export async function refreshMemoryRejections(): Promise<void> {
  const endpoint = session.endpoint;
  if (!endpoint || memoryStore.rejectionsLoading) return;
  memoryStore.rejectionsLoading = true;
  memoryStore.rejectionsError = false;
  try {
    const result = await loadDesktopMemoryRejections(endpoint);
    if (session.endpoint === endpoint) memoryStore.rejections = result.items;
  } catch {
    if (session.endpoint === endpoint) memoryStore.rejectionsError = true;
  } finally {
    memoryStore.rejectionsLoading = false;
  }
}

export async function openMemorySource(source: { sessionId: string; conversationMessageId: string }): Promise<void> {
  if (!session.endpoint) return;
  try {
    const result = await runDesktopMemoryAction(session.endpoint, { action: "source", sessionId: source.sessionId, messageId: source.conversationMessageId });
    memoryStore.sourcePreview = { sessionId: source.sessionId, messages: result.sourceMessages ?? [] };
  } catch (cause) { setError(cause); }
}

export function beginCandidateEdit(candidate: DesktopMemoryCandidate): void {
  memoryStore.candidateSaveError = "";
  memoryStore.candidateEdit = { ...candidate, sources: candidate.sources.map((source) => ({ ...source })) };
}

export async function confirmMemoryCandidate(candidate: DesktopMemoryCandidate, keepExisting = false): Promise<void> {
  const endpoint = session.endpoint;
  if (!endpoint || memoryStore.busyAction) return;
  memoryStore.busyAction = candidate.id;
  session.error = "";
  memoryStore.candidateSaveError = "";
  memoryStore.candidateActionError = "";
  try {
    const { candidate: saved } = await runDesktopMemoryAction(endpoint, {
      action: keepExisting ? "keep-existing-candidate" : "confirm-candidate",
      id: candidate.id, expectedUpdatedAt: candidate.updatedAt,
      ...(!keepExisting ? {
        content: candidate.value, namespace: candidate.namespace, domain: candidate.domain,
        type: candidate.type, subject: candidate.subject, confidence: candidate.confidence, reason: candidate.reason
      } : {})
    });
    const succeeded = keepExisting ? saved?.status === "kept"
      : (saved?.status === "confirmed" || saved?.status === "edited-then-confirmed") && Boolean(saved.confirmedMemoryId);
    if (!succeeded) {
      throw new Error(session.text.homeMemoryChanged);
    }
    memoryStore.candidates = memoryStore.candidates.filter((item) => item.id !== candidate.id);
    memoryStore.candidateEdit = null;
    memoryStore.actionMessage = keepExisting ? session.text.memoryCandidateKept : session.text.memoryCandidateConfirmed;
    memoryStore.busyAction = "";
    await refreshMemoryRecords();
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : session.text.homeMemoryChanged;
    if (memoryStore.candidateEdit?.id === candidate.id) {
      memoryStore.candidateSaveError = message;
    } else {
      memoryStore.candidateActionError = message;
    }
  } finally { memoryStore.busyAction = ""; }
}

export async function ignoreMemoryCandidate(candidate: DesktopMemoryCandidate): Promise<void> {
  const endpoint = session.endpoint;
  if (!endpoint || memoryStore.busyAction) return;
  memoryStore.busyAction = candidate.id;
  session.error = "";
  memoryStore.candidateActionError = "";
  try {
    await runDesktopMemoryAction(endpoint, { action: "ignore-candidate", id: candidate.id });
    memoryStore.candidates = memoryStore.candidates.filter((item) => item.id !== candidate.id);
    memoryStore.candidateEdit = null;
    memoryStore.actionMessage = session.text.memoryCandidateIgnored;
  } catch (cause) {
    memoryStore.candidateActionError = cause instanceof Error ? cause.message : String(cause);
  } finally { memoryStore.busyAction = ""; }
}

export async function refreshMemoryRecords(): Promise<void> {
  const endpoint = session.endpoint;
  if (!endpoint || memoryStore.busyAction) return;
  memoryStore.busyAction = "search";
  session.error = "";
  try {
    const result = await runDesktopMemoryAction(endpoint, { action: memoryStore.query.trim() ? "search" : "list", channel: memoryStore.channel, userId: memoryStore.userId, allScopes: memoryStore.allScopes, query: memoryStore.query.trim(), limit: 200 });
    memoryStore.items = result.items ?? [];
  } catch (cause) {
    setError(cause);
  } finally {
    memoryStore.busyAction = "";
  }
}

export async function runMemoryMaintenance(
  action: "sync" | "flush" | "compact" | "backfill-embeddings" | "migrate-json-file"
): Promise<void> {
  const endpoint = session.endpoint;
  if (!endpoint || memoryStore.busyAction) return;
  memoryStore.busyAction = action;
  session.error = "";
  try {
    const result = await runDesktopMemoryAction(endpoint, {
      action,
      channel: memoryStore.channel,
      userId: memoryStore.userId,
      allScopes: memoryStore.allScopes
    });
    memoryStore.actionMessage = `${action}: ${JSON.stringify(result.sync ?? result.result ?? {})}`;
    const refreshed = await runDesktopMemoryAction(endpoint, { action: "list", channel: memoryStore.channel, userId: memoryStore.userId, allScopes: memoryStore.allScopes, limit: 200 });
    memoryStore.items = refreshed.items ?? [];
  } catch (cause) {
    setError(cause);
  } finally {
    memoryStore.busyAction = "";
  }
}

export async function regenerateMemoryProfile(): Promise<void> {
  const endpoint = session.endpoint;
  if (!endpoint || memoryStore.busyAction) return;
  memoryStore.busyAction = "profile-regenerate";
  session.error = "";
  try {
    const response = await runDesktopMemoryAction(endpoint, {
      action: "profile",
      includeOwner: true,
      includeAgentSelf: true,
      force: true
    });
    if (response.profile) {
      memoryStore.profile = response.profile;
    }
  } catch (cause) {
    setError(cause);
  } finally {
    memoryStore.busyAction = "";
  }
}

export async function runMemoryDream(options: { force?: boolean; dryRun?: boolean; limit?: number } = {}): Promise<void> {
  const endpoint = session.endpoint;
  if (!endpoint || memoryStore.busyAction) return;
  memoryStore.busyAction = options.dryRun ? "dream-dry-run" : "dream";
  memoryStore.dreamError = "";
  session.error = "";
  try {
    const response = await runDesktopMemoryAction(endpoint, {
      action: "dream",
      channel: memoryStore.channel,
      userId: memoryStore.userId,
      allScopes: memoryStore.allScopes,
      force: options.force ?? true,
      dryRun: Boolean(options.dryRun),
      limit: options.limit ?? 24
    });
    if (response.dream) {
      memoryStore.dreamReport = response.dream;
    }
    if (!options.dryRun) {
      memoryStore.profile = null;
      await loadMemory(endpoint);
    }
  } catch (cause) {
    memoryStore.dreamError = cause instanceof Error ? cause.message : String(cause);
  } finally {
    memoryStore.busyAction = "";
  }
}

export async function saveMemoryItem(item: DesktopMemoryItem): Promise<void> {
  const endpoint = session.endpoint;
  if (!endpoint || memoryStore.busyAction) return;
  memoryStore.busyAction = item.id;
  try {
    const result = await runDesktopMemoryAction(endpoint, { action: "update", channel: item.channel, userId: item.externalUserId, id: item.id, content: item.content, tags: item.tags, expiresAt: item.expiresAt || null, pinned: item.pinned, allowInjection: item.allowInjection !== false });
    if (result.item) memoryStore.items = memoryStore.items.map((candidate) => candidate.id === item.id ? result.item! : candidate);
    memoryStore.memoryEdit = null;
    memoryStore.actionMessage = session.text.memoryUpdated;
  } catch (cause) {
    setError(cause);
  } finally {
    memoryStore.busyAction = "";
  }
}

export async function restoreMemoryState(item: DesktopMemoryItem): Promise<void> {
  const endpoint = session.endpoint;
  if (!endpoint || memoryStore.busyAction) return;
  memoryStore.busyAction = item.id;
  try {
    const result = await runDesktopMemoryAction(endpoint, { action: "restore-state", channel: item.channel, userId: item.externalUserId, id: item.id });
    if (result.item) {
      memoryStore.items = memoryStore.items.map((candidate) => candidate.id === item.id ? result.item! : candidate);
      memoryStore.profile = null;
      await loadMemory(endpoint);
    }
  } catch (cause) { setError(cause); } finally { memoryStore.busyAction = ""; }
}

export async function beginMemoryEdit(item: DesktopMemoryItem): Promise<void> {
  memoryStore.memoryEdit = { ...item, tags: [...item.tags] };
  memoryStore.memoryVersions = [];
  memoryStore.actionMessage = "";
  if (!session.endpoint) return;
  try {
    const result = await runDesktopMemoryAction(session.endpoint, { action: "versions", channel: item.channel, userId: item.externalUserId, id: item.id });
    memoryStore.memoryVersions = result.versions ?? [];
  } catch (cause) { setError(cause); }
}

export async function deleteMemoryItem(item: DesktopMemoryItem): Promise<void> {
  const endpoint = session.endpoint;
  if (!endpoint || memoryStore.busyAction || !window.confirm(session.text.memoryDeleteConfirm)) return;
  memoryStore.busyAction = item.id;
  try {
    await runDesktopMemoryAction(endpoint, { action: "forget", channel: item.channel, userId: item.externalUserId, id: item.id });
    memoryStore.items = memoryStore.items.filter((candidate) => candidate.id !== item.id);
    memoryStore.actionMessage = session.text.memoryDeleted;
  } catch (cause) {
    setError(cause);
  } finally {
    memoryStore.busyAction = "";
  }
}
