<script lang="ts">
  import ArrowLeft from "reicon-svelte/icons/ArrowLeft";
  import type { DesktopConversationActivity, DesktopSessionUsageSummary } from "@molibot/desktop-contract";
  import type { ComposerContextUsage } from "../presentation";
  import type { Locale, Translation } from "../i18n";
  import type { ContextSourceMessage } from "./contextWindowView";
  import Button from "../components/ui/Button.svelte";
  import SystemPromptPreview from "./SystemPromptPreview.svelte";
  import ContextWindowReport from "./ContextWindowReport.svelte";

  /**
   * The conversation's other "type": the header gauge switches the workspace
   * from the transcript to this page, and 返回对话 switches it back. The report
   * body is the same component the popover hosts, so the numbers read
   * identically in both places.
   */
  let {
    copy,
    locale,
    title = "",
    endpoint,
    profileId,
    sessionId,
    external = false,
    promptQuery = "",
    usage,
    sessionUsage,
    fallbackContextWindow = 0,
    modelLabel = "",
    sending = false,
    streamingText = "",
    streamingThinking = "",
    activities = [],
    messages = [],
    onBack
  }: {
    copy: Translation;
    locale: Locale;
    /** The conversation the report belongs to, so the page never floats context-free. */
    title?: string;
    endpoint: string;
    profileId: string;
    sessionId: string;
    external?: boolean;
    promptQuery?: string;
    usage: ComposerContextUsage | null;
    sessionUsage: DesktopSessionUsageSummary | null;
    fallbackContextWindow?: number;
    modelLabel?: string;
    sending?: boolean;
    streamingText?: string;
    streamingThinking?: string;
    activities?: DesktopConversationActivity[];
    messages?: ContextSourceMessage[];
    onBack: () => void;
  } = $props();
</script>

<section class="chat-stats-page">
  <div class="chat-stats-sheet">
    <header class="chat-stats-head">
      <div class="chat-stats-heading">
        <h2>{copy.statsTitle}</h2>
        {#if title}<p title={title}>{title}</p>{/if}
      </div>
      <Button variant="secondary" onclick={onBack}>
        <ArrowLeft size={14} aria-hidden="true" />
        {copy.statsBackToChat}
      </Button>
    </header>
    <ContextWindowReport
      {copy}
      {locale}
      {endpoint}
      {profileId}
      {sessionId}
      {external}
      {usage}
      {sessionUsage}
      {fallbackContextWindow}
      {modelLabel}
      {sending}
      {streamingText}
      {streamingThinking}
      {activities}
      {messages}
    />
    {#if !external && profileId && sessionId}
      <SystemPromptPreview {endpoint} {profileId} {sessionId} query={promptQuery} {locale} />
    {/if}
  </div>
</section>
