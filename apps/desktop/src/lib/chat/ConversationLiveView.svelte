<script lang="ts">
  import { emptyActionIcon, type EmptyActionIcon } from "./activityIcons";
  import type { Translation } from "../i18n";
  import type { DesktopActivityEntry } from "../api";
  import type { DesktopAgentItem, DesktopConversationStep } from "@molibot/desktop-contract";
  import type { TranscriptAttachmentActions, TranscriptMessage, TranscriptMessageActions, TurnFileItem } from "./transcript";
  import { handleMarkdownBodyClick } from "../markdownInteractions";
  import ConversationTranscript from "./ConversationTranscript.svelte";
  import PlanCard from "./PlanCard.svelte";
  import { transcriptRenderBlocks, transcriptTurnSections } from "./transcript";
  import StreamingChatMarkdown from "./StreamingChatMarkdown.svelte";
  import { chatImageResolver } from "./markdownImages";
  import TurnProcess from "./TurnProcess.svelte";
  import AgentAvatar from "../components/ui/AgentAvatar.svelte";
  import { momoExpressionSrc, usesMomoExpressions, type MomoExpression } from "./homePresence";
  import BotAvatar from "./BotAvatar.svelte";
  import { appLogo } from "../stores/appLogo.svelte";
  import { session } from "../stores/session.svelte";
  import StopCircle from "reicon-svelte/icons/StopCircle";

  export let messages: TranscriptMessage[];
  export let copy: Translation;
  export let formatTime: (value: string) => string;
  export let assistantName: string = copy.appName;
  export let agentName = "";
  export let deskAgent: Pick<DesktopAgentItem, "id" | "avatar"> | undefined = undefined;
  export let deskWaiting = false;
  export let deskArrivalId: string | undefined = undefined;
  export let showEmpty = true;
  export let authorAgentId = "";
  export let onStop: (() => void) | undefined = undefined;
  export let sending = false;
  export let streamingText = "";
  export let streamingThinking = "";
  export let activities: DesktopActivityEntry[] = [];
  export let liveSteps: DesktopConversationStep[] = [];
  export let emptyTitle: string;
  export let emptyHint: string;
  export let emptyActionLabel = "";
  export let emptyActionHint = "";
  export let emptyActions: ReadonlyArray<{ icon: EmptyActionIcon; label: string; prompt: string }> = [];
  export let onEmptyAction: ((prompt: string) => void) | null = null;
  export let searchMatchIds: string[] = [];
  export let activeMatchId = "";
  export let attachmentActions: TranscriptAttachmentActions | null = null;
  export let messageActions: TranscriptMessageActions | null = null;
  export let onOpenActivityPath: ((path: string, mutates: boolean) => void) | null = null;
  export let onOpenTurnFiles: ((files: TurnFileItem[], selectedKey?: string) => void) | null = null;
  export let endpoint = "";

  // The streaming bubble is the same rendered Markdown as a committed message,
  // so it goes through the same delegated handler (pitfall #7). It used to carry
  // a private copy-code implementation, which is why the wrap toggle and the
  // image lightbox would have been dead for exactly the reply being generated.
  async function onMarkdownClick(event: MouseEvent): Promise<void> {
    await handleMarkdownBodyClick(event, copy);
  }

  // One renderer (and its sealed-block cache) for the life of this view. The
  // streaming reply is split into top-level blocks and rendered as a keyed
  // `{#each}` below: sealed blocks keep a stable html value so Svelte skips
  // the innerHTML write and a selection in them survives, while only the
  // still-growing last block is re-parsed per frame. See `streamingMarkdown.ts`
  // for the split / cache / unclosed-fence logic.
  $: orderedBlocks = liveSteps.length
    ? transcriptRenderBlocks({ role: "assistant", content: "", steps: liveSteps })
    : transcriptRenderBlocks({ role: "assistant", content: "", thinking: streamingThinking, activities });
  $: liveSections = transcriptTurnSections(orderedBlocks);
  $: hasResultText = liveSections.response.some(block => block.kind === "result" && Boolean(block.content.trim()));
  let deskExpression: MomoExpression;
  $: deskExpression = deskWaiting || liveSections.response.some(block => block.kind === "plan" && block.plan.status === "proposed")
    ? "proactive-alert"
    : "thinking";
