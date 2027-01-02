<script lang="ts">
  import { onMount, tick } from "svelte";
  import ChatHeader from "../chat/ChatHeader.svelte";
  import WorkspaceSearch from "../components/ui/WorkspaceSearch.svelte";
  import Button from "../components/ui/Button.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import PlanEditor from "./PlanEditor.svelte";
  import AlertDialog from "../components/ui/AlertDialog.svelte";
  import KanbanBoard from "./KanbanBoard.svelte";
  import KanbanTaskCreate from "./KanbanTaskCreate.svelte";
  import KanbanTaskDetail from "./KanbanTaskDetail.svelte";
  import ArrowLeft from "reicon-svelte/icons/ArrowLeft";
  import Check from "reicon-svelte/icons/Check";
  import CheckCircle from "reicon-svelte/icons/CheckCircle";
  import Help from "reicon-svelte/icons/Help";
  import Loader from "reicon-svelte/icons/Loader";
  import Message from "reicon-svelte/icons/Message";
  import Pause from "reicon-svelte/icons/Pause";
  import Pen from "reicon-svelte/icons/Pen";
  import Play from "reicon-svelte/icons/Play";
  import StopCircle from "reicon-svelte/icons/StopCircle";
  import Trash from "reicon-svelte/icons/Trash";
  import TriangleWarning from "reicon-svelte/icons/TriangleWarning";
  import type { DesktopDurableExecutionStatus, DesktopKanbanBoardItem, DesktopKanbanBoardPage, DesktopKanbanStage, DesktopKanbanTaskBundle, DesktopPlanDetail, DesktopPlanStatus, DesktopPlanActionRequest } from "@molibot/desktop-contract";
  import { loadDesktopAgents, loadDesktopKanbanBoard, loadDesktopKanbanTask, loadDesktopPlan, loadDesktopProjects, runDesktopPlanAction, streamDesktopPlans } from "../api";
  import type { DesktopAgentItem } from "@molibot/desktop-contract";
  import type { DesktopProject } from "../api";
  import type { Translation } from "../i18n";

  export let copy: Translation;
  export let endpoint: string;
  export let targetSessionId = "";
  export let targetPlanId = "";
  let appliedTargetPlanId = "";
  export let formatTime: (iso: string) => string = (iso) => iso;
  export let onContinuePlan: (input: { planId: string; sessionId?: string; projectId?: string; resume: boolean }) => void = () => {};
  export let onOpenMemberSession: (input: { sessionId: string; agentId: string; title: string }) => void = () => {};

  // Board (kanban + legacy projection)
  let boardPage: DesktopKanbanBoardPage | null = null;
  let boardLoading = true, boardError = "", search = "", projectId = "";
  let createOpen = false, createBusy = false, createError = "", createProjectId = "";
  let agents: DesktopAgentItem[] = [];
  let projects: DesktopProject[] = [];
  // Selection: a kanban task or a legacy plan.
  let selectedKind: "" | "kanban" | "plan" = "";
  let selectedId = "";
  let listSeq = 0, requestSeq = 0;
  let mounted = false, online = true;
  // Legacy plan detail
  let detail: DesktopPlanDetail | null = null;
  let detailLoading = false, detailError = "", actionError = "", editorOpen = false;
  // Kanban detail
  let kanbanBundle: DesktopKanbanTaskBundle | null = null;
  let kanbanLoading = false, kanbanError = "";
  let busy = false;
  let pendingDestructive: { kind: "delete" | "cancel"; planId: string; expectedVersion: number } | null = null;
  let mode: "manual" | "accept_edits" = "manual";
  let receiver = "current";

  $: if (mounted && targetPlanId && targetPlanId !== appliedTargetPlanId) {
    appliedTargetPlanId = targetPlanId;
    void selectPlan(targetPlanId);
  }
  $: queryKey = JSON.stringify([search, projectId]);
  $: if (mounted && queryKey) void refreshList();
  $: currentVersion = detail?.execution.currentPlanVersion ?? -1;
  $: currentCriteria = detail?.acceptanceCriteria.filter((criterion) => criterion.planVersion === currentVersion) ?? [];
  $: completedCount = detail?.projection.progress.completed ?? 0;
  $: totalCount = detail?.projection.progress.total ?? 0;
  $: progressPercent = totalCount > 0 ? Math.round(completedCount / totalCount * 100) : 0;
  $: waitingText = detail ? resolveWaitingText(detail) : "";
  $: isStalledQueued =
    detail !== null &&
    detail.execution.status === "queued" &&
    (Boolean(detail.execution.lastError?.trim()) ||
      detail.tasks.some((task) =>
        task.steps.some((step) => ["blocked", "failed", "uncertain"].includes(step.status))
      ));
  $: canContinue =
    detail !== null &&
    (["planned", "paused", "recovery_required", "failed"].includes(detail.execution.status) || isStalledQueued);
  $: canOpenSession = Boolean(detail?.binding?.sessionId ?? detail?.execution.sourceUiSessionId);
  $: canRework = detail !== null && detail.execution.status !== "cancelled";
  $: canDelete = detail !== null && !["queued", "running", "verifying", "waiting_for_approval"].includes(detail.execution.status);
  $: canComplete = detail?.decisions.some(item => item.status === "open" && item.options.includes("confirm_completion")) ?? false;

  onMount(() => {
    mounted = true;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const connect = async () => {
      try {
        await streamDesktopPlans(endpoint, controller.signal, event => {
          online = true;
          if (event.type !== "heartbeat") { void refreshList(true); if (selectedId && selectedKind === "plan") void loadDetail(selectedId, true); if (selectedId && selectedKind === "kanban") void loadKanbanDetail(selectedId, true); }
        });
      } catch { /* Keep the last persisted snapshot visible during reconnection. */ }
      if (!controller.signal.aborted) { online = false; timer = setTimeout(() => void connect(), 1000); }
    };
    void connect();
    void loadDesktopAgents(endpoint).then(summary => { agents = summary.items; }).catch(() => { agents = []; });
    void loadDesktopProjects(endpoint).then(list => {
      projects = list;
      if (projectId && !list.some(project => project.id === projectId)) projectId = "";
    }).catch(() => { projects = []; });
    return () => { mounted = false; controller.abort(); clearTimeout(timer); };
  });

  async function refreshList(silent = false): Promise<void> {
    if (!endpoint) return;
    const seq = ++listSeq;
    if (!silent && !boardPage) boardLoading = true;
    try {
      const next = await loadDesktopKanbanBoard(endpoint, { search, projectId, limit: 200 });
      if (seq !== listSeq) return;
      boardPage = next; boardError = "";
    } catch (cause) { if (seq === listSeq) { boardError = String(cause instanceof Error ? cause.message : cause); online = false; } }
    finally { if (seq === listSeq) boardLoading = false; }
  }
  function focusDetail(): void {
    void tick().then(() => document.querySelector<HTMLElement>(".plans-detail .plans-back")?.focus());
  }
  function clearSelection(): void {
    const restoreId = selectedId;
    selectedKind = ""; selectedId = ""; detail = null; kanbanBundle = null;
    detailError = ""; kanbanError = ""; editorOpen = false; actionError = "";
    if (restoreId) void tick().then(() => {
      for (const card of document.querySelectorAll<HTMLElement>("[data-kanban-id]")) {
        if (card.dataset.kanbanId === restoreId) { card.focus(); return; }
      }
    });
  }
  function openCreate(): void {
    createError = ""; createProjectId = projectId; createOpen = true;
  }
  async function selectPlan(planId: string): Promise<void> {
    selectedKind = "plan"; selectedId = planId; kanbanBundle = null; kanbanError = ""; detail = null; detailError = ""; editorOpen = false; actionError = "";
    focusDetail();
    await loadDetail(planId);
  }
  async function selectKanban(executionId: string): Promise<void> {
    selectedKind = "kanban"; selectedId = executionId; detail = null; detailError = ""; kanbanBundle = null; kanbanError = ""; actionError = "";
    focusDetail();
    await loadKanbanDetail(executionId);
  }
  async function loadDetail(planId: string, silent = false): Promise<void> {
    const seq = ++requestSeq;
    if (!silent) { detailLoading = true; detailError = ""; }
    try {
      const next = await loadDesktopPlan(endpoint, planId);
      if (seq === requestSeq && selectedId === planId && (!detail || next.execution.version >= detail.execution.version)) detail = next;
    } catch (cause) { if (seq === requestSeq && (!silent || !detail)) detailError = String(cause instanceof Error ? cause.message : cause); }
    finally { if (seq === requestSeq) detailLoading = false; }
  }
  async function loadKanbanDetail(executionId: string, silent = false): Promise<void> {
    const seq = ++requestSeq;
    if (!silent) { kanbanLoading = true; kanbanError = ""; }
    try {
      const next = await loadDesktopKanbanTask(endpoint, executionId);
      if (seq === requestSeq && selectedId === executionId && (!kanbanBundle || next.detail.execution.version >= kanbanBundle.detail.execution.version)) kanbanBundle = next;
    } catch (cause) { if (seq === requestSeq && (!silent || !kanbanBundle)) kanbanError = String(cause instanceof Error ? cause.message : cause); }
    finally { if (seq === requestSeq) kanbanLoading = false; }
  }
  async function action(input: DesktopPlanActionRequest): Promise<void> {
    if (busy) return;
    busy = true; actionError = "";
    try {
      const response = await runDesktopPlanAction(endpoint, input);
      const nextId = response.item?.execution.id;
      if (nextId && selectedId === nextId) {
        if (selectedKind === "kanban") void loadKanbanDetail(nextId, true);
        else if (!detail || (response.item && response.item.execution.version >= detail.execution.version)) detail = response.item ?? detail;
      }
      if (response.deleted && "planId" in input && selectedId === input.planId) clearSelection();
      await refreshList(true);
    } catch (cause) { actionError = String(cause instanceof Error ? cause.message : cause); }
    finally { busy = false; }
  }
  async function createTask(payload: Extract<DesktopPlanActionRequest, { action: "kanban_create" }>): Promise<void> {
    if (createBusy) return;
    createBusy = true; createError = "";
    try {
      const response = await runDesktopPlanAction(endpoint, payload);
      createOpen = false;
      await refreshList(true);
      if (response.item) void selectKanban(response.item.execution.id);
    } catch (cause) { createError = String(cause instanceof Error ? cause.message : cause); }
    finally { createBusy = false; }
  }
  function openItem(item: DesktopKanbanBoardItem): void {
    if (item.kind === "kanban") void selectKanban(item.executionId);
    else void selectPlan(item.executionId);
  }
  async function moveItem(item: DesktopKanbanBoardItem, stage: DesktopKanbanStage): Promise<void> {
    if (stage === "cancelled") {
      pendingDestructive = { kind: "cancel", planId: item.executionId, expectedVersion: item.version };
      return;
    }
    if (item.kind !== "kanban") return;
    if (stage === "doing") {
      await action({ action: "kanban_start", planId: item.executionId, expectedVersion: item.version, actionId: crypto.randomUUID() });
      return;
    }
    if (stage === "todo") {
      await action({ action: "pause", planId: item.executionId, expectedVersion: item.version, actionId: crypto.randomUUID() });
    }
  }
  async function completeActive(): Promise<void> {
    const version = selectedKind === "kanban" ? kanbanBundle?.detail.execution.version : detail?.execution.version;
    const planId = selectedId;
    if (!version) return;
    await action({ action: "complete", planId, expectedVersion: version, actionId: crypto.randomUUID() });
  }
  async function snoozeFollowUp(): Promise<void> {
    const version = kanbanBundle?.detail.execution.version;
    if (!version || !selectedId) return;
    const until = new Date(Date.now() + 3_600_000).toISOString();
    await action({ action: "follow_up_snooze", planId: selectedId, expectedVersion: version, until });
  }
  async function completeFollowUp(): Promise<void> {
    const version = kanbanBundle?.detail.execution.version;
    if (!version || !selectedId) return;
    await action({ action: "follow_up_complete", planId: selectedId, expectedVersion: version });
  }
  async function deletePlan(): Promise<void> {
    if (detail) pendingDestructive = { kind: "delete", planId: detail.execution.id, expectedVersion: detail.execution.version };
  }
  async function confirmDestructive(): Promise<void> {
    const pending = pendingDestructive;
    if (!pending) return;
    pendingDestructive = null;
    await action(pending.kind === "delete"
      ? { action: "delete", planId: pending.planId, expectedVersion: pending.expectedVersion }
      : { action: "cancel", planId: pending.planId, expectedVersion: pending.expectedVersion, actionId: crypto.randomUUID() });
  }
  async function control(kind: "pause" | "cancel") {
    const version = selectedKind === "kanban" ? kanbanBundle?.detail.execution.version : detail?.execution.version;
    if (!version) return;
    if (kind === "cancel") {
      pendingDestructive = { kind: "cancel", planId: selectedId, expectedVersion: version };
      return;
    }
    await action({ action: kind, planId: selectedId, expectedVersion: version, actionId: crypto.randomUUID() });
  }
  async function startKanban() {
    const version = kanbanBundle?.detail.execution.version;
    if (version) await action({ action: "kanban_start", planId: selectedId, expectedVersion: version, actionId: crypto.randomUUID() });
  }
  async function answerKanban(text: string) {
    // 插话 (spec 执行形态修订): a live round receives the text immediately;
    // with no round running the server queues it as a pending input.
    await action({ action: "kanban_steer", planId: selectedId, text });
  }
  async function addKanbanBudget(tokens: number) {
    const version = kanbanBundle?.detail.execution.version;
    if (version) await action({ action: "kanban_budget", planId: selectedId, expectedVersion: version, addTokens: tokens });
  }
  async function saveKanbanConditions(conditions: string[]) {
    const version = kanbanBundle?.detail.execution.version;
    if (version) await action({ action: "kanban_conditions", planId: selectedId, expectedVersion: version, conditions });
  }
  async function decide(kind: "approval" | "answer", id: string, value: string) {
    const version = selectedKind === "kanban" ? kanbanBundle?.detail.execution.version : detail?.execution.version;
    if (!version) return;
    const common = { planId: selectedId, expectedVersion: version, actionId: crypto.randomUUID() };
    await action(kind === "approval" ? { ...common, action: "approval", approvalId: id, status: value as "approved" | "rejected" } : { ...common, action: "answer", decisionId: id, answer: value });
  }
  async function continuePlan(resume: boolean) {
    if (!detail) return;
    const fallbackSessionId = detail.binding?.sessionId ?? detail.execution.sourceUiSessionId;
    if (!resume) { onContinuePlan({ planId: detail.execution.id, sessionId: fallbackSessionId, projectId: detail.execution.sourceProjectId, resume: false }); return; }
    const sessionId = receiver === "current"
      ? (targetSessionId || fallbackSessionId)
      : receiver === "source"
        ? fallbackSessionId
        : undefined;
    const approvedCurrent =
      Boolean(detail.binding) &&
      detail.binding!.approvedVersion === detail.execution.currentPlanVersion;
    const keepExistingBinding =
      approvedCurrent &&
      receiver !== "new" &&
      (!sessionId || sessionId === detail.binding!.sessionId) &&
      mode === detail.binding!.mode;
    if (keepExistingBinding && detail.execution.status !== "planned") {
      await action({
        action: "resume",
        planId: detail.execution.id,
        expectedVersion: detail.execution.version,
        actionId: crypto.randomUUID()
      });
      return;
    }
    await action({ action: "approve", planId: detail.execution.id, expectedVersion: detail.execution.version, sessionId: sessionId || undefined, mode });
  }
  const planStatusKeys: Record<DesktopPlanStatus, keyof Translation> = { not_started: "planBoardStatusNotStarted", in_progress: "planBoardStatusInProgress", needs_attention: "planBoardStatusAttention", finished: "planBoardStatusFinished", archived: "planBoardStatusArchived" };
  const stepStatusKeys: Record<string, keyof Translation> = { pending: "durableStatusPlanned", running: "planStatusExecuting", completed: "planStatusCompleted", skipped: "planEditorSkipped", uncertain: "planStatusBlocked", blocked: "planStatusBlocked", failed: "planStatusBlocked" };
  function planStatusLabel(status: DesktopPlanStatus): string { return copy[planStatusKeys[status]]; }
  function stepStatusLabel(status: string): string { return copy[stepStatusKeys[status] ?? "durableStatusPlanned"]; }
  function statusBucket(status: DesktopDurableExecutionStatus): DesktopPlanStatus {
    if (status === "planned") return "not_started"; if (status === "completed") return "archived"; if (status === "cancelled") return "finished";
    return ["queued", "running", "verifying"].includes(status) ? "in_progress" : "needs_attention";
  }
  function taskProgress(task: DesktopPlanDetail["tasks"][number]) { return copy.planBoardStepsCount.replace("{done}", String(task.steps.filter(step => step.status === "completed").length)).replace("{total}", String(task.steps.length)); }
  function stepOutputSummary(summary?: string) { return summary === "The bounded Agent attempt completed this plan step." ? copy.durableStepAttemptCompleted : summary?.startsWith("Run detail for completed step") ? copy.durableEvidence : summary ?? ""; }
  function criterionLabel(description: string) { return description === "The plan's requested outcome is verified." ? copy.planBoardDefaultCriterion : description === "Every step in the accepted plan has completed." ? copy.durableCriterionAllStepsComplete : description; }
  function criterionResultLabel(result: "unproven" | "passed" | "failed") { return result === "passed" ? copy.planStatusCompleted : result === "failed" ? copy.planStatusBlocked : copy.durableStatusPlanned; }
  function resolveWaitingText(plan: DesktopPlanDetail) { return plan.projection.waiting?.kind === "review" ? copy.planReviewPrompt : plan.projection.waiting?.kind === "recovery" ? copy.planBoardRecoveryReason : plan.execution.waitingReason ?? ""; }
