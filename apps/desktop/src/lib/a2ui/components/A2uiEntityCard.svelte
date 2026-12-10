<script lang="ts">
  import type { A2uiEntityCardNode } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiEntityCardNode } = $props();

  let initials = $derived(
    node.title
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] ?? "")
      .join("")
      .toUpperCase() || "?"
  );
</script>

<div class="a2ui-entity-card" data-tone={node.tone ?? "neutral"}>
  <div class="a2ui-entity-head">
    {#if node.avatar}
      <img class="a2ui-entity-avatar" src={node.avatar} alt={node.title} loading="lazy" />
    {:else}
      <span class="a2ui-entity-avatar is-monogram" aria-hidden="true">{initials}</span>
    {/if}
    <div class="a2ui-entity-ident">
      <div class="a2ui-entity-title-row">
        <strong class="a2ui-entity-title">{node.title}</strong>
        {#if node.badge}
          <span class="a2ui-entity-badge" data-tone={node.tone ?? "accent"}>{node.badge}</span>
        {/if}
      </div>
      {#if node.subtitle}
        <span class="a2ui-entity-subtitle">{node.subtitle}</span>
      {/if}
    </div>
  </div>
  {#if node.description}
    <p class="a2ui-entity-desc">{node.description}</p>
  {/if}
  {#if node.tags?.length}
    <div class="a2ui-entity-tags">
      {#each node.tags as tag, idx (tag + idx)}
        <span class="a2ui-tag" data-tone="neutral">{tag}</span>
      {/each}
    </div>
  {/if}
  {#if node.fields?.length}
    <dl class="a2ui-entity-fields">
      {#each node.fields as field, idx (field.label + idx)}
        <div class="a2ui-entity-field">
          <dt>{field.label}</dt>
          <dd class:mono={field.mono} class:tnum={field.mono}>{field.value}</dd>
        </div>
      {/each}
    </dl>
  {/if}
</div>
