<script lang="ts">
  import RefreshButton from "../components/ui/RefreshButton.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import { loadDesktopModelErrors, type DesktopModelError } from "../api";
  import { session } from "../stores/session.svelte";
  import SettingsActionMessage from "../components/ui/SettingsActionMessage.svelte";

  let open = $state(false);
  let revision = $state(0);
  let items = $state<DesktopModelError[]>([]);
  let loading = $state(false);
  let error = $state("");
  let channel = $state("");
  let provider = $state("");
  let kind = $state("");
  let recovery = $state("");
  const zh = $derived(session.locale === "zh-CN");
  const kinds = $derived({
    request_error: zh ? "请求失败" : "Request failed",
    empty_response: zh ? "空响应" : "Empty response",
    missing_api_key: zh ? "缺少密钥" : "Missing API key"
  });
  const recovered = $derived(zh ? "已恢复" : "Recovered");
  const failed = $derived(zh ? "未恢复" : "Unrecovered");
  const visible = $derived(items.filter(item =>
    (!channel || item.channel === channel) && (!provider || item.provider === provider)
    && (!kind || item.kind === kind) && (!recovery || item.recovered === (recovery === "recovered"))
  ));
  const recoveredCount = $derived(visible.filter(item => item.recovered).length);

  const providerRanks = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const item of visible) counts.set(item.provider, (counts.get(item.provider) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  });

  function options(values: string[], all: string) {
    return [{ value: "", label: all }, ...[...new Set(values)].sort().map(value => ({ value, label: value }))];
  }

  $effect(() => {
    const endpoint = session.endpoint;
    const ready = session.serviceReady;
    revision;
    if (!open || !endpoint || !ready) return;
    const controller = new AbortController();
    loading = true;
    error = "";
    items = [];
    void loadDesktopModelErrors(endpoint, controller.signal).then(result => {
      if (!controller.signal.aborted) items = result;
    }).catch(cause => {
      if (!controller.signal.aborted) error = String(cause);
    }).finally(() => {
      if (!controller.signal.aborted) loading = false;
    });
    return () => controller.abort();
  });
</script>

<details class="skills-search-config settings-card" bind:open>
  <summary>{zh ? "模型报错记录" : "Model errors"}</summary>
  <div class="settings-row">
    <div class="profile-info">
      <strong>{zh ? "最近 200 条模型失败记录" : "Recent model failures (up to 200)"}</strong>
      <p>{recovered} {recoveredCount} · {failed} {visible.length - recoveredCount}</p>
    </div>
    <RefreshButton label={zh ? "刷新" : "Refresh"} {loading} onclick={() => { revision += 1; }} />
  </div>
  <div class="settings-row error-filters">
    <SelectControl value={channel} ariaLabel={zh ? "渠道" : "Channel"} options={options(items.map(item => item.channel), zh ? "全部渠道" : "All channels")} onChange={value => channel = value} />
    <SelectControl value={provider} ariaLabel={zh ? "服务商" : "Provider"} options={options(items.map(item => item.provider), zh ? "全部服务商" : "All providers")} onChange={value => provider = value} />
    <SelectControl value={kind} ariaLabel={zh ? "错误类型" : "Error type"} options={[{ value: "", label: zh ? "全部错误类型" : "All error types" }, ...Object.entries(kinds).map(([value, label]) => ({ value, label }))]} onChange={value => kind = value} />
    <SelectControl value={recovery} ariaLabel={zh ? "恢复状态" : "Recovery status"} options={[{ value: "", label: zh ? "全部恢复状态" : "All recovery states" }, { value: "recovered", label: recovered }, { value: "failed", label: failed }]} onChange={value => recovery = value} />
  </div>
  {#if error}<SettingsActionMessage message={error} tone="error" />
  {:else if loading}<SettingsActionMessage message={session.text.loading} tone="status" />
  {:else if !visible.length}<SettingsActionMessage message={zh ? "没有匹配的模型报错" : "No matching model errors"} tone="plain" />
  {/if}
  {#if providerRanks.length}
    <div class="settings-row">
      <div class="profile-info">
        <strong>{zh ? "服务商失败次数" : "Failures by provider"}</strong>
        <p>{providerRanks.map(([name, count]) => `${name} ${count}`).join(" · ")}</p>
        <p>{Object.entries(kinds).map(([code, label]) => `${label} ${visible.filter(item => item.kind === code).length}`).join(" · ")}</p>
      </div>
    </div>
  {/if}
  {#each visible as item}
    <div class="settings-row">
      <div class="profile-info">
        <strong>{item.provider} / {item.model}</strong>
        <p>{kinds[item.kind]} · {item.channel} · {new Date(item.ts).toLocaleString(session.locale)} · {item.recovered ? recovered : failed}</p>
        <p class="error-message">{item.message}</p>
        <details>
          <summary>{session.text.technicalDetails}</summary>
          <dl>
            <dt>{zh ? "调用来源" : "Source"}</dt><dd>{item.source} · {item.route}</dd>
            <dt>{zh ? "会话" : "Conversation"}</dt><dd>{[item.botId, item.chatId, item.sessionId, item.runId].filter(Boolean).join(" · ")}</dd>
            <dt>API</dt><dd>{item.api || "—"}</dd>
            <dt>{zh ? "服务地址" : "Base URL"}</dt><dd class="error-message">{item.baseUrl || "—"}</dd>
            <dt>{zh ? "请求地址" : "Endpoint"}</dt><dd class="error-message">{item.endpointUrl || "—"}</dd>
          </dl>
        </details>
        {#if item.fallbackUsed || item.finalModel}
          <p>{item.fallbackUsed ? (zh ? "备用模型" : "Fallback model") : (zh ? "最终模型" : "Final model")} · {[item.finalProvider, item.finalModel].filter(Boolean).join(" / ") || "—"}</p>
        {/if}
      </div>
    </div>
  {/each}
</details>

<style>
  .error-filters { justify-content: flex-start; flex-wrap: wrap; gap: 8px; }
  .error-message { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
