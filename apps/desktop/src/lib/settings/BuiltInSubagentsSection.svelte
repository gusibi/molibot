<script lang="ts">
  import { loadDesktopBuiltInSubagents, type DesktopBuiltInSubagent } from "../api";
  import { session } from "../stores/session.svelte";
  import SettingsActionMessage from "../components/ui/SettingsActionMessage.svelte";

  let open = $state(false);
  let items = $state<DesktopBuiltInSubagent[]>([]);
  let loading = $state(false);
  let error = $state("");
  const zh = $derived(session.locale === "zh-CN");

  $effect(() => {
    const endpoint = session.endpoint;
    const ready = session.serviceReady;
    if (!open || !endpoint || !ready) return;
    const controller = new AbortController();
    loading = true;
    error = "";
    items = [];
    void loadDesktopBuiltInSubagents(endpoint, controller.signal).then(result => {
      if (!controller.signal.aborted) items = result;
    }).catch(cause => {
      if (!controller.signal.aborted) error = String(cause);
    }).finally(() => {
      if (!controller.signal.aborted) loading = false;
    });
    return () => controller.abort();
  });
</script>

<details class="directory-template-disclosure" bind:open>
  <summary>{zh ? "内置子代理" : "Built-in subagents"}</summary>
  {#if error}<SettingsActionMessage message={error} tone="error" />
  {:else if loading}<SettingsActionMessage message={session.text.loading} tone="status" />
  {:else if !items.length}<SettingsActionMessage message={zh ? "没有内置子代理" : "No built-in subagents"} tone="plain" />
  {/if}
  {#each items as item (item.name)}
    <div class="settings-row">
      <div class="profile-info">
        <strong>{item.name}</strong>
        <p>{item.description}</p>
        <p>{zh ? "工具" : "Tools"} · {item.tools.join(", ") || (zh ? "默认工具" : "Default tools")}</p>
        <p>{zh ? "模型" : "Model"} · {item.activeModelLabel || "—"} · {item.modelLevel || item.modelHint || "—"} · {item.activeModelSource}</p>
      </div>
    </div>
  {/each}
</details>
