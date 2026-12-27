<script lang="ts">
  import ConversationStatus from "./ConversationStatus.svelte";
  import { isStatusOnlyMessage, transcriptTurnStatuses } from "./transcriptStatus";
  import type { DesktopAgentItem } from "@molibot/desktop-contract";
  import AgentAvatar from "../components/ui/AgentAvatar.svelte";
  import { momoExpressionSrc, usesMomoExpressions } from "./homePresence";
  import BotAvatar from "./BotAvatar.svelte";
  import TraceReportDrawer from "./TraceReportDrawer.svelte";
  import { loadTraceViewerEnabled } from "../api";
  import { session } from "../stores/session.svelte";
  import { appLogo } from "../stores/appLogo.svelte";
  import Data from "reicon-svelte/icons/Data";
  import ArrowRight from "reicon-svelte/icons/ArrowRight";
  import ArrowUpRight from "reicon-svelte/icons/ArrowUpRight";
  import Check from "reicon-svelte/icons/Check";
  import CheckCircle from "reicon-svelte/icons/CheckCircle";
  import Copy from "reicon-svelte/icons/Copy";
  import Cpu from "reicon-svelte/icons/Cpu";
  import Database from "reicon-svelte/icons/Database";
  import Routing2 from "reicon-svelte/icons/Routing2";
  import Loader from "reicon-svelte/icons/Loader";
  import More from "reicon-svelte/icons/More";
  import PenLine from "reicon-svelte/icons/PenLine";
  import TriangleWarning from "reicon-svelte/icons/TriangleWarning";
  import { contributionIcon } from "./activityIcons";
  import type { Translation } from "../i18n";
  import { transcriptDisplayContent, transcriptRenderBlocks, transcriptResultUnrecorded, transcriptProcessSummary, transcriptTurnHasOutput, transcriptTurnSections, type TranscriptAttachmentActions, type TranscriptContributionAction, type TranscriptMessage, type TranscriptMessageActions } from "./transcript";
  import TranscriptAttachments from "./TranscriptAttachments.svelte";
  import ThinkingCard from "./ThinkingCard.svelte";
  import PlanCard from "./PlanCard.svelte";
  import TurnProcess from "./TurnProcess.svelte";
  import { classifyComposerInvocation } from "./composerSuggestions.svelte";
  import { humanizeModelOption, modelShortId, modelShortLabel } from "../presentation";
  import { openExternalHttpUrl } from "../markdownInteractions";
  import { externalHttpUrlFromTarget } from "./markdownLinks";
  import { openImageLightbox } from "../imageLightbox";
  import type { A2uiSurfaceAction } from "@molibot/shared/a2ui/types";
  import OverflowMenu from "../components/ui/OverflowMenu.svelte";
  import FileContextMenu from "../projects/FileContextMenu.svelte";
  import ChatMarkdown from "./ChatMarkdown.svelte";
  import { chatImageResolver, unreferencedMediaAttachments } from "./markdownImages";
  import { collectTurnFiles, type TurnFileItem } from "./turnFiles";
  import A2uiSurface from "../a2ui/A2uiSurface.svelte";
  import { collectExplicitA2uiSurfaces, collectTurnA2uiSurfaces } from "../a2ui/turnSurfaces";
  import { eventTriggerToA2uiSurface } from "../a2ui/eventAdapters";
  import { parseEventPrompt } from "./eventPrompt";

  export let messages: TranscriptMessage[];
  export let showUnresolvedStatus = false;
  $: turnStatuses = transcriptTurnStatuses(messages, showUnresolvedStatus);
  export let copy: Translation;
  export let formatTime: (value: string) => string;
  export let assistantName: string = copy.appName;
  /** Name of the Agent bound to this conversation's channel; empty hides the label. */
  export let agentName = "";
  export let deskAgent: Pick<DesktopAgentItem, "id" | "avatar"> | undefined = undefined;
  export let deskArrivalId: string | undefined = undefined;
  export let searchMatchIds: string[] = [];
  export let activeMatchId = "";
  export let attachmentActions: TranscriptAttachmentActions | null = null;
  export let messageActions: TranscriptMessageActions | null = null;
  /** Opens a path a tool touched in the Artifact Panel; injected by the host. */
  export let onOpenActivityPath: ((path: string, mutates: boolean) => void) | null = null;
  export let onOpenTurnFiles: ((files: TurnFileItem[], selectedKey?: string) => void) | null = null;
  export let endpoint = "";

  let traceEnabled = false;
  let traceRunIds: string[] = [];
  $: if (endpoint) void loadTraceViewerEnabled(endpoint).then(value => { traceEnabled = value; }).catch(() => { traceEnabled = false; });
  let expandedMessages = new Set<string>();
  let selectionMenu: { x: number; y: number; message: TranscriptMessage; selection: string } | null = null;
  let linkMenu: { x: number; y: number; url: string } | null = null;

  // Controls the renderer emits into every code block. Declared once so the
  // cache key stays stable across renders of the same message.
  $: imageResolvers = messages.map(message => chatImageResolver(message, attachmentActions));

  function messageKey(message: TranscriptMessage, index: number): string {
    return message.id ?? `${index}-${message.role}`;
  }

  function toggleMessage(key: string): void {
    const next = new Set(expandedMessages);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    expandedMessages = next;
  }

  function handleA2uiAction(action: A2uiSurfaceAction): void {
    if (action.kind === "open_url") {
      void openExternalHttpUrl(action.url);
      return;
    }
    messageActions?.onA2uiAction?.(action);
  }

  function handleA2uiPreviewImage(items: Array<{ src: string; alt?: string }>, index = 0): void {
    if (!items.length) return;
    openImageLightbox(
      items.map((item) => ({ src: item.src, alt: item.alt ?? "" })),
      Math.max(0, Math.min(index, items.length - 1)),
      copy
    );
  }

  function contributionKey(message: TranscriptMessage, action: TranscriptContributionAction): string {
    return `${message.id ?? message.content}:${action.id}`;
  }

  function selectedTextInMessage(event: MouseEvent): string | undefined {
    const article = (event.currentTarget as HTMLElement).closest<HTMLElement>(".message-row");
    const selection = window.getSelection();
    if (!article || !selection || selection.rangeCount === 0 || selection.isCollapsed) return undefined;
    const range = selection.getRangeAt(0);
    const container = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? range.commonAncestorContainer as Element
      : range.commonAncestorContainer.parentElement;
    if (!container || !article.contains(container)) return undefined;
    return selection.toString().trim() || undefined;
  }

  function runContribution(
    event: MouseEvent,
    action: TranscriptContributionAction,
    message: TranscriptMessage
  ): void {
    messageActions?.onRunContribution?.(action, message, selectedTextInMessage(event));
  }

  /**
   * Right-click inside a message with text selected: offer the same Mini App
   * actions, scoped to the selection.
   *
   * Deliberately not limited to one role. The interesting case is highlighting
   * a paragraph of an *assistant* reply and saving only that — a guard that let
   * this fire on user messages only made the common case dead. Falls through to
   * the browser's own context menu when nothing is selected or no app offers a
   * text action, so right-click never becomes a dead zone.
   */
  function openSelectionMenu(event: MouseEvent, message: TranscriptMessage): void {
    // A link under the pointer owns the right-click: offer the two actions the
    // WebView's own menu cannot do here (open in the system browser, copy the
    // resolved URL) instead of falling through to a dead native menu.
    const linkUrl = externalHttpUrlFromTarget(event.target);
    if (linkUrl) {
      event.preventDefault();
      linkMenu = { x: event.clientX, y: event.clientY, url: linkUrl };
      return;
    }
    const selection = selectedTextInMessage(event);
    if (!selection || !messageActions?.contributions?.some((action) => action.accepts.includes("text"))) return;
    event.preventDefault();
    selectionMenu = { x: event.clientX, y: event.clientY, message, selection };
  }

  function memoryCount(trace: { referencedCount: number; writeCount: number }): number {
    return (trace.referencedCount ?? 0) + trace.writeCount;
  }

  function memoryTitle(trace: { referencedCount: number; writeCount: number }, labels: Translation): string {
    const parts: string[] = [];
    if ((trace.referencedCount ?? 0) > 0) parts.push(labels.memoryTraceReferenced.replace("{count}", String(trace.referencedCount)));
    if (trace.writeCount > 0) parts.push(labels.memoryTraceStored.replace("{count}", String(trace.writeCount)));
    return parts.join(" · ");
  }

  function resolveTurnTotalTokens(usage: TranscriptMessage["usage"]): number {
    if (!usage) return 0;
    const total = Number(usage.totalTokens ?? 0);
    if (Number.isFinite(total) && total > 0) return Math.round(total);
    const sum = (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0) + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0);
    return Number.isFinite(sum) && sum > 0 ? Math.round(sum) : 0;
  }

  function formatTurnTokens(usage: TranscriptMessage["usage"]): string {
    const total = resolveTurnTotalTokens(usage);
    if (total <= 0) return "";
    if (total >= 1_000_000) return `${(total / 1_000_000).toFixed(1)}M tok`;
    if (total >= 1_000) return `${(total / 1_000).toFixed(1)}K tok`;
    return `${total} tok`;
  }

  function formatTurnTokensTitle(usage: TranscriptMessage["usage"], locale: "zh-CN" | "en"): string {
    if (!usage) return "";
    const total = resolveTurnTotalTokens(usage);
    if (total <= 0) return "";
    const zh = locale === "zh-CN";
    const fmt = (n: number) => Math.max(0, Math.round(n)).toLocaleString(zh ? "zh-CN" : "en-US");
    const details: string[] = [];
    if ((usage.inputTokens ?? 0) > 0) details.push(zh ? `输入 ${fmt(usage.inputTokens)}` : `input ${fmt(usage.inputTokens)}`);
    if ((usage.outputTokens ?? 0) > 0) details.push(zh ? `输出 ${fmt(usage.outputTokens)}` : `output ${fmt(usage.outputTokens)}`);
    if ((usage.cacheReadTokens ?? 0) > 0) details.push(zh ? `缓存读取 ${fmt(usage.cacheReadTokens)}` : `cache read ${fmt(usage.cacheReadTokens)}`);
    if ((usage.cacheWriteTokens ?? 0) > 0) details.push(zh ? `缓存写入 ${fmt(usage.cacheWriteTokens)}` : `cache write ${fmt(usage.cacheWriteTokens)}`);
    const suffix = details.length ? (zh ? `（${details.join(" · ")}）` : ` (${details.join(" · ")})`) : "";
    return zh ? `本轮用量：${fmt(total)} token${suffix}` : `Turn usage: ${fmt(total)} tokens${suffix}`;
  }
