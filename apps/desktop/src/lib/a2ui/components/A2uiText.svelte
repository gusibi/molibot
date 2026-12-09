<script lang="ts">
  import type { A2uiTextNode } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiTextNode } = $props();
</script>

<p class="a2ui-text" data-variant={node.variant ?? "body"}>{node.content}</p>
