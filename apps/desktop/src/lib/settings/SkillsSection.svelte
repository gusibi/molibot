<script lang="ts">
  import SkillDraftsSection from "./SkillDraftsSection.svelte";
  import AngleDown from "reicon-svelte/icons/AngleDown";
  import { onDestroy } from "svelte";
  import EmptyState from "../components/ui/EmptyState.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import IosSwitch from "../components/ui/IosSwitch.svelte";
  import SettingGroup from "../components/ui/SettingGroup.svelte";
  import { session } from "../stores/session.svelte";
  import { trackUnsaved } from "../unsavedGuard";
  import { skillsStore, discardSkillsSearch, loadSkills, saveSkillsSearch } from "../stores/skills.svelte";
  import SettingsField from "../components/ui/SettingsField.svelte";
  import SettingsActionMessage from "../components/ui/SettingsActionMessage.svelte";
  import SettingsLoading from "../components/ui/SettingsLoading.svelte";

  $effect(() => {
    if (session.serviceReady && session.endpoint && session.endpoint !== skillsStore.endpoint) {
      void loadSkills(session.endpoint);
    }
  });

  const skillsSearchDirty = $derived(
    (skillsStore.searchDraft !== null && JSON.stringify(skillsStore.searchDraft) !== skillsStore.searchPristine)
    || Boolean(skillsStore.apiKeyDraft)
  );

  onDestroy(trackUnsaved(() => skillsSearchDirty));
</script>

