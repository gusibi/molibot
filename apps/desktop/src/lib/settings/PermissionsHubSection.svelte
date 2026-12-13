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
>
  {#snippet children(tab)}
    {#if tab === "execution"}
      <ExecutionPermissionsSection />
    {:else}
      <HostBashSection />
    {/if}
  {/snippet}
</SettingsTabs>
