<script lang="ts">
  import SettingsTabs from "./SettingsTabs.svelte";
  import ExecutionPermissionsSection from "./ExecutionPermissionsSection.svelte";
  import HostBashSection from "./HostBashSection.svelte";
  import { session } from "../stores/session.svelte";
  import type { PermissionsHubTab } from "./settingsNavigation";

  let {
    activeTab = $bindable<PermissionsHubTab>("execution")
  }: {
    activeTab?: PermissionsHubTab;
  } = $props();

  const tabs = $derived([
    { id: "execution" as const, label: session.text.permissionsTabExecution },
    { id: "approvals" as const, label: session.text.permissionsTabApprovals }
  ]);
</script>

<SettingsTabs
  {tabs}
  active={activeTab}
  ariaLabel={session.text.permissionsHub}
  idPrefix="permissions-hub"
  onSelect={(id) => (activeTab = id)}
/>

{#if activeTab === "execution"}
  <div id="permissions-hub-execution-panel" role="tabpanel" aria-labelledby="permissions-hub-execution-tab">
    <ExecutionPermissionsSection />
  </div>
{:else}
  <div id="permissions-hub-approvals-panel" role="tabpanel" aria-labelledby="permissions-hub-approvals-tab">
    <HostBashSection />
  </div>
{/if}
