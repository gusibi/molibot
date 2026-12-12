<script lang="ts">
  import Bell from "reicon-svelte/icons/Bell";
  import Calendar from "reicon-svelte/icons/Calendar";
  import Clock from "reicon-svelte/icons/Clock";
  import Repeat from "reicon-svelte/icons/Repeat";
  import type { A2uiButtonItem, A2uiReminderCardNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let {
    node,
    ctx
  }: {
    node: A2uiReminderCardNode;
    ctx: A2uiRenderContext;
  } = $props();

  let isCjk = $derived(
    /[\u4e00-\u9fff]/.test(`${node.title}${node.date ?? ""}${node.notes ?? ""}`)
  );

  let dateLeaf = $derived.by(() => {
    const raw = (node.date ?? "").trim();
    if (!raw) return null;
    const iso = raw.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (iso) {
      return {
        top: isCjk ? `${Number(iso[2])}月` : new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])).toLocaleString("en-US", { month: "short" }).toUpperCase(),
        day: iso[3].padStart(2, "0")
      };
    }
    const md = raw.match(/(\d{1,2})[\/月-](\d{1,2})/);
    if (md) {
      return { top: isCjk ? `${Number(md[1])}月` : `M${md[1]}`, day: md[2].padStart(2, "0") };
    }
    return { top: isCjk ? "日程" : "DATE", day: raw.slice(0, 6) };
  });

  let statusLabel = $derived.by(() => {
    switch (node.status) {
      case "due":
        return isCjk ? "即将到期" : "Due";
      case "done":
        return isCjk ? "已完成" : "Done";
      case "snoozed":
        return isCjk ? "已推迟" : "Snoozed";
      case "upcoming":
        return isCjk ? "待触发" : "Upcoming";
      default:
        return "";
    }
  });

  function runButton(btn: A2uiButtonItem): void {
    if (!ctx.onAction) return;
    if (btn.command) {
      ctx.onAction({ kind: "command", command: btn.command, payload: btn.payload, label: btn.label });
      return;
    }
    if (btn.url) {
      ctx.onAction({ kind: "open_url", url: btn.url, label: btn.label });
      return;
    }
    if (btn.prompt) {
      ctx.onAction({
        kind: btn.submit === false ? "fill_prompt" : "send_prompt",
        prompt: btn.prompt,
        label: btn.label
      });
    }
  }
</script>

<div class="a2ui-reminder" data-status={node.status ?? "upcoming"} data-tone={node.tone ?? "neutral"}>
  <div class="a2ui-reminder-main">
    <div class="a2ui-reminder-leaf" aria-hidden="true">
      {#if dateLeaf}
        <span class="a2ui-reminder-leaf-top">{dateLeaf.top}</span>
        <span class="a2ui-reminder-leaf-day tnum">{dateLeaf.day}</span>
      {:else}
        <Bell size={18} />
      {/if}
    </div>

    <div class="a2ui-reminder-body">
      <div class="a2ui-reminder-head">
        <h5 class="a2ui-reminder-title">{node.title}</h5>
        {#if statusLabel}
          <span class="a2ui-reminder-status" data-status={node.status}>{statusLabel}</span>
        {/if}
      </div>

      <div class="a2ui-reminder-meta">
        {#if node.time}
          <span class="a2ui-reminder-chip tnum"><Clock size={12} aria-hidden="true" />{node.time}</span>
        {/if}
        {#if node.countdown}
          <span class="a2ui-reminder-chip is-accent tnum">{node.countdown}</span>
        {/if}
        {#if node.recurrence}
          <span class="a2ui-reminder-chip"><Repeat size={12} aria-hidden="true" />{node.recurrence}</span>
        {/if}
        {#if node.location}
          <span class="a2ui-reminder-chip"><Calendar size={12} aria-hidden="true" />{node.location}</span>
        {/if}
      </div>

      {#if node.notes}
        <p class="a2ui-reminder-notes">{node.notes}</p>
      {/if}
    </div>
  </div>

  {#if node.actions?.length && ctx.onAction}
    <div class="a2ui-reminder-actions">
      {#each node.actions as btn (btn.id)}
        <button
          type="button"
          class="a2ui-btn"
          class:is-primary={btn.variant === "primary"}
          class:is-secondary={!btn.variant || btn.variant === "secondary"}
          class:is-danger={btn.variant === "danger"}
          class:is-ghost={btn.variant === "ghost"}
          onclick={() => runButton(btn)}
        >
          {btn.label}
        </button>
      {/each}
    </div>
  {/if}
</div>
