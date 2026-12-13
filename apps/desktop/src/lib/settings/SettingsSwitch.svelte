<script lang="ts">
  import { Switch } from "bits-ui";

  let {
    checked = $bindable(false),
    ariaLabel,
    disabled = false,
    onCheckedChange
  }: {
    checked?: boolean;
    ariaLabel: string;
    disabled?: boolean;
    onCheckedChange?: (checked: boolean) => void;
  } = $props();
</script>

<Switch.Root class="settings-switch" bind:checked aria-label={ariaLabel} {disabled} {onCheckedChange}>
  <Switch.Thumb class="settings-switch-thumb" />
</Switch.Root>
