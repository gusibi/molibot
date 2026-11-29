<script lang="ts">
  import { Popover } from "bits-ui";
  import Gauge from "reicon-svelte/icons/Gauge";
  import type { DesktopConversationActivity, DesktopSessionUsageSummary } from "@molibot/desktop-contract";
  import type { ComposerContextUsage } from "../presentation";
  import type { Locale, Translation } from "../i18n";
  import type { ContextSourceMessage } from "./contextWindowView";
  import ContextWindowReport from "./ContextWindowReport.svelte";

  /**
   * Header gauge that opens the context report over the conversation (Project
   * detail and any host that wants a popover). The conversation workspace
   * itself opens the report as a page instead, so the two never diverge: the
   * body is the same component.
   */
  let {
    copy,
    locale,
    endpoint,
    profileId,
    sessionId,
    projectId = "",
    external = false,
    usage,
    sessionUsage,
    fallbackContextWindow = 0,
    modelLabel = "",
    sending = false,
    streamingText = "",
    streamingThinking = "",
    activities = [],
    messages = []
  }: {
    copy: Translation;
    locale: Locale;
    endpoint: string;
    profileId: string;
    sessionId: string;
    projectId?: string;
    external?: boolean;
    usage: ComposerContextUsage | null;
    sessionUsage: DesktopSessionUsageSummary | null;
    fallbackContextWindow?: number;
    modelLabel?: string;
    sending?: boolean;
    streamingText?: string;
    streamingThinking?: string;
    activities?: DesktopConversationActivity[];
    messages?: ContextSourceMessage[];
  } = $props();

  let open = $state(false);
</script>

<Popover.Root bind:open>
  <Popover.Trigger
    class="icon-button"
    aria-label={copy.contextWindowAria}
    title={copy.contextWindowAria}
  >
    <Gauge size={16} aria-hidden="true" />
  </Popover.Trigger>
  <Popover.Portal>
    <Popover.Content class="context-window-popover" align="end" side="bottom" sideOffset={8}>
      <ContextWindowReport
        {copy}
        {locale}
        {endpoint}
        {profileId}
        {sessionId}
        {projectId}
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
        polling={open}
      />
    </Popover.Content>
  </Popover.Portal>
</Popover.Root>
