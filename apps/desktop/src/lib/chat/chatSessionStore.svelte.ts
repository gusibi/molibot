import { toStore } from "svelte/store";
import {
  SessionRuntimeRegistry,
  type SessionRuntimeDeps,
  type SessionRuntimeEntry,
  type TranscriptLoad
} from "./sessionRuntimeRegistry.svelte";
import {
  SessionDraftStore,
  type SessionDraft,
  agentDraftKey,
  composerDraftKey,
  sessionDraftKey
} from "./sessionDraftStore";
import type { ConversationLabels, UiMessage } from "./conversationController.svelte";
import type { SessionStatusDot } from "./sessionStatusDot";
import type {
  DesktopApprovalDecision,
  DesktopApprovalPrompt,
  DesktopConversationStep,
  DesktopSessionRun,
  DesktopSessionUsageSummary
} from "@molibot/desktop-contract";
import {
  createDesktopSession,
  listDesktopSessionRuns,
  loadDesktopSession,
  type DesktopActivityEntry
} from "../api";

/**
 * The chat session store (plan §4 / §5). Owns the per-session runtime registry
 * plus the "active session" the right pane is bound to, and bridges the active
 * entry's live turn state into a single Svelte store (`state`) so the legacy
 * `$:` ChatView can subscribe (`$chatStore.state`) exactly the way it used to
 * subscribe to a single controller's `view` store. The registry — not this
 * store — is the source of truth for per-session transcript/error/status; this
 * store only projects the active entry plus sidebar status dots and exposes the
 * high-level actions (select / new draft / send / stop / resolveApproval /
 * reconnect).
 *
 * Reactivity rule (plan §5 / memory `desktop-controller-legacy-reactivity`):
 * legacy `$:` cannot track runes `$state` directly, so every value the legacy
 * template needs is exposed through the `state` store, whose getter tracks the
 * active entry's `$state` fields, the active-key signal, the draft flags, AND
 * every entry's status dot (so background status changes refresh the sidebar).
 */

export interface ChatSessionStoreDeps {
  endpoint(): string;
  modelReady(): boolean;
  labels(): ConversationLabels;
  /** Loads a session transcript; may ride the server usage summary. */
  loadTranscript(profileId: string, sessionId: string): Promise<UiMessage[] | TranscriptLoad>;
  /** Lightweight ledger-only usage refresh while a turn runs. */
  loadUsage?(profileId: string, sessionId: string): Promise<DesktopSessionUsageSummary | null>;
  /** Re-fetch the sidebar's expanded-channel list after a turn/session change. */
  refreshSidebar?(): Promise<void>;
  /** Post-mutation hook (e.g. scroll to bottom). */
  afterMutate?(profileId: string, sessionId: string): void;
  /** Notifies the host that a brand-new session was just created (so it can
   * refresh the sidebar / write the last-bot preference). */
  onSessionCreated?(profileId: string, sessionId: string, agentId?: string): void;
  /** Fires the instant a draft session gets its id, BEFORE the first turn snapshots
   * its context. The host uses this to seed the new session's model so the very
   * first message runs on the model picked while still in draft mode. */
  onDraftSessionCreated?(profileId: string, sessionId: string, draft: SessionDraft): void | Promise<void>;
  resolveModel?(profileId: string, sessionId: string): string | undefined;
}

export interface ChatSessionState {
  activeSessionId: string;
  activeProfileId: string;
  draftMode: boolean;
  draftProfileId: string;
  /** Agent the new-conversation draft belongs to; empty for profile drafts. */
  draftAgentId: string;
  messages: UiMessage[];
  /** Active session's server-summed usage; null until its transcript load reports it. */
  usage: DesktopSessionUsageSummary | null;
  error: string;
  sending: boolean;
  streamingText: string;
  streamingThinking: string;
  activity: string;
  activities: DesktopActivityEntry[];
  liveSteps: DesktopConversationStep[];
  pendingApproval: DesktopApprovalPrompt | null;
  pendingApprovals: DesktopApprovalPrompt[];
  resolvingApprovalId: string | null;
  queue: string[];
  statusDots: Map<string, SessionStatusDot>;
}

function buildDots(entries: SessionRuntimeEntry[]): Map<string, SessionStatusDot> {
  const dots = new Map<string, SessionStatusDot>();
  for (const entry of entries) {
    const dot = entry.statusDot;
    if (dot) dots.set(entry.key, dot);
  }
  return dots;
}

export class ChatSessionStore {
  readonly draftStore = new SessionDraftStore();
  readonly registry = new SessionRuntimeRegistry(this.draftStore);

  /** True when the right pane shows the not-yet-persisted new-conversation draft. */
  draftMode = $state(false);
  /** Transport profile for the new-conversation draft. */
  draftProfileId = $state("");
  /** Agent the draft will create its Session under; never parsed from a profile id. */
  draftAgentId = $state("");

