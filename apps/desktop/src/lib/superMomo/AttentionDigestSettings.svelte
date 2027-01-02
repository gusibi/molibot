<script lang="ts">
  import { onDestroy } from "svelte";
  import Plus from "reicon-svelte/icons/Plus";
  import Trash from "reicon-svelte/icons/Trash";
  import type { AttentionDigestConfig } from "@molibot/shared/attentionDigest";
  import type { Translation } from "../i18n";
  import { loadAttentionDigestSettings, saveAttentionDigestSettings } from "../api";
  import { session, setError, notifySettingsChanged } from "../stores/session.svelte";
  import { trackUnsaved } from "../unsavedGuard";
  import SettingGroup from "../components/ui/SettingGroup.svelte";
  import SettingRow from "../components/ui/SettingRow.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import EmptyState from "../components/ui/EmptyState.svelte";
  import SettingsActionMessage from "../components/ui/SettingsActionMessage.svelte";
  import SettingsFootbar from "../components/ui/SettingsFootbar.svelte";
  import SettingsSwitch from "../settings/SettingsSwitch.svelte";
  import Button from "../components/ui/Button.svelte";

  let { copy }: { copy: Translation } = $props();

  const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
  const MAX_REPOS = 20;
  const MAX_ENTRIES = 50;

  let saved = $state<AttentionDigestConfig | null>(null);
  let draft = $state<AttentionDigestConfig | null>(null);
  let loading = $state(false);
  let saving = $state(false);
  let failed = $state(false);
  let loadRevision = $state(0);
  let savedMessage = $state(false);
  let formError = $state("");
  let repoInput = $state("");
  let senderInput = $state("");
  let keywordInput = $state("");
  let repoError = $state("");
  let senderError = $state("");
  let keywordError = $state("");

  const dirty = $derived(
    draft !== null && saved !== null && JSON.stringify($state.snapshot(draft)) !== JSON.stringify(saved)
  );

  const hourOptions = Array.from({ length: 24 }, (_, hour) => ({
    value: String(hour),
    label: `${String(hour).padStart(2, "0")}:00`
  }));
  const capOptions = Array.from({ length: 10 }, (_, index) => ({
    value: String(index + 1),
    label: String(index + 1)
  }));
  const cooldownOptions = $derived(
    withCurrent([0, 6, 12, 24, 48, 72].map((hours) => ({
      value: String(hours),
      label: copy.attentionDigestHoursValue.replace("{hours}", String(hours))
    })), draft?.sourceCooldownHours ?? 24)
  );
  const githubIntervalOptions = $derived(
    withCurrent([5, 10, 15, 30, 60, 120].map((minutes) => ({
      value: String(minutes),
      label: copy.attentionDigestMinutesValue.replace("{minutes}", String(minutes))
    })), draft?.sources.githubActions.pollIntervalMinutes ?? 15)
  );
  const mailIntervalOptions = $derived(
    withCurrent([5, 10, 15, 30, 60, 120].map((minutes) => ({
      value: String(minutes),
      label: copy.attentionDigestMinutesValue.replace("{minutes}", String(minutes))
    })), draft?.sources.enterpriseMail.pollIntervalMinutes ?? 15)
  );

  function withCurrent(options: Array<{ value: string; label: string }>, current: number): Array<{ value: string; label: string }> {
    const value = String(current);
    return options.some((option) => option.value === value)
      ? options
      : [...options, { value, label: value }];
  }

  $effect(() => {
    const endpoint = session.endpoint;
    const ready = session.serviceReady;
    loadRevision;
    if (!ready || !endpoint) return;
    let cancelled = false;
    loading = true;
    failed = false;
    savedMessage = false;
    formError = "";
    loadAttentionDigestSettings(endpoint)
      .then((config) => {
        if (cancelled) return;
        saved = structuredClone(config);
        draft = structuredClone(config);
      })
      .catch((cause) => {
        if (cancelled) return;
        failed = true;
        setError(cause);
      })
      .finally(() => {
        if (!cancelled) loading = false;
      });
    return () => {
      cancelled = true;
    };
  });

  onDestroy(trackUnsaved(() => dirty));

  function discard(): void {
    if (saved) draft = structuredClone($state.snapshot(saved));
    savedMessage = false;
    formError = "";
    repoInput = "";
    senderInput = "";
    keywordInput = "";
    repoError = "";
    senderError = "";
    keywordError = "";
  }

  function addRepo(): void {
    const value = repoInput.trim();
    if (!value || !draft) return;
    if (!REPO_PATTERN.test(value)) {
      repoError = copy.attentionDigestInvalidRepo;
      return;
    }
    if (draft.sources.githubActions.repos.length >= MAX_REPOS) {
      repoError = copy.attentionDigestListLimit;
      return;
    }
    if (draft.sources.githubActions.repos.includes(value)) {
      repoError = copy.attentionDigestDuplicateEntry;
      return;
    }
    draft.sources.githubActions.repos = [...draft.sources.githubActions.repos, value];
    repoInput = "";
    repoError = "";
  }

  function addSender(): void {
    const value = senderInput.trim();
    if (!value || !draft) return;
    if (draft.sources.enterpriseMail.importantSenders.length >= MAX_ENTRIES) {
      senderError = copy.attentionDigestListLimit;
      return;
    }
    if (draft.sources.enterpriseMail.importantSenders.includes(value)) {
      senderError = copy.attentionDigestDuplicateEntry;
      return;
    }
    draft.sources.enterpriseMail.importantSenders = [...draft.sources.enterpriseMail.importantSenders, value];
    senderInput = "";
    senderError = "";
  }

  function addKeyword(): void {
    const value = keywordInput.trim();
    if (!value || !draft) return;
    if (draft.sources.enterpriseMail.keywords.length >= MAX_ENTRIES) {
      keywordError = copy.attentionDigestListLimit;
      return;
    }
    if (draft.sources.enterpriseMail.keywords.includes(value)) {
      keywordError = copy.attentionDigestDuplicateEntry;
      return;
    }
    draft.sources.enterpriseMail.keywords = [...draft.sources.enterpriseMail.keywords, value];
    keywordInput = "";
    keywordError = "";
  }

  function removeRepo(index: number): void {
    if (!draft) return;
    draft.sources.githubActions.repos = draft.sources.githubActions.repos.filter((_, i) => i !== index);
  }

  function removeSender(index: number): void {
    if (!draft) return;
    draft.sources.enterpriseMail.importantSenders = draft.sources.enterpriseMail.importantSenders.filter((_, i) => i !== index);
  }

  function removeKeyword(index: number): void {
    if (!draft) return;
    draft.sources.enterpriseMail.keywords = draft.sources.enterpriseMail.keywords.filter((_, i) => i !== index);
  }

  async function save(): Promise<void> {
    if (!draft || !saved || !session.endpoint || saving || !dirty) return;
    const projectName = draft.sources.enterpriseMail.projectName.trim();
    if (!projectName) {
      formError = copy.attentionDigestProjectRequired;
      return;
    }
    const maxItems = Number(draft.sources.enterpriseMail.maxItemsPerPoll);
    if (!Number.isFinite(maxItems) || maxItems < 1 || maxItems > 50) {
      formError = copy.attentionDigestMalformed;
      return;
    }
    const payload = structuredClone($state.snapshot(draft)) as AttentionDigestConfig;
    payload.sources.enterpriseMail.projectName = projectName;
    payload.sources.enterpriseMail.maxItemsPerPoll = Math.round(maxItems);
    const endpoint = session.endpoint;
    saving = true;
    savedMessage = false;
    formError = "";
    try {
      const config = await saveAttentionDigestSettings(endpoint, payload);
      if (endpoint !== session.endpoint) return;
      saved = structuredClone(config);
      draft = structuredClone(config);
      savedMessage = true;
      notifySettingsChanged();
    } catch (cause) {
      formError = `${copy.attentionDigestSaveFailed}${cause instanceof Error ? cause.message : String(cause)}`;
      setError(cause);
    } finally {
      saving = false;
    }
  }
