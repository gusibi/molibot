<script lang="ts">
  import Paperclip from "reicon-svelte/icons/Paperclip";
  import Microphone from "reicon-svelte/icons/Microphone";
  import TriangleWarning from "reicon-svelte/icons/TriangleWarning";
  import X from "reicon-svelte/icons/X";
  import { onDestroy, tick } from "svelte";
  import {
    DESKTOP_THINKING_LEVELS,
    type DesktopModelOption,
    type DesktopSessionUsageSummary,
    type DesktopThinkingLevel,
    type DesktopThinkingSelection
  } from "@molibot/desktop-contract";
  import type { Translation } from "../i18n";
  import type { Locale } from "../i18n";
  import { searchDesktopProjectFiles, type DesktopProjectSearchNameHit } from "../api";
  import type { DesktopActivityEntry } from "../api";
  import { formatProjectFileReference } from "@molibot/shared/projectFileReference";
  import type { ComposerMenuItem } from "./composerSuggestionCatalog";
  import { composerSuggestionsStore, ensureComposerSuggestions } from "./composerSuggestions.svelte";
  import type { ComposerContextUsage } from "../presentation";
  import { deriveSessionUsageView, formatContextTokens } from "../presentation";
  import ChatComposerShell from "./ChatComposerShell.svelte";
  import { makePastedTextAttachment, textFromPastedAttachment } from "./composerAttachments";
  import { createComposerRecorder } from "./composerRecorder";
  import { shouldSubmitComposer } from "./composerInput";
  import { compressImageFiles, isCompressibleImage } from "./imageCompression";
  import ComposerContextMenu from "./ComposerContextMenu.svelte";
  import ComposerModelMenu from "./ComposerModelMenu.svelte";
  import ComposerPermissionMenu from "./ComposerPermissionMenu.svelte";
  import PendingFilesBar from "./PendingFilesBar.svelte";
  import QueuedMessagesBar from "./QueuedMessagesBar.svelte";
  import RecordingBar from "./RecordingBar.svelte";
  import RunStatusBar from "./RunStatusBar.svelte";
  import SlashSuggestionMenu from "./SlashSuggestionMenu.svelte";

  export let copy: Translation;
  export let locale: Locale = "en";
  export let value = "";
  export let endpoint = "";
  export let projectId = "";
  export let mentionSuggestions: ComposerMenuItem[] = [];
  export let sending = false;
  export let disabled = false;
  export let canSend = false;
  export let placeholder = "";
  export let modelReady = true;
  export let modelOptions: DesktopModelOption[] = [];
  export let activeModelKey = "";
  export let activeModelLabel = "";
  export let activeModelTitle = "";
  export let changingModel = false;
  export let thinkingLevel: DesktopThinkingSelection = "medium";
  export let thinkingLevelOptions: readonly DesktopThinkingLevel[] = DESKTOP_THINKING_LEVELS;
  export let thinkingLevelLabel = "";
  export let autoAvailable = false;
  export let error = "";
  export let queuedMessages: string[] = [];
  export let pendingFiles: File[] = [];
  export let attachLongPastes = false;
  export let enhanceDraftEditor = false;
  export let editorKey = "";
  export let requestBodyLimitBytes: number | null | undefined = undefined;
  /**
   * Live turn signals for the pinned status row inside the card. Hosts that
   * only know "a run is in flight" may leave the text empty; the row still
   * shows the phase, elapsed time and the reassurance copy.
   */
  export let streamingText = "";
  export let streamingThinking = "";
  export let activities: DesktopActivityEntry[] = [];
  export let activity = "";
  export let showSettingsAction = false;
  /** Surface switches: hosts hide optional controls without forking the composer. */
  export let showFileTool = true;
  export let showRecordingTool = true;
  export let showModelMenu = true;
  export let showPermissionSelector = true;
  export let fileToolDisabled = false;
  export let recordingToolDisabled = false;
  export let inferAttachmentKind: (file: File) => "image" | "audio" | "video" | "file";
  export let onSend: () => void;
  export let onStop: () => void;
  export let onKeydown: (event: KeyboardEvent) => void;
  /** Both paste and drop hand files to the same sink; they are one operation. */
  export let onAddFiles: (files: File[]) => void;
  export let onRemoveQueued: (index: number) => void;
  /** Optional: inject a queued message into the running turn (steer). */
  export let onSteerQueued: ((index: number) => void) | null = null;
  export let onRemoveFile: (index: number) => void;
  export let onDismissError: () => void;
  export let onOpenSettings: () => void;
  export let onChangeModel: (value: string) => void;
  export let onChangeThinking: (value: DesktopThinkingSelection) => void;
  /**
   * Derived context-usage panel data from the host transcript; null renders
   * the panel's empty state ("usage appears after the first reply").
   */
  export let contextUsage: ComposerContextUsage | null = null;
  /** Server-summed cumulative usage of the active session (panel's primary section). */
  export let sessionUsage: DesktopSessionUsageSummary | null = null;
  /** Rounds the conversation has had; 0 hides the count (drafts, rooms without a ledger). */
  export let turnCount = 0;
  /** Passed through to the composer menu; absent host = no permission page. */
  export let permissionMode: "plan" | "manual" | "accept_edits" | "auto" = "accept_edits";
  export let permissionModeOptions: readonly ("plan" | "manual" | "accept_edits" | "auto")[] = [];
  /** Where the effective mode comes from — rendered as "inherited from …" in the menu. */
  export let permissionModeSource: "session" | "project" | "instance" | "agent" | "global" = "global";
  export let onChangePermissionMode: ((value: "plan" | "manual" | "accept_edits" | "auto") => void) | undefined = undefined;
  let activeSuggestionIndex = 0;
  let suggestionsDismissed = false;
  let shell: ChatComposerShell;
  let fileInput: HTMLInputElement;
  /** Add operations in flight; each one still owns the attachments it accepted. */
  let preparingFiles = 0;
  let recording = false;
  let recordingSeconds = 0;
  let recordingError = "";
  let recordingBusy = false;
  const recorder = createComposerRecorder({
    unsupportedMessage: () => copy.recordingUnsupported,
    onState: (state) => {
      recording = state.recording;
      recordingSeconds = state.seconds;
      recordingBusy = state.busy;
    },
    onError: (message) => {
      recordingError = message;
    },
    onFiles: (files) => {
      void addFiles(files);
    }
  });

  function toggleRecording(): void {
    void recorder.toggle();
  }

  function finishRecording(send: boolean): void {
    void recorder.finish(send);
  }

  onDestroy(() => recorder.dispose());

  /**
   * The single attachment entry point for pick, paste and drop. Large images
   * are downscaled here, before the chip exists, so the pending-size readout
   * (and the server's multipart limit) sees the bytes that will actually be
   * uploaded. A draft switch during a slow decode drops the result instead of
   * attaching it to the draft the user just opened.
   */
  async function addFiles(files: File[]): Promise<void> {
    const draftKey = editorKey;
    // Only announce work that will actually take a frame or more; a plain
    // document must not flash a "compressing" line.
    const compressing = files.some((file) => isCompressibleImage(file));
    if (compressing) preparingFiles += 1;
    try {
      const prepared = await compressImageFiles(files);
      if (editorKey !== draftKey) return;
      onAddFiles(prepared);
    } finally {
      if (compressing) preparingFiles -= 1;
    }
  }

  function pickFiles(): void {
    fileInput?.click();
  }

  function onFilesPicked(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const picked = Array.from(input.files ?? []).filter((file) => file.size > 0);
    input.value = "";
    if (picked.length > 0) void addFiles(picked);
  }

  function attachPastedText(text: string): boolean {
    const file = makePastedTextAttachment(text, pendingFiles);
    if (!file) return false;
    void addFiles([file]);
    return true;
  }

  function restorePastedText(index: number): void {
    const file = pendingFiles[index];
    if (!file) return;
    const text = textFromPastedAttachment(file);
    if (text === undefined) return;
    value = value ? `${value}\n\n${text}` : text;
    const end = value.length;
    onRemoveFile(index);
    void tick().then(() => shell?.setSelection(end));
  }
  let caret = 0;
  let fileHits: DesktopProjectSearchNameHit[] = [];
  let fileSearchGeneration = 0;
  let fileSearchTimer: ReturnType<typeof setTimeout> | null = null;

  /** Focuses the existing composer after a quick-start prompt fills its draft. */
  export function focusInput(): void {
    shell?.setSelection(value.length);
  }

  $: if (endpoint) void ensureComposerSuggestions(endpoint, projectId);
  // Two trigger characters, one menu, and both fire on the token the caret sits
  // in — at any offset, not only as the first character. `/` offers commands and
  // Skills, `@` offers installed Mini Apps plus (inside a Project) file
  // references. A bare `@` lists every app so the owner can pick one without
  // remembering its id — that is the whole point of the trigger. A token counts
  // only when it starts the message or follows whitespace, so "3/4" or an email
  // address never opens the menu.
  $: caretClamped = Math.min(caret, value.length);
  $: textBeforeCaret = value.slice(0, caretClamped);
  $: slashToken = textBeforeCaret.match(/(?:^|\s)(\/[^\s]*)$/)?.[1] ?? null;
  $: mentionToken = textBeforeCaret.match(/(?:^|\s)(@[^\s@]*)$/)?.[1] ?? null;
  $: suggestionQuery = slashToken?.slice(1).toLowerCase() ?? null;
  $: mentionQuery = slashToken === null ? (mentionToken?.slice(1).toLowerCase() ?? null) : null;
  $: activeToken = slashToken ?? (mentionQuery !== null ? mentionToken : null);
  $: activeTokenStart = activeToken ? caretClamped - activeToken.length : 0;
  $: suggestionKinds = suggestionQuery !== null ? ["command", "skill"] : mentionQuery !== null ? ["miniapp", "file"] : [];
  $: activeQuery = suggestionQuery ?? mentionQuery ?? "";
  $: scheduleFileSearch(mentionQuery, endpoint, projectId);
  $: fileSuggestions = mentionQuery !== null ? fileHits.map((hit): ComposerMenuItem => ({
    id: `file:${hit.path}`,
    kind: "file",
    label: `@${hit.name}`,
    insertText: `${formatProjectFileReference(hit.path)} `,
    description: hit.path,
    aliases: [],
    submitOnSelect: false
  })) : [];
  $: filteredSuggestions = (suggestionKinds.length === 0 || suggestionsDismissed ? [] : [
    ...(mentionQuery !== null ? mentionSuggestions.filter(item => !activeQuery || item.label.slice(1).toLowerCase().includes(activeQuery) || item.aliases.some(alias => alias.toLowerCase().includes(activeQuery))) : []),
    ...composerSuggestionsStore.items
      .filter((item) => suggestionKinds.includes(item.kind))
      .filter((item) => !activeQuery || item.label.slice(1).toLowerCase().includes(activeQuery) || item.aliases.some((alias) => alias.toLowerCase().includes(activeQuery))),
    ...fileSuggestions
  ]).slice(0, 12) as ComposerMenuItem[];
  $: if (activeSuggestionIndex >= filteredSuggestions.length) activeSuggestionIndex = 0;

  /**
   * The quiet ledger under the composer, read as one centred sentence: how many
   * rounds the conversation has had, what it has spent (tool calls included),
   * how much came from the prompt cache, and — beside the ring — how full the
   * current context window is. It is a reading line, not a control; the ring
   * still opens the detailed panel.
   */
  $: sessionView = deriveSessionUsageView(sessionUsage);
  $: shareLabel = sessionView?.hitRate == null
    ? ""
    : sessionView.hitRate > 0 && sessionView.hitRate < 0.001
      ? "<0.1%"
      : `${sessionView.hitRate >= 0.1 ? Math.round(sessionView.hitRate * 100) : Number((sessionView.hitRate * 100).toFixed(1))}%`;
  // The session ledger counts every token the conversation has spent; the
  // context figure next to the ring answers the other question — how much of
  // the model's window the next request still leaves free.
  $: contextLabel = contextUsage && contextUsage.usedTokens > 0
    ? contextUsage.contextWindow > 0
      ? copy.composerStatsContext
        .replace("{used}", formatContextTokens(contextUsage.usedTokens, locale))
        .replace("{window}", formatContextTokens(contextUsage.contextWindow, locale))
      : formatContextTokens(contextUsage.usedTokens, locale)
    : "";
  $: contextExact = contextUsage
    ? `${new Intl.NumberFormat(locale === "zh-CN" ? "zh-CN" : "en-US").format(contextUsage.usedTokens)}${contextUsage.contextWindow > 0 ? ` / ${new Intl.NumberFormat(locale === "zh-CN" ? "zh-CN" : "en-US").format(contextUsage.contextWindow)} token` : ""}`
    : "";
  $: showUsageLine = Boolean(sessionUsage) && (turnCount > 0 || sessionView !== null);

  /**
   * Fetches Project file-name matches for an `@` token. Debounced, and each
   * request carries a generation so a stale response never overwrites the hits
   * for what the user has typed since (pitfall 3). Outside a Project there is
   * no file source, so `@` keeps offering Mini Apps only.
   */
  function scheduleFileSearch(query: string | null, searchEndpoint: string, searchProjectId: string): void {
    if (fileSearchTimer) clearTimeout(fileSearchTimer);
    const generation = ++fileSearchGeneration;
    if (!query || !searchEndpoint || !searchProjectId) {
      fileHits = [];
      return;
    }
    fileSearchTimer = setTimeout(() => {
      void (async () => {
        try {
          const result = await searchDesktopProjectFiles(searchEndpoint, searchProjectId, { query, mode: "name", limit: 8 });
          if (generation === fileSearchGeneration && result.mode === "name") fileHits = result.hits;
        } catch {
          if (generation === fileSearchGeneration) fileHits = [];
        }
      })();
    }, 140);
  }

  function handleComposerKeydown(event: KeyboardEvent): void {
    // keyCode 229 catches WebKit's IME-confirm Enter, which fires after
    // compositionend with isComposing already reset to false.
    if (filteredSuggestions.length > 0 && !event.isComposing && event.keyCode !== 229) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        activeSuggestionIndex = (activeSuggestionIndex + delta + filteredSuggestions.length) % filteredSuggestions.length;
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        suggestionsDismissed = true;
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        // Tab only completes the token into the input; Enter may auto-send a
        // whole-message invocation. The user asked for Tab to fill and leave
        // the cursor so they can review before pressing Enter themselves.
        selectSuggestion(filteredSuggestions[activeSuggestionIndex], event.key === "Enter");
        return;
      }
    }
    if (event.key.length === 1 || event.key === "Backspace" || event.key === "Delete") suggestionsDismissed = false;
    // Attachments still being compressed are not in `pendingFiles` yet; a send
    // now would leave them behind in the composer.
    if (preparingFiles > 0 && shouldSubmitComposer(event)) {
      event.preventDefault();
      return;
    }
    onKeydown(event);
  }

  function selectSuggestion(suggestion: ComposerMenuItem | undefined, allowSubmit = true): void {
    if (!suggestion) return;
    // Replace only the trigger token; text on either side of it stays put.
    const before = value.slice(0, activeTokenStart);
    const after = value.slice(caretClamped);
    const insert = suggestion.insertText.endsWith(" ") && after.startsWith(" ")
      ? suggestion.insertText.trimEnd()
      : suggestion.insertText;
    const wholeMessage = !before.trim() && !after.trim();
    value = before + insert + after;
    suggestionsDismissed = true;
    activeSuggestionIndex = 0;
    caret = (before + insert).length;
    void tick().then(() => {
      shell?.setSelection(caret);
      // Submit immediately only when the invocation is the entire message AND
      // the caller allows it (Tab never submits; a click/Enter may).
      if (allowSubmit && suggestion.submitOnSelect && wholeMessage) onSend();
    });
  }
