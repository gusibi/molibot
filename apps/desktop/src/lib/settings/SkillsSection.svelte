<script lang="ts">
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
    skillsStore.searchDraft !== null && JSON.stringify(skillsStore.searchDraft) !== skillsStore.searchPristine
  );

  const activeDecisionModel = $derived(
    skillsStore.searchDraft?.decisionModels.find((model) => model.id === skillsStore.searchDraft?.activeDecisionModelId) ?? null
  );
  const decisionModelLabel = (model: { name: string; ready: boolean }): string =>
    model.ready ? model.name : `${model.name} · ${session.text.unavailable}`;

  onDestroy(trackUnsaved(() => skillsSearchDirty));
</script>

{#if !session.serviceReady}
  <SettingGroup><EmptyState title={session.text.skillsUnavailable} icon="sparkle" /></SettingGroup>
{:else if skillsStore.loading || !skillsStore.searchDraft}
  <SettingsLoading />
{:else}
  {#if skillsStore.searchDraft}
    <details class="skills-search-config settings-card">
      <summary><span>{session.text.skillsSearchConfig}</span></summary>
      <form id="desktop-skills-search-form" onsubmit={(event) => { event.preventDefault(); void saveSkillsSearch(); }}>
        <div class="settings-row">
          <strong>{session.text.skillSearchLocal}</strong>
          <IosSwitch checked={skillsStore.searchDraft.localEnabled} ariaLabel={session.text.skillSearchLocal} onCheckedChange={(checked) => (skillsStore.searchDraft = skillsStore.searchDraft ? { ...skillsStore.searchDraft, localEnabled: checked } : null)} />
        </div>
        <div class="settings-row">
          <strong>{session.text.skillSearchDecision}</strong>
          <IosSwitch checked={skillsStore.searchDraft.decisionEnabled} ariaLabel={session.text.skillSearchDecision} onCheckedChange={(checked) => (skillsStore.searchDraft = skillsStore.searchDraft ? { ...skillsStore.searchDraft, decisionEnabled: checked } : null)} />
        </div>
        <div class="settings-form">
          <SettingsField label={session.text.skillSearchDecisionModel}>
            <SelectControl
              value={skillsStore.searchDraft.decisionModelId}
              ariaLabel={session.text.skillSearchDecisionModel}
              options={[
                { value: "", label: session.text.skillSearchDecisionFollow },
                ...skillsStore.searchDraft.decisionModels.map((model) => ({ value: model.id, label: decisionModelLabel(model) }))
              ]}
              onChange={(value) => { if (skillsStore.searchDraft) skillsStore.searchDraft = { ...skillsStore.searchDraft, decisionModelId: value }; }}
            />
          </SettingsField>
          {#if skillsStore.searchDraft.decisionEnabled && (!activeDecisionModel || !activeDecisionModel.ready)}
            <p class="skill-search-hint">{session.text.skillSearchDecisionUnavailable}</p>
          {/if}
          <SettingsField label={session.text.skillsTimeout}><input type="number" min="1000" max="60000" step="500" autocomplete="off" aria-label={session.text.skillsTimeout} value={skillsStore.searchDraft.timeoutMs} oninput={(event) => { if (skillsStore.searchDraft) skillsStore.searchDraft = { ...skillsStore.searchDraft, timeoutMs: Number(event.currentTarget.value) }; }} /></SettingsField>
          <SettingsField label={session.text.skillsConfidence}><input type="number" min="0" max="1" step="0.05" autocomplete="off" aria-label={session.text.skillsConfidence} value={skillsStore.searchDraft.minConfidence} oninput={(event) => { if (skillsStore.searchDraft) skillsStore.searchDraft = { ...skillsStore.searchDraft, minConfidence: Number(event.currentTarget.value) }; }} /></SettingsField>
        </div>
      </form>
    </details>
  {/if}
  {#if skillsStore.saved}<SettingsActionMessage message={session.text.skillsSearchSaved} tone="success" />{/if}
{/if}

{#if skillsSearchDirty}
  <footer class="settings-footbar">
    <span class="settings-footbar-label">{session.text.settingsUnsaved}</span>
    <div class="settings-footbar-actions">
      <button class="secondary-button" type="button" disabled={skillsStore.saving} onclick={discardSkillsSearch}>{session.text.discardChanges}</button>
      <button class="primary-button" type="submit" form="desktop-skills-search-form" disabled={skillsStore.saving}>{skillsStore.saving ? session.text.onboardingProviderSaving : session.text.save}</button>
    </div>
  </footer>
{/if}