</script>

{#each messages as message, index (message.id ?? `${index}-${message.role}`)}
  {@const displayContent = transcriptDisplayContent(message, copy.chatAssistantError)}
  {@const eventPrompt = message.role === "user" ? parseEventPrompt(displayContent) : null}
  {@const eventSurface = eventPrompt ? eventTriggerToA2uiSurface({ prompt: eventPrompt, copy, testId: "transcript-event" }) : null}
  {@const invocation = message.role === "user" && !eventSurface ? classifyComposerInvocation(displayContent) : null}
  {@const canForkAssistant = Boolean(message.role === "assistant" && message.id && messageActions?.onForkAssistant && !message.id.startsWith("pending-"))}
  {@const resolveImage = imageResolvers[index]}
  {@const hasExplicitA2ui = message.role === "assistant" && collectExplicitA2uiSurfaces(message).length > 0}
  {@const canShowActions = Boolean(messageActions && (displayContent || hasExplicitA2ui || message.attachments?.length || canForkAssistant))}
  {@const isCopied = Boolean(message.id && messageActions?.copiedId === message.id)}
  {@const isEditing = Boolean(message.id && messageActions?.editingId === message.id)}
  {@const isForking = Boolean(message.id && messageActions?.forkingId === message.id)}
  {@const key = messageKey(message, index)}
  {@const isLongUserMessage = message.role === "user" && !eventSurface && (displayContent.split(/\r?\n/).length > 20 || displayContent.length > 1000)}
  {@const isExpanded = expandedMessages.has(key)}
  {@const renderBlocks = message.role === "assistant" ? transcriptRenderBlocks(message) : []}
  {@const turnSections = message.role === "assistant" ? transcriptTurnSections(renderBlocks) : { process: [], response: [] }}
  {@const hasMemoryMeta = Boolean(message.memoryTrace && messageActions?.onOpenMemoryTrace && ((message.memoryTrace.referencedCount ?? 0) > 0 || message.memoryTrace.writeCount > 0))}
  {@const hasTechnicalDetails = Boolean(message.model) || hasMemoryMeta}
  {@const textContributions = messageActions?.contributions?.filter((action) => action.accepts.includes("text")) ?? []}
  {@const assistantStatus = message.role !== "assistant"
    ? ""
    : message.stopReason === "error"
      ? "error"
      : message.stopReason === "aborted"
        ? "aborted"
        : message.stopReason === "stop"
          ? "complete"
          : ""}
  {@const deskAuthor = deskAgent && (!message.authorAgentId || message.authorAgentId === deskAgent.id) ? deskAgent : undefined}
  {@const deskMomo = deskAuthor && usesMomoExpressions(deskAuthor.avatar)}
  {@const awaitsDecision = message.stopReason === "waiting_for_approval" ||
    turnSections.response.some(block => block.kind === "plan" && block.plan.status === "proposed")}
  {@const turnFiles = message.role === "assistant" ? collectTurnFiles(message, attachmentActions?.filesByLocal) : []}
  {@const responseMarkdown = message.role === "assistant" ? turnSections.response.map((block) => block.kind === "result" ? block.content : "").join("\n") : ""}
  {@const inlineMediaAttachments = message.role === "assistant" ? unreferencedMediaAttachments(message, responseMarkdown) : []}
  {@const nonMediaTurnFiles = inlineMediaAttachments.length ? turnFiles.filter((file) => !inlineMediaAttachments.some((att) => att.local === file.path || att.original === file.name)) : turnFiles}
  {@const turnA2uiSurfaces = message.role === "assistant" ? collectTurnA2uiSurfaces(message, { nonMediaTurnFiles, includeTurnFiles: Boolean(onOpenTurnFiles) }) : []}
  {@const turnFilesByKey = nonMediaTurnFiles.length ? new Map(nonMediaTurnFiles.map((file) => [file.key, file])) : undefined}
  {@const turnTokensLabel = message.role === "assistant" ? formatTurnTokens(message.usage) : ""}
  {@const turnTokensTitle = turnTokensLabel ? formatTurnTokensTitle(message.usage, session.locale) : ""}
  {@const hasDeskStamp = Boolean(deskAuthor && turnStatuses.get(index)?.state === "complete" &&
    message.resultKind === "final" && message.content.trim() && !awaitsDecision &&
    transcriptTurnHasOutput(turnSections.process, turnFiles, inlineMediaAttachments))}
  {@const deskExpression = hasDeskStamp ? "task-finisher"
    : awaitsDecision ? "proactive-alert"
    : assistantStatus === "error" || assistantStatus === "aborted" ? "serious"
    : message.stopReason === "running" ? "thinking" : undefined}
  {@const canTrace = Boolean(traceEnabled && message.traceRunIds?.length)}
  {@const hasRowTools = Boolean(messageActions && (canShowActions || canTrace || hasTechnicalDetails || Boolean(textContributions.length && messageActions.onRunContribution)))}
  {@const hasOverflow = hasTechnicalDetails || canTrace || Boolean(textContributions.length && messageActions?.onRunContribution)}
  {@const hasHeadIcon = Boolean(deskMomo && deskExpression) || Boolean(deskAuthor?.avatar) || !deskAuthor}
  {@const showHead = turnSections.process.length > 0 || message.stopReason === "running" || hasHeadIcon}
  {@const statusOnly = isStatusOnlyMessage(message)}
  {#if !statusOnly}
  <article
    class:mine={message.role === "user" && !eventSurface}
    class:assistant={message.role !== "user"}
    class:event-trigger={Boolean(eventSurface)}
    class:search-match={Boolean(message.id && searchMatchIds.includes(message.id))}
    class:search-active={message.id === activeMatchId}
    class:editing={isEditing}
    class:message-error={assistantStatus === "error"}
    class="message-row"
    data-message-id={message.id}
    data-navigation-id={message.role === "user" && message.id ? message.id : undefined}
  >
    {#if message.role === "user"}
      {#if eventSurface}
        <div class="transcript-event">
          <A2uiSurface surface={eventSurface} ctx={{ copy }} />
        </div>
      {:else if displayContent}
        <div class="user-message-shell">
          <ChatMarkdown
            {resolveImage}
            source={displayContent}
            {copy}
            {endpoint}
            userMessage
            {invocation}
            onOpenMiniApp={messageActions?.onOpenMiniApp}
            className={`message-bubble markdown-body user-message-content${isLongUserMessage && !isExpanded ? " collapsed" : ""}`}
            onContextMenu={(event) => openSelectionMenu(event, message)}
          />
          {#if isLongUserMessage}
            <button class="message-expand" type="button" aria-expanded={isExpanded} onclick={() => toggleMessage(key)}>{isExpanded ? copy.collapseMessage : copy.expandMessage}</button>
          {/if}
        </div>
      {/if}
      {#if (canShowActions && messageActions) || message.createdAt}
        <div class="message-meta">
          {#if canShowActions && messageActions}
            <div class="message-actions">
              <button
                type="button"
                class="message-action"
                class:motion-success={isCopied}
                data-copied={isCopied ? "true" : undefined}
                aria-label={copy.copyMessage}
                title={copy.copyMessage}
                onclick={() => messageActions.onCopy(message)}
              >{#if isCopied}<Check size={14} aria-hidden="true" />{:else}<Copy size={14} aria-hidden="true" />{/if}</button>
              {#if messageActions.onEditUser && !(message.id?.startsWith("pending-"))}
                <button
                  type="button"
                  class="message-action"
                  aria-label={copy.editMessage}
                  title={copy.editMessage}
                  aria-pressed={isEditing}
                  disabled={isEditing}
                  onclick={() => messageActions.onEditUser!(message)}
                ><PenLine size={14} aria-hidden="true" /></button>
              {/if}
              <!-- Same menu as the assistant row: a message worth saving is
                   worth saving whoever wrote it, and two different action rows
                   for one concept is the fork this component exists to avoid. -->
              {#if textContributions.length && messageActions.onRunContribution}
                {@const busy = textContributions.some((action) => messageActions?.pendingContributionKey === contributionKey(message, action))}
                {@const done = textContributions.some((action) => messageActions?.successfulContributionKey === contributionKey(message, action))}
                <OverflowMenu label={copy.miniAppMessageActionsMenu}>
                  <svelte:fragment slot="trigger">
                    <span aria-hidden="true">
                      {#if busy}<Loader class="message-action-spin" size={14} />{:else if done}<Check size={14} />{:else}<More size={14} />{/if}
                    </span>
                  </svelte:fragment>
                  {#each textContributions as action (action.id)}
                    {@const actionKey = contributionKey(message, action)}
                    {@const pending = messageActions.pendingContributionKey === actionKey}
                    <button type="button" role="menuitem" disabled={pending} onclick={(event) => runContribution(event, action, message)}>
                      {#if pending}<Loader class="message-action-spin" size={14} aria-hidden="true" />{:else}{@const ActionIcon = contributionIcon(action.icon)}<ActionIcon size={14} aria-hidden="true" />{/if}
                      <span>{action.label}</span>
                    </button>
                  {/each}
                </OverflowMenu>
              {/if}
            </div>
          {/if}
          {#if message.createdAt}
            <time class="message-time">
              {formatTime(message.createdAt)}
            </time>
          {/if}
        </div>
      {/if}
      {#if message.attachments?.length}
        <TranscriptAttachments attachments={message.attachments} {message} {copy} actions={attachmentActions} />
      {/if}
      {#if message.thinking}
        <ThinkingCard text={message.thinking} label={copy.thinking} />
      {/if}
    {:else}
      <div class="assistant-layout">
        <div class="message-stack">
        <!-- Above the body sits only what belongs to the process: the turn's state
             icon and the collapsible timeline entry. A reply that ran nothing and
             has nothing to say about its state has no head at all. Identity is
             information only where more than one speaker can appear — a room, a
             Project, an external channel, or a reply authored by someone other
             than this desk's Agent. In a 1:1 desk conversation the speaker is
             never in doubt, so Momo appears only when the turn gives an
             expression (running, waiting, failed, delivered). -->
        {#if showHead}
          <div class="turn-head">
            <span class="turn-head-icon" class:is-error={assistantStatus === "error" || assistantStatus === "aborted"}>
              {#if deskMomo && deskExpression}
                <img class="desk-turn-avatar" data-desk-expression={deskExpression} src={momoExpressionSrc(deskExpression)} alt="" width="24" height="24" />
              {:else if deskAuthor?.avatar}
                <div class="desk-agent-avatar" aria-hidden="true"><AgentAvatar name={message.authorName ?? assistantName} src={deskAuthor.avatar} /></div>
              {:else if deskAuthor}
                {#if assistantStatus === "error" || assistantStatus === "aborted"}<TriangleWarning size={14} aria-hidden="true" />
                {:else if turnSections.process.length}<CheckCircle size={14} aria-hidden="true" />{/if}
              {:else if message.authorAgentId}<BotAvatar botId={message.authorAgentId} name={message.authorName ?? assistantName} size={22} />{:else}<img class="assistant-avatar" src={appLogo.src} alt="" width="22" height="22" />{/if}
            </span>
            {#snippet turnIdentity()}
              {#if !deskAuthor}
                <strong class="turn-head-name">{message.authorName ?? assistantName}</strong>
                {#if agentName}<span class="turn-head-agent" class:same-agent={agentName === (message.authorName ?? assistantName)}>{agentName}</span>{/if}
              {/if}
            {/snippet}
            {#if turnSections.process.length || message.stopReason === "running"}
              <TurnProcess
                blocks={turnSections.process}
                identity={turnIdentity}
                live={message.stopReason === "running"}
                durationMs={message.durationMs ?? 0}
                locale={session.locale}
                {resolveImage}
                {copy}
                stateKey={`${key}:process`}
                onOpenPath={onOpenActivityPath}
                failed={assistantStatus === "error" || assistantStatus === "aborted"}
                {endpoint}
              />
            {:else}
              {@render turnIdentity()}
            {/if}
          </div>
        {/if}
        {#if transcriptResultUnrecorded(message, turnSections.process)}
          <p class="message-result-notice">{copy.resultLegacyNotice}</p>
        {/if}
        {#each turnSections.response as block (block.id)}
          {#if block.kind === "plan"}
            <PlanCard plan={block.plan} {copy} disabled={!messageActions?.onResolvePlan} onResolve={(decision, edits) => messageActions?.onResolvePlan?.(message, block.plan, decision, edits)} />
          {:else if block.content}
            <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
            <ChatMarkdown {resolveImage} source={block.content} {copy} {endpoint} contentKey={`${key}-${block.id}`} onContextMenu={(event) => openSelectionMenu(event, message)} />
          {/if}
        {/each}

        {#if inlineMediaAttachments.length && turnFiles.length && onOpenTurnFiles}
          <TranscriptAttachments attachments={inlineMediaAttachments} {message} {copy} actions={attachmentActions} />
        {/if}
        {#if turnA2uiSurfaces.length}
          <div class="a2ui-turn-surfaces">
            {#each turnA2uiSurfaces as surface, surfaceIndex (`${surface.surfaceId}:${surfaceIndex}`)}
              <A2uiSurface
                {surface}
                ctx={{
                  copy,
                  onOpenMiniAppLink: messageActions?.onOpenMiniAppLink ?? null,
                  onOpenTurnFiles: onOpenTurnFiles ?? null,
                  onAction: messageActions?.onA2uiAction ? handleA2uiAction : (action) => {
                    if (action.kind === "open_url") void openExternalHttpUrl(action.url);
                  },
                  onPreviewImage: handleA2uiPreviewImage,
                  turnFilesByKey
                }}
              />
            {/each}
          </div>
        {/if}
        {#if message.attachments?.length && (!turnFiles.length || !onOpenTurnFiles)}
          <TranscriptAttachments attachments={message.attachments} {message} {copy} actions={attachmentActions} />
        {/if}
        <!-- The reply's own information sits under its body: optional delivery
             stamp on the left, and the action icons, timestamp and per-turn
             token usage grouped on the right in that exact order. -->
        {#if message.createdAt || hasDeskStamp || hasRowTools || turnTokensLabel}
          <div class="turn-foot">
            {#if hasDeskStamp}
              <span
                class="desk-turn-stamp"
                class:desk-turn-stamp--arrived={Boolean(message.id && message.id === deskArrivalId)}
                data-testid="desk-turn-stamp"
              ><Check size={12} aria-hidden="true" />{copy.homeStampDone}</span>
            {/if}
            <div class="turn-foot-end">
              {#if hasRowTools && messageActions}
                <div class="turn-foot-tools">
                  {#if canShowActions || canTrace}
                    <div class="message-actions">
                      {#if canTrace}
                        <button
                          type="button"
                          class="message-action"
                          aria-label={session.locale === "zh-CN" ? "查看调用链" : "View call trace"}
                          title={session.locale === "zh-CN" ? "查看调用链" : "View call trace"}
                          onclick={() => { traceRunIds = message.traceRunIds ?? []; }}
                        ><Routing2 size={14} aria-hidden="true" /></button>
                      {/if}
                      <button
                        type="button"
                        class="message-action"
                        class:motion-success={isCopied}
                        data-copied={isCopied ? "true" : undefined}
                        aria-label={copy.copyMessage}
                        title={copy.copyMessage}
                        onclick={() => messageActions.onCopy(message)}
                      >{#if isCopied}<Check size={14} aria-hidden="true" />{:else}<Copy size={14} aria-hidden="true" />{/if}</button>
                      {#if messageActions.onReply && assistantStatus !== "error" && assistantStatus !== "aborted"}<button type="button" class="message-action" title={messageActions.replyLabel} aria-label={messageActions.replyLabel} onclick={() => messageActions.onReply?.(message)}><PenLine size={14} /></button>{/if}
                      {#if messageActions.onExecute && assistantStatus !== "error" && assistantStatus !== "aborted"}<button type="button" class="message-action" title={messageActions.executeLabel} aria-label={messageActions.executeLabel} onclick={() => messageActions.onExecute?.(message)}><ArrowRight size={14} /></button>{/if}
                      {#if canForkAssistant}
                        <button
                          type="button"
                          class="message-action"
                          aria-label={copy.forkMessage}
                          title={copy.forkMessage}
                          disabled={isForking}
                          onclick={() => messageActions.onForkAssistant!(message)}
                        >{#if isForking}<Loader class="message-action-spin" size={14} aria-hidden="true" />{:else}<Data size={14} aria-hidden="true" />{/if}</button>
                      {/if}
                    </div>
                  {/if}
                  {#if hasOverflow}
                    {@const busy = textContributions.some((action) => messageActions?.pendingContributionKey === contributionKey(message, action))}
                    {@const done = textContributions.some((action) => messageActions?.successfulContributionKey === contributionKey(message, action))}
                    <div class="assistant-overflow">
                      <OverflowMenu label={copy.conversationMenu} placement="up" popoverRole="dialog" closeOnPointerLeave={true}>
                        <svelte:fragment slot="trigger">
                          <span aria-hidden="true">
                            {#if busy}<Loader class="message-action-spin" size={14} />{:else if done}<Check size={14} />{:else}<More size={14} />{/if}
                          </span>
                        </svelte:fragment>
                        {#if hasTechnicalDetails}<div class="message-meta-details">
                          {#if message.model}<div class="message-model" title={`${humanizeModelOption(message.model, message.model).label}\n${message.model}`}><Cpu size={12} aria-hidden="true" /><span>{modelShortLabel(message.model)}</span><code>{modelShortId(message.model)}</code></div>{/if}
                          <!-- Only truly-used memories earn a row: referenced (cited or
                               tool-retrieved) and writes. Injected-but-unused memories
                               stay out so every reply does not imply an association. -->
                          {#if hasMemoryMeta && message.memoryTrace && messageActions?.onOpenMemoryTrace}
                            <button
                              type="button"
                              class="message-memory-trace"
                              aria-label={memoryTitle(message.memoryTrace, copy)}
                              title={memoryTitle(message.memoryTrace, copy)}
                              onclick={() => messageActions.onOpenMemoryTrace!(message.memoryTrace!.traceId)}
                            >
                              <Database size={12} aria-hidden="true" />
                              <span>{memoryCount(message.memoryTrace)}</span>
                            </button>
                          {/if}
                        </div>{/if}
                        {#if textContributions.length && messageActions?.onRunContribution}
                          <div class="assistant-overflow-actions" aria-label={copy.miniAppMessageActionsMenu}>
                            {#each textContributions as action (action.id)}
                              {@const actionKey = contributionKey(message, action)}
                              {@const pending = messageActions.pendingContributionKey === actionKey}
                              <button type="button" disabled={pending} onclick={(event) => runContribution(event, action, message)}>
                                {#if pending}<Loader class="message-action-spin" size={14} aria-hidden="true" />{:else}{@const ActionIcon = contributionIcon(action.icon)}<ActionIcon size={14} aria-hidden="true" />{/if}
                                <span>{action.label}</span>
                              </button>
                            {/each}
                          </div>
                        {/if}
                      </OverflowMenu>
                    </div>
                  {/if}
                </div>
              {/if}
              {#if message.createdAt || turnTokensLabel}
                <span class="turn-foot-meta">
                  {#if message.createdAt}<time class="message-time">{formatTime(message.createdAt)}</time>{/if}
                  {#if turnTokensLabel}<span class="message-tokens tnum" title={turnTokensTitle}>{turnTokensLabel}</span>{/if}
                </span>
              {/if}
            </div>
          </div>
        {/if}
        </div>
      </div>
    {/if}
  </article>
  {/if}
  {#if turnStatuses.has(index) && turnStatuses.get(index)!.state !== "complete"}
    <ConversationStatus status={turnStatuses.get(index)!} {copy} deskExpression={statusOnly && deskMomo ? deskExpression : undefined} />
  {/if}
{/each}

{#if linkMenu}
  <FileContextMenu
    x={linkMenu.x}
    y={linkMenu.y}
    items={[
      { id: "open", label: copy.openLink, icon: ArrowUpRight },
      { id: "copy", label: copy.copyLink, icon: Copy }
    ]}
    onSelect={(id) => {
      if (!linkMenu) return;
      if (id === "open") void openExternalHttpUrl(linkMenu.url);
      else void navigator.clipboard.writeText(linkMenu.url).catch(() => undefined);
    }}
    onClose={() => (linkMenu = null)}
  />
{/if}

{#if selectionMenu && messageActions?.contributions}
  <FileContextMenu
    x={selectionMenu.x}
    y={selectionMenu.y}
    items={messageActions.contributions
      .filter((action) => action.accepts.includes("text"))
      .map((action) => ({ id: action.id, label: action.label, icon: contributionIcon(action.icon) }))}
    onSelect={(id) => {
      const action = messageActions?.contributions?.find((candidate) => candidate.id === id);
      if (action && selectionMenu) messageActions?.onRunContribution?.(action, selectionMenu.message, selectionMenu.selection);
    }}
    onClose={() => (selectionMenu = null)}
  />
{/if}

{#if traceRunIds.length}<TraceReportDrawer {endpoint} runIds={traceRunIds} onClose={() => { traceRunIds = []; }} />{/if}
