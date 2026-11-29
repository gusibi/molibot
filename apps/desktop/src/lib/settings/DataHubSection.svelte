<script lang="ts">
  import SettingsTabs from "./SettingsTabs.svelte";
  import UsageSection from "./UsageSection.svelte";
  import SessionManagementSection from "./SessionManagementSection.svelte";
  import { session } from "../stores/session.svelte";
  import type { DataHubTab } from "./settingsNavigation";

  let {
    activeTab = $bindable<DataHubTab>("usage")
  }: {
    activeTab?: DataHubTab;
  } = $props();

  const tabs = $derived([
    { id: "usage" as const, label: session.text.dataTabUsage },
    { id: "sessions" as const, label: session.text.dataTabSessions }
  ]);
</script>

<SettingsTabs
  {tabs}
  active={activeTab}
  ariaLabel={session.text.dataHub}
  idPrefix="data-hub"
  onSelect={(id) => (activeTab = id)}
/>

{#if activeTab === "usage"}
  <div id="data-hub-usage-panel" role="tabpanel" aria-labelledby="data-hub-usage-tab">
    <UsageSection />
  </div>
{:else}
  <div id="data-hub-sessions-panel" role="tabpanel" aria-labelledby="data-hub-sessions-tab">
    <SessionManagementSection />
  </div>
{/if}