  private selectionRevision = 0;
  private deps: ChatSessionStoreDeps | null = null;

  init(deps: ChatSessionStoreDeps): void {
    this.deps = deps;
    const registryDeps: SessionRuntimeDeps = {
      endpoint: () => deps.endpoint(),
      modelReady: () => deps.modelReady(),
      labels: () => deps.labels(),
      loadTranscript: (profileId, sessionId) => deps.loadTranscript(profileId, sessionId),
      loadUsage: deps.loadUsage ? (profileId, sessionId) => deps.loadUsage!(profileId, sessionId) : undefined,
      refreshSessions: () => deps.refreshSidebar?.() ?? Promise.resolve(),
      afterMutate: (profileId, sessionId) => deps.afterMutate?.(profileId, sessionId),
      modelKey: deps.resolveModel ? (profileId, sessionId) => deps.resolveModel!(profileId, sessionId) : undefined
    };
    this.registry.init(registryDeps);
  }

  /**
   * Single reactive snapshot for the legacy `$:` ChatView. Re-evaluates when the
   * active session changes, the active controller's turn state mutates, the
   * draft flags change, or any entry's status dot changes (background runs).
   */
  readonly state = toStore<ChatSessionState>(() => {
    const entry = this.registry.active;
    const controller = entry?.controller;
    return {
      activeSessionId: entry?.sessionId ?? "",
      activeProfileId: entry?.profileId ?? (this.draftMode ? this.draftProfileId : ""),
      draftMode: this.draftMode,
      draftProfileId: this.draftProfileId,
      draftAgentId: this.draftAgentId,
      messages: entry?.messages ?? [],
      usage: entry?.usage ?? null,
      error: entry?.error ?? "",
      sending: controller?.sending ?? false,
      streamingText: controller?.streamingText ?? "",
      streamingThinking: controller?.streamingThinking ?? "",
      activity: controller?.activity ?? "",
      activities: controller?.activities ?? [],
      liveSteps: controller?.liveSteps ?? [],
      pendingApproval: controller?.pendingApproval ?? null,
      pendingApprovals: controller?.pendingApprovals ?? [],
      resolvingApprovalId: controller?.resolvingApprovalId ?? null,
      queue: controller?.queue ?? [],
      statusDots: buildDots(this.registry.list())
    };
  });

  /** Opens an existing session: ensures its pinned controller, marks it active
   * (clearing any background terminal unread dot for it), and reloads its
   * transcript. Switching never touches any other entry's in-flight turn. */
  async selectSession(profileId: string, sessionId: string): Promise<void> {
    if (!profileId || !sessionId) return;
    this.selectionRevision += 1;
    this.draftMode = false;
    const entry = this.registry.getOrCreate(profileId, sessionId);
    this.registry.setActive(profileId, sessionId);
    // A pending approval whose card was missed (stream drop, stopped turn, app
    // restart) must reappear the moment its session is opened — the operator
    // cannot act on it anywhere else.
    void entry.controller.adoptPendingApproval();
    await entry.reloadFromServer();
  }

  /** Enters the not-yet-persisted new-conversation draft (plan §6.1). */
  newConversationDraft(defaultProfileId: string, agentId = ""): void {
    this.selectionRevision += 1;
    this.registry.clearActive();
    this.draftMode = true;
    this.draftProfileId = defaultProfileId;
    this.draftAgentId = agentId;
    if (agentId) this.draftStore.setAgentTarget(agentDraftKey(agentId), agentId);
  }

