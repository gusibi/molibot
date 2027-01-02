<script lang="ts">
  import { SUPER_MOMO_CONTINUE_DEFAULT_OPTION } from "@molibot/shared/superMomo";
  import { tick, untrack } from "svelte";
  import { activeSuperMomoRequests, superMomoAvatarPose, type SuperMomoViewState } from "./viewState.svelte";
  import SuperMomoAvatar from "./SuperMomoAvatar.svelte";
  import { CHANNEL_LOGOS } from "../chat/channelBrand";
  import type { Translation } from "../i18n";
  import type {
    SuperMomoAttachmentRef,
    SuperMomoRequest,
    SuperMomoRequestGroup,
    SuperMomoTarget
  } from "@molibot/shared/superMomo";
  import Paperclip from "reicon-svelte/icons/Paperclip";
  import Profile from "reicon-svelte/icons/Profile";
  import TriangleWarning from "reicon-svelte/icons/TriangleWarning";
  import ChatInputArea from "../chat/ChatInputArea.svelte";
  import ChatMarkdown from "../chat/ChatMarkdown.svelte";
  import StreamingChatMarkdown from "../chat/StreamingChatMarkdown.svelte";
  import { inferAttachmentKind } from "../chat/composerAttachments";
  import { shouldSubmitComposer } from "../chat/composerInput";
  import Button from "../components/ui/Button.svelte";
  import OverflowMenu from "../components/ui/OverflowMenu.svelte";
  import WindowDragMask from "../WindowDragMask.svelte";
  import {
    decideSuperMomoApproval,
    loadSuperMomoHistory,
    loadSuperMomoState,
    stopSuperMomo,
    submitSuperMomo,
    waitForSuperMomoChange
  } from "../api";
  import type { DesktopAgentActivityItem, DesktopAgentActivityRunItem } from "@molibot/desktop-contract";
  import { AGENT_STEP_SLOW_MS, agentActionLabel, agentElapsedLabel, agentStepIsSlow } from "../chat/agentActivity";

  let {
    copy,
    endpoint,
    serviceReady,
    view,
    activities = [],
    formatTime = (iso: string) => iso,
    onOpenSession = () => {}
  }: {
    copy: Translation;
    endpoint: string;
    serviceReady: boolean;
    view: SuperMomoViewState;
    /** Live agent activity runs, used to show what a running task is doing right now. */
    activities?: DesktopAgentActivityItem[];
    formatTime?: (iso: string) => string;
    onOpenSession?: (input: { conversationId: string; agentId?: string; projectId?: string }) => void;
  } = $props();

  const stateView = $derived(view.stateView);
  const configView = $derived(view.configView);
  const avatarPose = $derived(superMomoAvatarPose(view));
  let loading = $state(true);
  let loadingMore = $state(false);
  let error = $state("");
  let statusFresh = $state(true);
  let pendingFiles = $state<File[]>([]);
  const viewingBotConversation = $derived(view.selectedScopeKey.startsWith("bot:"));

  let stream = $state<HTMLDivElement>();
  let chatInputArea = $state<ChatInputArea | null>(null);
  let stoppingId = $state("");
  let clarificationBusyId = $state("");
  let approvalBusyId = $state("");
  let offscreenCompleted = $state<{ requestId: string; text: string } | null>(null);
  let trackedStatuses = new Map<string, SuperMomoRequest["status"]>();
  let historyTracked = false;

  let generation = 0;
  let historyReset = 0;
  let disposed = false;
  let lastDataResetSeq = 0;
  let lastRefreshSeq = 0;

  const available = $derived(Boolean(endpoint) && serviceReady);
  const currentTasks = $derived.by(() => {
    const requests = activeSuperMomoRequests(stateView?.requests)
      .filter((request) => request.action !== "supplement" && request.action !== "steer");
    return [
      ...requests.filter(needsDecision),
      ...requests.filter((request) => !needsDecision(request))
    ];
  });

  function needsDecision(request: SuperMomoRequest): boolean {
    return request.status === "waiting_approval" || request.status === "needs_clarification";
  }

  const runBySession = $derived.by(() => {
    const map = new Map<string, DesktopAgentActivityRunItem>();
    for (const item of activities) {
      for (const run of item.runs ?? []) {
        if (run.status !== "working" || !run.sessionId) continue;
        const existing = map.get(run.sessionId);
        if (!existing || Date.parse(run.startedAt) > Date.parse(existing.startedAt)) map.set(run.sessionId, run);
      }
    }
    return map;
  });

  let clock = $state(Date.now());

  $effect(() => {
    const hasRunning = (stateView?.requests ?? []).some((request) => request.status === "running");
    if (!hasRunning) return;
    clock = Date.now();
    const timer = setInterval(() => (clock = Date.now()), 1_000);
    return () => clearInterval(timer);
  });

  function liveRunFor(request: SuperMomoRequest, group?: SuperMomoRequestGroup): DesktopAgentActivityRunItem | null {
    const ids = new Set<string>();
    if (request.sessionId) ids.add(request.sessionId);
    for (const attempt of group?.attempts ?? []) {
      if (attempt.sessionId && (attempt.status === "running" || attempt.status === "waiting_approval")) ids.add(attempt.sessionId);
    }
    for (const id of ids) {
      const run = runBySession.get(id);
      if (run) return run;
    }
    return null;
  }

  function liveStep(request: SuperMomoRequest, group?: SuperMomoRequestGroup): { label: string; elapsed: string; slow: boolean } {
    if (request.status !== "running") return { label: "", elapsed: "", slow: false };
    const run = liveRunFor(request, group);
    if (!run) {
      const started = Date.parse(request.timings?.startedAt ?? request.timings?.routedAt ?? "");
      if (!Number.isFinite(started)) return { label: copy.superMomoStillWorking, elapsed: "", slow: false };
      const ms = Math.max(0, clock - started);
      return {
        label: copy.superMomoStillWorking,
        elapsed: ms > 0 ? copy.agentStepElapsed.replace("{time}", agentElapsedLabel(ms, copy)) : "",
        slow: ms >= AGENT_STEP_SLOW_MS
      };
    }
    const action = run.currentAction;
    const active = Boolean(action && (action.status === "working" || action.status === "waiting"));
    const started = Date.parse(String((active ? action?.startedAt : run.startedAt) ?? ""));
    const ms = Number.isFinite(started) ? Math.max(0, clock - started) : 0;
    return {
      label: active ? (agentActionLabel(action, copy) || copy.superMomoStillWorking) : copy.superMomoStillWorking,
      elapsed: ms > 0 ? copy.agentStepElapsed.replace("{time}", agentElapsedLabel(ms, copy)) : "",
      slow: Boolean(active && agentStepIsSlow(action?.startedAt, clock))
    };
  }

  function sourceChannel(request: SuperMomoRequest): string {
    if (!request.scopeKey.startsWith("bot:")) return "";
    let channel = request.source && request.source !== "desktop" ? request.source : "";
    if (!channel) {
      try {
        channel = decodeURIComponent(request.scopeKey.split(":")[1] ?? "");
      } catch {
        channel = "";
      }
    }
    return channel;
  }

  function sourceLabel(request: SuperMomoRequest): string {
    if (!request.scopeKey.startsWith("bot:")) return "";
    const channel = sourceChannel(request);
    switch (channel) {
      case "feishu": return copy.channelFeishu;
      case "weixin": return copy.channelWeixin;
      case "telegram": return copy.channelTelegram;
      case "qq": return copy.channelQq;
      case "web": return copy.channelWeb;
      case "desktop": return copy.superMomoSourceDesktop;
      default: return channel || copy.channelWeb;
    }
  }

  /** Newest first by send time; the server pages across scopes by the same order. */
  function compareNewerFirst(left: SuperMomoRequest, right: SuperMomoRequest): number {
    const diff = Date.parse(right.createdAt) - Date.parse(left.createdAt);
    if (Number.isFinite(diff) && diff !== 0) return diff;
    return right.id.localeCompare(left.id);
  }

  function findGroup(groups: SuperMomoRequestGroup[], requestId: string): SuperMomoRequestGroup | undefined {
    for (const group of groups) {
      if (group.request.id === requestId) return group;
      const child = group.corrections && findGroup(group.corrections, requestId);
      if (child) return child;
    }
  }

  function activityLabel(request: SuperMomoRequest): string {
    if (request.status === "running") return copy.superMomoStillWorking;
    if (request.status === "waiting_approval") {
      const approval = findGroup(view.history, request.id)?.pendingApproval;
      return approval?.decisionStillValid === false ? copy.superMomoCheckApproval : copy.superMomoNeedsYourApproval;
    }
    if (request.status === "needs_clarification") return copy.superMomoNeedsYourInput;
    return requestStatusLabel(request.status, request.waitingReason);
  }

  async function openDecision(request: SuperMomoRequest): Promise<void> {
    const locate = () => [...(stream?.querySelectorAll<HTMLElement>("[data-momo-decision]") ?? [])]
      .find((element) => element.dataset.momoDecision === request.id);
    if (!locate()) {
      const byId = new Map((stateView?.requests ?? []).map((item) => [item.id, item]));
      let root = request;
      const seen = new Set<string>([root.id]);
      while (root.parentRequestId) {
        const parent = byId.get(root.parentRequestId);
        if (!parent || seen.has(parent.id)) break;
        seen.add(parent.id);
        root = parent;
      }
      view.watch.add(root.id);
      await loadStateAndHistory(true);
      await tick();
    }
    const destination = locate();
    if (!destination) {
      view.sendError = copy.superMomoDecisionUnavailable;
      return;
    }
    destination.scrollIntoView({ block: "nearest" });
    saveReading();
    destination.focus({ preventScroll: true });
  }

  const examples = $derived([
    { label: copy.superMomoGuidePlan, prompt: copy.superMomoGuidePlanPrompt },
    { label: copy.superMomoGuideCompare, prompt: copy.superMomoGuideComparePrompt },
    { label: copy.superMomoGuideNotes, prompt: copy.superMomoGuideNotesPrompt }
  ]);
  const inlineNotice = $derived(view.notice && !view.history.some((group) => containsNotice(group, view.notice)) ? view.notice : "");

  function containsNotice(group: SuperMomoRequestGroup, message: string): boolean {
    return group.messages.some((item) => item.content === message)
      || Boolean(group.corrections?.some((item) => containsNotice(item, message)));
  }

  function useExample(prompt: string): void {
    if (!available || view.sending || view.draft.trim()) return;
    view.draft = prompt;
    void tick().then(() => chatInputArea?.focusInput());
  }

  function newClientMessageId(prefix: string): string {
    const random = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    return `desktop:${prefix}:${random}`;
  }

  function currentTimezone(): string {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  }

  function requestStatusLabel(status: SuperMomoRequest["status"], waitingReason?: string): string {
    switch (status) {
      case "queued": return waitingReason === "routing" ? copy.superMomoRequestStatusRouting : copy.superMomoRequestStatusQueued;
      case "running": return copy.superMomoRequestStatusRunning;
      case "waiting_approval": return copy.superMomoRequestStatusWaitingApproval;
      case "needs_clarification": return copy.superMomoRequestStatusNeedsClarification;
      case "completed": return copy.superMomoRequestStatusCompleted;
      case "failed": return copy.superMomoRequestStatusFailed;
      case "cancelled": return copy.superMomoRequestStatusCancelled;
      case "needs_verification": return copy.superMomoRequestStatusNeedsVerification;
      default: return status;
    }
  }

  /** Human explanation for a queued wait; internal reason codes never reach the UI. */
  function waitingReasonLabel(reason?: string): string {
    if (!reason || reason === "routing" || reason === "waiting_for_approval") return "";
    if (reason.startsWith("waiting_for_request:") || reason.startsWith("waiting_for_session:")) return copy.superMomoWaitingForPrevious;
    return "";
  }

  function actionLabel(action: SuperMomoRequest["action"]): string {
    switch (action) {
      case "start": return copy.superMomoActionStart;
      case "independent": return copy.superMomoActionIndependent;
      case "steer": return copy.superMomoActionSteer;
      case "supplement": return copy.superMomoActionSupplement;
      case "query": return copy.superMomoActionQuery;
      case "correct": return copy.superMomoActionCorrect;
      case "new_session": return copy.superMomoActionNewSession;
      case "clarify": return copy.superMomoActionClarify;
      case "reject": return copy.superMomoActionReject;
      default: return action;
    }
  }

  function agentName(agentId?: string): string {
    if (!agentId) return "";
    return configView?.agents.find((agent) => agent.id === agentId)?.name ?? agentId;
  }

  function projectName(projectId?: string): string {
    if (!projectId) return "";
    return configView?.projects.find((project) => project.id === projectId)?.name ?? projectId;
  }

  function targetName(target?: SuperMomoTarget): string {
    if (!target) return "";
    return target.kind === "project" ? projectName(target.projectId) : agentName(target.agentId);
  }

  function targetLabel(target?: SuperMomoTarget): string {
    if (!target) return "";
    const kind = target.kind === "project" ? copy.superMomoRouteProject : copy.superMomoRouteAgent;
    return `${kind} · ${targetName(target)}`;
  }

  function isActive(status: SuperMomoRequest["status"]): boolean {
    return status === "queued" || status === "running" || status === "waiting_approval";
  }

  function saveReading(): void {
    if (!stream) return;
    const top = stream.scrollTop;
    const frameTop = stream.getBoundingClientRect().top;
    const firstVisible = [...stream.querySelectorAll<HTMLElement>("[data-momo-reading-anchor]")]
      .find((entry) => entry.getBoundingClientRect().bottom > frameTop);
    view.reading = {
      requestId: firstVisible?.dataset.momoReadingAnchor,
      offset: firstVisible ? firstVisible.getBoundingClientRect().top - frameTop : 0,
      top,
      atEnd: stream.scrollHeight - stream.clientHeight - top < 8
    };
  }

  function restoreReading(node: HTMLDivElement): void {
    const reading = view.reading;
    if (!reading || reading.atEnd) {
      node.scrollTop = node.scrollHeight;
      return;
    }
    const anchor = [...node.querySelectorAll<HTMLElement>("[data-momo-reading-anchor]")]
      .find((entry) => entry.dataset.momoReadingAnchor === reading.requestId);
    node.scrollTop = anchor
      ? node.scrollTop + anchor.getBoundingClientRect().top - node.getBoundingClientRect().top - reading.offset
      : reading.top;
  }

  $effect(() => {
    const node = stream;
    if (node) void tick().then(() => { if (stream === node) restoreReading(node); });
  });

  function mergeHistory(items: SuperMomoRequestGroup[]): void {
    const currentStream = stream;
    const merged = new Map(view.history.map((group) => [group.request.id, group]));
    for (const group of items) merged.set(group.request.id, group);
    view.history = [...merged.values()].sort((a, b) => compareNewerFirst(a.request, b.request));
    if (currentStream) {
      void tick().then(() => { if (stream === currentStream) restoreReading(currentStream); });
    }
  }

  function groupIsPending(group: SuperMomoRequestGroup): boolean {
    return isActive(group.request.status) || group.request.status === "needs_clarification"
      || Boolean(group.corrections?.some(groupIsPending));
  }

  function flattenGroups(groups: SuperMomoRequestGroup[]): SuperMomoRequestGroup[] {
    const flat: SuperMomoRequestGroup[] = [];
    for (const group of groups) {
      flat.push(group);
      if (group.corrections?.length) flat.push(...flattenGroups(group.corrections));
    }
    return flat;
  }

  function isTerminalStatus(status: SuperMomoRequest["status"]): boolean {
    return status === "completed" || status === "failed" || status === "cancelled" || status === "needs_verification";
  }

  function entryVisible(requestId: string): boolean {
    if (!stream) return true;
    const node = [...stream.querySelectorAll<HTMLElement>("[data-momo-reading-anchor]")]
      .find((entry) => entry.dataset.momoReadingAnchor === requestId);
    if (!node) return false;
    const frame = stream.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    return rect.bottom > frame.top + 8 && rect.top < frame.bottom - 8;
  }

  function noteCompletedTasks(): void {
    const groups = flattenGroups(view.history);
    const nextStatuses = new Map(groups.map((group) => [group.request.id, group.request.status]));
    if (historyTracked) {
      const completed = groups
        .filter((group) => {
          const previous = trackedStatuses.get(group.request.id);
          return previous !== undefined && previous !== group.request.status && isTerminalStatus(group.request.status);
        })
        .sort((a, b) => compareNewerFirst(a.request, b.request));
      const candidate = completed[0];
      if (candidate) {
        void tick().then(() => {
          if (disposed) return;
          if (!entryVisible(candidate.request.id)) {
            offscreenCompleted = {
              requestId: candidate.request.id,
              text: candidate.request.text.replace(/\s+/g, " ").trim().slice(0, 42)
            };
          }
        });
      }
    }
    trackedStatuses = nextStatuses;
    historyTracked = true;
  }

  async function jumpToCompleted(): Promise<void> {
    const target = offscreenCompleted;
    if (!target) return;
    offscreenCompleted = null;
    const locate = () => [...(stream?.querySelectorAll<HTMLElement>("[data-momo-reading-anchor]") ?? [])]
      .find((element) => element.dataset.momoReadingAnchor === target.requestId);
    if (!locate()) {
      view.watch.add(target.requestId);
      await loadStateAndHistory(true);
      await tick();
    }
    const destination = locate();
    if (!destination) return;
    destination.scrollIntoView({ block: "center" });
    saveReading();
  }

  async function loadStateAndHistory(silent: boolean): Promise<void> {
    if (!available || disposed) return;
    const current = ++generation;
    const scopeKey = view.selectedScopeKey || undefined;
    try {
      const explicitWatch = [...view.watch];
      const activeIds = view.history.filter(groupIsPending).map((group) => group.request.id);
      const watch = [...new Set([...explicitWatch, ...activeIds])].slice(0, 20);
      const [snapshot, page] = await Promise.all([
        loadSuperMomoState(endpoint, { scopeKey }),
        loadSuperMomoHistory(endpoint, { limit: 50, watch, scopeKey })
      ]);
      if (current !== generation) return;

      const newest = view.history[0]?.request;
      let last = page;
      const latest = [...page.items];
      // A long absence can put the whole new page beyond the previously loaded range.
      while (newest && last.nextCursor && last.items.length > 0 && last.items.every((group) => compareNewerFirst(group.request, newest) < 0)) {
        last = await loadSuperMomoHistory(endpoint, { cursor: last.nextCursor, limit: 50, scopeKey });
        if (current !== generation) return;
        latest.push(...last.items);
      }
      view.stateView = snapshot.state;
      // Admission is durable before routing finishes. Keep the POST alive for
      // clarification and error notices without blocking the next message.
      const pending = view.pendingSend;
      if (pending && snapshot.state.requests.some(request => request.sourceMessageId === pending.id)) {
        if (view.draft === pending.draft) view.draft = "";
        if (pending.files && sameFiles(pendingFiles, pending.files)) pendingFiles = [];
        view.pendingSend = undefined;
        view.sending = false;
      }
      view.configView = snapshot.config;
      statusFresh = true;
      const oldest = view.history.at(-1)?.request;
      if (!page.hasMore || !last.hasMore) view.history = [];
      const latestOldest = latest.at(-1)?.request;
      if (!oldest || !last.hasMore || !latestOldest || compareNewerFirst(latestOldest, oldest) >= 0) {
        view.cursor = last.nextCursor;
        view.hasMore = last.hasMore;
      }
      mergeHistory([...latest, ...(page.watchedItems ?? [])]);
      noteCompletedTasks();
      for (const id of watch) view.watch.delete(id);
      error = "";
    } catch (cause) {
      if (current !== generation) return;
      statusFresh = false;
      if (!silent || view.history.length === 0) error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (current === generation) {
        loading = false;
      }
    }
  }

  async function loadMoreHistory(): Promise<void> {
    if (!available || !view.cursor || loadingMore) return;
    const cursor = view.cursor;
    const scopeKey = view.selectedScopeKey || undefined;
    const startedAt = historyReset;
    loadingMore = true;
    try {
      const page = await loadSuperMomoHistory(endpoint, { cursor, limit: 50, scopeKey });
      if (startedAt !== historyReset || view.cursor !== cursor) return;
      view.cursor = page.nextCursor;
      view.hasMore = page.hasMore;
      const known = new Set(view.history.map((group) => group.request.id));
      mergeHistory(page.items.filter((group) => !known.has(group.request.id)));
    } catch (cause) {
      if (startedAt === historyReset) view.sendError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      loadingMore = false;
    }
  }

  async function submitComposer(): Promise<void> {
    const draft = view.draft;
    const text = draft.trim();
    const files = pendingFiles;
    if (!available || view.sending || (!text && files.length === 0)) return;
    const correction = view.correction;
    const sourceMessageId = newClientMessageId("msg");
    if (!correction) view.pendingSend = { id: sourceMessageId, draft, files };
    view.sending = true;
    view.sendError = "";
    view.notice = "";
    try {
      const result = await submitSuperMomo(endpoint, {
        sourceMessageId,
        text,
        ...(files.length ? { files } : {}),
        timezone: currentTimezone(),
        ...(correction ? { correctionOfRequestId: correction.requestId } : {})
      });
      if (correction && result.request?.parentRequestId === correction.requestId) view.watch.add(correction.groupId);
      if (!result.ok) {
        view.sendError = result.notice ?? result.error ?? copy.superMomoActionFailed;
      } else {
        if (view.draft === draft) view.draft = "";
        if (sameFiles(pendingFiles, files)) pendingFiles = [];
        if (view.correction?.requestId === correction?.requestId) view.correction = undefined;
        if (result.notice && !result.clarification) view.notice = result.notice;
      }
      await loadStateAndHistory(true);
    } catch (cause) {
      view.sendError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (correction || view.pendingSend?.id === sourceMessageId) {
        view.pendingSend = undefined;
        view.sending = false;
      }
    }
  }

  function addPendingFiles(files: File[]): void {
    if (files.length > 0) pendingFiles = [...pendingFiles, ...files];
  }

  function sameFiles(left: File[], right: File[]): boolean {
    return left.length === right.length && left.every((file, index) => file === right[index]);
  }

  function removePendingFile(index: number): void {
    pendingFiles = pendingFiles.filter((_, position) => position !== index);
  }

  function beginCorrection(request: SuperMomoRequest, groupId: string): void {
    view.correction = { requestId: request.id, groupId, text: request.text };
    void tick().then(() => chatInputArea?.focusInput());
  }

  async function retryRequest(request: SuperMomoRequest, groupId: string): Promise<void> {
    if (!available || view.sending || request.status === "needs_verification") return;
    view.sending = true;
    view.sendError = "";
    view.notice = "";
    try {
      const result = await submitSuperMomo(endpoint, {
        sourceMessageId: newClientMessageId("retry"),
        text: request.text,
        timezone: currentTimezone(),
        ...(request.target ? { explicitTarget: request.target } : {}),
        ...(request.action === "correct" && request.parentRequestId
          ? { correctionOfRequestId: request.parentRequestId }
          : request.conversationId ? { explicitConversationId: request.conversationId } : {})
      });
      if (request.action === "correct") view.watch.add(groupId);
      if (!result.ok) view.sendError = result.notice ?? result.error ?? copy.superMomoActionFailed;
      else if (result.notice) view.notice = result.notice;
      await loadStateAndHistory(true);
    } catch (cause) {
      view.sendError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      view.sending = false;
    }
  }

  function openRequestSession(request: SuperMomoRequest): void {
    if (!request.conversationId) return;
    onOpenSession({
      conversationId: request.conversationId,
      agentId: request.agentId,
      projectId: request.projectId
    });
  }

  async function stopRequest(requestId: string): Promise<void> {
    if (!available || stoppingId) return;
    stoppingId = requestId;
    view.sendError = "";
    view.notice = "";
    try {
      const result = await stopSuperMomo(endpoint, requestId);
      if (!result.ok && result.notice) view.sendError = result.notice;
      else if (result.notice) view.notice = result.notice;
      await loadStateAndHistory(true);
    } catch (cause) {
      view.sendError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      stoppingId = "";
    }
  }

  async function decideApproval(requestId: string, decision: "approve" | "reject"): Promise<void> {
    if (!available || approvalBusyId) return;
    approvalBusyId = requestId;
    view.sendError = "";
    view.notice = "";
    try {
      const result = await decideSuperMomoApproval(endpoint, { requestId, decision });
      if (!result.ok && result.notice) view.sendError = result.notice;
      else if (result.notice) view.notice = result.notice;
      await loadStateAndHistory(true);
    } catch (cause) {
      view.sendError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      approvalBusyId = "";
    }
  }

  async function chooseClarification(clarificationId: string, optionId: string): Promise<void> {
    if (!available || clarificationBusyId) return;
    clarificationBusyId = clarificationId;
    view.sendError = "";
    view.notice = "";
    try {
      const result = await submitSuperMomo(endpoint, {
        sourceMessageId: newClientMessageId("clarify"),
        text: "",
        timezone: currentTimezone(),
        clarificationId,
        clarificationOptionId: optionId
      });
      if (!result.ok) {
        view.sendError = result.notice ?? copy.superMomoClarifyExpired;
      } else if (result.notice) {
        view.notice = result.notice;
      }
      await loadStateAndHistory(true);
    } catch (cause) {
      view.sendError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      clarificationBusyId = "";
    }
  }

  $effect(() => {
    const targetEndpoint = endpoint;
    const ready = serviceReady;
    const selectedScopeKey = view.selectedScopeKey;
    if (!targetEndpoint || !ready) {
      loading = false;
      return;
    }
    loading = true;
    error = "";
    const controller = new AbortController();
    const { signal } = controller;
    const watchChanges = async () => {
      await loadStateAndHistory(false);
      while (!signal.aborted) {
        try {
          if (!statusFresh || document.visibilityState !== "visible") {
            await new Promise(resolve => setTimeout(resolve, 1800));
          } else {
            const snapshot = view.stateView;
            const { update } = await waitForSuperMomoChange(targetEndpoint, snapshot?.cursor ?? 0, signal, selectedScopeKey);
            if (signal.aborted) return;
            if (update && snapshot && snapshot === view.stateView) {
              const previews = new Map(update.previews.map(item => [item.id, item]));
              const groups = view.history.filter(group => previews.has(group.request.id) && group.request.status === "running");
              if (groups.length === previews.size) {
                const patch = (request: SuperMomoRequest) => {
                  const preview = previews.get(request.id);
                  return preview
                    ? { ...request, streamingText: preview.streamingText, liveSummary: preview.liveSummary }
                    : request;
                };
                view.stateView = { ...snapshot, cursor: update.cursor, requests: snapshot.requests.map(patch) };
                mergeHistory(groups.map(group => ({ ...group, request: patch(group.request) })));
                continue;
              }
            }
          }
        } catch {
          if (signal.aborted) return;
          await new Promise(resolve => setTimeout(resolve, 1800));
        }
        if (!signal.aborted && document.visibilityState === "visible") await loadStateAndHistory(true);
      }
    };
    untrack(() => void watchChanges());
    const onVisibility = () => {
      if (document.visibilityState === "visible") void loadStateAndHistory(true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", onVisibility);
      generation += 1;
    };
  });

  $effect(() => {
    const seq = view.dataResetSeq;
    if (seq === lastDataResetSeq) return;
    lastDataResetSeq = seq;
    ++historyReset;
    void loadStateAndHistory(true);
  });

  $effect(() => {
    const seq = view.refreshSeq;
    if (!seq || seq === lastRefreshSeq) return;
    lastRefreshSeq = seq;
    void loadStateAndHistory(true);
  });

  $effect(() => () => {
    disposed = true;
    ++historyReset;
  });
</script>

{#snippet replyDetails(request: SuperMomoRequest, rootId: string)}
  {@const agent = agentName(request.agentId ?? (request.target?.kind === "agent" ? request.target.agentId : undefined))}
  {@const project = projectName(request.projectId ?? (request.target?.kind === "project" ? request.target.projectId : undefined))}
  {#if agent || project || request.conversationId}
    <div class="super-momo-reply-more">
      <OverflowMenu label={copy.superMomoReplyDetails} variant="inline" placement="up" popoverRole="dialog" closeOnPointerLeave={true}>
        {#if agent}<p class="super-momo-reply-source">{copy.superMomoRouteAgent} · {agent}</p>{/if}
        {#if project}<p class="super-momo-reply-source">{copy.superMomoRouteProject} · {project}</p>{/if}
        {#if request.conversationId}
          <button type="button" onclick={() => openRequestSession(request)}>{copy.superMomoOpenSession}</button>
        {/if}
        {#if request.target && (request.status === "completed" || request.status === "failed")}
          <button type="button" disabled={view.sending} onclick={() => beginCorrection(request, rootId)}>{copy.superMomoCorrect}</button>
        {/if}
      </OverflowMenu>
    </div>
  {/if}
{/snippet}

{#snippet sourceAvatar(request: SuperMomoRequest)}
  {#if sourceLabel(request)}
    {@const channel = sourceChannel(request)}
    <span class="super-momo-user-avatar" role="img" aria-label={sourceLabel(request)} title={sourceLabel(request)}>
      {#if CHANNEL_LOGOS[channel]}
        <img src={CHANNEL_LOGOS[channel]} alt="" width="20" height="20" />
      {:else}
        <Profile size={18} aria-hidden="true" />
      {/if}
    </span>
  {/if}
{/snippet}

{#snippet requestAttachments(attachments?: SuperMomoAttachmentRef[])}
  {#if attachments?.length}
    <ul class="super-momo-attachments" aria-label={copy.superMomoAttachments}>
      {#each attachments as attachment (attachment.id)}
        <li class="super-momo-attachment">
          <Paperclip size={14} aria-hidden="true" />
          <span title={attachment.name ?? attachment.id}>{attachment.name ?? attachment.id}</span>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#snippet requestEntry(group: SuperMomoRequestGroup, rootId: string)}
  {@const lastReply = group.messages.filter((message) => message.role === "assistant").at(-1)}
  <article class="super-momo-entry" data-status={group.request.status} data-momo-reading-anchor={group.request.id} aria-label={group.request.text}>
    <div class="super-momo-entry-body">
      <div class="super-momo-user-turn">
        <div class="super-momo-user-bubble">
          <p class="super-momo-request-text">{group.request.text}</p>
          {@render requestAttachments(group.request.attachments)}
        </div>
        {@render sourceAvatar(group.request)}
        {#if group.request.status !== "completed" && !(group.request.status === "needs_clarification" && group.clarification?.status === "pending")}
          <div class="super-momo-request-state">
            {#if !group.pendingApproval}
              <span class="super-momo-status" data-status={group.request.status}><i aria-hidden="true"></i>{requestStatusLabel(group.request.status, group.request.waitingReason)}</span>
            {/if}
            {#if group.request.status === "running"}
              {@const step = liveStep(group.request, group)}
              <span class="super-momo-live-step" role="status" title={step.slow ? copy.agentStepSlow : step.label}>
                {step.label}{#if step.elapsed} · {step.elapsed}{/if}
              </span>
              {#if step.slow}<span class="super-momo-live-slow" role="status">{copy.agentStepSlow}</span>{/if}
            {/if}
            {#if isActive(group.request.status)}
              <Button variant="text" size="compact" disabled={stoppingId === group.request.id} onclick={() => void stopRequest(group.request.id)}>
                {stoppingId === group.request.id ? copy.superMomoStopping : copy.superMomoStop}
              </Button>
            {/if}
            {#if group.request.status === "failed" || group.request.status === "cancelled"}
              <Button variant="text" size="compact" disabled={view.sending} onclick={() => void retryRequest(group.request, rootId)}>{copy.superMomoRetryRequest}</Button>
            {/if}
          </div>
        {/if}
      </div>
      {#if group.request.status !== "completed" && waitingReasonLabel(group.request.waitingReason) && !group.pendingApproval && group.clarification?.status !== "pending"}
        <p class="super-momo-reason">{waitingReasonLabel(group.request.waitingReason)}</p>
      {/if}
      {#if group.request.error}<p class="super-momo-error-text" role="alert">{group.request.error}</p>{/if}
      {#if group.request.status === "needs_verification"}
        <p class="super-momo-unknown-note">{copy.superMomoUnknownNotice}</p>
      {/if}
      {#each group.supplements as supplement (supplement.id)}
        <div class="super-momo-user-turn">
          <div class="super-momo-user-bubble">
            <p class="super-momo-supplement"><strong>{actionLabel(supplement.action)}</strong><span>{supplement.text}</span></p>
            {@render requestAttachments(supplement.attachments)}
          </div>
          {@render sourceAvatar(supplement)}
        </div>
      {/each}
      {#if group.request.liveSummary && !group.request.streamingText && !group.pendingApproval && group.clarification?.status !== "pending" && (group.request.status === "running" || group.request.status === "queued")}
        <div class="super-momo-message super-momo-staged-summary" data-role="assistant" data-staged="true">
          <p class="super-momo-staged-label">{copy.superMomoStagedLabel}</p>
          <ChatMarkdown
            source={group.request.liveSummary}
            {copy}
            {endpoint}
            className="super-momo-message-body markdown-body"
            contentKey={`super-momo-staged-${group.request.id}`}
          />
        </div>
      {/if}
      {#if group.request.streamingText}
        <div class="super-momo-message" data-role="assistant" data-streaming="true">
          <StreamingChatMarkdown
            source={group.request.streamingText}
            {copy}
            className="super-momo-message-body markdown-body"
          />
        </div>
      {/if}
      {#each group.messages as message (message.id)}
        {#if message.role === "assistant" || message.role === "notice" || (message.role === "clarification" && !group.clarification)}
          <div class="super-momo-reply">
            <div class="super-momo-message" data-role={message.role}>
              <ChatMarkdown
                source={message.content}
                {copy}
                {endpoint}
                className="super-momo-message-body markdown-body"
                contentKey={`super-momo-${group.request.id}-${message.id}`}
              />
              {#if message.incomplete}<span class="super-momo-incomplete">{requestStatusLabel("needs_verification")}</span>{/if}
            </div>
            {#if message.role === "assistant"}
              <footer class="super-momo-reply-footer">
                <time datetime={message.createdAt}>{formatTime(message.createdAt)}</time>
                {#if message.id === lastReply?.id}{@render replyDetails(group.request, rootId)}{/if}
              </footer>
            {/if}
          </div>
        {/if}
      {/each}
      {#if !lastReply && (group.request.status === "failed" || group.request.status === "cancelled" || group.request.status === "needs_verification")}
        <div class="super-momo-reply">
          <footer class="super-momo-reply-footer">{@render replyDetails(group.request, rootId)}</footer>
        </div>
      {/if}
      {#if group.clarification && group.clarification.status === "pending"}
        <section class="super-momo-prompt" aria-label={copy.superMomoClarifyTitle} data-momo-decision={group.request.id} tabindex="-1">
          <strong>{copy.superMomoClarifyTitle}</strong>
          <p>{group.clarification.options.some((option) => option.session) ? copy.superMomoChooseConversation : group.clarification.prompt}</p>
          <div class="super-momo-options">
            {#if clarificationBusyId === group.clarification.id}<span role="status" class="super-momo-busy">{copy.superMomoProcessing}</span>{/if}
            {#each group.clarification.options as option, index (option.id)}
              <Button
                variant={option.id === "cancel" ? "text" : "secondary"}
                size="compact"
                disabled={clarificationBusyId === group.clarification.id}
                onclick={() => void chooseClarification(group.clarification!.id, option.id)}
              >
                {#if option.id === "cancel"}
                  {copy.superMomoClarifyCancel}
                {:else if option.id === SUPER_MOMO_CONTINUE_DEFAULT_OPTION}
                  {copy.superMomoContinueDefault}
                {:else if option.session}
                  {targetLabel(option.target)} · {option.sessionTitle || copy.superMomoConversationOption.replace("{number}", String(index + 1))}
                  {#if option.sessionUpdatedAt} · {formatTime(option.sessionUpdatedAt)}{/if}
                {:else}
                  {option.label}
                {/if}
              </Button>
            {/each}
          </div>
        </section>
      {/if}
      {#if group.pendingApproval}
        <section class="super-momo-prompt" aria-label={copy.superMomoApprovalTitle} data-momo-decision={group.request.id} tabindex="-1">
          <strong>{copy.superMomoApprovalTitle}</strong>
          {#if group.pendingApproval.summary}<p>{group.pendingApproval.summary}</p>{/if}
          <div class="super-momo-options">
            {#if approvalBusyId === group.request.id}<span role="status" class="super-momo-busy">{copy.superMomoProcessing}</span>{/if}
            <Button variant="primary" size="compact" disabled={approvalBusyId === group.request.id || !group.pendingApproval.decisionStillValid} onclick={() => void decideApproval(group.request.id, "approve")}>{copy.superMomoApprove}</Button>
            <Button variant="secondary" size="compact" disabled={approvalBusyId === group.request.id} onclick={() => void decideApproval(group.request.id, "reject")}>{copy.superMomoReject}</Button>
          </div>
        </section>
      {/if}
    </div>
    {#each group.corrections ?? [] as correction (correction.request.id)}
      {@render requestEntry(correction, rootId)}
    {/each}
  </article>
{/snippet}

<div class="super-momo-shell">
  <div class="super-momo-actions" data-theme-region="header">
    <WindowDragMask />
    <div class="super-momo-actions-avatar">
      <SuperMomoAvatar pose={avatarPose} size={96} />
    </div>
  </div>

  <div class="super-momo-main">
    {#if view.selectedScopeKey}
      <div class="super-momo-scope-bar" role="status">
        <span class="super-momo-scope-label">{copy.superMomoViewingConversation.replace("{name}", view.selectedConversationTitle || copy.superMomoConversationsTitle)}</span>
        <span class="super-momo-scope-spacer" aria-hidden="true"></span>
        <Button variant="text" size="compact" onclick={() => view.clearConversationScope()}>{copy.superMomoBackToDesktop}</Button>
      </div>
    {/if}
    <div class="super-momo-stream" data-theme-region="chat" aria-live="polite" bind:this={stream} onscroll={saveReading}>
      {#if loading && view.history.length === 0}
        <div class="super-momo-state" role="status">
          <p class="super-momo-state-copy">{copy.loading}</p>
        </div>
      {:else if error && view.history.length === 0}
        <div class="super-momo-state super-momo-state-error" role="alert">
          <TriangleWarning size={28} aria-hidden="true" />
          <h2>{copy.superMomoLoadFailed}</h2>
          <p class="super-momo-state-copy">{error}</p>
          <Button size="compact" onclick={() => void loadStateAndHistory(false)}>{copy.superMomoRetry}</Button>
        </div>
      {:else if view.history.length === 0}
        <div class="super-momo-feed">
          <article class="super-momo-message super-momo-greeting" aria-label={copy.superMomoWelcomeLabel}>
            <p><strong>{copy.superMomoEmptyTitle}</strong></p>
            <p>{copy.superMomoEmptyHint}</p>
            <div class="super-momo-options">
              {#each examples as example (example.label)}
                <Button variant="secondary" size="compact" disabled={!available || view.sending || Boolean(view.draft.trim())} onclick={() => useExample(example.prompt)}>
                  {example.label}
                </Button>
              {/each}
            </div>
          </article>
        </div>
      {:else}
        <div class="super-momo-feed">
          {#if view.hasMore}
            <div class="super-momo-more">
              <Button size="compact" disabled={loadingMore} onclick={() => void loadMoreHistory()}>{loadingMore ? copy.loading : copy.superMomoSearchMore}</Button>
            </div>
          {/if}
          {#each [...view.history].reverse() as group (group.request.id)}
            {@render requestEntry(group, group.request.id)}
          {/each}
        </div>
      {/if}
      {#if inlineNotice}
        <div class="super-momo-feed">
          <p class="super-momo-system-message" role="status">{inlineNotice}</p>
        </div>
      {/if}
    </div>
    {#if offscreenCompleted}
      <div class="super-momo-jump-wrap">
        <button type="button" class="super-momo-jump-hint" onclick={() => void jumpToCompleted()}>
          {copy.superMomoOffscreenCompleted.replace("{request}", offscreenCompleted.text)}
        </button>
      </div>
    {/if}
    {#if currentTasks[0]}
      {@const current = currentTasks[0]}
      <section class="super-momo-current-tasks" aria-label={copy.superMomoCurrentTasks}>
        <span class="super-momo-current-state" role="status">
          {statusFresh ? activityLabel(current) : copy.superMomoStatusUnavailable}
        </span>
        {#if sourceLabel(current)}<span class="super-momo-source">{sourceLabel(current)}</span>{/if}
        <span class="super-momo-current-title" title={current.text}>{current.text}</span>
        {#if statusFresh && current.status === "running"}
          {@const step = liveStep(current)}
          <span class="super-momo-current-activity" title={step.slow ? copy.agentStepSlow : step.label}>
            {step.label}{#if step.elapsed} · {step.elapsed}{/if}
          </span>
          {#if step.slow}<span class="super-momo-current-slow" role="status">{copy.agentStepSlow}</span>{/if}
        {/if}
        {#if statusFresh && needsDecision(current)}
          <Button variant="text" size="compact" onclick={() => void openDecision(current)}>
            {current.status === "waiting_approval" ? copy.superMomoReviewApproval : copy.superMomoReviewClarification}
          </Button>
        {/if}
        {#if isActive(current.status)}
          <Button variant="text" size="compact" disabled={!available || Boolean(stoppingId)} onclick={() => void stopRequest(current.id)}>
            {stoppingId === current.id ? copy.superMomoStopping : copy.superMomoStop}
          </Button>
        {/if}
        {#if statusFresh && currentTasks.length > 1}
          <OverflowMenu label={copy.superMomoOtherTasks} placement="up" popoverRole="dialog">
            {#each currentTasks.slice(1) as task (task.id)}
              {@const taskStep = liveStep(task)}
              <div class="super-momo-other-task">
                <p>{activityLabel(task)}{#if sourceLabel(task)} · {sourceLabel(task)}{/if} · {task.text}</p>
                {#if task.status === "running"}
                  <p class="super-momo-other-task-live">{taskStep.label}{#if taskStep.elapsed} · {taskStep.elapsed}{/if}{#if taskStep.slow} · {copy.agentStepSlow}{/if}</p>
                {/if}
                {#if needsDecision(task)}
                  <button type="button" onclick={() => void openDecision(task)}>
                    {task.status === "waiting_approval" ? copy.superMomoReviewApproval : copy.superMomoReviewClarification}
                  </button>
                {/if}
                {#if isActive(task.status)}
                  <button type="button" disabled={!available || Boolean(stoppingId)} onclick={() => void stopRequest(task.id)}>{copy.superMomoStop}</button>
                {/if}
              </div>
            {/each}
          </OverflowMenu>
        {/if}
      </section>
    {/if}
    {#if viewingBotConversation}
      <p class="super-momo-scope-readonly" role="note">{copy.superMomoBotConversationReadOnly}</p>
    {:else}
      <ChatInputArea
        bind:this={chatInputArea}
        bind:value={view.draft}
        {copy}
        placeholder={copy.superMomoComposerPlaceholder}
        disabled={!available}
        canSend={available && !view.sending && Boolean(view.draft.trim() || pendingFiles.length > 0)}
        modelReady={true}
        showModelMenu={false}
        showPermissionSelector={false}
        fileToolDisabled={!available || view.sending}
        recordingToolDisabled={!available || view.sending}
        pendingFiles={pendingFiles}
        attachLongPastes
        enhanceDraftEditor
        error={view.sendError}
        editorKey="super-momo"
        onSend={() => void submitComposer()}
        onStop={() => {}}
        onKeydown={(event) => {
          if (shouldSubmitComposer(event)) {
            event.preventDefault();
            void submitComposer();
          }
        }}
        onAddFiles={addPendingFiles}
        onRemoveQueued={() => {}}
        onRemoveFile={removePendingFile}
        onDismissError={() => (view.sendError = "")}
        onOpenSettings={() => {}}
        onChangeModel={() => {}}
        onChangeThinking={() => {}}
        inferAttachmentKind={inferAttachmentKind}
      >
        <svelte:fragment slot="mention">
          {#if view.correction}
            <Button variant="text" size="compact" title={view.correction.text} ariaLabel={copy.superMomoCancelCorrection} disabled={view.sending} onclick={() => (view.correction = undefined)}>
              <span class="super-momo-correction-text">{copy.superMomoCorrecting.replace("{request}", view.correction.text)}</span>
              <span aria-hidden="true">×</span>
            </Button>
          {/if}
          {#if view.sending}<span role="status" class="super-momo-route-mode">{copy.superMomoSending}</span>{/if}
        </svelte:fragment>
      </ChatInputArea>
    {/if}
  </div>
</div>

<style>
  .super-momo-scope-bar {
    flex: 0 0 auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 96px minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    padding: 8px 16px;
    border-bottom: 1px solid var(--separator);
    background: color-mix(in srgb, var(--surface-secondary) 55%, transparent);
    color: var(--label-secondary);
    font-size: var(--fs-meta);
    line-height: var(--lh-meta);
  }
  .super-momo-scope-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .super-momo-scope-bar > :global(button) {
    grid-column: 3;
    justify-self: end;
  }
  .super-momo-scope-readonly {
    margin: 0;
    padding: 14px 16px;
    border-top: 1px solid var(--separator);
    color: var(--label-tertiary);
    font-size: var(--fs-meta);
    line-height: var(--lh-meta);
    text-align: center;
  }
</style>
