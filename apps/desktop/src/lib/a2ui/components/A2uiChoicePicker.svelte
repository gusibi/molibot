<script lang="ts">
  import Check from "reicon-svelte/icons/Check";
  import type { A2uiChoicePickerNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let { node, ctx }: { node: A2uiChoicePickerNode; ctx: A2uiRenderContext } = $props();

  let selectedOverride = $state<Set<string> | null>(null);
  let selected = $derived(selectedOverride ?? new Set(node.defaultSelected ?? []));
  let submitted = $state(false);

  function toggle(id: string): void {
    if (submitted) return;
    if (node.multiple) {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      selectedOverride = next;
    } else {
      selectedOverride = new Set([id]);
    }
  }

  function submit(): void {
    if (!ctx.onAction || selected.size === 0 || submitted) return;
    const pickedLabels = node.options
      .filter((opt) => selected.has(opt.id))
      .map((opt) => opt.label);
    if (pickedLabels.length === 0) return;
    const prefix = node.prompt || node.label || "Selected";
    submitted = true;
    ctx.onAction({
      kind: "send_prompt",
      prompt: `${prefix}: ${pickedLabels.join(", ")}`,
      label: pickedLabels.join(", ")
    });
  }
</script>

<div class="a2ui-choice-picker" class:submitted>
  {#if node.label}
    <span class="a2ui-choice-label">{node.label}</span>
  {/if}
  <div class="a2ui-choice-options" role={node.multiple ? "group" : "radiogroup"} aria-label={node.label || "Options"}>
    {#each node.options as opt (opt.id)}
      {@const isSelected = selected.has(opt.id)}
      <button
        type="button"
        class="a2ui-choice-option"
        class:selected={isSelected}
        role={node.multiple ? "checkbox" : "radio"}
        aria-checked={isSelected}
        disabled={submitted}
        onclick={() => toggle(opt.id)}
      >
        <span class="a2ui-choice-indicator" aria-hidden="true">
          {#if isSelected}
            <Check size={12} />
          {/if}
        </span>
        <span class="a2ui-choice-copy">
          <span class="a2ui-choice-title">{opt.label}</span>
          {#if opt.description}
            <span class="a2ui-choice-desc">{opt.description}</span>
          {/if}
        </span>
      </button>
    {/each}
  </div>
  {#if ctx.onAction}
    <div class="a2ui-choice-foot">
      <button
        type="button"
        class="primary-button a2ui-choice-submit"
        disabled={selected.size === 0 || submitted}
        onclick={submit}
      >
        {submitted ? "✓" : (node.submitLabel || ctx.copy.send)}
      </button>
    </div>
  {/if}
</div>
