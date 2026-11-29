<script lang="ts">
  import { session } from "../../stores/session.svelte";
  import SettingGroup from "./SettingGroup.svelte";

  let {
    label = undefined,
    variant = "group"
  }: {
    label?: string;
    /** group → SettingGroup card; card → bare settings-card (pages that already own the section). */
    variant?: "group" | "card";
  } = $props();

  const text = $derived(label ?? session.text.loading);
</script>

{#if variant === "group"}
  <SettingGroup><div class="settings-row"><p>{text}</p></div></SettingGroup>
{:else}
  <div class="settings-card"><div class="settings-row"><p>{text}</p></div></div>
{/if}