</script>

{#snippet headerActions()}
  <div class="workspace-header-tools">
    {#if !selectedKind}<WorkspaceSearch value={search} label={copy.planBoardSearchLabel} placeholder={copy.planBoardSearchPlaceholder} closeLabel={copy.closeSearch} onInput={(value) => { search = value; }} />{/if}
  </div>
{/snippet}
<ChatHeader title={copy.planBoardTitle} actions={headerActions} />

<div class="plans-shell">
  <div class="plans-board-view" class:is-hidden={Boolean(selectedKind)}>
    {#if projects.length > 0 || !online}
      <div class="plans-toolbar">
        {#if projects.length > 0}
          <SelectControl value={projectId} ariaLabel={copy.projects} options={[{ value: "", label: copy.planEditorAllProjects }, ...projects.map(project => ({ value: project.id, label: project.name }))]} onChange={value => { projectId = value; }} />
        {/if}
        {#if !online}
          <p class="plans-connection" role="status"><span class="plans-live-dot" aria-hidden="true"></span>{copy.planEditorOffline}</p>
        {/if}
      </div>
    {/if}
    <div class="plans-board-scroll">
      <KanbanBoard page={boardPage} loading={boardLoading} error={boardError} {copy} onOpen={openItem} onMove={moveItem} onCreate={openCreate} onRetry={() => void refreshList()} />
    </div>
  </div>

  {#if selectedKind}
  <section class="plans-detail" aria-label={selectedKind === "kanban" ? kanbanBundle?.task.title ?? copy.planBoardTitle : detail?.meta.title ?? copy.planBoardTitle}>
    {#if selectedKind === "kanban"}
      {#key selectedId}
        <KanbanTaskDetail
          bundle={kanbanBundle}
          loading={kanbanLoading}
          error={kanbanError}
          {busy}
          {copy}
          {formatTime}
          {endpoint}
          onStart={startKanban}
          onBack={clearSelection}
          onOpenSession={(input) => onContinuePlan({ planId: selectedId, sessionId: input.sessionId, projectId: input.projectId, resume: false })}
          onOpenMemberSession={onOpenMemberSession}
          onPause={() => void control("pause")}
          onCancel={() => void control("cancel")}
          onComplete={() => void completeActive()}
          onAnswer={(text) => void answerKanban(text)}
          onAddBudget={(tokens) => void addKanbanBudget(tokens)}
          onApproval={(approvalId, status) => void decide("approval", approvalId, status)}
          onDecide={(decisionId, answer) => void decide("answer", decisionId, answer)}
          onConditions={(conditions) => void saveKanbanConditions(conditions)}
          onFollowUpSnooze={() => void snoozeFollowUp()}
          onFollowUpComplete={() => void completeFollowUp()}
        />
      {/key}
      {#if actionError}<p class="plans-action-error" role="alert">{actionError}</p>{/if}
    {:else if detailLoading && !detail}
      <header class="plans-detail-head">
        <button type="button" class="plans-back" title={copy.back} aria-label={copy.back} onclick={() => clearSelection()}><ArrowLeft size={16} aria-hidden="true" /></button>
      </header>
      <div class="plans-state" role="status"><Loader size={16} aria-hidden="true" />{copy.loading}</div>
    {:else if !detail && detailError}
      <header class="plans-detail-head">
        <button type="button" class="plans-back" title={copy.back} aria-label={copy.back} onclick={() => clearSelection()}><ArrowLeft size={16} aria-hidden="true" /></button>
      </header>
      <div class="plans-state" role="alert"><p>{detailError}</p><Button onclick={() => void loadDetail(selectedId)}>{copy.retryLoading}</Button></div>
    {:else if !detail}
      <header class="plans-detail-head">
        <button type="button" class="plans-back" title={copy.back} aria-label={copy.back} onclick={() => clearSelection()}><ArrowLeft size={16} aria-hidden="true" /></button>
      </header>
      <div class="plans-state" role="status">{copy.loading}</div>
    {:else}
      <header class="plans-detail-head">
        <button type="button" class="plans-back" title={copy.back} aria-label={copy.back} onclick={() => clearSelection()}><ArrowLeft size={16} aria-hidden="true" /></button>
        <div class="plans-detail-title">
          <div class="plans-title-row">
            <h2>{detail.meta.title}</h2>
            <span class="plans-chip" data-plan-status={statusBucket(detail.execution.status)}>{planStatusLabel(statusBucket(detail.execution.status))}</span>
          </div>
          <p class="plans-subtitle">
            <span class="plans-mono" translate="no">{detail.execution.shortHandle}</span>
            <span class="plans-dot" aria-hidden="true">·</span>
            <span>{copy.planBoardVersion} {detail.execution.currentPlanVersion}</span>
            <span class="plans-dot" aria-hidden="true">·</span>
            <span>{copy.planBoardUpdated} {formatTime(detail.execution.updatedAt)}</span>
          </p>
        </div>
      </header>

      {#if !editorOpen}
      <div class="plans-actions">
        <div class="plans-actions-leading">
          {#if canRework}<Button variant="icon" title={copy.planEditorTitle} disabled={busy || editorOpen} onclick={() => editorOpen = true}><Pen size={16} aria-hidden="true" /></Button>{/if}
        </div>
        <div class="plans-actions-trailing">
          {#if canContinue}
            <SelectControl value={mode} ariaLabel={copy.planEditorMode} options={[{ value: "manual", label: copy.permissionModeManual }, { value: "accept_edits", label: copy.permissionModeAcceptEdits }]} onChange={value => mode = value as typeof mode} />
            <SelectControl value={receiver} ariaLabel={copy.planEditorReceiver} options={[{ value: "current", label: copy.planEditorCurrentSession, disabled: !targetSessionId }, { value: "source", label: copy.planBoardOpenSession, disabled: !detail.execution.sourceUiSessionId && !detail.binding }, { value: "new", label: copy.planEditorNewSession }]} onChange={value => receiver = value} />
          {/if}
          {#if detail.controlRequest}<span role="status">{detail.controlRequest === "pause" ? copy.planEditorPausing : copy.planEditorCancelling}</span>{/if}
          {#if ["queued", "running", "waiting_for_approval", "waiting_for_user", "verifying"].includes(detail.execution.status)}
            <Button variant="icon" title={copy.durablePause} disabled={busy || Boolean(detail.controlRequest)} onclick={() => void control("pause")}><Pause size={16} aria-hidden="true" /></Button>
            <Button variant="icon" danger title={copy.durableCancel} disabled={busy || Boolean(detail.controlRequest)} onclick={() => void control("cancel")}><StopCircle size={16} aria-hidden="true" /></Button>
          {/if}
          {#if canDelete}<Button variant="icon" danger title={copy.planBoardDelete} disabled={busy} onclick={() => void deletePlan()}><Trash size={16} aria-hidden="true" /></Button>{/if}
          {#if canComplete}<Button variant="primary" class="plans-icon-action" title={copy.planBoardMarkComplete} disabled={busy} onclick={() => void completeActive()}><Check size={16} aria-hidden="true" /></Button>{/if}
          {#if canOpenSession}<Button variant="icon" title={copy.planBoardOpenSession} onclick={() => void continuePlan(false)}><Message size={16} aria-hidden="true" /></Button>{/if}
          {#if canContinue}<Button variant="primary" class="plans-icon-action" title={detail?.execution.status === "planned" ? copy.planBoardStart : copy.planBoardResume} disabled={busy || editorOpen} onclick={() => void continuePlan(true)}><Play size={16} aria-hidden="true" /></Button>{/if}
        </div>
      </div>

      {/if}
      <div class="plans-detail-scroll" class:editing={editorOpen}>
        {#if editorOpen}
          {#key detail.execution.id}<PlanEditor {detail} {endpoint} {copy} onClose={() => editorOpen = false} onSaved={(next) => { if (selectedId === next.execution.id && (!detail || next.execution.version >= detail.execution.version)) { detail = next; editorOpen = false; } void refreshList(true); }} />{/key}
        {:else}
        {#each detail.approvals.filter(item => item.status === "pending") as approval (approval.id)}
          <section class="plans-card plans-attention"><h3>{approval.title}</h3><p>{approval.summary}</p><div class="plans-response-actions"><Button disabled={busy} onclick={() => void decide("approval", approval.id, "rejected")}>{copy.planReject}</Button><Button variant="primary" disabled={busy} onclick={() => void decide("approval", approval.id, "approved")}>{copy.planEditorApproveOnce}</Button></div></section>
        {/each}
        {#each detail.decisions.filter(item => item.status === "open") as decision (decision.id)}
          <section class="plans-card plans-attention"><h3>{copy.planBoardStatusAttention}</h3><p>{decision.question}</p><div class="plans-response-actions">{#each decision.options as answer (answer)}<Button disabled={busy} onclick={() => void decide("answer", decision.id, answer)}>{answer === "confirm_completion" ? copy.planBoardMarkComplete : answer === "retry_after_recovery_review" ? copy.durableRetryAfterRecoveryReview : answer === "completed" ? copy.planStatusCompleted : copy.continueAction}</Button>{/each}</div></section>
        {/each}
        <section class="plans-card plans-overview">
          {#if detail.meta.summary}<p class="plans-summary-text">{detail.meta.summary}</p>{/if}
          <div class="plans-progress-heading"><h3 class="plans-section-title">{copy.planBoardProgress}</h3><span class="plans-count">{copy.planBoardStepsCount.replace("{done}", String(completedCount)).replace("{total}", String(totalCount))}</span></div>
          <div class="plans-progress">
            <div class="plans-progress-track" role="progressbar" aria-label={copy.planBoardProgress} aria-valuenow={progressPercent} aria-valuemin="0" aria-valuemax="100"><span style={"transform: scaleX(" + progressPercent / 100 + ")"}></span></div>
          </div>
          {#if detail.projection.nextStep}<p class="plans-current"><span>{copy.planBoardCurrentStep}</span>{detail.projection.nextStep.title}</p>{/if}
          {#if waitingText}<p class="plans-waiting"><strong>{copy.durableWaitingReason}</strong>{waitingText}</p>{/if}
          {#if detail.execution.lastError}<p class="plans-error-alert">{detail.execution.lastError}</p>{/if}
        </section>

        <section class="plans-card">
          <h3 class="plans-section-title">{copy.planBoardTasks}<span class="plans-section-count">{detail.tasks.length}</span></h3>
          <ol class="plans-tasks">
            {#each detail.tasks as task, taskIndex (task.id)}
              <li class="plans-task">
                <header class="plans-task-head">
                  <strong><span class="plans-task-index">{String(taskIndex + 1).padStart(2, "0")}</span>{task.title}</strong>
                  <span>{taskProgress(task)}</span>
                </header>
                {#if task.description}<p class="plans-task-desc">{task.description}</p>{/if}
                {#if task.steps.length === 0}
                  <p class="plans-task-desc">{copy.planBoardNoSteps}</p>
                {:else}
                  <ul class="plans-steps">
                    {#each task.steps as step (step.id)}
                      <li class="plans-step" data-status={step.status}>
                        <span class="plans-step-marker" aria-hidden="true">
                          {#if step.status === "completed" || step.status === "skipped"}<CheckCircle size={15} />
                          {:else if step.status === "running"}<Loader size={15} />
                          {:else if step.status === "blocked" || step.status === "failed" || step.status === "uncertain"}<TriangleWarning size={15} />
                          {:else}<Help size={15} />{/if}
                        </span>
                        <span class="plans-step-body">
                          <strong>{step.title}</strong>
                          {#if stepOutputSummary(step.outputSummary)}<small>{stepOutputSummary(step.outputSummary)}</small>{/if}
                        </span>
                        <span class="plans-step-status">{stepStatusLabel(step.status)}</span>
                      </li>
                    {/each}
                  </ul>
                {/if}
              </li>
            {/each}
          </ol>
        </section>

        {#if currentCriteria.length > 0}
          <section class="plans-card">
            <h3 class="plans-section-title">{copy.planBoardAcceptance}<span class="plans-section-count">{currentCriteria.length}</span></h3>
            <ul class="plans-criteria">
              {#each currentCriteria as criterion (criterion.id)}
                <li class="plans-criterion" data-result={criterion.result}>
                  <span class="plans-criterion-marker" aria-hidden="true">
                    {#if criterion.result === "passed"}<CheckCircle size={14} />
                    {:else if criterion.result === "failed"}<TriangleWarning size={14} />
                    {:else}<Help size={14} />{/if}
                  </span>
                  <span class="plans-criterion-text">{criterionLabel(criterion.description)}</span>
                  <span class="plans-criterion-result">{criterionResultLabel(criterion.result)}</span>
                </li>
              {/each}
            </ul>
          </section>
        {/if}

        {/if}
      </div>

      {#if actionError}<p class="plans-action-error" role="alert">{actionError}</p>{/if}

    {/if}
  </section>
  {/if}
</div>

<KanbanTaskCreate open={createOpen} busy={createBusy} {copy} {projects} initialProjectId={createProjectId} {agents} onCreate={(payload) => void createTask(payload)} onClose={() => createOpen = false} />
{#if createError}<p class="plans-action-error" role="alert">{createError}</p>{/if}

{#if pendingDestructive}
  <AlertDialog
    open={true}
    busy={busy}
    contentClass="modal-card"
    labelledBy="plan-destructive-title"
    describedBy="plan-destructive-description"
    onOpenChange={(next) => { if (!next) pendingDestructive = null; }}
  >
    <header class="modal-head"><strong id="plan-destructive-title">{pendingDestructive.kind === "delete" ? copy.planBoardDelete : copy.durableCancel}</strong></header>
    <div class="modal-body"><p id="plan-destructive-description">{pendingDestructive.kind === "delete" ? copy.planBoardDeleteConfirm : copy.durableCancelConfirm}</p></div>
    <footer class="provider-modal-foot">
      <button class="secondary-button" type="button" disabled={busy} onclick={() => (pendingDestructive = null)}>{copy.cancel}</button>
      <button class="primary-button danger-action" type="button" disabled={busy} onclick={() => void confirmDestructive()}>{pendingDestructive.kind === "delete" ? copy.planBoardDelete : copy.durableCancel}</button>
    </footer>
  </AlertDialog>
{/if}
