<script lang="ts">
  import type {
    DesktopMemoryCandidate,
    DesktopMemoryComparison,
    DesktopMemoryDreamAuditItem,
    DesktopMemoryItem
  } from "@molibot/desktop-contract";
  import ArrowRight from "reicon-svelte/icons/ArrowRight";
  import Bookmark from "reicon-svelte/icons/Bookmark";
  import Box from "reicon-svelte/icons/Box";
  import Briefcase from "reicon-svelte/icons/Briefcase";
  import CalendarCheck from "reicon-svelte/icons/CalendarCheck";
  import ChatDots from "reicon-svelte/icons/ChatDots";
  import CheckCircle from "reicon-svelte/icons/CheckCircle";
  import Code from "reicon-svelte/icons/Code";
  import Crosshairs from "reicon-svelte/icons/Crosshairs";
  import Flag from "reicon-svelte/icons/Flag";
  import Heart from "reicon-svelte/icons/Heart";
  import History from "reicon-svelte/icons/History";
  import Inbox from "reicon-svelte/icons/Inbox";
  import InfoCircle from "reicon-svelte/icons/InfoCircle";
  import Layers from "reicon-svelte/icons/Layers";
  import Notebook from "reicon-svelte/icons/Notebook";
  import Pen from "reicon-svelte/icons/Pen";
  import Search from "reicon-svelte/icons/Search";
  import Tag from "reicon-svelte/icons/Tag";
  import Target from "reicon-svelte/icons/Target";
  import TriangleWarning from "reicon-svelte/icons/TriangleWarning";
  import UserCircle from "reicon-svelte/icons/UserCircle";
  import X from "reicon-svelte/icons/X";
  import AngleDown from "reicon-svelte/icons/AngleDown";
  import AngleRight from "reicon-svelte/icons/AngleRight";
  import CaretRight from "reicon-svelte/icons/CaretRight";
  import Tuning from "reicon-svelte/icons/Tuning";
  import type { ReiconComponent } from "../components/ui/iconTypes";
  import SegmentedControl from "../components/ui/SegmentedControl.svelte";
  import IosSwitch from "../components/ui/IosSwitch.svelte";
  import Dialog from "../components/ui/Dialog.svelte";
  import AlertDialog from "../components/ui/AlertDialog.svelte";
  import type { Translation } from "../i18n";
  import { formatTimestamp } from "../presentation";
  import { runDesktopMemoryAction, saveDesktopCorePluginSettings } from "../api";
  import { session, SETTINGS_CHANGED_EVENT, navigateSettings, notifySettingsChanged } from "../stores/session.svelte";
  import {
    memoryStore,
    beginCandidateEdit,
    beginMemoryEdit,
    deleteMemoryItem,
    confirmMemoryCandidate,
    ignoreMemoryCandidate,
    openMemorySource,
    loadMemory,
    refreshMemoryRecords,
    refreshMemoryRejections,
    regenerateMemoryProfile,
    runMemoryDream,
    runMemoryMaintenance,
    saveMemoryItem,
    restoreMemoryState
  } from "../stores/memory.svelte";
  import { compactMemoryText, memoryTopicFor, projectMemoryCenter, splitPendingCandidates, type MemoryTopicId } from "./memoryCenter";
  import SettingsField from "../components/ui/SettingsField.svelte";
  import SettingsActionMessage from "../components/ui/SettingsActionMessage.svelte";
  import StatusBadge from "../components/ui/StatusBadge.svelte";
  import SettingsLoading from "../components/ui/SettingsLoading.svelte";

  type MemoryCenterTab = "overview" | "topics" | "all" | "uncollected";

  let { SwitchControl = IosSwitch }: { SwitchControl?: typeof IosSwitch } = $props();

  let activeTab = $state<MemoryCenterTab>("overview");
  let selectedTopic = $state<MemoryTopicId>("projects");
  let selectedTopicPageId = $state<string | null>(null);
  let allTopicFilter = $state<MemoryTopicId | null>(null);
  let showAllCandidates = $state(false);
  let agentCandidatesOpen = $state(false);
  let advancedOpen = $state(false);
  let profileExpanded = $state(false);

  let comparison = $state<DesktopMemoryComparison | null>(null);
  let comparisonFailed = $state(false);
  let deletingMemory = $state<DesktopMemoryItem | null>(null);

  async function handleConfirmDelete(): Promise<void> {
    if (!deletingMemory) return;
    const item = deletingMemory;
    deletingMemory = null;
    await deleteMemoryItem(item);
  }
  let comparisonRetry = $state(0);
  const comparisonRequired = $derived(needsComparison(memoryStore.candidateEdit));
  const comparisonReady = $derived(!comparisonRequired || Boolean(
    comparison && comparison.originals.length
      && comparison.candidateId === memoryStore.candidateEdit?.id
      && comparison.candidateUpdatedAt === memoryStore.candidateEdit?.updatedAt,
  ));
  const keepOnly = $derived(comparisonRequired && comparisonReady && Boolean(comparison?.originals.some(original => !original.available)));

  function needsComparison(candidate: DesktopMemoryCandidate | null): boolean {
    return Boolean(candidate?.supersedesMemoryId || candidate?.disputesMemoryId);
  }

  $effect(() => {
    const candidate = memoryStore.candidateEdit;
    const endpoint = session.endpoint;
    comparisonRetry;
    comparison = null;
    comparisonFailed = false;
    if (!candidate || !endpoint || !needsComparison(candidate)) return;
    const { id, updatedAt } = candidate;
    let disposed = false;
    void runDesktopMemoryAction(endpoint, { action: "compare-candidate", id, expectedUpdatedAt: updatedAt }).then(response => {
      if (disposed) return;
      if (response.comparison?.candidateId !== id || response.comparison.candidateUpdatedAt !== updatedAt) {
        comparisonFailed = true;
        return;
      }
      comparison = response.comparison;
    }).catch(() => {
      if (!disposed) comparisonFailed = true;
    });
    return () => { disposed = true; };
  });

  function reviewCandidate(candidate: DesktopMemoryCandidate) {
    if (needsComparison(candidate)) beginCandidateEdit(candidate);
    else void confirmMemoryCandidate(candidate);
  }

  const MEMORY_EXTRACTION_MINUTE_PRESETS = [1, 1.5, 2, 3, 5] as const;

  let idleExtractionInput = $state("1.5");
  let idleExtractionSaving = $state(false);
  let idleExtractionMessage = $state("");
  let idleExtractionError = $state("");
  let syncedIdleExtractionMinutes = $state<number | null>(null);

  $effect(() => {
    const serverMinutes = memoryStore.memory?.idleExtractionMinutes;
    if (typeof serverMinutes === "number" && Number.isFinite(serverMinutes) && serverMinutes !== syncedIdleExtractionMinutes) {
      syncedIdleExtractionMinutes = serverMinutes;
      idleExtractionInput = String(serverMinutes);
    }
  });

  function sanitizeIdleExtractionInput(raw: string): number | null {
    const parsed = Number(raw.trim());
    if (!Number.isFinite(parsed) || parsed < 0.5 || parsed > 120) return null;
    return Math.round(parsed * 10) / 10;
  }

  const parsedIdleExtractionDraft = $derived(sanitizeIdleExtractionInput(idleExtractionInput));
  const idleExtractionDirty = $derived(
    parsedIdleExtractionDraft !== null &&
      parsedIdleExtractionDraft !== (memoryStore.memory?.idleExtractionMinutes ?? 1.5)
  );

  async function saveIdleExtractionDelay(): Promise<void> {
    if (!session.endpoint || idleExtractionSaving) return;
    const minutes = sanitizeIdleExtractionInput(idleExtractionInput);
    if (minutes === null) {
      idleExtractionError = session.text.memoryIdleExtractionInvalid;
      idleExtractionMessage = "";
      return;
    }
    idleExtractionSaving = true;
    idleExtractionError = "";
    idleExtractionMessage = "";
    try {
      await saveDesktopCorePluginSettings(session.endpoint, "memory", {
        idleExtractionMinutes: minutes
      });
      syncedIdleExtractionMinutes = minutes;
      idleExtractionInput = String(minutes);
      idleExtractionMessage = session.text.memoryIdleExtractionSaved.replace("{minutes}", String(minutes));
      notifySettingsChanged();
      await loadMemory(session.endpoint);
    } catch (error) {
      idleExtractionError = error instanceof Error ? error.message : String(error);
    } finally {
      idleExtractionSaving = false;
    }
  }

  const center = $derived(projectMemoryCenter(memoryStore.items, memoryStore.candidates, memoryStore.profile));
  const topicPageItems = $derived(
    memoryStore.items
      .filter((item) => (item.nodeKind === "topic" || item.type === "topic") && item.state !== "archived")
      .slice()
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  );
  const selectedTopicPage = $derived(
    selectedTopicPageId ? topicPageItems.find((item) => item.id === selectedTopicPageId) ?? null : null
  );
  const selectedTopicData = $derived(center.topics.find((topic) => topic.id === selectedTopic) ?? center.topics[0]);
  const candidateGroups = $derived(splitPendingCandidates(center.pendingCandidates));
  const visibleOwnerCandidates = $derived(showAllCandidates ? candidateGroups.aboutOwner : candidateGroups.aboutOwner.slice(0, 3));
  const filteredAllItems = $derived(allTopicFilter ? memoryStore.items.filter((item) => memoryTopicFor(item) === allTopicFilter) : memoryStore.items);
  const filteredMemoryRejections = $derived(
    memoryStore.rejections.filter((item) => !memoryStore.rejectionQuery.trim() || [item.reason, item.content, item.channel, item.externalUserId, item.tags.join(",")].join("\n").toLowerCase().includes(memoryStore.rejectionQuery.trim().toLowerCase()))
  );
  const topicCopy = $derived<Record<MemoryTopicId, { label: string; description: string; icon: ReiconComponent }>>({
    projects: { label: session.text.memoryTopicProjects, description: session.text.memoryTopicProjectsHint, icon: Briefcase },
    technology: { label: session.text.memoryTopicTechnology, description: session.text.memoryTopicTechnologyHint, icon: Code },
    design: { label: session.text.memoryTopicDesign, description: session.text.memoryTopicDesignHint, icon: Pen },
    wellness: { label: session.text.memoryTopicWellness, description: session.text.memoryTopicWellnessHint, icon: Heart },
    content: { label: session.text.memoryTopicContent, description: session.text.memoryTopicContentHint, icon: Notebook },
    habits: { label: session.text.memoryTopicHabits, description: session.text.memoryTopicHabitsHint, icon: CalendarCheck }
  });

  $effect(() => {
    if (session.serviceReady && session.endpoint && session.endpoint !== memoryStore.endpoint) void loadMemory(session.endpoint);
  });

  $effect(() => {
    const handleSettingsChanged = () => {
      if (session.serviceReady && session.endpoint) void loadMemory(session.endpoint);
    };
    window.addEventListener(SETTINGS_CHANGED_EVENT, handleSettingsChanged);
    return () => window.removeEventListener(SETTINGS_CHANGED_EVENT, handleSettingsChanged);
  });

  $effect(() => {
    const memoryId = localStorage.getItem("molibot-desktop-memory-focus") ?? "";
    if (!memoryId || memoryStore.items.length === 0) return;
    const item = memoryStore.items.find((candidate) => candidate.id === memoryId);
    localStorage.removeItem("molibot-desktop-memory-focus");
    if (!item) return;
    activeTab = "all";
    void beginMemoryEdit(item);
  });

  function replaceCount(template: string, count: number): string {
    return template.replace("{count}", String(count));
  }

  function profileMetaText(): string {
    const meta = center.profileMeta?.stablePreferences;
    if (!meta) return replaceCount(session.text.memoryProfileFallbackMeta, center.summarySourceCount);
    return session.text.memoryUnderstandingMeta
      .replace("{count}", String(meta.selectedCount))
      .replace("{scanned}", String(meta.scannedCount))
      .replace("{excluded}", String(meta.excludedCount))
      .replace("{truncated}", meta.truncated ? session.text.yes : session.text.no);
  }

  function formatMemoryDate(value: string | undefined, locale: string): string {
    if (!value) return session.text.unavailable;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    const days = Math.max(0, Math.floor((Date.now() - date.getTime()) / 86_400_000));
    if (days === 0) return session.text.memoryToday;
    if (days === 1) return session.text.memoryYesterday;
    if (days < 7) return replaceCount(session.text.memoryDaysAgo, days);
    return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(date);
  }

  function confidenceLabel(item: DesktopMemoryItem, copy: Translation): string {
    if (typeof item.confidence === "number") return item.confidence >= 0.8 ? copy.memoryConfidenceHigh : item.confidence >= 0.55 ? copy.memoryConfidenceMedium : copy.memoryConfidenceLow;
    const sourceCount = item.sources?.length ?? 0;
    return sourceCount > 1 ? replaceCount(copy.memorySourcesCount, sourceCount) : copy.memoryStoredFact;
  }

  function factIcon(item: DesktopMemoryItem): ReiconComponent {
    if (item.type === "task") return Target;
    if (item.type === "skill") return Layers;
    if (item.type === "event") return Flag;
    if (item.type === "user_preference") return Heart;
    return Bookmark;
  }

  function openTopicMemories(topic: MemoryTopicId): void {
    allTopicFilter = topic;
    activeTab = "all";
  }

  function openTopicPage(item: DesktopMemoryItem): void {
    selectedTopicPageId = item.id;
    activeTab = "topics";
  }

  function dreamActionLabel(item: DesktopMemoryDreamAuditItem, copy: Translation): string {
    if (item.status === "rejected") return copy.memoryDreamStatusRejected;
    switch (item.action) {
      case "rewrite": return copy.memoryDreamActionRewrite;
      case "merge": return copy.memoryDreamActionMerge;
      case "archive": return copy.memoryDreamActionArchive;
      case "upsert_topic": return copy.memoryDreamActionTopic;
      case "propose_review": return copy.memoryDreamActionReview;
      default: return copy.memoryDreamActionKeep;
    }
  }

  const dreamBusy = $derived(memoryStore.busyAction === "dream" || memoryStore.busyAction === "dream-dry-run");
  const dreamAuditItems = $derived(
    (memoryStore.dreamReport?.audit ?? []).filter((entry) => entry.action !== "keep" || entry.status === "rejected")
  );
  const dreamStats = $derived(
    memoryStore.dreamReport
      ? [
          { label: session.text.memoryDreamStatScanned, value: memoryStore.dreamReport.scannedCount, emphasis: false },
          { label: session.text.memoryDreamStatSelected, value: memoryStore.dreamReport.selectedCount, emphasis: false },
          { label: session.text.memoryDreamStatRewritten, value: memoryStore.dreamReport.rewrittenCount, emphasis: memoryStore.dreamReport.rewrittenCount > 0 },
          { label: session.text.memoryDreamStatMerged, value: memoryStore.dreamReport.mergedCount, emphasis: memoryStore.dreamReport.mergedCount > 0 },
          { label: session.text.memoryDreamStatTopics, value: memoryStore.dreamReport.topicUpsertedCount, emphasis: memoryStore.dreamReport.topicUpsertedCount > 0 },
          { label: session.text.memoryDreamStatArchived, value: memoryStore.dreamReport.archivedCount, emphasis: memoryStore.dreamReport.archivedCount > 0 },
          { label: session.text.memoryDreamStatProposed, value: memoryStore.dreamReport.proposedReviewCount, emphasis: memoryStore.dreamReport.proposedReviewCount > 0 }
        ]
      : []
  );
