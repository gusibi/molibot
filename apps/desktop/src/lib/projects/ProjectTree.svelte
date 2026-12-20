<script lang="ts">
  import ArrowRight from "reicon-svelte/icons/ArrowRight";
  import CaretRight from "reicon-svelte/icons/CaretRight";
  import FolderOpen from "reicon-svelte/icons/FolderOpen";
  import FolderPlus from "reicon-svelte/icons/FolderPlus";
  import Pen from "reicon-svelte/icons/Pen";
  import Plus from "reicon-svelte/icons/Plus";
  import Package from "reicon-svelte/icons/Package";
  import Refresh from "reicon-svelte/icons/Refresh";
  import Trash from "reicon-svelte/icons/Trash";
  import { onMount, tick } from "svelte";
  import type { Translation } from "../i18n";
  import ConversationRow from "../chat/ConversationRow.svelte";
  import { projectChatStore } from "./projectChatStore.svelte";
  import { sessionRuntimeKey } from "../chat/sessionStatusDot";
  import GroupHeader from "../chat/GroupHeader.svelte";
  import Dialog from "../components/ui/Dialog.svelte";
  import AlertDialog from "../components/ui/AlertDialog.svelte";
  import { listFlip, listIn, listOut } from "../motion/listMotion";
  import {
    ActivityScheduler,
    documentActivityVisibility,
    projectSessionListActivityPolicy
  } from "../native/activityScheduler";
  import {
    addProject,
    newProjectSession,
    pickProjectDirectory,
    projectsStore,
    removeProject,
    renameProject,
    selectProjectSession,
    refreshProjectSessionList,
    refreshProjectSessionLists,
    renameProjectSession,
    removeProjectSession
  } from "../stores/projects.svelte";

  let {
    copy,
    endpoint,
    expanded,
    activeSessionId = "",
    formatTime,
    onOpen,
    onToggle,
    onActivateSession
  }: {
    copy: Translation;
    endpoint: string;
    expanded: boolean;
    activeSessionId?: string;
    formatTime: (value: string) => string;
    onOpen: () => void;
    onToggle: () => void;
    onActivateSession: () => void;
  } = $props();

  const projectChatState = projectChatStore.state;

  const EXPANSION_KEY = "molibot-desktop-expanded-projects";
  const SESSION_PAGE_SIZE = 10;
  let loadedEndpoint = "";
  let expandedProjects = $state<Record<string, boolean>>(readExpandedProjects());
  let visibleSessionLimits = $state<Record<string, number>>({});
  let adding = $state(false);
  let createStep = $state<"name" | "location">("name");
  let name = $state("");
  let selectedRootPath = $state("");
  let deleteProjectId = $state("");
  let deleteProjectSessions = $state(false);
  let menuProjectId = $state("");
  let renameProjectId = $state("");
  let renameProjectName = $state("");
  let nameInput = $state<HTMLInputElement>();
  let sessionsRefreshing = $state(false);
  let sessionRefreshScheduler: ActivityScheduler | null = null;

  async function refreshProjectSessions(options: { force?: boolean; all?: boolean } = {}): Promise<void> {
    if (!endpoint) return;
    const ids = options.all
      ? projectsStore.projects.map((project) => project.id)
      : projectsStore.projects.filter((project) => expandedProjects[project.id]).map((project) => project.id);
    if (ids.length === 0) return;
    if (options.force) sessionsRefreshing = true;
    try {
      await refreshProjectSessionLists(ids, options.force === true);
    } finally {
      if (options.force) sessionsRefreshing = false;
    }
  }

  onMount(() => {
    // Background tasks create and update project sessions without any chat
    // open in this window, so the sidebar needs a window-aware fallback poll
    // (plus an immediate refresh whenever the user returns to the app).
    sessionRefreshScheduler = new ActivityScheduler(
      projectSessionListActivityPolicy,
      async () => {
        if (!expanded) return;
        await refreshProjectSessions();
      },
      documentActivityVisibility
    );
    sessionRefreshScheduler.start();
    const onWindowFocus = () => {
      if (expanded && endpoint) sessionRefreshScheduler?.wake("manual");
    };
    window.addEventListener("focus", onWindowFocus);
    return () => {
      window.removeEventListener("focus", onWindowFocus);
      sessionRefreshScheduler?.dispose();
      sessionRefreshScheduler = null;
    };
  });

  $effect(() => {
    if (expanded && endpoint) sessionRefreshScheduler?.wake("manual");
  });

  const rowLabels = $derived({
    running: copy.running,
    waitingApproval: copy.waitingApproval,
    completed: copy.completed,
    failed: copy.failed,
    menu: copy.conversationMenu,
    rename: copy.renameConversation,
    delete: copy.deleteConversation,
    copyPath: copy.copySessionPath,
    revealInFinder: copy.openInFinder,
    placeholder: copy.renamePlaceholder,
    deletePrompt: copy.deleteConversationPrompt,
    cancel: copy.cancelAction,
    taskTag: copy.sessionTaskTag
  });

  async function copySessionPath(sessionId: string, projectId: string): Promise<void> {
    const { getDesktopSessionPath } = await import("../api");
    try {
      const path = await getDesktopSessionPath(endpoint, { sessionId, projectId });
      await navigator.clipboard.writeText(path);
    } catch {
      // clipboard unavailable
    }
  }

  async function revealSessionInFinder(sessionId: string, projectId: string): Promise<void> {
    const { revealDesktopSession } = await import("../api");
    try {
      await revealDesktopSession(endpoint, { sessionId, projectId });
    } catch {
      // reveal failed
    }
  }

  $effect(() => {
    if (!menuProjectId) return;
    const closeMenu = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".project-row-menu") || target?.closest(".conv-group-menu")) return;
      menuProjectId = "";
    };
    window.addEventListener("pointerdown", closeMenu, true);
    return () => window.removeEventListener("pointerdown", closeMenu, true);
  });

  function readExpandedProjects(): Record<string, boolean> {
    try {
      const parsed = JSON.parse(localStorage.getItem(EXPANSION_KEY) || "{}");
      return parsed && typeof parsed === "object" ? parsed as Record<string, boolean> : {};
    } catch {
      return {};
    }
  }

  function persistExpandedProjects(): void {
    localStorage.setItem(EXPANSION_KEY, JSON.stringify(expandedProjects));
  }

  $effect(() => {
    if (endpoint === loadedEndpoint) return;
    loadedEndpoint = endpoint;
    projectsStore.endpoint = endpoint;
    if (endpoint) void loadProjects();
  });

  async function loadProjects(): Promise<void> {
    const requestEndpoint = endpoint;
    const { loadDesktopProjects } = await import("../api");
    try {
      const projects = await loadDesktopProjects(requestEndpoint);
      if (endpoint !== requestEndpoint) return;
      projectsStore.projects = projects;
      for (const project of projectsStore.projects) {
        if (expandedProjects[project.id]) void refreshProjectSessionList(project.id, true);
      }
    } catch (cause) {
      projectsStore.error = cause instanceof Error ? cause.message : String(cause);
    }
  }

  function toggleProject(projectId: string): void {
    const open = !expandedProjects[projectId];
    expandedProjects = { ...expandedProjects, [projectId]: open };
    persistExpandedProjects();
    if (open) void refreshProjectSessionList(projectId);
  }

  function showMoreSessions(projectId: string): void {
    visibleSessionLimits = {
      ...visibleSessionLimits,
      [projectId]: (visibleSessionLimits[projectId] ?? SESSION_PAGE_SIZE) + SESSION_PAGE_SIZE
    };
  }

  async function openSession(projectId: string, sessionId: string): Promise<void> {
    await selectProjectSession(sessionId, projectId);
    onActivateSession();
  }

  async function createSession(projectId: string): Promise<void> {
    await newProjectSession(projectId);
    onActivateSession();
  }

  async function beginAdding(): Promise<void> {
    adding = true;
    createStep = "name";
    name = "";
    selectedRootPath = "";
    projectsStore.error = "";
    await tick();
    nameInput?.focus();
  }

  function cancelAdding(): void {
    if (projectsStore.busy === "add" || projectsStore.pickingFolder) return;
    adding = false;
    createStep = "name";
    name = "";
    selectedRootPath = "";
  }

  async function createProject(input: { name: string; rootPath?: string; createDirectory?: boolean }): Promise<void> {
    if (await addProject(input)) {
      const project = projectsStore.projects[0];
      if (project) {
        expandedProjects = { ...expandedProjects, [project.id]: true };
        persistExpandedProjects();
      }
      cancelAdding();
    }
  }

  async function useExistingProjectFolder(): Promise<void> {
    const rootPath = await pickProjectDirectory();
    if (rootPath) selectedRootPath = rootPath;
  }

  function askToRemoveProject(projectId: string): void {
    menuProjectId = "";
    deleteProjectId = projectId;
    deleteProjectSessions = false;
  }

  function askToRenameProject(projectId: string, currentName: string): void {
    menuProjectId = "";
    renameProjectId = projectId;
    renameProjectName = currentName;
  }

  function cancelRenameProject(): void {
    if (projectsStore.busy === "rename-project") return;
    renameProjectId = "";
    renameProjectName = "";
  }

  async function confirmRenameProject(): Promise<void> {
    if (!renameProjectId || !renameProjectName.trim()) return;
    if (await renameProject(renameProjectId, renameProjectName)) cancelRenameProject();
  }

  function cancelRemoveProject(): void {
    if (projectsStore.busy === "delete") return;
    deleteProjectId = "";
    deleteProjectSessions = false;
  }

  async function confirmRemoveProject(): Promise<void> {
    if (!deleteProjectId) return;
    const projectId = deleteProjectId;
    if (!(await removeProject(deleteProjectId, deleteProjectSessions))) return;
    const { [projectId]: _expanded, ...remainingExpanded } = expandedProjects;
    expandedProjects = remainingExpanded;
    persistExpandedProjects();
    cancelRemoveProject();
  }
