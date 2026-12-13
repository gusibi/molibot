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
>
  {#snippet children(tab)}
    {#if tab === "search"}
      <WebSearchSection />
    {:else if tab === "image"}
      <ImageSettingsSection />
    {:else if tab === "video"}
      <VideoGenerateSection />
    {:else}
      <TtsGenerateSection />
    {/if}
  {/snippet}
</SettingsTabs>