</script>

<footer class="composer-wrap" data-theme-region="composer">
  {#if !modelReady}
    <div class="model-banner" role="status">
      <div>
        <strong>{copy.noModelBannerTitle}</strong>
        <p>{copy.noModelBannerHint}</p>
      </div>
      {#if showSettingsAction}
        <button class="secondary-button" type="button" onclick={onOpenSettings}>{copy.openSettings}</button>
      {/if}
    </div>
  {/if}

  {#if error}
    <div class="composer-error" role="alert">
      <TriangleWarning size={16} aria-hidden="true" />
      <span><strong>{copy.chatErrorTitle}</strong>{error}</span>
      <button type="button" aria-label={copy.chatErrorDismiss} onclick={onDismissError}><X size={14} aria-hidden="true" /></button>
    </div>
  {/if}

  {#if recordingError}
    <div class="composer-error" role="alert">
      <TriangleWarning size={16} aria-hidden="true" />
      <span><strong>{copy.chatErrorTitle}</strong>{recordingError}</span>
      <button type="button" aria-label={copy.chatErrorDismiss} onclick={() => (recordingError = "")}><X size={14} aria-hidden="true" /></button>
    </div>
  {/if}

  <QueuedMessagesBar
    queued={queuedMessages}
    label={copy.queued}
    hint={copy.queuedHint}
    removeLabel={copy.removeQueued}
    confirmLabel={copy.confirmDelete}
    expandLabel={copy.queuedExpand}
    collapseLabel={copy.queuedCollapse}
    onRemove={onRemoveQueued}
    canSteer={sending}
    steerLabel={copy.steerQueued}
    onSteer={onSteerQueued}
  />
  {#if preparingFiles > 0}
    <p class="pending-upload-info" role="status">{copy.preparingAttachments}</p>
  {/if}
  <PendingFilesBar files={pendingFiles} {copy} showDetails={enhanceDraftEditor} {requestBodyLimitBytes} disabled={sending} inferKind={inferAttachmentKind} onRemove={onRemoveFile} onRestoreText={restorePastedText} />

  <ChatComposerShell
    bind:this={shell}
    bind:value
    {copy}
    {sending}
    {disabled}
    canSend={canSend && preparingFiles === 0}
    {placeholder}
    {onSend}
    {onStop}
    onAddFiles={addFiles}
    filesDisabled={fileToolDisabled}
    {enhanceDraftEditor}
    {editorKey}
    onPasteText={attachLongPastes ? attachPastedText : undefined}
    onKeydown={handleComposerKeydown}
    onCaretMove={(position) => (caret = position)}
  >
    {#if filteredSuggestions.length > 0}
      <SlashSuggestionMenu suggestions={filteredSuggestions} activeIndex={activeSuggestionIndex} onSelect={selectSuggestion} {copy} />
    {/if}
    <RunStatusBar
      slot="status"
      {copy}
      {sending}
      {activity}
      {activities}
      {streamingText}
      {streamingThinking}
    />
    <svelte:fragment slot="context"><slot /></svelte:fragment>
    {#if recording}
      <RecordingBar
        label={copy.recording}
        cancelLabel={copy.cancel}
        finishLabel={copy.finishRecording}
        seconds={recordingSeconds}
        onCancel={() => finishRecording(false)}
        onFinish={() => finishRecording(true)}
      />
    {/if}
    <div class="composer-tools" slot="tools">
      <slot name="mention" />
      {#if showFileTool}
        <button
          class="composer-tool"
          type="button"
          aria-label={copy.addFiles}
          title={copy.addFiles}
          disabled={fileToolDisabled}
          onclick={pickFiles}
        ><Paperclip size={18} aria-hidden="true" /></button>
      {/if}
      {#if showPermissionSelector && onChangePermissionMode && permissionModeOptions.length > 1}
        <ComposerPermissionMenu
          {copy}
          value={permissionMode}
          options={permissionModeOptions}
          source={permissionModeSource}
          disabled={sending}
          onChange={onChangePermissionMode}
        />
      {/if}
    </div>
    <div class="composer-selectors" slot="selectors">
      {#if showModelMenu}
        <ComposerModelMenu
          {copy}
          {modelOptions}
          {activeModelKey}
          {activeModelLabel}
          {activeModelTitle}
          {changingModel}
          {thinkingLevel}
          {thinkingLevelOptions}
          {thinkingLevelLabel}
          {autoAvailable}
          disabled={sending || modelOptions.length === 0}
          {onChangeModel}
          {onChangeThinking}
        />
      {/if}
    </div>
    <svelte:fragment slot="action">
      {#if showRecordingTool}
        <button
          class="composer-tool"
          class:recording={recording}
          type="button"
          aria-label={recording ? copy.finishRecording : copy.startRecording}
          title={recording ? copy.finishRecording : copy.startRecording}
          aria-pressed={recording}
          disabled={recordingToolDisabled || recordingBusy}
          onclick={toggleRecording}
        ><Microphone size={18} aria-hidden="true" /></button>
      {/if}
    </svelte:fragment>
  </ChatComposerShell>

  {#if showUsageLine}
    <div class="composer-meta">
      <p class="composer-meta-facts">
        {#if turnCount > 0}
          <span>{(turnCount === 1 ? copy.composerStatsTurn : copy.composerStatsTurns).replace("{count}", String(turnCount))}</span>
        {/if}
        {#if sessionView}
          <span title={new Intl.NumberFormat(locale === "zh-CN" ? "zh-CN" : "en-US").format(sessionView.totalTokens)}>
            {copy.composerStatsTokens.replace("{tokens}", formatContextTokens(sessionView.totalTokens, locale))}
          </span>
          {#if shareLabel}
            <span>{copy.composerStatsCacheHit.replace("{share}", shareLabel)}</span>
          {/if}
        {/if}
      </p>
      <span class="composer-meta-window">
        <ComposerContextMenu {copy} {locale} usage={contextUsage} {sessionUsage} />
        {#if contextLabel}<span class="composer-meta-context" title={contextExact}>{contextLabel}</span>{/if}
      </span>
    </div>
  {/if}
  <!-- Owned here so pick, paste and drop all pass through `addFiles` (and its
       image compression) before the host sees an attachment. -->
  <input bind:this={fileInput} type="file" multiple hidden onchange={onFilesPicked} />
</footer>