</script>

<div class="attention-digest-settings">
  <div class="attention-digest-scroll">
    <div class="attention-digest-content">
      <header class="attention-digest-heading">
        <h2 class="super-momo-panel-title">{copy.attentionDigest}</h2>
        <p>{copy.attentionDigestHint}</p>
      </header>

      {#if !session.serviceReady}
        <SettingGroup><EmptyState title={copy.unavailable} icon="shield-warning" /></SettingGroup>
      {:else if loading}
        <SettingGroup><SettingRow title={copy.loading} /></SettingGroup>
      {:else if failed}
        <SettingGroup>
          <SettingRow title={copy.attentionDigestLoadFailed}>
            <Button variant="secondary" size="compact" onclick={() => loadRevision++}>{copy.attentionDigestRetryLoad}</Button>
          </SettingRow>
        </SettingGroup>
      {:else if draft}
        <form id="desktop-attention-digest-form" class="attention-digest-form" onsubmit={(event) => {
          event.preventDefault();
          void save();
        }}>
          <fieldset class="settings-form-fieldset" disabled={saving}>
            <SettingGroup title={copy.attentionDigestMasterGroup} description={copy.attentionDigestMasterGroupHint}>
              <SettingRow title={copy.attentionDigestEnable} description={copy.attentionDigestEnableHint}>
                <SettingsSwitch
                  checked={draft.enabled}
                  ariaLabel={copy.attentionDigestEnable}
                  onCheckedChange={(value) => (draft!.enabled = value)}
                />
              </SettingRow>
              <SettingRow title={copy.attentionDigestTaskResults} description={copy.attentionDigestTaskResultsHint}>
                <SettingsSwitch
                  checked={draft.includeTaskResults}
                  ariaLabel={copy.attentionDigestTaskResults}
                  onCheckedChange={(value) => (draft!.includeTaskResults = value)}
                />
              </SettingRow>
              <SettingRow title={copy.attentionDigestQuietStart} description={copy.attentionDigestQuietHint}>
                <SelectControl
                  value={String(draft.quietHoursStart)}
                  options={hourOptions}
                  ariaLabel={copy.attentionDigestQuietStart}
                  onChange={(value) => (draft!.quietHoursStart = Number(value))}
                />
              </SettingRow>
              <SettingRow title={copy.attentionDigestQuietEnd}>
                <SelectControl
                  value={String(draft.quietHoursEnd)}
                  options={hourOptions}
                  ariaLabel={copy.attentionDigestQuietEnd}
                  onChange={(value) => (draft!.quietHoursEnd = Number(value))}
                />
              </SettingRow>
              <SettingRow title={copy.attentionDigestDailyCap}>
                <SelectControl
                  value={String(draft.maxConditionalPerDay)}
                  options={capOptions}
                  ariaLabel={copy.attentionDigestDailyCap}
                  onChange={(value) => (draft!.maxConditionalPerDay = Number(value))}
                />
              </SettingRow>
              <SettingRow title={copy.attentionDigestCooldown}>
                <SelectControl
                  value={String(draft.sourceCooldownHours)}
                  options={cooldownOptions}
                  ariaLabel={copy.attentionDigestCooldown}
                  onChange={(value) => (draft!.sourceCooldownHours = Number(value))}
                />
              </SettingRow>
            </SettingGroup>

            <p class="settings-section-hint attention-digest-sources-note">{copy.attentionDigestSourcesNote}</p>

            <SettingGroup title={copy.attentionDigestGithubTitle} description={copy.attentionDigestGithubHint}>
              <SettingRow title={copy.attentionDigestGithubEnable}>
                <SettingsSwitch
                  checked={draft.sources.githubActions.enabled}
                  ariaLabel={copy.attentionDigestGithubEnable}
                  onCheckedChange={(value) => (draft!.sources.githubActions.enabled = value)}
                />
              </SettingRow>
              <SettingRow title={copy.attentionDigestGithubOnlyFailures} description={copy.attentionDigestGithubOnlyFailuresHint}>
                <SettingsSwitch
                  checked={draft.sources.githubActions.onlyFailures}
                  ariaLabel={copy.attentionDigestGithubOnlyFailures}
                  onCheckedChange={(value) => (draft!.sources.githubActions.onlyFailures = value)}
                />
              </SettingRow>
              <SettingRow title={copy.attentionDigestGithubInterval}>
                <SelectControl
                  value={String(draft.sources.githubActions.pollIntervalMinutes)}
                  options={githubIntervalOptions}
                  ariaLabel={copy.attentionDigestGithubInterval}
                  onChange={(value) => (draft!.sources.githubActions.pollIntervalMinutes = Number(value))}
                />
              </SettingRow>
              <SettingRow title={copy.attentionDigestGithubRepos} description={copy.attentionDigestGithubReposHint} stacked>
                <div class="attention-list-editor">
                  {#if draft.sources.githubActions.repos.length > 0}
                    <ul class="attention-list" aria-label={copy.attentionDigestGithubRepos}>
                      {#each draft.sources.githubActions.repos as repo, index (repo)}
                        <li class="attention-list-item">
                          <code class="attention-list-value">{repo}</code>
                          <Button
                            variant="text"
                            size="compact"
                            ariaLabel={`${copy.attentionDigestListRemove} ${repo}`}
                            title={copy.attentionDigestListRemove}
                            onclick={() => removeRepo(index)}
                          >
                            <Trash size={14} aria-hidden="true" />
                          </Button>
                        </li>
                      {/each}
                    </ul>
                  {/if}
                  <div class="attention-list-add">
                    <input
                      class="row-input attention-list-input"
                      value={repoInput}
                      placeholder={copy.attentionDigestGithubRepoPlaceholder}
                      aria-label={copy.attentionDigestGithubRepoPlaceholder}
                      autocomplete="off"
                      spellcheck="false"
                      oninput={(event) => {
                        repoInput = event.currentTarget.value;
                        repoError = "";
                      }}
                      onkeydown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          addRepo();
                        }
                      }}
                    />
                    <Button variant="secondary" size="compact" disabled={!repoInput.trim()} onclick={addRepo}>
                      <Plus size={14} aria-hidden="true" />
                      {copy.attentionDigestListAdd}
                    </Button>
                  </div>
                  {#if repoError}<p class="attention-list-error" role="alert">{repoError}</p>{/if}
                </div>
              </SettingRow>
            </SettingGroup>

            <SettingGroup title={copy.attentionDigestMailTitle} description={copy.attentionDigestMailHint}>
              <SettingRow title={copy.attentionDigestMailEnable}>
                <SettingsSwitch
                  checked={draft.sources.enterpriseMail.enabled}
                  ariaLabel={copy.attentionDigestMailEnable}
                  onCheckedChange={(value) => (draft!.sources.enterpriseMail.enabled = value)}
                />
              </SettingRow>
              <SettingRow title={copy.attentionDigestMailProject} description={copy.attentionDigestMailProjectHint}>
                <input
                  class="row-input attention-project-input"
                  value={draft.sources.enterpriseMail.projectName}
                  aria-label={copy.attentionDigestMailProject}
                  maxlength="80"
                  autocomplete="off"
                  spellcheck="false"
                  oninput={(event) => (draft!.sources.enterpriseMail.projectName = event.currentTarget.value)}
                />
              </SettingRow>
              <SettingRow title={copy.attentionDigestMailInterval}>
                <SelectControl
                  value={String(draft.sources.enterpriseMail.pollIntervalMinutes)}
                  options={mailIntervalOptions}
                  ariaLabel={copy.attentionDigestMailInterval}
                  onChange={(value) => (draft!.sources.enterpriseMail.pollIntervalMinutes = Number(value))}
                />
              </SettingRow>
              <SettingRow title={copy.attentionDigestMailMaxItems}>
                <input
                  class="row-input model-number-input"
                  type="number"
                  min="1"
                  max="50"
                  step="1"
                  required
                  aria-label={copy.attentionDigestMailMaxItems}
                  bind:value={draft.sources.enterpriseMail.maxItemsPerPoll}
                />
              </SettingRow>
              <SettingRow title={copy.attentionDigestMailSenders} description={copy.attentionDigestMailSendersHint} stacked>
                <div class="attention-list-editor">
                  {#if draft.sources.enterpriseMail.importantSenders.length > 0}
                    <ul class="attention-list" aria-label={copy.attentionDigestMailSenders}>
                      {#each draft.sources.enterpriseMail.importantSenders as sender, index (sender)}
                        <li class="attention-list-item">
                          <code class="attention-list-value">{sender}</code>
                          <Button
                            variant="text"
                            size="compact"
                            ariaLabel={`${copy.attentionDigestListRemove} ${sender}`}
                            title={copy.attentionDigestListRemove}
                            onclick={() => removeSender(index)}
                          >
                            <Trash size={14} aria-hidden="true" />
                          </Button>
                        </li>
                      {/each}
                    </ul>
                  {/if}
                  <div class="attention-list-add">
                    <input
                      class="row-input attention-list-input"
                      value={senderInput}
                      placeholder={copy.attentionDigestMailSenderPlaceholder}
                      aria-label={copy.attentionDigestMailSenderPlaceholder}
                      autocomplete="off"
                      spellcheck="false"
                      oninput={(event) => {
                        senderInput = event.currentTarget.value;
                        senderError = "";
                      }}
                      onkeydown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          addSender();
                        }
                      }}
                    />
                    <Button variant="secondary" size="compact" disabled={!senderInput.trim()} onclick={addSender}>
                      <Plus size={14} aria-hidden="true" />
                      {copy.attentionDigestListAdd}
                    </Button>
                  </div>
                  {#if senderError}<p class="attention-list-error" role="alert">{senderError}</p>{/if}
                </div>
              </SettingRow>
              <SettingRow title={copy.attentionDigestMailKeywords} description={copy.attentionDigestMailKeywordsHint} stacked>
                <div class="attention-list-editor">
                  {#if draft.sources.enterpriseMail.keywords.length > 0}
                    <ul class="attention-list" aria-label={copy.attentionDigestMailKeywords}>
                      {#each draft.sources.enterpriseMail.keywords as keyword, index (keyword)}
                        <li class="attention-list-item">
                          <code class="attention-list-value">{keyword}</code>
                          <Button
                            variant="text"
                            size="compact"
                            ariaLabel={`${copy.attentionDigestListRemove} ${keyword}`}
                            title={copy.attentionDigestListRemove}
                            onclick={() => removeKeyword(index)}
                          >
                            <Trash size={14} aria-hidden="true" />
                          </Button>
                        </li>
                      {/each}
                    </ul>
                  {/if}
                  <div class="attention-list-add">
                    <input
                      class="row-input attention-list-input"
                      value={keywordInput}
                      placeholder={copy.attentionDigestMailKeywordPlaceholder}
                      aria-label={copy.attentionDigestMailKeywordPlaceholder}
                      autocomplete="off"
                      spellcheck="false"
                      oninput={(event) => {
                        keywordInput = event.currentTarget.value;
                        keywordError = "";
                      }}
                      onkeydown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          addKeyword();
                        }
                      }}
                    />
                    <Button variant="secondary" size="compact" disabled={!keywordInput.trim()} onclick={addKeyword}>
                      <Plus size={14} aria-hidden="true" />
                      {copy.attentionDigestListAdd}
                    </Button>
                  </div>
                  {#if keywordError}<p class="attention-list-error" role="alert">{keywordError}</p>{/if}
                </div>
              </SettingRow>
            </SettingGroup>

            {#if formError}<SettingsActionMessage message={formError} tone="error" />{/if}
          </fieldset>
        </form>
      {/if}
    </div>
  </div>
  {#if session.serviceReady && !loading && !failed && draft}
    <div class="attention-digest-footer">
      <SettingsFootbar
        label={dirty ? copy.settingsUnsaved : savedMessage ? copy.attentionDigestSaved : ""}
        saveLabel={saving ? copy.attentionDigestSaving : copy.save}
        cancelLabel={dirty ? copy.cancel : ""}
        {saving}
        saveDisabled={!dirty || saving}
        onSave={() => void save()}
        onCancel={discard}
      />
    </div>
  {/if}
</div>

<style>
  .attention-digest-settings {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    color: var(--label-primary);
    font-size: var(--fs-body);
    line-height: var(--lh-body);
  }
  .attention-digest-scroll {
    min-height: 0;
    flex: 1;
    overflow: auto;
  }
  .attention-digest-content {
    width: min(100%, 768px);
    margin-inline: auto;
    padding: 28px 24px 40px;
    display: grid;
    gap: 20px;
  }
  .attention-digest-heading {
    display: grid;
    gap: 8px;
  }
  .attention-digest-heading p {
    margin: 0;
    max-width: 64ch;
    color: var(--label-secondary);
    overflow-wrap: anywhere;
  }
  .attention-digest-form {
    display: block;
  }
  .attention-digest-content :global(.setting-group-section) {
    width: 100%;
  }
  .attention-digest-content :global(.settings-section-hint) {
    width: 100%;
    margin: 0;
  }
  .attention-digest-footer {
    flex: none;
  }
  .attention-digest-footer :global(.settings-footbar) {
    margin-top: 0;
    padding: 12px 24px;
    flex-wrap: wrap;
  }
  @container (max-width: 520px) {
    .attention-digest-content {
      padding-inline: 16px;
    }
    .attention-digest-content :global(.setting-row:not(.stacked)) {
      align-items: flex-start;
    }
    .attention-digest-content :global(.setting-row:not(.stacked) .setting-row-copy) {
      flex: 1 1 0;
      min-width: 0;
    }
    .attention-digest-content :global(.setting-row:not(.stacked) .setting-row-control:has(> .ios-switch)) {
      flex: none;
      padding-top: 2px;
    }
    .attention-digest-content :global(.setting-row:not(.stacked):has(.select-control)),
    .attention-digest-content :global(.setting-row:not(.stacked):has(.attention-project-input)),
    .attention-digest-content :global(.setting-row:not(.stacked):has(.model-number-input)) {
      flex-direction: column;
      align-items: stretch;
      gap: 10px;
    }
    .attention-digest-content :global(.setting-row:not(.stacked):has(.select-control) .setting-row-control),
    .attention-digest-content :global(.setting-row:not(.stacked):has(.attention-project-input) .setting-row-control),
    .attention-digest-content :global(.setting-row:not(.stacked):has(.model-number-input) .setting-row-control) {
      width: 100%;
      max-width: 100%;
      min-width: 0;
      justify-content: flex-start;
    }
    .attention-digest-content :global(.setting-row:not(.stacked):has(.select-control) .select-control),
    .attention-digest-content :global(.setting-row:not(.stacked):has(.select-control) .select-control-trigger) {
      width: 100%;
      max-width: 100%;
      min-width: 0;
    }
    .attention-digest-content :global(.attention-project-input),
    .attention-digest-content :global(.model-number-input) {
      width: 100%;
      max-width: 100%;
    }
    .attention-digest-footer :global(.settings-footbar) {
      padding: 8px 16px;
    }
  }
</style>
