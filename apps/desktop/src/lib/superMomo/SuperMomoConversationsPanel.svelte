<script lang="ts">
  import Magnifier from "reicon-svelte/icons/Magnifier";
  import X from "reicon-svelte/icons/X";
  import type { Translation } from "../i18n";
  import type { SuperMomoConversationSummary, SuperMomoRequestStatus } from "@molibot/shared/superMomo";
  import { loadSuperMomoConversations } from "../api";
  import { CONVERSATION_SOURCE_ICONS } from "../chat/activityIcons";
  import Button from "../components/ui/Button.svelte";
  import type { DesktopConversationSearchSource } from "@molibot/desktop-contract";

  let {
    copy,
    endpoint,
    serviceReady,
    locale = "zh-CN",
    formatTime = (iso: string) => iso,
    activeScopeKey = "",
    motionClosing = false,
    onMotionEnd = () => {},
    onSelect,
    onClose
  }: {
    copy: Translation;
    endpoint: string;
    serviceReady: boolean;
    locale?: string;
    formatTime?: (iso: string) => string;
    activeScopeKey?: string;
    motionClosing?: boolean;
    onMotionEnd?: (event: TransitionEvent) => void;
    onSelect: (conversation: SuperMomoConversationSummary, label: string) => void;
    onClose: () => void;
  } = $props();

  let conversations = $state<SuperMomoConversationSummary[]>([]);
  let loading = $state(true);
  let error = $state("");
  let query = $state("");
  let generation = 0;

  const filtered = $derived.by(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return conversations;
    return conversations.filter((conversation) => [
      conversationTitle(conversation),
      conversation.title,
      conversation.preview,
      sourceLabel(conversation.source)
    ].some((value) => String(value ?? "").toLowerCase().includes(needle)));
  });

  function sourceLabel(source: string): string {
    switch (source) {
      case "desktop": return copy.superMomoSourceDesktop;
      case "feishu": return copy.channelFeishu;
      case "weixin": return copy.channelWeixin;
      case "telegram": return copy.channelTelegram;
      case "qq": return copy.channelQq;
      case "web": return copy.channelWeb;
      default: return source;
    }
  }

  function conversationTitle(conversation: SuperMomoConversationSummary): string {
    const source = sourceLabel(conversation.source);
    if (conversation.kind === "app") return `${source} · MOMO`;
    const instance = conversation.instanceName?.trim() || "";
    if (!instance || instance === conversation.instanceId) return source;
    return instance === source ? instance : `${source} · ${instance}`;
  }

  function iconSource(conversation: SuperMomoConversationSummary): DesktopConversationSearchSource {
    const source = conversation.kind === "app" ? "web" : conversation.channel ?? "web";
    if (source === "feishu" || source === "weixin" || source === "telegram" || source === "qq" || source === "web") return source;
    return "web";
  }

  function statusLabel(status: SuperMomoRequestStatus): string {
    switch (status) {
      case "queued": return copy.superMomoRequestStatusQueued;
      case "running": return copy.superMomoRequestStatusRunning;
      case "waiting_approval": return copy.superMomoRequestStatusWaitingApproval;
      case "needs_clarification": return copy.superMomoRequestStatusNeedsClarification;
      case "needs_verification": return copy.superMomoRequestStatusNeedsVerification;
      case "completed": return copy.superMomoRequestStatusCompleted;
      case "failed": return copy.superMomoRequestStatusFailed;
      case "cancelled": return copy.superMomoRequestStatusCancelled;
      default: return status;
    }
  }

  async function load(silent = false): Promise<void> {
    if (!endpoint || !serviceReady) {
      loading = false;
      return;
    }
    const current = ++generation;
    if (!silent) loading = true;
    error = "";
    try {
      const items = await loadSuperMomoConversations(endpoint);
      if (current === generation) conversations = items;
    } catch (cause) {
      if (current === generation) error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (current === generation) loading = false;
    }
  }

  $effect(() => {
    const currentEndpoint = endpoint;
    const ready = serviceReady;
    if (!currentEndpoint || !ready) {
      loading = false;
      return;
    }
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, 5000);
    return () => {
      generation += 1;
      window.clearInterval(timer);
    };
  });
</script>

<aside
  class="session-history-inspector super-momo-conversations-inspector"
  class:motion-closing={motionClosing}
  aria-labelledby="session-history-title"
  ontransitionend={onMotionEnd}
