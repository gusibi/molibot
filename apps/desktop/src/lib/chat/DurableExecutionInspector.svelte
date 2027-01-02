<script lang="ts">
  import { onMount } from "svelte";
  import Loader from "reicon-svelte/icons/Loader";
  import X from "reicon-svelte/icons/X";
  import type {
    DesktopDurableExecutionActionRequest,
    DesktopDurableExecutionEvidenceRead,
    DesktopDurableExecutionInspection
  } from "@molibot/desktop-contract";
  import type { A2uiSurfaceAction } from "@molibot/shared/a2ui/types";
  import { loadDesktopDurableEvidence, loadDesktopDurableExecution, runDesktopDurableExecutionAction } from "../api";
  import type { Translation } from "../i18n";
  import A2uiSurface from "../a2ui/A2uiSurface.svelte";
  import AlertDialog from "../components/ui/AlertDialog.svelte";
  import { durableInspectionToA2uiSurfaces } from "../a2ui/workflowAdapters";

  let {
    endpoint,
    executionId,
    copy,
    onClose,
    motionClosing = false,
    onMotionEnd = () => {},
    onChanged = () => {},
    onResumed = () => {},
    onRequestFeedback = () => {}
  }: {
    endpoint: string;
    executionId: string;
    copy: Translation;
    onClose: () => void;
    motionClosing?: boolean;
    onMotionEnd?: (event: TransitionEvent) => void;
    onChanged?: () => void;
    onResumed?: (executionId: string) => void;
    onRequestFeedback?: () => void;
  } = $props();

  let detail = $state<DesktopDurableExecutionInspection | null>(null);
  let loading = $state(false);
  let busy = $state(false);
  let error = $state("");
  let cancelConfirmOpen = $state(false);
  let loadedKey = $state("");
  let evidenceReads = $state<Record<string, DesktopDurableExecutionEvidenceRead>>({});
  let evidenceExpanded = $state<Record<string, boolean>>({});

  let requestKey = $derived(endpoint + "|" + executionId);
  $effect(() => {
    const key = requestKey;
    if (key && key !== loadedKey) {
      loadedKey = key;
      detail = null;
      error = "";
      evidenceReads = {};
      evidenceExpanded = {};
      void loadDetail();
    }
  });

  let isPlanRecord = $derived(detail?.execution.activationReason === "plan");
  let isStalledQueued = $derived(
    detail?.execution.status === "queued" &&
      (Boolean(detail.execution.lastError?.trim()) ||
        detail.steps.some(
          (step) =>
            step.planVersion === detail?.execution.currentPlanVersion &&
            ["blocked", "failed", "uncertain"].includes(step.status)
        ))
  );
  let canResume = $derived(
    detail !== null &&
      (["paused", "recovery_required", "failed"].includes(detail.execution.status) || isStalledQueued)
  );
  let visibleEvidenceReads = $derived(
    Object.fromEntries(
      Object.entries(evidenceReads).filter(([id]) => Boolean(evidenceExpanded[id]))
    )
  );
  let surfaces = $derived(
    detail
      ? durableInspectionToA2uiSurfaces({
          detail,
          copy,
          busy,
          evidenceReads: visibleEvidenceReads
        })
      : []
  );

  onMount(() => {
    const timer = setInterval(() => {
      if (!loading && !busy && !document.hidden) void loadDetail();
    }, 2000);
    return () => clearInterval(timer);
  });

  async function loadDetail(): Promise<void> {
    loading = true;
    try {
      const key = requestKey;
      const next = await loadDesktopDurableExecution(endpoint, executionId);
      if (key === requestKey) detail = next;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      loading = false;
    }
  }

  function actionId(action: string): string {
    return "desktop-durable-" + action + "-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
  }

  async function runAction(action: "activate" | "pause" | "resume" | "cancel"): Promise<void> {
    if (!detail || busy) return;
    const input: DesktopDurableExecutionActionRequest = action === "activate"
      ? { action: "activate", executionId, expectedVersion: detail.execution.version }
      : action === "pause"
        ? { action: "pause", executionId, expectedVersion: detail.execution.version, actionId: actionId(action) }
        : action === "resume"
          ? { action: "resume", executionId, expectedVersion: detail.execution.version, actionId: actionId(action) }
          : { action: "cancel", executionId, expectedVersion: detail.execution.version, actionId: actionId(action) };
    busy = true;
    error = "";
    try {
      await runDesktopDurableExecutionAction(endpoint, input);
      await loadDetail();
      onChanged();
      if (action === "resume") onResumed(executionId);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      busy = false;
    }
  }

  async function answerDecision(decisionId: string, answer: string): Promise<void> {
    if (!detail || busy) return;
    busy = true;
    error = "";
    const input: DesktopDurableExecutionActionRequest = {
      action: "answer_decision",
      executionId,
      decisionId,
      answer,
      expectedVersion: detail.execution.version,
      actionId: actionId("answer")
    };
    try {
      await runDesktopDurableExecutionAction(endpoint, input);
      await loadDetail();
      onChanged();
      if (answer !== "confirm_completion") onResumed(executionId);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      busy = false;
    }
  }

  async function resolveApproval(approvalId: string, option: string): Promise<void> {
    if (!detail || busy) return;
    busy = true;
    error = "";
    const input: DesktopDurableExecutionActionRequest = {
      action: "resolve_approval",
      executionId,
      approvalId,
      status: option === "reject" ? "rejected" : "approved",
      ...(option === "approve_session" ? { selectedScope: "session" } : {}),
      ...(option === "approve_persistent" ? { selectedScope: "persistent" } : {}),
      ...(option === "approve_once" ? { selectedScope: "once" } : {}),
      expectedVersion: detail.execution.version,
      actionId: actionId("approval")
    };
    try {
      await runDesktopDurableExecutionAction(endpoint, input);
      await loadDetail();
      onChanged();
      if (option !== "reject") onResumed(executionId);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      busy = false;
    }
  }

  async function readEvidence(evidenceId: string): Promise<void> {
    if (!detail || busy) return;
    if (evidenceExpanded[evidenceId]) {
      const next = { ...evidenceExpanded };
      delete next[evidenceId];
      evidenceExpanded = next;
      return;
    }
    if (evidenceReads[evidenceId]) {
      evidenceExpanded = { ...evidenceExpanded, [evidenceId]: true };
      return;
    }
    busy = true;
    error = "";
    try {
      const evidence = await loadDesktopDurableEvidence(endpoint, executionId, evidenceId);
      evidenceReads = { ...evidenceReads, [evidenceId]: evidence };
      evidenceExpanded = { ...evidenceExpanded, [evidenceId]: true };
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      busy = false;
    }
  }

  function handleSurfaceAction(action: A2uiSurfaceAction): void {
    if (action.kind !== "command") return;
    const payload = action.payload ?? {};
    if (action.command === "read_evidence" && typeof payload.evidenceId === "string") {
      void readEvidence(payload.evidenceId);
      return;
    }
    if (action.command === "answer_decision" && typeof payload.decisionId === "string" && typeof payload.option === "string") {
      if (payload.option === "continue_work" && detail?.projection.waiting?.kind === "review") {
        onRequestFeedback();
      } else {
        void answerDecision(payload.decisionId, payload.option);
      }
      return;
    }
    if (action.command === "resolve_approval" && typeof payload.approvalId === "string" && typeof payload.option === "string") {
      void resolveApproval(payload.approvalId, payload.option);
    }
  }

  let a2uiCtx = $derived({
    copy,
    onAction: handleSurfaceAction
  });
