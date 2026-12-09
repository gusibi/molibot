<script lang="ts">
  import TurnFilesCard from "../../chat/TurnFilesCard.svelte";
  import type { TurnFileItem } from "../../chat/turnFiles";
  import type { A2uiFileListNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let {
    node,
    ctx
  }: {
    node: A2uiFileListNode;
    ctx: A2uiRenderContext;
  } = $props();

  let resolvedFiles = $derived.by((): TurnFileItem[] =>
    node.files.map((item) => {
      const original = ctx.turnFilesByKey?.get(item.key);
      if (original) return original;
      return {
        key: item.key,
        path: item.path,
        name: item.name,
        action: item.action,
        source: item.source,
        ...(item.fileId ? { fileId: item.fileId } : {})
      };
    })
  );
</script>

{#if resolvedFiles.length > 0 && ctx.onOpenTurnFiles}
  <TurnFilesCard
    files={resolvedFiles}
    copy={ctx.copy}
    onOpen={ctx.onOpenTurnFiles}
  />
{/if}
