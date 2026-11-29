<script lang="ts" generics="T extends string">
  import SegmentedControl from "../components/ui/SegmentedControl.svelte";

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

  const options = $derived(
    tabs.map((tab) => ({
      value: tab.id,
      label: tab.label,
      id: `${idPrefix}-${tab.id}-tab`,
      controls: `${idPrefix}-${tab.id}-panel`
    }))
  );
</script>

<SegmentedControl
  {options}
  value={active}
  {ariaLabel}
  role="tablist"
  class="settings-tabs"
  onChange={onSelect}
/>
