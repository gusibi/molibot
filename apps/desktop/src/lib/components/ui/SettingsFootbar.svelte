<script lang="ts">
  import type { Snippet } from "svelte";
  import Button from "./Button.svelte";

  let {
    label = "",
    saveLabel = "",
    cancelLabel = "",
    saving = false,
    saveDisabled = false,
    cancelDisabled = false,
    onSave = undefined,
    onCancel = undefined,
    class: className = "",
    actions = undefined
  }: {
    label?: string;
    saveLabel?: string;
    cancelLabel?: string;
    saving?: boolean;
    saveDisabled?: boolean;
    cancelDisabled?: boolean;
    onSave?: () => void;
    onCancel?: () => void;
    class?: string;
    actions?: Snippet;
  } = $props();
</script>

<footer class={`settings-footbar${className ? ` ${className}` : ""}`}>
  {#if label}<span class="settings-footbar-label" aria-live="polite">{label}</span>{/if}
  <div class="settings-footbar-actions">
    {#if actions}
      {@render actions()}
    {:else}
      {#if onCancel && cancelLabel}
        <Button variant="secondary" disabled={saving || cancelDisabled} onclick={onCancel}>{cancelLabel}</Button>
      {/if}
      {#if onSave && saveLabel}
        <Button variant="primary" disabled={saving || saveDisabled} onclick={onSave}>{saveLabel}</Button>
      {/if}
    {/if}
  </div>
</footer>
