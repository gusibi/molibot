<script lang="ts">
  import Files from "reicon-svelte/icons/Files";
  import FileText from "reicon-svelte/icons/FileText";
  import SquareArrowUp from "reicon-svelte/icons/SquareArrowUp";
  import TurnFilesCard from "../../chat/TurnFilesCard.svelte";
  import type { TurnFileItem } from "../../chat/turnFiles";
  import type { A2uiFileListItem, A2uiFileListNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let {
    node,
    ctx
  }: {
    node: A2uiFileListNode;
    ctx: A2uiRenderContext;
  } = $props();

  let resolvedFiles = $derived.by((): Array<{ item: A2uiFileListItem; turnFile: TurnFileItem }> =>
    node.files.map((item) => {
      const original = ctx.turnFilesByKey?.get(item.key);
      const turnFile: TurnFileItem = original ?? {
        key: item.key,
        path: item.path,
        name: item.name,
        action: item.action,
        source: item.source,
        ...(item.fileId ? { fileId: item.fileId } : {})
      };
      return { item, turnFile };
    })
  );

  let allTurnFiles = $derived(resolvedFiles.map((entry) => entry.turnFile));
  let recordedTurnFiles = $derived(node.files.every((item) => ctx.turnFilesByKey?.has(item.key)));

  function openAll(): void {
    if (ctx.onOpenTurnFiles && allTurnFiles.length > 0) {
      ctx.onOpenTurnFiles(allTurnFiles);
    }
  }

  function openItem(entry: { item: A2uiFileListItem; turnFile: TurnFileItem }): void {
    if (ctx.onOpenTurnFiles) {
      ctx.onOpenTurnFiles(allTurnFiles, entry.turnFile.key);
      return;
    }
    if (entry.item.url && ctx.onAction) {
      ctx.onAction({ kind: "open_url", url: entry.item.url, label: entry.item.name });
    }
  }
</script>

{#if resolvedFiles.length > 0 && recordedTurnFiles && ctx.onOpenTurnFiles && !node.title && !node.subtitle}
  <TurnFilesCard files={allTurnFiles} copy={ctx.copy} onOpen={ctx.onOpenTurnFiles} />
{:else if resolvedFiles.length > 0}
  <section class="a2ui-filelist" aria-label={node.title || ctx.copy.turnFilesTitle}>
    {#if node.title || node.subtitle || resolvedFiles.length > 1}
      <div class="a2ui-filelist-head">
        <div class="a2ui-filelist-head-main">
          <span class="a2ui-filelist-title">
            <Files size={14} aria-hidden="true" />
            <span>{node.title || ctx.copy.turnFilesTitle}</span>
          </span>
          <span class="a2ui-filelist-count tnum">
            {ctx.copy.turnFilesCount.replace("{count}", String(resolvedFiles.length))}
          </span>
        </div>
        {#if ctx.onOpenTurnFiles && resolvedFiles.length > 1}
          <button type="button" class="a2ui-filelist-review" onclick={openAll}>
            <span>{ctx.copy.turnFilesReview}</span>
            <SquareArrowUp size={12} aria-hidden="true" />
          </button>
        {/if}
      </div>
      {#if node.subtitle}
        <p class="a2ui-filelist-subtitle">{node.subtitle}</p>
      {/if}
    {/if}

    <ul class="a2ui-filelist-rows" role="list">
      {#each resolvedFiles as entry (entry.item.key)}
        {@const clickable = Boolean(ctx.onOpenTurnFiles || (entry.item.url && ctx.onAction))}
        <li>
          <button
            type="button"
            class="a2ui-filelist-row"
            disabled={!clickable}
            onclick={() => openItem(entry)}
          >
            <span class="a2ui-filelist-icon" aria-hidden="true">
              <FileText size={14} />
            </span>
            <span class="a2ui-filelist-info">
              <span class="a2ui-filelist-name" title={entry.item.name}>{entry.item.name}</span>
              {#if entry.item.path && entry.item.path !== entry.item.name}
                <span class="a2ui-filelist-path" title={entry.item.path}>{entry.item.path}</span>
              {/if}
            </span>
            {#if entry.item.size}
              <span class="a2ui-filelist-size tnum">{entry.item.size}</span>
            {/if}
            <span class="a2ui-filelist-action" data-action={entry.item.action}>
              {entry.item.action === "created" ? ctx.copy.turnFileCreated : ctx.copy.turnFileModified}
            </span>
          </button>
        </li>
      {/each}
    </ul>
  </section>
{/if}
