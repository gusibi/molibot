<script lang="ts">
  import { onDestroy } from "svelte";
  import EmptyState from "../components/ui/EmptyState.svelte";
  import AudioPlayer from "../components/AudioPlayer.svelte";
  import IosSwitch from "../components/ui/IosSwitch.svelte";
  import SecretInput from "../components/ui/SecretInput.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import SettingsField from "../components/ui/SettingsField.svelte";
  import SettingsLoading from "../components/ui/SettingsLoading.svelte";
  import SettingGroup from "../components/ui/SettingGroup.svelte";
  import SettingRow from "../components/ui/SettingRow.svelte";
  import ToolEngineCard from "../components/ui/ToolEngineCard.svelte";
  import ToolSettingsFooter from "../components/ui/ToolSettingsFooter.svelte";
  import ToolTestCard from "../components/ui/ToolTestCard.svelte";
  import { session } from "../stores/session.svelte";
  import { trackUnsaved } from "../unsavedGuard";
  import {
    toolsStore,
    XIAOMI_VOICES,
    loadTts,
    markToolSettingsDirty,
    saveToolSettings,
    secretRevealed,
    testToolSettings,
    toggleRevealSecret,
    ttsProviderLabel
  } from "../stores/tools.svelte";

  $effect(() => {
    if (session.serviceReady && session.endpoint && session.endpoint !== toolsStore.ttsGenerateEndpoint) {
      void loadTts(session.endpoint);
    }
  });

  onDestroy(trackUnsaved(() => toolsStore.dirty.has("ttsGenerate")));
</script>

