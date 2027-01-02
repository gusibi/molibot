<script lang="ts">
  import type { DesktopAgentActivityItem, DesktopAgentItem, DesktopBackgroundJobItem } from "@molibot/desktop-contract";
  import type { Component } from "svelte";
  import type { Translation } from "../i18n";
  import ChatHeader from "./ChatHeader.svelte";
  import TasksSection from "../settings/TasksSection.svelte";
  import MemorySection from "../settings/MemorySection.svelte";
  import InstalledSkillsPane from "./InstalledSkillsPane.svelte";
  import MiniAppsLaunchpad from "../miniapps/MiniAppsLaunchpad.svelte";
  import PlansWorkspace from "../plans/PlansWorkspace.svelte";
  import BackgroundJobsWorkspace from "./BackgroundJobsWorkspace.svelte";
  import SuperMomoWorkspace from "../superMomo/SuperMomoWorkspace.svelte";
  import type { SuperMomoViewState } from "../superMomo/viewState.svelte";
  import type { ChatWorkspacePane } from "./workspace";

  export let agents: DesktopAgentItem[] = [];
  export let activities: DesktopAgentActivityItem[] = [];
  export let activityReady = false;
  export let activityError = "";
  export let focusedAgentId = "";
  export let pane: Exclude<ChatWorkspacePane, "chat">;
  export let copy: Translation;
  export let serviceEndpoint: string | null;
  export let serviceReady: boolean;
  export let serviceError: string;
  export let onRetryService: () => void;
  export let onOpenAgentSettings: (agentId?: string) => void;
  export let onOpenAgentChat: (agentId: string) => void = () => {};
  export let onAutomationUnreadChange: (count: number) => void = () => {};
  export let onOpenMiniApp: (appId: string) => void = () => {};
  /** Opens Settings at the Mini App AI section; the pane only signposts it. */
  export let onOpenMiniAppAiSettings: () => void = () => {};
  /** Hosts the composer; the Skills pane uses it to turn a card into an invocation. */
  export let onTrySkill: (skill: { id: string; name: string; aliases: string[] }) => void = () => {};
  export let formatTime: (iso: string) => string = (iso) => iso;
  export let targetSessionId = "";
  export let targetPlanId = "";
  export let onContinuePlan: (input: { planId: string; sessionId?: string; projectId?: string; resume: boolean }) => void = () => {};
  export let onOpenMemberSession: (input: { sessionId: string; agentId: string; title: string }) => void = () => {};
  export let onOpenBackgroundJobSession: (job: DesktopBackgroundJobItem) => void = () => {};
  export let onOpenSuperMomoSession: (input: { conversationId: string; agentId?: string; projectId?: string }) => void = () => {};
  export let superMomoView: SuperMomoViewState;

  interface AgentStudioProps {
    agents: DesktopAgentItem[];
    activities: DesktopAgentActivityItem[];
    activityReady: boolean;
    activityError: string;
    focusedAgentId: string;
    copy: Translation;
    serviceReady: boolean;
    onOpenAgentSettings: (agentId?: string) => void;
    onOpenAgentChat: (agentId: string) => void;
  }

  let AgentStudioComponent: Component<AgentStudioProps> | null = null;
  let loadingAgentStudio = false;

  $: if (pane === "agents" && !AgentStudioComponent && !loadingAgentStudio) {
    loadingAgentStudio = true;
    void import("./AgentStudioPane.svelte").then((module) => {
      AgentStudioComponent = module.default as Component<AgentStudioProps>;
    }).finally(() => {
      loadingAgentStudio = false;
    });
  }

  $: workspaceTitle = pane === "superMomo" ? copy.superMomoNav : pane === "automations" ? copy.autoTasks : pane === "backgroundJobs" ? copy.backgroundJobsAllTitle : pane === "skills" ? copy.skillsSquare : pane === "memory" ? copy.memory : pane === "miniapps" ? copy.miniAppsNav : pane === "plans" ? copy.planBoardTitle : `${copy.agentsNav} · ${copy.agentOverview}`;
  $: workspaceDescription = copy.agentStudioHint;
</script>

{#key pane}
  <div class="workspace-motion-stage" data-motion-surface="workspace">
  {#if !serviceReady || pane === "agents" || pane === "memory"}<ChatHeader title={workspaceTitle} />{/if}
  {#if pane === "agents"}<p class="workspace-description">{workspaceDescription}</p>{/if}
  
  <div
    class="workspace-scroll"
    class:motion-state-ready={serviceReady}
    class:motion-state-error={!serviceReady && !!serviceError}
    class:motion-state-loading={!serviceReady && !serviceError}
    data-workspace-pane={pane}
  >
    {#if !serviceReady}
      <div class="workspace-empty" role={serviceError ? "alert" : undefined}>
        <p>{serviceError ? copy.workspaceLoadFailed : copy.loading}</p>
        {#if serviceError}<small>{serviceError}</small><button class="secondary-button" type="button" onclick={onRetryService}>{copy.retryLoading}</button>{/if}
      </div>
    {:else if pane === "automations"}
      <TasksSection presentation="workspace" onUnreadChange={onAutomationUnreadChange} />
    {:else if pane === "superMomo"}
      {#key superMomoView}
        <SuperMomoWorkspace {copy} endpoint={serviceEndpoint ?? ""} {serviceReady} {formatTime} onOpenSession={onOpenSuperMomoSession} {activities} view={superMomoView} />
      {/key}
    {:else if pane === "backgroundJobs"}
      <BackgroundJobsWorkspace {copy} endpoint={serviceEndpoint ?? ""} agentId={focusedAgentId} {formatTime} onOpenSession={onOpenBackgroundJobSession} />
    {:else if pane === "skills"}
      <InstalledSkillsPane {copy} {serviceEndpoint} {serviceReady} {onTrySkill} />
    {:else if pane === "memory"}
      <div class="workspace-memory-stage">
        <MemorySection />
      </div>
    {:else if pane === "miniapps"}
      <MiniAppsLaunchpad onOpenApp={onOpenMiniApp} onOpenAiSettings={onOpenMiniAppAiSettings} />
    {:else if pane === "plans"}
      <PlansWorkspace {copy} endpoint={serviceEndpoint ?? ""} {formatTime} {onContinuePlan} {onOpenMemberSession} {targetSessionId} {targetPlanId} />
    {:else if AgentStudioComponent}
      <AgentStudioComponent {agents} {activities} {activityReady} {activityError} {focusedAgentId} {copy} {serviceReady} {onOpenAgentSettings} {onOpenAgentChat} />
    {:else}
      <div class="workspace-empty"><p>{copy.loading}</p></div>
    {/if}
  </div>
  </div>
{/key}
