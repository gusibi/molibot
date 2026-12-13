<script lang="ts">
  import ArrowDown from "reicon-svelte/icons/ArrowDown";
  import ArrowUp from "reicon-svelte/icons/ArrowUp";
  import { onDestroy } from "svelte";
  import { isModelImageSizeKiB, MAX_MODEL_IMAGE_SIZE_KIB, MIN_MODEL_IMAGE_SIZE_KIB } from "@molibot/shared/imageInputLimits";
  import AlertDialog from "../components/ui/AlertDialog.svelte";
  import EmptyState from "../components/ui/EmptyState.svelte";
  import SettingsSwitch from "./SettingsSwitch.svelte";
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
    addImageRecognitionEngine,
    discardImageRecognition,
    imageRecognitionStore,
    loadImageRecognition,
    markImageRecognitionDirty,
    moveImageRecognitionEngine,
    removeImageRecognitionEngine,
    saveImageRecognition,
    testImageRecognition,
    updateImageRecognitionEngine
  } from "../stores/imageRecognition.svelte";

  let testFileInput = $state<HTMLInputElement>();
  let testFile = $state<File | null>(null);
  let removeEngineId = $state<string | null>(null);
  let expandedEngines = $state<Record<string, boolean>>({});
  let modelOptions = $derived((imageRecognitionStore.summary?.models ?? []).map((model) => ({
    value: model.key,
    label: model.verification === "failed"
      ? `${model.label} · ${session.text.imageRecognitionVerificationFailed}`
      : model.verification === "untested"
        ? `${model.label} · ${session.text.imageRecognitionVerificationUntested}`
        : model.label,
    disabled: model.verification === "failed",
    group: model.providerId
  })));

  $effect(() => {
    if (session.serviceReady && session.endpoint && session.endpoint !== imageRecognitionStore.endpoint) {
      void loadImageRecognition(session.endpoint);
    }
  });

  onDestroy(trackUnsaved(() => imageRecognitionStore.dirty));

  function onTestFilePicked(event: Event): void {
    testFile = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
    imageRecognitionStore.testResult = null;
  }

  function confirmRemove(): void {
    if (!removeEngineId) return;
    removeImageRecognitionEngine(removeEngineId);
    removeEngineId = null;
  }

  function addEngine(): void {
    const existingIds = new Set(imageRecognitionStore.draft?.engines.map((engine) => engine.id) ?? []);
    addImageRecognitionEngine();
    const addedEngine = imageRecognitionStore.draft?.engines.find((engine) => !existingIds.has(engine.id));
    if (addedEngine) expandedEngines = { ...expandedEngines, [addedEngine.id]: true };
  }

  function setEngineExpanded(id: string, open: boolean): void {
    expandedEngines = { ...expandedEngines, [id]: open };
  }
</script>

