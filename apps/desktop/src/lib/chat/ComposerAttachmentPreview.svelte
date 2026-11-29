<script lang="ts">
  import X from "reicon-svelte/icons/X";
  import Dialog from "../components/ui/Dialog.svelte";
  import type { Translation } from "../i18n";
  import { formatSize } from "../projects/fileIcons";
  import LocalImagePreview from "./LocalImagePreview.svelte";

  let { file, kind, copy, onClose }: {
    file: File;
    kind: "image" | "text";
    copy: Translation;
    onClose: () => void;
  } = $props();
  const titleId = $props.id();
  const TEXT_PREVIEW_BYTES = 256 * 1024;
  const text = $derived(kind === "text" ? file.slice(0, TEXT_PREVIEW_BYTES).text() : null);
</script>

<Dialog open contentClass="draft-attachment-dialog" labelledBy={titleId} onOpenChange={(open) => { if (!open) onClose(); }}>
  <header class="draft-attachment-heading">
    <div><h2 id={titleId}>{file.name}</h2><small>{formatSize(file.size)}</small></div>
    <button type="button" class="icon-button" aria-label={copy.closePreview} title={copy.closePreview} onclick={onClose}><X size={16} aria-hidden="true" /></button>
  </header>
  <div class="draft-attachment-content">
    {#if kind === "image"}
      <LocalImagePreview {file} errorLabel={copy.draftAttachmentPreviewFailed} />
    {:else if text}
      {#await text}
        <p role="status">{copy.loading}</p>
      {:then content}
        {#if file.size > TEXT_PREVIEW_BYTES}<p>{copy.draftAttachmentPreviewPartial.replace("{size}", formatSize(TEXT_PREVIEW_BYTES))}</p>{/if}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard access to the scrollable text.) -->
        <pre tabindex="0" aria-label={file.name}>{content}</pre>
      {:catch}
        <p role="alert">{copy.draftAttachmentPreviewFailed}</p>
      {/await}
    {/if}
  </div>
</Dialog>

<style>
  :global(.draft-attachment-dialog) {
    width: min(720px, calc(100vw - 32px));
    max-height: calc(100dvh - 32px);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .draft-attachment-heading { display: flex; justify-content: space-between; align-items: start; gap: 12px; }
  .draft-attachment-heading > div { min-width: 0; }
  h2 { margin: 0; font-size: var(--fs-section); line-height: var(--lh-section); overflow-wrap: anywhere; }
  small { color: var(--label-secondary); }
  .draft-attachment-content { min-height: 0; overflow: auto; overscroll-behavior: contain; }
  .draft-attachment-content :global(img) { display: block; max-width: 100%; max-height: 68dvh; margin: auto; object-fit: contain; }
  pre {
    margin: 0;
    padding: 12px;
    border-radius: var(--radius-small);
    background: var(--fill);
    color: var(--label-primary);
    font: var(--fs-meta)/var(--lh-meta) var(--font-mono);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  p { margin: 0 0 8px; color: var(--label-secondary); }
</style>
