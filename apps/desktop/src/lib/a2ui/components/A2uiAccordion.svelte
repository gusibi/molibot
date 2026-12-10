<script lang="ts">
  import ChevronDown from "reicon-svelte/icons/ChevronDown";
  import type { A2uiAccordionNode, A2uiSurface } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";
  import A2uiNode from "../A2uiNode.svelte";

  let {
    node,
    surface,
    ctx,
    depth,
    visited
  }: {
    node: A2uiAccordionNode;
    surface: A2uiSurface;
    ctx: A2uiRenderContext;
    depth: number;
    visited: ReadonlySet<string>;
  } = $props();

  let openIdsOverride = $state<Set<string> | null>(null);
  let openIds = $derived(
    openIdsOverride ?? new Set(node.items.filter((item) => item.defaultOpen).map((item) => item.id))
  );

  function toggle(id: string): void {
    const next = new Set(node.allowMultiple ? openIds : []);
    if (openIds.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    openIdsOverride = next;
  }
</script>

<div class="a2ui-accordion">
  {#each node.items as item (item.id)}
    {@const isOpen = openIds.has(item.id)}
    <div class="a2ui-accordion-item" class:open={isOpen}>
      <button
        type="button"
        class="a2ui-accordion-trigger"
        aria-expanded={isOpen}
        onclick={() => toggle(item.id)}
      >
        <span class="a2ui-accordion-head">
          <span class="a2ui-accordion-title">{item.title}</span>
          {#if item.summary}
            <span class="a2ui-accordion-summary">{item.summary}</span>
          {/if}
        </span>
        <span class="a2ui-accordion-chevron" aria-hidden="true">
          <ChevronDown size={14} />
        </span>
      </button>
      {#if isOpen}
        <div class="a2ui-accordion-panel">
          {#if item.body}
            <p class="a2ui-accordion-body">{item.body}</p>
          {/if}
          {#if item.child}
            <A2uiNode id={item.child} {surface} {ctx} depth={depth + 1} {visited} />
          {/if}
        </div>
      {/if}
    </div>
  {/each}
</div>
