<script lang="ts">
  import Plus from "reicon-svelte/icons/Plus";
  import Trash from "reicon-svelte/icons/Trash";
  import TriangleWarning from "reicon-svelte/icons/TriangleWarning";
  import X from "reicon-svelte/icons/X";
  import {
    DESKTOP_THINKING_LEVELS,
    type DesktopModelOption,
    type DesktopThinkingSelection
  } from "@molibot/desktop-contract";
  import { DEFAULT_HIDDEN_DIRECTORIES, sanitizeHiddenDirectories } from "@molibot/shared/projectHiddenDirectories";
  import type { DesktopProject, DesktopProjectCustomCommand } from "../api";
  import type { Translation } from "../i18n";
  import { saveProjectSettings, projectsStore } from "../stores/projects.svelte";
  import { modelOptionCopy } from "../presentation";
  import { tablist } from "../a11y/tablist";
  import Dialog from "../components/ui/Dialog.svelte";
  import Button from "../components/ui/Button.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import TasksSection from "../settings/TasksSection.svelte";
  import SettingsField from "../components/ui/SettingsField.svelte";

  export let project: DesktopProject;
  export let copy: Translation;
  export let modelOptions: DesktopModelOption[] = [];
  export let autoAvailable = false;
  export let onClose: () => void;

  let name = project.name;
  let instructions = project.instructions ?? "";
  let modelKey = project.modelKey ?? "";
  let thinkingLevel: "" | DesktopThinkingSelection = project.thinkingLevel ?? "";
  let toolProgress = project.toolProgress ?? "";
  let showReasoning = project.showReasoning ?? "";
  let runLogNotice = project.runLogNotice === undefined ? "" : project.runLogNotice ? "on" : "off";
  let customCommands: DesktopProjectCustomCommand[] = (project.customCommands ?? []).map((command) => ({ ...command }));
  let useCustomHiddenDirectories = project.hiddenDirectories !== undefined;
  let hiddenDirectoriesText = (project.hiddenDirectories ?? []).join("\n");
  let saved = false;
  let commandError = "";
  let activeTab: "general" | "automations" = "general";

  /**
   * The same slug rule the Project store applies before persisting. Normalizing
   * as the owner types keeps the field honest: what the row shows is what `/`
   * will actually list, instead of the server quietly rewriting (or rejecting)
   * the name after a save that reported success.
   */
  function normalizeCommandName(value: string): string {
    return value.trim().toLowerCase().replace(/[^a-z0-9:_-]+/g, "-").replace(/^-+|-+$/g, "");
  }

  /** A row the owner added but never filled in — dropping it is not data loss. */
  function isBlankCommand(command: DesktopProjectCustomCommand): boolean {
    return !command.name.trim() && !command.content.trim() && !command.description?.trim();
  }

  function addCustomCommand(): void {
    customCommands = [...customCommands, { name: "", content: "", description: "" }];
  }

  function removeCustomCommand(index: number): void {
    customCommands = customCommands.filter((_, i) => i !== index);
  }

  function updateCustomCommand(index: number, patch: Partial<DesktopProjectCustomCommand>): void {
    customCommands = customCommands.map((command, i) => (i === index ? { ...command, ...patch } : command));
  }

  function toggleCustomHiddenDirectories(enabled: boolean): void {
    useCustomHiddenDirectories = enabled;
    // Start from the built-in list so customizing is an edit, not a blank-page quiz.
    if (enabled && !hiddenDirectoriesText.trim()) {
      hiddenDirectoriesText = DEFAULT_HIDDEN_DIRECTORIES.join("\n");
    }
  }
  $: thinkingLevelOptions = modelKey
    ? modelOptions.find((model) => model.key === modelKey)?.thinkingLevels ?? DESKTOP_THINKING_LEVELS
    : DESKTOP_THINKING_LEVELS;

  /** Placeholders show an example pattern; i18n strings may lack the trailing ellipsis, so add one when absent (without doubling existing punctuation). */
  function withEllipsis(value: string): string {
    return /[.…。]$/.test(value.trim()) ? value : `${value}…`;
  }

  function thinkingLabel(level: DesktopThinkingSelection): string {
    if (level === "auto") return copy.providerThinkingAuto;
    return {
      off: copy.thinkingOff,
      minimal: copy.thinkingMinimal,
      low: copy.thinkingLow,
      medium: copy.thinkingMedium,
      high: copy.thinkingHigh,
      xhigh: copy.thinkingXHigh,
      max: copy.thinkingMax
    }[level];
  }

  async function save(): Promise<void> {
    // A half-filled command must never be dropped in silence: the store's
    // sanitizer discards any command without a body or with a name that slugs
    // to nothing, so saving "succeeded" while the row vanished on reopen.
    // Refuse the save and say which row needs what instead (issue #28).
    const pending = customCommands.filter((command) => !isBlankCommand(command));
    const invalid = pending.find((command) => !normalizeCommandName(command.name));
    if (invalid) {
      commandError = copy.projectCommandInvalidName;
      return;
    }
    const empty = pending.find((command) => !command.content.trim());
    if (empty) {
      commandError = copy.projectCommandEmptyContent.replace("{name}", normalizeCommandName(empty.name));
      return;
    }
    commandError = "";
    const ok = await saveProjectSettings(project.id, {
      name,
      instructions,
      modelKey: modelKey || null,
      thinkingLevel: thinkingLevel || null,
      toolProgress: (toolProgress || null) as DesktopProject["toolProgress"] | null,
      showReasoning: (showReasoning || null) as DesktopProject["showReasoning"] | null,
      runLogNotice: runLogNotice === "" ? null : runLogNotice === "on",
      customCommands: pending.map((command) => ({
        name: normalizeCommandName(command.name),
        content: command.content,
        description: command.description?.trim() || undefined
      })),
      // `null` clears the Project override and returns to the built-in defaults.
      hiddenDirectories: useCustomHiddenDirectories
        ? sanitizeHiddenDirectories(hiddenDirectoriesText.split(/\r?\n/))
        : null
    });
    if (ok) { saved = true; onClose(); }
  }
