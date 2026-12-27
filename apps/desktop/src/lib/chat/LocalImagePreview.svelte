<script lang="ts">
  import { mimeFromFilename } from "@molibot/shared/filePreview";

  let { file, thumbnail = false, errorLabel, onOpen, openLabel }: {
    file: File;
    thumbnail?: boolean;
    errorLabel?: string;
    /** When present the preview renders as a button that opens this URL. */
    onOpen?: (url: string) => void;
    openLabel?: string;
  } = $props();
  let url = $state("");
  let failed = $state(false);

  $effect(() => {
    const mime = mimeFromFilename(file.name);
    const image = (!file.type || file.type === "application/octet-stream") && mime
      ? file.slice(0, file.size, mime)
      : file;
    const previewUrl = URL.createObjectURL(image);
    url = previewUrl;
    failed = false;
    return () => URL.revokeObjectURL(previewUrl);
  });
</script>

{#if url && !failed}
  {#if onOpen}
    <button type="button" aria-label={openLabel ?? file.name} title={file.name} onclick={() => onOpen(url)}><img class:pending-image-thumbnail={thumbnail} src={url} alt={thumbnail ? "" : file.name} decoding="async" onerror={() => (failed = true)} /></button>
  {:else}
    <img class:pending-image-thumbnail={thumbnail} src={url} alt={thumbnail ? "" : file.name} title={thumbnail ? undefined : file.name} decoding="async" onerror={() => (failed = true)} />
  {/if}
{:else if failed && errorLabel}
  <p role="alert">{errorLabel}</p>
{:else if failed && !thumbnail}
  <div class="attachment-chip" data-kind="image">
    <span class="attachment-icon" data-kind="image" aria-hidden="true"></span>
    <span class="attachment-name" title={file.name}>{file.name}</span>
  </div>
{/if}
