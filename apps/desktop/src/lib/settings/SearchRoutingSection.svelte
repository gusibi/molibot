<script lang="ts">
  import { onDestroy } from "svelte";
  import EmptyState from "../components/ui/EmptyState.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import SettingGroup from "../components/ui/SettingGroup.svelte";
  import SettingsActionMessage from "../components/ui/SettingsActionMessage.svelte";
  import SettingsFootbar from "../components/ui/SettingsFootbar.svelte";
  import SettingsLoading from "../components/ui/SettingsLoading.svelte";
  import SettingsSwitch from "./SettingsSwitch.svelte";
  import { session } from "../stores/session.svelte";
  import { trackUnsaved } from "../unsavedGuard";
  import {
    discardSearchRouting,
    loadSearchRouting,
    saveSearchRouting,
    searchRoutingStore as store
  } from "../stores/searchRouting.svelte";
  import type { DesktopSearchTargetSettings } from "@molibot/desktop-contract";

  type SearchTargetKey = "skills" | "tools" | "mcp";
  const targetKeys: SearchTargetKey[] = ["skills", "tools", "mcp"];

  function targetLabel(target: SearchTargetKey): string {
    if (target === "skills") return session.text.searchRoutingSkills;
    if (target === "tools") return session.text.searchRoutingTools;
    return session.text.searchRoutingMcp;
  }

  function targetHint(target: SearchTargetKey): string {
    if (target === "skills") return session.text.searchRoutingSkillsHint;
    if (target === "tools") return session.text.searchRoutingToolsHint;
    return session.text.searchRoutingMcpHint;
  }

  $effect(() => {
    if (session.serviceReady && session.endpoint) {
      void loadSearchRouting(session.endpoint);
    }
  });

  const dirty = $derived(
    store.draft !== null && JSON.stringify(store.draft) !== store.pristine
  );
  const activeDecisionModel = $derived(
    store.draft?.decisionModels.find((model) => model.id === store.draft?.activeDecisionModelId) ?? null
  );
  const decisionTargets = $derived(
    targetKeys.filter((target) => store.draft?.[target].decisionEnabled)
  );
  const decisionModelWarning = $derived(
    decisionTargets.length > 0 && (!activeDecisionModel || !activeDecisionModel.ready)
  );
  const decisionModelLabel = (model: { name: string; ready: boolean }): string =>
    model.ready ? model.name : `${model.name} · ${session.text.unavailable}`;

  function updateTarget(target: SearchTargetKey, patch: Partial<DesktopSearchTargetSettings>): void {
    if (!store.draft) return;
    store.draft = { ...store.draft, [target]: { ...store.draft[target], ...patch } };
    store.saved = false;
  }

  function updateField(
    field: "decisionModelId" | "timeoutMs" | "minConfidence",
    value: string | number
  ): void {
    if (!store.draft) return;
    store.draft = { ...store.draft, [field]: value };
    store.saved = false;
  }

  function updateNumber(field: "timeoutMs" | "minConfidence", input: HTMLInputElement): void {
    if (!store.draft) return;
    const parsed = Number(input.value);
    if (!input.value.trim() || !Number.isFinite(parsed)) {
      input.value = String(store.draft[field]);
      return;
    }
    updateField(field, parsed);
  }

  onDestroy(trackUnsaved(() => dirty));
</script>

