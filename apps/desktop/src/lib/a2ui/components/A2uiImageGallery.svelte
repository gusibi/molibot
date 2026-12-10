<script lang="ts">
  import ChevronLeft from "reicon-svelte/icons/ChevronLeft";
  import ChevronRight from "reicon-svelte/icons/ChevronRight";
  import type { A2uiImageGridNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let { node, ctx }: { node: A2uiImageGridNode; ctx: A2uiRenderContext } = $props();

  const MAX_BENTO_VISIBLE = 6;

  let effectiveLayout = $derived.by(() => {
    if (node.layout && node.layout !== "auto") return node.layout;
    if (node.items.length === 1) return "single";
    if (node.items.length === 2) return "pair";
    if (node.items.length === 3) return "bento-3";
    if (node.items.length === 4) return "grid-4";
    return "bento-many";
  });

  let visibleItems = $derived(
    effectiveLayout === "carousel" || effectiveLayout === "grid"
      ? node.items
      : node.items.slice(0, MAX_BENTO_VISIBLE)
  );

  let overflowCount = $derived(
    effectiveLayout === "carousel" || effectiveLayout === "grid"
      ? 0
      : Math.max(0, node.items.length - MAX_BENTO_VISIBLE)
  );

  let carouselEl = $state<HTMLDivElement | null>(null);

  function openAt(index: number): void {
    if (!ctx.onPreviewImage) return;
    ctx.onPreviewImage(
      node.items.map((item) => ({ src: item.src, alt: item.alt || item.caption || "" })),
      index
    );
  }

  function scrollCarousel(direction: -1 | 1): void {
    if (!carouselEl) return;
    const step = Math.max(220, Math.round(carouselEl.clientWidth * 0.72));
    carouselEl.scrollBy({ left: direction * step, behavior: "smooth" });
  }
</script>

<div class="a2ui-gallery-shell">
  {#if node.title || node.items.length > 1}
    <div class="a2ui-gallery-head">
      {#if node.title}
        <h4 class="a2ui-gallery-title">{node.title}</h4>
      {:else}
        <span></span>
      {/if}
      <div class="a2ui-gallery-head-end">
        {#if node.items.length > 1}
          <span class="a2ui-gallery-count tnum">{node.items.length}</span>
        {/if}
        {#if effectiveLayout === "carousel" && node.items.length > 1}
          <div class="a2ui-gallery-nav">
            <button
              type="button"
              class="a2ui-gallery-nav-btn"
              aria-label="Previous"
              onclick={() => scrollCarousel(-1)}
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              class="a2ui-gallery-nav-btn"
              aria-label="Next"
              onclick={() => scrollCarousel(1)}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        {/if}
      </div>
    </div>
  {/if}

  {#if effectiveLayout === "carousel"}
    <div class="a2ui-gallery-carousel" bind:this={carouselEl}>
      {#each visibleItems as item, idx (item.src + idx)}
        <figure class="a2ui-gallery-slide">
          <button
            type="button"
            class="a2ui-gallery-card"
            aria-label={item.alt || item.caption || `Image ${idx + 1}`}
            onclick={() => openAt(idx)}
          >
            <img src={item.src} alt={item.alt || item.caption || ""} loading="lazy" />
            {#if item.badge}
              <span class="a2ui-gallery-badge">{item.badge}</span>
            {/if}
            {#if item.caption}
              <span class="a2ui-gallery-caption">{item.caption}</span>
            {/if}
          </button>
        </figure>
      {/each}
    </div>
  {:else}
    <div
      class="a2ui-gallery-grid"
      data-layout={effectiveLayout}
      data-columns={node.columns ?? 2}
    >
      {#each visibleItems as item, idx (item.src + idx)}
        {@const isLastOverflow = overflowCount > 0 && idx === visibleItems.length - 1}
        <figure
          class="a2ui-gallery-tile"
          class:is-hero={(effectiveLayout === "bento-3" || effectiveLayout === "bento") && idx === 0}
        >
          <button
            type="button"
            class="a2ui-gallery-card"
            aria-label={item.alt || item.caption || `Image ${idx + 1}`}
            onclick={() => openAt(idx)}
          >
            <img src={item.src} alt={item.alt || item.caption || ""} loading="lazy" />
            {#if item.badge && !isLastOverflow}
              <span class="a2ui-gallery-badge">{item.badge}</span>
            {/if}
            {#if isLastOverflow}
              <span class="a2ui-gallery-more tnum">+{overflowCount}</span>
            {:else if item.caption}
              <span class="a2ui-gallery-caption">{item.caption}</span>
            {/if}
          </button>
        </figure>
      {/each}
    </div>
  {/if}
</div>
