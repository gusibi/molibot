<script lang="ts">
  import type { Translation } from "../i18n";
  import { markdownBody } from "../markdownInteractions";
  import { createStreamingRenderer } from "./streamingMarkdown";

  export let source: string;
  export let copy: Translation;
  export let className = "message-bubble markdown-body";
  export let resolveImage: ((href: string) => string | undefined) | undefined = undefined;
  const renderer = createStreamingRenderer();
  $: blocks = renderer.derive(source, { copyCode: copy.copyCode, wrapLinesLabel: copy.wrapLines, openTableLabel: copy.markdownOpenTable, resolveImage });
</script>

<div class={className} use:markdownBody={copy}>
  {#each blocks as block, index (index)}
    <div class="md-stream-block">{@html block.html}</div>
  {/each}
</div>
