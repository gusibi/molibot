<script lang="ts">
  import SettingsTabs from "./SettingsTabs.svelte";
  import ModelsSection from "./ModelsSection.svelte";
  import DecisionModelsSection from "./DecisionModelsSection.svelte";
  import SearchRoutingSection from "./SearchRoutingSection.svelte";
  import EmbeddingModelsSection from "./EmbeddingModelsSection.svelte";
  import { session } from "../stores/session.svelte";
  import type { ModelsHubTab } from "./settingsNavigation";

  let {
    activeTab = $bindable<ModelsHubTab>("routing")
  }: {
    activeTab?: ModelsHubTab;
  } = $props();

  const tabs = $derived([
    { id: "routing" as const, label: session.text.modelsTabDefault },
    { id: "decision" as const, label: session.text.modelsTabDecision },
    { id: "search" as const, label: session.text.modelsTabSearch },
    { id: "embedding" as const, label: session.text.modelsTabEmbedding }
  ]);
</script>

<SettingsTabs
  {tabs}
  active={activeTab}
  ariaLabel={session.text.models}
  idPrefix="models-hub"
  onSelect={(id) => (activeTab = id)}
>
  {#snippet children(tab)}
    {#if tab === "routing"}
      <ModelsSection />
    {:else if tab === "decision"}
      <DecisionModelsSection />
    {:else if tab === "search"}
      <SearchRoutingSection />
    {:else}
      <EmbeddingModelsSection />
    {/if}
  {/snippet}
</SettingsTabs>
