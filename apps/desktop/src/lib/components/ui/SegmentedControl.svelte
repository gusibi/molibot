<script module lang="ts">
  export type SegmentedOption<V extends string = string> = {
    value: V;
    label: string;
    count?: number;
    disabled?: boolean;
    id?: string;
    controls?: string;
  };
</script>

<script lang="ts" generics="T extends string">
  import { tablist } from "../../a11y/tablist";
  import { slidingIndicator } from "../../motion/slidingIndicator";

  let {
    options,
    value,
    onChange,
    ariaLabel,
    role = "radiogroup",
    fullWidth = false,
    class: className = ""
  }: {
    options: ReadonlyArray<SegmentedOption<T>>;
    value: T;
    onChange: (next: T) => void;
    ariaLabel: string;
    role?: "tablist" | "radiogroup" | "group";
    fullWidth?: boolean;
    class?: string;
  } = $props();

  const itemSelector = $derived(
    role === "tablist" ? '[role="tab"]' : role === "radiogroup" ? '[role="radio"]' : "button"
  );
</script>

<div
  class={`segmented${fullWidth ? " segmented-full" : ""}${className ? ` ${className}` : ""}`}
  {role}
  aria-label={ariaLabel}
  use:tablist={itemSelector}
  use:slidingIndicator={value}
>
  <span class="segmented-indicator" aria-hidden="true"></span>
  {#each options as option (option.value)}
    {@const active = value === option.value}
    <button
      type="button"
      id={option.id}
      role={role === "tablist" ? "tab" : role === "radiogroup" ? "radio" : undefined}
      class="segmented-item"
      class:active
      disabled={option.disabled}
      aria-selected={role === "tablist" ? active : undefined}
      aria-checked={role === "radiogroup" ? active : undefined}
      aria-pressed={role === "group" ? active : undefined}
      aria-controls={option.controls}
      tabindex={role === "group" ? undefined : active ? 0 : -1}
      onclick={() => onChange(option.value)}
    >
      <span>{option.label}</span>{#if option.count !== undefined}<span class="segmented-count">{option.count}</span>{/if}
    </button>
  {/each}
</div>