{#if !session.serviceReady}
  <SettingGroup><EmptyState title={session.text.imageRecognitionUnavailable} icon="eye" /></SettingGroup>
{:else if imageRecognitionStore.loading}
  <SettingsLoading />
{:else if !imageRecognitionStore.draft || !imageRecognitionStore.summary}
  <SettingGroup>
    <div class="settings-row">
      <p>{session.text.imageRecognitionUnavailable}</p>
      <button class="secondary-button" type="button" onclick={() => session.endpoint && loadImageRecognition(session.endpoint)}>{session.text.retryLoading}</button>
    </div>
  </SettingGroup>
{:else}
  <SettingGroup ariaLabel={session.text.imageRecognitionTab}>
    <SettingRow title={session.text.modelImageSize} description={session.text.modelImageSizeHint}>
      <input
        class="row-input model-number-input"
        type="number"
        min={MIN_MODEL_IMAGE_SIZE_KIB}
        max={MAX_MODEL_IMAGE_SIZE_KIB}
        step="1"
        required
        autocomplete="off"
        aria-label={session.text.modelImageSize}
        bind:value={imageRecognitionStore.draft.maxImageSizeKiB}
        oninput={markImageRecognitionDirty}
      />
    </SettingRow>

    <SettingRow title={session.text.imageRecognitionEnabled}>
      <SettingsSwitch
        checked={imageRecognitionStore.draft.enabled}
        ariaLabel={session.text.imageRecognitionEnabled}
        onCheckedChange={(checked) => {
          if (imageRecognitionStore.draft) imageRecognitionStore.draft.enabled = checked;
          markImageRecognitionDirty();
        }}
      />
    </SettingRow>
    <SettingRow title={session.text.imageRecognitionDefaultEngine} description={session.text.imageRecognitionOrderHint}>
      <SelectControl
        value={imageRecognitionStore.draft.defaultEngine}
        ariaLabel={session.text.imageRecognitionDefaultEngine}
        options={[{ value: "auto", label: session.text.mediaEngineAuto }, ...imageRecognitionStore.draft.engines.map((engine) => ({ value: engine.id, label: engine.name || engine.id }))]}
        onChange={(value) => {
          if (imageRecognitionStore.draft) imageRecognitionStore.draft.defaultEngine = value;
          markImageRecognitionDirty();
        }}
      />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title={session.text.imageRecognitionEngines} contentClass="tool-engine-list">
    <svelte:fragment slot="action">
      <button class="secondary-button" type="button" onclick={addEngine}>{session.text.imageRecognitionAddEngine}</button>
    </svelte:fragment>
    {#if modelOptions.length === 0}
      <EmptyState title={session.text.imageRecognitionNoModels} icon="eye-slash" />
    {:else}
      {#each imageRecognitionStore.draft.engines as engine, index (engine.id)}
        <ToolEngineCard
          title={engine.name || engine.id}
          enabled={engine.enabled}
          ariaLabel={engine.name || engine.id}
          showEnabledRow={false}
          open={expandedEngines[engine.id] ?? index === 0}
          onToggle={(open) => setEngineExpanded(engine.id, open)}
          onEnabledChange={(checked) => updateImageRecognitionEngine(engine.id, { enabled: checked })}
        >
          <div class="settings-row">
            <div class="tool-engine-card-identity">
              <span class="tool-engine-card-identity-label">{session.text.engineId}</span>
              <code class="tool-engine-card-id">{engine.id}</code>
            </div>
            <div class="settings-row-actions tool-engine-card-controls">
              <button class="icon-button compact-button" type="button" title={session.text.imageRecognitionMoveUp} aria-label={session.text.imageRecognitionMoveUp} disabled={index === 0} onclick={() => moveImageRecognitionEngine(engine.id, -1)}><ArrowUp size={16} aria-hidden="true" /></button>
              <button class="icon-button compact-button" type="button" title={session.text.imageRecognitionMoveDown} aria-label={session.text.imageRecognitionMoveDown} disabled={index === imageRecognitionStore.draft!.engines.length - 1} onclick={() => moveImageRecognitionEngine(engine.id, 1)}><ArrowDown size={16} aria-hidden="true" /></button>
              <SettingsSwitch checked={engine.enabled} ariaLabel={engine.name || engine.id} onCheckedChange={(checked) => updateImageRecognitionEngine(engine.id, { enabled: checked })} />
            </div>
          </div>
          <div class="settings-form">
            <SettingsField label={session.text.imageRecognitionEngineName}>
              <input value={engine.name} autocomplete="off" oninput={(event) => updateImageRecognitionEngine(engine.id, { name: event.currentTarget.value })} />
            </SettingsField>
            <SettingsField label={session.text.imageRecognitionModel} wide>
              <SelectControl
                value={engine.modelKey}
                ariaLabel={session.text.imageRecognitionModel}
                options={modelOptions}
                technicalId={engine.modelKey}
                onChange={(value) => updateImageRecognitionEngine(engine.id, { modelKey: value })}
              />
            </SettingsField>
          </div>
          <div class="tool-engine-card-actions">
            <button class="secondary-button compact-button danger-action" type="button" disabled={imageRecognitionStore.draft.engines.length <= 1} onclick={() => (removeEngineId = engine.id)}>{session.text.imageRecognitionRemove}</button>
          </div>
        </ToolEngineCard>
      {/each}
    {/if}
  </SettingGroup>

  <ToolTestCard
    title={session.text.toolTest}
    busy={imageRecognitionStore.testBusy}
    runLabel={session.text.toolTest}
    busyLabel={session.text.loading}
    result={imageRecognitionStore.testResult}
    onRun={() => void testImageRecognition(testFile)}
  >
    {#snippet runArea()}
      <div class="tool-test-actions-right">
        {#if testFile}
          <span class="tool-test-file-info">{testFile.name} ({(testFile.size / 1024).toFixed(1)} KB)</span>
        {/if}
        <button class="secondary-button" type="button" disabled={!testFile || imageRecognitionStore.testBusy || !isModelImageSizeKiB(imageRecognitionStore.draft?.maxImageSizeKiB)} onclick={() => void testImageRecognition(testFile)}>{imageRecognitionStore.testBusy ? session.text.loading : session.text.toolTest}</button>
      </div>
    {/snippet}
    <SettingsField label={session.text.imageRecognitionDefaultEngine}>
      <SelectControl
        value={imageRecognitionStore.testEngine}
        ariaLabel={session.text.imageRecognitionDefaultEngine}
        options={[{ value: "auto", label: session.text.mediaEngineAuto }, ...imageRecognitionStore.draft.engines.map((engine) => ({ value: engine.id, label: engine.name || engine.id }))]}
        onChange={(value) => (imageRecognitionStore.testEngine = value)}
      />
    </SettingsField>
    <SettingsField label={session.text.toolPrompt} wide>
      <input bind:value={imageRecognitionStore.testPrompt} autocomplete="off" />
    </SettingsField>
    <SettingsField label={session.text.imageRecognitionTestImage} wide>
      <input type="file" accept="image/*" bind:this={testFileInput} onchange={onTestFilePicked} />
    </SettingsField>
  </ToolTestCard>
{/if}

<ToolSettingsFooter
  message={imageRecognitionStore.message}
  dirty={imageRecognitionStore.dirty}
  saving={imageRecognitionStore.saving}
  unsavedLabel={session.text.settingsUnsaved}
  saveLabel={session.text.save}
  savingLabel={session.text.onboardingProviderSaving}
  cancelLabel={session.text.discardChanges}
  saveDisabled={!isModelImageSizeKiB(imageRecognitionStore.draft?.maxImageSizeKiB)}
  onCancel={discardImageRecognition}
  onSave={() => void saveImageRecognition()}
/>

{#if removeEngineId}
  <AlertDialog
    open={true}
    contentClass="modal-card"
    labelledBy="recognition-remove-title"
    describedBy="recognition-remove-description"
    onOpenChange={(next) => { if (!next) removeEngineId = null; }}
  >
    <header class="modal-head"><strong id="recognition-remove-title">{session.text.imageRecognitionRemove}</strong></header>
    <div class="modal-body"><p id="recognition-remove-description">{session.text.removeEngineConfirm}</p></div>
    <footer class="provider-modal-foot">
      <button class="secondary-button" type="button" onclick={() => removeEngineId = null}>{session.text.cancel}</button>
      <button class="primary-button danger-action" type="button" onclick={confirmRemove}>{session.text.imageRecognitionRemove}</button>
    </footer>
  </AlertDialog>
{/if}
