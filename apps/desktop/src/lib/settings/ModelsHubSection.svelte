<script lang="ts">
  import SettingsTabs from "./SettingsTabs.svelte";
  import ModelsSection from "./ModelsSection.svelte";
  import DecisionModelsSection from "./DecisionModelsSection.svelte";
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
    { id: "embedding" as const, label: session.text.modelsTabEmbedding }
  ]);
</script>

<SettingsTabs
  {tabs}
  active={activeTab}
  ariaLabel={session.text.models}
  idPrefix="models-hub"
  onSelect={(id) => (activeTab = id)}
/>

{#if activeTab === "routing"}
  <div id="models-hub-routing-panel" role="tabpanel" aria-labelledby="models-hub-routing-tab">
    <ModelsSection />
  </div>
{:else if activeTab === "decision"}
  <div id="models-hub-decision-panel" role="tabpanel" aria-labelledby="models-hub-decision-tab">
    <DecisionModelsSection />
  </div>
{:else}
  <div id="models-hub-embedding-panel" role="tabpanel" aria-labelledby="models-hub-embedding-tab">
    <EmbeddingModelsSection />
  </div>
{/if}
