<script lang="ts">
  import Button from "../components/ui/Button.svelte";
  import { loadDesktopSystemPrompt } from "../api";
  import SettingsActionMessage from "../components/ui/SettingsActionMessage.svelte";

  let { endpoint, profileId, sessionId, query, locale }: {
    endpoint: string; profileId: string; sessionId: string; query: string; locale: string;
  } = $props();

  let open = $state(false);
  let revision = $state(0);
  let loading = $state(false);
  let error = $state("");
  let preview = $state<Awaited<ReturnType<typeof loadDesktopSystemPrompt>>>();
  const zh = $derived(locale === "zh-CN");
  const sources = $derived([
    { label: zh ? "全局" : "Global", paths: preview?.sources.global },
    { label: "Agent", paths: preview?.sources.agent },
    { label: "Bot", paths: preview?.sources.bot }
  ]);

  $effect(() => {
    revision;
    if (!open || !endpoint || !profileId || !sessionId) return;
    const controller = new AbortController();
    loading = true;
    error = "";
    preview = undefined;
    void loadDesktopSystemPrompt(endpoint, profileId, sessionId, query.trim(), controller.signal)
      .then(value => { if (!controller.signal.aborted) preview = value; })
      .catch(cause => { if (!controller.signal.aborted) error = String(cause); })
      .finally(() => { if (!controller.signal.aborted) loading = false; });
    return () => controller.abort();
  });
</script>

<details class="settings-card skills-search-config" bind:open>
  <summary>{zh ? "系统提示词预览" : "System prompt preview"}</summary>
  <div class="settings-row">
    <span>{zh ? "按当前会话和输入预览" : "Preview for this conversation and input"}</span>
    <Button disabled={loading} onclick={() => { revision += 1; }}>{zh ? "刷新" : "Refresh"}</Button>
  </div>
  {#if loading}<SettingsActionMessage message={zh ? "正在加载…" : "Loading…"} tone="status" />{/if}
  {#if error}<SettingsActionMessage message={error} tone="error" />{/if}
  {#if preview}
    <div class="prompt-preview">
      {#each sources as source (source.label)}
        <div><strong>{source.label}</strong>
          {#each source.paths ?? [] as path (path)}<code>{path}</code>{:else}<span>—</span>{/each}
        </div>
      {/each}
      <pre>{preview.prompt}</pre>
    </div>
  {/if}
</details>

<style>
  .prompt-preview { display: grid; gap: 12px; padding: 16px; font-size: var(--fs-meta); line-height: var(--lh-meta); }
  .prompt-preview code { display: block; overflow-wrap: anywhere; }
  .prompt-preview pre { max-height: 32rem; overflow: auto; margin: 0; padding: 12px; background: var(--fill); white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
