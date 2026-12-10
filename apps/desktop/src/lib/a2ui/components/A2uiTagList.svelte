<script lang="ts">
  import type { A2uiTagListNode } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiTagListNode } = $props();
</script>

<div class="a2ui-tag-list">
  {#each node.items as item, idx (item.label + idx)}
    <span class="a2ui-tag" data-tone={item.tone ?? "neutral"}>{item.label}</span>
  {/each}
</div>
