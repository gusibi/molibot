<script lang="ts">
  import type { A2uiButtonGroupNode, A2uiButtonItem } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let { node, ctx }: { node: A2uiButtonGroupNode; ctx: A2uiRenderContext } = $props();

  let triggeredId = $state<string | null>(null);

  function handleClick(btn: A2uiButtonItem): void {
    if (!ctx.onAction) return;
    if (btn.url) {
      ctx.onAction({ kind: "open_url", url: btn.url, label: btn.label });
      return;
    }
    if (btn.prompt) {
      triggeredId = btn.id;
      ctx.onAction({
        kind: btn.submit === false ? "fill_prompt" : "send_prompt",
        prompt: btn.prompt,
        label: btn.label
      });
    }
  }
</script>

<div class="a2ui-button-group">
  {#each node.buttons as btn (btn.id)}
    <button
      type="button"
      class="a2ui-action-btn"
      class:is-primary={btn.variant === "primary"}
      class:is-danger={btn.variant === "danger"}
      class:triggered={triggeredId === btn.id}
      disabled={!ctx.onAction}
      onclick={() => handleClick(btn)}
    >
      {btn.label}
    </button>
  {/each}
</div>
