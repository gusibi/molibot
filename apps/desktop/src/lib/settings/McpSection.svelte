<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { onDestroy, onMount } from "svelte";
  import X from "reicon-svelte/icons/X";
  import AlertDialog from "../components/ui/AlertDialog.svelte";
  import Dialog from "../components/ui/Dialog.svelte";
  import EmptyState from "../components/ui/EmptyState.svelte";
  import SettingsSwitch from "./SettingsSwitch.svelte";
  import SegmentedControl from "../components/ui/SegmentedControl.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import SettingGroup from "../components/ui/SettingGroup.svelte";
  import SettingRow from "../components/ui/SettingRow.svelte";
  import { session } from "../stores/session.svelte";
  import { listFlip, listIn, listOut } from "../motion/listMotion";
  import { parseMcpConfigJson } from "./mcpJsonImport";
  import {
    mcpStore,
    beginMcpEdit,
    beginNewMcp,
    loadMcp,
    oauthMcpLogin,
    oauthMcpLogout,
    reconnectMcp,
    refreshMcpSummary,
    removeMcpServer,
    saveMcpEditor,
    saveMcpJsonBatch,
    stopMcpOauthPoll,
    toggleMcpServer,
    updateMcpEdit
  } from "../stores/mcp.svelte";
  import { ActivityScheduler, documentActivityVisibility, interactiveActivityPolicy } from "../native/activityScheduler";
  import SettingsField from "../components/ui/SettingsField.svelte";
  import SettingsActionMessage from "../components/ui/SettingsActionMessage.svelte";
  import StatusBadge from "../components/ui/StatusBadge.svelte";
  import SettingsLoading from "../components/ui/SettingsLoading.svelte";

  let actionMessage = $derived(mcpStore.actionMessageKey ? session.text[mcpStore.actionMessageKey] : "");
  let deletingMcpServer = $state<NonNullable<typeof mcpStore.mcp>["items"][number] | null>(null);
  let editorMode = $state<"form" | "json">("form");
  let jsonDraft = $state("");
  const parsedJson = $derived(parseMcpConfigJson(jsonDraft));

  const MCP_JSON_EXAMPLE = `{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/dir"]
    }
  }
}`;

  function openNewMcp(): void {
    editorMode = "form";
    jsonDraft = "";
    beginNewMcp();
  }

  function applyParsedToForm(): void {
    const first = parsedJson.servers[0];
    if (!first) return;
    updateMcpEdit((draft) => ({
      ...draft,
      id: first.id,
      name: first.name ?? first.id,
      enabled: first.enabled !== false,
      transport: first.transport,
      toolNamePrefix: first.toolNamePrefix ?? "",
      timeoutMs: first.timeoutMs ?? 120_000,
      command: first.command ?? "",
      url: first.url ?? "",
      argsDraft: (first.args ?? []).join("\n"),
      cwdValue: first.cwdValue ?? "",
      envDraft: first.envValues ? JSON.stringify(first.envValues, null, 2) : "",
      headerDraft: first.headerValues ? JSON.stringify(first.headerValues, null, 2) : "",
      authMode: first.authMode ?? "headers"
    }));
    editorMode = "form";
  }

  function statusLabel(state: string): string {
    if (state === "connected") return session.text.mcpConnected;
    if (state === "connecting") return session.text.mcpConnecting;
    if (state === "error") return session.text.mcpConnectionError;
    if (state === "disabled") return session.text.providerDisabled;
    return session.text.mcpDisconnected;
  }

  function statusTone(state: string): "ready" | "error" | "warning" | "disconnected" {
    if (state === "connected") return "ready";
    if (state === "error") return "error";
    if (state === "connecting") return "warning";
    return "disconnected";
  }

  function authLabel(state: string): string {
    if (state === "authorized") return session.text.mcpAuthAuthorized;
    if (state === "expired") return session.text.mcpAuthExpired;
    if (state === "authorizing") return session.text.mcpAuthAuthorizing;
    if (state === "error") return session.text.mcpAuthError;
    return session.text.mcpAuthUnauthorized;
  }

  /** Open the authorization URL in the system browser (the loopback callback needs it). */
  async function openMcpAuthUrl(value: string): Promise<void> {
    if (!value) return;
    try {
      const url = new URL(value);
      if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(session.text.mcpAuthUrlInvalid);
      if ("__TAURI_INTERNALS__" in window) await invoke("open_external_url", { url: url.href });
      else window.open(url.href, "_blank", "noopener,noreferrer");
    } catch (cause) {
      session.error = cause instanceof Error ? cause.message : String(cause);
    }
  }

  async function handleOauthLogin(id: string, reauthorize: boolean): Promise<void> {
    await openMcpAuthUrl(await oauthMcpLogin(id, reauthorize));
  }

  $effect(() => {
    if (session.serviceReady && session.endpoint) {
      void loadMcp(session.endpoint);
    }
  });

  let statusScheduler: ActivityScheduler | null = null;

  onMount(() => {
    // The runtime retries disconnected servers in the background; poll the
    // summary while this section is visible so recovery appears in place.
    statusScheduler = new ActivityScheduler(
      interactiveActivityPolicy,
      () => refreshMcpSummary(),
      documentActivityVisibility
    );
    statusScheduler.start();
  });

  onDestroy(() => {
    stopMcpOauthPoll();
    statusScheduler?.dispose();
    statusScheduler = null;
  });

  async function handleConfirmDelete(): Promise<void> {
    if (!deletingMcpServer) return;
    const id = deletingMcpServer.id;
    deletingMcpServer = null;
    await removeMcpServer(id);
  }
