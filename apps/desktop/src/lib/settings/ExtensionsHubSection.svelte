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
/>

{#if activeTab === "mcp"}
  <div id="extensions-hub-mcp-panel" role="tabpanel" aria-labelledby="extensions-hub-mcp-tab">
    <McpSection />
  </div>
{:else if activeTab === "connectors"}
  <div id="extensions-hub-connectors-panel" role="tabpanel" aria-labelledby="extensions-hub-connectors-tab">
    <OpenConnectorSection />
  </div>
{:else}
  <div id="extensions-hub-plugins-panel" role="tabpanel" aria-labelledby="extensions-hub-plugins-tab">
    <PluginsSection />
  </div>
{/if}
