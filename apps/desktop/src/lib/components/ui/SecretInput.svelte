<script lang="ts">
  import Eye from "reicon-svelte/icons/Eye";
  import EyeSlash from "reicon-svelte/icons/EyeSlash";
  import type { FullAutoFill } from "svelte/elements";
  import { session } from "../../stores/session.svelte";

  let {
    value = $bindable(""),
    placeholder = "",
    ariaLabel = undefined,
    autocomplete = "new-password",
    disabled = false,
    revealed = undefined,
    revealLabel = undefined,
    hideLabel = undefined,
    onInput = undefined,
    onToggleReveal = undefined
  }: {
    value?: string;
    placeholder?: string;
    ariaLabel?: string;
    autocomplete?: FullAutoFill;
    disabled?: boolean;
    revealed?: boolean;
    revealLabel?: string;
    hideLabel?: string;
    onInput?: (value: string) => void;
    onToggleReveal?: () => void;
  } = $props();

  let localRevealed = $state(false);
  const isRevealed = $derived(revealed !== undefined ? revealed : localRevealed);
  const toggleLabel = $derived(
    isRevealed
      ? (hideLabel ?? revealLabel ?? session.text.toggleReveal)
      : (revealLabel ?? session.text.toggleReveal)
  );

  function handleToggle(event: MouseEvent): void {
    event.preventDefault();
    if (onToggleReveal) {
      onToggleReveal();
    } else {
      localRevealed = !localRevealed;
    }
  }
</script>

<div class="secret-input">
  <input
    type={isRevealed ? "text" : "password"}
    aria-label={ariaLabel}
    {value}
    {placeholder}
    {autocomplete}
    {disabled}
    spellcheck="false"
    oninput={(event) => {
      const next = event.currentTarget.value;
      value = next;
      onInput?.(next);
    }}
  />
  <button
    class="secret-reveal"
    type="button"
    aria-label={toggleLabel}
    title={toggleLabel}
    {disabled}
    onclick={handleToggle}
  >
    {#if isRevealed}<EyeSlash size={16} aria-hidden="true" />{:else}<Eye size={16} aria-hidden="true" />{/if}
  </button>
</div>
