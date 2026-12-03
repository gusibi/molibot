<script lang="ts">
  import { selectImageEngine } from "@molibot/shared/imageGenerate";
  const piTestSelected = $derived(selectImageEngine(toolsStore.imageTestEngine, toolsStore.imageGenerateEdit?.defaultEngine ?? "auto", (toolsStore.imageGenerateEdit?.engines ?? []).map(engine => ({ id: engine.id, enabled: engine.enabled, credentialSource: engine.credentialSource, hasCredentials: engine.hasApiKey || Boolean(engine.apiKey?.trim()) }))) === "pi");
  import Refresh from "reicon-svelte/icons/Refresh";
  import Trash from "reicon-svelte/icons/Trash";
  import X from "reicon-svelte/icons/X";
  import { onDestroy } from "svelte";
  import AlertDialog from "../components/ui/AlertDialog.svelte";
  import Dialog from "../components/ui/Dialog.svelte";
  import EmptyState from "../components/ui/EmptyState.svelte";
  import IosSwitch from "../components/ui/IosSwitch.svelte";
  import SecretInput from "../components/ui/SecretInput.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import SettingsField from "../components/ui/SettingsField.svelte";
  import SettingsLoading from "../components/ui/SettingsLoading.svelte";
  import SettingGroup from "../components/ui/SettingGroup.svelte";
  import SettingRow from "../components/ui/SettingRow.svelte";
  import StatusBadge from "../components/ui/StatusBadge.svelte";
  import ToolEngineCard from "../components/ui/ToolEngineCard.svelte";
  import ToolSettingsFooter from "../components/ui/ToolSettingsFooter.svelte";
  import ToolTestCard from "../components/ui/ToolTestCard.svelte";
  import { formatTimestamp } from "../presentation";
  import { session } from "../stores/session.svelte";
  import { trackUnsaved } from "../unsavedGuard";
  import {
    toolsStore,
    BUILTIN_IMAGE_ENGINE_IDS,
    addImageCustomEngine,
    closeMediaTaskDetail,
    ensureMediaPolling,
    stopMediaPolling,
    isCustomImageEngine,
    loadImageGenerate,
    markToolSettingsDirty,
    mediaEngineLabel,
    openMediaTaskDetail,
    removeImageCustomEngine,
    removeMediaTask,
    selectMediaTaskImage,
    saveToolSettings,
    secretRevealed,
    testToolSettings,
    toggleRevealSecret
  } from "../stores/tools.svelte";
  import SettingsActionMessage from "../components/ui/SettingsActionMessage.svelte";

  let addEngineOpen = $state(false);
  let newEngineId = $state("");
  let newEngineName = $state("");
  let newEngineProtocol = $state<"images-generations" | "chat-completions">("images-generations");
  let newEngineError = $state("");
  let removeEngineId = $state<string | null>(null);
  let confirmingDelete = $state("");

  $effect(() => {
    if (session.serviceReady && session.endpoint && session.endpoint !== toolsStore.imageGenerateEndpoint) {
      void loadImageGenerate(session.endpoint);
    }
  });
  $effect(() => {
    void toolsStore.imageTasks;
    ensureMediaPolling("image");
  });

  onDestroy(() => stopMediaPolling("image"));
  onDestroy(trackUnsaved(() => toolsStore.dirty.has("imageGenerate")));

  // Two-step destructive delete: disarm when focus leaves the armed pair.
  function disarmDeleteOnBlur(event: FocusEvent): void {
    const next = event.relatedTarget;
    const container = event.currentTarget instanceof HTMLElement ? event.currentTarget.parentElement : null;
    if (!(next instanceof Node) || !container?.contains(next)) confirmingDelete = "";
  }

  function engineLabel(engine: { id: string; name?: string }): string {
    return engine.name || mediaEngineLabel("image", engine.id);
  }

  function taskEngineLabel(engineId: string): string {
    const found = toolsStore.imageGenerateEdit?.engines.find((e) => e.id === engineId);
    if (found?.name) return found.name;
    return mediaEngineLabel("image", engineId);
  }

  function validateAndAddEngine(): void {
    newEngineError = "";
    const id = newEngineId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (!id || !/^[a-z][a-z0-9_-]{0,63}$/.test(id) || id === "auto") {
      newEngineError = session.text.engineIdHint;
      return;
    }
    if (BUILTIN_IMAGE_ENGINE_IDS.has(id) || toolsStore.imageGenerateEdit?.engines.some((e) => e.id === id)) {
      newEngineError = session.text.engineIdHint;
      return;
    }
    const name = newEngineName.trim();
    addImageCustomEngine(id, name || id, newEngineProtocol);
    addEngineOpen = false;
    newEngineId = "";
    newEngineName = "";
    newEngineProtocol = "images-generations";
  }

  function closeAddEngine(): void {
    addEngineOpen = false;
    newEngineId = "";
    newEngineName = "";
    newEngineProtocol = "images-generations";
    newEngineError = "";
  }

  function confirmRemoveEngine(): void {
    if (!removeEngineId) return;
    removeImageCustomEngine(removeEngineId);
    removeEngineId = null;
  }
