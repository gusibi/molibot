<script lang="ts">
  import SettingsTabs from "./SettingsTabs.svelte";
  import McpSection from "./McpSection.svelte";
  import OpenConnectorSection from "./OpenConnectorSection.svelte";
  import PluginsSection from "./PluginsSection.svelte";
  import { session } from "../stores/session.svelte";
  import type { ExtensionsHubTab } from "./settingsNavigation";

  let {
    activeTab = $bindable<ExtensionsHubTab>("mcp")
  }: {
    activeTab?: ExtensionsHubTab;
  } = $props();

  const tabs = $derived([
    { id: "mcp" as const, label: session.text.extensionsTabMcp },
    { id: "connectors" as const, label: session.text.extensionsTabConnectors },
    { id: "plugins" as const, label: session.text.extensionsTabPlugins }
  ]);
</script>

<SettingsTabs
  {tabs}
  active={activeTab}
  ariaLabel={session.text.extensions}
  idPrefix="extensions-hub"
  onSelect={(id) => (activeTab = id)}
>
  {#snippet children(tab)}
    {#if tab === "mcp"}
      <McpSection />
    {:else if tab === "connectors"}
      <OpenConnectorSection />
    {:else}
      <PluginsSection />
    {/if}
  {/snippet}
</SettingsTabs>
