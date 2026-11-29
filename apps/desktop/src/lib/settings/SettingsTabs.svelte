<script lang="ts" generics="T extends string">
  import { tablist } from "../a11y/tablist";

  let {
    tabs,
    active,
    ariaLabel,
    idPrefix,
    onSelect
  }: {
    tabs: ReadonlyArray<{ id: T; label: string }>;
    active: T;
    ariaLabel: string;
    idPrefix: string;
    onSelect: (id: T) => void;
  } = $props();
</script>

<div class="settings-tabs segmented" role="tablist" aria-label={ariaLabel} use:tablist>
  {#each tabs as tab (tab.id)}
    <button
      type="button"
      role="tab"
      id={`${idPrefix}-${tab.id}-tab`}
      class="segmented-item"
      class:active={active === tab.id}
      aria-selected={active === tab.id}
      aria-controls={`${idPrefix}-${tab.id}-panel`}
      onclick={() => onSelect(tab.id)}
    >
      {tab.label}
    </button>
  {/each}
</div>