</script>

{#if !session.serviceReady}
  <SettingGroup><EmptyState title={session.text.imageGenerateUnavailable} icon="image" /></SettingGroup>
{:else if toolsStore.imageGenerateLoading || !toolsStore.imageGenerateEdit}
  <SettingsLoading />
{:else}
  <SettingGroup ariaLabel={session.text.imageGenerate}>
    <SettingRow title={session.text.imageGenerateEnabled}>
      <IosSwitch checked={toolsStore.imageGenerateEdit.enabled} ariaLabel={session.text.imageGenerateEnabled} onCheckedChange={(checked) => { if (toolsStore.imageGenerateEdit) toolsStore.imageGenerateEdit = { ...toolsStore.imageGenerateEdit, enabled: checked }; markToolSettingsDirty("imageGenerate"); }} />
    </SettingRow>
    <SettingRow title={session.text.imageDefaultEngine}>
      <SelectControl
        value={toolsStore.imageGenerateEdit.defaultEngine}
        ariaLabel={session.text.imageDefaultEngine}
        options={[{ value: "auto", label: session.text.mediaEngineAuto }, ...toolsStore.imageGenerateEdit.engines.map((engine) => ({ value: engine.id, label: engineLabel(engine) }))]}
        onChange={(value) => { toolsStore.imageGenerateEdit!.defaultEngine = value; markToolSettingsDirty("imageGenerate"); }}
      />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title={session.text.mediaEngines} contentClass="tool-engine-list">
    {#each toolsStore.imageGenerateEdit.engines as engine (engine.id)}
      <ToolEngineCard
        title={engineLabel(engine)}
        enabled={engine.enabled}
        ariaLabel={engineLabel(engine)}
        onEnabledChange={(checked) => {
          if (toolsStore.imageGenerateEdit) toolsStore.imageGenerateEdit = { ...toolsStore.imageGenerateEdit, engines: toolsStore.imageGenerateEdit.engines.map((item) => item.id === engine.id ? { ...item, enabled: checked } : item) };
          markToolSettingsDirty("imageGenerate");
        }}
      >
        {#if isCustomImageEngine(engine.id)}
          <div class="settings-row">
            <strong>{session.text.engineProtocolLabel}</strong>
            <span>{engine.protocol === "chat-completions" ? session.text.protocolChat : session.text.protocolImages}</span>
          </div>
        {/if}
        <div class="settings-form">
          {#if engine.id === "pi"}
            <SettingsField label={session.text.toolModel} wide>
              <SelectControl value={engine.model} ariaLabel={session.text.toolModel}
                options={[{ value: "", label: session.text.piImageSelectModel }, ...toolsStore.piImageModels.map(model => ({ value: model.key, label: `${model.provider} · ${model.name}` }))]}
                onChange={(value) => { engine.model = value; markToolSettingsDirty("imageGenerate"); }} />
              <span>{session.text.piImageCredentialsHint}</span>
            </SettingsField>
          {:else}
            <SettingsField label={session.text.toolBaseUrl}>
              <input bind:value={engine.baseUrl} autocomplete="off" spellcheck="false" oninput={() => markToolSettingsDirty("imageGenerate")} />
            </SettingsField>
            <SettingsField label={session.text.toolModel}>
              <input bind:value={engine.model} autocomplete="off" spellcheck="false" oninput={() => markToolSettingsDirty("imageGenerate")} />
            </SettingsField>
            <SettingsField label={session.text.toolApiKey} wide>
              <SecretInput
                ariaLabel={session.text.toolApiKey}
                bind:value={engine.apiKey}
                placeholder={engine.hasApiKey ? session.text.channelSecretConfigured : ""}
                revealed={secretRevealed(`image:${engine.id}`)}
                onToggleReveal={() => toggleRevealSecret(`image:${engine.id}`)}
                onInput={() => markToolSettingsDirty("imageGenerate")}
              />
              {#if engine.hasApiKey && !engine.apiKey}
                <label class="settings-inline-check">
                  <input type="checkbox" bind:checked={engine.clearApiKey} onchange={() => markToolSettingsDirty("imageGenerate")} />
                  <span>{session.text.channelClearSecret}</span>
                </label>
              {/if}
            </SettingsField>
          {/if}
        </div>
        {#if isCustomImageEngine(engine.id)}
          <div class="tool-engine-card-actions">
            <button class="secondary-button compact-button danger-action" type="button" onclick={() => removeEngineId = engine.id}>{session.text.removeEngine}</button>
          </div>
        {/if}
      </ToolEngineCard>
    {/each}
  </SettingGroup>

  <SettingGroup ariaLabel={session.text.customEnginesTitle}>
    <SettingRow title={session.text.customEnginesTitle} description={session.text.customEnginesDesc}>
      <button class="secondary-button" type="button" onclick={() => addEngineOpen = true}>{session.text.addEngine}</button>
    </SettingRow>
  </SettingGroup>

  <Dialog open={addEngineOpen} contentClass="modal-card" labelledBy="image-add-engine-title" onOpenChange={(next) => { if (!next) closeAddEngine(); }}>
    <header class="modal-head">
      <strong id="image-add-engine-title">{session.text.addEngineTitle}</strong>
      <button class="modal-close" type="button" aria-label={session.text.dialogClose} onclick={closeAddEngine}><X size={16} aria-hidden="true" /></button>
    </header>
    <div class="modal-body">
      <div class="settings-form">
        <SettingsField label={session.text.engineId}>
          <input bind:value={newEngineId} placeholder={session.text.engineIdHint} autocomplete="off" spellcheck="false" />
        </SettingsField>
        <SettingsField label={session.text.engineName}>
          <input bind:value={newEngineName} placeholder={session.text.engineName} autocomplete="off" />
        </SettingsField>
        <SettingsField label={session.text.engineProtocol}>
          <SelectControl
            value={newEngineProtocol}
            ariaLabel={session.text.engineProtocol}
            options={[{ value: "images-generations", label: session.text.protocolImages }, { value: "chat-completions", label: session.text.protocolChat }]}
            onChange={(value) => newEngineProtocol = value as "images-generations" | "chat-completions"}
          />
          <span class="settings-hint">{session.text.protocolHint}</span>
        </SettingsField>
      </div>
      {#if newEngineError}
        <SettingsActionMessage message={newEngineError} tone="plain" class="run-history-failed" />
      {/if}
    </div>
    <footer class="provider-modal-foot">
      <button class="secondary-button" type="button" onclick={closeAddEngine}>{session.text.cancel}</button>
      <button class="primary-button" type="button" onclick={validateAndAddEngine}>{session.text.addEngine}</button>
    </footer>
  </Dialog>

  {#if removeEngineId}
    <AlertDialog
      open={true}
      contentClass="modal-card"
      labelledBy="image-remove-engine-title"
      describedBy="image-remove-engine-description"
      onOpenChange={(next) => { if (!next) removeEngineId = null; }}
    >
      <header class="modal-head">
        <strong id="image-remove-engine-title">{session.text.removeEngine}</strong>
      </header>
      <div class="modal-body">
        <p id="image-remove-engine-description">{session.text.removeEngineConfirm}</p>
      </div>
      <footer class="provider-modal-foot">
        <button class="secondary-button" type="button" onclick={() => removeEngineId = null}>{session.text.cancel}</button>
        <button class="primary-button danger-action" type="button" onclick={confirmRemoveEngine}>{session.text.removeEngine}</button>
      </footer>
    </AlertDialog>
  {/if}

  <ToolTestCard
    title={session.text.toolTest}
    busy={toolsStore.testBusy}
    runLabel={session.text.toolTest}
    busyLabel={session.text.loading}
    result={toolsStore.testResult}
    formClass="tool-test-form"
    onRun={() => void testToolSettings("imageGenerate")}
  >
    <SettingsField label={session.text.imageDefaultEngine}>
      <SelectControl value={toolsStore.imageTestEngine} ariaLabel={session.text.imageDefaultEngine} options={[{ value: "auto", label: session.text.mediaEngineAuto }, ...toolsStore.imageGenerateEdit.engines.map((engine) => ({ value: engine.id, label: engineLabel(engine) }))]} onChange={(value) => toolsStore.imageTestEngine = value} />
    </SettingsField>
    {#if !piTestSelected}
      <SettingsField label={session.text.toolImageSize}>
        <SelectControl value={toolsStore.imageTestSize} ariaLabel={session.text.toolImageSize} options={[{ value: "1024x1024", label: "1024 × 1024" }, { value: "1536x1024", label: "1536 × 1024" }, { value: "1024x1536", label: "1024 × 1536" }]} onChange={(value) => toolsStore.imageTestSize = value} />
      </SettingsField>
    {/if}
    <SettingsField label={session.text.toolPrompt} wide>
      <input bind:value={toolsStore.imageTestPrompt} autocomplete="off" />
    </SettingsField>
  </ToolTestCard>

  <SettingGroup title={session.text.mediaTasks}>
    {#if toolsStore.imageTasks.length === 0}
      <EmptyState title={session.text.mediaTasksEmpty} icon="image" />
    {:else}
      {#each toolsStore.imageTasks as task (task.id)}
        <div class="settings-row media-task-row">
          <div class="media-task-summary">
            <StatusBadge state={task.status === "completed" ? "ready" : task.status === "failed" ? "error" : task.status === "cancelled" ? "disconnected" : "pending"} label={task.status === "completed" ? session.text.mediaTaskCompleted : task.status === "failed" ? session.text.mediaTaskFailed : task.status === "cancelled" ? session.text.mediaTaskCancelled : session.text.mediaTaskProcessing} />
            <span class="media-task-prompt" title={task.prompt}>{task.prompt}</span>
            <span class="media-task-meta">{taskEngineLabel(task.engine)} · {formatTimestamp(task.createdAt, session.locale)}</span>
          </div>
          <div class="settings-row-actions">
            <button class="secondary-button compact-button" type="button" onclick={() => openMediaTaskDetail(task)}>{session.text.mediaTaskView}</button>
            {#if confirmingDelete === task.id}
              <button class="secondary-button compact-button danger-action" type="button" disabled={toolsStore.mediaTaskBusy === task.id} onblur={disarmDeleteOnBlur} onclick={() => void removeMediaTask("image", task.id)}>{session.text.confirmDelete}</button>
              <button class="secondary-button compact-button" type="button" onblur={disarmDeleteOnBlur} onclick={() => (confirmingDelete = "")}>{session.text.cancel}</button>
            {:else}
              <button class="icon-button compact-button danger-action" type="button" title={session.text.mediaTaskDelete} aria-label={session.text.mediaTaskDelete} disabled={toolsStore.mediaTaskBusy === task.id} onclick={() => (confirmingDelete = task.id)}><Trash size={16} aria-hidden="true" /></button>
            {/if}
          </div>
        </div>
      {/each}
    {/if}
  </SettingGroup>

  {#if toolsStore.mediaTaskDetail && toolsStore.mediaTaskDetail.kind === "image"}
    <Dialog
      open={true}
      contentClass="modal-card"
      labelledBy="image-media-task-detail-title"
      onOpenChange={(next) => { if (!next) closeMediaTaskDetail(); }}
    >
      <header class="modal-head">
        <strong id="image-media-task-detail-title">{session.text.mediaTaskDetail}</strong>
        <button class="modal-close" type="button" aria-label={session.text.dialogClose} onclick={() => closeMediaTaskDetail()}><X size={16} aria-hidden="true" /></button>
      </header>
      <div class="modal-body media-task-detail">
        {#if toolsStore.mediaTaskDetail.status === "completed" || toolsStore.mediaTaskDetail.imageOutputs?.length}
          {#if (toolsStore.mediaTaskDetail.imageOutputs?.length ?? 0) > 1}
            <SelectControl value={String(toolsStore.mediaTaskImageIndex)} ariaLabel={session.text.piImageOutput}
              options={toolsStore.mediaTaskDetail.imageOutputs!.map(output => ({ value: String(output.index), label: `${session.text.piImageOutput} ${output.index + 1}` }))}
              onChange={(value) => selectMediaTaskImage(Number(value))} />
          {/if}
          <div class="media-task-preview-frame">
            {#if toolsStore.mediaTaskDetailUrl}
              <img class="media-task-preview" src={toolsStore.mediaTaskDetailUrl} alt={toolsStore.mediaTaskDetail.prompt} />
            {:else if toolsStore.mediaTaskDetailFailed}
              <button class="media-task-preview-state" type="button" onclick={() => toolsStore.mediaTaskDetail && openMediaTaskDetail(toolsStore.mediaTaskDetail)}>{session.text.mediaLoadFailed}</button>
            {:else}
              <div class="media-task-preview-state"><Refresh class="media-task-spinner" size={16} aria-hidden="true" /><span>{session.text.mediaLoading}</span></div>
            {/if}
          </div>
        {/if}
        {#if toolsStore.mediaTaskDetail.textOutput}<p>{toolsStore.mediaTaskDetail.textOutput}</p>{/if}
        <div class="settings-row"><strong>{session.text.mediaTaskEngine}</strong><span>{taskEngineLabel(toolsStore.mediaTaskDetail.engine)}</span></div>
        <div class="settings-row"><strong>{session.text.mediaTaskStatus}</strong><span>{toolsStore.mediaTaskDetail.status === "completed" ? session.text.mediaTaskCompleted : toolsStore.mediaTaskDetail.status === "failed" ? session.text.mediaTaskFailed : toolsStore.mediaTaskDetail.status === "cancelled" ? session.text.mediaTaskCancelled : session.text.mediaTaskProcessing}</span></div>
        {#if toolsStore.mediaTaskDetail.engine === "pi"}
          <div class="settings-row"><strong>{session.text.mediaTaskEstimatedCost}</strong><span>{toolsStore.mediaTaskDetail.costUsd === undefined ? session.text.mediaTaskCostUnknown : `$${toolsStore.mediaTaskDetail.costUsd.toFixed(6)}`}</span></div>
        {/if}
        <div class="settings-row media-task-detail-block"><strong>{session.text.mediaTaskPrompt}</strong><span>{toolsStore.mediaTaskDetail.prompt}</span></div>
        {#if toolsStore.mediaTaskDetail.requestParams}
          <div class="settings-row media-task-detail-block"><strong>{session.text.mediaTaskParams}</strong><pre class="media-task-params">{JSON.stringify(toolsStore.mediaTaskDetail.requestParams, null, 2)}</pre></div>
        {/if}
        {#if toolsStore.mediaTaskDetail.errorMessage}
          <div class="settings-row media-task-detail-block"><strong>{session.text.mediaTaskError}</strong><span class="run-history-failed">{toolsStore.mediaTaskDetail.errorMessage}</span></div>
        {/if}
        <div class="settings-row"><strong>{session.text.mediaTaskCreatedAt}</strong><span>{formatTimestamp(toolsStore.mediaTaskDetail.createdAt, session.locale)}</span></div>
        <div class="settings-row"><strong>{session.text.mediaTaskUpdatedAt}</strong><span>{formatTimestamp(toolsStore.mediaTaskDetail.updatedAt, session.locale)}</span></div>
        {#if toolsStore.mediaTaskDetailUrl}
          <div class="settings-row-actions media-task-detail-actions"><a class="secondary-button" href={toolsStore.mediaTaskDetailUrl} download={`image-${toolsStore.mediaTaskDetail.id}`}>{session.text.mediaTaskDownload}</a></div>
        {/if}
      </div>
    </Dialog>
  {/if}
{/if}

<ToolSettingsFooter
  message={toolsStore.message}
  dirty={toolsStore.dirty.has("imageGenerate")}
  saving={toolsStore.saving}
  unsavedLabel={session.text.settingsUnsaved}
  saveLabel={session.text.save}
  savingLabel={session.text.onboardingProviderSaving}
  onSave={() => void saveToolSettings("imageGenerate")}
/>
