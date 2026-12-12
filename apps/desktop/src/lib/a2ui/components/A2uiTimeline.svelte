<script lang="ts">
  import AlertCircle from "reicon-svelte/icons/AlertCircle";
  import Check from "reicon-svelte/icons/Check";
  import type { A2uiTimelineNode } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiTimelineNode } = $props();
</script>

<ol class="a2ui-timeline" class:is-numbered={node.numbered}>
  {#each node.items as item, index (index)}
    {@const status = item.status ?? "pending"}
    <li class="a2ui-timeline-item" data-status={status}>
      <span class="a2ui-timeline-marker" aria-hidden="true">
        {#if status === "done"}
          <Check size={13} />
        {:else if status === "error"}
          <AlertCircle size={13} />
        {:else if node.numbered}
          <span class="a2ui-timeline-num tnum">{index + 1}</span>
        {:else}
          <span class="a2ui-timeline-dot"></span>
        {/if}
      </span>
      <div class="a2ui-timeline-body">
        <div class="a2ui-timeline-head">
          <span class="a2ui-timeline-title">{item.title}</span>
          {#if item.meta}
            <span class="a2ui-timeline-meta tnum">{item.meta}</span>
          {/if}
        </div>
        {#if item.detail}
          <p class="a2ui-timeline-detail">{item.detail}</p>
        {/if}
      </div>
    </li>
  {/each}
</ol>
