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
/>

{#if activeTab === "history"}
  <div id="observability-hub-history-panel" role="tabpanel" aria-labelledby="observability-hub-history-tab">
    <RunHistorySection />
  </div>
{:else if activeTab === "trace"}
  <div id="observability-hub-trace-panel" role="tabpanel" aria-labelledby="observability-hub-trace-tab">
    <TraceSection />
  </div>
{:else}
  <div id="observability-hub-logs-panel" role="tabpanel" aria-labelledby="observability-hub-logs-tab">
    <LogsSection />
  </div>
{/if}