{#if !session.serviceReady}
  <SettingGroup><EmptyState title={session.text.skillsUnavailable} icon="sparkle" /></SettingGroup>
{:else if skillsStore.loading || !skillsStore.searchDraft}
  <SettingsLoading />
{:else}
  {#if skillsStore.searchDraft}
    {@const selectedSkillProvider = skillsStore.searchDraft.providers.find((provider) => provider.id === skillsStore.searchDraft?.apiProvider)}
    <details class="skills-search-config settings-card">
      <summary><span>{session.text.skillsSearchConfig}</span><AngleDown size={14} aria-hidden="true" /></summary>
      <form id="desktop-skills-search-form" onsubmit={(event) => { event.preventDefault(); void saveSkillsSearch(); }}>
        <div class="settings-row">
          <strong>{session.text.skillSearchLocal}</strong>
          <IosSwitch checked={skillsStore.searchDraft.localEnabled} ariaLabel={session.text.skillSearchLocal} onCheckedChange={(checked) => (skillsStore.searchDraft = skillsStore.searchDraft ? { ...skillsStore.searchDraft, localEnabled: checked } : null)} />
        </div>
        <div class="settings-row">
          <strong>{session.text.skillSearchApi}</strong>
          <IosSwitch checked={skillsStore.searchDraft.apiEnabled} ariaLabel={session.text.skillSearchApi} onCheckedChange={(checked) => (skillsStore.searchDraft = skillsStore.searchDraft ? { ...skillsStore.searchDraft, apiEnabled: checked } : null)} />
        </div>
        <div class="settings-form">
          <SettingsField label={session.text.skillsSearchProvider}><SelectControl value={skillsStore.searchDraft.apiProvider} ariaLabel={session.text.skillsSearchProvider} options={[{ value: "", label: session.text.unavailable }, ...skillsStore.searchDraft.providers.map((provider) => ({ value: provider.id, label: provider.name }))]} onChange={(value) => { const provider = skillsStore.searchDraft?.providers.find((item) => item.id === value); if (skillsStore.searchDraft) skillsStore.searchDraft = { ...skillsStore.searchDraft, apiProvider: provider?.id ?? "", apiModel: provider?.models.includes(skillsStore.searchDraft.apiModel) ? skillsStore.searchDraft.apiModel : provider?.defaultModel ?? provider?.models[0] ?? "" }; }} /></SettingsField>
          <SettingsField label={session.text.skillsSearchModel}><SelectControl value={skillsStore.searchDraft.apiModel} ariaLabel={session.text.skillsSearchModel} options={[{ value: "", label: session.text.unavailable }, ...(selectedSkillProvider?.models ?? []).map((model) => ({ value: model, label: model }))]} onChange={(value) => { if (skillsStore.searchDraft) skillsStore.searchDraft = { ...skillsStore.searchDraft, apiModel: value }; }} /></SettingsField>
          <SettingsField label={session.text.skillsSearchBaseUrl}><input type="url" autocomplete="off" spellcheck="false" placeholder="https://" aria-label={session.text.skillsSearchBaseUrl} value={skillsStore.searchDraft.apiBaseUrl} oninput={(event) => { if (skillsStore.searchDraft) skillsStore.searchDraft = { ...skillsStore.searchDraft, apiBaseUrl: event.currentTarget.value }; }} /></SettingsField>
          <SettingsField label={session.text.skillsSearchPath}><input type="text" autocomplete="off" spellcheck="false" aria-label={session.text.skillsSearchPath} value={skillsStore.searchDraft.apiPath} oninput={(event) => { if (skillsStore.searchDraft) skillsStore.searchDraft = { ...skillsStore.searchDraft, apiPath: event.currentTarget.value }; }} /></SettingsField>
          <SettingsField label={session.text.skillsSearchApiKey}><input type="password" autocomplete="new-password" spellcheck="false" aria-label={session.text.skillsSearchApiKey} placeholder={skillsStore.searchDraft.apiKeySet ? session.text.skillsSearchApiKeySet : session.text.skillsSearchApiKeyEmpty} value={skillsStore.apiKeyDraft} oninput={(event) => (skillsStore.apiKeyDraft = event.currentTarget.value)} /></SettingsField>
          <SettingsField label={session.text.skillsMaxTokens}><input type="number" min="128" max="4096" autocomplete="off" aria-label={session.text.skillsMaxTokens} value={skillsStore.searchDraft.maxTokens} oninput={(event) => { if (skillsStore.searchDraft) skillsStore.searchDraft = { ...skillsStore.searchDraft, maxTokens: Number(event.currentTarget.value) }; }} /></SettingsField>
          <SettingsField label={session.text.skillsTemperature}><input type="number" min="0" max="1" step="0.1" autocomplete="off" aria-label={session.text.skillsTemperature} value={skillsStore.searchDraft.temperature} oninput={(event) => { if (skillsStore.searchDraft) skillsStore.searchDraft = { ...skillsStore.searchDraft, temperature: Number(event.currentTarget.value) }; }} /></SettingsField>
          <SettingsField label={session.text.skillsTimeout}><input type="number" min="1000" max="60000" step="500" autocomplete="off" aria-label={session.text.skillsTimeout} value={skillsStore.searchDraft.timeoutMs} oninput={(event) => { if (skillsStore.searchDraft) skillsStore.searchDraft = { ...skillsStore.searchDraft, timeoutMs: Number(event.currentTarget.value) }; }} /></SettingsField>
          <SettingsField label={session.text.skillsConfidence}><input type="number" min="0" max="1" step="0.05" autocomplete="off" aria-label={session.text.skillsConfidence} value={skillsStore.searchDraft.minConfidence} oninput={(event) => { if (skillsStore.searchDraft) skillsStore.searchDraft = { ...skillsStore.searchDraft, minConfidence: Number(event.currentTarget.value) }; }} /></SettingsField>
        </div>
      </form>
    </details>
  {/if}
  {#if skillsStore.saved}<SettingsActionMessage message={session.text.skillsSearchSaved} tone="success" />{/if}
{/if}

{#if session.serviceReady}<SkillDraftsSection />{/if}
{#if skillsSearchDirty}
  <footer class="settings-footbar">
    <span class="settings-footbar-label">{session.text.settingsUnsaved}</span>
    <div class="settings-footbar-actions">
      <button class="secondary-button" type="button" disabled={skillsStore.saving} onclick={discardSkillsSearch}>{session.text.discardChanges}</button>
      <button class="primary-button" type="submit" form="desktop-skills-search-form" disabled={skillsStore.saving}>{skillsStore.saving ? session.text.onboardingProviderSaving : session.text.save}</button>
    </div>
  </footer>
{/if}
