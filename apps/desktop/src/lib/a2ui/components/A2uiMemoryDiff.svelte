<script lang="ts">
  import type { A2uiButtonItem, A2uiMemoryDiffNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let {
    node,
    ctx
  }: {
    node: A2uiMemoryDiffNode;
    ctx: A2uiRenderContext;
  } = $props();

  let isCjk = $derived(
    /[\u4e00-\u9fff]/.test(`${node.title ?? ""}${node.after}${node.before ?? ""}`)
  );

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

<div class="a2ui-memdiff">
  {#if node.category || node.scope || node.badge || node.confidence || node.title}
    <div class="a2ui-memdiff-head">
      <div class="a2ui-memdiff-chips">
        {#if node.category}
          <span class="a2ui-memdiff-chip is-category">{node.category}</span>
        {/if}
        {#if node.scope}
          <span class="a2ui-memdiff-chip">{node.scope}</span>
        {/if}
        {#if node.badge}
          <span class="a2ui-memdiff-chip is-accent">{node.badge}</span>
        {/if}
      </div>
      {#if node.confidence}
        <span class="a2ui-memdiff-conf tnum">{node.confidence}</span>
      {/if}
    </div>
    {#if node.title}
      <h5 class="a2ui-memdiff-title">{node.title}</h5>
    {/if}
  {/if}

  <div class="a2ui-memdiff-panels" class:is-single={!node.before}>
    {#if node.before}
      <div class="a2ui-memdiff-panel is-before">
        <span class="a2ui-memdiff-panel-label">{isCjk ? "原记忆" : "Before"}</span>
        <p class="a2ui-memdiff-text">{node.before}</p>
      </div>
    {/if}
    <div class="a2ui-memdiff-panel is-after">
      <span class="a2ui-memdiff-panel-label">
        {node.before ? (isCjk ? "更新为" : "After") : (isCjk ? "新增记忆" : "New memory")}
      </span>
      <p class="a2ui-memdiff-text">{node.after}</p>
    </div>
  </div>

  {#if node.reason}
    <p class="a2ui-memdiff-reason">{node.reason}</p>
  {/if}

  {#if node.actions?.length && ctx.onAction}
    <div class="a2ui-memdiff-actions">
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