</script>

<aside class="durable-inspector" class:motion-closing={motionClosing} aria-label={copy.durableExecution} ontransitionend={onMotionEnd}>
  <header class="durable-inspector-head">
    <div>
      <p class="durable-inspector-eyebrow">{copy.durableExecution} · {detail?.execution.shortHandle ?? "…"}</p>
      <h2>{detail?.execution.goal ?? copy.loading}</h2>
    </div>
    <button type="button" class="durable-inspector-close" aria-label={copy.closePanel} title={copy.closePanel} onclick={onClose}>
      <X size={16} aria-hidden="true" />
    </button>
  </header>

  {#if loading && !detail}
    <div class="durable-inspector-empty" role="status"><Loader size={14} aria-hidden="true" />{copy.loading}</div>
  {:else if error && !detail}
    <div class="durable-inspector-empty" role="alert"><p>{copy.durableLoadFailed}</p><small>{error}</small><button type="button" class="secondary-button" onclick={() => void loadDetail()}>{copy.retryLoading}</button></div>
  {:else if detail}
    <div class="durable-inspector-scroll">
      <div class="durable-inspector-surfaces">
        {#each surfaces as surface (surface.surfaceId)}
          <A2uiSurface {surface} ctx={a2uiCtx} />
        {/each}
      </div>
    </div>

    {#if error}<p class="durable-inspector-action-error" role="alert">{error}</p>{/if}
    {#if isPlanRecord && detail.execution.status === "planned"}
      <p class="durable-inspector-readonly">{copy.planBoardPanelReadOnly}</p>
    {:else}
      <footer class="durable-inspector-actions">
        {#if !isPlanRecord && detail.execution.status === "planned"}
          <button type="button" class="primary-button" disabled={busy} onclick={() => void runAction("activate")}>{busy ? copy.loading : copy.planBoardStart}</button>
        {:else if canResume}
          <button type="button" class="primary-button" disabled={busy} onclick={() => void runAction("resume")}>{busy ? copy.loading : copy.durableResume}</button>
        {:else if detail.execution.status === "queued" || detail.execution.status === "running" || detail.execution.status === "verifying"}
          <button type="button" class="secondary-button" disabled={busy} onclick={() => void runAction("pause")}>{copy.durablePause}</button>
        {/if}
        {#if !["completed", "failed", "cancelled"].includes(detail.execution.status) && detail.projection.waiting?.kind !== "review"}
          <button type="button" class="danger-button" disabled={busy} onclick={() => (cancelConfirmOpen = true)}>{copy.durableCancel}</button>
        {/if}
      </footer>
    {/if}
  {/if}
</aside>

{#if cancelConfirmOpen}
  <AlertDialog
    open={true}
    busy={busy}
    contentClass="modal-card"
    labelledBy="durable-cancel-title"
    describedBy="durable-cancel-description"
    onOpenChange={(next) => { if (!next) cancelConfirmOpen = false; }}
  >
    <header class="modal-head"><strong id="durable-cancel-title">{copy.durableCancel}</strong></header>
    <div class="modal-body"><p id="durable-cancel-description">{copy.durableCancelConfirm}</p></div>
    <footer class="provider-modal-foot">
      <button class="secondary-button" type="button" disabled={busy} onclick={() => (cancelConfirmOpen = false)}>{copy.cancel}</button>
      <button class="danger-button" type="button" disabled={busy} onclick={() => { cancelConfirmOpen = false; void runAction("cancel"); }}>{copy.durableCancel}</button>
    </footer>
  </AlertDialog>
{/if}

<style>
  .durable-inspector {
    display: flex;
    min-width: 0;
    min-height: 0;
    flex-direction: column;
    height: 100%;
    position: relative;
    background: transparent;
    color: var(--label-primary);
  }
  .durable-inspector::after {
    content: "";
    position: absolute;
    inset: 42px 0 0 0;
    z-index: -1;
    border-radius: 0 var(--rounded-md) var(--rounded-md) 0;
    background: var(--artifact-canvas, var(--surface-secondary));
    pointer-events: none;
  }
  .durable-inspector-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    height: 42px;
    min-height: 42px;
    box-sizing: border-box;
    padding: 0 14px;
    border-bottom: 0;
    background: transparent;
  }
  .durable-inspector-head > div { min-width: 0; flex: 1; display: flex; align-items: center; gap: 8px; }
  .durable-inspector-eyebrow { margin: 0; color: var(--label-tertiary); font-size: var(--fs-meta); line-height: 1; font-family: var(--font-mono); white-space: nowrap; }
  .durable-inspector-head h2 { overflow: hidden; margin: 0; font-size: var(--fs-label); line-height: var(--lh-label); font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
  .durable-inspector-close {
    display: grid;
    flex: none;
    place-items: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: var(--radius-small);
    background: transparent;
    color: var(--label-secondary);
    cursor: pointer;
  }
  .durable-inspector-close:hover { background: var(--fill); color: var(--label-primary); }
  .durable-inspector-close:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--card-bg), 0 0 0 4px var(--accent); }
  .durable-inspector-scroll { min-height: 0; flex: 1; overflow: auto; overscroll-behavior: contain; }
  .durable-inspector-surfaces { display: flex; flex-direction: column; gap: 12px; padding: 14px; }
  .durable-inspector-empty { display: grid; place-items: center; gap: 8px; min-height: 180px; padding: 24px; color: var(--label-secondary); text-align: center; }
  .durable-inspector-empty p { margin: 0; color: var(--label-primary); font-weight: 600; }
  .durable-inspector-empty small { max-width: 280px; overflow-wrap: anywhere; color: var(--label-tertiary); }
  .durable-inspector-action-error { margin: 0; padding: 8px 16px; color: var(--danger); font-size: var(--fs-meta); line-height: var(--lh-meta); }
  .durable-inspector-readonly { margin: 0; padding: 10px 16px; border-top: 1px solid var(--separator); background: var(--card-bg); color: var(--label-tertiary); font-size: var(--fs-meta); line-height: var(--lh-meta); }
  .durable-inspector-actions { display: flex; gap: 8px; padding: 12px 16px 16px; border-top: 1px solid var(--separator); background: var(--card-bg); }
  .durable-inspector-actions button { flex: 1; }
  .primary-button,
  .danger-button { min-height: 32px; padding: 0 12px; border: 1px solid transparent; border-radius: var(--rounded-sm); font: 500 var(--fs-label)/var(--lh-label) var(--font-ui); cursor: pointer; }
  .primary-button { background: var(--accent); color: var(--on-accent); }
  .primary-button:hover { background: var(--accent-hover); }
  .danger-button { border-color: color-mix(in srgb, var(--danger) 35%, var(--separator)); background: transparent; color: var(--danger); }
  .danger-button:hover { background: color-mix(in srgb, var(--danger) 8%, transparent); }
  .primary-button:focus-visible,
  .danger-button:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--card-bg), 0 0 0 4px var(--accent); }
  button:disabled { cursor: wait; opacity: .55; }
</style>
