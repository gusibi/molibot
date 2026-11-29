<script lang="ts">
  import Refresh from "reicon-svelte/icons/Refresh";
  import Button from "./Button.svelte";

  let {
    label,
    disabled = false,
    loading = false,
    size = "default",
    class: className = "",
    onclick
  }: {
    label: string;
    disabled?: boolean;
    loading?: boolean;
    size?: "default" | "compact";
    class?: string;
    onclick: () => void;
  } = $props();
</script>

<Button
  variant="icon"
  {size}
  title={label}
  ariaLabel={label}
  disabled={disabled || loading}
  class={className}
  {onclick}
>
  <Refresh class={loading ? "spin" : ""} size={16} aria-hidden="true" />
</Button>
