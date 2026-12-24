<script lang="ts" generics="T extends string">
  import { Tabs } from "bits-ui";
  import type { Snippet } from "svelte";
  import { slidingIndicator } from "../motion/slidingIndicator";

  let {
    tabs,
    active,
    ariaLabel,
    idPrefix,
    onSelect,
    children
  }: {
    tabs: ReadonlyArray<{ id: T; label: string }>;
    active: T;
    ariaLabel: string;
    idPrefix: string;
    onSelect: (id: T) => void;
    children: Snippet<[T]>;
  } = $props();

  let listEl = $state<HTMLElement | null>(null);

  $effect(() => {
    const node = listEl;
    if (!node) return;
    // No `active` argument: the action watches `.active` changes itself, so
    // the effect never tears down and re-snaps the pill when tabs switch.
    const action = slidingIndicator(node);
    return () => action.destroy?.();
  });
</script>

<Tabs.Root
  value={active}
  onValueChange={(next) => {
    const tab = tabs.find((tab) => tab.id === next);
    if (tab) onSelect(tab.id);
  }}
>
  <Tabs.List
    bind:ref={listEl}
    class="segmented settings-tabs settings-segments"
    aria-label={ariaLabel}
  >
    <span class="segmented-indicator" aria-hidden="true"></span>
    {#each tabs as tab (tab.id)}
      <Tabs.Trigger
        id={`${idPrefix}-${tab.id}-tab`}
        class={["segmented-item", { active: tab.id === active }]}
        value={tab.id}
      ><span>{tab.label}</span></Tabs.Trigger>
    {/each}
  </Tabs.List>
  {#each tabs as tab (tab.id)}
    <Tabs.Content id={`${idPrefix}-${tab.id}-panel`} value={tab.id}>
      {#if tab.id === active}
        {@render children(tab.id)}
      {/if}
    </Tabs.Content>
  {/each}
</Tabs.Root>
