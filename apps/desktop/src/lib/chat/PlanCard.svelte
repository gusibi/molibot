<script lang="ts">
  import type { DesktopConversationPlan } from "@molibot/desktop-contract";
  import type { A2uiSurfaceAction } from "@molibot/shared/a2ui/types";
  import type { Translation } from "../i18n";
  import A2uiSurface from "../a2ui/A2uiSurface.svelte";
  import { planToA2uiSurface } from "../a2ui/workflowAdapters";
  import { sessionPlanProgress, sessionPlanInspector } from "./sessionPlanUi";

  let {
    plan,
    copy,
    disabled = false,
    inInspector = false,
    onResolve
  }: {
    plan: DesktopConversationPlan;
    copy: Translation;
    disabled?: boolean;
    inInspector?: boolean;
    onResolve: (
      decision: "accept" | "reject" | "modify" | "complete" | "resume",
      edits?: { title: string; summary: string; steps: string[]; mode?: "manual" | "accept_edits" }
    ) => void;
  } = $props();

  let editing = $state(false);
  let draftTitle = $state("");
  let draftSummary = $state("");
  let draftSteps = $state("");
  const mountedAt = Date.now();

  let live = $derived($sessionPlanProgress[plan.id]);
  let current = $derived(live && (live.updatedAt ?? "") >= (plan.updatedAt ?? "") ? live : plan);

  function openProgress(): void {
    sessionPlanInspector.set({ plan: current, complete: () => onResolve("complete") });
  }

  function startEditing(): void {
    draftTitle = current.title;
    draftSummary = current.summary;
    draftSteps = current.steps.map((step) => step.text).join("\n");
    editing = true;
  }

  function splitSteps(): string[] {
    return draftSteps.split(/\r?\n/).map((step) => step.trim()).filter(Boolean);
  }

  function saveEdits(): void {
    onResolve("modify", { title: draftTitle, summary: draftSummary, steps: splitSteps() });
    editing = false;
  }

  function handleAction(action: A2uiSurfaceAction): void {
    if (action.kind !== "command") return;
    if (action.command === "plan_open_progress") {
      openProgress();
      return;
    }
    if (action.command === "plan_decision") {
      const decision = typeof action.payload?.decision === "string" ? action.payload.decision : "";
      if (decision === "modify") {
        startEditing();
        return;
      }
      if (decision === "reject") {
        onResolve("reject");
        return;
      }
      if (decision === "complete") {
        onResolve("complete");
        return;
      }
      if (decision === "resume") {
        onResolve("resume");
        return;
      }
      if (decision === "accept_manual" || decision === "accept_edits") {
        onResolve("accept", {
          title: current.title,
          summary: current.summary,
          steps: current.steps.map((step) => step.text),
          mode: decision === "accept_manual" ? "manual" : "accept_edits"
        });
      }
    }
  }

  let surface = $derived(
    planToA2uiSurface({
      plan: current,
      copy,
      disabled,
      inInspector,
      waitingSince: current.status === "proposed" ? mountedAt : undefined
    })
  );

  let ctx = $derived({
    copy,
    onAction: handleAction
  });
</script>

{#if current.status === "proposed" && inInspector}
  <p role="status">{copy.loading}</p>
{:else if current.status === "proposed" && editing}
  <section class="a2ui-surface" data-testid="decision-card" data-decision-id={`plan-${plan.id}`} aria-label={copy.planTitle}>
    <header class="a2ui-surface-head">
      <div class="a2ui-surface-head-copy">
        <h3 class="a2ui-surface-title">{copy.planTitle}</h3>
        <p class="a2ui-surface-subtitle">{current.title}</p>
      </div>
    </header>
    <div class="a2ui-surface-body">
      <div class="plan-editor">
        <label><span>{copy.planName}</span><input bind:value={draftTitle} autocomplete="off" /></label>
        <label><span>{copy.planSummary}</span><textarea rows="3" bind:value={draftSummary}></textarea></label>
        <label><span>{copy.planSteps}</span><textarea rows="8" bind:value={draftSteps}></textarea></label>
      </div>
      <div class="a2ui-button-group" style="margin-top: 12px;">
        <button type="button" class="a2ui-action-btn is-primary" {disabled} onclick={saveEdits}>{copy.planSaveChanges}</button>
        <button type="button" class="a2ui-action-btn is-ghost" onclick={() => { editing = false; }}>{copy.cancel}</button>
      </div>
    </div>
  </section>
{:else}
  <div class="a2ui-workflow-shell">
    <A2uiSurface {surface} {ctx} />
  </div>
{/if}
