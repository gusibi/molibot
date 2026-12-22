<script lang="ts">
  import Button from "../components/ui/Button.svelte";
  import AlertDialog from "../components/ui/AlertDialog.svelte";
  import IosSwitch from "../components/ui/IosSwitch.svelte";
  import RefreshButton from "../components/ui/RefreshButton.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import { session } from "../stores/session.svelte";
  import { loadDesktopSkillDrafts, runDesktopSkillDraftAction, saveDesktopSkillDraftSettings, type DesktopSkillDraft } from "../api";
  import SettingsField from "../components/ui/SettingsField.svelte";
  import SettingsActionMessage from "../components/ui/SettingsActionMessage.svelte";

  let data = $state<Awaited<ReturnType<typeof loadDesktopSkillDrafts>>>();
  let editing = $state<DesktopSkillDraft>();
  let scope = $state<"chat" | "bot" | "global">("chat");
  let deleting = $state(false);
  let busy = $state(false);
  let error = $state("");
  let status = $state("");
  const zh = $derived(session.locale === "zh-CN");

  async function perform(work: (endpoint: string) => Promise<void>) {
    const endpoint = session.endpoint;
    if (busy || !endpoint) return;
    busy = true;
    error = "";
    status = "";
    try {
      await work(endpoint);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      busy = false;
    }
  }

  function refresh() {
    return perform(async endpoint => { data = await loadDesktopSkillDrafts(endpoint); });
  }

  function edit(item: DesktopSkillDraft) {
    editing = { ...item };
    scope = "chat";
    status = "";
    error = "";
  }

  function saveRules() {
    if (!data) return;
    const settings = $state.snapshot(data.skillDrafts);
    return perform(async endpoint => {
      const saved = await saveDesktopSkillDraftSettings(endpoint, settings);
      if (data) data.skillDrafts = saved;
      status = zh ? "生成规则已保存" : "Draft rules saved";
    });
  }

  function apply(action: "save" | "promote" | "delete") {
    if (!editing) return;
    const { filePath, workspaceDir, chatId, name, content } = editing;
    return perform(async endpoint => {
      if (action !== "delete") {
        await runDesktopSkillDraftAction(endpoint, { action: "save", filePath, content });
      }
      if (action === "promote") {
        await runDesktopSkillDraftAction(endpoint, { action, filePath, workspaceDir, chatId, scope, name });
      } else if (action === "delete") {
        await runDesktopSkillDraftAction(endpoint, { action, filePath });
      }
      editing = undefined;
      deleting = false;
      data = await loadDesktopSkillDrafts(endpoint);
      status = action === "promote" ? (zh ? "技能已发布" : "Skill published") : (zh ? "草稿已更新" : "Drafts updated");
    });
  }
</script>

