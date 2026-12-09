<script lang="ts">
  import type { A2uiKeyValueNode } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiKeyValueNode } = $props();
</script>

<dl class="a2ui-kv">
  {#each node.items as item, index (index)}
    <div class="a2ui-kv-row">
      <dt class="a2ui-kv-label">{item.label}</dt>
      <dd
        class="a2ui-kv-value"
        class:mono={item.mono === true}
        data-tone={item.tone ?? "neutral"}
      >
        {item.value}
      </dd>
    </div>
  {/each}
</dl>