</script>

{#if showEmpty && messages.length === 0 && !streamingText && !sending}
  <div class="conversation-empty">
    <h2>{emptyTitle}</h2>
    <p>{emptyHint}</p>
    {#if emptyActions.length > 0 && onEmptyAction}
      <div class="conversation-empty-actions" role="group" aria-label={emptyActionLabel}>
        {#each emptyActions as action (action.label)}
          {@const ActionIcon = emptyActionIcon(action.icon)}
          <button type="button" onclick={() => onEmptyAction?.(action.prompt)}>
            <ActionIcon size={18} aria-hidden="true" />
            <span>{action.label}</span>
          </button>
        {/each}
      </div>
      {#if emptyActionHint}<small class="conversation-empty-action-hint">{emptyActionHint}</small>{/if}
    {/if}
  </div>
{/if}
<ConversationTranscript {messages} {copy} {formatTime} {assistantName} {agentName} {deskAgent} {deskArrivalId} {searchMatchIds} {activeMatchId} {attachmentActions} {messageActions} {onOpenActivityPath} {onOpenTurnFiles} {endpoint} />
{#if sending}
  <article class="message-row assistant streaming-message">
    <div class="assistant-layout">
      <div class="message-stack">
        <!-- The running reply shares the committed reply's head: the turn's state
             icon, its speaker where more than one can appear, and the live status
             or process entry. Before the first thinking or tool arrives, show a
             quiet inline thinking indicator beside the avatar so the turn never
             looks frozen. -->
        <div class="turn-head">
          <span class="turn-head-icon">
            {#if deskAgent && usesMomoExpressions(deskAgent.avatar)}
              <img class="desk-turn-avatar" data-desk-expression={deskExpression} src={momoExpressionSrc(deskExpression)} alt="" width="24" height="24" />
            {:else if deskAgent?.avatar}
              <div class="desk-agent-avatar" aria-hidden="true"><AgentAvatar name={assistantName} src={deskAgent.avatar} /></div>
            {:else if authorAgentId}
              <BotAvatar botId={authorAgentId} name={assistantName} size={22} />
            {:else}
              <img class="assistant-avatar" src={appLogo.src} alt="" width="22" height="22" />
            {/if}
          </span>
          {#snippet turnIdentity()}
            {#if !deskAgent}
              <strong class="turn-head-name">{assistantName}</strong>
              {#if agentName}<span class="turn-head-agent" class:same-agent={agentName === assistantName}>{agentName}</span>{/if}
            {/if}
          {/snippet}
          {#if liveSections.process.length}
            <TurnProcess blocks={liveSections.process} identity={turnIdentity} {copy} stateKey="live-process" live locale={session.locale} responding={hasResultText} onOpenPath={onOpenActivityPath} {endpoint} />
          {:else}
            {@render turnIdentity()}
          {/if}
          {#if !liveSections.process.length && !hasResultText}
            <span class="turn-head-thinking" role="status">
              <span class="timeline-wave-node" aria-hidden="true">
                <span class="timeline-wave-bar"></span>
                <span class="timeline-wave-bar"></span>
                <span class="timeline-wave-bar"></span>
              </span>
              <span class="turn-head-thinking-label">{copy.progressThinking}</span>
            </span>
          {/if}
          {#if onStop}
            <button type="button" class="message-action turn-head-stop" title={copy.stop} aria-label={`${copy.stop} · ${assistantName}`} onclick={onStop}><StopCircle size={14} /></button>
          {/if}
        </div>
        {#each liveSections.response as block (block.id)}
          {#if block.kind === "plan"}
            <PlanCard plan={block.plan} {copy} disabled={!messageActions?.onResolvePlan} onResolve={(decision, edits) => messageActions?.onResolvePlan?.({ role: "assistant", content: "", steps: liveSteps }, block.plan, decision, edits)} />
          {:else if block.content}
            <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
            <StreamingChatMarkdown source={block.content} {copy} resolveImage={chatImageResolver({ role: "assistant", content: "", steps: liveSteps, activities }, attachmentActions)} />
          {/if}
        {/each}
      </div>
    </div>
  </article>
{/if}
