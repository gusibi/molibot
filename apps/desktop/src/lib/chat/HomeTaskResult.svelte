<script lang="ts">
  import ChatRoundLine from "reicon-svelte/icons/ChatRoundLine";
  import ChevronUp from "reicon-svelte/icons/ChevronUp";
  import FolderOpen from "reicon-svelte/icons/FolderOpen";
  import Refresh from "reicon-svelte/icons/Refresh";
  import { formatMemoryReflectionSummary } from "@molibot/shared/memoryReflection";
  import { turnFilesToA2uiSurface } from "@molibot/shared/a2ui/adapters";
  import { loadDesktopHomeTaskResult } from '../api';
  import { collectTurnFiles, type TurnFileItem } from './turnFiles';
  import ChatMarkdown from './ChatMarkdown.svelte';
  import Button from '../components/ui/Button.svelte';
  import A2uiSurface from '../a2ui/A2uiSurface.svelte';
  import { collectTurnA2uiSurfaces } from '../a2ui/turnSurfaces';
  import { initialLocale, translator, type Translation } from '../i18n';
  import type { DesktopTaskSession } from '@molibot/desktop-contract';

  let {
    endpoint,
    taskId,
    executionId,
    locale,
    stale,
    copy,
    onRead = () => {},
    onClose,
    onFiles,
    onResultFile,
    onContinueChat
  }: {
    endpoint: string;
    taskId: string;
    executionId: string;
    locale: string;
    stale: boolean;
    copy?: Translation;
    onRead?: (executionId: string) => void;
    onClose: () => void;
    onFiles: () => void;
    onResultFile: (sessionId: string, file: TurnFileItem) => void;
    onContinueChat?: (sessionId: string) => void;
  } = $props();

  let detail = $state<DesktopTaskSession | null>(null);
  let loading = $state(false);
  let error = $state(false);
  let revision = $state(0);
  const zh = $derived(locale === 'zh-CN');
  const resolvedCopy = $derived(copy ?? translator(locale === 'zh-CN' ? 'zh-CN' : initialLocale()));

  $effect(() => {
    const target = endpoint, task = taskId, execution = executionId;
    revision;
    if (stale) { loading = false; return; }
    let disposed = false;
    loading = true; error = false; detail = null;
    void loadDesktopHomeTaskResult(target, task, execution).then(result => {
      if (disposed) return;
      detail = result;
      onRead(execution);
    }).catch(() => { if (!disposed) error = true; }).finally(() => { if (!disposed) loading = false; });
    return () => { disposed = true; };
  });

  const assistantMessages = $derived(
    detail?.messages.filter((message) => message.role === 'assistant' && (message.content.trim() || collectTurnA2uiSurfaces(message).length > 0)) ?? []
  );
  const resultFiles = $derived(
    detail?.messages.flatMap((message) => collectTurnFiles(message)) ?? []
  );
  const resultFilesByKey = $derived(new Map(resultFiles.map((file) => [file.key, file])));
  const resultFilesSurface = $derived(
    resultFiles.length > 0
      ? turnFilesToA2uiSurface(
          resultFiles.map((file) => ({
            key: file.key,
            path: file.path,
            name: file.name,
            action: file.action,
            source: file.source,
            ...(file.fileId ? { fileId: file.fileId } : {})
          }))
        )
      : null
  );
  const a2uiCtx = $derived({
    copy: resolvedCopy,
    turnFilesByKey: resultFilesByKey,
    onOpenTurnFiles: detail?.sessionId
      ? (files: TurnFileItem[], selectedKey?: string) => {
          const picked = (selectedKey ? files.find((item) => item.key === selectedKey) : undefined) ?? files[0];
          if (picked && detail?.sessionId && !stale) onResultFile(detail.sessionId, picked);
        }
      : null
  });
</script>

<div class="agent-home-work-detail" data-testid="home-task-result" aria-live="polite">
  {#if stale}<p class="agent-home-meta" role="status">{zh ? '当前离线，显示最近读取的结果。' : 'Offline. Showing the last loaded result.'}</p>{/if}
  {#if loading}<p class="agent-home-meta">{zh ? '正在读取结果…' : 'Loading result…'}</p>
  {:else if error}<p class="agent-home-handover-stale" role="alert">{zh ? '暂时无法读取这次执行的结果。' : 'Could not load this result.'}<Button variant="text" disabled={stale} onclick={() => revision++}><Refresh size={14} aria-hidden="true" />{zh ? '重试' : 'Retry'}</Button></p>
  {:else if detail}
    {#if detail.execution?.result?.kind === 'memory-reflection'}
      {@const result = detail.execution.result}
      <p class="agent-home-work-text">{formatMemoryReflectionSummary(result, zh)}</p>
    {:else if detail.execution?.result?.kind === 'daily-materials'}
      <p class="agent-home-meta">{zh ? '本次生成的素材' : 'Materials generated'}</p>
      {#each detail.execution.result.createdFiles as file}<p class="agent-home-work-text">{file}</p>{/each}
      <Button variant="text" onclick={onFiles}><FolderOpen size={14} aria-hidden="true" />{zh ? '打开文件与附件' : 'Open files and attachments'}</Button>
    {:else}
      {#if resultFilesSurface}
        <div class="agent-home-result-files">
          <A2uiSurface surface={resultFilesSurface} ctx={a2uiCtx} />
        </div>
      {/if}
      {#if assistantMessages.length}
        {#each assistantMessages as message, index (index)}
          {@const surfaces = collectTurnA2uiSurfaces(message, { includeTurnFiles: false })}
          {#if message.content.trim()}
            {#if copy}
              <ChatMarkdown
                source={message.content}
                {copy}
                {endpoint}
                className="agent-home-result-markdown markdown-body"
                contentKey={`home-result-${executionId}-${index}`}
              />
            {:else}
              <p class="agent-home-work-text">{message.content}</p>
            {/if}
          {/if}
          {#if surfaces.length > 0}
            <div class="a2ui-turn-surfaces">
              {#each surfaces as surface (surface.surfaceId)}
                <A2uiSurface {surface} ctx={a2uiCtx} />
              {/each}
            </div>
          {/if}
        {/each}
      {:else}
        <p class="agent-home-meta">{zh ? '这次执行没有可展示的正文。' : 'No result text is available for this run.'}</p>
      {/if}
    {/if}
  {/if}
  <div class="agent-home-work-detail-foot">
    {#if detail?.sessionId && onContinueChat}
      <Button variant="primary" disabled={stale} onclick={() => onContinueChat(detail!.sessionId)}><ChatRoundLine size={14} aria-hidden="true" />{zh ? '接着聊' : 'Continue chat'}</Button>
    {/if}
    <Button variant="text" onclick={onClose}><ChevronUp size={14} aria-hidden="true" />{zh ? '收起' : 'Collapse'}</Button>
  </div>
</div>
