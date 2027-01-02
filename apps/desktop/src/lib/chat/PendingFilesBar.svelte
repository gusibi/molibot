<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { classifyFilePreview, isTextPreviewKind } from "@molibot/shared/filePreview";
  import AudioPlayer from "../components/AudioPlayer.svelte";
  import type { Translation } from "../i18n";
  import { formatSize } from "../projects/fileIcons";
  import ComposerAttachmentPreview from "./ComposerAttachmentPreview.svelte";
  import LocalImagePreview from "./LocalImagePreview.svelte";
  import { inferAttachmentKind, textFromPastedAttachment } from "./composerAttachments";

  export let files: File[] = [];
  export let copy: Translation;
  export let showDetails = false;
  export let requestBodyLimitBytes: number | null | undefined = undefined;
  export let disabled = false;
  export let inferKind: (file: File) => "image" | "audio" | "video" | "file";
  export let onRemove: (index: number) => void;
  export let onRestoreText: (index: number) => void;

  let preview: { file: File; kind: "text" | "image"; trigger: HTMLButtonElement } | null = null;
  $: if (preview && !files.includes(preview.file)) preview = null;
  const audioTracked = new Map<File, string>();
  let audioUrls = new Map<File, string>();
  $: audioUrls = computeAudioUrls(files);
  function computeAudioUrls(files: File[]): Map<File, string> {
    const present = new Set(files);
    for (const [file, url] of audioTracked) {
      if (!present.has(file)) {
        URL.revokeObjectURL(url);
        audioTracked.delete(file);
      }
    }
    for (const file of files) {
      if (!audioTracked.has(file) && inferAttachmentKind(file) === "audio") {
        audioTracked.set(file, URL.createObjectURL(file));
      }
    }
    return new Map(audioTracked);
  }
  onDestroy(() => {
    for (const url of audioTracked.values()) URL.revokeObjectURL(url);
    audioTracked.clear();
  });
  $: totalSize = files.reduce((total, file) => total + file.size, 0);
  $: exceedsRequestLimit = typeof requestBodyLimitBytes === "number" && totalSize >= requestBodyLimitBytes;
  $: limitLabel = typeof requestBodyLimitBytes === "number"
    ? (exceedsRequestLimit ? copy.draftAttachmentsTooLarge : copy.draftAttachmentsLimit)
        .replace("{limit}", formatSize(requestBodyLimitBytes))
    : requestBodyLimitBytes === null ? copy.draftAttachmentsUnlimited : copy.draftAttachmentsLimitUnknown;

  function previewKind(file: File, mediaType: string): "image" | "text" | null {
    if (mediaType === "image") return "image";
    const kind = classifyFilePreview({ name: file.name, mimeType: file.type, mediaType });
    return isTextPreviewKind(kind) || (kind === "binary" && file.type.startsWith("text/")) ? "text" : null;
  }

  async function closePreview(): Promise<void> {
    const trigger = preview?.trigger;
    preview = null;
    await tick();
    if (trigger?.isConnected) trigger.focus();
  }
</script>

{#if files.length > 0}
  <div class="pending-files">
    {#each files as file, index (index)}
      {@const kind = inferKind(file)}
      {@const viewKind = showDetails ? previewKind(file, kind) : null}
      <span class="pending-chip" data-kind={kind}>
        {#if viewKind}
          <button type="button" class="pending-preview-trigger" aria-label={`${copy.preview}: ${file.name}`} title={`${copy.preview}: ${file.name}`} onclick={(event) => (preview = { file, kind: viewKind, trigger: event.currentTarget })}>
            {#if kind === "image"}<LocalImagePreview {file} thumbnail />{/if}
            <span class="pending-file-label"><span class="pending-name" title={file.name}>{file.name}</span><small>{formatSize(file.size)}</small></span>
          </button>
        {:else}
          {#if kind === "image"}<LocalImagePreview {file} thumbnail />{/if}
          <span class="pending-file-label"><span class="pending-name" title={file.name}>{file.name}</span>{#if showDetails}<small>{formatSize(file.size)}</small>{/if}</span>
        {/if}
        {#if audioUrls.get(file)}
          {@const url = audioUrls.get(file)!}
          <AudioPlayer src={url} />
        {/if}
        {#if textFromPastedAttachment(file) !== undefined}
          <button class="pending-text-restore" type="button" {disabled} onclick={() => onRestoreText(index)}>{copy.restorePastedText}</button>
        {/if}
        <button class="pending-file-remove" type="button" aria-label={`${copy.removeFile}: ${file.name}`} title={`${copy.removeFile}: ${file.name}`} {disabled} onclick={() => onRemove(index)}>×</button>
      </span>
    {/each}
  </div>
  {#if showDetails}
    <p class="pending-upload-info" class:over-limit={exceedsRequestLimit} role="status">
      {copy.draftAttachmentsTotal.replace("{size}", formatSize(totalSize))} · {limitLabel}
    </p>
  {/if}
  {#if preview}
    <ComposerAttachmentPreview file={preview.file} kind={preview.kind} {copy} onClose={closePreview} />
  {/if}
{/if}
