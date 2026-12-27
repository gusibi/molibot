<script lang="ts">
  import Plane2 from "reicon-svelte/icons/Plane2";
  import Stop from "reicon-svelte/icons/Stop";
  import Expand from "reicon-svelte/icons/Expand";
  import ExitFullscreen from "reicon-svelte/icons/ExitFullscreen";
  import Upload from "reicon-svelte/icons/Upload";
  import { onDestroy, onMount, tick } from "svelte";
  import type { Translation } from "../i18n";
  import { segmentComposerValue } from "./composerSuggestions.svelte";
  import { clipboardImageFiles } from "./clipboardFiles";
  import { droppedFiles, isFileDrag } from "./composerDrop";
  import BeamRing from "./BeamRing.svelte";
  export let copy: Translation;
  export let value = "";
  export let sending = false;
  export let disabled = false;
  /** Files are unavailable even though the composer may still accept text (no session, model still loading, …). */
  export let filesDisabled = false;
  export let canSend = false;
  export let placeholder = "";
  export let onSend: () => void;
  export let onStop: (() => void) | undefined = undefined;
  export let onKeydown: (event: KeyboardEvent) => void;
  /** Both paste and drop hand files to the same sink; they are one operation. */
  export let onAddFiles: (files: File[]) => void;
  export let onPasteText: ((text: string) => boolean) | undefined = undefined;
  export let enhanceDraftEditor = false;
  export let editorKey = "";
  /** Reports the caret position so suggestion triggers work at any offset, not just index 0. */
  export let onCaretMove: ((caret: number) => void) | undefined = undefined;

  let textarea: HTMLTextAreaElement;
  let highlight: HTMLDivElement | null = null;
  let inputVisualScrollFrom: number | null = null;
  let pendingVisualSource: number | null = null;
  let flowFrame = 0;
  let expanded = false;
  let canExpand = false;
  let renderedEditorKey = editorKey;
  /** True between compositionstart/compositionend (CJK IME, voice insertion). */
  let composing = false;
  const FLOW_MS = 160;

  $: if (editorKey !== renderedEditorKey) {
    renderedEditorKey = editorKey;
    expanded = false;
  }
  $: if (!value && expanded) expanded = false;

  function toggleEditor(): void {
    cancelScrollFlow();
    expanded = !expanded;
    textarea.focus({ preventScroll: true });
  }

  /** Places the caret after a programmatic token replacement, keeping focus in the textarea. */
  export function setSelection(position: number): void {
    if (!textarea) return;
    textarea.focus();
    textarea.setSelectionRange(position, position);
    emitCaret();
  }

  function emitCaret(): void {
    if (textarea) onCaretMove?.(textarea.selectionStart ?? 0);
  }

  // Every recognized command/skill/miniapp token — at any offset, not just the
  // start — gets a colored pill rendered *behind* the (fully visible) textarea
  // text. Keeping the textarea opaque and on top preserves native caret
  // behaviour and CJK IME composition; the overlay only paints the tokens'
  // backgrounds, mirroring the textarea's font/padding/wrapping so the pills
  // stay aligned.
  $: segments = segmentComposerValue(value);
  $: hasInvocation = segments.some((segment) => segment.kind !== null);

  function syncScroll(): void {
    if (highlight && textarea) highlight.scrollTop = textarea.scrollTop;
  }

  function syncHeight(): void {
    if (!textarea) return;
    // The bounds live in CSS: the conversation starts at one line, a host may
    // ask for more (the Agent home keeps its two-line note).
    const style = getComputedStyle(textarea);
    const min = Number.parseFloat(style.minHeight) || 0;
    const max = Number.parseFloat(style.maxHeight) || Number.POSITIVE_INFINITY;
    textarea.style.height = "auto";
    const nextHeight = Math.min(max, Math.max(min, textarea.scrollHeight));
    textarea.style.height = `${nextHeight}px`;
    if (enhanceDraftEditor && !expanded) canExpand = textarea.scrollHeight > textarea.clientHeight;
  }

  function currentTranslateY(): number {
    const transform = getComputedStyle(textarea).transform;
    if (transform === "none") return 0;
    return new DOMMatrix(transform).m42;
  }

  function setFlowStyles(transform: string, transition: string): void {
    for (const node of [textarea, highlight]) {
      if (!node) continue;
      node.style.transform = transform;
      node.style.transition = transition;
    }
  }

  function cancelScrollFlow(): void {
    if (flowFrame) cancelAnimationFrame(flowFrame);
    flowFrame = 0;
    pendingVisualSource = null;
    const offset = currentTranslateY();
    setFlowStyles("", "");
    textarea.style.willChange = "";
    if (offset !== 0) textarea.scrollTop = Math.max(0, textarea.scrollTop - offset);
    syncScroll();
  }

  function handleBeforeInput(): void {
    if (flowFrame) cancelAnimationFrame(flowFrame);
    flowFrame = 0;
    inputVisualScrollFrom = pendingVisualSource ?? textarea.scrollTop - currentTranslateY();
    pendingVisualSource = null;
  }

  function handleInput(event: Event): void {
    syncHeight();
    emitCaret();
    // Never transform the textarea while an IME owns the text: moving /
    // re-laying-out the field mid-composition can leave the IME stuck in its
    // composing/recognizing state (third-party voice IMEs replace text
    // wholesale and need the field to stay stable until they commit).
    const imeActive = composing || (event as InputEvent).isComposing === true;
    const source = imeActive ? null : inputVisualScrollFrom;
    inputVisualScrollFrom = null;
    if (
      source === null ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.performance === "low"
    ) {
      setFlowStyles("", "");
      textarea.style.willChange = "";
      syncScroll();
      return;
    }

    const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight);
    pendingVisualSource = source;
    setFlowStyles(`translateY(${lineHeight}px)`, "none");
    textarea.style.willChange = "transform";
    flowFrame = requestAnimationFrame(() => {
      flowFrame = 0;
      pendingVisualSource = null;
      const settledTarget = textarea.scrollTop;
      const offset = settledTarget - source;
      if (Math.abs(offset) < 1) {
        setFlowStyles("", "");
        textarea.style.willChange = "";
        return;
      }
      setFlowStyles(`translateY(${offset}px)`, "none");
      void textarea.offsetHeight;
      setFlowStyles("translateY(0px)", `transform ${FLOW_MS}ms var(--ease-standard)`);
      syncScroll();
    });
    syncScroll();
  }

  function handleTransitionEnd(event: TransitionEvent): void {
    if (event.propertyName !== "transform") return;
    setFlowStyles("", "");
    textarea.style.willChange = "";
  }

  function handlePaste(event: ClipboardEvent): void {
    if (sending || disabled) return;
    const files = clipboardImageFiles(event.clipboardData?.items ?? []);
    if (files.length > 0) {
      event.preventDefault();
      onAddFiles(files);
    } else if (onPasteText?.(event.clipboardData?.getData("text/plain") ?? "")) {
      event.preventDefault();
    }
  }

  // Drop target. `dragenter`/`dragleave` fire for every child the pointer
  // crosses, so a depth counter keeps the overlay up until the drag really
  // leaves the card instead of flickering as it moves over the textarea.
  let dragDepth = 0;
  let dragActive = false;
  $: dropBlocked = sending || disabled || filesDisabled;
  $: if (dropBlocked) resetDrag();

  function resetDrag(): void {
    dragDepth = 0;
    dragActive = false;
  }

  function acceptsFileDrag(event: DragEvent): boolean {
    return !dropBlocked && isFileDrag(event.dataTransfer);
  }

  function handleDragEnter(event: DragEvent): void {
    if (!acceptsFileDrag(event)) return;
    event.preventDefault();
    dragDepth += 1;
    dragActive = true;
  }

  function handleDragOver(event: DragEvent): void {
    if (!acceptsFileDrag(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    dragActive = true;
  }

  function handleDragLeave(): void {
    if (!dragActive) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dragActive = false;
  }

  function handleDrop(event: DragEvent): void {
    if (!isFileDrag(event.dataTransfer)) return;
    // Always stop the webview's default, even while blocked: WebKit/Safari
    // would otherwise navigate away and replace the app with the dropped file.
    event.preventDefault();
    resetDrag();
    if (dropBlocked) return;
    const files = droppedFiles(event.dataTransfer);
    if (files.length > 0) onAddFiles(files);
  }

  /** A file input accepts OS drops natively; the window guard must not eat them. */
  function isNativeFileDropTarget(event: DragEvent): boolean {
    const target = event.target;
    return target instanceof Element && target.closest('input[type="file"]') !== null;
  }

  /** A file released anywhere outside the composer must not navigate the webview. */
  function handleWindowDragOver(event: DragEvent): void {
    if (isFileDrag(event.dataTransfer) && !isNativeFileDropTarget(event)) event.preventDefault();
  }

  function handleWindowDrop(event: DragEvent): void {
    if (!isFileDrag(event.dataTransfer) || isNativeFileDropTarget(event)) return;
    event.preventDefault();
    resetDrag();
  }

  $: value, editorKey, expanded, tick().then(() => {
    syncHeight();
    syncScroll();
  });

  onMount(() => {
    if (!enhanceDraftEditor) return;
    let lastWidth = 0;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width === lastWidth) return;
      lastWidth = width;
      syncHeight();
    });
    observer.observe(textarea);
    return () => observer.disconnect();
  });

  onDestroy(cancelScrollFlow);
