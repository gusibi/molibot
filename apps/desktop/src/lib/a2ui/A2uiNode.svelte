<script lang="ts">
  import type { A2uiSurface } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "./context";
  import { defaultA2uiRegistry, type A2uiCatalogRegistry } from "./registry";

  const MAX_RENDER_DEPTH = 8;

  let {
    id,
    surface,
    ctx,
    registry = defaultA2uiRegistry,
    depth = 0,
    visited = new Set<string>()
  }: {
    id: string;
    surface: A2uiSurface;
    ctx: A2uiRenderContext;
    registry?: A2uiCatalogRegistry;
    depth?: number;
    visited?: ReadonlySet<string>;
  } = $props();

  let node = $derived(depth <= MAX_RENDER_DEPTH && !visited.has(id) ? surface.components[id] : undefined);
  let Renderer = $derived(node ? registry.get(node.type) : undefined);
  let nextVisited = $derived.by(() => {
    const next = new Set(visited);
    next.add(id);
    return next;
  });
</script>

{#if node && Renderer}
  <Renderer {node} {surface} {ctx} {depth} visited={nextVisited} />
{/if}
