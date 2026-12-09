<script lang="ts">
  import type { A2uiSectionNode, A2uiSurface } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";
  import A2uiNode from "../A2uiNode.svelte";

  let {
    node,
    surface,
    ctx,
    depth,
    visited
  }: {
    node: A2uiSectionNode;
    surface: A2uiSurface;
    ctx: A2uiRenderContext;
    depth: number;
    visited: ReadonlySet<string>;
  } = $props();
</script>

<section class="a2ui-section">
  {#if node.title}
    <h4 class="a2ui-section-title">{node.title}</h4>
  {/if}
  <div class="a2ui-section-body">
    {#each node.children as childId (childId)}
      <A2uiNode id={childId} {surface} {ctx} depth={depth + 1} {visited} />
    {/each}
  </div>
</section>