</script>

<Dialog open={true} busy={Boolean(projectsStore.busy)} contentClass="project-settings-modal" labelledBy="project-settings-title" describedBy="project-settings-hint" onOpenChange={(next) => { if (!next) onClose(); }}>
  <header class="modal-head">
    <div class="project-settings-head-copy">
      <strong id="project-settings-title">{copy.projectSettings}</strong>
      <p id="project-settings-hint">{copy.projectSettingsHint}</p>
    </div>
    <div class="project-settings-head-actions">
      <div class="project-settings-tabs" role="tablist" aria-label={copy.projectSettings} use:tablist>
        <button id="project-settings-tab-general" class:active={activeTab === "general"} type="button" role="tab" aria-selected={activeTab === "general"} aria-controls="project-settings-panel-general" onclick={() => activeTab = "general"}>{copy.projectGeneralTab}</button>
        <button id="project-settings-tab-automations" class:active={activeTab === "automations"} type="button" role="tab" aria-selected={activeTab === "automations"} aria-controls="project-settings-panel-automations" onclick={() => activeTab = "automations"}>{copy.projectAutomationsTab}</button>
      </div>
      <button class="modal-close" type="button" aria-label={copy.dialogClose} disabled={Boolean(projectsStore.busy)} onclick={onClose}><X size={16} aria-hidden="true" /></button>
    </div>
  </header>
  {#if activeTab === "general"}
    <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
    <form class="project-settings-form" id="project-settings-panel-general" role="tabpanel" aria-labelledby="project-settings-tab-general" onsubmit={(event) => { event.preventDefault(); void save(); }}>
    <div class="modal-body project-settings-body">
      <div class="settings-form project-settings-grid">
        <div class="project-identity-grid settings-field-wide">
          <SettingsField label={copy.projectName}><input bind:value={name} autocomplete="off" required /></SettingsField>
          <SettingsField label={copy.projectPath}><input class="project-path-input" value={project.rootPath} title={project.rootPath} autocomplete="off" spellcheck="false" readonly /></SettingsField>
        </div>
        <SettingsField label={copy.projectInstructions} wide><textarea rows="2" bind:value={instructions} placeholder={withEllipsis(copy.projectInstructionsHint)}></textarea></SettingsField>
        <SettingsField label={copy.projectHiddenDirectories} wide element="div" class="project-hidden-dirs">
          <label class="inline-check project-hidden-dirs-toggle">
            <input type="checkbox" checked={useCustomHiddenDirectories} onchange={(event) => toggleCustomHiddenDirectories((event.currentTarget as HTMLInputElement).checked)} />
            {copy.projectHiddenDirectoriesCustom}
          </label>
          <textarea rows="3" value={useCustomHiddenDirectories ? hiddenDirectoriesText : DEFAULT_HIDDEN_DIRECTORIES.join("\n")} disabled={!useCustomHiddenDirectories} autocomplete="off" spellcheck="false" aria-label={copy.projectHiddenDirectories} oninput={(event) => hiddenDirectoriesText = (event.currentTarget as HTMLTextAreaElement).value}></textarea>
          <small>{copy.projectHiddenDirectoriesHint}</small>
        </SettingsField>
        <div class="project-defaults-card settings-field-wide">
          <div class="project-defaults-primary">
            <SettingsField label={copy.projectDefaultModel}><SelectControl value={modelKey} ariaLabel={copy.projectDefaultModel} options={[{ value: "", label: copy.projectFollowGlobal }, ...modelOptions.map((model) => ({ value: model.key, label: modelOptionCopy(model).name }))]} onChange={(value) => modelKey = value} /></SettingsField>
            <SettingsField label={copy.projectDefaultThinking}><SelectControl value={thinkingLevel} ariaLabel={copy.projectDefaultThinking} options={[{ value: "", label: copy.projectFollowGlobal }, { value: "auto", label: autoAvailable ? copy.providerThinkingAuto : copy.providerThinkingAutoUnavailable, disabled: !autoAvailable }, ...thinkingLevelOptions.map((level) => ({ value: level, label: thinkingLabel(level) }))]} onChange={(value) => thinkingLevel = value as "" | DesktopThinkingSelection} /></SettingsField>
          </div>
          <div class="project-defaults-secondary">
            <SettingsField label={copy.projectToolProgress}><SelectControl value={toolProgress} ariaLabel={copy.projectToolProgress} options={[{ value: "", label: copy.projectFollowGlobal }, { value: "off", label: copy.projectDisplayOff }, { value: "new", label: copy.projectDisplayNew }, { value: "all", label: copy.projectDisplayAll }, { value: "verbose", label: copy.projectDisplayVerbose }]} onChange={(value) => toolProgress = value as typeof toolProgress} /></SettingsField>
            <SettingsField label={copy.projectReasoning}><SelectControl value={showReasoning} ariaLabel={copy.projectReasoning} options={[{ value: "", label: copy.projectFollowGlobal }, { value: "off", label: copy.projectDisplayOff }, { value: "on", label: copy.projectDisplayOn }, { value: "stream", label: copy.projectDisplayStream }, { value: "new", label: copy.projectDisplayNew }]} onChange={(value) => showReasoning = value as typeof showReasoning} /></SettingsField>
            <SettingsField label={copy.projectRunlogNotice}><SelectControl value={runLogNotice} ariaLabel={copy.projectRunlogNotice} options={[{ value: "", label: copy.projectFollowGlobal }, { value: "on", label: copy.projectDisplayOn }, { value: "off", label: copy.projectDisplayOff }]} onChange={(value) => runLogNotice = value} /></SettingsField>
          </div>
        </div>
        <div class="settings-field settings-field-wide project-commands">
          <div class="project-commands-head">
            <div class="project-commands-heading">
              <span class="project-commands-title">{copy.projectCommands}{#if customCommands.length > 0}<em class="project-commands-count">{customCommands.length}</em>{/if}</span>
              <small class="project-commands-hint">{copy.projectCommandsHint}</small>
            </div>
            <Button variant="secondary" class="project-command-add" onclick={addCustomCommand}><Plus size={14} aria-hidden="true" />{copy.projectCommandAdd}</Button>
          </div>
          {#if commandError}<small class="project-commands-error" role="alert"><TriangleWarning weight="Filled" size={12} aria-hidden="true" />{commandError}</small>{/if}
          <div class="project-commands-list">
            {#if customCommands.length === 0}
              <p class="project-commands-empty">{copy.projectCommandsEmpty}</p>
            {/if}
            {#each customCommands as command, index (index)}
              <div class="project-command-row">
                <label class="project-command-label" for={`project-command-name-${index}`}>{copy.projectCommandNameLabel}</label>
                <div class="project-command-slash"><span class="project-command-slash-mark" aria-hidden="true">/</span><input id={`project-command-name-${index}`} class="project-command-name" value={command.name} placeholder={withEllipsis(copy.projectCommandNamePlaceholder)} autocomplete="off" spellcheck="false" autocapitalize="off" autocorrect="off" oninput={(event) => updateCustomCommand(index, { name: (event.currentTarget as HTMLInputElement).value })} onblur={(event) => updateCustomCommand(index, { name: normalizeCommandName((event.currentTarget as HTMLInputElement).value) })} /></div>
                <button class="project-command-remove" type="button" aria-label={copy.projectCommandRemove} title={copy.projectCommandRemove} onclick={() => removeCustomCommand(index)}><Trash size={14} aria-hidden="true" /></button>
                <label class="project-command-label" for={`project-command-desc-${index}`}>{copy.projectCommandDescriptionLabel}</label>
                <input id={`project-command-desc-${index}`} class="project-command-desc" value={command.description ?? ""} placeholder={withEllipsis(copy.projectCommandDescriptionPlaceholder)} autocomplete="off" oninput={(event) => updateCustomCommand(index, { description: (event.currentTarget as HTMLInputElement).value })} />
                <label class="project-command-label project-command-label-top" for={`project-command-content-${index}`}>{copy.projectCommandContentLabel}</label>
                <textarea id={`project-command-content-${index}`} class="project-command-content" rows="2" value={command.content} placeholder={withEllipsis(copy.projectCommandContentPlaceholder)} oninput={(event) => updateCustomCommand(index, { content: (event.currentTarget as HTMLTextAreaElement).value })}></textarea>
              </div>
            {/each}
          </div>
        </div>
      </div>
    </div>
    <footer class="settings-footbar project-settings-foot"><span class="settings-footbar-label project-settings-foot-label" aria-live="polite">{saved ? copy.projectSettingsSaved : projectsStore.error}</span><div class="settings-footbar-actions project-settings-foot-actions"><Button variant="secondary" onclick={onClose}>{copy.cancel}</Button><Button variant="primary" type="submit" disabled={!name.trim() || Boolean(projectsStore.busy)}>{copy.save}</Button></div></footer>
  </form>{:else}<div id="project-settings-panel-automations" class="project-settings-automations" role="tabpanel" aria-labelledby="project-settings-tab-automations"><TasksSection projectId={project.id} presentation="project" /></div>{/if}
</Dialog>