</script>

<div class="project-tree">
  <div class="sidebar-section-head" class:open={expanded}>
    <button type="button" class="sidebar-section-toggle" aria-expanded={expanded} onclick={onOpen}>
      <Package size={16} weight="Filled" aria-hidden="true" />
      <span>{copy.projects}</span>
    </button>
    <button type="button" class="sidebar-section-caret-btn" aria-expanded={expanded} aria-label={copy.projects} onclick={onToggle}>
      <i class={expanded ? "sidebar-section-caret open project-tree-caret" : "sidebar-section-caret project-tree-caret"} aria-hidden="true"><CaretRight size={12} /></i>
    </button>
    <button type="button" class="sidebar-section-caret-btn sidebar-section-action project-refresh-btn" aria-label={copy.projectRefreshSessions} title={copy.projectRefreshSessions} disabled={sessionsRefreshing} onclick={() => void refreshProjectSessions({ force: true, all: true })}><Refresh class={sessionsRefreshing ? "spin" : ""} size={14} aria-hidden="true" /></button>
    <button type="button" class="sidebar-section-caret-btn sidebar-section-action" aria-label={copy.addProject} title={copy.addProject} onclick={() => void beginAdding()}><Plus size={16} aria-hidden="true" /></button>
  </div>
  {#if expanded}
    <div class="sidebar-tree-children">
    {#each projectsStore.projects as project (project.id)}
      {@const projectSessions = projectsStore.sessionsByProject[project.id] ?? []}
      {@const visibleProjectSessions = projectSessions.slice(0, visibleSessionLimits[project.id] ?? SESSION_PAGE_SIZE)}
      <div class="project-tree-group" in:listIn out:listOut animate:listFlip>
        <GroupHeader label={project.name} icon="folder" open={Boolean(expandedProjects[project.id])} actionLabel={copy.newChat} onAction={() => void createSession(project.id)} menuLabel={copy.conversationMenu} onMenu={() => (menuProjectId = menuProjectId === project.id ? "" : project.id)} onToggle={() => toggleProject(project.id)} />
        {#if menuProjectId === project.id}
          <div class="project-row-menu" role="menu">
            <button type="button" role="menuitem" onclick={() => askToRenameProject(project.id, project.name)}><Pen size={16} aria-hidden="true" /><span>{copy.renameProject}</span></button>
            <button type="button" role="menuitem" class="danger-action" onclick={() => askToRemoveProject(project.id)}><Trash size={16} aria-hidden="true" /><span>{copy.deleteProject}</span></button>
          </div>
        {/if}
        {#if expandedProjects[project.id]}
          {#if projectsStore.sessionListErrors[project.id]}
            <p class="project-tree-state" role="alert">{projectsStore.sessionListErrors[project.id]}</p>
            <button type="button" class="project-more" onclick={() => void refreshProjectSessionList(project.id)}>{copy.retryLoading}</button>
          {/if}
          {#if projectsStore.sessionListLoading[project.id] && projectSessions.length === 0}
            <p class="project-tree-state">…</p>
          {:else if projectSessions.length === 0 && !projectsStore.sessionListErrors[project.id]}
            <p class="project-tree-state">{copy.projectNoSessions}</p>
          {:else}
            {#each visibleProjectSessions as session (session.conversationId)}
              <div class="project-session-motion" in:listIn out:listOut animate:listFlip>
              <ConversationRow
                item={{ title: session.title, updatedAt: session.updatedAt, readOnly: false, taskSession: session.origin === "kanban" }}
                active={activeSessionId === session.conversationId}
                statusDot={$projectChatState.statusDots.get(sessionRuntimeKey("personal", session.conversationId)) ?? null}
                formatTime={formatTime}
                labels={rowLabels}
                onSelect={() => void openSession(project.id, session.conversationId)}
                onRename={(title) => void renameProjectSession(session.conversationId, title, project.id)}
                onDelete={() => void removeProjectSession(session.conversationId, project.id)}
                onCopyPath={() => void copySessionPath(session.conversationId, project.id)}
                onRevealInFinder={() => void revealSessionInFinder(session.conversationId, project.id)}
              />
              </div>
            {/each}
            {#if projectSessions.length > visibleProjectSessions.length}
              <button type="button" class="project-more" onclick={() => showMoreSessions(project.id)}>{copy.more}</button>
            {/if}
          {/if}
        {/if}
      </div>
    {/each}
    </div>
  {/if}
</div>

{#if adding}
  <Dialog open={adding} busy={projectsStore.busy === "add"} contentClass="project-dialog project-create-dialog" labelledBy="project-create-title" onOpenChange={(next) => { if (!next) cancelAdding(); }}>
    <div class="project-dialog-heading"><span class="project-dialog-icon" aria-hidden="true"><FolderPlus weight="Filled" size={20} aria-hidden="true" /></span><div><h2 id="project-create-title">{copy.projectCreateTitle}</h2><p>{createStep === "name" ? copy.projectCreateNameHint : copy.projectChooseLocationHint}</p></div></div>
    {#if createStep === "name"}
      <form onsubmit={(event) => { event.preventDefault(); if (name.trim()) createStep = "location"; }}><label class="project-name-field"><span>{copy.projectName}</span><input bind:this={nameInput} bind:value={name} autocomplete="off" required placeholder={copy.projectNamePlaceholder} /></label><div class="project-form-actions"><button class="secondary-button" type="button" onclick={cancelAdding}>{copy.cancel}</button><button class="primary-button" disabled={!name.trim()}>{copy.continueAction}</button></div></form>
    {:else}
      <div class="project-location-options" aria-label={copy.projectChooseLocation} aria-busy={projectsStore.pickingFolder}><button type="button" class="project-location-option" disabled={projectsStore.busy === "add" || projectsStore.pickingFolder} onclick={() => void createProject({ name: name.trim(), createDirectory: true })}><span class="project-location-icon"><FolderPlus weight="Filled" size={20} aria-hidden="true" /></span><span><strong>{copy.projectCreateFolder}</strong><small>{copy.projectCreateFolderHint}</small></span><ArrowRight size={16} aria-hidden="true" /></button><button type="button" class="project-location-option" disabled={projectsStore.busy === "add" || projectsStore.pickingFolder} onclick={() => void useExistingProjectFolder()}><span class="project-location-icon"><FolderOpen weight="Filled" size={20} aria-hidden="true" /></span><span><strong>{copy.projectUseExistingFolder}</strong><small>{copy.projectUseExistingFolderHint}</small></span><ArrowRight size={16} aria-hidden="true" /></button></div>
      {#if selectedRootPath}<div class="project-selected-location"><FolderOpen weight="Filled" size={20} aria-hidden="true" /><span><small>{copy.projectSelectedLocation}</small><strong>{selectedRootPath}</strong></span></div>{/if}
      <div class="project-form-actions project-location-actions"><button class="secondary-button" type="button" disabled={projectsStore.busy === "add" || projectsStore.pickingFolder} onclick={() => (createStep = "name")}>{copy.back}</button><button class="secondary-button" type="button" disabled={projectsStore.busy === "add" || projectsStore.pickingFolder} onclick={cancelAdding}>{copy.cancel}</button><button class="primary-button" type="button" disabled={!selectedRootPath || projectsStore.busy === "add" || projectsStore.pickingFolder} onclick={() => void createProject({ name: name.trim(), rootPath: selectedRootPath })}>{copy.projectCreateAction}</button></div>
    {/if}
  </Dialog>
{/if}

{#if renameProjectId}
  <Dialog open={Boolean(renameProjectId)} busy={projectsStore.busy === "rename-project"} contentClass="project-dialog" labelledBy="project-rename-title" onOpenChange={(next) => { if (!next) cancelRenameProject(); }}>
    <form onsubmit={(event) => { event.preventDefault(); void confirmRenameProject(); }}>
      <h2 id="project-rename-title">{copy.renameProject}</h2>
      <label class="project-name-field"><span>{copy.projectName}</span><input bind:value={renameProjectName} autocomplete="off" required /></label>
      <div class="project-form-actions">
        <button class="secondary-button" type="button" disabled={projectsStore.busy === "rename-project"} onclick={cancelRenameProject}>{copy.cancel}</button>
        <button class="primary-button" disabled={!renameProjectName.trim() || projectsStore.busy === "rename-project"}>{copy.save}</button>
      </div>
    </form>
  </Dialog>
{/if}

{#if deleteProjectId}
  {@const deleteTarget = projectsStore.projects.find((item) => item.id === deleteProjectId)}
  <AlertDialog open={Boolean(deleteProjectId)} busy={projectsStore.busy === "delete"} contentClass="project-dialog" labelledBy="project-delete-title" onOpenChange={(next) => { if (!next) cancelRemoveProject(); }}>
    <h2 id="project-delete-title">{copy.projectDeleteTitle}</h2>
    {#if deleteTarget}<p><strong>{deleteTarget.name}</strong></p>{/if}
    <p>{copy.projectDeleteNotice}</p>
    <label class="project-delete-option"><input type="checkbox" bind:checked={deleteProjectSessions} disabled={projectsStore.busy === "delete"} /><span>{copy.projectDeleteSessions}</span></label>
    <div class="project-form-actions">
      <button class="secondary-button" type="button" disabled={projectsStore.busy === "delete"} onclick={cancelRemoveProject}>{copy.cancel}</button>
      <button class="error-button" type="button" disabled={projectsStore.busy === "delete"} onclick={() => void confirmRemoveProject()}>{copy.deleteProject}</button>
    </div>
  </AlertDialog>
{/if}

<style>
  .project-tree { min-width: 0; }
  .project-tree-group { position: relative; }
  .project-row-menu { position: absolute; z-index: 20; top: 32px; right: 8px; display: grid; width: 148px; padding: 4px; border: 1px solid var(--separator); border-radius: var(--rounded-sm); background: var(--card-bg); box-shadow: var(--popover-shadow); }
  .project-row-menu button { display: flex; align-items: center; gap: 8px; width: 100%; height: 32px; padding: 0 8px; border: 0; border-radius: var(--rounded-sm); background: transparent; color: var(--label-primary); font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
  .project-row-menu button:hover { background: var(--fill); }
  .project-row-menu button.danger-action { color: var(--danger); }
  .project-tree-state { margin: 0; padding: 6px 8px 6px 32px; color: var(--label-tertiary); font-size: 12px; }
  .project-more { width: 100%; height: 30px; padding: 0 8px 0 32px; border: 0; border-radius: var(--rounded-sm); background: transparent; color: var(--accent); font: inherit; font-size: var(--fs-label); text-align: left; cursor: pointer; }
  .project-more:hover { background: var(--fill); }
  .project-more:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--accent); }
  .project-refresh-btn:disabled { cursor: default; }
  .project-session-motion { min-width: 0; }
</style>
