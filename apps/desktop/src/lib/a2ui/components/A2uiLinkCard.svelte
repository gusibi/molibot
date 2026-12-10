<script lang="ts">
  import Globe from "reicon-svelte/icons/Globe";
  import ArrowRight from "reicon-svelte/icons/ArrowRight";
  import type { A2uiLinkCardNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let { node, ctx }: { node: A2uiLinkCardNode; ctx: A2uiRenderContext } = $props();

  function openLink(event: MouseEvent, url: string, title: string): void {
    if (ctx.onAction) {
      event.preventDefault();
      ctx.onAction({ kind: "open_url", url, label: title });
    }
  }
</script>

<div class="a2ui-link-list">
  {#each node.items as item, idx (item.url + idx)}
    <a
      class="a2ui-link-card"
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      onclick={(event) => openLink(event, item.url, item.title)}
    >
      <div class="a2ui-link-card-main">
        <div class="a2ui-link-card-head">
          <strong class="a2ui-link-card-title">{item.title}</strong>
          {#if item.badge}
            <span class="a2ui-link-card-badge">{item.badge}</span>
          {/if}
        </div>
        {#if item.description}
          <p class="a2ui-link-card-desc">{item.description}</p>
        {/if}
        {#if item.domain}
          <span class="a2ui-link-card-domain">
            <Globe size={12} aria-hidden="true" />
            <span>{item.domain}</span>
          </span>
        {/if}
      </div>
      <span class="a2ui-link-card-arrow" aria-hidden="true">
        <ArrowRight size={14} />
      </span>
    </a>
  {/each}
</div>
