<script lang="ts">
  import { Checkbox } from "bits-ui";
  import RowContextMenu from "../components/ui/RowContextMenu.svelte";
  import { CHANNEL_LOGOS } from "./channelBrand";
  import { CONVERSATION_SOURCE_ICONS } from "./activityIcons";
  import { superMomoOriginLabel, superMomoOriginSource } from "./superMomoOrigin";
  import type { DesktopConversationItem, DesktopConversationSearchItem, DesktopConversationSearchSource } from "@molibot/desktop-contract";

  let { item, source, sourceLabel, locale, formatTime, onSelect, onDelete, onCopyPath, onRevealInFinder, selectable = false, selected = false, showSource = false, active = false, onToggle }: {
    onDelete?: () => void | Promise<void>;
    onCopyPath?: () => void | Promise<void>;
    onRevealInFinder?: () => void | Promise<void>;
    active?: boolean;
    selectable?: boolean;
    selected?: boolean;
    /** Render the source name beside the timestamp; homes have no source column. */
    showSource?: boolean;
    onToggle?: () => void;
    item: DesktopConversationItem | DesktopConversationSearchItem;
    source: DesktopConversationSearchSource;
    sourceLabel: string;
    locale: string;
    formatTime: (value: string) => string;
    onSelect: () => void | Promise<void>;
  } = $props();
  const isSuperMomo = $derived("superMomo" in item && Boolean(item.superMomo));
  const superMomoTag = $derived(locale === "zh-CN" ? "来自超级入口" : "From Super Momo");
  const superMomoSource = $derived(isSuperMomo && "superMomoSource" in item ? String(item.superMomoSource ?? "") : "");
  const superMomoSourceLabel = $derived(superMomoSource ? superMomoOriginLabel(superMomoSource, locale) : "");
  const effectiveSource = $derived(superMomoOriginSource(superMomoSource) ?? source);
  const effectiveSourceLabel = $derived(superMomoSource ? superMomoSourceLabel : sourceLabel);
  const SourceIcon = $derived(CONVERSATION_SOURCE_ICONS[effectiveSource]);
  const sourceDescription = $derived(
    `${isSuperMomo ? `${superMomoTag}${superMomoSourceLabel ? ` · ${superMomoSourceLabel}` : ""} · ` : ""}${effectiveSourceLabel}${item.readOnly ? ` · ${locale === "zh-CN" ? "只读" : "Read only"}` : ""}`
  );
  const preview = $derived(
    item.latestMessagePreview
      || (isSuperMomo
        ? superMomoSourceLabel
        : ("contextName" in item ? item.contextName : item.botName))
  );
  const contextItems = $derived.by(() => {
    const items: Array<{ label: string; danger?: boolean; onSelect: () => void | Promise<void> }> = [];
    if (onCopyPath) items.push({ label: locale === "zh-CN" ? "复制 session 路径" : "Copy Session Path", onSelect: () => void onCopyPath?.() });
    if (onRevealInFinder) items.push({ label: locale === "zh-CN" ? "从 Finder 打开" : "Open in Finder", onSelect: () => void onRevealInFinder?.() });
    if (onDelete) items.push({ label: locale === "zh-CN" ? "删除对话" : "Delete conversation", danger: true, onSelect: () => void onDelete?.() });
    return items;
  });
</script>

{#snippet row()}
  <div class="agent-history-selectable">
    {#if selectable}<label class="agent-history-select"><Checkbox.Root class="list-selection-checkbox" checked={selected} aria-label={`${locale === "zh-CN" ? "选择" : "Select"} ${item.title}`} onCheckedChange={() => onToggle?.()}><span aria-hidden="true">✓</span></Checkbox.Root></label>{/if}
<button type="button" class="agent-history-row" class:with-source={showSource} onclick={onSelect} class:active aria-current={active ? "true" : undefined}>
  <span class="agent-history-conversation"><span class="agent-history-conversation-icon" title={sourceDescription} role="img" aria-label={sourceDescription}>{#if CHANNEL_LOGOS[effectiveSource]}<img class="channel-logo" src={CHANNEL_LOGOS[effectiveSource]} alt="" width="20" height="20" aria-hidden="true" />{:else}<SourceIcon size={20} aria-hidden="true" />{/if}</span><span class="agent-history-conversation-copy"><strong class="agent-history-conversation-title"><span class="agent-history-title-text">{item.title}</span>{#if isSuperMomo}<span class="agent-history-task-tag agent-history-super-momo-tag" title={`${superMomoTag}${superMomoSourceLabel ? ` · ${superMomoSourceLabel}` : ""}`}>{superMomoTag}{#if superMomoSourceLabel} · {superMomoSourceLabel}{/if}</span>{/if}{#if "taskSession" in item && item.taskSession}<span class="agent-history-task-tag">{locale === "zh-CN" ? "任务" : "Task"}</span>{/if}</strong><small>{preview}</small></span></span>
  {#if showSource}<span class="agent-history-source">{effectiveSourceLabel}</span>{/if}
  <time datetime={item.updatedAt}>{formatTime(item.updatedAt)}</time>
</button>

  </div>
{/snippet}
{#if contextItems.length}
  <RowContextMenu items={contextItems}>{@render row()}</RowContextMenu>
{:else}{@render row()}{/if}
