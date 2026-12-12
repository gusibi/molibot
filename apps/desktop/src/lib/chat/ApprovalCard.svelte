<script lang="ts">
  import type { A2uiSurfaceAction } from "@molibot/shared/a2ui/types";
  import A2uiSurface from "../a2ui/A2uiSurface.svelte";
  import { approvalToA2uiSurface } from "../a2ui/workflowAdapters";
  import type { Translation } from "../i18n";

  let {
    title,
    cardId = "",
    subtitle = "",
    reasonLabel,
    command,
    reason = "",
    payload = undefined,
    options = [],
    disabled = false,
    submitting = false,
    submittingLabel = "",
    dangerOptionId = "reject",
    defaultOptionId = "",
    waitingLabel = "",
    copy,
    moreLinesLabel = "{count} more lines",
    onResolve
  }: {
    title: string;
    cardId?: string;
    subtitle?: string;
    reasonLabel: string;
    command: string;
    reason?: string;
    payload?: { path?: string; diff?: string; parameters?: Record<string, unknown> };
    options?: Array<{ id: string; label: string }>;
    disabled?: boolean;
    submitting?: boolean;
    submittingLabel?: string;
    dangerOptionId?: string;
    defaultOptionId?: string;
    waitingLabel?: string;
    copy: Translation;
    moreLinesLabel?: string;
    onResolve: (id: string) => void;
  } = $props();

  const mountedAt = Date.now();

  let surface = $derived(
    approvalToA2uiSurface({
      cardId,
      title,
      subtitle,
      reasonLabel,
      command,
      reason,
      payload,
      options,
      disabled,
      submitting,
      submittingLabel,
      dangerOptionId,
      defaultOptionId,
      waitingSince: waitingLabel ? mountedAt : undefined,
      waitingLabel,
      moreLinesLabel
    })
  );

  function handleAction(action: A2uiSurfaceAction): void {
    if (action.kind === "command" && action.command === "resolve_approval") {
      const optionId = typeof action.payload?.optionId === "string" ? action.payload.optionId : "";
      if (optionId && !disabled && !submitting) onResolve(optionId);
    }
  }

  let ctx = $derived({
    copy,
    onAction: handleAction
  });
</script>

<div class="a2ui-workflow-shell">
  <A2uiSurface {surface} {ctx} />
</div>
