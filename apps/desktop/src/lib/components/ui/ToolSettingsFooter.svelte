<script lang="ts">
  import SettingsActionMessage from "./SettingsActionMessage.svelte";
  import SettingsFootbar from "./SettingsFootbar.svelte";

  let {
    message = "",
    dirty,
    saving,
    unsavedLabel,
    saveLabel,
    savingLabel,
    cancelLabel = "",
    saveDisabled = false,
    onSave,
    onCancel = undefined
  }: {
    message?: string;
    dirty: boolean;
    saving: boolean;
    unsavedLabel: string;
    saveLabel: string;
    savingLabel: string;
    cancelLabel?: string;
    saveDisabled?: boolean;
    onSave: () => void;
    onCancel?: () => void;
  } = $props();
</script>

<SettingsActionMessage {message} />
{#if dirty}
  <SettingsFootbar
    label={unsavedLabel}
    saveLabel={saving ? savingLabel : saveLabel}
    {saving}
    {saveDisabled}
    {cancelLabel}
    {onSave}
    {onCancel}
  />
{/if}
