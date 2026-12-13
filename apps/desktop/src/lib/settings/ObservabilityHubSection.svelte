<script lang="ts">
  import SettingsTabs from "./SettingsTabs.svelte";
  import RunHistorySection from "./RunHistorySection.svelte";
  import TraceSection from "./TraceSection.svelte";
  import LogsSection from "./LogsSection.svelte";
  import { session } from "../stores/session.svelte";
  import type { ObservabilityHubTab } from "./settingsNavigation";

  let {
    activeTab = $bindable<ObservabilityHubTab>("history")
  }: {
    activeTab?: ObservabilityHubTab;
  } = $props();

  const tabs = $derived([
    { id: "history" as const, label: session.text.observabilityTabHistory },
    { id: "trace" as const, label: session.text.observabilityTabTrace },
    { id: "logs" as const, label: session.text.observabilityTabLogs }
  ]);
</script>

<SettingsTabs
  {tabs}
  active={activeTab}
  ariaLabel={session.text.observabilityHub}
  idPrefix="observability-hub"
  onSelect={(id) => (activeTab = id)}
>
  {#snippet children(tab)}
    {#if tab === "history"}
      <RunHistorySection />
    {:else if tab === "trace"}
      <TraceSection />
    {:else}
      <LogsSection />
    {/if}
  {/snippet}
</SettingsTabs>
