<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type { SuperMomoAppRoutingConfig } from "@molibot/shared/superMomo";
  import { routingProfileError } from "./profileFeedback";
  import type { Translation } from "../i18n";
  import { loadSuperMomoAgentRoutingProfile, loadSuperMomoConfig, saveSuperMomoAppRouting } from "../api";
  import Button from "../components/ui/Button.svelte";
  import SearchField from "../components/ui/SearchField.svelte";
  import SettingsFootbar from "../components/ui/SettingsFootbar.svelte";

  let { endpoint, copy, active, ready, onRoutingChanged, draft = $bindable<string[] | null>(null) }: {
    endpoint: string;
    copy: Translation;
    active: boolean;
    ready: boolean;
    onRoutingChanged: () => void;
    draft?: string[] | null;
  } = $props();

  const limit = 5;
  const controller = new AbortController();
  let loadGeneration = 0;
  let routing = $state<SuperMomoAppRoutingConfig | null>(null);
  let defaultAgentName = $state("");
  let query = $state("");
  let loading = $state(false);
  let saving = $state(false);
  let loadError = $state("");
  let saveError = $state("");
  let notice = $state("");
  let pending = $state<Record<string, "initialize" | "refresh">>({});
  let profileErrors = $state<Record<string, string>>({});

  const savedIds = $derived(routing?.confirmedAgentIds ?? []);
  const selectedIds = $derived(draft ?? savedIds);
  const agents = $derived(new Map(routing?.eligibleAgents.map((agent) => [agent.id, agent])));
  const recommendedIds = $derived((routing?.recommendedAgentIds ?? []).filter((id) => agents.has(id)));
  const search = $derived(query.trim().toLocaleLowerCase());
  const candidates = $derived(search
    ? (routing?.eligibleAgents ?? []).filter((agent) => [agent.name, agent.id, agent.description, agent.routingProfile?.useWhen, agent.routingProfile?.avoidWhen]
      .some((value) => value?.toLocaleLowerCase().includes(search)))
    : recommendedIds.flatMap((id) => agents.get(id) ?? []));
  const dirty = $derived(selectedIds.join("\0") !== savedIds.join("\0"));
  const needsProfile = $derived(selectedIds.some((id) => !agents.get(id)?.routingProfile));
  const canSave = $derived(Boolean(routing) && ready && !saving
    && (dirty || routing?.confirmedAgentIds === null || needsProfile)
    && !needsProfile && !selectedIds.some((id) => pending[id]));
  const recommendationsApplied = $derived(selectedIds.join("\0") === recommendedIds.join("\0"));

  onDestroy(() => controller.abort());

  $effect(() => {
    if (active && ready) untrack(() => void load());
  });

  export async function load() {
    if (!ready || saving || Object.keys(pending).length) return;
    const current = ++loadGeneration;
    loading = true;
    loadError = "";
    try {
      const config = await loadSuperMomoConfig(endpoint, controller.signal);
      if (current !== loadGeneration || controller.signal.aborted) return;
      routing = config.appRouting ?? null;
      const defaultId = config.allowed.defaultAgentId;
      defaultAgentName = config.agents.find((agent) => agent.id === defaultId)?.name ?? defaultId ?? "";
      if (!routing) loadError = copy.superMomoRoutingUnsupported;
    } catch {
      if (current === loadGeneration && !controller.signal.aborted) loadError = copy.superMomoRoutingLoadFailed;
    } finally {
      if (current === loadGeneration) loading = false;
    }
  }

  async function initializeProfile(id: string, refresh = false) {
    if (!routing || !ready || saving || pending[id] || (!refresh && agents.get(id)?.routingProfile)) return;
    loadGeneration++;
    loading = false;
    pending[id] = refresh ? "refresh" : "initialize";
    delete profileErrors[id];
    notice = "";
    try {
      const profile = await loadSuperMomoAgentRoutingProfile(endpoint, id, refresh, controller.signal);
      if (controller.signal.aborted) return;
      routing.eligibleAgents = routing.eligibleAgents.map((agent) => agent.id === id
        ? { ...agent, name: profile.name, description: profile.description, routingProfile: profile }
        : agent);
      if (refresh) notice = copy.superMomoRoutingRefreshed;
      if (savedIds.includes(id)) onRoutingChanged();
    } catch (error) {
      if (controller.signal.aborted) return;
      profileErrors[id] = routingProfileError(copy, error, refresh);
    } finally {
      delete pending[id];
    }
  }

  function changeSelection(ids: string[]) {
    const newlySelected = ids.filter((id) => !selectedIds.includes(id));
    draft = ids;
    notice = "";
    saveError = "";
    for (const id of newlySelected) void initializeProfile(id);
  }

  async function save() {
    if (!canSave) return;
    const ids = [...selectedIds];
    loadGeneration++;
    loading = false;
    saving = true;
    saveError = "";
    notice = "";
    try {
      const result = await saveSuperMomoAppRouting(endpoint, ids, controller.signal);
      if (controller.signal.aborted) return;
      routing = result;
      draft = null;
      notice = copy.superMomoRoutingSaved;
      onRoutingChanged();
    } catch {
      if (!controller.signal.aborted) saveError = copy.superMomoRoutingSaveFailed;
    } finally {
      saving = false;
    }
  }

  function discard() {
    draft = null;
    saveError = "";
    notice = "";
  }