</script>

{#if !session.serviceReady}
  <SettingGroup><EmptyState title={session.text.mcpUnavailable} icon="plugs-connected" /></SettingGroup>
{:else if mcpStore.loading || !mcpStore.mcp}
  <SettingsLoading />
{:else}
  <SettingGroup title={session.text.mcp} description={`${session.text.mcpTotal}: ${mcpStore.mcp.counts.total} · ${session.text.agentsEnabledCount}: ${mcpStore.mcp.counts.enabled} · ${session.text.mcpStdio}: ${mcpStore.mcp.counts.stdio} · ${session.text.mcpHttp}: ${mcpStore.mcp.counts.http}`}>
    <svelte:fragment slot="action">
      <button class="secondary-button" type="button" disabled={mcpStore.mcpEdit !== null} onclick={openNewMcp}>{session.text.mcpAdd}</button>
    </svelte:fragment>
    {#if mcpStore.mcp.counts.total === 0}
      <EmptyState title={session.text.mcpEmpty} description={session.text.mcpHint} icon="plugs-connected" />
    {:else}
      {#each mcpStore.mcp.items as server (server.id)}
        {@const rowBusy = Boolean(mcpStore.busyIds[server.id])}
        <div class="settings-row mcp-server-row" in:listIn out:listOut animate:listFlip>
          <div class="profile-info">
            <strong>{server.name}</strong>
            {#if server.transport === "stdio"}
              <p>{session.text.mcpStdio} · {session.text.mcpCommand}: {server.command || session.text.unavailable} · {session.text.mcpArgs}: {server.argCount} · {session.text.mcpEnvKeys}: {server.envKeyCount}</p>
            {:else}
              <p>{session.text.mcpHttp} · {session.text.mcpUrl}: {server.url || session.text.unavailable} · {session.text.mcpHeaders}: {server.headerCount}</p>
            {/if}
            {#if server.toolNamePrefix}<p>{session.text.mcpPrefix}: {server.toolNamePrefix}</p>{/if}
            {#if server.connectionState === "connected"}
              {#if (server.toolNames?.length ?? 0) > 0}
                <details class="mcp-tools-detail">
                  <summary>{session.text.mcpLoadedTools}: {server.toolCount}</summary>
                  <ul class="mcp-tool-list">
                    {#each server.toolNames ?? [] as toolName (toolName)}
                      <li class="mcp-tool-name">{toolName}</li>
                    {/each}
                  </ul>
                </details>
              {:else}
                <p>{session.text.mcpLoadedTools}: {server.toolCount}</p>
              {/if}
            {/if}
            {#if server.authMode === "oauth"}<p>{session.text.mcpAuthTitle}: {authLabel(server.authState)}</p>{/if}
            {#if server.lastError}<p class="settings-error-copy">{server.lastError}</p>{/if}
            {#if server.authMode === "oauth" && server.authError}<p class="settings-error-copy">{server.authError}</p>{/if}
          </div>
          <div class="settings-row-actions">
            {#if server.managed}<StatusBadge state="disconnected" label={session.text.mcpManaged} />{/if}
            <StatusBadge state={statusTone(server.connectionState)} label={statusLabel(server.connectionState)} />
            {#if !server.managed}<SettingsSwitch checked={server.enabled} ariaLabel={`${session.text.mcpEnabled}: ${server.name}`} disabled={rowBusy} onCheckedChange={(enabled) => void toggleMcpServer(server.id, enabled)} />{/if}
            {#if server.enabled && server.connectionState !== "connected"}<button class="secondary-button compact-button" type="button" disabled={rowBusy} onclick={() => void reconnectMcp(server.id)}>{rowBusy ? session.text.mcpConnecting : session.text.mcpReconnect}</button>{/if}
            {#if server.authMode === "oauth"}
              {#if server.authState !== "authorized"}<button class="secondary-button compact-button" type="button" disabled={rowBusy} onclick={() => void handleOauthLogin(server.id, false)}>{session.text.mcpAuthSignIn}</button>{/if}
              {#if server.authState === "authorized"}<button class="secondary-button compact-button" type="button" disabled={rowBusy} onclick={() => void handleOauthLogin(server.id, true)}>{session.text.mcpAuthReauthorize}</button>{/if}
              {#if server.authState === "authorized" || server.authState === "expired"}<button class="secondary-button compact-button danger-action" type="button" disabled={rowBusy} onclick={() => void oauthMcpLogout(server.id)}>{session.text.mcpAuthSignOut}</button>{/if}
            {/if}
            {#if !server.managed}
              <button class="secondary-button compact-button" type="button" disabled={rowBusy} onclick={() => { editorMode = "form"; beginMcpEdit(server); }}>{session.text.edit}</button>
              <button class="secondary-button compact-button danger-action" type="button" disabled={rowBusy} onclick={() => (deletingMcpServer = server)}>{session.text.delete}</button>
            {/if}
          </div>
        </div>
      {/each}
    {/if}
  </SettingGroup>
  {#if mcpStore.mcpEdit}
    {@const savedMcp = mcpStore.mcp.items.find((item) => item.id === mcpStore.mcpEdit?.previousId)}
    {@const isJsonMode = mcpStore.mcpEdit.isNew && editorMode === "json"}
    <Dialog open={true} busy={mcpStore.saving} contentClass="entity-editor-dialog" labelledBy="mcp-editor-title" onOpenChange={(next) => { if (!next) mcpStore.mcpEdit = null; }}>
    <form id="desktop-mcp-form" class="entity-editor-form" aria-label={session.text.mcp} onsubmit={(event) => { event.preventDefault(); if (isJsonMode) { if (parsedJson.servers.length > 0 && !parsedJson.error) void saveMcpJsonBatch(parsedJson.servers); } else { void saveMcpEditor(); } }}>
      <header class="entity-editor-head">
        <strong id="mcp-editor-title">{session.text.mcp}</strong>
        {#if mcpStore.mcpEdit.isNew}
          <div class="mcp-editor-mode">
            <SegmentedControl
              value={editorMode}
              ariaLabel={session.text.mcp}
              options={[
                { value: "form", label: session.text.mcpEditorModeForm },
                { value: "json", label: session.text.mcpEditorModeJson }
              ]}
              onChange={(value) => { editorMode = value === "json" ? "json" : "form"; }}
            />
          </div>
        {/if}
        <button class="modal-close" type="button" aria-label={session.text.dialogClose} disabled={mcpStore.saving} onclick={() => (mcpStore.mcpEdit = null)}><X size={16} aria-hidden="true" /></button>
      </header>
      <div class="entity-editor-body">
      {#if isJsonMode}
        <div class="mcp-json-editor">
          <p class="mcp-json-hint">{session.text.mcpJsonHint}</p>
          <SettingsField label={session.text.mcpJsonLabel} wide>
            <textarea
              class="mcp-json-input"
              rows="12"
              value={jsonDraft}
              placeholder={MCP_JSON_EXAMPLE}
              autocomplete="off"
              spellcheck="false"
              oninput={(event) => { jsonDraft = event.currentTarget.value; }}
            ></textarea>
          </SettingsField>
          {#if parsedJson.error}
            <p class="mcp-json-error" role="alert">{parsedJson.error}</p>
          {:else if parsedJson.servers.length > 0}
            <div class="mcp-json-preview">
              <div class="mcp-json-preview-head">
                <strong>{session.text.mcpJsonParsedCount.replace("{count}", String(parsedJson.servers.length))}</strong>
                {#if parsedJson.servers.length === 1}
                  <button class="text-button" type="button" onclick={applyParsedToForm}>{session.text.mcpJsonFillForm}</button>
                {/if}
              </div>
              <ul>
                {#each parsedJson.servers as item (item.id)}
                  <li>
                    <strong>{item.name || item.id}</strong>
                    <code>{item.transport === "stdio" ? `${item.command} ${(item.args ?? []).join(" ")}`.trim() : item.url}</code>
                  </li>
                {/each}
              </ul>
            </div>
          {/if}
        </div>
      {:else}
      <div class="settings-form">
        <SettingsField label={session.text.mcpId}><input value={mcpStore.mcpEdit.id} disabled={!mcpStore.mcpEdit.isNew} autocomplete="off" spellcheck="false" oninput={(event) => updateMcpEdit((draft) => ({ ...draft, id: event.currentTarget.value }))} /></SettingsField>
        <SettingsField label={session.text.mcpName}><input value={mcpStore.mcpEdit.name} autocomplete="off" oninput={(event) => updateMcpEdit((draft) => ({ ...draft, name: event.currentTarget.value }))} /></SettingsField>
        <SettingsField label={session.text.mcpTransport}><SelectControl value={mcpStore.mcpEdit.transport} ariaLabel={session.text.mcpTransport} options={[{ value: "stdio", label: "stdio" }, { value: "http", label: "http" }]} onChange={(value) => updateMcpEdit((draft) => ({ ...draft, transport: value as "stdio" | "http" }))} /></SettingsField>
        <SettingsField label={session.text.mcpTimeout}><input type="number" min="1" max="3600" step="1" required value={(mcpStore.mcpEdit.timeoutMs ?? 120_000) / 1000} oninput={(event) => updateMcpEdit((draft) => ({ ...draft, timeoutMs: Number(event.currentTarget.value) * 1000 }))} /></SettingsField>
        <SettingsField label={session.text.mcpPrefix}><input value={mcpStore.mcpEdit.toolNamePrefix} autocomplete="off" spellcheck="false" oninput={(event) => updateMcpEdit((draft) => ({ ...draft, toolNamePrefix: event.currentTarget.value }))} /></SettingsField>
      </div>
      <div class="provider-inline-options"><div class="inline-switch-row"><span>{session.text.mcpEnabled}</span><SettingsSwitch checked={mcpStore.mcpEdit.enabled} ariaLabel={session.text.mcpEnabled} onCheckedChange={(enabled) => updateMcpEdit((draft) => ({ ...draft, enabled }))} /></div></div>
      {#if mcpStore.mcpEdit.transport === "stdio"}
        <div class="settings-form">
          <SettingsField label={session.text.mcpCommand} wide><input value={mcpStore.mcpEdit.command} autocomplete="off" spellcheck="false" oninput={(event) => updateMcpEdit((draft) => ({ ...draft, command: event.currentTarget.value }))} /></SettingsField>
          <SettingsField label={session.text.mcpArgsReplace} wide><textarea rows="4" value={mcpStore.mcpEdit.argsDraft} placeholder={savedMcp?.argCount ? session.text.mcpPreserveConfigured.replace("{count}", String(savedMcp.argCount)) : session.text.mcpOnePerLine} autocomplete="off" spellcheck="false" oninput={(event) => updateMcpEdit((draft) => ({ ...draft, argsDraft: event.currentTarget.value }))}></textarea>{#if savedMcp?.argCount}<label class="inline-check"><input type="checkbox" checked={Boolean(mcpStore.mcpEdit.clearArgs)} onchange={(event) => updateMcpEdit((draft) => ({ ...draft, clearArgs: event.currentTarget.checked }))} /> {session.text.mcpClearConfigured}</label>{/if}</SettingsField>
          <SettingsField label={session.text.mcpCwdReplace} wide><input type="password" value={mcpStore.mcpEdit.cwdValue ?? ""} placeholder={savedMcp?.cwdConfigured ? session.text.channelSecretConfigured : ""} autocomplete="new-password" spellcheck="false" oninput={(event) => updateMcpEdit((draft) => ({ ...draft, cwdValue: event.currentTarget.value }))} />{#if savedMcp?.cwdConfigured}<label class="inline-check"><input type="checkbox" checked={Boolean(mcpStore.mcpEdit.clearCwd)} onchange={(event) => updateMcpEdit((draft) => ({ ...draft, clearCwd: event.currentTarget.checked }))} /> {session.text.mcpClearConfigured}</label>{/if}</SettingsField>
          <SettingsField label={session.text.mcpEnvReplace} wide><textarea rows="4" value={mcpStore.mcpEdit.envDraft} placeholder={session.text.mcpMapPlaceholder} autocomplete="off" spellcheck="false" oninput={(event) => updateMcpEdit((draft) => ({ ...draft, envDraft: event.currentTarget.value }))}></textarea>{#each savedMcp?.envKeys ?? [] as key (key)}<label class="inline-check"><input type="checkbox" checked={mcpStore.mcpEdit.clearEnvKeys?.includes(key)} onchange={() => updateMcpEdit((draft) => ({ ...draft, clearEnvKeys: draft.clearEnvKeys?.includes(key) ? draft.clearEnvKeys.filter((item) => item !== key) : [...(draft.clearEnvKeys ?? []), key] }))} /> {session.text.mcpClearKey}: {key}</label>{/each}</SettingsField>
        </div>
      {:else}
        <div class="settings-form">
          <SettingsField label={session.text.mcpUrl} wide><input value={mcpStore.mcpEdit.url} autocomplete="off" spellcheck="false" oninput={(event) => updateMcpEdit((draft) => ({ ...draft, url: event.currentTarget.value }))} /></SettingsField>
          <SettingsField label={session.text.mcpAuthMode}><SelectControl value={mcpStore.mcpEdit.authMode ?? "headers"} ariaLabel={session.text.mcpAuthMode} options={[{ value: "headers", label: session.text.mcpAuthModeHeaders }, { value: "oauth", label: session.text.mcpAuthModeOauth }]} onChange={(value) => updateMcpEdit((draft) => ({ ...draft, authMode: value as "headers" | "oauth" }))} /></SettingsField>
          {#if (mcpStore.mcpEdit.authMode ?? "headers") === "oauth"}
            <SettingsField label={session.text.mcpAuthServerMetadataUrl} wide><input value={mcpStore.mcpEdit.authServerMetadataUrl ?? ""} placeholder={session.text.mcpAuthMetadataHint} autocomplete="off" spellcheck="false" oninput={(event) => updateMcpEdit((draft) => ({ ...draft, authServerMetadataUrl: event.currentTarget.value }))} /></SettingsField>
            <SettingsField label={session.text.mcpClientName} wide><input value={mcpStore.mcpEdit.clientName ?? ""} placeholder="Molibot" autocomplete="off" spellcheck="false" oninput={(event) => updateMcpEdit((draft) => ({ ...draft, clientName: event.currentTarget.value }))} /></SettingsField>
          {:else}
            <SettingsField label={session.text.mcpHeadersReplace} wide><textarea rows="4" value={mcpStore.mcpEdit.headerDraft} placeholder={session.text.mcpMapPlaceholder} autocomplete="off" spellcheck="false" oninput={(event) => updateMcpEdit((draft) => ({ ...draft, headerDraft: event.currentTarget.value }))}></textarea>{#each savedMcp?.headerKeys ?? [] as key (key)}<label class="inline-check"><input type="checkbox" checked={mcpStore.mcpEdit.clearHeaderKeys?.includes(key)} onchange={() => updateMcpEdit((draft) => ({ ...draft, clearHeaderKeys: draft.clearHeaderKeys?.includes(key) ? draft.clearHeaderKeys.filter((item) => item !== key) : [...(draft.clearHeaderKeys ?? []), key] }))} /> {session.text.mcpClearKey}: {key}</label>{/each}</SettingsField>
          {/if}
        </div>
      {/if}
      {/if}
      </div>
      <footer class="entity-editor-foot">
        <button class="secondary-button" type="button" disabled={mcpStore.saving} onclick={() => (mcpStore.mcpEdit = null)}>{session.text.cancel}</button>
        {#if isJsonMode}
          <button class="primary-button" type="submit" disabled={mcpStore.saving || Boolean(parsedJson.error) || parsedJson.servers.length === 0}>{mcpStore.saving ? session.text.onboardingProviderSaving : session.text.mcpJsonImportSave}</button>
        {:else}
          <button class="primary-button" type="submit" disabled={mcpStore.saving || !mcpStore.mcpEdit.id.trim() || (mcpStore.mcpEdit.transport === "stdio" ? !mcpStore.mcpEdit.command.trim() : !mcpStore.mcpEdit.url.trim())}>{mcpStore.saving ? session.text.onboardingProviderSaving : session.text.save}</button>
        {/if}
      </footer>
    </form>
    </Dialog>
  {/if}

  {#if deletingMcpServer}
    <AlertDialog
      open={true}
      contentClass="modal-card"
      labelledBy="mcp-delete-title"
      describedBy="mcp-delete-description"
      onOpenChange={(next) => { if (!next) deletingMcpServer = null; }}
    >
      <header class="modal-head"><strong id="mcp-delete-title">{session.text.delete}</strong></header>
      <div class="modal-body"><p id="mcp-delete-description">{session.text.mcpDeleteConfirm}</p></div>
      <footer class="provider-modal-foot">
        <button class="secondary-button" type="button" onclick={() => (deletingMcpServer = null)}>{session.text.cancel}</button>
        <button class="primary-button danger-action" type="button" onclick={() => void handleConfirmDelete()}>{session.text.delete}</button>
      </footer>
    </AlertDialog>
  {/if}

  {#if actionMessage}<SettingsActionMessage message={actionMessage} tone={mcpStore.actionFailed ? "error" : "success"} />{/if}
{/if}
