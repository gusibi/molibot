<script lang="ts">
  import ArrowRight from "reicon-svelte/icons/ArrowRight";
  import type { A2uiFollowUpNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let { node, ctx }: { node: A2uiFollowUpNode; ctx: A2uiRenderContext } = $props();

  let clickedIndex = $state<number | null>(null);

  function trigger(idx: number, prompt: string, label: string, submit?: boolean): void {
    if (!ctx.onAction) return;
    clickedIndex = idx;
    ctx.onAction({
      kind: submit === false ? "fill_prompt" : "send_prompt",
      prompt,
      label
    });
  }
</script>

<div class="a2ui-follow-up">
  {#if node.label}
    <span class="a2ui-follow-up-label">{node.label}</span>
  {/if}
  <div class="a2ui-follow-up-list">
    {#each node.items as item, idx (item.label + idx)}
      <button
        type="button"
        class="a2ui-follow-up-chip"
        class:sent={clickedIndex === idx}
        disabled={!ctx.onAction}
        onclick={() => trigger(idx, item.prompt, item.label, item.submit)}
      >
        <span>{item.label}</span>
        <ArrowRight size={13} aria-hidden="true" />
      </button>
    {/each}
  </div>
</div>
