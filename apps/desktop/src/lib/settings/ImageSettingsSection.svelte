<script lang="ts">
  import SegmentedControl from "../components/ui/SegmentedControl.svelte";
  import ImageGenerateSection from "./ImageGenerateSection.svelte";
  import ImageRecognitionSection from "./ImageRecognitionSection.svelte";
  import { session } from "../stores/session.svelte";

  let activeTab = $state<"generation" | "recognition">("generation");

  const tabs = $derived([
    { value: "generation" as const, label: session.text.imageGenerationTab, id: "image-generation-tab", controls: "image-generation-panel" },
    { value: "recognition" as const, label: session.text.imageRecognitionTab, id: "image-recognition-tab", controls: "image-recognition-panel" }
  ]);
</script>

<div class="settings-subtabs-wrap">
  <SegmentedControl
    options={tabs}
    value={activeTab}
    role="tablist"
    ariaLabel={session.text.imageGenerate}
    class="settings-subtabs"
    onChange={(next) => (activeTab = next)}
  />
</div>

{#if activeTab === "generation"}
  <div id="image-generation-panel" role="tabpanel" aria-labelledby="image-generation-tab"><ImageGenerateSection /></div>
{:else}
  <div id="image-recognition-panel" role="tabpanel" aria-labelledby="image-recognition-tab"><ImageRecognitionSection /></div>
{/if}
