<script lang="ts">
  import { mimeFromFilename } from "@molibot/shared/filePreview";

  let { file, thumbnail = false, errorLabel }: { file: File; thumbnail?: boolean; errorLabel?: string } = $props();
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
  <img class:pending-image-thumbnail={thumbnail} src={url} alt={thumbnail ? "" : file.name} title={thumbnail ? undefined : file.name} decoding="async" onerror={() => (failed = true)} />
{:else if failed && errorLabel}
  <p role="alert">{errorLabel}</p>
{:else if failed && !thumbnail}
  <div class="attachment-chip" data-kind="image">
    <span class="attachment-icon" data-kind="image" aria-hidden="true"></span>
    <span class="attachment-name" title={file.name}>{file.name}</span>
  </div>
{/if}