<details class="skills-search-config settings-card" ontoggle={(event) => { if (event.currentTarget.open && !data) void refresh(); }}>
  <summary>{zh ? "技能草稿" : "Skill drafts"}</summary>
  <div class="settings-row">
    <strong>{zh ? "待审核草稿" : "Drafts for review"}</strong>
    <RefreshButton label={zh ? "刷新" : "Refresh"} loading={busy} disabled={Boolean(editing)} onclick={() => void refresh()} />
  </div>
  {#if error}<SettingsActionMessage message={error} tone="error" />{/if}
  {#if status}<SettingsActionMessage message={status} tone="status" />{/if}
  {#if busy}<SettingsActionMessage message={session.text.loading} tone="status" />{/if}
  {#if data}
    {#if !data.items.length}<div class="settings-row"><p>{zh ? "暂无技能草稿" : "No skill drafts"}</p></div>{/if}
    {#each data.items as item (item.filePath)}
      <div class="settings-row">
        <div class="profile-info"><strong>{item.name}</strong><p>{item.description}</p><small>{item.botId} {item.chatId}</small></div>
        <Button size="compact" disabled={busy || Boolean(editing)} onclick={() => edit(item)}>{zh ? "审核" : "Review"}</Button>
      </div>
    {/each}
    {#if editing}
      <form class="settings-form draft-form" onsubmit={(event) => { event.preventDefault(); void apply("save"); }}>
        <SettingsField label={zh ? "发布名称" : "Published name"}><input bind:value={editing.name} disabled={busy} /></SettingsField>
        <SettingsField label={zh ? "发布范围" : "Publication scope"}>
          <SelectControl value={scope} ariaLabel={zh ? "发布范围" : "Publication scope"} options={[
            { value: "chat", label: zh ? "会话" : "Conversation" },
            { value: "bot", label: "Bot" },
            { value: "global", label: zh ? "全局" : "Global" }
          ]} onChange={(value) => { scope = value as typeof scope; }} />
        </SettingsField>
        <SettingsField label={zh ? "草稿内容" : "Draft content"} wide><textarea rows="12" bind:value={editing.content} required disabled={busy}></textarea></SettingsField>
        <div class="draft-actions">
          <Button size="compact" disabled={busy} onclick={() => { editing = undefined; }}>{session.text.cancel}</Button>
          <Button size="compact" disabled={busy} danger onclick={() => { deleting = true; }}>{session.text.channelDelete}</Button>
          <Button size="compact" type="submit" disabled={busy || !editing.content.trim()}>{session.text.save}</Button>
          <Button size="compact" variant="primary" disabled={busy || !editing.name.trim() || !editing.content.trim()} onclick={() => void apply("promote")}>{zh ? "发布为技能" : "Publish as skill"}</Button>
        </div>
      </form>
    {/if}
    <form class="settings-form draft-form" onsubmit={(event) => { event.preventDefault(); void saveRules(); }}>
      <strong class="settings-field-wide">{zh ? "草稿生成规则" : "Draft generation rules"}</strong>
      <SettingsField label={zh ? "草稿骨架路径（SKILL.md）" : "Draft outline path (SKILL.md)"} wide>
        <input bind:value={data.skillDrafts.template.skillPath} list="skill-draft-templates" disabled={busy} />
        <small>{zh ? "自动生成需要骨架。只使用骨架的章节标题。" : "Automatic generation requires an outline. Only its section headings are used."}</small>
      </SettingsField>
      <datalist id="skill-draft-templates">
        {#each data.templateSkills as template (template.filePath)}
          <option value={template.filePath}>{template.name}</option>
        {/each}
      </datalist>
      <SettingsField label={zh ? "最少工具调用次数" : "Minimum tool calls"}><input type="number" min="1" required bind:value={data.skillDrafts.autoSave.minToolCalls} disabled={busy} /></SettingsField>
      <SettingsField label={zh ? "自动生成草稿" : "Generate drafts automatically"} element="div"><IosSwitch checked={data.skillDrafts.autoSave.enabled} disabled={busy || !data.skillDrafts.template.skillPath.trim()} ariaLabel={zh ? "自动生成草稿" : "Generate drafts automatically"} onCheckedChange={(checked) => { if (data) data.skillDrafts.autoSave.enabled = checked; }} /></SettingsField>
      <label class="draft-check"><input type="checkbox" bind:checked={data.skillDrafts.autoSave.allowRecoveredToolFailures} disabled={busy} />{zh ? "允许已恢复的工具失败" : "Allow recovered tool failures"}</label>
      <label class="draft-check"><input type="checkbox" bind:checked={data.skillDrafts.autoSave.allowModelRetries} disabled={busy} />{zh ? "允许运行中重试模型" : "Allow model retries"}</label>
      <div class="draft-actions"><Button size="compact" type="submit" disabled={busy}>{zh ? "保存生成规则" : "Save generation rules"}</Button></div>
    </form>
  {/if}
</details>

{#if deleting && editing}
  <AlertDialog open={true} {busy} contentClass="modal-card" labelledBy="skill-draft-delete-title" onOpenChange={(next) => { if (!next) deleting = false; }}>
    <header class="modal-head"><strong id="skill-draft-delete-title">{zh ? "删除技能草稿？" : "Delete skill draft?"}</strong></header>
    <div class="modal-body"><p>{editing.name}</p>{#if error}<p role="alert">{error}</p>{/if}</div>
    <footer class="provider-modal-foot">
      <Button disabled={busy} onclick={() => { deleting = false; }}>{session.text.cancel}</Button>
      <Button danger disabled={busy} onclick={() => void apply("delete")}>{session.text.channelDelete}</Button>
    </footer>
  </AlertDialog>
{/if}

<style>
  .draft-form { padding: 16px; border-top: 1px solid var(--separator); }
  .draft-actions { grid-column: 1 / -1; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
  .draft-check { display: flex; align-items: center; gap: 8px; }
</style>
