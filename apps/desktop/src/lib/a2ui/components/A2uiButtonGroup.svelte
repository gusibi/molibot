<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { A2uiButtonGroupNode, A2uiButtonItem } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";
  import { ownsDecisionShortcuts, registerDecisionCard } from "../../chat/decisionShortcuts";

  let { node, ctx }: { node: A2uiButtonGroupNode; ctx: A2uiRenderContext } = $props();

  let groupElement = $state<HTMLElement | null>(null);
  let triggeredId = $state<string | null>(null);
  let unregister: (() => void) | undefined;

  let groupDisabled = $derived(Boolean(node.disabled || node.submitting || !ctx.onAction));
  let scopeId = $derived(node.shortcutScopeId || "");
  let shortcutIndex = $derived.by(() => {
    if (!node.shortcuts) return new Map<string, number>();
    return new Map(node.buttons.map((btn, index) => [btn.id, index + 1]));
  });

  function isButtonDisabled(btn: A2uiButtonItem): boolean {
    return groupDisabled || Boolean(btn.disabled || btn.loading);
  }

  function handleClick(btn: A2uiButtonItem): void {
    if (!ctx.onAction || isButtonDisabled(btn)) return;
    if (btn.command) {
      triggeredId = btn.id;
      ctx.onAction({
        kind: "command",
        command: btn.command,
        ...(btn.payload ? { payload: btn.payload } : {}),
        label: btn.label
      });
      return;
    }
    if (btn.url) {
      ctx.onAction({ kind: "open_url", url: btn.url, label: btn.label });
      return;
    }
    if (btn.prompt) {
      triggeredId = btn.id;
      ctx.onAction({
        kind: btn.submit === false ? "fill_prompt" : "send_prompt",
        prompt: btn.prompt,
        label: btn.label
      });
    }
  }

  onMount(() => {
    if (!node.shortcuts || !scopeId || !groupElement) return;
    unregister = registerDecisionCard(scopeId, {
      element: groupElement,
      enabled: () => !groupDisabled
    });
  });

  onDestroy(() => {
    unregister?.();
  });

  function onKeydown(event: KeyboardEvent): void {
    if (!node.shortcuts || !scopeId || groupDisabled || node.buttons.length === 0) return;
    if (!ownsDecisionShortcuts(scopeId)) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
      return;
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      const def =
        node.buttons.find((btn) => btn.id === node.defaultId) ??
        node.buttons.find((btn) => btn.variant === "primary") ??
        node.buttons.at(-1);
      if (def && !isButtonDisabled(def)) {
        event.preventDefault();
        handleClick(def);
      }
      return;
    }
    if (event.key === "Escape") {
      const danger =
        node.buttons.find((btn) => btn.id === node.dangerId) ??
        node.buttons.find((btn) => btn.variant === "danger");
      if (danger && !isButtonDisabled(danger)) {
        event.preventDefault();
        handleClick(danger);
      }
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const digit = Number(event.key);
    if (!Number.isInteger(digit) || digit < 1 || digit > node.buttons.length) return;
    const match = node.buttons[digit - 1];
    if (match && !isButtonDisabled(match)) {
      event.preventDefault();
      handleClick(match);
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if node.submitting && node.submittingLabel}
  <div class="a2ui-button-submitting" role="status">{node.submittingLabel}</div>
{/if}

<div
  class="a2ui-button-group"
  class:has-shortcuts={node.shortcuts}
  bind:this={groupElement}
>
  {#each node.buttons as btn (btn.id)}
    {@const keyHint = shortcutIndex.get(btn.id)}
    {@const isDefault = Boolean(node.shortcuts && node.defaultId && btn.id === node.defaultId)}
    <button
      type="button"
      class="a2ui-action-btn"
      class:is-primary={btn.variant === "primary"}
      class:is-danger={btn.variant === "danger"}
      class:is-ghost={btn.variant === "ghost"}
      class:is-default={isDefault}
      class:triggered={triggeredId === btn.id}
      aria-expanded={btn.expanded === undefined ? undefined : btn.expanded}
      disabled={isButtonDisabled(btn)}
      onclick={() => handleClick(btn)}
    >
      <span>{btn.label}</span>
      {#if keyHint !== undefined}
        <span class="a2ui-action-key" aria-hidden="true">{keyHint}</span>
      {/if}
      {#if isDefault}
        <span class="a2ui-action-key" aria-hidden="true">⌘⏎</span>
      {/if}
    </button>
  {/each}
</div>
