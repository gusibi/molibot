<script lang="ts">
  import type { A2uiSurface } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "./context";
  import { defaultA2uiRegistry, type A2uiCatalogRegistry } from "./registry";
  import A2uiNode from "./A2uiNode.svelte";

  let {
    surface,
    ctx,
    registry = defaultA2uiRegistry
  }: {
    surface: A2uiSurface;
    ctx: A2uiRenderContext;
    registry?: A2uiCatalogRegistry;
  } = $props();

  let rootNode = $derived(surface.components[surface.root]);
  // Standalone native cards (`file_list`, `miniapp_card`) already own their own
  // surface shell; avoid nested card-in-card chrome when rendered directly.
  let frameless = $derived(
    !surface.title &&
      !surface.subtitle &&
      (rootNode?.type === "file_list" || rootNode?.type === "miniapp_card")
  );
</script>

{#if rootNode}
  {#if frameless}
    <div class="a2ui-surface-bare" data-surface-id={surface.surfaceId} data-root-type={rootNode.type}>
      <A2uiNode id={surface.root} {surface} {ctx} {registry} />
    </div>
  {:else}
    <section
      class="a2ui-surface"
      data-surface-id={surface.surfaceId}
      data-root-type={rootNode.type}
      aria-label={surface.title || surface.surfaceId}
    >
      {#if surface.title || surface.subtitle}
        <header class="a2ui-surface-head">
          {#if surface.title}
            <h3 class="a2ui-surface-title">{surface.title}</h3>
          {/if}
          {#if surface.subtitle}
            <p class="a2ui-surface-subtitle">{surface.subtitle}</p>
          {/if}
        </header>
      {/if}
      <div class="a2ui-surface-body">
        <A2uiNode id={surface.root} {surface} {ctx} {registry} />
      </div>
    </section>
  {/if}
{/if}
