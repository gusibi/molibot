<script lang="ts">
  import type { A2uiGridNode, A2uiSurface } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";
  import A2uiNode from "../A2uiNode.svelte";

  let {
    node,
    surface,
    ctx,
    depth,
    visited
  }: {
    node: A2uiGridNode;
    surface: A2uiSurface;
    ctx: A2uiRenderContext;
    depth: number;
    visited: ReadonlySet<string>;
  } = $props();
</script>

<div class="a2ui-grid" data-columns={node.columns ?? 2}>
  {#each node.children as childId (childId)}
    <div class="a2ui-grid-cell">
      <A2uiNode id={childId} {surface} {ctx} depth={depth + 1} {visited} />
    </div>
  {/each}
</div>
