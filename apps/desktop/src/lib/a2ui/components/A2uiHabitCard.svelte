<script lang="ts">
  import Check from "reicon-svelte/icons/Check";
  import Flame from "reicon-svelte/icons/Flame";
  import type { A2uiHabitCardNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let {
    node,
    ctx
  }: {
    node: A2uiHabitCardNode;
    ctx: A2uiRenderContext;
  } = $props();

  let isCjk = $derived(/[\u4e00-\u9fff]/.test(`${node.title}${node.subtitle ?? ""}`));
  let hasGoal = $derived(node.completed !== undefined && node.goal !== undefined && node.goal > 0);
  let ratio = $derived(
    hasGoal ? Math.max(0, Math.min(1, (node.completed ?? 0) / (node.goal ?? 1))) : 0
  );
  let pct = $derived(Math.round(ratio * 100));

  const RING_R = 22;
  const RING_C = 2 * Math.PI * RING_R;
  let ringOffset = $derived(RING_C * (1 - ratio));

  function triggerAction(): void {
    if (!node.actionPrompt || !ctx.onAction) return;
    ctx.onAction({ kind: "send_prompt", prompt: node.actionPrompt, label: node.actionLabel });
  }
</script>

<div class="a2ui-habit" data-tone={node.tone ?? "accent"}>
  <div class="a2ui-habit-head">
    <div class="a2ui-habit-info">
      <div class="a2ui-habit-title-row">
        <h5 class="a2ui-habit-title">{node.title}</h5>
        {#if node.streak !== undefined}
          <span class="a2ui-habit-streak tnum">
            <Flame size={12} aria-hidden="true" />
            <span>{node.streak}{node.streakUnit ?? (isCjk ? " 天" : "d")}</span>
          </span>
        {/if}
      </div>
      {#if node.subtitle}
        <p class="a2ui-habit-subtitle">{node.subtitle}</p>
      {/if}
    </div>

    {#if hasGoal}
      <div class="a2ui-habit-ring-wrap" aria-label={`${pct}%`}>
        <svg class="a2ui-habit-ring" width="54" height="54" viewBox="0 0 54 54" aria-hidden="true">
          <circle class="a2ui-habit-ring-track" cx="27" cy="27" r={RING_R} stroke-width="4.5" fill="none" />
          <circle
            class="a2ui-habit-ring-fill"
            cx="27"
            cy="27"
            r={RING_R}
            stroke-width="4.5"
            fill="none"
            stroke-linecap="round"
            stroke-dasharray={RING_C}
            stroke-dashoffset={ringOffset}
            transform="rotate(-90 27 27)"
          />
        </svg>
        <div class="a2ui-habit-ring-center tnum">
          <span class="a2ui-habit-ring-pct">{pct}%</span>
        </div>
      </div>
    {/if}
  </div>

  {#if hasGoal}
    <div class="a2ui-habit-goal-line tnum">
      <span>{isCjk ? "今日目标" : "Today"}</span>
      <strong>{node.completed} / {node.goal}{node.unit ? ` ${node.unit}` : ""}</strong>
    </div>
  {/if}

  {#if node.days?.length}
    <div class="a2ui-habit-days" role="list">
      {#each node.days as day, idx (`${day.label}-${idx}`)}
        <div class="a2ui-habit-day" class:is-done={day.done} role="listitem">
          <span class="a2ui-habit-day-dot" aria-hidden="true">
            {#if day.done}
              <Check size={11} />
            {/if}
          </span>
          <span class="a2ui-habit-day-label tnum">{day.label}</span>
        </div>
      {/each}
    </div>
  {/if}

  {#if node.actionPrompt && ctx.onAction}
    <div class="a2ui-habit-foot">
      <button type="button" class="a2ui-btn is-secondary" onclick={triggerAction}>
        {node.actionLabel || (isCjk ? "今日打卡" : "Check in")}
      </button>
    </div>
  {/if}
</div>
