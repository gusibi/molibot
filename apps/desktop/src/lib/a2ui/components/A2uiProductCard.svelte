<script lang="ts">
  import Check from "reicon-svelte/icons/Check";
  import type { A2uiProductCardNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let { node, ctx }: { node: A2uiProductCardNode; ctx: A2uiRenderContext } = $props();

  let stars = $derived(node.rating !== undefined ? Math.round(node.rating) : 0);

  function triggerAction(): void {
    if (!ctx.onAction) return;
    if (node.url) {
      ctx.onAction({ kind: "open_url", url: node.url, label: node.actionLabel || node.name });
      return;
    }
    ctx.onAction({
      kind: "send_prompt",
      prompt: node.actionPrompt || `Choose ${node.name} (${node.price})`,
      label: node.actionLabel || node.name
    });
  }
</script>

<div class="a2ui-product-card" class:has-image={Boolean(node.image)}>
  {#if node.image}
    <div class="a2ui-product-media">
      {#if ctx.onPreviewImage}
        <button
          type="button"
          class="a2ui-product-media-btn"
          aria-label={node.name}
          onclick={() => ctx.onPreviewImage?.([{ src: node.image!, alt: node.name }], 0)}
        >
          <img src={node.image} alt={node.name} loading="lazy" />
        </button>
      {:else}
        <img src={node.image} alt={node.name} loading="lazy" />
      {/if}
      {#if node.badge}
        <span class="a2ui-product-badge is-overlay">{node.badge}</span>
      {/if}
    </div>
  {/if}

  <div class="a2ui-product-content">
    <div class="a2ui-product-head">
      <div class="a2ui-product-title-row">
        <strong class="a2ui-product-name">{node.name}</strong>
        {#if node.badge && !node.image}
          <span class="a2ui-product-badge">{node.badge}</span>
        {/if}
      </div>

      <div class="a2ui-product-price-row">
        <strong class="a2ui-product-price tnum">{node.price}</strong>
        {#if node.compareAt}
          <span class="a2ui-product-compare tnum">{node.compareAt}</span>
        {/if}
        {#if node.rating !== undefined}
          <span class="a2ui-product-rating tnum">
            <span class="a2ui-product-stars" aria-hidden="true">{"★".repeat(stars)}{"☆".repeat(Math.max(0, 5 - stars))}</span>
            <span>{node.rating.toFixed(1)}</span>
            {#if node.reviews !== undefined}
              <span class="a2ui-product-reviews">({node.reviews.toLocaleString()})</span>
            {/if}
          </span>
        {/if}
      </div>
    </div>

    {#if node.specs?.length}
      <ul class="a2ui-product-specs">
        {#each node.specs as spec, idx (spec + idx)}
          <li>
            <span class="a2ui-product-spec-check" aria-hidden="true"><Check size={12} /></span>
            <span>{spec}</span>
          </li>
        {/each}
      </ul>
    {/if}

    {#if (node.actionLabel || node.actionPrompt || node.url) && ctx.onAction}
      <div class="a2ui-product-foot">
        <button type="button" class="a2ui-action-btn is-primary" onclick={triggerAction}>
          {node.actionLabel || node.name}
        </button>
      </div>
    {/if}
  </div>
</div>