</script>

<svelte:window onresize={syncHeight} ondragover={handleWindowDragOver} ondrop={handleWindowDrop} />

<div
  class="composer"
  role="group"
  class:editor-expanded={expanded}
  class:drag-over={dragActive}
  ondragenter={handleDragEnter}
  ondragover={handleDragOver}
  ondragleave={handleDragLeave}
  ondrop={handleDrop}
>
  {#if dragActive}
    <div class="composer-drop-overlay" aria-hidden="true">
      <Upload size={20} />
      <span>{copy.dropFilesHint}</span>
    </div>
  {/if}
  <slot name="status" />
  <slot name="context" />
  <slot />
  <div class="composer-input">
    {#if hasInvocation}
      <div class="composer-highlight" bind:this={highlight} aria-hidden="true">{#each segments as segment}{#if segment.kind}<span class="composer-token" data-kind={segment.kind}>{segment.text}</span>{:else}{segment.text}{/if}{/each}</div>
    {/if}
    <textarea
      data-testid="chat-composer"
      bind:this={textarea}
      bind:value
      rows="1"
      {placeholder}
      {disabled}
      onkeydown={onKeydown}
      onpaste={handlePaste}
      oncompositionstart={() => (composing = true)}
      oncompositionend={() => {
        composing = false;
        syncHeight();
        emitCaret();
      }}
      onbeforeinput={handleBeforeInput}
      oninput={handleInput}
      onkeyup={emitCaret}
      onpointerup={emitCaret}
      onfocus={emitCaret}
      onwheel={cancelScrollFlow}
      ontouchmove={cancelScrollFlow}
      ontransitionend={handleTransitionEnd}
      onscroll={syncScroll}
    ></textarea>
  </div>
  <div class="composer-bar">
    <slot name="tools"><div class="composer-tools"></div></slot>
    <slot name="selectors"><div class="composer-selectors"></div></slot>
    <slot name="action" />
    {#if enhanceDraftEditor && (canExpand || expanded)}
      {@const label = expanded ? copy.collapseDraftEditor : copy.expandDraftEditor}
      <button type="button" class="composer-tool" aria-expanded={expanded} aria-label={label} title={label} onclick={toggleEditor}>
        {#if expanded}<ExitFullscreen size={16} aria-hidden="true" />{:else}<Expand size={16} aria-hidden="true" />{/if}
      </button>
    {/if}
    {#if sending && onStop}
      <button class="send-button beam" type="button" aria-label={copy.stop} title={copy.stop} onclick={onStop}><BeamRing /><Stop size={16} aria-hidden="true" /></button>
    {:else}
      <button class="send-button" type="button" aria-label={copy.send} title={copy.send} disabled={!canSend || disabled} onclick={onSend}><Plane2 size={16} aria-hidden="true" /></button>
    {/if}
  </div>
</div>