</script>

{#snippet vectorStatus(item: DesktopMemoryItem)}
  <StatusBadge state={item.hasEmbedding === true ? "ready" : "disconnected"} label={item.hasEmbedding === true ? session.text.memoryVectorPresent : item.hasEmbedding === false ? session.text.memoryVectorMissing : session.text.memoryVectorUnknown} />
{/snippet}

{#snippet panelHeading(Icon: ReiconComponent, title: string, hint: string)}
  <div class="memory-panel-title-wrap">
    <i aria-hidden="true"><Icon size={15} /></i>
    <h4>{title}</h4>
    <button class="memory-panel-info-icon" type="button" aria-label={hint}><InfoCircle size={13} aria-hidden="true" /></button>
    <span class="memory-panel-tooltip" role="tooltip">{hint}</span>
  </div>
{/snippet}

{#if !session.serviceReady}
  <div class="settings-card"><div class="settings-row"><p>{session.text.memoryUnavailable}</p></div></div>
{:else if memoryStore.loading || !memoryStore.memory}
  <SettingsLoading variant="card" />
{:else}
  <section class="memory-center-shell" aria-label={session.text.memory}>
    <div class="memory-center-toolbar">
      <SegmentedControl
        class="memory-center-tabs"
        role="tablist"
        ariaLabel={session.text.memoryCenterViews}
        value={activeTab}
        options={[
          { value: "overview", label: session.text.memoryOverview },
          { value: "topics", label: session.text.memoryTopics },
          { value: "all", label: session.text.memoryAll },
          { value: "uncollected", label: session.text.memoryRejections }
        ]}
        onChange={(next) => {
          activeTab = next;
          if (next === "uncollected") void refreshMemoryRejections();
        }}
      />
    </div>
    <div class="memory-center-utilities">      <span class="memory-runtime-state" data-enabled={memoryStore.memory.enabled}>
        <i aria-hidden="true">{#if memoryStore.memory.enabled}<CheckCircle weight="Filled" size={13} />{:else}<TriangleWarning size={13} />{/if}</i>
        {memoryStore.memory.enabled ? session.text.memoryEnabledStatus : session.text.memoryDisabledStatus}
      </span>
      <button class="text-button" type="button" onclick={() => navigateSettings("embeddingModels")}>
        <Box size={13} aria-hidden="true" />{session.text.embeddingModels}
      </button>
      <button class="text-button memory-advanced-button" type="button" onclick={() => advancedOpen = true}>
        <Tuning size={13} aria-hidden="true" />{session.text.memoryAdvanced}<span class="memory-toolbar-pill">{session.text.memoryIdleExtractionCurrent.replace("{minutes}", String(memoryStore.memory?.idleExtractionMinutes ?? 1.5))}</span>
      </button>
    </div>

    {#if activeTab === "overview"}
      <div class="memory-overview" data-memory-view="overview">
        <header class="memory-profile-intro">
          <i aria-hidden="true"><UserCircle size={17} /></i>
          <div class="memory-profile-copy">
            <div class="memory-profile-head">
              <h3>{session.text.memoryUnderstandingTitle}</h3>
              <button
                class="text-button"
                type="button"
                disabled={Boolean(memoryStore.busyAction)}
                onclick={() => void regenerateMemoryProfile()}
              >
                {memoryStore.busyAction === "profile-regenerate" ? session.text.memoryProfileRegenerating : session.text.memoryProfileRegenerate}
              </button>
            </div>
            <p id="memory-profile-text">{center.summary ? (profileExpanded || center.summary.length <= 260 ? center.summary : compactMemoryText(center.summary, 260)) : session.text.memoryUnderstandingEmpty}</p>
            {#if center.summary}
              {#if center.summary.length > 260}
                <button class="text-button memory-profile-toggle" type="button" aria-expanded={profileExpanded} aria-controls="memory-profile-text" onclick={() => profileExpanded = !profileExpanded}>{profileExpanded ? session.text.memoryProfileCollapse : session.text.memoryProfileExpand}<AngleDown size={12} aria-hidden="true" /></button>
              {/if}
              {#if profileExpanded || center.summary.length <= 260}<span class="memory-profile-meta"><ChatDots size={11} aria-hidden="true" />{profileMetaText()}</span>{/if}
            {/if}
          </div>
        </header>

          {#if center.pendingCandidates.length > 0}
        <details class="memory-overview-panel memory-pending-panel">
          <summary class="memory-review-summary"><Inbox size={15} aria-hidden="true" /><strong>{session.text.memoryPendingReview}</strong><span>{center.pendingCandidates.length}</span><span class="memory-review-open">{session.text.memoryReviewQueue}</span><AngleDown size={12} aria-hidden="true" /></summary>
          {#if memoryStore.candidateActionError}
            <p class="memory-candidate-error" role="alert">{memoryStore.candidateActionError}</p>
          {/if}
            {#snippet candidateRow(candidate: DesktopMemoryCandidate)}
              <article>
                <button class="memory-candidate-copy" type="button" onclick={() => beginCandidateEdit(candidate)}>
                  <strong>{compactMemoryText(candidate.value, 92)}</strong>
                  <span>{session.text.memoryRecordedAt} {formatMemoryDate(candidate.updatedAt, session.locale)}</span>
                </button>
                <div>
                  <button class="secondary-button" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => reviewCandidate(candidate)}>{needsComparison(candidate) ? session.text.memoryCandidateReviewExisting : candidate.skillDraftSuggestion ? session.text.memorySkillDraftConfirm : session.text.memoryCandidateConfirm}</button>
                  <button class="secondary-button" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => void ignoreMemoryCandidate(candidate)}>{session.text.memoryCandidateInaccurate}</button>
                </div>
              </article>
            {/snippet}
            {#if candidateGroups.aboutOwner.length > 3}<div class="memory-review-controls"><button class="text-button" type="button" onclick={() => showAllCandidates = !showAllCandidates}>{showAllCandidates ? session.text.memoryViewLess : session.text.memoryViewAll}</button></div>{/if}

              {#if candidateGroups.aboutOwner.length > 0}
                {#if candidateGroups.agentLearnings.length > 0}
                  <p class="memory-candidate-group-label">{session.text.memoryCandidateGroupOwner}</p>
                {/if}
                <div class="memory-candidate-list">
                  {#each visibleOwnerCandidates as candidate (candidate.id)}
                    {@render candidateRow(candidate)}
                  {/each}
                </div>
              {/if}
              {#if candidateGroups.agentLearnings.length > 0}
                <button class="memory-candidate-group-toggle" type="button" aria-expanded={agentCandidatesOpen} onclick={() => agentCandidatesOpen = !agentCandidatesOpen}>
                  {#if agentCandidatesOpen}<AngleDown size={11} aria-hidden="true" />{:else}<AngleRight size={11} aria-hidden="true" />{/if}
                  <span>{session.text.memoryCandidateGroupAgent}</span>
                  <small>{candidateGroups.agentLearnings.length}</small>
                </button>
                {#if agentCandidatesOpen}
                  <div class="memory-candidate-list">
                    {#each candidateGroups.agentLearnings as candidate (candidate.id)}
                      {@render candidateRow(candidate)}
                    {/each}
                  </div>
                {/if}
              {/if}

          </details>
        {/if}

        <section class="memory-overview-panel memory-dream-panel" aria-label={session.text.memoryDreamTitle}>
          <header class="memory-dream-head">
            <div class="memory-dream-title-group">
              <i aria-hidden="true"><Layers size={15} /></i>
              <div class="memory-dream-copy">
                <h4>{session.text.memoryDreamTitle}</h4>
                <p>{session.text.memoryDreamHint}</p>
              </div>
            </div>
            <div class="memory-dream-actions">
              <button
                class="text-button"
                type="button"
                disabled={Boolean(memoryStore.busyAction)}
                onclick={() => void runMemoryDream({ force: true, dryRun: true })}
              >
                {session.text.memoryDreamDryRun}
              </button>
              <button
                class="secondary-button compact-button"
                type="button"
                disabled={Boolean(memoryStore.busyAction)}
                onclick={() => void runMemoryDream({ force: true, dryRun: false })}
              >
                {session.text.memoryDream}
              </button>
            </div>
          </header>

          {#if dreamBusy}
            <p class="memory-dream-status" role="status">
              {memoryStore.busyAction === "dream-dry-run" ? session.text.memoryDreamDryRunRunning : session.text.memoryDreamRunning}
            </p>
          {:else if memoryStore.dreamError}
            <p class="memory-dream-error" role="alert">{memoryStore.dreamError}</p>
          {:else if memoryStore.dreamReport}
            {@const report = memoryStore.dreamReport}
            <div class="memory-dream-report">
              <div class="memory-dream-banner" data-dry-run={report.dryRun}>
                <span>
                  {#if report.status === "skipped"}
                    {session.text.memoryDreamSkippedBanner}
                  {:else if report.dryRun}
                    {session.text.memoryDreamDryRunBanner}
                  {:else}
                    {session.text.memoryDreamAppliedBanner}
                  {/if}
                </span>
                {#if report.dryRun && dreamAuditItems.length > 0}
                  <button
                    class="text-button"
                    type="button"
                    disabled={Boolean(memoryStore.busyAction)}
                    onclick={() => void runMemoryDream({ force: true, dryRun: false })}
                  >
                    {session.text.memoryDreamApply}
                  </button>
                {/if}
              </div>

              <dl class="memory-dream-stats">
                {#each dreamStats as stat (stat.label)}
                  <div class:emphasis={stat.emphasis}>
                    <dt>{stat.label}</dt>
                    <dd class="tnum">{stat.value}</dd>
                  </div>
                {/each}
              </dl>

              {#if dreamAuditItems.length > 0}
                <ul class="memory-dream-audit">
                  {#each dreamAuditItems as entry, index (`${entry.action}-${entry.memoryIds.join(",")}-${index}`)}
                    <li data-action={entry.action} data-status={entry.status}>
                      <span class="memory-dream-action">{dreamActionLabel(entry, session.text)}</span>
                      <div class="memory-dream-detail">
                        {#if entry.title || entry.path}
                          <div class="memory-dream-target">
                            {#if entry.title}<strong>{entry.title}</strong>{/if}
                            {#if entry.path}<code>{entry.path}</code>{/if}
                          </div>
                        {/if}
                        {#if entry.preview}<p class="memory-dream-preview">{compactMemoryText(entry.preview, 140)}</p>{/if}
                        <span>{entry.reason}</span>
                      </div>
                    </li>
                  {/each}
                </ul>
              {:else}
                <p class="memory-dream-empty">
                  {session.text.memoryDreamNoChanges.replace("{selected}", String(report.selectedCount))}
                </p>
              {/if}
            </div>
          {/if}
        </section>

        <div class="memory-overview-grid">
          {#if topicPageItems.length > 0}
          <section class="memory-overview-panel">
            <header>{@render panelHeading(Notebook, session.text.memoryTopicPagesOverview, session.text.memoryTopicPagesOverviewHint)}<button type="button" onclick={() => { selectedTopicPageId = topicPageItems[0].id; activeTab = "topics"; }}>{session.text.memoryViewAll}</button></header>

              <ul class="memory-reading-list">
                {#each topicPageItems.slice(0, 5) as item (item.id)}
                  <li><button type="button" onclick={() => openTopicPage(item)}><span><strong>{item.title || item.subject || item.path}</strong> · {compactMemoryText(item.content, 72)}</span><i aria-hidden="true"><CaretRight size={11} /></i></button></li>
                {/each}
              </ul>

          </section>
          {/if}

          {#if center.currentFocus.length > 0}
          <section class="memory-overview-panel">
            <header>{@render panelHeading(Crosshairs, session.text.memoryCurrentFocus, session.text.memoryCurrentFocusHint)}</header>

              <ul class="memory-reading-list">
                {#each center.currentFocus as item (item.id)}
                  <li><button type="button" onclick={() => void beginMemoryEdit(item)}>{compactMemoryText(item.content, 92)}<i aria-hidden="true"><CaretRight size={11} /></i></button></li>
                {/each}
              </ul>

          </section>
          {/if}

          {#if center.attentionItems.length > 0}
          <section class="memory-overview-panel">
            <header>{@render panelHeading(TriangleWarning, session.text.memoryNeedsAttention, session.text.memoryNeedsAttentionHint)}</header>

              <ul class="memory-reading-list">
                {#each center.attentionItems as item (item.id)}
                  <li><button type="button" onclick={() => void beginMemoryEdit(item)}>{compactMemoryText(item.content, 72)}</button>{#if (item.state === "disputed" || item.state === "dormant") && !item.privacySuppressed}<button class="secondary-button compact-button" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => void restoreMemoryState(item)}>{session.text.memoryRestoreState}</button>{/if}</li>
                {/each}
              </ul>

          </section>
          {/if}

          {#if center.recentItems.length > 0}
          <section class="memory-overview-panel">
            <header>{@render panelHeading(History, session.text.memoryRecent, session.text.memoryRecentHint)}<button type="button" onclick={() => activeTab = "all"}>{session.text.memoryViewAll}</button></header>

              <ol class="memory-recent-list">
                {#each center.recentItems.slice(0, 3) as item (item.id)}
                  <li><button type="button" onclick={() => void beginMemoryEdit(item)}><span>{compactMemoryText(item.content, 70)}</span><time>{formatMemoryDate(item.updatedAt, session.locale)}</time></button></li>
                {/each}
              </ol>

          </section>
          {/if}

          {#if center.stablePreferences.length > 0}
          <section class="memory-overview-panel">
            <header>{@render panelHeading(Heart, session.text.memoryStablePreferences, session.text.memoryStablePreferencesHint)}<button type="button" onclick={() => activeTab = "all"}>{session.text.memoryViewAll}</button></header>

              <ul class="memory-reading-list">
                {#each center.stablePreferences.slice(0, 3) as item (item.id)}
                  <li><button type="button" onclick={() => void beginMemoryEdit(item)}>{compactMemoryText(item.content, 110)}<CaretRight size={11} aria-hidden="true" /></button></li>
                {/each}
              </ul>

          </section>
          {/if}

        </div>
      </div>
    {:else if activeTab === "topics"}
      <div class="memory-topic-workspace" data-memory-view="topics">
        <aside class="memory-topic-list" aria-label={session.text.memoryTopics}>
          {#if topicPageItems.length > 0}
            <p class="memory-topic-list-heading">{session.text.memoryTopicPagesHeading} ({topicPageItems.length})</p>
            {#each topicPageItems as page (page.id)}
              <button
                type="button"
                class:active={selectedTopicPageId === page.id}
                aria-current={selectedTopicPageId === page.id ? "true" : undefined}
                onclick={() => { selectedTopicPageId = page.id; }}
              >
                <i aria-hidden="true"><Notebook size={16} /></i>
                <span>
                  <strong>{page.title || page.subject || page.path}</strong>
                  <small>{formatMemoryDate(page.updatedAt, session.locale)}</small>
                </span>
              </button>
            {/each}
            <p class="memory-topic-list-heading">{session.text.memoryTopicDomainsHeading}</p>
          {/if}
          {#each center.topics as topic (topic.id)}
            {@const TopicIcon = topicCopy[topic.id].icon}
            <button type="button" class:active={!selectedTopicPageId && selectedTopic === topic.id} aria-current={!selectedTopicPageId && selectedTopic === topic.id ? "true" : undefined} onclick={() => { selectedTopicPageId = null; selectedTopic = topic.id; }}>
              <i aria-hidden="true"><TopicIcon size={16} /></i>
              <span><strong>{topicCopy[topic.id].label}</strong><small>{replaceCount(session.text.memoryTopicCount, topic.items.length)} · {formatMemoryDate(topic.updatedAt, session.locale)}</small></span>
            </button>
          {/each}
        </aside>

        <section class="memory-topic-detail">
          {#if selectedTopicPage}
            <header class="memory-topic-heading">
              <div>
                <p>{selectedTopicPage.path ?? session.text.memoryTopicPagesHeading}</p>
                <h3>{selectedTopicPage.title || selectedTopicPage.subject}</h3>
                <span>{selectedTopicPage.content}</span>
              </div>
              <button class="secondary-button" type="button" onclick={() => void beginMemoryEdit(selectedTopicPage)}>{session.text.memoryTopicPageEdit}</button>
            </header>

            {#if selectedTopicPage.detail}
              <section class="memory-topic-page-body">
                <h4>{session.text.memoryTopicPageDetail}</h4>
                <pre class="memory-topic-page-markdown">{selectedTopicPage.detail}</pre>
              </section>
            {/if}

            {#if selectedTopicPage.evidenceSummary}
              <section class="memory-agent-summary">
                <h4>{session.text.memoryTopicPageEvidence}</h4>
                <p>{selectedTopicPage.evidenceSummary}</p>
              </section>
            {/if}

            {#if selectedTopicPage.links && selectedTopicPage.links.length > 0}
              <section class="memory-agent-summary">
                <h4>{session.text.memoryTopicPageLinks}</h4>
                <ul class="memory-topic-links">
                  {#each selectedTopicPage.links as link (link)}
                    <li><code>{link}</code></li>
                  {/each}
                </ul>
              </section>
            {/if}
          {:else}
          <header class="memory-topic-heading">
            <div><p>{session.text.memoryTopicEyebrow}</p><h3>{topicCopy[selectedTopic].label}</h3><span>{topicCopy[selectedTopic].description}</span></div>
            {#if selectedTopicData}<button class="secondary-button" type="button" disabled={selectedTopicData.items.length === 0} onclick={() => openTopicMemories(selectedTopic)}>{session.text.memoryViewUnderlying}</button>{/if}
          </header>

          {#if !selectedTopicData || selectedTopicData.items.length === 0}
            {@const TopicIcon = topicCopy[selectedTopic].icon}
            <div class="memory-topic-empty"><i aria-hidden="true"><TopicIcon size={20} /></i><strong>{session.text.memoryNoTopicMemories}</strong><p>{session.text.memoryNoTopicMemoriesHint}</p></div>
          {:else}
            <section class="memory-agent-summary">
              <h4>{session.text.memoryAgentSummary}</h4>
              <p>{selectedTopicData.items.slice(0, 3).map((item) => compactMemoryText(item.content, 100)).join("；")}</p>
            </section>
            <section class="memory-key-facts">
              <header><h4>{session.text.memoryKeyFacts}</h4><span>{replaceCount(session.text.memoryTopicCount, selectedTopicData.items.length)}</span></header>
              <div>
                {#each selectedTopicData.items.slice(0, 5) as item (item.id)}
                  {@const FactIcon = factIcon(item)}
                  <button class="memory-fact-row" type="button" onclick={() => void beginMemoryEdit(item)}>
                    <i aria-hidden="true"><FactIcon size={14} /></i>
                    <span class="memory-fact-kind">{item.subject || item.type || session.text.memoryStoredFact}</span>
                    <strong>{compactMemoryText(item.content, 108)}</strong>
                    <span class="memory-fact-trust" data-level={typeof item.confidence === "number" && item.confidence < 0.55 ? "low" : typeof item.confidence === "number" && item.confidence < 0.8 ? "medium" : "high"}><i aria-hidden="true"></i>{confidenceLabel(item, session.text)}</span>
                    <time>{formatMemoryDate(item.updatedAt, session.locale)}</time>
                    <i aria-hidden="true"><CaretRight size={14} /></i>
                  </button>
                {/each}
              </div>
              <button class="memory-view-topic" type="button" onclick={() => openTopicMemories(selectedTopic)}>{replaceCount(session.text.memoryViewTopicMemories, selectedTopicData.items.length)}<ArrowRight size={11} aria-hidden="true" /></button>
            </section>
            {#if selectedTopicData.relatedEntities.length > 0}
              <section class="memory-related-entities">
                <header><h4>{session.text.memoryRelatedEntities}</h4></header>
                <div>
                  {#each selectedTopicData.relatedEntities as entity (entity.label)}
                    <article>
                      <i aria-hidden="true"><Tag size={15} /></i>
                      <span><strong>{entity.label}</strong><small>{entity.detail}</small></span>
                      <em>{replaceCount(session.text.memoryRelatedCount, entity.count)}</em>
                    </article>
                  {/each}
                </div>
              </section>
            {/if}
          {/if}
          {/if}
        </section>
      </div>
    {:else if activeTab === "uncollected"}
      <section class="memory-all-view memory-uncollected" aria-label={session.text.memoryRejections} aria-busy={memoryStore.rejectionsLoading}>
        <div class="memory-all-toolbar">
          <div><strong>{session.text.memoryRejections}</strong><span aria-live="polite">{memoryStore.rejectionQuery.trim() ? `${filteredMemoryRejections.length} / ${memoryStore.rejections.length}` : filteredMemoryRejections.length}</span></div>
          <div class="memory-all-search"><Search size={14} aria-hidden="true" /><input aria-label={session.text.memoryRejectionSearch} bind:value={memoryStore.rejectionQuery} autocomplete="off" placeholder={session.text.memoryRejectionSearch} /><button class="secondary-button" type="button" disabled={memoryStore.rejectionsLoading} onclick={() => void refreshMemoryRejections()}>{session.text.memoryRefresh}</button></div>
        </div>
        <p class="memory-uncollected-hint">{session.text.memoryUncollectedHint}</p>
        {#if memoryStore.rejectionsLoading}
          <p class="memory-panel-empty" role="status">{session.text.loading}</p>
        {:else if memoryStore.rejectionsError}
          <p class="memory-panel-empty" role="alert">{session.text.memoryRejectionLoadError}</p>
        {:else if filteredMemoryRejections.length === 0}
          <p class="memory-panel-empty" role="status">{memoryStore.rejectionQuery.trim() ? session.text.memoryRejectionNoResults : session.text.memoryNoRejections}</p>
        {:else}
          {#each filteredMemoryRejections as item, index (`${item.createdAt}:${index}`)}
            <article class="memory-uncollected-item">
              <p class="memory-uncollected-content">{item.content || session.text.unavailable}</p>
              <div class="memory-uncollected-reason"><TriangleWarning size={13} aria-hidden="true" /><p><strong>{session.text.memoryRejectionReason}</strong>{item.reason}</p></div>
              <footer><span>{item.channel} · {item.externalUserId}</span><span>{item.action === "update" ? session.text.memoryRejectionUpdate : session.text.memoryRejectionAdd}</span><time>{item.createdAt ? formatTimestamp(item.createdAt, session.locale) : session.text.unavailable}</time></footer>
            </article>
          {/each}
        {/if}
      </section>
    {:else}
      <div class="memory-all-view" data-memory-view="all">
        <div class="memory-all-toolbar">
          <div><strong>{session.text.memoryRecords}</strong><span>{filteredAllItems.length}</span></div>
          <div class="memory-all-search"><Search size={14} aria-hidden="true" /><input aria-label={session.text.memorySearch} bind:value={memoryStore.query} autocomplete="off" placeholder={session.text.memorySearchHint} onkeydown={(event) => event.key === "Enter" && void refreshMemoryRecords()} /><button class="secondary-button" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => void refreshMemoryRecords()}>{session.text.memorySearchButton}</button></div>
        </div>
        {#if allTopicFilter}
          <div class="memory-filter-chip"><span>{session.text.memoryTopicFilter}: {topicCopy[allTopicFilter].label}</span><button type="button" aria-label={session.text.memoryClearFilter} onclick={() => allTopicFilter = null}><X size={11} aria-hidden="true" /></button></div>
        {/if}
        <div class="memory-all-list">
          {#if filteredAllItems.length === 0}
            <p class="memory-panel-empty">{session.text.memoryNoRecords}</p>
          {:else}
            {#each filteredAllItems as item (item.id)}
              <article class="memory-record">
                <button class="memory-record-main" type="button" onclick={() => void beginMemoryEdit(item)}>
                  <strong>{item.content}</strong>
                  {@render vectorStatus(item)}
                  <span>{item.subject ? `${item.subject} · ` : ""}{item.domain ?? "chat"} · {item.type ?? item.layer}{item.hasConflict ? ` · ${session.text.memoryConflict}` : ""}{item.pinned ? ` · ${session.text.memoryPinned}` : ""}</span>
                  <span>{item.allowInjection === false ? session.text.memoryInjectionDisabled : session.text.memoryInjectionEnabled} · {formatMemoryDate(item.updatedAt, session.locale)}</span>
                  {#if item.tags.length}<span class="memory-record-tags">{#each item.tags as tag}<em>{tag}</em>{/each}</span>{/if}
                </button>
                <div class="memory-record-actions"><button class="secondary-button" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => void beginMemoryEdit(item)}>{session.text.channelEdit}</button><button class="secondary-button danger-action" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => (deletingMemory = item)}>{session.text.channelDelete}</button></div>
              </article>
            {/each}
          {/if}
        </div>
      </div>
    {/if}
  </section>

  {#if memoryStore.candidateEdit}
    <Dialog
      open={Boolean(memoryStore.candidateEdit)}
      busy={Boolean(memoryStore.busyAction)}
      contentClass="memory-detail-modal"
      labelledBy="memory-candidate-edit-title"
      onOpenChange={(next) => { if (!next) memoryStore.candidateEdit = null; }}
    >
      <form class="memory-detail-form" onsubmit={(event) => { event.preventDefault(); if (memoryStore.candidateEdit && comparisonReady) void confirmMemoryCandidate(memoryStore.candidateEdit, keepOnly); }}>
        <header class="entity-editor-head"><div><strong id="memory-candidate-edit-title">{session.text.memoryCandidateEdit}</strong><p>{formatTimestamp(memoryStore.candidateEdit.createdAt, session.locale)}</p></div><button class="modal-close" type="button" aria-label={session.text.dialogClose} onclick={() => (memoryStore.candidateEdit = null)}><X size={16} aria-hidden="true" /></button></header>
        <div class="modal-body settings-form">
          {#if memoryStore.candidateSaveError}<p class="settings-field-wide" role="alert">{memoryStore.candidateSaveError}</p>{/if}
          {#if comparisonRequired}
            <section class="settings-field settings-field-wide" aria-label={session.text.memoryCandidateComparison}>
              {#if comparisonFailed}
                <p role="alert">{session.text.memoryCandidateComparisonFailed}</p>
                <button type="button" class="secondary-button" onclick={() => comparisonRetry++}>{session.text.retry}</button>
              {:else if comparison}
                {#each comparison.originals as original}
                  <h3>{original.relation === "replaces" ? (keepOnly ? session.text.memoryCandidateComparison : session.text.memoryCandidateReplaces) : session.text.memoryCandidateDisputes}</h3>
                  <p>{original.available ? original.content : session.text.memoryCandidateOriginalUnavailable}</p>
                {/each}
                {#if keepOnly}<p>{session.text.memoryCandidateKeepHint}</p>{/if}
              {:else}
                <p role="status">{session.text.memoryCandidateComparisonLoading}</p>
              {/if}
            </section>
          {/if}
          <SettingsField label={session.text.memoryContent} wide><textarea rows="6" readonly={keepOnly} bind:value={memoryStore.candidateEdit.value}></textarea></SettingsField>
          <SettingsField label={session.text.memoryCandidateNamespace}><input readonly={keepOnly} bind:value={memoryStore.candidateEdit.namespace} autocomplete="off" /></SettingsField>
          <SettingsField label={session.text.memoryCandidateDomain}><input readonly={keepOnly} bind:value={memoryStore.candidateEdit.domain} autocomplete="off" /></SettingsField>
          <SettingsField label={session.text.memoryCandidateType}><input readonly={keepOnly} bind:value={memoryStore.candidateEdit.type} autocomplete="off" /></SettingsField>
          <SettingsField label={session.text.memoryCandidateSubject}><input readonly={keepOnly} bind:value={memoryStore.candidateEdit.subject} autocomplete="off" /></SettingsField>
          <SettingsField label={session.text.memoryCandidateReason} wide><input readonly={keepOnly} bind:value={memoryStore.candidateEdit.reason} autocomplete="off" /></SettingsField>
          {#if memoryStore.candidateEdit.skillDraftSuggestion}
            <div class="settings-field settings-field-wide">
              <span>{session.text.memorySkillDraftReview}</span>
              <p>{memoryStore.candidateEdit.skillDraftSuggestion.description}</p>
              <p>{session.text.memorySkillDraftInputs}: {memoryStore.candidateEdit.skillDraftSuggestion.inputs.join("; ")}</p>
              <p>{session.text.memorySkillDraftOutputs}: {memoryStore.candidateEdit.skillDraftSuggestion.outputs.join("; ")}</p>
              <p>{session.text.memorySkillDraftBoundaries}: {memoryStore.candidateEdit.skillDraftSuggestion.boundaries.join("; ")}</p>
            </div>
          {/if}
        </div>
        <footer class="entity-editor-foot">
          <button class="secondary-button" type="button" onclick={() => (memoryStore.candidateEdit = null)}>{session.text.cancel}</button>
          {#if comparisonRequired && comparisonReady && !keepOnly}
            <button class="secondary-button" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => { if (memoryStore.candidateEdit) void confirmMemoryCandidate(memoryStore.candidateEdit, true); }}>{session.text.memoryCandidateKeepExisting}</button>
          {/if}
          <button class="primary-button" type="submit" disabled={Boolean(memoryStore.busyAction) || !comparisonReady || (!keepOnly && !memoryStore.candidateEdit.value.trim())}>{memoryStore.candidateEdit.skillDraftSuggestion ? session.text.memorySkillDraftConfirm : keepOnly ? session.text.memoryCandidateKeepExisting : session.text.memoryCandidateConfirm}</button>
        </footer>
      </form>
    </Dialog>
  {/if}

  {#if memoryStore.memoryEdit}
    <Dialog
      open={Boolean(memoryStore.memoryEdit)}
      busy={Boolean(memoryStore.busyAction)}
      contentClass="memory-detail-modal"
      labelledBy="memory-edit-title"
      onOpenChange={(next) => { if (!next) memoryStore.memoryEdit = null; }}
    >
      <form id="desktop-memory-form" class="memory-detail-form" aria-label={session.text.memory} onsubmit={(event) => { event.preventDefault(); if (memoryStore.memoryEdit) void saveMemoryItem(memoryStore.memoryEdit); }}>
        <header class="entity-editor-head"><div><strong id="memory-edit-title">{session.text.memory}</strong><p>{memoryStore.memoryEdit.channel}:{memoryStore.memoryEdit.externalUserId}</p></div><button class="modal-close" type="button" aria-label={session.text.dialogClose} disabled={Boolean(memoryStore.busyAction)} onclick={() => (memoryStore.memoryEdit = null)}><X size={16} aria-hidden="true" /></button></header>
        <div class="modal-body memory-detail-body">
          <div class="settings-form">
            <SettingsField label={session.text.memoryContent} wide><textarea rows="7" bind:value={memoryStore.memoryEdit.content}></textarea></SettingsField>
            <SettingsField label={session.text.memoryTags}><input value={memoryStore.memoryEdit.tags.join(",")} autocomplete="off" oninput={(event) => { if (memoryStore.memoryEdit) memoryStore.memoryEdit = { ...memoryStore.memoryEdit, tags: event.currentTarget.value.split(",").map((value) => value.trim()).filter(Boolean) }; }} /></SettingsField>
            <SettingsField label={session.text.memoryExpires}><input bind:value={memoryStore.memoryEdit.expiresAt} autocomplete="off" /></SettingsField>
          </div>
          <div class="settings-row"><strong>{session.text.memoryPinned}</strong><SwitchControl
  checked={Boolean(memoryStore.memoryEdit.pinned)}
  ariaLabel={session.text.memoryPinned}
  onCheckedChange={(checked) => { if (memoryStore.memoryEdit) memoryStore.memoryEdit.pinned = checked; }}
/></div>
          <div class="settings-row"><div class="profile-info"><strong>{session.text.memoryAllowInjection}</strong><p>{session.text.memoryAllowInjectionHint}</p></div><SwitchControl
  checked={memoryStore.memoryEdit.allowInjection !== false}
  ariaLabel={session.text.memoryAllowInjection}
  onCheckedChange={(checked) => { if (memoryStore.memoryEdit) memoryStore.memoryEdit.allowInjection = checked; }}
/></div>
          {#if memoryStore.memoryEdit.reason}<div class="settings-row"><div class="profile-info"><strong>{session.text.memoryReason}</strong><p>{memoryStore.memoryEdit.reason}</p></div></div>{/if}
          {#if memoryStore.memoryEdit.sources?.length}<div class="settings-row"><div class="profile-info"><strong>{session.text.memorySources}</strong>{#each memoryStore.memoryEdit.sources as source}<p>{source.channel} · {source.sessionId} · {source.conversationMessageId} <button class="secondary-button" type="button" onclick={() => void openMemorySource(source)}>{session.text.memoryOpenSource}</button></p>{/each}</div></div>{/if}
          <div class="settings-row"><div class="profile-info"><strong>{session.text.memoryVersions} · {memoryStore.memoryVersions.length}</strong>{#each memoryStore.memoryVersions as version}<p>{formatTimestamp(version.updatedAt, session.locale)} · {version.content}</p>{/each}</div></div>
        </div>
        <footer class="entity-editor-foot"><button class="secondary-button" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => (memoryStore.memoryEdit = null)}>{session.text.cancel}</button><button class="primary-button" type="submit" disabled={Boolean(memoryStore.busyAction) || !memoryStore.memoryEdit.content.trim()}>{memoryStore.busyAction ? session.text.onboardingProviderSaving : session.text.save}</button></footer>
      </form>
    </Dialog>
  {/if}

  {#if memoryStore.sourcePreview}
    <Dialog
      open={Boolean(memoryStore.sourcePreview)}
      contentClass="memory-detail-modal"
      labelledBy="memory-source-preview-title"
      onOpenChange={(next) => { if (!next) memoryStore.sourcePreview = null; }}
    >
      <header class="entity-editor-head"><div><strong id="memory-source-preview-title">{session.text.memorySourcePreview}</strong><p>{memoryStore.sourcePreview.sessionId}</p></div><button class="modal-close" type="button" aria-label={session.text.dialogClose} onclick={() => (memoryStore.sourcePreview = null)}><X size={16} aria-hidden="true" /></button></header><div class="modal-body memory-source-list">{#each memoryStore.sourcePreview.messages as message}<article><strong>{message.role} · {formatTimestamp(message.createdAt, session.locale)}{message.selected ? " · ←" : ""}</strong><p>{message.content}</p></article>{/each}</div>
    </Dialog>
  {/if}

  {#if advancedOpen}
    <Dialog
      open={advancedOpen}
      busy={Boolean(memoryStore.busyAction)}
      contentClass="memory-advanced-modal"
      labelledBy="memory-advanced-title"
      describedBy="memory-advanced-hint"
      onOpenChange={(next) => { if (!next) advancedOpen = false; }}
    >
      <header class="entity-editor-head"><div><strong id="memory-advanced-title">{session.text.memoryAdvanced}</strong><p id="memory-advanced-hint">{session.text.memoryAdvancedHint}</p></div><button class="modal-close" type="button" aria-label={session.text.dialogClose} onclick={() => advancedOpen = false}><X size={16} aria-hidden="true" /></button></header>
        <div class="modal-body memory-advanced-body">
          <section class="settings-card">
            <div class="settings-row"><strong>{session.text.memoryRuntimeEnabled}</strong><StatusBadge state={memoryStore.memory.enabled ? "ready" : "disconnected"} label={memoryStore.memory.enabled ? session.text.yes : session.text.no} /></div>
            <div class="settings-row"><strong>{session.text.memoryConfigEnabled}</strong><StatusBadge state={memoryStore.memory.configEnabled ? "ready" : "disconnected"} label={memoryStore.memory.configEnabled ? session.text.yes : session.text.no} /></div>
            <div class="settings-row">
              <strong>{session.text.memoryBackend}</strong>
              <div class="memory-advanced-action-row">
                <span class="diag-value">{memoryStore.memory.backend || session.text.unavailable}</span>
                <button
                  class="secondary-button"
                  type="button"
                  onclick={() => { advancedOpen = false; navigateSettings("plugins", { pluginId: "memory" }); }}
                >{session.text.memoryConfigure}</button>
              </div>
            </div>
          </section>
          <section class="settings-card memory-extraction-card" aria-label={session.text.memoryIdleExtractionTitle}>
            <div class="memory-extraction-head">
              <div>
                <strong>{session.text.memoryIdleExtractionTitle}</strong>
                <p>{session.text.memoryIdleExtractionHint}</p>
              </div>
              <span class="memory-extraction-badge">
                {memoryStore.memory?.idleExtractionMinutes ?? 1.5} {session.text.memoryIdleExtractionUnit}
              </span>
            </div>
            <div class="memory-extraction-controls">
              <div class="bento-preset-row" role="group" aria-label={session.text.memoryIdleExtractionTitle}>
                {#each MEMORY_EXTRACTION_MINUTE_PRESETS as preset (preset)}
                  <button
                    type="button"
                    class="bento-preset-chip"
                    class:active={parsedIdleExtractionDraft === preset}
                    aria-pressed={parsedIdleExtractionDraft === preset}
                    onclick={() => {
                      idleExtractionInput = String(preset);
                      idleExtractionError = "";
                      idleExtractionMessage = "";
                    }}
                  >{preset} {session.text.memoryIdleExtractionUnit}</button>
                {/each}
              </div>
              <div class="memory-extraction-action">
                <div class="bento-unit-input bento-unit-input--compact">
                  <input
                    id="memory-idle-extraction-minutes"
                    type="number"
                    min="0.5"
                    max="120"
                    step="0.5"
                    bind:value={idleExtractionInput}
                    aria-label={session.text.memoryIdleExtractionTitle}
                    oninput={() => {
                      idleExtractionError = "";
                      idleExtractionMessage = "";
                    }}
                  />
                  <span>{session.text.memoryIdleExtractionUnit}</span>
                </div>
                <button
                  class="primary-button"
                  type="button"
                  disabled={idleExtractionSaving || parsedIdleExtractionDraft === null || !idleExtractionDirty}
                  onclick={() => void saveIdleExtractionDelay()}
                >{idleExtractionSaving ? session.text.memoryIdleExtractionSaving : session.text.memoryIdleExtractionSave}</button>
              </div>
            </div>
            {#if idleExtractionError}
              <p class="memory-extraction-feedback error-text" role="alert">{idleExtractionError}</p>
            {:else if idleExtractionMessage}
              <p class="memory-extraction-feedback" aria-live="polite">{idleExtractionMessage}</p>
            {/if}
          </section>
          <section class="settings-card">
            <div class="settings-row"><strong>{session.text.memoryCapHybrid}</strong><span>{memoryStore.memory.capabilities.hybridSearch ? session.text.yes : session.text.no}</span></div>
            <div class="settings-row">
              <strong>{session.text.memoryCapVector}</strong>
              <div class="memory-advanced-action-row">
                <span>
                  {memoryStore.memory.capabilities.vectorSearch ? session.text.yes : session.text.no}
                  {#if memoryStore.memory.embedding?.model}
                    <small>({memoryStore.memory.embedding.model})</small>
                  {/if}
                </span>
                <button
                  class="secondary-button"
                  type="button"
                  onclick={() => { advancedOpen = false; navigateSettings("providers"); }}
                >{session.text.memoryConfigureVector}</button>
              </div>
            </div>
            <div class="settings-row"><strong>{session.text.memoryCapFlush}</strong><span>{memoryStore.memory.capabilities.incrementalFlush ? session.text.yes : session.text.no}</span></div>
            <div class="settings-row"><strong>{session.text.memoryCapLayered}</strong><span>{memoryStore.memory.capabilities.layeredMemory ? session.text.yes : session.text.no}</span></div>
          </section>
          <section class="settings-card provider-editor">
            <div class="provider-editor-toolbar"><strong>{session.text.memoryOperations}</strong></div>
            <div class="settings-form">
              <SettingsField label={session.text.memoryChannel}><input bind:value={memoryStore.channel} autocomplete="off" placeholder={session.text.memoryChannelPlaceholder} /></SettingsField>
              <SettingsField label={session.text.memoryUserId}><input bind:value={memoryStore.userId} autocomplete="off" placeholder={session.text.memoryUserIdPlaceholder} /></SettingsField>
              <SettingsField label={session.text.memorySearch} wide><input bind:value={memoryStore.query} autocomplete="off" placeholder={session.text.memorySearchHint} /></SettingsField>
            </div>
            <div class="settings-row"><strong>{session.text.memoryAllScopes}</strong><SwitchControl
  checked={memoryStore.allScopes}
  ariaLabel={session.text.memoryAllScopes}
  onCheckedChange={(checked) => { memoryStore.allScopes = checked; }}
/></div>
            <div class="provider-inline-options">
              <button class="secondary-button" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => void refreshMemoryRecords()}>{session.text.memorySearchButton}</button>
              <button class="secondary-button" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => void runMemoryMaintenance("sync")}>{session.text.memorySync}</button>
              <button class="secondary-button" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => void runMemoryMaintenance("flush")}>{session.text.memoryFlush}</button>
              <button class="secondary-button" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => void runMemoryMaintenance("compact")}>{session.text.memoryCompact}</button>
              <button class="secondary-button" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => void runMemoryMaintenance("backfill-embeddings")}>{session.text.memoryBackfill}</button>
              <button class="secondary-button" type="button" disabled={Boolean(memoryStore.busyAction)} onclick={() => void runMemoryMaintenance("migrate-json-file")}>{session.text.memoryMigrate}</button>
            </div>
          </section>

          {#if memoryStore.actionMessage}<SettingsActionMessage message={memoryStore.actionMessage} tone="success" />{/if}
        </div>
    </Dialog>
  {/if}
{/if}

{#if deletingMemory}
  <AlertDialog
    open={true}
    contentClass="modal-card"
    labelledBy="memory-delete-title"
    describedBy="memory-delete-description"
    onOpenChange={(next) => { if (!next) deletingMemory = null; }}
  >
    <header class="modal-head"><strong id="memory-delete-title">{session.text.channelDelete}</strong></header>
    <div class="modal-body">
      <p id="memory-delete-description">{session.text.memoryDeleteConfirm}</p>
      <p><strong>{deletingMemory.content}</strong></p>
    </div>
    <footer class="provider-modal-foot">
      <button class="secondary-button" type="button" onclick={() => (deletingMemory = null)}>{session.text.cancel}</button>
      <button class="primary-button danger-action" type="button" onclick={() => void handleConfirmDelete()}>{session.text.channelDelete}</button>
    </footer>
  </AlertDialog>
{/if}
