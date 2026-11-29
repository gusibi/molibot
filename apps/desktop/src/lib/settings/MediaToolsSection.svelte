<script lang="ts">
  import SettingsTabs from "./SettingsTabs.svelte";
  import WebSearchSection from "./WebSearchSection.svelte";
  import ImageSettingsSection from "./ImageSettingsSection.svelte";
  import VideoGenerateSection from "./VideoGenerateSection.svelte";
  import TtsGenerateSection from "./TtsGenerateSection.svelte";
  import { session } from "../stores/session.svelte";
  import type { MediaToolsTab } from "./settingsNavigation";

  let {
    activeTab = $bindable<MediaToolsTab>("search")
  }: {
    activeTab?: MediaToolsTab;
  } = $props();

  const tabs = $derived([
    { id: "search" as const, label: session.text.mediaTabSearch },
    { id: "image" as const, label: session.text.mediaTabImage },
    { id: "video" as const, label: session.text.mediaTabVideo },
    { id: "speech" as const, label: session.text.mediaTabSpeech }
  ]);
</script>

<SettingsTabs
  {tabs}
  active={activeTab}
  ariaLabel={session.text.mediaTools}
  idPrefix="media-hub"
  onSelect={(id) => (activeTab = id)}
/>

{#if activeTab === "search"}
  <div id="media-hub-search-panel" role="tabpanel" aria-labelledby="media-hub-search-tab">
    <WebSearchSection />
  </div>
{:else if activeTab === "image"}
  <div id="media-hub-image-panel" role="tabpanel" aria-labelledby="media-hub-image-tab">
    <ImageSettingsSection />
  </div>
{:else if activeTab === "video"}
  <div id="media-hub-video-panel" role="tabpanel" aria-labelledby="media-hub-video-tab">
    <VideoGenerateSection />
  </div>
{:else}
  <div id="media-hub-speech-panel" role="tabpanel" aria-labelledby="media-hub-speech-tab">
    <TtsGenerateSection />
  </div>
{/if}