</script>

<div class="momo-routing-settings" id="momo-routing-panel" hidden={!active} aria-label={copy.superMomoRoutingTitle}>
  <div class="momo-routing-scroll">
    <div class="momo-routing-content">
      <header class="momo-routing-heading">
        <h2 class="super-momo-panel-title" id="momo-routing-title">{copy.superMomoRoutingTitle}</h2>
        <p>{copy.superMomoRoutingHelp}</p>
      </header>

      {#if !ready}
        <p role="status">{copy.serviceUnavailable}</p>
      {/if}
      {#if loadError}
        <div class="momo-routing-actions">
          <p class="super-momo-error-text" role="alert">{loadError}</p>
          <Button size="compact" disabled={loading || !ready} onclick={() => void load()}>{copy.retry}</Button>
        </div>
      {:else if loading && !routing}
        <p role="status">{copy.loading}</p>
      {/if}

      {#if routing}
        {#if defaultAgentName}
          <section class="momo-routing-default" aria-labelledby="momo-routing-default">
            <h3 id="momo-routing-default">{copy.superMomoRoutingDefault}</h3>
            <strong>{defaultAgentName}</strong>
            <p>{copy.superMomoRoutingDefaultHelp}</p>
          </section>
        {/if}
        <section aria-labelledby="momo-routing-selected">
          <h3 id="momo-routing-selected">{copy.superMomoRoutingSelected}</h3>
          {#if selectedIds.length === 0}
            <p>{copy.superMomoRoutingNoneSelected}</p>
          {:else}
            <ul class="momo-routing-list">
              {#each selectedIds as id (id)}
                {@const agent = agents.get(id)}
                {@const profile = agent?.routingProfile}
                {@const working = pending[id]}
                <li class="momo-routing-agent" aria-busy={Boolean(working)}>
                  <div class="momo-routing-row">
                    <div>
                      <strong>{agent?.name ?? id}</strong>
                      {#if !agent}<p>{copy.superMomoRoutingUnavailableAgent}</p>
                      {:else if agent.description}<p>{agent.description}</p>{/if}
                    </div>
                    <div class="momo-routing-actions">
                      {#if agent}
                        <Button size="compact" variant="text" disabled={Boolean(working) || !ready || saving}
                          ariaLabel={(profile ? copy.superMomoRoutingRefreshProfile : copy.superMomoRoutingGenerate) + " · " + agent.name}
                          onclick={() => void initializeProfile(id, Boolean(profile))}>
                          {profile ? copy.superMomoRoutingRefreshProfile : copy.superMomoRoutingGenerate}
                        </Button>
                      {/if}
                      <Button size="compact" variant="text" disabled={saving}
                        ariaLabel={copy.superMomoRoutingRemove + " · " + (agent?.name ?? id)}
                        onclick={() => changeSelection(selectedIds.filter((selected) => selected !== id))}>
                        {copy.superMomoRoutingRemove}
                      </Button>
                    </div>
                  </div>
                  {#if profile}
                    <dl class="momo-routing-conditions">
                      <div><dt>{copy.superMomoRoutingUseWhen}</dt><dd>{profile.useWhen}</dd></div>
                      <div><dt>{copy.superMomoRoutingAvoidWhen}</dt><dd>{profile.avoidWhen}</dd></div>
                    </dl>
                  {/if}
                  {#if working}
                    <p role="status">{working === "refresh" ? copy.superMomoRoutingRefreshing : copy.superMomoRoutingGenerating}</p>
                  {:else if profileErrors[id]}
                    <p class="super-momo-error-text" role="alert">{profileErrors[id]}</p>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        </section>

        <section aria-labelledby="momo-routing-recommendations">
          <div class="momo-routing-row">
            <h3 id="momo-routing-recommendations">{search ? copy.superMomoRoutingSearchResults : copy.superMomoRoutingRecommended}</h3>
            {#if recommendedIds.length && !search}
              <Button size="compact" disabled={recommendationsApplied || !ready || saving}
                onclick={() => changeSelection(recommendedIds)}>{copy.superMomoRoutingUseRecommended}</Button>
            {/if}
          </div>
          <div class="momo-routing-search">
            <SearchField value={query} label={copy.superMomoRoutingSearch} placeholder={copy.superMomoRoutingSearch}
              onInput={(value) => query = value} />
          </div>
          {#if candidates.length === 0}
            <p role="status">{search ? copy.superMomoRoutingSearchEmpty : copy.superMomoRoutingNoAgents}</p>
          {:else}
            <ul class="momo-routing-list">
              {#each candidates as agent (agent.id)}
                {@const selected = selectedIds.includes(agent.id)}
                <li class="momo-routing-row">
                  <div>
                    <strong>{agent.name}</strong>
                    {#if agent.description}<p>{agent.description}</p>{/if}
                  </div>
                  {#if selected}
                    <span class="momo-routing-selected-label">{copy.superMomoRoutingSelectedLabel}</span>
                  {:else}
                    <Button size="compact" disabled={selectedIds.length >= limit || !ready || saving}
                      title={selectedIds.length >= limit ? copy.superMomoRoutingLimit : undefined}
                      ariaLabel={copy.superMomoRoutingSelect + " · " + agent.name}
                      onclick={() => changeSelection([...selectedIds, agent.id])}>
                      {copy.superMomoRoutingSelect}
                    </Button>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      {/if}
    </div>
  </div>

  {#if routing}
    <div class="momo-routing-footer">
      {#if saveError}<p class="super-momo-error-text" role="alert">{saveError}</p>{/if}
      <SettingsFootbar
        class="momo-routing-footbar"
        label={notice || copy.superMomoRoutingCount.replace("{count}", String(selectedIds.length))}
        saveLabel={saving ? copy.loading : copy.superMomoRoutingConfirm}
        cancelLabel={dirty ? copy.cancel : ""}
        {saving}
        saveDisabled={!canSave}
        onSave={() => void save()}
        onCancel={discard}
      />
    </div>
  {/if}
</div>

<style>
  .momo-routing-settings {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    color: var(--label-primary);
    font-size: var(--fs-body);
    line-height: var(--lh-body);
  }
  .momo-routing-settings[hidden] { display: none; }
  .momo-routing-scroll { min-height: 0; flex: 1; overflow: auto; }
  .momo-routing-content {
    width: min(100%, 768px);
    margin-inline: auto;
    padding: 28px 24px 40px;
    display: grid;
    gap: 28px;
  }
  .momo-routing-content p, .momo-routing-content h3 { margin: 0; }
  .momo-routing-content p { color: var(--label-secondary); overflow-wrap: anywhere; }
  .momo-routing-content p.super-momo-error-text { color: var(--danger); }
  .momo-routing-content h3 {
    font-size: var(--fs-section);
    line-height: var(--lh-section);
    font-weight: 600;
  }
  .momo-routing-heading { display: grid; gap: 8px; }
  .momo-routing-heading p { max-width: 64ch; }
  .momo-routing-content section { display: grid; gap: 8px; }
  .momo-routing-list { padding: 0; margin: 0; list-style: none; }
  .momo-routing-list > li {
    padding-block: 12px;
    border-top: 1px solid var(--separator);
  }
  .momo-routing-agent { display: grid; gap: 8px; }
  .momo-routing-row, .momo-routing-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
  }
  .momo-routing-row { justify-content: space-between; }
  .momo-routing-row > div:first-child { flex: 1 1 180px; min-width: 0; overflow-wrap: anywhere; }
  .momo-routing-search { max-width: 320px; }
  .momo-routing-selected-label {
    color: var(--label-secondary);
    font-size: var(--fs-label);
    line-height: var(--lh-label);
  }
  .momo-routing-conditions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px 20px;
    margin: 0;
    padding: 12px;
    border-radius: var(--radius-control);
    background: var(--surface-secondary);
  }
  .momo-routing-conditions div { min-width: 0; }
  .momo-routing-conditions dt {
    font-size: var(--fs-label);
    line-height: var(--lh-label);
    font-weight: 600;
  }
  .momo-routing-conditions dd { margin: 4px 0 0; color: var(--label-secondary); overflow-wrap: anywhere; }
  .momo-routing-footer > p { margin: 0; padding: 0 24px 8px; }
  .momo-routing-footer :global(.momo-routing-footbar) { margin-top: 0; flex-wrap: wrap; }
  @container (max-width: 520px) {
    .momo-routing-content { padding-inline: 16px; }
    .momo-routing-conditions { grid-template-columns: minmax(0, 1fr); }
    .momo-routing-footer :global(.momo-routing-footbar) { padding: 8px 16px; }
  }
</style>
