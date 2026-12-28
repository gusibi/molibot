<script lang="ts">
  import Check from "reicon-svelte/icons/Check";
  import ChevronDown from "reicon-svelte/icons/ChevronDown";
  import ChevronUp from "reicon-svelte/icons/ChevronUp";
  import Copy from "reicon-svelte/icons/Copy";
  import Headphones from "reicon-svelte/icons/Headphones";
  import AudioPlayer from "../../components/AudioPlayer.svelte";
  import { fetchDesktopAudioBlob } from "../../api";
  import { saveBlobAsFile } from "../../saveFile";
  import type { A2uiAudioCardNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let {
    node,
    ctx
  }: {
    node: A2uiAudioCardNode;
    ctx: A2uiRenderContext;
  } = $props();

  let transcriptOpen = $state(false);
  let copied = $state(false);

  let isCjk = $derived(
    /[\u4e00-\u9fff]/.test(`${node.title ?? ""}${node.subtitle ?? ""}${node.transcript ?? ""}`)
  );

  let downloadHandler = $derived.by(() => {
    if (ctx.onDownloadAudio) return ctx.onDownloadAudio;
    if (node.downloadable === false) return undefined;
    return () => {
      void (async () => {
        try {
          const blob = await fetchDesktopAudioBlob(node.src);
          if (!blob) return;
          await saveBlobAsFile(blob, node.title || "audio");
        } catch {
          // A failed download leaves the player untouched; no partial file is saved.
        }
      })();
    };
  });

  async function copyTranscript(): Promise<void> {
    if (!node.transcript) return;
    try {
      await navigator.clipboard.writeText(node.transcript);
      copied = true;
      setTimeout(() => {
        copied = false;
      }, 1500);
    } catch {
      // Clipboard unavailable
    }
  }
</script>

<div class="a2ui-audio">
  <div class="a2ui-audio-head">
    <div class="a2ui-audio-icon" aria-hidden="true">
      <Headphones size={16} />
    </div>
    <div class="a2ui-audio-meta">
      <div class="a2ui-audio-title-row">
        <span class="a2ui-audio-title" title={node.title || ""}>{node.title || (isCjk ? "语音消息" : "Audio")}</span>
        {#if node.badge}
          <span class="a2ui-audio-badge">{node.badge}</span>
        {/if}
        {#if node.duration}
          <span class="a2ui-audio-duration tnum">{node.duration}</span>
        {/if}
      </div>
      {#if node.subtitle}
        <div class="a2ui-audio-subtitle">{node.subtitle}</div>
      {/if}
    </div>
  </div>

  <div class="a2ui-audio-player-shell">
    <AudioPlayer
      src={node.src}
      title={node.title ?? ""}
      labels={ctx.copy}
      onDownload={downloadHandler}
    />
  </div>

  {#if node.tags?.length}
    <div class="a2ui-audio-tags">
      {#each node.tags as tag (tag)}
        <span class="a2ui-audio-tag">{tag}</span>
      {/each}
    </div>
  {/if}

  {#if node.transcript}
    <div class="a2ui-audio-transcript">
      <div class="a2ui-audio-transcript-bar">
        <button
          type="button"
          class="a2ui-audio-transcript-toggle"
          aria-expanded={transcriptOpen}
          onclick={() => (transcriptOpen = !transcriptOpen)}
        >
          {#if transcriptOpen}
            <ChevronUp size={13} aria-hidden="true" />
          {:else}
            <ChevronDown size={13} aria-hidden="true" />
          {/if}
          <span>{isCjk ? "语音转写" : "Transcript"}</span>
        </button>
        {#if transcriptOpen}
          <button type="button" class="a2ui-audio-transcript-copy" onclick={() => void copyTranscript()}>
            {#if copied}
              <Check size={12} aria-hidden="true" />
              <span>{isCjk ? "已复制" : "Copied"}</span>
            {:else}
              <Copy size={12} aria-hidden="true" />
              <span>{isCjk ? "复制" : "Copy"}</span>
            {/if}
          </button>
        {/if}
      </div>
      {#if transcriptOpen}
        <p class="a2ui-audio-transcript-body">{node.transcript}</p>
      {/if}
    </div>
  {/if}
</div>