{#if !session.serviceReady}
  <SettingGroup><EmptyState title={session.text.searchRoutingUnavailable} icon="sparkle" /></SettingGroup>
{:else if store.loading || !store.draft}
  <SettingsLoading />
{:else}
  <form
    id="desktop-search-routing-form"
    class="search-routing-page"
    onsubmit={(event) => {
      event.preventDefault();
      void saveSearchRouting();
    }}
  >
    <SettingGroup
      title={session.text.searchRoutingRoutingTitle}
      description={session.text.searchRoutingRoutingHint}
    >
      {#each targetKeys as target (target)}
        {@const config = store.draft[target]}
        <div class="settings-row search-routing-target">
          <div class="search-routing-target-copy">
            <strong>{targetLabel(target)}</strong>
            <p>{targetHint(target)}</p>
          </div>
          <div class="search-routing-target-controls">
            <div class="search-routing-toggle">
              <span>{session.text.searchRoutingLocal}</span>
              <SettingsSwitch
                checked={config.localEnabled}
                ariaLabel={`${targetLabel(target)} · ${session.text.searchRoutingLocal}`}
                onCheckedChange={(checked) => updateTarget(target, { localEnabled: checked })}
              />
            </div>
            <div class="search-routing-toggle">
              <span>{session.text.searchRoutingDecision}</span>
              <SettingsSwitch
                checked={config.decisionEnabled}
                ariaLabel={`${targetLabel(target)} · ${session.text.searchRoutingDecision}`}
                onCheckedChange={(checked) => updateTarget(target, { decisionEnabled: checked })}
              />
            </div>
          </div>
        </div>
      {/each}
      <div class="search-routing-note">
        <p>{session.text.searchRoutingBehaviorHint}</p>
      </div>
    </SettingGroup>

    <SettingGroup
      title={session.text.searchRoutingDecisionTitle}
      description={session.text.searchRoutingDecisionHint}
    >
      <div class="search-routing-grid">
        <label class="search-routing-field">
          <span>{session.text.searchRoutingDecisionModel}</span>
          <SelectControl
            value={store.draft.decisionModelId}
            ariaLabel={session.text.searchRoutingDecisionModel}
            options={[
              { value: "", label: session.text.searchRoutingFollowAuto },
              ...store.draft.decisionModels.map((model) => ({ value: model.id, label: decisionModelLabel(model) }))
            ]}
            onChange={(value) => updateField("decisionModelId", value)}
          />
          <small>{session.text.searchRoutingDecisionModelHint}</small>
        </label>
        <label class="search-routing-field">
          <span>{session.text.searchRoutingTimeout}</span>
          <input
            type="number"
            min="1000"
            max="60000"
            step="500"
            autocomplete="off"
            aria-label={session.text.searchRoutingTimeout}
            value={store.draft.timeoutMs}
            onchange={(event) => updateNumber("timeoutMs", event.currentTarget)}
          />
          <small>{session.text.searchRoutingTimeoutHint}</small>
        </label>
        <label class="search-routing-field">
          <span>{session.text.searchRoutingConfidence}</span>
          <input
            type="number"
            min="0"
            max="1"
            step="0.05"
            autocomplete="off"
            aria-label={session.text.searchRoutingConfidence}
            value={store.draft.minConfidence}
            onchange={(event) => updateNumber("minConfidence", event.currentTarget)}
          />
          <small>{session.text.searchRoutingConfidenceHint}</small>
        </label>
      </div>
      {#if decisionModelWarning}
        <p class="search-routing-warning" role="status">{session.text.searchRoutingDecisionUnavailable}</p>
      {/if}
    </SettingGroup>

    {#if store.error}
      <SettingsActionMessage message={store.error} tone="error" />
    {/if}
    {#if store.saved}
      <SettingsActionMessage message={session.text.searchRoutingSaved} tone="success" />
    {/if}
  </form>
{/if}

{#if dirty}
  <SettingsFootbar
    label={session.text.settingsUnsaved}
    cancelLabel={session.text.cancel}
    saveLabel={store.saving ? session.text.onboardingProviderSaving : session.text.save}
    saving={store.saving}
    onCancel={discardSearchRouting}
    onSave={() => void saveSearchRouting()}
  />
{/if}

<style>
  .search-routing-page {
    display: block;
  }

  .search-routing-target {
    align-items: flex-start;
  }

  .search-routing-target-copy {
    min-width: 0;
  }

  .search-routing-target-controls {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 10px 16px;
    flex: 0 0 auto;
  }

  .search-routing-toggle {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--label-secondary);
    font-size: var(--fs-meta);
    line-height: var(--lh-meta);
  }

  .search-routing-note {
    padding: 12px 16px;
    border-top: 0.5px solid var(--gray-alpha-100);
  }

  .search-routing-note p {
    margin: 0;
    color: var(--label-tertiary);
    font-size: var(--fs-meta);
    line-height: 1.5;
  }

  .search-routing-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px 16px;
    padding: 16px;
  }

  .search-routing-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .search-routing-field > span {
    color: var(--label-secondary);
    font-size: var(--fs-meta);
    font-weight: 500;
  }

  .search-routing-field > input {
    width: 100%;
    min-height: 34px;
    padding: 6px 10px;
    border: 1px solid var(--hairline);
    border-radius: var(--rounded-sm);
    background: var(--fill);
    color: var(--label-primary);
    font-size: var(--fs-body);
  }

  .search-routing-field > input:focus-visible {
    outline: none;
    border-color: var(--accent);
  }

  .search-routing-field > small {
    color: var(--label-tertiary);
    font-size: var(--fs-meta);
    line-height: 1.45;
  }

  .search-routing-warning {
    margin: 0;
    padding: 0 16px 14px;
    color: var(--warning-text);
    font-size: var(--fs-meta);
    line-height: 1.5;
  }

  @media (max-width: 720px) {
    .search-routing-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .search-routing-target {
      flex-direction: column;
    }

    .search-routing-target-controls {
      justify-content: flex-start;
    }
  }
</style>