{#if !session.serviceReady}
  <SettingGroup><EmptyState title={session.text.ttsGenerateUnavailable} icon="speaker-high" /></SettingGroup>
{:else if toolsStore.ttsGenerateLoading || !toolsStore.ttsGenerateEdit}
  <SettingsLoading />
{:else}
  <SettingGroup ariaLabel={session.text.ttsGenerateEnabled}>
    <SettingRow title={session.text.ttsGenerateEnabled}>
      <IosSwitch checked={toolsStore.ttsGenerateEdit.enabled} ariaLabel={session.text.ttsGenerateEnabled} onCheckedChange={(checked) => { if (toolsStore.ttsGenerateEdit) toolsStore.ttsGenerateEdit = { ...toolsStore.ttsGenerateEdit, enabled: checked }; markToolSettingsDirty("ttsGenerate"); }} />
    </SettingRow>
    <SettingRow title={session.text.ttsDefaultProvider}>
      <SelectControl value={toolsStore.ttsGenerateEdit.defaultProvider} ariaLabel={session.text.ttsDefaultProvider} options={toolsStore.ttsGenerateEdit.providers.map((provider) => ({ value: provider.id, label: ttsProviderLabel(provider.id, session.text) }))} onChange={(value) => { toolsStore.ttsGenerateEdit!.defaultProvider = value; markToolSettingsDirty("ttsGenerate"); }} />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title={session.text.ttsProviders} contentClass="tool-engine-list">
    {#each toolsStore.ttsGenerateEdit.providers as provider (provider.id)}
      <ToolEngineCard
        title={ttsProviderLabel(provider.id, session.text)}
        enabled={provider.enabled}
        ariaLabel={ttsProviderLabel(provider.id, session.text)}
        open={provider.id === toolsStore.ttsGenerateEdit.defaultProvider}
        onEnabledChange={(checked) => {
          if (toolsStore.ttsGenerateEdit) toolsStore.ttsGenerateEdit = { ...toolsStore.ttsGenerateEdit, providers: toolsStore.ttsGenerateEdit.providers.map((item) => item.id === provider.id ? { ...item, enabled: checked } : item) };
          markToolSettingsDirty("ttsGenerate");
        }}
      >
        <div class="settings-form tool-provider-form">
          {#if provider.id === "macos"}
            <SettingsField label={session.text.ttsVoice}>
              <SelectControl value={provider.voice} ariaLabel={session.text.ttsVoice} options={[{ value: "", label: session.text.ttsSystemVoices }, ...toolsStore.ttsVoices.map((voice) => ({ value: voice.id, label: `${voice.label ?? voice.id}${voice.locale ? ` · ${voice.locale}` : ""}` }))]} onChange={(value) => { provider.voice = value; markToolSettingsDirty("ttsGenerate"); }} />
            </SettingsField>
          {:else}
            <SettingsField label={session.text.toolBaseUrl}>
              <input bind:value={provider.baseUrl} autocomplete="off" spellcheck="false" oninput={() => markToolSettingsDirty("ttsGenerate")} />
            </SettingsField>
            <SettingsField label={session.text.toolModel}>
              <input bind:value={provider.model} autocomplete="off" spellcheck="false" oninput={() => markToolSettingsDirty("ttsGenerate")} />
            </SettingsField>
            <SettingsField label={session.text.ttsVoice}>
              <SelectControl value={provider.voice} ariaLabel={session.text.ttsVoice} options={XIAOMI_VOICES.map((voice) => ({ value: voice.id, label: `${voice.label}${voice.gender ? ` · ${voice.gender}` : ""}${voice.locale ? ` · ${voice.locale}` : ""}` }))} onChange={(value) => { provider.voice = value; markToolSettingsDirty("ttsGenerate"); }} />
            </SettingsField>
            <SettingsField label={session.text.ttsFormat}>
              <SelectControl value={provider.format} ariaLabel={session.text.ttsFormat} options={["wav", "mp3", "aiff", "m4a", "caf"].map((format) => ({ value: format, label: format.toUpperCase() }))} onChange={(value) => { provider.format = value; markToolSettingsDirty("ttsGenerate"); }} />
            </SettingsField>
            <SettingsField label={session.text.toolApiKey} wide>
              <SecretInput
                ariaLabel={session.text.toolApiKey}
                bind:value={provider.apiKey}
                placeholder={provider.hasApiKey ? session.text.channelSecretConfigured : ""}
                revealed={secretRevealed(`tts:${provider.id}`)}
                onToggleReveal={() => toggleRevealSecret(`tts:${provider.id}`)}
                onInput={() => markToolSettingsDirty("ttsGenerate")}
              />
              {#if provider.hasApiKey}
                <label class="inline-check">
                  <input type="checkbox" bind:checked={provider.clearApiKey} onchange={() => markToolSettingsDirty("ttsGenerate")} />
                  {session.text.channelClearSecret}
                </label>
              {/if}
            </SettingsField>
          {/if}
          {#if provider.id === "macos"}
            <SettingsField label={session.text.ttsFormat}>
              <SelectControl value={provider.format} ariaLabel={session.text.ttsFormat} options={["wav", "mp3", "aiff", "m4a", "caf"].map((format) => ({ value: format, label: format.toUpperCase() }))} onChange={(value) => { provider.format = value; markToolSettingsDirty("ttsGenerate"); }} />
            </SettingsField>
          {/if}
        </div>
      </ToolEngineCard>
    {/each}
  </SettingGroup>

  <ToolTestCard
    title={session.text.toolTest}
    busy={toolsStore.testBusy}
    runLabel={session.text.toolTest}
    busyLabel={session.text.loading}
    result={toolsStore.testResult}
    onRun={() => void testToolSettings("ttsGenerate")}
  >
    {#snippet extra()}
      {#if toolsStore.ttsTestAudioUrl}
        <div class="tool-test-audio"><AudioPlayer src={toolsStore.ttsTestAudioUrl} labels={session.text} /></div>
      {/if}
    {/snippet}
    <SettingsField label={session.text.ttsTestProvider}>
      <SelectControl value={toolsStore.ttsTestProvider} ariaLabel={session.text.ttsTestProvider} options={toolsStore.ttsGenerateEdit.providers.map((provider) => ({ value: provider.id, label: ttsProviderLabel(provider.id, session.text) }))} onChange={(value) => toolsStore.ttsTestProvider = value} />
    </SettingsField>
    <SettingsField label={session.text.toolTestText}>
      <input bind:value={toolsStore.ttsTestText} autocomplete="off" />
    </SettingsField>
  </ToolTestCard>
{/if}

<ToolSettingsFooter
  message={toolsStore.message}
  dirty={toolsStore.dirty.has("ttsGenerate")}
  saving={toolsStore.saving}
  unsavedLabel={session.text.settingsUnsaved}
  saveLabel={session.text.save}
  savingLabel={session.text.onboardingProviderSaving}
  onSave={() => void saveToolSettings("ttsGenerate")}
/>
