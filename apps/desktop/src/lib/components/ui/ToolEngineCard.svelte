<script lang="ts">
  import type { Snippet } from "svelte";
  import { session } from "../../stores/session.svelte";
  import SettingsSwitch from "../../settings/SettingsSwitch.svelte";
  import StatusBadge from "./StatusBadge.svelte";

  let {
    title,
    enabled,
    ariaLabel,
    onEnabledChange,
    open = undefined,
    onToggle = undefined,
    showEnabledRow = true,
    children
  }: {
    title: string;
    enabled: boolean;
    ariaLabel: string;
    onEnabledChange: (checked: boolean) => void;
    open?: boolean;
    onToggle?: (open: boolean) => void;
    /** Engine cards whose body owns its own header (reorder controls, switch) opt out. */
    showEnabledRow?: boolean;
    children: Snippet;
  } = $props();
</script>

<details
  class="tool-engine-card"
  open={open}
  ontoggle={(event) => onToggle?.((event.currentTarget as HTMLDetailsElement).open)}
>
  <summary>
    <span>{title}</span>
    <StatusBadge
      label={enabled ? session.text.providerEnabled : session.text.providerDisabled}
      state={enabled ? "ready" : "disconnected"}
    />
  </summary>
  <div class="tool-engine-body">
    {#if showEnabledRow}
      <div class="settings-row">
        <strong>{session.text.providerEnabledLabel}</strong>
        <SettingsSwitch checked={enabled} {ariaLabel} onCheckedChange={onEnabledChange} />
      </div>
    {/if}
    {@render children()}
  </div>
</details>