>
  <section class="session-history-list">
    <header class="file-panel-head">
      <div class="inspector-head-title">
        <h2 id="session-history-title">{copy.superMomoConversationsTitle}</h2>
      </div>
      <button type="button" class="icon-button" aria-label={copy.closePanel} title={copy.closePanel} onclick={onClose}>
        <X size={16} aria-hidden="true" />
      </button>
    </header>
    <div class="super-momo-conversations-toolbar">
      <div class="super-momo-conversations-search">
        <Magnifier size={16} aria-hidden="true" />
        <input bind:value={query} autocomplete="off" spellcheck="false" placeholder={copy.searchConversations} aria-label={copy.searchConversations} />
        {#if query}
          <button type="button" aria-label={copy.closeSearch} onclick={() => (query = "")}><X size={14} aria-hidden="true" /></button>
        {/if}
      </div>
    </div>
    <div class="super-momo-conversations-body">
      {#if loading && conversations.length === 0}
        <p class="super-momo-conversations-state" role="status">{copy.loading}</p>
      {:else if error}
        <div class="super-momo-conversations-state" role="alert">
          <p>{error}</p>
          <Button size="compact" onclick={() => void load()}>{copy.superMomoRetry}</Button>
        </div>
      {:else if filtered.length === 0}
        <p class="super-momo-conversations-state">{copy.superMomoConversationsEmpty}</p>
      {:else}
        <ul class="super-momo-conversations-list">
          {#each filtered as conversation (conversation.scopeKey)}
            {@const label = conversationTitle(conversation)}
            {@const SourceIcon = CONVERSATION_SOURCE_ICONS[iconSource(conversation)]}
            <li>
              <button
                type="button"
                class="super-momo-conversation-row"
                class:active={conversation.kind === "app" ? !activeScopeKey || conversation.scopeKey === activeScopeKey : conversation.scopeKey === activeScopeKey}
                title={conversation.preview ? `${conversation.title}\n${conversation.preview}` : conversation.title}
                onclick={() => onSelect(conversation, label)}
              >
                <span class="super-momo-conversation-icon"><SourceIcon size={16} aria-hidden="true" /></span>
                <span class="super-momo-conversation-copy">
                  <strong class="super-momo-conversation-title">
                    <span class="super-momo-conversation-name">{label}</span>
                    {#if conversation.active}
                      <span class="super-momo-conversation-status" data-status={conversation.status}>{statusLabel(conversation.status)}</span>
                    {/if}
                  </strong>
                  <span class="super-momo-conversation-meta">
                    {sourceLabel(conversation.source)} · {copy.superMomoConversationTurns.replace("{count}", String(conversation.requestCount))}
                  </span>
                  <small class="super-momo-conversation-preview">{conversation.title}</small>
                </span>
                <time datetime={conversation.updatedAt}>{formatTime(conversation.updatedAt)}</time>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </section>
</aside>

<style>
  .super-momo-conversations-inspector .session-history-list { min-height: 0; }
  .super-momo-conversations-toolbar {
    flex: 0 0 auto;
    padding: 10px 12px;
    border-bottom: 1px solid var(--separator);
  }
  .super-momo-conversations-search {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 8px;
    border: 1px solid var(--separator);
    border-radius: var(--rounded-md);
    background: var(--control-bg);
    color: var(--label-tertiary);
  }
  .super-momo-conversations-search input {
    flex: 1;
    min-width: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--label-primary);
    font: inherit;
  }
  .super-momo-conversations-search button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--label-tertiary);
    cursor: pointer;
  }
  .super-momo-conversations-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 8px 8px 12px;
  }
  .super-momo-conversations-state {
    margin: 0;
    padding: 24px 12px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    color: var(--label-tertiary);
    text-align: center;
    font-size: var(--fs-meta);
    line-height: var(--lh-meta);
  }
  .super-momo-conversations-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .super-momo-conversation-row {
    width: 100%;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 8px;
    border: 0;
    border-radius: var(--rounded-md);
    background: transparent;
    color: var(--label-primary);
    text-align: left;
    cursor: pointer;
  }
  .super-momo-conversation-row:hover,
  .super-momo-conversation-row.active { background: var(--fill); }
  .super-momo-conversation-icon {
    flex: 0 0 auto;
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--rounded-md);
    background: var(--surface-secondary);
    color: var(--label-secondary);
  }
  .super-momo-conversation-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .super-momo-conversation-title {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-size: var(--fs-label);
    line-height: var(--lh-label);
    font-weight: 600;
  }
  .super-momo-conversation-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .super-momo-conversation-status {
    flex: none;
    padding: 1px 6px;
    border-radius: var(--rounded-full);
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    color: var(--accent);
    font-size: var(--fs-meta);
    line-height: var(--lh-meta);
    font-weight: 500;
  }
  .super-momo-conversation-meta,
  .super-momo-conversation-preview {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--label-tertiary);
    font-size: var(--fs-meta);
    line-height: var(--lh-meta);
  }
  .super-momo-conversation-preview { color: var(--label-secondary); }
  .super-momo-conversation-row time {
    flex: none;
    color: var(--label-tertiary);
    font-size: var(--fs-meta);
    line-height: var(--lh-meta);
    font-variant-numeric: tabular-nums;
  }
</style>
