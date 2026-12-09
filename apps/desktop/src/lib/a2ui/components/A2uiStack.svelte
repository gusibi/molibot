<script lang="ts">
  import type { A2uiStackNode, A2uiSurface } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";
  import A2uiNode from "../A2uiNode.svelte";

  let {
    node,
    surface,
    ctx,
    depth,
    visited
  }: {
    node: A2uiStackNode;
    surface: A2uiSurface;
    ctx: A2uiRenderContext;
    depth: number;
    visited: ReadonlySet<string>;
  } = $props();
</script>

<div
  class="a2ui-stack"
  data-direction={node.direction ?? "vertical"}
  data-gap={node.gap ?? "md"}
>
  {#each node.children as childId (childId)}
    <A2uiNode id={childId} {surface} {ctx} depth={depth + 1} {visited} />
  {/each}
</div>
