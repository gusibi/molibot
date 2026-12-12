<script lang="ts">
  import type { DesktopDurableExecutionItem } from "@molibot/desktop-contract";
  import type { A2uiSurfaceAction } from "@molibot/shared/a2ui/types";
  import type { Translation } from "../i18n";
  import A2uiSurface from "../a2ui/A2uiSurface.svelte";
  import { durableExecutionToA2uiSurface } from "../a2ui/workflowAdapters";

  let {
    item,
    copy,
    formatTime,
    onOpen
  }: {
    item: DesktopDurableExecutionItem;
    copy: Translation;
    formatTime: (value: string) => string;
    onOpen: (executionId: string) => void;
  } = $props();

  let surface = $derived(durableExecutionToA2uiSurface({ item, copy, formatTime }));

  function handleAction(action: A2uiSurfaceAction): void {
    if (action.kind === "command" && action.command === "open_durable") {
      onOpen(item.execution.id);
    }
  }

  let ctx = $derived({
    copy,
    onAction: handleAction
  });
</script>

<div class="durable-execution-card-shell" data-status={item.execution.status}>
  <A2uiSurface {surface} {ctx} />
</div>

<style>
  .durable-execution-card-shell {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
    box-sizing: border-box;
    margin: 16px auto;
    width: min(100%, 720px);
  }
  .durable-execution-card-shell :global(.a2ui-surface-title),
  .durable-execution-card-shell :global(.a2ui-progress-caption),
  .durable-execution-card-shell :global(.a2ui-callout-body) {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  @media (max-width: 600px) {
    .durable-execution-card-shell {
      margin: 12px 0;
    }
  }
</style>
