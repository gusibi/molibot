<script lang="ts">
  import { onDestroy } from "svelte";
  import EmptyState from "../components/ui/EmptyState.svelte";
  import SecretInput from "../components/ui/SecretInput.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import SettingsField from "../components/ui/SettingsField.svelte";
  import SettingsLoading from "../components/ui/SettingsLoading.svelte";
  import SettingGroup from "../components/ui/SettingGroup.svelte";
  import SettingRow from "../components/ui/SettingRow.svelte";
  import IosSwitch from "../components/ui/IosSwitch.svelte";
  import ToolEngineCard from "../components/ui/ToolEngineCard.svelte";
  import ToolSettingsFooter from "../components/ui/ToolSettingsFooter.svelte";
  import ToolTestCard from "../components/ui/ToolTestCard.svelte";
  import { session } from "../stores/session.svelte";
  import { trackUnsaved } from "../unsavedGuard";
  import {
    toolsStore,
    loadWebSearch,
    markToolSettingsDirty,
    saveToolSettings,
    secretRevealed,
    testToolSettings,
    toggleRevealSecret,
    webSearchEngineLabel
  } from "../stores/tools.svelte";

  $effect(() => {
    if (session.serviceReady && session.endpoint && session.endpoint !== toolsStore.webSearchEndpoint) {
      void loadWebSearch(session.endpoint);
    }
  });

  onDestroy(trackUnsaved(() => toolsStore.dirty.has("webSearch")));
</script>

