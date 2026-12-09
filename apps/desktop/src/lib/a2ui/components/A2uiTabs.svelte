<script lang="ts">
  import type { A2uiSurface, A2uiTabsNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";
  import A2uiNode from "../A2uiNode.svelte";

  let {
    node,
    surface,
    ctx,
    depth,
    visited
  }: {
    node: A2uiTabsNode;
    surface: A2uiSurface;
    ctx: A2uiRenderContext;
    depth: number;
    visited: ReadonlySet<string>;
  } = $props();

  let selectedId = $state<string>("");

  let activeTab = $derived.by(() => {
    const requested = selectedId || node.defaultTabId;
    return node.tabs.find((tab) => tab.id === requested) ?? node.tabs[0];
  });
</script>

<div class="a2ui-tabs">
  <div class="a2ui-tabs-bar" role="tablist">
    {#each node.tabs as tab (tab.id)}
      {@const isActive = activeTab?.id === tab.id}
      <button
        type="button"
        role="tab"
        class="a2ui-tab-trigger"
        class:active={isActive}
        aria-selected={isActive}
        onclick={() => { selectedId = tab.id; }}
      >
        {tab.label}
      </button>
    {/each}
  </div>
  {#if activeTab}
    <div class="a2ui-tabs-panel" role="tabpanel">
      <A2uiNode id={activeTab.child} {surface} {ctx} depth={depth + 1} {visited} />
    </div>
  {/if}
</div>
