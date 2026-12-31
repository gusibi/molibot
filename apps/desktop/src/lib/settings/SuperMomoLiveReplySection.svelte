<script lang="ts">
  import SettingGroup from "../components/ui/SettingGroup.svelte";
  import SettingRow from "../components/ui/SettingRow.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import SettingsSwitch from "./SettingsSwitch.svelte";
  import type { Translation } from "../i18n";
  import { session } from "../stores/session.svelte";
  import {
    loadSuperMomoLiveReply,
    saveSuperMomoLiveReply,
    superMomoLiveReplyStore
  } from "../stores/superMomoLiveReply.svelte";

  let { copy }: { copy: Translation } = $props();

  $effect(() => {
    const endpoint = session.endpoint;
    if (!endpoint || superMomoLiveReplyStore.loadedEndpoint === endpoint) return;
    void loadSuperMomoLiveReply(endpoint);
  });

  const config = $derived(superMomoLiveReplyStore.config);
  const options = $derived([
    { value: "", label: copy.superMomoLiveReplyModelPlaceholder, disabled: true },
    ...superMomoLiveReplyStore.options.map((option) => ({
      value: option.key,
      label: option.thinkingOffSupported ? option.label : `${option.label} · ${copy.superMomoLiveReplyReasonThinkingOff}`
    }))
  ]);
  const selectedModel = $derived.by(() => {
    if (!config?.modelKey) return copy.superMomoLiveReplyNoModel;
    return config.modelLabel || superMomoLiveReplyStore.options.find((option) => option.key === config.modelKey)?.label || config.modelKey;
  });
  const warning = $derived.by(() => {
    if (!config?.reason) return "";
    if (config.reason === "missing_model") return copy.superMomoLiveReplyReasonMissingModel;
    if (config.reason === "model_unavailable") return copy.superMomoLiveReplyReasonUnavailable;
    if (config.reason === "missing_credential") return copy.superMomoLiveReplyReasonCredential;
    if (config.reason === "thinking_off_unsupported") return copy.superMomoLiveReplyReasonThinkingOff;
    return "";
  });
  const busy = $derived(superMomoLiveReplyStore.loading || superMomoLiveReplyStore.saving);

  function toggleEnabled(checked: boolean): void {
    if (!session.endpoint || !config || busy) return;
    void saveSuperMomoLiveReply(session.endpoint, {
      enabled: checked,
      modelKey: config.modelKey
    });
  }

  function changeModel(modelKey: string): void {
    if (!session.endpoint || !config || busy) return;
    void saveSuperMomoLiveReply(session.endpoint, {
      enabled: config.enabled,
      modelKey
    });
  }
</script>

<SettingGroup title={copy.superMomoLiveReplyTitle} description={copy.superMomoLiveReplyHint} contentClass="super-momo-live-reply-card">
  <SettingRow title={copy.superMomoLiveReplyEnable} description={copy.superMomoLiveReplyEnableHint}>
    <SettingsSwitch
      checked={config?.enabled ?? false}
      ariaLabel={copy.superMomoLiveReplyEnable}
      disabled={busy || !config}
      onCheckedChange={toggleEnabled}
    />
  </SettingRow>
  <SettingRow title={copy.superMomoLiveReplyModel} description={copy.superMomoLiveReplyModelHint}>
    <div class="super-momo-live-reply-model">
      <SelectControl
        value={config?.modelKey ?? ""}
        options={options}
        ariaLabel={copy.superMomoLiveReplyModel}
        disabled={busy || !config}
        onChange={changeModel}
      />
      <p class="super-momo-live-reply-current">{copy.superMomoLiveReplyCurrentModel.replace("{model}", selectedModel)}</p>
    </div>
  </SettingRow>
  {#if warning}
    <p class="super-momo-live-reply-warning" role="alert">{warning}</p>
  {/if}
  <div class="super-momo-live-reply-notes">
    <p class="super-momo-live-reply-note-title">{copy.superMomoLiveReplyDataTitle}</p>
    <p class="super-momo-live-reply-note">{copy.superMomoLiveReplyDataHint}</p>
    <p class="super-momo-live-reply-note">{copy.superMomoLiveReplyUsageHint}</p>
  </div>
  {#if superMomoLiveReplyStore.error}
    <p class="super-momo-live-reply-error" role="alert">{copy.superMomoLiveReplySaveFailed.replace("{error}", superMomoLiveReplyStore.error)}</p>
  {:else if superMomoLiveReplyStore.saved}
    <p class="super-momo-live-reply-saved" role="status">{copy.superMomoLiveReplySaved}</p>
  {/if}
</SettingGroup>

<style>
  :global(.super-momo-live-reply-card) {
    display: grid;
    gap: 12px;
  }

  .super-momo-live-reply-model {
    display: grid;
    justify-items: end;
    gap: 6px;
  }

  .super-momo-live-reply-current {
    margin: 0;
    color: var(--label-tertiary);
    font-size: var(--fs-meta);
    line-height: var(--lh-meta);
  }

  .super-momo-live-reply-warning,
  .super-momo-live-reply-error {
    margin: 0;
    padding: 10px 12px;
    border: 1px solid color-mix(in srgb, var(--warning) 34%, var(--separator));
    border-radius: var(--rounded-sm);
    background: color-mix(in srgb, var(--warning) 12%, transparent);
    color: var(--warning-text);
    font-size: var(--fs-meta);
    line-height: var(--lh-meta);
  }

  .super-momo-live-reply-notes {
    display: grid;
    gap: 4px;
    padding: 12px;
    border-radius: var(--rounded-sm);
    background: var(--surface-secondary);
  }

  .super-momo-live-reply-note-title {
    margin: 0;
    color: var(--label-primary);
    font-size: var(--fs-meta);
    font-weight: 600;
    line-height: var(--lh-meta);
  }

  .super-momo-live-reply-note {
    margin: 0;
    color: var(--label-secondary);
    font-size: var(--fs-meta);
    line-height: var(--lh-meta);
  }

  .super-momo-live-reply-saved {
    margin: 0;
    color: var(--label-secondary);
    font-size: var(--fs-meta);
    line-height: var(--lh-meta);
  }
</style>
