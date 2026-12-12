<script lang="ts">
  import AlertCircle from "reicon-svelte/icons/AlertCircle";
  import ChatRoundLine from "reicon-svelte/icons/ChatRoundLine";
  import CheckSquare from "reicon-svelte/icons/CheckSquare";
  import Clock from "reicon-svelte/icons/Clock";
  import FileText from "reicon-svelte/icons/FileText";
  import FolderOpen from "reicon-svelte/icons/FolderOpen";
  import Layers from "reicon-svelte/icons/Layers";
  import Notebook from "reicon-svelte/icons/Notebook";
  import X from "reicon-svelte/icons/X";
  import type { A2uiSurface } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "./context";
  import { defaultA2uiRegistry, type A2uiCatalogRegistry } from "./registry";
  import A2uiNode from "./A2uiNode.svelte";

  let {
    surface,
    ctx,
    registry = defaultA2uiRegistry
  }: {
    surface: A2uiSurface;
    ctx: A2uiRenderContext;
    registry?: A2uiCatalogRegistry;
  } = $props();

  let now = $state(Date.now());
  $effect(() => {
    const since = surface.waitingSince;
    if (!since) return;
    now = Date.now();
    const timer = setInterval(() => {
      now = Date.now();
    }, 1000);
    return () => clearInterval(timer);
  });

  let waitingText = $derived.by(() => {
    if (!surface.waitingSince || !surface.waitingLabel) return "";
    const elapsedMs = Math.max(0, now - surface.waitingSince);
    if (elapsedMs < 10_000) return "";
    const duration =
      elapsedMs < 60_000
        ? ctx.copy.approvalWaitingSeconds.replace("{count}", String(Math.floor(elapsedMs / 1000)))
        : ctx.copy.approvalWaitingMinutes.replace("{count}", String(Math.floor(elapsedMs / 60_000)));
    return surface.waitingLabel.replace("{duration}", duration);
  });

  let rootNode = $derived(surface.components[surface.root]);
  // Standalone native cards (`file_list`, `miniapp_card`) already own their own
  // surface shell; avoid nested card-in-card chrome when rendered directly.
  let frameless = $derived(
    !surface.title &&
      !surface.subtitle &&
      !surface.eyebrow &&
      !surface.badge &&
      !surface.timestamp &&
      !surface.dismissAction &&
      (rootNode?.type === "file_list" || rootNode?.type === "miniapp_card")
  );
  let hasHeader = $derived(
    Boolean(
      surface.eyebrow ||
        surface.title ||
        surface.subtitle ||
        surface.badge ||
        surface.timestamp ||
        waitingText ||
        surface.dismissAction
    )
  );
  let VariantIcon = $derived(
    surface.variant === "approval"
      ? CheckSquare
      : surface.variant === "briefing"
        ? FileText
        : surface.variant === "plan"
          ? Layers
          : surface.variant === "memory"
            ? Notebook
            : surface.variant === "materials"
              ? FolderOpen
              : surface.variant === "channel"
                ? ChatRoundLine
                : surface.variant === "alert"
                  ? AlertCircle
                  : null
  );
</script>

{#if rootNode}
  {#if frameless}
    <div
      class="a2ui-surface-bare"
      data-surface-id={surface.surfaceId}
      data-root-type={rootNode.type}
      data-testid={surface.testId}
    >
      <A2uiNode id={surface.root} {surface} {ctx} {registry} />
    </div>
  {:else}
    <section
      class="a2ui-surface"
      class:is-compact={surface.compact}
      data-surface-id={surface.surfaceId}
      data-root-type={rootNode.type}
      data-variant={surface.variant ?? "default"}
      data-tone={surface.tone}
      data-testid={surface.testId}
      data-decision-id={surface.decisionId}
      aria-label={surface.title || surface.surfaceId}
    >
      {#if hasHeader}
        <header class="a2ui-surface-head">
          <div class="a2ui-surface-head-row">
            <div class="a2ui-surface-head-lead">
              {#if VariantIcon}
                <span class="a2ui-surface-icon" aria-hidden="true">
                  <VariantIcon size={15} />
                </span>
              {/if}
              <div class="a2ui-surface-head-copy">
                {#if surface.eyebrow}
                  <span class="a2ui-surface-eyebrow">{surface.eyebrow}</span>
                {/if}
                {#if surface.title}
                  {#if surface.headerAction && ctx.onAction}
                    <button
                      type="button"
                      class="a2ui-surface-title-btn"
                      onclick={() => ctx.onAction?.(surface.headerAction!)}
                    >
                      <span class="a2ui-surface-title-text">{surface.title}</span>
                    </button>
                  {:else}
                    <h3 class="a2ui-surface-title">{surface.title}</h3>
                  {/if}
                {/if}
                {#if surface.subtitle}
                  <p class="a2ui-surface-subtitle">{surface.subtitle}</p>
                {/if}
              </div>
            </div>
            {#if surface.badge || surface.timestamp || waitingText || (surface.dismissAction && ctx.onAction)}
              <div class="a2ui-surface-head-meta">
                {#if waitingText}
                  <span class="a2ui-surface-waiting">
                    <Clock size={12} aria-hidden="true" />
                    <span>{waitingText}</span>
                  </span>
                {/if}
                {#if surface.badge}
                  <span class="a2ui-surface-badge" data-tone={surface.badge.tone ?? "neutral"}>
                    {#if surface.badge.dot}
                      <span class="a2ui-surface-badge-dot" aria-hidden="true"></span>
                    {/if}
                    <span>{surface.badge.label}</span>
                  </span>
                {/if}
                {#if surface.timestamp}
                  <time class="a2ui-surface-time" datetime={surface.timestampIso ?? surface.timestamp}>
                    {surface.timestamp}
                  </time>
                {/if}
                {#if surface.dismissAction && ctx.onAction}
                  <button
                    type="button"
                    class="a2ui-surface-dismiss"
                    title={surface.dismissLabel || ctx.copy.cancel}
                    aria-label={surface.dismissLabel || ctx.copy.cancel}
                    onclick={() => ctx.onAction?.(surface.dismissAction!)}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                {/if}
              </div>
            {/if}
          </div>
        </header>
      {/if}
      <div class="a2ui-surface-body">
        <A2uiNode id={surface.root} {surface} {ctx} {registry} />
      </div>
    </section>
  {/if}
{/if}