  /**
   * Sends a turn. In draft mode the first message creates the session (plan
   * §6.1): createDesktopSession → registry.getOrCreate → setActive → send. For
   * an existing session the pinned controller handles it. The composer text/
   * files are passed in explicitly by the host; the new-conversation draft is
   * cleared here once the session exists. `onDraftActivated` gives the caller
   * the new draft key for recovering the input if submission is rejected.
   */
  async send(text: string, files: File[], onDraftActivated?: (draftKey: string) => void): Promise<void> {
    const deps = this.deps;
    if (!deps) return;
    const endpoint = deps.endpoint();
    if (!endpoint) return;
    const content = text.trim();
    if (!content && files.length === 0) return;

    if (this.draftMode || !this.registry.active) {
      const profileId = this.draftProfileId;
      if (!profileId) return;
      const draftKey = this.draftAgentId ? agentDraftKey(this.draftAgentId) : composerDraftKey("", profileId);
      const draft = { ...this.draftStore.get(draftKey), files: [...files] };
      this.draftStore.update(draftKey, { text: "", files: [] });
      const revision = this.selectionRevision;
      const created = await createDesktopSession(endpoint, profileId, draft.agentId);
      const selectedThinking = draft.thinkingLevel;
      this.draftStore.setThinking(sessionDraftKey(profileId, created.id), selectedThinking);
      const entry = this.registry.getOrCreate(profileId, created.id);
      // Persist draft-scoped routing before activating/sending. If this fails,
      // the caller keeps the draft text and can retry instead of creating a
      // conversation that only appears to remember its selected model.
      await deps.onDraftSessionCreated?.(profileId, created.id, draft);
      const currentDraft = this.draftStore.get(draftKey);
      // Only treat real user edits (new text or attachments) as a replacement
      // draft; reactive metadata syncs (permissionMode / thinkingLevel) during
      // async session creation must not block navigating into the new session.
      const unchangedDraft = !currentDraft.text.trim() && currentDraft.files.length === 0;
      const stillSelected = unchangedDraft && revision === this.selectionRevision && this.draftMode && this.draftProfileId === profileId && this.draftAgentId === (draft.agentId ?? "") && !this.registry.active;
      if (stillSelected) {
        this.registry.setActive(profileId, created.id);
        this.draftMode = false;
        onDraftActivated?.(sessionDraftKey(profileId, created.id));
      }
      if (unchangedDraft) this.draftStore.clear(draftKey);
      // Surface the new conversation in the sidebar the instant it exists, not
      // after the first (possibly long) turn settles. Previously this fired only
      // once `controller.send` resolved, so a running first turn — whose title
      // summarizer may not return, or fail entirely — left the sidebar showing
      // only older sessions. The host reconciles the placeholder title on the
      // next refresh (title summarizer event / turn complete).
      deps.onSessionCreated?.(profileId, created.id, created.agentId);
      await entry.controller.send({ message: content, files });
      return;
    }
    await this.registry.active.controller.send({ message: content, files });
  }

  /** Queues a follow-up against the active session's controller. */
  enqueueFollowUp(text: string): boolean {
    const controller = this.registry.active?.controller;
    if (!controller) return false;
    return controller.enqueue(text);
  }

  removeQueued(index: number): void {
    this.registry.active?.controller.removeQueued(index);
  }

  /** Injects a queued message into the active session's running turn. */
  async steerQueued(index: number): Promise<boolean> {
    return (await this.registry.active?.controller.steerQueued(index)) ?? false;
  }

  async stopActive(): Promise<void> {
    await this.registry.active?.controller.stop();
  }

  /** Re-fetches the active session transcript; used after a Session fork or
   * to recover when an optimistic message id was not present on the server. */
  async reloadActive(): Promise<void> {
    await this.registry.active?.reloadFromServer();
  }

  /** Clears the active session's turn-error banner (dismiss button). */
  clearActiveError(): void {
    this.registry.active?.clearError();
  }

  setActiveError(message: string): void {
    this.registry.active?.setError(message);
  }

  async resolveApproval(decision: DesktopApprovalDecision): Promise<void> {
    await this.registry.active?.controller.resolveApproval(decision);
  }

  async resumeActivePlan(planId: string): Promise<void> {
    await this.registry.active?.controller.resumePlan(planId);
  }

  /** Disposes a specific session's runtime (e.g. after it was deleted). */
  disposeSession(profileId: string, sessionId: string): void {
    this.registry.dispose(profileId, sessionId);
  }

  /**
   * Reconnect recovery (plan §11). A crashed/disconnected Desktop can't resume
   * the dead SSE stream of a server-side run, but the server keeps the run alive
   * and will persist its answer. Rather than aborting the orphan (the old
   * behaviour, which discarded an in-flight reply), adopt each orphan into its
   * session and let the controller recover to the final result; the user can
   * still Stop it. Runs this Desktop is actively driving are left alone. Returns
   * the count of runs now being recovered.
   */
  async reconnect(): Promise<number> {
    const deps = this.deps;
    if (!deps) return 0;
    const endpoint = deps.endpoint();
    if (!endpoint) return 0;
    let runs: DesktopSessionRun[] = [];
    try {
      const res = await listDesktopSessionRuns(endpoint, AbortSignal.timeout(5_000));
      runs = res.runs;
    } catch {
      return 0;
    }
    if (this.deps !== deps || deps.endpoint() !== endpoint) return 0;
    let recovering = 0;
    for (const run of runs) {
      if (!run.profileId || !run.sessionId || !run.runId) continue;
      const existing = this.registry.get(run.profileId, run.sessionId);
      if (existing?.controller.sending) continue;
      const entry = this.registry.getOrCreate(run.profileId, run.sessionId);
      void entry.controller.recoverRunningTurn();
      recovering += 1;
    }
    return recovering;
  }

  disposeAll(): void {
    this.registry.disposeAll();
    this.draftMode = false;
    this.draftProfileId = "";
    this.draftAgentId = "";
  }
}
