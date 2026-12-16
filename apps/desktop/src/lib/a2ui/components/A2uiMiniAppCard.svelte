<script lang="ts">
  import SquareArrowUp from "reicon-svelte/icons/SquareArrowUp";
  import type { A2uiMiniAppCardNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";
  import { cardIcon } from "../../chat/activityIcons";

  let {
    node,
    ctx
  }: {
    node: A2uiMiniAppCardNode;
    ctx: A2uiRenderContext;
  } = $props();

  let clickable = $derived(Boolean(node.link && ctx.onOpenMiniAppLink));

  function openLink(): void {
    if (node.link && ctx.onOpenMiniAppLink) {
      ctx.onOpenMiniAppLink(node.link);
    }
  }
</script>

<div class="a2ui-miniapp" class:is-clickable={clickable}>
  <div class="a2ui-miniapp-head">
    {#if node.icon}
      {@const CardIcon = cardIcon(node.icon)}
      <span class="a2ui-miniapp-icon" aria-hidden="true">
        <CardIcon size={16} />
      </span>
    {/if}
    <div class="a2ui-miniapp-titles">
      <div class="a2ui-miniapp-title">{node.title}</div>
      {#if node.subtitle}
        <div class="a2ui-miniapp-subtitle">{node.subtitle}</div>
      {/if}
    </div>
    {#if clickable}
      <button type="button" class="a2ui-miniapp-open" onclick={openLink}>
        <span>{ctx.copy.miniAppCardOpen}</span>
        <SquareArrowUp size={12} aria-hidden="true" />
      </button>
    {/if}
  </div>

  {#if node.fields.length > 0}
    <dl class="a2ui-miniapp-fields">
      {#each node.fields as field (`${field.label}:${field.value}`)}
        <div class="a2ui-miniapp-field">
          <dt>{field.label}</dt>
          <dd>{field.value}</dd>
        </div>
      {/each}
    </dl>
  {/if}
</div>
