<script lang="ts">
  import Check from "reicon-svelte/icons/Check";
  import type { A2uiChecklistNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let {
    node,
    ctx
  }: {
    node: A2uiChecklistNode;
    ctx: A2uiRenderContext;
  } = $props();

  let interactive = $derived(node.interactive !== false);
  let showProgress = $derived(node.showProgress !== false);

  let checkedIds = $state<Set<string>>(new Set());
  let initializedKey = $state("");

  $effect(() => {
    const sig = node.items.map((i) => `${i.id}:${i.checked ? 1 : 0}`).join("|");
    if (sig !== initializedKey) {
      initializedKey = sig;
      checkedIds = new Set(node.items.filter((i) => i.checked).map((i) => i.id));
    }
  });

  let doneCount = $derived(node.items.filter((item) => checkedIds.has(item.id)).length);
  let totalCount = $derived(node.items.length);
  let pct = $derived(totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0);

  let isCjk = $derived(
    /[\u4e00-\u9fff]/.test(`${node.title ?? ""}${node.items[0]?.label ?? ""}`)
  );

  function toggle(id: string): void {
    if (!interactive) return;
    const next = new Set(checkedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    checkedIds = next;
  }

  function submitState(): void {
    if (!ctx.onAction) return;
    const completed = node.items.filter((i) => checkedIds.has(i.id)).map((i) => i.label);
    const remaining = node.items.filter((i) => !checkedIds.has(i.id)).map((i) => i.label);
    const prefix = node.submitPrompt?.trim() || (isCjk ? "更新清单进度：" : "Checklist update:");
    const parts: string[] = [];
    if (completed.length) parts.push(`${isCjk ? "已完成" : "Done"}: ${completed.join("; ")}`);
    if (remaining.length) parts.push(`${isCjk ? "待办" : "Remaining"}: ${remaining.join("; ")}`);
    ctx.onAction({
      kind: "send_prompt",
      prompt: `${prefix} ${parts.join(" | ")}`,
      label: node.submitLabel
    });
  }
</script>

<div class="a2ui-checklist">
  {#if node.title || showProgress}
    <div class="a2ui-checklist-head">
      {#if node.title}
        <h5 class="a2ui-checklist-title">{node.title}</h5>
      {/if}
      {#if showProgress}
        <span class="a2ui-checklist-counter tnum">{doneCount} / {totalCount}</span>
      {/if}
    </div>
    {#if showProgress}
      <div class="a2ui-checklist-bar" aria-hidden="true">
        <div class="a2ui-checklist-bar-fill" style:width={`${pct}%`}></div>
      </div>
    {/if}
  {/if}

  <ul class="a2ui-checklist-list" role="list">
    {#each node.items as item (item.id)}
      {@const isDone = checkedIds.has(item.id)}
      <li class="a2ui-checklist-row" class:is-done={isDone}>
        <button
          type="button"
          class="a2ui-checklist-check"
          class:is-checked={isDone}
          disabled={!interactive}
          role="checkbox"
          aria-checked={isDone}
          aria-label={item.label}
          onclick={() => toggle(item.id)}
        >
          {#if isDone}
            <Check size={12} aria-hidden="true" />
          {/if}
        </button>
        <div class="a2ui-checklist-body">
          <div class="a2ui-checklist-line">
            {#if item.priority}
              <span class="a2ui-checklist-priority" data-priority={item.priority} aria-label={item.priority}></span>
            {/if}
            <span class="a2ui-checklist-label">{item.label}</span>
            {#if item.badge}
              <span class="a2ui-checklist-badge">{item.badge}</span>
            {/if}
            {#if item.meta}
              <span class="a2ui-checklist-meta tnum">{item.meta}</span>
            {/if}
          </div>
          {#if item.detail}
            <p class="a2ui-checklist-detail">{item.detail}</p>
          {/if}
        </div>
      </li>
    {/each}
  </ul>

  {#if (node.submitLabel || node.submitPrompt) && ctx.onAction}
    <div class="a2ui-checklist-foot">
      <button type="button" class="a2ui-btn is-primary" onclick={submitState}>
        {node.submitLabel || (isCjk ? "同步勾选进度" : "Sync checklist")}
      </button>
    </div>
  {/if}
</div>