{#if !session.serviceReady}
  <SettingGroup><EmptyState title={session.text.webSearchUnavailable} icon="magnifying-glass" /></SettingGroup>
{:else if toolsStore.webSearchLoading || !toolsStore.webSearchEdit}
  <SettingsLoading />
{:else}
  <SettingGroup ariaLabel={session.text.webSearch}>
    <SettingRow title={session.text.webSearchEnabled}>
      <IosSwitch checked={toolsStore.webSearchEdit.enabled} ariaLabel={session.text.webSearchEnabled} onCheckedChange={(checked) => { if (toolsStore.webSearchEdit) toolsStore.webSearchEdit = { ...toolsStore.webSearchEdit, enabled: checked }; markToolSettingsDirty("webSearch"); }} />
    </SettingRow>
    <SettingRow title={session.text.webSearchDefaultRoute}>
      <SelectControl value={toolsStore.webSearchEdit.defaultRoute} ariaLabel={session.text.webSearchDefaultRoute} options={[{ value: "auto", label: session.text.searchRouteAuto }, { value: "china", label: session.text.searchRouteChina }, { value: "global", label: session.text.searchRouteGlobal }, { value: "official_docs", label: session.text.searchRouteOfficialDocs }, { value: "research", label: session.text.searchRouteResearch }]} onChange={(value) => { toolsStore.webSearchEdit!.defaultRoute = value as typeof toolsStore.webSearchEdit.defaultRoute; markToolSettingsDirty("webSearch"); }} />
    </SettingRow>
    <SettingRow title={session.text.webSearchDefaultEngine}>
      <SelectControl value={toolsStore.webSearchEdit.defaultEngine} ariaLabel={session.text.webSearchDefaultEngine} options={[{ value: "auto", label: session.text.searchEngineAuto }, ...toolsStore.webSearchEdit.engines.map((engine) => ({ value: engine.id, label: webSearchEngineLabel(engine.id, session.text) }))]} onChange={(value) => { toolsStore.webSearchEdit!.defaultEngine = value; markToolSettingsDirty("webSearch"); }} />
    </SettingRow>
    <SettingRow title={session.text.webSearchStrategy}>
      <SelectControl value={toolsStore.webSearchEdit.engineSelectionStrategy} ariaLabel={session.text.webSearchStrategy} options={[{ value: "priority", label: session.text.searchStrategyPriority }, { value: "random", label: session.text.searchStrategyRandom }, { value: "round_robin", label: session.text.searchStrategyRoundRobin }]} onChange={(value) => { toolsStore.webSearchEdit!.engineSelectionStrategy = value as typeof toolsStore.webSearchEdit.engineSelectionStrategy; markToolSettingsDirty("webSearch"); }} />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title={session.text.toolLimits}>
    <SettingRow title={session.text.webSearchMaxResults}>
      <input class="row-input model-number-input" type="number" min="1" max="20" autocomplete="off" aria-label={session.text.webSearchMaxResults} bind:value={toolsStore.webSearchEdit.maxResults} oninput={() => markToolSettingsDirty("webSearch")} />
    </SettingRow>
    <SettingRow title={session.text.toolTimeout}>
      <input class="row-input model-number-input" type="number" min="1000" max="120000" autocomplete="off" aria-label={session.text.toolTimeout} bind:value={toolsStore.webSearchEdit.timeoutMs} oninput={() => markToolSettingsDirty("webSearch")} />
    </SettingRow>
    <SettingRow title={session.text.toolRetryTimeout}>
      <input class="row-input model-number-input" type="number" min="1000" max="180000" autocomplete="off" aria-label={session.text.toolRetryTimeout} bind:value={toolsStore.webSearchEdit.retryTimeoutMs} oninput={() => markToolSettingsDirty("webSearch")} />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title={session.text.webSearchEngines} contentClass="tool-engine-list">
    {#each toolsStore.webSearchEdit.engines as engine (engine.id)}
      <ToolEngineCard
        title={webSearchEngineLabel(engine.id, session.text)}
        enabled={engine.enabled}
        ariaLabel={webSearchEngineLabel(engine.id, session.text)}
        onEnabledChange={(checked) => {
          if (toolsStore.webSearchEdit) toolsStore.webSearchEdit = { ...toolsStore.webSearchEdit, engines: toolsStore.webSearchEdit.engines.map((item) => item.id === engine.id ? { ...item, enabled: checked } : item) };
          markToolSettingsDirty("webSearch");
        }}
      >
        <div class="settings-form">
          <SettingsField label={session.text.toolBaseUrl} wide>
            <input bind:value={engine.baseUrl} autocomplete="off" spellcheck="false" oninput={() => markToolSettingsDirty("webSearch")} />
          </SettingsField>
          <SettingsField label={session.text.webSearchApiKey} wide>
            <SecretInput
              ariaLabel={session.text.webSearchApiKey}
              bind:value={engine.apiKey}
              placeholder={engine.hasApiKey ? session.text.channelSecretConfigured : ""}
              revealed={secretRevealed(`webSearch:${engine.id}`)}
              onToggleReveal={() => toggleRevealSecret(`webSearch:${engine.id}`)}
              onInput={() => markToolSettingsDirty("webSearch")}
            />
            {#if engine.hasApiKey}
              <label class="inline-check">
                <input type="checkbox" bind:checked={engine.clearApiKey} onchange={() => markToolSettingsDirty("webSearch")} />
                {session.text.channelClearSecret}
              </label>
            {/if}
          </SettingsField>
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
    onRun={() => void testToolSettings("webSearch")}
  >
    <SettingsField label={session.text.webSearchDefaultEngine}>
      <SelectControl value={toolsStore.testEngine} ariaLabel={session.text.webSearchDefaultEngine} options={[{ value: "auto", label: session.text.searchEngineAuto }, ...toolsStore.webSearchEdit.engines.map((engine) => ({ value: engine.id, label: webSearchEngineLabel(engine.id, session.text) }))]} onChange={(value) => toolsStore.testEngine = value} />
    </SettingsField>
    <SettingsField label={session.text.toolTestQuery}>
      <input bind:value={toolsStore.testQuery} autocomplete="off" />
    </SettingsField>
  </ToolTestCard>
{/if}

<ToolSettingsFooter
  message={toolsStore.message}
  dirty={toolsStore.dirty.has("webSearch")}
  saving={toolsStore.saving}
  unsavedLabel={session.text.settingsUnsaved}
  saveLabel={session.text.save}
  savingLabel={session.text.onboardingProviderSaving}
  onSave={() => void saveToolSettings("webSearch")}
/>
