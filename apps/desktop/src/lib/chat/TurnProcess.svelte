<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { processPresentation } from "./processPresentation";
  import AngleDown from "reicon-svelte/icons/AngleDown";
  import type { Translation } from "../i18n";
  import type { TranscriptProcessBlock } from "./transcript";
  import { finalizeTranscriptActivities, transcriptProcessSummary } from "./transcript";
  import { formatTurnDuration } from "../presentation";
  import ProcessTimeline from "./ProcessTimeline.svelte";

  export let blocks: TranscriptProcessBlock[];
  export let copy: Translation;
  export let stateKey: string;
  export let identity: Snippet | undefined = undefined;
  export let live = false;
  export let responding = false;
  export let failed = false;
  /** The turn's own recorded execution time (excludes queueing before it started). */
  export let durationMs = 0;
  export let locale = "en";
  export let onOpenPath: ((path: string, mutates: boolean) => void) | null = null;
  export let endpoint = "";
  export let resolveImage: ((href: string) => string | undefined) | undefined = undefined;

  let opened = false;
  let now = Date.now();
  onMount(() => {
    if (!live) return;
    const timer = setInterval(() => { now = Date.now(); }, 1000);
    return () => clearInterval(timer);
  });
  $: presentation = processPresentation(blocks, copy);
  $: liveDuration = presentation.startedAt === undefined ? 0 : Math.max(0, now - presentation.startedAt);
  $: summary = transcriptProcessSummary(blocks);
  // The turn's own time first: the activity window only covers waits inside a
  // tool call, so a turn that just thought and answered had no duration at all.
  // The live turn keeps its running clock until the reply text starts.
  $: shownMs = live && !responding ? liveDuration : durationMs > 0 ? durationMs : summary.durationMs;
  $: durationLabel = formatTurnDuration(shownMs, locale);
  $: isFailed = failed;
  $: isThinkingPhase = live && !responding;
  $: displayBlocks = live
    ? blocks
    : blocks.map((block) => block.kind === "activities"
      ? { ...block, activities: finalizeTranscriptActivities(block.activities, failed ? "error" : "info") ?? [] }
      : block);
</script>

<details class="turn-process" bind:open={opened} data-state={live ? "live" : isFailed ? "error" : "complete"}>
  <summary class="turn-process-summary">
    {@render identity?.()}
    {#if isThinkingPhase}
      <span class="timeline-wave-node" aria-hidden="true">
        <span class="timeline-wave-bar"></span>
        <span class="timeline-wave-bar"></span>
        <span class="timeline-wave-bar"></span>
      </span>
    {/if}
    <span role={isThinkingPhase ? "status" : undefined}>{isThinkingPhase ? presentation.status : copy.viewProcess}</span>
    {#if summary.toolCount}<small>{copy.turnSummaryTools.replace("{count}", String(summary.toolCount))}</small>{/if}
    {#if summary.fileCount}<small>{copy.turnSummaryFiles.replace("{count}", String(summary.fileCount))}</small>{/if}
    {#if durationLabel}<small class="turn-process-duration">{durationLabel}</small>{/if}
    <AngleDown class="turn-process-caret" size={14} aria-hidden="true" />
  </summary>
  {#if opened}
    <div class="turn-process-body">
      {#if displayBlocks.length}
        <ProcessTimeline {resolveImage} blocks={displayBlocks} {copy} {stateKey} {live} {onOpenPath} {endpoint} />
      {/if}
    </div>
  {/if}
</details>
