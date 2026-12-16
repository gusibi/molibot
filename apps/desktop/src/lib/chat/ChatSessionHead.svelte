<script lang="ts">
  import AgentAvatar from "../components/ui/AgentAvatar.svelte";
  import Button from "../components/ui/Button.svelte";
  import TerminalSquare from "reicon-svelte/icons/TerminalSquare";
  import { backgroundJobsHeader } from "./backgroundJobsHeader";
  import { windowHeader } from "./windowHeader";

  /**
   * The content card's identity row: the Agent's avatar, its name, the
   * conversation (or page) title, the channel it belongs to, and the page's
   * action row — all on one line inside the card's own surface, so the window has
   * one content surface instead of a background band with a floating card under
   * it (DESIGN.md). Pages publish this content through `ChatHeader`; this
   * component only renders whatever the mounted page published.
   */
  let { locale = "zh-CN" }: { locale?: "zh-CN" | "en" } = $props();
</script>

{#if $windowHeader.title}
  <header
    class="chat-session-head"
    data-theme-region="header"
    data-tauri-drag-region
  >
    <AgentAvatar
      name={$windowHeader.agentLabel || $windowHeader.title}
      src={$windowHeader.agentAvatar}
    />
    <div class="chat-session-head-text" data-tauri-drag-region>
      {#if $windowHeader.agentLabel}
        {#if $windowHeader.onAgentClick}
          <button
            type="button"
            class="chat-session-head-agent"
            title={locale === "zh-CN"
              ? `打开 ${$windowHeader.agentLabel} 首页`
              : `Open ${$windowHeader.agentLabel} home`}
            aria-label={locale === "zh-CN"
              ? `打开 ${$windowHeader.agentLabel} 首页`
              : `Open ${$windowHeader.agentLabel} home`}
            onclick={$windowHeader.onAgentClick}
            >{$windowHeader.agentLabel}</button
          >
        {:else}
          <span class="chat-session-head-agent" title={$windowHeader.agentLabel}
            >{$windowHeader.agentLabel}</span
          >
        {/if}
        <span class="chat-session-head-sep" aria-hidden="true">/</span>
      {/if}
      <span
        class="chat-session-head-title"
        title={$windowHeader.title}
        data-tauri-drag-region>{$windowHeader.title}</span
      >
      {#if $windowHeader.subtitle}
        <span class="chat-session-head-sub" title={$windowHeader.subtitle}
          >{$windowHeader.subtitle}</span
        >
      {/if}
      {#if $windowHeader.sourceLabel}
        <span
          class="chat-session-head-source"
          title={$windowHeader.sourceLabel}
          >{$windowHeader.sourceLabel}</span
        >
      {/if}
    </div>
    {#if $windowHeader.actions}
      <div class="chat-session-head-actions">
        {@render $windowHeader.actions()}
      </div>
    {/if}
    {#if $backgroundJobsHeader.visible && $backgroundJobsHeader.onOpen}
      <Button
        variant="icon"
        title={$backgroundJobsHeader.label}
        onclick={$backgroundJobsHeader.onOpen}
      >
        <TerminalSquare size={16} aria-hidden="true" />
      </Button>
    {/if}
  </header>
{/if}
