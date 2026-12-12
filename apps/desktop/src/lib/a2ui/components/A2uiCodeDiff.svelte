<script lang="ts">
  import CodeFile from "reicon-svelte/icons/CodeFile";
  import { html as renderDiffHtml } from "diff2html";
  import type { A2uiCodeDiffNode } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiCodeDiffNode } = $props();

  let maxLines = $derived(node.maxLines ?? 80);
  let diffLines = $derived(node.diff.split(/\r?\n/));
  let previewDiff = $derived(diffLines.slice(0, maxLines).join("\n"));
  let diffHtml = $derived(
    previewDiff
      ? renderDiffHtml(previewDiff, {
          drawFileList: false,
          outputFormat: "line-by-line",
          matching: "lines",
          renderNothingWhenEmpty: false
        })
      : ""
  );
  let remaining = $derived(Math.max(0, diffLines.length - maxLines));
</script>

<div class="a2ui-code-diff">
  {#if node.path}
    <div class="a2ui-code-diff-path">
      <CodeFile size={12} aria-hidden="true" />
      <code>{node.path}</code>
    </div>
  {/if}
  {#if diffHtml}
    <div class="project-diff-preview a2ui-code-diff-view">{@html diffHtml}</div>
  {/if}
  {#if remaining > 0}
    <p class="a2ui-code-diff-truncated">
      {(node.truncatedLabel || "+{count} more lines").replace("{count}", String(remaining))}
    </p>
  {/if}
</div>
