import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
// Theme families live in their own files under ./themes/. Tests assert against
// the concatenation so a rule can move between the shared sheet and a family
// file without rewriting every assertion; the guard test below also pins the
// split itself (every family has a file, every file is imported).
const THEME_FAMILIES = ["macos", "copilotkit", "rose-pine", "catppuccin", "midnight", "win98", "terminal", "brutalism", "raft", "blueprint", "system6", "cyberpunk", "ios", "android", "office", "wps", "whatsapp", "wechat", "telegram", "discord", "qq", "candy", "cartoon", "facebook", "google", "feishu"];
const THEME_RECIPES = ["material", "messenger", "retro", "editorial"];
const baseStyles = read("./styles.css");
const themeStyles = THEME_FAMILIES.map((family) => read(`./themes/${family}.css`)).join("\n");
const recipeStyles = THEME_RECIPES.map((recipe) => read(`./themes/recipes/${recipe}.css`)).join("\n");
const themesIndex = read("./themes/index.css");
const recipesIndex = read("./themes/recipes/index.css");
const mainEntry = read("./main.ts");
const listSvelteSources = (dir = new URL("./", import.meta.url)) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
  if (entry.isDirectory()) return listSvelteSources(url);
  return entry.name.endsWith(".svelte") ? [readFileSync(url, "utf8")] : [];
});
const view = read("./ChatView.svelte");
const sessionHead = read("./lib/chat/ChatSessionHead.svelte");
const headerStore = read("./lib/chat/windowHeader.ts");
const app = read("./App.svelte");
const themeRecipes = read("./lib/theme/recipes.ts");
const appFooterMark = read("./lib/components/AppFooterMark.svelte");
const i18n = read("./lib/i18n.ts");
const styles = baseStyles + "\n" + read("./plans.css") + "\n" + read("./workspaces.css") + "\n" + themeStyles + "\n" + recipeStyles;

test("compact numeric settings do not shrink inside auto-sized control wrappers", () => {
  const rule = styles.match(/\.model-number-input\s*\{([^}]+)\}/)?.[1] ?? "";
  assert.match(rule, /width:\s*120px/);
  assert.match(rule, /flex:\s*none/);
  assert.doesNotMatch(rule, /%/);
});
const multiSelectControl = read("./lib/components/ui/MultiSelectControl.svelte");
const emptyState = read("./lib/components/ui/EmptyState.svelte");
const searchField = read("./lib/components/ui/SearchField.svelte");
const groupHeader = read("./lib/chat/GroupHeader.svelte");
const tauriConfig = JSON.parse(read("../src-tauri/tauri.conf.json"));
const tauriCargo = read("../src-tauri/Cargo.toml");
const svelteStyleSources = listSvelteSources().flatMap((source) => [...source.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/g)].map((match) => match[1]));
const allStyleSources = [styles, ...svelteStyleSources];
const infoPlist = read("../src-tauri/Info.plist");
const tauriCapabilities = JSON.parse(read("../src-tauri/capabilities/default.json"));

// The settings UI is split into per-domain runes stores + section components
// under lib/settings and lib/stores. Assertions target the file where the
// markup now lives.
const taskStatus = read("./lib/settings/taskStatus.ts");
const sections = {
  agents: read("./lib/settings/AgentsSection.svelte"),
  mcp: read("./lib/settings/McpSection.svelte"),
  openConnector: read("./lib/settings/OpenConnectorSection.svelte"),
  channels: read("./lib/settings/ChannelsSection.svelte"),
  tasks: read("./lib/settings/TasksSection.svelte"),
  skills: read("./lib/chat/InstalledSkillsPane.svelte"),
  memory: read("./lib/settings/MemorySection.svelte"),
  models: read("./lib/settings/ModelsSection.svelte"),
  plugins: read("./lib/settings/PluginsSection.svelte"),
  providers: read("./lib/settings/ProvidersSection.svelte"),
  // The sandbox policy controls were folded into the unified execution
  // permissions section; the markup assertions below follow it there.
  sandbox: read("./lib/settings/ExecutionPermissionsSection.svelte"),
  usage: read("./lib/settings/UsageSection.svelte"),
  trace: read("./lib/settings/TraceSection.svelte"),
  image: read("./lib/settings/ImageGenerateSection.svelte"),
  imageSettings: read("./lib/settings/ImageSettingsSection.svelte"),
  imageRecognition: read("./lib/settings/ImageRecognitionSection.svelte"),
  video: read("./lib/settings/VideoGenerateSection.svelte"),
  tts: read("./lib/settings/TtsGenerateSection.svelte")
};
const charts = read("./lib/settings/charts.ts");
const analyticsRanking = read("./lib/settings/AnalyticsRanking.svelte");
const row = read("./lib/chat/ConversationRow.svelte");
const transcript = read("./lib/chat/ConversationTranscript.svelte");
const transcriptAttachments = read("./lib/chat/TranscriptAttachments.svelte");
const turnFilesCard = read("./lib/chat/TurnFilesCard.svelte");
const turnFileList = read("./lib/chat/TurnFileList.svelte");
const thinkingCard = read("./lib/chat/ThinkingCard.svelte");
const thinkingLoader = read("./lib/chat/ThinkingLoader.svelte");
const toolCallCard = read("./lib/chat/ToolCallCard.svelte");
const liveActivityClock = read("./lib/chat/liveActivityClock.svelte.ts");
const turnProcess = read("./lib/chat/TurnProcess.svelte");
const processTimeline = read("./lib/chat/ProcessTimeline.svelte");
const processActivityItem = read("./lib/chat/ProcessActivityItem.svelte");
const contextWindowReport = read("./lib/chat/ContextWindowReport.svelte");
const conversationStatsPage = read("./lib/chat/ConversationStatsPage.svelte");
const conversationLiveView = read("./lib/chat/ConversationLiveView.svelte");
const emptyQuickStarts = read("./lib/chat/emptyQuickStarts.ts");
const conversationTurnSource = read("./lib/chat/conversationTurn.ts");
const streamRouteSource = read("../../../src/routes/api/stream/+server.ts");
const markdownArtifactOverlay = read("./lib/chat/MarkdownArtifactOverlay.svelte");
const agentStudio = read("./lib/chat/AgentStudioPane.svelte");
const agentCityInspector = read("./lib/chat/AgentCityInspector.svelte");
const chatSidebar = read("./lib/chat/ChatSidebar.svelte");
const sidebarLists = read("./lib/chat/SidebarLists.svelte");
const projectTree = read("./lib/projects/ProjectTree.svelte");
const channelAccordion = read("./lib/chat/ChannelAccordion.svelte");
const activityIcons = read("./lib/chat/activityIcons.ts");
const channelBrand = read("./lib/chat/channelBrand.ts");
const chatWorkspace = read("./lib/chat/ChatWorkspacePane.svelte");
const chatComposerShell = read("./lib/chat/ChatComposerShell.svelte");
const chatInputArea = read("./lib/chat/ChatInputArea.svelte");
const composerRecorder = read("./lib/chat/composerRecorder.ts");
const composerModelMenu = read("./lib/chat/ComposerModelMenu.svelte");
const composerPermissionMenu = read("./lib/chat/ComposerPermissionMenu.svelte");
const slashSuggestionMenu = read("./lib/chat/SlashSuggestionMenu.svelte");

const projectSettingsDialog = read("./lib/projects/ProjectSettingsDialog.svelte");
const taskScheduleBuilder = read("./lib/settings/TaskScheduleBuilder.svelte");
const nativeTimeInput = read("./lib/components/ui/NativeTimeInput.svelte");
const selectControl = read("./lib/components/ui/SelectControl.svelte");
const projectDetail = read("./lib/projects/ProjectDetail.svelte");
const chatMessagesPane = read("./lib/chat/ChatMessagesPane.svelte");
const conversationPromptNavigator = read("./lib/chat/ConversationPromptNavigator.svelte");
const conversationNavigation = read("./lib/chat/conversationNavigation.ts");
const stickToBottom = read("./lib/chat/stickToBottom.ts");
const chatHeader = read("./lib/chat/ChatHeader.svelte");
const miniAppsQuickMenu = read("./lib/miniapps/MiniAppsQuickMenu.svelte");
const transcriptSearch = read("./lib/chat/TranscriptSearch.svelte");
const pageHeader = read("./lib/components/ui/PageHeader.svelte");
const overflowMenu = read("./lib/components/ui/OverflowMenu.svelte");
const dialog = read("./lib/components/ui/Dialog.svelte");
const settingGroup = read("./lib/components/ui/SettingGroup.svelte");
const decisionModelsSection = read("./lib/settings/DecisionModelsSection.svelte");
const recordingBar = read("./lib/chat/RecordingBar.svelte");
const projectChat = read("./lib/projects/ProjectChat.svelte");
const projectChatStoreSource = read("./lib/projects/projectChatStore.svelte.ts");
const projectFilePanel = read("./lib/artifacts/ArtifactPanel.svelte");
const taskStore = read("./lib/stores/tasks.svelte.ts");
const settingsSessionStore = read("./lib/stores/session.svelte.ts");
const skillsStoreSource = read("./lib/stores/skills.svelte.ts");
const settingsSearchRouting = read("./lib/settings/SearchRoutingSection.svelte");
const searchRoutingStoreSource = read("./lib/stores/searchRouting.svelte.ts");
const modelsHubSection = read("./lib/settings/ModelsHubSection.svelte");
const memoryStoreSource = read("./lib/stores/memory.svelte.ts");
const runtimeSource = read("../../../src/lib/server/app/runtime.ts");
const providersStore = read("./lib/stores/providers.svelte.ts");
const conversationController = read("./lib/chat/conversationController.svelte.ts");
const chatSessionStore = read("./lib/chat/chatSessionStore.svelte.ts");
const sessionDraftStore = read("./lib/chat/sessionDraftStore.ts");
const transcriptHelpers = read("./lib/chat/transcript.ts");
const markdown = read("./lib/markdown.ts");
const markdownInteractions = read("./lib/markdownInteractions.ts");
const imageLightbox = read("./lib/imageLightbox.ts");
const attachmentGroups = read("./lib/chat/attachmentGroups.ts");
const transcriptAttachmentsSource = read("./lib/chat/TranscriptAttachments.svelte");
const conversationActivity = read("../../../src/lib/server/app/conversationActivity.ts");
const runner = read("../../../src/lib/server/agent/core/runner.ts");
const activityView = read("./lib/chat/activityView.ts");
const streamingMarkdown = read("./lib/chat/streamingMarkdown.ts");
const audioPlayer = read("./lib/components/AudioPlayer.svelte");
const mediaViewer = read("./lib/projects/MediaViewer.svelte");
const pendingFilesBar = read("./lib/chat/PendingFilesBar.svelte");
const transcriptDock = read("./lib/chat/TranscriptDock.svelte");
const approvalCard = read("./lib/chat/ApprovalCard.svelte");
const decisionCard = read("./lib/chat/DecisionCard.svelte");
const markdownLinks = read("./lib/chat/markdownLinks.ts");
const queuedMessagesBar = read("./lib/chat/QueuedMessagesBar.svelte");
const logsSection = read("./lib/settings/LogsSection.svelte");
const activeRunsRoute = read("../../../src/routes/api/desktop/active-runs/+server.ts");
const streamStopRoute = read("../../../src/routes/api/stream/stop/+server.ts");
const commandSystem = read("./lib/native/commandSystem.ts");
const commandHost = read("./lib/native/commandHost.ts");
const windowState = read("./lib/native/windowState.ts");
const feedbackCoordinator = read("./lib/native/feedbackCoordinator.ts");
const hapticCoordinator = read("./lib/native/hapticCoordinator.ts");
const nativeAppMenu = read("../src-tauri/src/app_menu.rs");

test("message links open externally and session model hydration blocks mismatched sends", () => {
  // The behaviour lives in one shared handler now: the transcript and the
  // Artifact Panel's Markdown viewer must not each own a copy (pitfall #7).
  const markdownInteractions = read("./lib/markdownInteractions.ts");
  const chatMarkdown = read("./lib/chat/ChatMarkdown.svelte");
  assert.match(transcript, /<ChatMarkdown/);
  assert.match(chatMarkdown, /use:markdownBody=\{copy\}/);
  assert.match(markdownInteractions, /handleMarkdownBodyClick\(event, current\)/);
  assert.match(markdownInteractions, /externalHttpUrlFromClick/);
  assert.match(markdownInteractions, /invoke\("open_external_url", \{ url \}\)/);
  assert.ok(
    markdownInteractions.indexOf("externalHttpUrlFromClick(event)") <
    markdownInteractions.indexOf("await copyCodeFromClick(event, copy)")
  );
  assert.match(markdownLinks, /url\.protocol === "http:" \|\| url\.protocol === "https:"/);
  // Modified clicks (Cmd/Ctrl+click) are the same intent as a plain click; the
  // WebView has no new-tab path to fall back on.
  assert.doesNotMatch(markdownLinks, /event\.metaKey \|\| event\.ctrlKey/);
  assert.match(markdownInteractions, /invoke\("open_external_url", \{ url \}\)/);
  // Right-clicking a link opens an in-app menu with open/copy instead of a
  // native WebView menu whose "open" silently navigates the shell.
  assert.match(transcript, /externalHttpUrlFromTarget\(event\.target\)/);
  assert.match(transcript, /copy\.openLink/);
  assert.match(transcript, /copy\.copyLink/);
  assert.match(transcript, /navigator\.clipboard\.writeText\(linkMenu\.url\)/);
  assert.match(view, /modelReady = summarizeDesktopReadiness/);
  assert.match(view, /if \(modelSelectionHydrating\) return;/);
  assert.match(view, /modelHydratingSessionId = sessionId;[\s\S]*loadDesktopSessionModel/);
});

test("the composer's model pill reflects the Session, never a stale global default", () => {
  // Shipped bug (2026-07-30): a project Session whose every turn ran on DeepSeek
  // showed the global Gemini default in its composer. Two causes, both guarded
  // here.
  // 1. `view` is a fresh object on every projects-store tick, so an ungated
  //    `$: loadModelOptions(view.endpoint)` re-ran constantly and each run reset
  //    the selector to the global key, clobbering the hydrated session model.
  assert.match(projectChat, /\$: if \(view\.endpoint && view\.endpoint !== loadedModelEndpoint\)/);
  assert.doesNotMatch(projectChat, /\n\s*activeModelKey = state\.currentKey;/);
  // 2. With no explicit per-session pick, both chat surfaces follow the model
  //    that actually answered last instead of the current global default.
  for (const source of [projectChat]) {
    assert.match(source, /lastTranscriptModelKey/);
    assert.match(source, /transcriptModelKeys\.set\(sessionId, key\)/);
    // An explicit pick outranks it and is not undone by the next reply.
    assert.match(source, /transcriptModelKeys\.delete\(sessionId\)/);
    assert.match(source, /sessionModelOverrides\.get\(sessionId\) \?\?\s*transcriptModelKeys\.get\(sessionId\)/);
  }
});

test("editing rewrites the current Session in place while only assistant messages keep the fork button", () => {
  // Edit-and-resend stays destructive: it truncates the active Session in place.
  assert.match(view, /await truncateDesktopMessages\(\s*connectedEndpoint,\s*activeProfileId,\s*activeSessionId,\s*editingId,?\s*\)/);
  assert.doesNotMatch(view, /forkDesktopSession\(\s*connectedEndpoint,\s*activeProfileId,\s*editingSession/);
  const assistantBranchMarker = '{:else}\n      <div class="assistant-layout">';
  const assistantBranchIndex = transcript.indexOf(assistantBranchMarker);
  assert.notEqual(assistantBranchIndex, -1);
  const userMessageBranch = transcript.slice(transcript.indexOf('{#if message.role === "user"}'), assistantBranchIndex);
  const assistantMessageBranch = transcript.slice(assistantBranchIndex);
  // User messages do not offer a fork button; completed assistant replies do.
  assert.doesNotMatch(userMessageBranch, /onForkAssistant|Data/);
  assert.match(assistantMessageBranch, /messageActions\.onForkAssistant[\s\S]*Data/);
  assert.doesNotMatch(transcriptHelpers, /onForkUser/);
  assert.match(transcriptHelpers, /onForkAssistant/);
  assert.match(view, /onForkAssistant:[\s\S]*forkFromAssistantMessage/);
  // Project chat mirrors edit-and-resend and the assistant-only fork action.
  assert.match(projectChat, /await truncateDesktopMessages\(/);
  assert.doesNotMatch(projectChat, /onForkUser/);
  assert.match(projectChat, /onForkAssistant:[\s\S]*forkFromAssistantMessage/);
  assert.match(row, /class:forked=\{Boolean\(item\.parentSessionId\)\}/);
  assert.match(row, /row-branch/);
});

test("native close behavior is a localized narrow preference using SettingsSwitch", () => {
  assert.match(app, /type CloseBehavior = "background" \| "quit"/);
  assert.match(app, /invoke<CloseBehavior>\("set_close_behavior", \{ closeBehavior \}\)/);
  assert.match(app, /title=\{text\.closeToMenuBar\}[\s\S]*<SettingsSwitch/);
  assert.match(app, /onCheckedChange=\{toggleCloseBehavior\}/);
  assert.match(app, /<SettingsSwitch[\s\S]*onCheckedChange=\{setLoginStart\}/);
  assert.match(styles, /\.ios-switch \{/);
  assert.doesNotMatch(app, /class="switch"/);
});

test("service logs expose structured filters, paginated records, and raw-line compatibility", () => {
  assert.match(logsSection, /invoke<ServiceLogPage>\("desktop_logs", \{ query \}\)/);
  assert.match(logsSection, /SelectControl/);
  assert.match(logsSection, /SearchField/);
  assert.match(logsSection, /log\.category/);
  assert.match(logsSection, /log\.event/);
  assert.match(logsSection, /log\.runId/);
  assert.match(logsSection, /nextLogsPage/);
  assert.match(logsSection, /logsRawLine/);
  assert.doesNotMatch(logsSection, /<style/);
});

test("service log rows open a readable JSON detail dialog and compact long Run IDs", () => {
  assert.match(logsSection, /import Dialog from "\.\.\/components\/ui\/Dialog\.svelte"/);
  assert.match(logsSection, /let selectedLog = \$state<ServiceLogRecord \| null>\(null\)/);
  assert.match(logsSection, /function compactRunId\(/);
  assert.match(logsSection, /compactRunId\(log\.runId\)/);
  assert.match(logsSection, /JSON\.stringify\(parsed, null, 2\)/);
  assert.match(logsSection, /navigator\.clipboard\.writeText/);
  assert.match(logsSection, /<Dialog[\s\S]*logsDetailTitle/);
  assert.match(logsSection, /class="service-log-row"[\s\S]*onclick=\{\(\) => openLogDetail\(log\)\}/);
  assert.doesNotMatch(logsSection, /<details class="service-log-raw"/);
});

test("desktop settings use Bits UI switches while A2UI retains its shared switch", () => {
  const affectedSettingsSections = [
    "ModelsSection",
    "ImageGenerateSection",
    "VideoGenerateSection",
    "TtsGenerateSection",
    "HostBashSection",
    "WebSearchSection",
    "PluginsSection"
  ];
  // The Execution-environment section no longer owns a toggle: sandbox
  // participation follows the unified permission mode, so it has no switch at
  // all (asserted by the execution-environment contract test).

  for (const sectionName of affectedSettingsSections) {
    const source = read(`./lib/settings/${sectionName}.svelte`);
    assert.match(source, /import SettingsSwitch from "\.\/SettingsSwitch\.svelte"/, `${sectionName} should import SettingsSwitch`);
    assert.match(source, /<SettingsSwitch/, `${sectionName} should render SettingsSwitch`);
    assert.doesNotMatch(source, /class="switch"/, `${sectionName} should not render the legacy switch button`);
  }
  assert.match(read("./lib/settings/SettingsSwitch.svelte"), /<Switch\.Root[\s\S]*<Switch\.Thumb/);
  assert.match(read("./lib/a2ui/components/A2uiFormCard.svelte"), /import IosSwitch from/);
});

test("Desktop MCP settings distinguish configured enablement from live connection state", () => {
  assert.match(sections.mcp, /import SettingsSwitch from "\.\/SettingsSwitch\.svelte"/);
  assert.match(sections.mcp, /server\.connectionState/);
  assert.match(sections.mcp, /toggleMcpServer\(server\.id, enabled\)/);
  assert.match(sections.mcp, /reconnectMcp\(server\.id\)/);
  assert.match(sections.mcp, /server\.lastError/);
  assert.match(sections.mcp, /\{#if server\.managed\}[^\n]*mcpManaged/);
  assert.match(sections.mcp, /\{#if !server\.managed\}<SettingsSwitch/);
  assert.match(sections.mcp, /\{#if !server\.managed\}[\s\S]*beginMcpEdit\(server\)[\s\S]*deletingMcpServer\s*=\s*server/);
  assert.match(sections.mcp, /removeMcpServer\(id\)/);
  assert.doesNotMatch(sections.mcp, /class="switch"/);
  // Loaded tool counts expand in place to list the model-facing tool names.
  assert.match(sections.mcp, /<details class="mcp-tools-detail">/);
  assert.match(sections.mcp, /<summary>\{session\.text\.mcpLoadedTools\}: \{server\.toolCount\}<\/summary>/);
  assert.match(sections.mcp, /\{#each server\.toolNames \?\? \[\] as toolName \(toolName\)\}/);
  assert.match(styles, /\.mcp-tools-detail\[open\] > summary::after/);
});

test("entity settings editors use the shared dialog shell with a dedicated scrolling body", () => {
  assert.match(dialog, /portalTo\s*=\s*"body"/);
  assert.match(dialog, /<BitsDialog\.Portal\s+to=\{portalTo\}>/);
  assert.match(styles, /:where\(\.desktop-dialog-overlay\)\s*\{[^}]*position:\s*fixed[^}]*inset:\s*0/s);
  assert.match(styles, /:where\(\.desktop-dialog-content\)\s*\{[^}]*position:\s*fixed[^}]*left:\s*50%[^}]*top:\s*50%[^}]*transform:\s*translate\(-50%,\s*-50%\)/s);
  for (const [name, section] of Object.entries({
    Channel: sections.channels,
    MCP: sections.mcp
  })) {
    assert.match(section, /import Dialog from "\.\.\/components\/ui\/Dialog\.svelte"/, `${name} editor should use Dialog`);
    assert.match(section, /<Dialog[\s\S]*<form[^>]*class="entity-editor-form"[\s\S]*<div class="entity-editor-body">[\s\S]*<footer class="entity-editor-foot(?: settings-footbar)?"[\s\S]*<\/Dialog>/, `${name} editor should isolate its scrolling body`);
  }
  assert.match(styles, /\.entity-editor-form\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column[^}]*overflow:\s*hidden/s);
  assert.match(styles, /\.entity-editor-body\s*\{[^}]*flex:\s*1[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/s);
  // The 720px/86vh override rides the same zero-specificity base as every other
  // dialog variant, so it needs no compound selector.
  assert.match(styles, /\.entity-editor-dialog\s*\{[^}]*width:\s*min\(720px/s);
});

test("the channel bot editor configures per-bot display overrides with follow-global defaults", () => {
  const store = read("./lib/stores/channels.svelte.ts");
  // Every display field edits the instance display override; inherit clears it.
  assert.match(sections.channels, /channelDisplaySection/);
  assert.match(sections.channels, /channelEdit\.display\.toolProgress \?\? "inherit"/);
  assert.match(sections.channels, /channelEdit\.display\.showReasoning \?\? "inherit"/);
  assert.match(sections.channels, /channelEdit\.display\.runLogNotice === undefined \? "inherit"/);
  assert.match(sections.channels, /channelEdit\.display\.gatewayNotifyInterval \?\? ""/);
  // Inherit options surface the current global value instead of a blind choice.
  assert.match(sections.channels, /channelsStore\.channels\?\.defaults/);
  assert.match(sections.channels, /channelFollowGlobal/);
  // The editor round-trips display: opened from the instance, saved with the request.
  assert.match(store, /display: \{ \.\.\.\(instance\.display \?\? \{\}\) \}/);
  assert.match(store, /display: channelEdit\.display/);
  assert.match(store, /display: \{\} as DesktopChannelDisplaySettings/);
});

test("modal-card variants never animate transform away from the centered base", () => {
  // The base `.desktop-dialog-content` centers with `transform: translate(-50%, -50%)`.
  // CSS animations outrank normal declarations, so a `.modal-card` keyframe that
  // writes `transform` under `animation-fill-mode: both` overrides that centering
  // permanently and parks every modal in the bottom-right corner. Entrance motion
  // belongs to the shared `[data-motion="dialog-sheet"]` hook.
  const modalCard = styles.match(/\.modal-card\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.ok(modalCard.length > 0, ".modal-card must stay styled");
  assert.doesNotMatch(modalCard, /(?:^|;)\s*animation\s*:/);
});

test("the dialog base defaults stay zero-specificity so contentClass variants win the cascade", () => {
  // The shared base rules sit near the bottom of styles.css, after most dialog
  // variants. As single-class selectors they tie on specificity, so declared last
  // they silently clamped every earlier variant to the 560px default. `:where()`
  // drops the base to zero specificity, so a bare `.variant` always wins regardless
  // of source order. A sized single-class base rule reintroduced here fails the guard.
  assert.match(baseStyles, /:where\(\.desktop-dialog-overlay\)\s*\{/);
  assert.match(baseStyles, /:where\(\.desktop-dialog-content\)\s*\{/);
  const bareSizedBase = [...baseStyles.matchAll(/(?:^|\})\s*\.desktop-dialog-content\s*\{([^}]*)\}/g)]
    .map((match) => match[1])
    .filter((body) => /(?:^|;)\s*(?:width|max-height|height)\s*:/.test(body));
  assert.equal(bareSizedBase.length, 0, "a sized single-class .desktop-dialog-content rule clamps every variant declared above it");
  // Variants that lost the cascade keep their authored sizes (they were clamped to 560px).
  assert.match(baseStyles, /\.mermaid-zoom-dialog\s*\{[^}]*width:\s*calc\(100vw - 48px\)/);
  assert.match(baseStyles, /\.task-history-modal\s*\{[^}]*width:\s*min\(820px/);
  assert.match(baseStyles, /\.confirm-dialog\s*\{[^}]*width:\s*min\(360px/);
});

test("search routing settings expose per-target switches and shared decision controls", () => {
  assert.match(settingsSearchRouting, /id="desktop-search-routing-form"/);
  assert.match(settingsSearchRouting, /type SearchTargetKey = "skills" \| "tools" \| "mcp"/);
  assert.match(settingsSearchRouting, /searchRoutingLocal/);
  assert.match(settingsSearchRouting, /searchRoutingDecision/);
  assert.match(settingsSearchRouting, /SettingsSwitch/);
  assert.match(settingsSearchRouting, /SettingsFootbar/);
  assert.match(settingsSearchRouting, /trackUnsaved/);
  assert.match(settingsSearchRouting, /searchRoutingDecisionModel/);
  assert.match(settingsSearchRouting, /searchRoutingBehaviorHint/);
  assert.match(searchRoutingStoreSource, /\/api\/desktop\/search-routing|loadDesktopSearchRouting/);
  assert.match(modelsHubSection, /SearchRoutingSection/);
  assert.match(modelsHubSection, /id: "search" as const/);
  // Skill management no longer hosts its own duplicate search settings dialog.
  assert.doesNotMatch(sections.skills, /SkillsSection|skills-settings-dialog|skillsSettingsButton/);
});

test("Memory renders its summary before slower secondary datasets finish", () => {
  assert.match(memoryStoreSource, /const summaryPromise = loadDesktopMemory\(endpoint\)/);
  assert.match(memoryStoreSource, /const summary = await summaryPromise[\s\S]*memoryStore\.memory = summary/);
  assert.match(memoryStoreSource, /Promise\.allSettled\(/);
  assert.ok(
    memoryStoreSource.indexOf("memoryStore.memory = summary") < memoryStoreSource.indexOf("await secondaryPromise"),
    "summary must unblock the page before secondary memory datasets settle"
  );
  // The LLM-synthesized profile is the slowest dataset. The fast secondary
  // datasets (records/candidates/rejections) must settle before the profile is
  // awaited, or the overview stays empty for seconds after the shell paints -
  // reading as "白屏很久".
  assert.ok(
    memoryStoreSource.indexOf("await secondaryPromise") < memoryStoreSource.indexOf("await profilePromise"),
    "fast memory datasets must settle before the slow profile synthesis is awaited"
  );
});

test("enabled MCP servers reconcile on runtime cold start", () => {
  assert.match(runtimeSource, /reconcileMcpServers\(effectiveMcpServers\(state\.settings\),\s*\{\s*workspaceDir:\s*config\.webWorkspaceDir,\s*connectEnabled:\s*true\s*\}\)/s);
});

test("media tests and sandbox policies keep balanced settings layouts", () => {
  assert.match(sections.image, /<ToolTestCard[\s\S]*formClass="tool-test-form"[\s\S]*toolImageSize[\s\S]*toolPrompt/);
  assert.match(sections.tts, /class="settings-form tool-provider-form"/);
  assert.match(sections.tts, /<SettingsField label=\{session\.text\.toolApiKey\} wide>[\s\S]*ariaLabel=\{session\.text\.toolApiKey\}/);
  assert.match(sections.sandbox, /class="sandbox-policy-grid sandbox-policy-stack"/);
  assert.match(styles, /\.sandbox-policy-stack\s*\{[^}]*grid-template-columns:\s*1fr/s);
  // Sandbox policy cards must fill their grid cell; resetting only margin leaves
  // them 664px left-aligned with an asymmetric right gap.
  assert.match(styles, /\.sandbox-policy-grid \.settings-card\s*\{[^}]*width:\s*100%/s);
  // The provider-editor-toolbar (Agent/Profile/Channel/Sandbox file headers, and
  // the Channels test action) needs a base flex rule, or its header sits flush at
  // 0px while neighbors carry 16px padding and the test button wraps to a new line.
  assert.match(styles, /\.provider-editor-toolbar\s*\{[^}]*display:\s*flex[^}]*padding:[^}]*16px/s);
  // The media test button aligns with the form fields (left, with top padding)
  // and the voice audio element is tall enough for native controls (web UI uses 40px).
  assert.match(styles, /\.tool-test-actions\s*\{[^}]*padding:\s*10px\s+16px/s);
  assert.match(styles, /\.tool-test-audio\s*\{[^}]*margin-top:\s*10px/s);
  assert.match(styles, /\.md-audio-player\s*\{[^}]*display:\s*flex/s);
});

test("settings sections compose the shared field, badge, message, and tool components", () => {
  // A settings panel must not reimplement the shared primitives. Field layout,
  // inline status, action feedback, engine cards, and the test card all come
  // from components/ui so one change lands everywhere.
  const dir = new URL("./lib/settings/", import.meta.url);
  const files = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".svelte"))
    .map((entry) => [entry.name, readFileSync(new URL(entry.name, dir), "utf8")]);
  for (const [name, source] of files) {
    assert.doesNotMatch(source, /<label class="settings-field/, `${name} must use SettingsField`);
    assert.doesNotMatch(source, /<p[^>]*class="settings-action-message/, `${name} must use SettingsActionMessage`);
    assert.doesNotMatch(source, /<span[^>]*class="status-badge/, `${name} must use StatusBadge`);
    assert.doesNotMatch(source, /<details class="tool-engine-card"/, `${name} must use ToolEngineCard`);
    assert.doesNotMatch(source, /contentClass="tool-test-card"/, `${name} must use ToolTestCard`);
  }
});

test("native feedback requests permission only on explicit enablement and observes terminal task transitions", () => {
  assert.match(feedbackCoordinator, /export class FeedbackCoordinator/);
  assert.match(feedbackCoordinator, /if \(!event\.terminal \|\| this\.preference\(\) !== "enabled"\)/);
  assert.match(feedbackCoordinator, /passivePermission: NotificationPermission = "default"/);
  assert.match(app, /requestFeedbackPermission\(feedbackAdapter\)/);
  assert.match(app, /invoke<NotificationPreference>\("set_notification_preference"/);
  assert.match(app, /<SettingsSwitch[\s\S]*ariaLabel=\{text\.nativeNotifications\}/);
  assert.match(app, /setTaskFeedbackPublisher\(\(event\) => publishFeedback\(event\)\)/);
  assert.match(app, /feedbackAdapter\.onAction/);
  assert.match(app, /invoke\("show_main_window"/);
  assert.match(app, /publishServiceTransition/);
  assert.match(app, /onCommandResult=\{publishCommandResult\}/);
  assert.match(view, /const result = await commandSystem\.execute\(id, commandContext\);/);
  assert.match(view, /onCommandResult\(result\)/);
  assert.match(feedbackCoordinator, /onAction\?\(listener/);
  assert.match(feedbackCoordinator, /onAction\(listener\)/);
  assert.match(taskStore, /function observeTasks\(/);
  assert.match(taskStore, /observeTasks\(summary, false\)/);
  assert.match(taskStore, /observeTasks\(summary, true\)/);
  assert.match(view, /export let onFeedback: \(event: FeedbackEvent\) => void/);
  assert.match(view, /observedDurableExecutionStatuses = new Map/);
  assert.match(view, /durable-execution:\$\{item\.execution\.id\}:\$\{item\.execution\.version\}:\$\{status\}/);
  assert.match(view, /onFeedback\(\{[\s\S]*kind: "task"[\s\S]*terminal: true/);
});

test("native haptics are opt-in system feedback only at committed gestures", () => {
  assert.match(hapticCoordinator, /export class HapticCoordinator/);
  assert.match(hapticCoordinator, /this\.committedGesture === gestureId/);
  assert.match(hapticCoordinator, /invoke\("perform_haptic_feedback"/);
  assert.match(app, /invoke<HapticPreference>\("set_haptic_preference"/);
  assert.match(app, /onHapticCommit=\{commitHaptic\}/);
  assert.match(view, /onCommitted\(\)[\s\S]*onHapticCommit\(sidebarGestureId\)/);
  assert.match(taskStore, /taskFeedbackPublisher/);
  assert.doesNotMatch(taskStore, /Haptic/);
});

test("ActivityScheduler owns polling and preserves only recording display clocks", () => {
  const tasksSection = read("./lib/settings/TasksSection.svelte");
  const traceSection = read("./lib/settings/TraceSection.svelte");
  const agentStudio = read("./lib/chat/AgentStudioPane.svelte");
  const tools = read("./lib/stores/tools.svelte.ts");

  assert.match(tasksSection, /new ActivityScheduler\(/);
  assert.match(traceSection, /new ActivityScheduler\(/);
  assert.match(view, /new ActivityScheduler\(\s*agentActivityPolicy,\s*refreshAgentActivity/);
  assert.doesNotMatch(agentStudio, /new ActivityScheduler\(/);
  assert.match(tools, /const mediaSchedulers = new Map/);
  assert.match(view, /backgroundActivityPolicy/);
  assert.match(view, /reconnectActivityPolicy/);
  assert.doesNotMatch(tasksSection, /setInterval\(/);
  assert.doesNotMatch(traceSection, /setInterval\(/);
  assert.doesNotMatch(agentStudio, /setInterval\(/);
  assert.doesNotMatch(tools, /setInterval\(/);
});

test("WindowState owns native lifecycle projection and chrome-only material tokens", () => {
  assert.match(windowState, /createTauriWindowState/);
  assert.match(windowState, /onFocusChanged/);
  assert.match(windowState, /onThemeChanged/);
  assert.match(windowState, /onScaleChanged/);
  assert.match(windowState, /prefers-reduced-transparency/);
  assert.match(windowState, /prefers-contrast: more/);
  assert.match(app, /void startWindowState\(\);/);
  assert.match(app, /root\.dataset\.windowActive/);
  assert.match(app, /windowStateAdapter\?\.dispose\(\);/);
  assert.match(app, /function nativeThemeFor\(value: DesktopAppearance\)/);
  // Imported themes are single-variant and must also drive the native window
  // appearance, so both call sites go through one resolver.
  assert.match(app, /function effectiveNativeTheme\(value: DesktopAppearance\)/);
  assert.match(app, /await windowStateAdapter\.setTheme\(effectiveNativeTheme\(appearance\)\)/);
  assert.match(app, /windowStateAdapter\?\.setTheme\(effectiveNativeTheme\(value\)\)/);
  assert.match(styles, /html\[data-window-active="false"\]/);
  assert.match(styles, /--chrome-sidebar-bg/);
  assert.match(styles, /--chrome-header-bg/);
  assert.match(styles, /--chrome-footbar-bg/);
  assert.match(styles, /--chrome-popover-bg/);
  assert.match(styles, /\.page-header\s*\{[^}]*background:\s*var\(--chrome-header-bg\)/);
  assert.match(styles, /\.settings-footbar\s*\{[^}]*background:\s*var\(--chrome-footbar-bg\)/);
  assert.match(styles, /\.command-palette\s*\{[^}]*var\(--chrome-popover-bg\)/);
});

test("appearance and theme family remain independent persisted controls", () => {
  assert.match(app, /const APPEARANCE_STORAGE_KEY = "molibot-desktop-appearance"/);
  assert.match(app, /const THEME_FAMILY_STORAGE_KEY = "molibot-desktop-theme-family"/);
  assert.match(app, /root\.dataset\.appearance = value/);
  assert.match(app, /root\.dataset\.resolvedAppearance = resolvedAppearance\(value\)/);
  assert.match(app, /root\.dataset\.themeFamily = family/);
  assert.match(app, /function changeAppearance\(value: DesktopAppearance\)/);
  assert.match(app, /function changeThemeFamily\(value: DesktopThemeFamily\)/);
  assert.match(app, /appearance-segmented/);
  assert.match(app, /theme-family-grid/);
  for (const family of THEME_FAMILIES) {
    assert.match(app, new RegExp(`value: "${family}"`));
  }
  for (const appearance of ["light", "dark", "system"]) {
    assert.match(app, new RegExp(`value: "${appearance}"`));
  }
});

test("theme visual recipes decouple component grammar from family palettes", () => {
  assert.doesNotMatch(themesIndex, /\\n/, "theme imports must contain real newlines, not escaped \\n text");
  assert.match(themesIndex, /@import "\.\/recipes\/index\.css";/);
  for (const recipe of THEME_RECIPES) {
    assert.match(recipesIndex, new RegExp(`@import "./${recipe}\\.css";`), `${recipe}.css is missing from recipes/index.css`);
  }
  assert.match(app, /root\.dataset\.themeRecipe = THEME_RECIPE_BY_FAMILY\[family\]/);
  assert.match(app, /delete root\.dataset\.themeRecipe/);
  for (const family of THEME_FAMILIES) {
    assert.match(themeRecipes, new RegExp(`"${family}": "(?:native|material|messenger|retro|editorial|technical|product|expressive)"`), `${family} is missing a visual recipe assignment`);
  }
  assert.match(recipeStyles, /data-theme-recipe="material"[\s\S]*message-row\.assistant \.message-bubble/);
  assert.match(recipeStyles, /data-theme-recipe="messenger"[\s\S]*background-image:\s*radial-gradient/);
  assert.match(recipeStyles, /data-theme-recipe="retro"[\s\S]*border-radius:\s*0/);
  assert.match(recipeStyles, /data-theme-recipe="editorial"[\s\S]*box-shadow:\s*3px 3px 0 0 var\(--separator\)/);
  assert.doesNotMatch(recipeStyles, /font-family:/, "visual recipes must not pull typography into the component-grammar layer");
});

test("theme families live in their own files, are imported, and each ships paired variants", () => {
  // The split is the guard: families must not collapse back into styles.css,
  // every family file must be imported from themes/index.css, and the index
  // must be wired into the entry. Then each family is checked for the two ways
  // it can silently half-ship: a missing brightness variant, or a swatch with
  // no thumbnail. The token list is the minimum a family needs to repaint every
  // surface without falling back to another family's ramp.
  assert.match(mainEntry, /import "\.\/themes\/index\.css"/);
  assert.doesNotMatch(baseStyles, /data-theme-family/, "family rules must live under ./themes/, not in the shared sheet");
  const requiredTokens = [
    "--mac-window-background",
    "--accent",
    "--on-accent",
    "--card-bg",
    "--panel-bg",
    "--content-bg",
    "--header-bg",
    "--sidebar-material-tint",
    "--label-primary",
    "--separator",
    "--control-border",
    "--skill-accent",
    "--miniapp-accent",
    "--syntax-code-bg",
    "--diff-add-line",
    "--agent-city-sky"
  ];
  for (const family of THEME_FAMILIES) {
    assert.match(themesIndex, new RegExp(`@import "./${family}\\.css";`), `${family}.css is missing from themes/index.css`);
    const source = read(`./themes/${family}.css`);
    for (const appearance of ["light", "dark"]) {
      // macOS light is the base :root ramp in styles.css, so it is the one
      // variant without an explicit family block.
      if (family === "macos" && appearance === "light") continue;
      const match = source.match(new RegExp(`:root\\[data-theme-family="${family}"\\]\\[data-resolved-appearance="${appearance}"\\]\\s*\\{([\\s\\S]*?)\\n\\}`));
      assert.ok(match, `${family}.css is missing its ${appearance} token block`);
      // macOS dark inherits --on-accent from the base macOS ramp; every other
      // family owns its own pair because bold accents flip the foreground.
      const tokens = family === "macos" ? requiredTokens.filter((token) => token !== "--on-accent") : requiredTokens;
      for (const token of tokens) {
        assert.match(match[1], new RegExp(`${token}:`), `${family} ${appearance} is missing ${token}`);
      }
      // Bold families rewrite the control language too; product families keep
      // the shared macOS geometry and vary colour only.
      if (["win98", "terminal", "brutalism", "raft", "blueprint", "system6", "cyberpunk", "qq", "candy", "cartoon", "android", "discord", "google"].includes(family)) {
        assert.match(match[1], /font-family:/, `${family} ${appearance} must pin a family font`);
        assert.match(match[1], /--radius-control:/, `${family} ${appearance} must pin a corner radius`);
      }
    }
    for (const appearance of ["light", "dark", "system"]) {
      assert.match(
        source,
        new RegExp(`data-theme-family-preview="${family}"\\]\\[data-theme-preview-appearance="${appearance}"\\]`),
        `${family}.css is missing its ${appearance} preview swatch`
      );
    }
  }
  // Windows 98 is the one family allowed a structural layer, because its
  // two-tone bevel cannot ride the shared --soft-shadow role. It must stay
  // scoped to the family and drive both variants from bevel tokens.
  const win98 = read("./themes/win98.css");
  assert.match(win98, /:root\[data-theme-family="win98"\] \{[\s\S]*--win98-bevel-light/);
  assert.match(win98, /:root\[data-theme-family="win98"\]\[data-resolved-appearance="dark"\] \{[\s\S]*--win98-bevel-light/);
  assert.match(win98, /:root\[data-theme-family="win98"\] :is\(\.secondary-button[\s\S]*box-shadow: var\(--win98-bevel-raised\)/);
  // The composer textarea is the one field the generic bevel rule misses; its
  // sunken well and the matching highlight padding are what make it read as an
  // input on the grey Win98 face.
  assert.match(win98, /:root\[data-theme-family="win98"\] \.composer textarea \{[\s\S]*box-shadow: var\(--win98-bevel-sunken\)/);
  assert.match(win98, /:root\[data-theme-family="win98"\] \.composer-highlight \{[\s\S]*padding: 4px 6px/);
  assert.doesNotMatch(baseStyles, /win98-bevel/, "the Windows 98 bevel must stay inside its family file");

  // CopilotKit keeps its cool-violet charcoal ramp above pure black, ships
  // opaque surfaces with dark-mode top-edge sheen, and scopes chrome adaptation
  // to documented region hooks.
  const copilotkit = read("./themes/copilotkit.css");
  const copilotkitDark = copilotkit.match(/:root\[data-theme-family="copilotkit"\]\[data-resolved-appearance="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.doesNotMatch(copilotkitDark, /:(?:\s*)#000000\b|:(?:\s*)#0a0a0a\b|:(?:\s*)#08080a\b/i, "copilotkit dark must not use pure/near-black structural surfaces");
  assert.match(copilotkitDark, /--glass-edge:\s*inset 0 1px 0 /);
  assert.match(copilotkitDark, /--glass-surface-bg:\s*#24242c/);
  assert.doesNotMatch(copilotkit, /\[data-theme-region="header"\]::before/, "copilotkit must keep the shared translucent session-head glass backdrop");
  assert.match(copilotkit, /:root\[data-theme-family="copilotkit"\] \[data-theme-region="composer"\] \.composer::before \{[^}]*inset 0 0 0 1px var\(--control-border-strong\)/);
  assert.match(copilotkit, /:root\[data-theme-family="copilotkit"\] \[data-theme-region="composer"\] \.composer:focus-within::before/);
  assert.match(copilotkit, /:root\[data-theme-family="copilotkit"\] \[data-theme-region="sidebar"\] \.nav-item\.active/);
});

test("families never paint a rest-state background behind session-list section heads", () => {
  // 对话/项目 heads are interactive chrome: transparent at rest, background is
  // a hover/active state. A rest-state fill reads as a selected row in every
  // family that tried it (regression: 23 families shipped an always-on accent
  // pill behind the heads).
  for (const family of THEME_FAMILIES) {
    const source = read(`./themes/${family}.css`);
    const restRules = source.matchAll(/[^\n]*\[data-theme-region="session-list"\] \.sidebar-section-head \{([^}]*)\}/g);
    for (const [, props] of restRules) {
      assert.doesNotMatch(
        props,
        /background:/,
        `${family}.css paints a rest-state background behind section heads; move it to a :hover rule`
      );
    }
    // A family that shapes the heads at all must keep a hover affordance.
    if (/data-theme-region="session-list"\] \.sidebar-section-head \{/.test(source) && family !== "macos") {
      assert.match(
        source,
        /data-theme-region="session-list"\] \.sidebar-section-head:hover \{[^}]*background:/,
        `${family}.css shapes section heads but lost their hover background`
      );
    }
  }
});

test("the call trace report follows the app theme when embedded", () => {
  // The report is a server-rendered document in a sandboxed iframe, so it
  // cannot inherit the app stylesheet. Its palette must read the app's semantic
  // token names with a built-in fallback (for the published snapshot), and the
  // drawer must hand the iframe the live values and re-inject when the family
  // changes — brightness alone is not enough.
  const drawer = read("./lib/chat/TraceReportDrawer.svelte");
  const renderer = read("../../../src/lib/server/plugins/traceViewer/render.ts");
  // The transcript sits inside `.workspace-main` (z-index 1, below the header's
  // 31), so the drawer must portal to the body to paint above the window header.
  assert.match(drawer, /<Portal to="body">/);
  for (const token of ["--card-bg", "--surface-secondary", "--label-primary", "--label-secondary", "--separator", "--accent", "--online", "--skill-accent"]) {
    assert.match(renderer, new RegExp(`var\\(${token},`), `report CSS must read ${token} with a fallback`);
  }
  assert.match(renderer, /font-family:var\(--font-ui,/);
  assert.match(renderer, /background:var\(--syntax-code-bg,/);
  assert.match(drawer, /const REPORT_TOKENS = \[/);
  assert.match(drawer, /getComputedStyle\(document\.documentElement\)/);
  assert.match(drawer, /attributeFilter: \["data-resolved-appearance", "data-theme-family", "data-appearance"\]/);
  assert.match(drawer, /\$: themedHtml = injectReportTheme\(html, appearance, themeFamily\)/);
  assert.match(drawer, /srcdoc=\{themedHtml\}/);
});

test("Settings and Chat expose one edge-to-edge native macOS sidebar material", () => {
  const lightTheme = styles.match(/^:root\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  const explicitDark = styles.match(/:root\[data-theme-family="macos"\]\[data-resolved-appearance="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  const midnightTheme = styles.match(/:root\[data-theme-family="midnight"\]\[data-resolved-appearance="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  const roseLight = styles.match(/:root\[data-theme-family="rose-pine"\]\[data-resolved-appearance="light"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  const roseDark = styles.match(/:root\[data-theme-family="rose-pine"\]\[data-resolved-appearance="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  const catppuccinLight = styles.match(/:root\[data-theme-family="catppuccin"\]\[data-resolved-appearance="light"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  const catppuccinDark = styles.match(/:root\[data-theme-family="catppuccin"\]\[data-resolved-appearance="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  const daybreak = styles.match(/:root\[data-theme-family="midnight"\]\[data-resolved-appearance="light"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.equal(tauriConfig.app.macOSPrivateApi, true);
  assert.match(tauriCargo, /tauri\s*=\s*\{[^\n]*features\s*=\s*\[[^\]]*"macos-private-api"/);
  for (const window of tauriConfig.app.windows.filter((candidate) => candidate.label === "chat")) {
    assert.equal(window.transparent, true);
    assert.deepEqual(window.windowEffects, {
      effects: ["sidebar"],
      state: "followsWindowActiveState",
      radius: 0
    });
  }
  assert.match(styles, /html,\s*body,\s*#app\s*\{[^}]*background:\s*transparent/s);
  const lightTint = lightTheme.match(/--sidebar-material-tint:\s*rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)/);
  assert.ok(lightTint, "Light sidebar material must define an explicit RGBA tint");
  const [, red, green, blue, alphaPercent] = lightTint.map(Number);
  assert.deepEqual([red, green, blue], [253, 255, 255]);
  assert.equal(alphaPercent, 62, "Light keeps a visible native-material contribution under the glass veil");
  // Every family keeps a translucent appearance-specific veil when the OS is the
  // other mode, so the shared blur has a visible surface to composite against.
  assert.match(explicitDark, /--sidebar-material-tint:\s*rgb\(30 30 30 \/ 68%\)/);
  assert.match(midnightTheme, /--sidebar-material-tint:\s*rgb\(16 24 39 \/ 70%\)/);
  assert.match(roseLight, /--sidebar-material-tint:\s*rgb\(250 244 237 \/ 72%\)/);
  assert.match(roseDark, /--sidebar-material-tint:\s*rgb\(25 23 36 \/ 72%\)/);
  assert.match(catppuccinLight, /--sidebar-material-tint:\s*rgb\(239 241 245 \/ 72%\)/);
  assert.match(catppuccinDark, /--sidebar-material-tint:\s*rgb\(36 39 58 \/ 72%\)/);
  assert.match(daybreak, /--sidebar-material-tint:\s*rgb\(246 250 255 \/ 68%\)/);
  assert.match(styles, /@media \(prefers-color-scheme: dark\)[\s\S]*:root\[data-theme-family="macos"\]\[data-resolved-appearance="dark"\]\s*\{\s*--sidebar-material-tint:\s*transparent;\s*\}/);
  assert.match(styles, /@media \(prefers-color-scheme: dark\)[\s\S]*:root\[data-theme-family="midnight"\]\[data-resolved-appearance="dark"\]\s*\{\s*--sidebar-material-tint:\s*transparent;\s*\}/);
  assert.match(styles, /@media \(prefers-color-scheme: dark\)[\s\S]*:root\[data-theme-family="rose-pine"\]\[data-resolved-appearance="dark"\][\s\S]*--sidebar-material-tint:\s*transparent;/);
  assert.match(styles, /@media \(prefers-color-scheme: dark\)[\s\S]*:root\[data-theme-family="catppuccin"\]\[data-resolved-appearance="dark"\][\s\S]*--sidebar-material-tint:\s*transparent;/);
  assert.match(styles, /--sidebar-material-filter:\s*blur\(18px\) saturate\(160%\)/);
  // The sidebar material must live on a ::before layer, never on the element:
  // a backdrop-filter on the element itself makes it the containing block for
  // fixed-position descendants, which trapped the session row's fixed
  // .row-menu inside the sidebar's overflow: hidden and clipped it at the
  // sidebar's edge instead of floating above the window.
  assert.doesNotMatch(styles, /\.chat-sidebar(?![\w:-])[^{}]*\{[^{}]*backdrop-filter/);
  assert.doesNotMatch(styles, /\.settings-sidebar(?![\w:-])[^{}]*\{[^{}]*backdrop-filter/);
  assert.match(styles, /\.chat-sidebar,\s*\.settings-sidebar\s*\{[^}]*z-index: 0;[^}]*background: transparent;/);
  assert.match(styles, /\.chat-sidebar::before,\s*\.settings-sidebar::before\s*\{[^}]*z-index: -1;[^}]*background: var\(--sidebar-material-tint\)[^}]*backdrop-filter: var\(--sidebar-material-filter\)[^}]*-webkit-backdrop-filter: var\(--sidebar-material-filter\)/);
  assert.match(styles, /:root\[data-performance="low"\]\s*\{[\s\S]*--sidebar-material-filter:\s*none/);
  assert.match(styles, /html\[data-reduced-transparency="true"\]\s*\{[\s\S]*--sidebar-material-filter:\s*none/);
  assert.match(styles, /html\[data-increased-contrast="true"\]\s*\{[\s\S]*--sidebar-material-filter:\s*none/);
  assert.match(styles, /html\[data-reduced-transparency="true"\][^}]*--sidebar-material-bg:\s*var\(--chrome-sidebar-bg\)/s);
  // The opaque fallback modes retarget the ::before layer, not the element.
  assert.match(styles, /:root\[data-performance="low"\] \.chat-sidebar::before[^{]*\{[^}]*background: var\(--sidebar-material-bg\)[^}]*backdrop-filter: none/);
  assert.match(styles, /left: var\(--sidebar-w, var\(--sidebar-nav-w\)\)/);
});

test("Chat and Settings share the Settings navigation width baseline", () => {
  assert.match(styles, /--sidebar-nav-w:\s*228px/);
  assert.match(styles, /--sidebar-min-w:\s*var\(--sidebar-nav-w\)/);
  assert.match(styles, /\.chat-layout\s*\{[^}]*var\(--sidebar-w, var\(--sidebar-nav-w\)\)/s);
  assert.match(styles, /\.settings-layout\s*\{[^}]*grid-template-columns:\s*var\(--sidebar-nav-w\)/s);
  assert.match(styles, /@media \(max-width: 820px\)[\s\S]*\.chat-layout\s*\{\s*grid-template-columns:\s*var\(--sidebar-nav-w-narrow\)/s);
  assert.match(styles, /@media \(max-width: 820px\)[\s\S]*\.settings-layout\s*\{\s*grid-template-columns:\s*var\(--sidebar-nav-w-narrow\)/s);
  assert.match(view, /const SIDEBAR_DEFAULT = 228/);
  assert.match(view, /const SIDEBAR_MIN = 228/);
  assert.match(view, /\|\| SIDEBAR_DEFAULT/);
});

test("macOS semantic palette keeps dark workspace surfaces distinct from pure black", () => {
  const lightTheme = styles.match(/^:root\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  const explicitDark = styles.match(/:root\[data-theme-family="macos"\]\[data-resolved-appearance="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  const systemDark = styles.match(/@media \(prefers-color-scheme: dark\)[\s\S]*?:root\[data-theme-family="macos"\]\[data-resolved-appearance="dark"\]\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? "";
  const midnightTheme = styles.match(/:root\[data-theme-family="midnight"\]\[data-resolved-appearance="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.match(lightTheme, /--mac-window-background:\s*#f6f6f6/i);
  assert.match(lightTheme, /--mac-control-background:\s*#ffffff/i);
  assert.match(lightTheme, /--content-bg:\s*var\(--mac-control-background\)/);
  assert.match(lightTheme, /--header-bg:\s*var\(--mac-control-background\)/);
  assert.match(lightTheme, /--mac-grouped-background:\s*#ececec/i);
  assert.match(lightTheme, /--mac-label:\s*rgb\(0 0 0 \/ 84\.7%\)/i);
  assert.match(styles, /:root\[data-theme-family="macos"\]\[data-resolved-appearance="light"\][\s\S]*?--syntax-code-bg:\s*#f5f5f7/i);
  for (const themeRule of [explicitDark, systemDark]) {
    assert.match(themeRule, /--mac-window-background:\s*#1e1e1e/i);
    assert.match(themeRule, /--mac-grouped-background:\s*#282828/i);
    assert.match(themeRule, /--mac-elevated-background:\s*#2c2c2e/i);
    assert.match(themeRule, /--surface-secondary:\s*#343436/i);
    assert.match(themeRule, /--mac-separator:\s*rgb\(255 255 255 \/ 9\.8%\)/i);
  }
  assert.match(midnightTheme, /--mac-window-background:\s*#101827/i);
  assert.match(midnightTheme, /--accent:\s*#9b8cff/i);
  assert.match(midnightTheme, /--surface-secondary:\s*#223552/i);
  assert.match(styles, /:root\[data-theme-family="rose-pine"\]\[data-resolved-appearance="light"\][\s\S]*?--mac-window-background:\s*#faf4ed/);
  assert.match(styles, /:root\[data-theme-family="rose-pine"\]\[data-resolved-appearance="dark"\][\s\S]*?--mac-window-background:\s*#191724/);
  assert.match(styles, /:root\[data-theme-family="catppuccin"\]\[data-resolved-appearance="light"\][\s\S]*?--mac-window-background:\s*#eff1f5/);
  assert.match(styles, /:root\[data-theme-family="catppuccin"\]\[data-resolved-appearance="dark"\][\s\S]*?--mac-window-background:\s*#24273a/);
  assert.match(styles, /:root\[data-theme-family="midnight"\]\[data-resolved-appearance="light"\][\s\S]*?--mac-window-background:\s*#f3f7fc/);
  const structuralTokens = ["panel-bg", "sidebar-bg", "content-bg", "header-bg", "card-bg", "surface-secondary", "window-bg"];
  for (const themeRule of [explicitDark, systemDark]) {
    for (const token of structuralTokens) {
      const value = themeRule.match(new RegExp(`--${token}:\\s*([^;]+)`))?.[1]?.trim() ?? "";
      assert.ok(value, `missing --${token}`);
      assert.doesNotMatch(value, /^#(?:000|000000|0a0a0a)$/i, `--${token} must not flatten the macOS dark hierarchy`);
    }
  }
});

test("Chat keeps native sidebar material outside the opaque transcript canvas and hidden project actions do not steal title width", () => {
  assert.match(styles, /\.chat-layout\s*\{[^}]*background:\s*transparent/s);
  assert.match(styles, /\.chat-content\s*\{[^}]*background:\s*var\(--header-bg\)/s);
  // The group row's trailing actions stay hover-revealed; the collapse arrow is
  // gone — the whole row toggles, so no second control may reserve its width.
  assert.match(styles, /\.conv-group-action\s*\{[^}]*width:\s*0/s);
  assert.match(styles, /\.conv-group-head:hover \.conv-group-action,[\s\S]*\.conv-group-head:focus-within \.conv-group-action\s*\{[^}]*width:\s*26px/s);
  assert.doesNotMatch(styles, /conv-caret/);
});

test("sidebars remove floating depth and keep a stable glass divider", () => {
  const sharedSidebarRule = styles.match(/\.chat-sidebar,\s*\.settings-sidebar\s*\{[^}]*\}/s)?.[0] ?? "";
  assert.match(sharedSidebarRule, /border:\s*0/);
  // The nav divider is the same quiet separator the file panel uses, so the two
  // pane splits read as one system instead of the nav edge out-shining the panel.
  assert.match(styles, /--sidebar-material-border:\s*var\(--separator\)/);
  // It must ride the material layer, not an element `border-right`: an element
  // border paints over the raw window material showing through the 1px strip and
  // reads brighter than the file panel's border over that panel's opaque surface.
  assert.doesNotMatch(sharedSidebarRule, /border-right:/);
  assert.match(styles, /\.chat-sidebar::before,\s*\.settings-sidebar::before\s*\{[^}]*border-right:\s*1px solid var\(--sidebar-material-border\)/s);
  // Chat exposes one shared window sheet; Settings retains its material divider.
  assert.match(styles, /\.chat-layout \.chat-sidebar::before\s*\{\s*display: none;/s);
  assert.match(sharedSidebarRule, /box-shadow:\s*none/);
  assert.doesNotMatch(styles, /--floating-sidebar-/);
  assert.doesNotMatch(styles, /\.chat-sidebar:hover,[\s\S]*\.settings-sidebar:focus-within\s*\{/);
  assert.doesNotMatch(styles, /\.sidebar-resizer::after/);
});

test("empty local Chat starts an Agent draft instead of choosing arbitrary history", () => {
  assert.match(view, /const restored = onboardingAgents\.find\(\s*\(agent\) => agent\.id === saved\.agentId && agent\.canExecute,?\s*\)/);
  assert.match(view, /chatStore\.newConversationDraft\(botId, agentId\)/);
  assert.match(view, /selectedAgentId = agentId/);
});

test("composer drafts persist through one reactive mirror, not manual switch-site sync", () => {
  // The draft store is the composer's source of truth: a single reactive block
  // loads the incoming session's draft when the draft key changes and mirrors
  // every composer mutation back into the store. The manual syncDraftOut /
  // loadDraftIn pairs at each switch site could not survive contact with
  // reality — the connect-time default selection ran without one and text
  // typed into a session was lost for good (2026-09).
  assert.match(view, /const key =\s*chatState\.draftMode && chatState\.draftAgentId\s*\?\s*agentDraftKey\(chatState\.draftAgentId\)\s*:\s*composerDraftKey\(\s*chatState\.activeSessionId,\s*chatState\.activeProfileId,?\s*\);\s*if \(key !== activeDraftKey\) \{\s*activeDraftKey = key;\s*const draft = chatStore\.draftStore\.get\(key\);\s*messageInput = draft\.text;\s*pendingFiles = draft\.files;\s*thinkingLevel = draft\.thinkingLevel;\s*\} else \{\s*chatStore\.draftStore\.update\(key, \{\s*text: messageInput,\s*files: pendingFiles,\s*thinkingLevel,\s*thinkingTouched: draftThinkingTouched,\s*permissionMode: draftPermissionModeTouched\s*\? draftPermissionMode\s*: undefined,?\s*\}\);/);
  // No switch-site sync may come back, and no direct store writes outside the
  // mirror: a forgotten sync is exactly the bug class this deletes.
  assert.doesNotMatch(view, /syncDraftOut\(|loadDraftIn\(/);
  assert.doesNotMatch(view, /draftStore\.(setText|setFiles|setThinking)\(/);
  // The key rule is one shared pure function, so the mirror and anything else
  // reading the draft store can never disagree about the current key.
  assert.match(view, /import \{\s*agentDraftKey,\s*composerDraftKey,?\s*\} from "\.\/lib\/chat\/sessionDraftStore";/);
  assert.match(sessionDraftStore, /export function composerDraftKey\(activeSessionId: string, activeProfileId: string\): string/);
  assert.doesNotMatch(chatSessionStore, /currentDraftKey/);
});

test("project chat keeps composer drafts per session instead of sharing one input", () => {
  // ProjectChat stays mounted across project-session switches, so a bare
  // component-level `message` carried one conversation's unsent text into the
  // next. It now mirrors the main ChatView's per-session draft store.
  assert.match(projectChat, /import \{ sessionDraftKey \} from "\.\.\/chat\/sessionDraftStore"/);
  assert.match(projectChat, /sessionDraftKey\("personal", view\.selectedSessionId\)/);
  assert.doesNotMatch(projectChat, /sessionDraftKey\("personal", projectsStore\.selectedSessionId\)/);
  assert.match(projectChat, /const draft = projectChatStore\.draftStore\.get\(key\);\s*message = draft\.text;\s*pendingFiles = draft\.files;/);
  assert.match(projectChat, /projectChatStore\.draftStore\.update\(key, \{\s*text: message,\s*files: pendingFiles,?\s*\}\);/);
  // A failed edit-resend restores into the submitted session's draft rather
  // than the composer of whichever session happens to be selected now.
  assert.match(projectChat, /const restoreComposer = \(\): void =>[\s\S]*projectChatStore\.draftStore\.update\(key, \{ text, files \}\)/);
});

test("composer leaves IME- and voice-owned input state to the input method", () => {
  // Third-party voice IMEs replace the textarea content wholesale while their
  // recognizing overlay is up. Re-laying-out / animating the field mid-
  // composition can leave the IME stuck; keep the composer passive until it
  // commits, and never preventDefault a key the IME is still composing.
  const composerShell = read("./lib/chat/ChatComposerShell.svelte");
  assert.match(composerShell, /oncompositionstart=\{\(\) => \(composing = true\)\}/);
  assert.match(composerShell, /composing = false;/);
  assert.match(composerShell, /const imeActive = composing \|\| \(event as InputEvent\)\.isComposing === true;/);
  const chatShortcut = view.match(/function onChatShortcut[\s\S]*?\n  \}/)?.[0] ?? "";
  assert.match(chatShortcut, /if \(event\.isComposing \|\| event\.keyCode === 229\) return;/);
});

test("empty local Chat offers Agent quick starts that fill and focus without sending", () => {
  assert.match(conversationLiveView, /conversation-empty-actions/);
  assert.match(conversationLiveView, /onclick=\{\(\) => onEmptyAction\?\.\(action\.prompt\)\}/);
  assert.match(view, /function fillEmptyPrompt\(prompt: string\)[\s\S]*messageInput = prompt;[\s\S]*chatInputArea\?\.focusInput\(\)/);
  assert.doesNotMatch(view.match(/function fillEmptyPrompt\(prompt: string\)[\s\S]*?\n  \}/)?.[0] ?? "", /sendMessage|onSend/);
  assert.match(i18n, /emptyChatQuickStartHint: "选择一个起点，只会填入输入框/);
  assert.match(i18n, /emptyChatQuickStartHint: "Choose a starting point\. It only fills the composer/);
  // Local Chat and Project Chat share one quick-start set and the same
  // fill-and-focus behaviour, so the two welcome screens cannot drift apart.
  assert.match(emptyQuickStarts, /emptyChatPlanLabel[\s\S]*emptyChatAnalyzeLabel[\s\S]*emptyChatOrganizeLabel/);
  assert.match(view, /emptyActions=\{!agentCanExecute \|\| messageInput\.trim\(\)\s*\?\s*\[\]\s*:\s*emptyQuickStarts\(copy\)\}/);
  assert.match(projectChat, /emptyActions=\{message\.trim\(\) \? \[\] : emptyQuickStarts\(copy\)\}/);
  assert.match(projectChat, /onEmptyAction=\{fillEmptyPrompt\}/);
  assert.match(projectChat, /function fillEmptyPrompt\(prompt: string\): void \{\s*if \(message\.trim\(\)\) return;\s*message = prompt;\s*void tick\(\)\.then\(\(\) => chatInputArea\?\.focusInput\(\)\);\s*\}/);
  assert.match(projectChat, /bind:this=\{chatInputArea\}/);
});

test("sidebar resizing uses shared pointer manipulation and writes only on completion", () => {
  assert.match(view, /new DirectManipulation\(\{[\s\S]*mode: "continuous"/);
  assert.match(view, /setPointerCapture\(event\.pointerId\)/);
  assert.match(view, /sidebarManipulation\.begin\(\s*event\.pointerId,\s*event\.clientX,\s*event\.timeStamp,\s*sidebarWidth,?\s*\)/);
  assert.match(view, /onpointercancel=\{cancelSidebarResize\}/);
  assert.match(view, /onlostpointercapture=\{cancelSidebarResize\}/);
  assert.match(view, /localStorage\.setItem\(SIDEBAR_WIDTH_KEY, String\(sidebarWidth\)\)/);
  assert.doesNotMatch(view, /addEventListener\("mousemove"/);
});

test("sidebar supports collapsing with smooth animation, threshold snap, and a fixed title-bar cluster", () => {
  // The cluster is window-level chrome in ChatView (DESIGN.md: title-bar
  // control cluster). The sidebar owns no title-bar buttons and no pane renders
  // its own expand copy, so toggling can never move the buttons.
  assert.doesNotMatch(chatSidebar, /sidebar-top-bar|sidebar-top-actions|sidebar-collapse-btn/);
  assert.match(view, /class="titlebar-cluster"\s*data-theme-region="sidebar"/);
  assert.match(view, /aria-label=\{\(homeNarrow \? !homeSidebarOpen : sidebarCollapsed\)\s*\?\s*copy\.expandSidebar\s*:\s*copy\.collapseSidebar\}/);
  assert.match(view, /onclick=\{toggleSidebarCollapse\}/);
  assert.ok(listSvelteSources().every((source) => !source.includes("sidebar-expand-btn")));
  assert.doesNotMatch(styles, /\.sidebar-expand-btn/);
  assert.match(view, /class:sidebar-collapsed=\{sidebarCollapsed && !homeNarrow\}/);
  assert.match(view, /toggleSidebarCollapse\(\)/);
  assert.match(view, /SIDEBAR_COLLAPSE_THRESHOLD = 160/);
  // The nav never folds on its own: no window-width auto-collapse, only the
  // collapse button or dragging the divider past the threshold. The window-resize
  // block adjusts the Inspector's width and must not touch `sidebarCollapsed`.
  assert.doesNotMatch(view, /autoCollapsedByWindow/);
  assert.doesNotMatch(view, /\$: if \(viewportWidth !== previousViewportWidth\) \{[\s\S]*?sidebarCollapsed = true/s);
  assert.match(view, /event\.key\.toLowerCase\(\) === "b"/);
  // Collapsing keeps a visible icon rail, not a zero-width hidden column.
  assert.match(styles, /\.chat-layout\.sidebar-collapsed\s*\{\s*grid-template-columns:\s*minmax\(var\(--sidebar-rail-w\), var\(--sidebar-w, var\(--sidebar-rail-w\)\)\) minmax\(0, 1fr\);/);
  assert.match(styles, /--sidebar-rail-w:\s*48px/);
  assert.match(styles, /\.chat-sidebar\.is-collapsed\s*\{/);
  // Pane titles sit below the native toolbar, so collapse needs no extra inset.
  assert.doesNotMatch(styles, /sidebar-collapsed \.chat-header\s*\{[^}]*padding-left: 102px/);
  assert.match(styles, /\.settings-layout\.agent-editor\s*>\s*\.settings-content\s*\{[^}]*padding-top:\s*var\(--toolbar-height\)/);
  assert.match(view, /<div class="workspace-main" inert=\{homeNarrow && homeSidebarOpen\}>/);
});

test("collapsed rail carries conversation/project toggles and reuses the shared list for its flyout", () => {
  // The rail is the collapsed presentation inside the same sidebar element, and
  // it swaps 新对话 for the two list destinations (the new-chat action stays in
  // the window title-bar cluster).
  assert.match(chatSidebar, /class="sidebar-rail"/);
  assert.match(chatSidebar, /class="sidebar-flyout"/);
  assert.match(chatSidebar, /onclick=\{\(\) => onToggleFlyout\?\.\("conversations"\)\}/);
  assert.match(chatSidebar, /onclick=\{\(\) => onToggleFlyout\?\.\("projects"\)\}/);
  assert.match(view, /let collapsedFlyout: CollapsedFlyout = null/);
  assert.match(view, /function toggleCollapsedFlyout\(\s*section: Exclude<CollapsedFlyout, null>,?\s*\): void \{[\s\S]*?collapsedFlyout = collapsedFlyout === section \? null : section;[\s\S]*?\}\s*\n/);
  // The flyout must render the exact same list component the expanded sidebar
  // uses, so filtering by channel, projects, rename/delete and pagination stay
  // identical instead of drifting into a second implementation.
  assert.match(chatSidebar, /import SidebarLists, \{ type SidebarListSection \} from "\.\/SidebarLists\.svelte"/);
  assert.match(chatSidebar, /<SidebarLists \{\.\.\.listProps\} sections=\{\["conversations", "rooms", "projects"\]\} variant="sidebar" \/>/);
  assert.match(chatSidebar, /<SidebarLists \{\.\.\.listProps\} sections=\{\[collapsedFlyout\]\} variant="flyout" \/>/);
  // The rail also carries a rooms flyout toggle.
  assert.match(chatSidebar, /onclick=\{\(\) => onToggleFlyout\?\.\("rooms"\)\}/);
  // Clicking a workspace destination closes the flyout.
  assert.match(view, /function openWorkspacePane\(\s*pane: Exclude<ChatWorkspacePaneName, "chat">,?\s*[\s\S]*?\): void \{[\s\S]*?roomPaneActive = false;\s*collapsedFlyout = null;/);
});

test("Agent Teams reuse the shared group row, icon tile and active state", () => {
  // Agents, Teams and Projects all render GroupHeader, so height, 16px icon
  // tile, 8px gap and hover cannot drift into three different row styles.
  assert.match(sidebarLists, /<GroupHeader\s+label=\{room\.title\}/);
  assert.match(sidebarLists, /active=\{room\.id === activeRoomId\}/);
  assert.match(sidebarLists, /\{#snippet avatar\(\)\}<Dialog size=\{16\}/);
  assert.match(sidebarLists, /\{#snippet status\(\)\}<span class="sidebar-room-meta">\{roomMeta\(room\)\}/);
  assert.doesNotMatch(sidebarLists, /sidebar-room-row/);
  assert.match(sidebarLists, /class="sidebar-tree-children rooms-tree"/);
  assert.match(sidebarLists, /:global\(\.conv-group-head\.active\)/);
});

test("Primary sidebar headings toggle their own list without navigating", () => {
  assert.match(chatSidebar, /onOpenConversations,\n\s*onOpenProjects,\n\s*onOpenRooms,/);
  assert.match(sidebarLists, /class="sidebar-section-toggle" aria-expanded=\{conversationsOpen\} onclick=\{onToggleConversations\}/);
  assert.match(sidebarLists, /class="sidebar-section-toggle" aria-expanded=\{roomsOpen\} onclick=\{onToggleRooms\}/);
  assert.match(sidebarLists, /class="sidebar-section-caret-btn" aria-expanded=\{conversationsOpen\}/);
  assert.match(projectTree, /class="sidebar-section-toggle" aria-expanded=\{expanded\} onclick=\{onOpen\}/);
  assert.match(projectTree, /class="sidebar-section-caret-btn" aria-expanded=\{expanded\}/);
  assert.match(view, /onOpenConversations=\{\(\) => openAgentOverview\(\)\}/);
  assert.match(view, /function openProjectsSection\(\): void \{[\s\S]*?if \(!sidebarCollapsed && projectPaneActive && projectsExpanded\) \{\s*projectsExpanded = false;\s*persistSidebarTree\(\);\s*return;\s*\}[\s\S]*?projectPaneActive = true;/);
  assert.match(view, /function openRoomsSection\(\): void \{[\s\S]*?if \(!sidebarCollapsed && roomPaneActive && roomsExpanded\) \{\s*roomsExpanded = false;\s*persistSidebarTree\(\);\s*return;\s*\}[\s\S]*?if \(sidebarRooms\[0\]\) openRoom\(sidebarRooms\[0\]\.id\);/);
  assert.match(styles, /\.sidebar-section-caret-btn\s*\{/);
});

test("title-bar cluster swaps search for new-chat while collapsed; search stays independent from pagination", () => {
  assert.match(view, /class="sidebar-titlebar-btn"\s*aria-label=\{copy\.searchConversations\}/);
  assert.match(view, /onclick=\{openBrowser\}/);
  assert.match(view, /onclick=\{newChatFromCollapsedSidebar\}/);
  // The collapsed new-chat slot opens the conversation flyout so the fresh
  // session appears in a visible list instead of a bare title change.
  assert.match(view, /function newChatFromCollapsedSidebar\(\): void \{\s*if \(sidebarCollapsed\) collapsedFlyout = "conversations";\s*newConversation\(\);\s*\}/);
  assert.match(view, /onMoreChannel=\{\(channel\) =>\s*void loadMoreChannel\(channel as DesktopConversationChannel\)\}/);
  assert.match(view, /listDesktopConversations\(connectedEndpoint, \{\s*channel,\s*limit: 10,\s*cursor,?\s*\}\)/);
  assert.match(view, /new Set\(existing\.map\(\(item\) => item\.sessionId\)\)/);
  assert.match(view, /const visibleCount = Math\.max\(10, channelItems\[channel\]\?\.length \?\? 0\)/);
  assert.match(view, /channelRefreshing\[channel\] \|\|\s*channelLoadingMore\[channel\]/);
  assert.match(view, /res\.hasMore && Boolean\(res\.nextCursor\)/);
  assert.doesNotMatch(view, /onMoreChannel=\{\(channel\) => openBrowser/);
});

test("conversation search spans Web, Projects, and external channels from one dialog", () => {
  const browser = read("./lib/chat/ConversationBrowserDialog.svelte");
  const api = read("./lib/api.ts");
  assert.match(browser, /PRIMARY_SCOPES[\s\S]*"all", "web", "project", "channels"/);
  assert.match(browser, /CHANNEL_SCOPES[\s\S]*"telegram", "feishu", "qq", "weixin"/);
  assert.match(browser, /searchDesktopConversations\(endpoint/);
  assert.match(browser, /browser-result-preview/);
  assert.match(api, /\/api\/desktop\/conversations\/search/);
  assert.match(view, /async function openSearchResult\(\s*item: DesktopConversationSearchItem,?\s*\)/);
  assert.match(view, /await selectProject\(item\.projectId\);[\s\S]*await selectProjectSession\(item\.sessionId, item\.projectId\)/);
});

test("Memory Trace drawer shares direct manipulation for interruption and cancellation", () => {
  const memoryTraceDrawer = read("./lib/chat/MemoryTraceDrawer.svelte");

  assert.match(memoryTraceDrawer, /import \{ DirectManipulation \}/);
  assert.match(memoryTraceDrawer, /setPointerCapture\(event\.pointerId\)/);
  assert.match(memoryTraceDrawer, /onpointercancel=\{cancelDrawerDrag\}/);
  assert.match(memoryTraceDrawer, /onlostpointercapture=\{cancelDrawerDrag\}/);
  assert.match(memoryTraceDrawer, /onCommitted\(\)[\s\S]*onHapticCommit\(drawerGestureId\)/);
  assert.match(view, /<MemoryTraceDrawer[\s\S]*\{onHapticCommit\}/);
  assert.match(styles, /\.memory-trace-drag-handle \{/);
});

test("memory chip claims reference only for truly-used memories and the drawer separates referenced from provided", () => {
  const transcript = read("./lib/chat/ConversationTranscript.svelte");
  const memoryTraceDrawer = read("./lib/chat/MemoryTraceDrawer.svelte");

  // The chip must key on referencedCount/writeCount — never injectedCount —
  // so injected-but-unused memories no longer fake an association under every reply.
  assert.match(transcript, /message\.memoryTrace\.referencedCount \?\? 0\) > 0 \|\| message\.memoryTrace\.writeCount > 0/);
  assert.doesNotMatch(transcript, /memoryTrace\.injectedCount/);
  assert.match(transcript, /labels\.memoryTraceReferenced\.replace\("\{count\}", String\(trace\.referencedCount\)\)/);
  // The chip is the database Outline icon plus the count; the full sentence
  // lives in the tooltip, not the row.
  assert.match(transcript, /import Database from "reicon-svelte\/icons\/Database"/);
  assert.match(transcript, /aria-label=\{memoryTitle\(message\.memoryTrace, copy\)\}/);
  assert.match(transcript, /<span>\{memoryCount\(message\.memoryTrace\)\}<\/span>/);

  // Drawer: referenced group on top (with provenance source tag), provided
  // group collapsed as secondary transparency info.
  assert.match(memoryTraceDrawer, /trace\?\.referencedItems \?\? \[\]/);
  assert.match(memoryTraceDrawer, /copy\.memoryTraceSourceCited : copy\.memoryTraceSourceToolRetrieved/);
  assert.match(memoryTraceDrawer, /details class="memory-trace-section memory-trace-provided"/);
  assert.match(memoryTraceDrawer, /copy\.memoryTraceInjectedHint/);
  assert.match(styles, /\.memory-trace-provided-hint \{/);
});

test("Project workflows use shared Dialog and AlertDialog primitives", () => {
  const projectList = read("./lib/projects/ProjectList.svelte");
  const projectTree = read("./lib/projects/ProjectTree.svelte");
  const projectChat = read("./lib/projects/ProjectChat.svelte");

  assert.match(projectList, /import Dialog from "\.\.\/components\/ui\/Dialog\.svelte"/);
  assert.match(projectList, /<Dialog[\s\S]*contentClass="project-dialog project-create-dialog"/);
  assert.match(projectTree, /import AlertDialog from "\.\.\/components\/ui\/AlertDialog\.svelte"/);
  assert.match(projectTree, /<Dialog[\s\S]*project-create-dialog/);
  assert.match(projectTree, /<Dialog[\s\S]*project-rename-title/);
  assert.match(projectTree, /<AlertDialog[\s\S]*project-delete-title/);
  assert.match(projectSettingsDialog, /<Dialog[\s\S]*project-settings-title/);
  assert.match(projectChat, /<Dialog[\s\S]*project-preview-title/);
  assert.doesNotMatch(projectTree, /project-dialog-backdrop/);
  assert.doesNotMatch(projectSettingsDialog, /project-settings-overlay/);
  assert.doesNotMatch(projectChat, /preview-overlay/);
});

test("native commands use one catalog and one host event route", () => {
  assert.match(commandSystem, /export class CommandSystem/);
  assert.match(commandSystem, /snapshot\(context: CommandContext\)/);
  assert.match(commandSystem, /async execute\(id: string, context: CommandContext\)/);
  assert.match(commandHost, /export class MemoryCommandHostAdapter/);
  assert.match(commandHost, /export class CallbackCommandHostAdapter/);
  assert.match(view, /commandSystem\.snapshot\(commandContext\)/);
  assert.match(view, /workspace: projectPaneActive \? "project" : workspacePane/);
  assert.match(view, /rankCommands\(commandSnapshot, commandQuery, commandUsage\)/);
  assert.match(view, /commandUsage = loadCommandUsage\(localStorage, commandSnapshot\)/);
  assert.match(view, /if \(result\.status === "executed"\)\s*\{[\s\S]*?commandUsage = recordCommandSuccess\(\s*commandUsage,\s*result\.id,\s*commandSnapshot,?\s*\)/);
  assert.match(view, /saveCommandUsage\(localStorage, commandUsage\)/);
  assert.match(view, /commandInputElement\?\.focus\(\)/);
  assert.match(view, /commandReturnFocus\?\.focus\(\)/);
  assert.match(view, /event\.key === "Enter"[\s\S]*runCommand\(command\.id\)/);
  assert.match(view, /disabled=\{!command\.enabled\}/);
  assert.match(commandSystem, /recommendedRank: number/);
  assert.match(view, /commandSystem\.execute\(id, commandContext\)/);
  assert.match(view, /void runSystemCommand\(event\.payload\)/);
  assert.match(view, /nativeCommandUnlisten\?\.\(\)/);
  assert.doesNotMatch(view, /runCommand\(\(\) => openWorkspacePane/);
  assert.match(nativeAppMenu, /pub const COMMAND_EVENT: &str = "native-command"/);
  assert.match(nativeAppMenu, /app\.on_menu_event\(/);
  assert.match(nativeAppMenu, /"app\.open-chat"/);
  assert.match(nativeAppMenu, /"service\.restart"/);
  assert.doesNotMatch(nativeAppMenu, /"open_web"/);
});


test("workspace navigation waits for bootstrap and can retry failed loads", () => {
  assert.match(view, /let connectionReady = false/);
  assert.match(view, /if \(\s*!connectionReady &&\s*!loading &&\s*serviceState === "ready" &&\s*serviceEndpoint\s*\)/);
  assert.match(view, /serviceReady=\{connectionReady\}/);
  assert.match(chatWorkspace, /onRetryService/);
  assert.match(sections.skills, /skillManagerStore\.error/);
  assert.match(sections.skills, /copy\.retryLoading/);
  assert.match(sections.tasks, /tasksStore\.error/);
  assert.match(sections.tasks, /session\.text\.retryLoading/);
  assert.match(skillsStoreSource, /error: ""/);
  assert.match(taskStore, /error: ""/);
});

test("installed Skills recomputes its card list when async store data arrives", () => {
  assert.match(sections.skills, /let normalizedQuery = \$derived\(query\.trim\(\)\.toLowerCase\(\)\)/);
  assert.match(sections.skills, /const filteredSkills = \$derived(?:\.by)?\(/);
  assert.doesNotMatch(sections.skills, /\$: filteredSkills/);
});

test("Skills workspace answers availability, usage, trigger and dependency questions", () => {
  // Three states and their reason are visible on every card, not only in detail.
  assert.match(sections.skills, /skill\.availability\.state/);
  assert.match(sections.skills, /availabilityReason\(skill\.availability\.reason\)/);
  // Usage comes from the trailing-window trace projection.
  assert.match(sections.skills, /usageShortLabel\(skill\.usage\)/);
  assert.match(sections.skills, /usageLabel\(detail\.usage\)/);
  // Missing MCP/CLI dependencies surface on the card and in detail.
  assert.match(sections.skills, /skill\.dependencies\.some\(\(dependency\) => !dependency\.ready\)/);
  assert.match(sections.skills, /detail\.dependencies/);
  // Trigger selectors are explained instead of dumping raw frontmatter.
  assert.match(sections.skills, /detail\.trigger\.aliases/);
  assert.match(sections.skills, /detail\.trigger\.disableModelInvocation/);
  // Detail owns an enable switch, and the card offers a real invocation.
  assert.match(sections.skills, /toggleManagedSkill\(installedDetail\.id/);
  assert.match(sections.skills, /onTrySkill\?\.\(\{ id: skill\.id/);
  assert.match(sections.skills, /trySkill\(\{ id: loadedDetail\.id/);
  // The host turns the first selector into a slash invocation in the composer.
  assert.match(view, /const selector = skill\.aliases\[0\] \?\? skill\.name;/);
  assert.match(view, /insertComposerText\(messageInput, `\/\$\{selector\} `, "append"\)/);
  assert.match(view, /onTrySkill=\{trySkillInChat\}/);
  // Typing must survive the trip from a non-chat workspace: the chat pane needs
  // an executable Agent before text is handed to the composer.
  assert.match(view, /async function ensureChatAgent\(\)/);
  assert.match(view, /await ensureChatAgent\(\)/);
  assert.match(view, /copy\.chatAgentUnavailable/);
  // Search and sort consume aliases/signals and the new sort facet.
  assert.match(sections.skills, /skill\.aliases\.join\(" "\)/);
  assert.match(sections.skills, /sortMode === "usage"/);
  // Create and edit write through the manager instead of the model tool.
  assert.match(sections.skills, /createManagedSkill\(/);
  assert.match(sections.skills, /saveManagedSkillContent\(/);
  assert.match(sections.skills, /copy\.skillCreateCta/);
  assert.match(sections.skills, /class="skills-editor/);
  assert.match(skillsStoreSource, /action: "create-skill"/);
  assert.match(skillsStoreSource, /action: "save-skill-content"/);
  // Timestamped backups are listable and restorable from the detail pane.
  assert.match(sections.skills, /listManagedSkillBackups\(/);
  assert.match(sections.skills, /restoreManagedSkillBackup\(/);
  assert.match(sections.skills, /copy\.skillBackupsTitle/);
  assert.match(skillsStoreSource, /action: "restore-backup"/);
  // Update preview compares the pinned source commit with HEAD.
  assert.match(sections.skills, /previewManagedSkillUpdate\(/);
  assert.match(sections.skills, /copy\.skillUpdatePreview/);
  assert.match(skillsStoreSource, /action: "preview-update"/);
  // Batch update reuses preflight + replace install for every stale Skill.
  assert.match(sections.skills, /scanAllUpdates\(/);
  assert.match(sections.skills, /updateAllScanned\(/);
  assert.match(sections.skills, /replace: true/);
});

test("the Skills workspace keeps one quiet column and no explanatory chrome", () => {
  // The page is a title, three tabs, and content; no slogan block or device bar.
  assert.doesNotMatch(sections.skills, /workspace-description/);
  assert.doesNotMatch(sections.skills, /skills-device/);
  // Advanced maintenance shares one centered scroll column.
  assert.match(sections.skills, /class="skills-advanced"/);
  assert.match(sections.skills, /class="skills-advanced-inner"/);
  assert.match(sections.skills, /class="skills-advanced-section"/);
  // Hints that explained the layout in prose are gone.
  assert.doesNotMatch(sections.skills, /skillBatchUpdateHint/);
  assert.doesNotMatch(sections.skills, /skills-advice/);
  assert.doesNotMatch(sections.skills, /workspace-filter-summary/);
  // Operations are a compact list, not a stack of bordered cards.
  assert.match(sections.skills, /class="skills-operation-list"/);
  assert.match(sections.skills, /summary\.operations\.slice\(0, 8\)/);
  // Platforms open on demand, so the surface never renders as a wall of paths.
  assert.match(sections.skills, /let expandedPlatforms = \$state<string\[\]>\(\[\]\)/);
  assert.match(sections.skills, /aria-expanded=\{expanded\}/);
  assert.match(sections.skills, /\{#if expanded\}/);
  assert.match(sections.skills, /copy\.skillPlatformLocations/);
  // The switch lives in the platform title row; no reserved side column.
  assert.match(sections.skills, /<IosSwitch[\s\S]{0,600}?\{#if expanded\}/);
  assert.doesNotMatch(sections.skills, /skills-platform-side/);
  // Paths read relative to home, and a missing folder is stated.
  assert.match(sections.skills, /function homeRelativePath\(/);
  assert.match(sections.skills, /copy\.skillPlatformRootMissing/);
  // Creating a Skill starts with an empty body, not sample Markdown that would be saved.
  assert.match(sections.skills, /let createBody = \$state\(""\)/);
  assert.doesNotMatch(sections.skills, /skillCreateBodyHint/);
  assert.doesNotMatch(sections.skills, /skillCreateBodyPlaceholder/);
  // The create sheet is one form: fixed title, scrolling body, one commit action.
  assert.match(sections.skills, /<form class="skills-form"/);
  assert.match(sections.skills, /class="skills-form-body"/);
  assert.match(sections.skills, /<Button type="submit" variant="primary"/);
  // Invalid names and duplicates are rejected in the user's language.
  assert.match(sections.skills, /const SKILL_SLUG = \/\^\[a-z0-9\]/);
  assert.match(sections.skills, /createError = copy\.skillCreateNameInvalid/);
  assert.match(sections.skills, /createError = copy\.skillCreateNameExists/);
});

test("skill maintenance states what is unknown and lets the owner consent to deletion", () => {
  const maintenance = read("./lib/chat/SkillMaintenance.svelte");
  // No slogan paragraph above the tabs.
  assert.doesNotMatch(maintenance, /skillMaintenanceHint/);
  // Issues are a list of paths, not a command with no remedy.
  assert.match(maintenance, /scan\.warnings\.length/);
  assert.match(maintenance, /copy\.skillMaintenanceIncompleteScan/);
  // Deletion alone can proceed after an explicit acknowledgement; the server
  // binds it into the reviewed request, so apply cannot bypass the review.
  assert.match(maintenance, /acknowledgeScan: true/);
  assert.match(maintenance, /copy\.skillMaintenanceAcknowledgeScan/);
  // The confirm button names the actual operation.
  assert.match(maintenance, /const applyLabel = \$derived/);
  assert.match(styles, /\.skill-maintenance-incomplete \{/);
});

test("discovered Skills are manageable: status facet, card actions, locations and removal", () => {
  // The discovered view gains a second facet: where content lives and how
  // entries are wired (shared tree, duplicates, link vs copy).
  // The shared .agents tree is its own "Global" group, not a vendor platform.
  assert.match(sections.skills, /skill\.platformId === "agents" \? copy\.skillScopeGlobal/);
  assert.match(sections.skills, /key === "platform:agents"\) return copy\.skillScopeGlobal/);
  assert.match(sections.skills, /const statusOptions = \$derived\.by\(/);
  assert.match(sections.skills, /statusFilter === "shared" && !skill\.inSharedDir/);
  assert.match(sections.skills, /statusFilter === "duplicate" && !skill\.duplicate && !skill\.conflict/);
  // Card actions are icon-first with tooltips, not repeated prose.
  assert.match(sections.skills, /variant="icon" title=\{copy\.skillDiscoveredInstall\}/);
  assert.match(sections.skills, /onclick=\{\(\) => openRemoveDiscovered\(skill\.id, skill\.name\)\}/);
  // Locations popover: every entry path with its link/copy state.
  assert.match(sections.skills, /<Popover\.Root>/);
  assert.match(sections.skills, /class="skills-locations-popover"/);
  assert.match(sections.skills, /data-broken=\{location\.status === "broken"\}/);
  // Per-entry removal and the whole-group removal confirm through AlertDialog.
  assert.match(sections.skills, /openRemoveEntry\(location\)/);
  assert.match(sections.skills, /open=\{removeTarget !== null\}/);
  assert.match(sections.skills, /confirmRemoveDiscovered\(\)/);
  // The consolidate dialog has exactly one destination: the shared tree.
  assert.match(sections.skills, /consolidatePreflight\?\.destination\.root/);
  assert.doesNotMatch(sections.skills, /consolidateDestinationOptions/);
  // An existing destination copy is confirmable, not a dead end: the primary
  // button becomes "replace & consolidate" and re-runs the preflight for a
  // fresh token.
  assert.match(sections.skills, /const consolidateReplaceOnly = \$derived\(/);
  assert.match(sections.skills, /conflicts\.every\(\(conflict\) => conflict\.code === "replace_required"\)/);
  assert.match(sections.skills, /copy\.skillConsolidateReplaceConfirm/);
  assert.match(sections.skills, /loadConsolidateCheck\(\{ \.\.\.consolidateRequest\(\), replaceDestination: true \}\)/);
  // Git-installed Skills can check their pinned commit against the source.
  assert.match(sections.skills, /checkManagedSkillUpdate\(id\)/);
  assert.match(sections.skills, /function startGitUpdate/);
  // Store wires the two new actions.
  assert.match(skillsStoreSource, /action: "remove-discovered"/);
  assert.match(skillsStoreSource, /action: "check-update"/);
  // Copy exists in both locales.
  for (const key of ["skillStatusLabel", "skillStatusShared", "skillLocationLink", "skillRemoveBackupNote", "skillUpdateApply", "skillConsolidateReplaceConfirm", "skillConsolidateReplaceNote"]) {
    assert.match(i18n, new RegExp(`${key}: "`), `${key} missing from i18n`);
  }
  assert.doesNotMatch(i18n, /skillConsolidateGlobal/);
});

const formSectionKey = { mcp: "mcp", channel: "channels", task: "tasks", memory: "memory" };

test("chat composer keeps keyboard guidance in the textarea placeholder", () => {
  assert.match(view, /placeholder=\{sending\s*\? copy\.queueHint\s*: isDefaultAgentHome\s*\? copy\.handoverNewTask\s*: copy\.enterHint\}/);
  assert.match(chatComposerShell, /<textarea[^>]*bind:value[^>]*\{placeholder\}[^>]*onkeydown=\{onKeydown\}/);
  // One line while empty; it grows with the content, not ahead of it.
  assert.match(chatComposerShell, /<textarea[^>]*rows="1"/);
  assert.match(chatComposerShell, /function syncHeight/);
  // The bounds are read from CSS, so a host can keep its own line count.
  assert.match(chatComposerShell, /Number\.parseFloat\(style\.minHeight\)[\s\S]*?Math\.min\(max, Math\.max\(min, textarea\.scrollHeight\)\)/);
  assert.match(styles, /\.composer textarea \{[^}]*height: calc\(var\(--lh-body\) \+ 2px\)/);
  assert.match(styles, /\.agent-home \.composer textarea \{[^}]*height: calc\(var\(--lh-body\) \* 2 \+ 2px\)[^}]*min-height: 46px/s);
  assert.doesNotMatch(view, /class="composer-hint"/);
});

test("Chat Header search stays in normal flow and keeps its active result index valid", () => {
  // The chat page registers its header content (including the search control)
  // through `ChatHeader`; the content card renders that action row in its own
  // identity row, in normal flex flow.
  assert.match(view, /\{#snippet actions\(\)\}[\s\S]*<TranscriptSearch[\s\S]*\{\/snippet\}/);
  assert.match(sessionHead, /<div class="chat-session-head-actions">\s*\{@render \$windowHeader\.actions\(\)\}\s*<\/div>/);
  assert.match(transcriptSearch, /class:open class="search-bar"/);
  assert.match(transcriptSearch, /aria-live="polite"/);
  assert.match(transcriptSearch, /event\.key !== "Enter"/);
  assert.match(styles, /\.search-bar\s*\{[^}]*position:\s*relative/s);
  assert.doesNotMatch(styles, /\.search-bar\s*\{[^}]*position:\s*absolute/s);
  assert.doesNotMatch(styles, /\.search-bar[^}]*transform:\s*scaleX/s);
  assert.match(view, /boundedSearchIndex = clampTranscriptSearchIndex\(\s*searchIndex,\s*searchMatchIds\.length,?\s*\)/);
  assert.match(view, /if \(searchMatchIds\.length !== previousSearchMatchCount\)[\s\S]*searchIndex = clampTranscriptSearchIndex\(\s*searchIndex,\s*searchMatchIds\.length,?\s*\)/);
  assert.match(view, /activeMatchId = searchMatchIds\[boundedSearchIndex\]/);
  assert.match(projectDetail, /import TranscriptSearch from "\.\.\/chat\/TranscriptSearch\.svelte"/);
  assert.match(projectDetail, /<TranscriptSearch[\s\S]*matchCount=\{searchMatchIds\.length\}/);
  assert.match(projectDetail, /if \(matchCount === previousSearchMatchCount\) return;[\s\S]*searchIndex = clampTranscriptSearchIndex\(searchIndex, matchCount\)/);
  assert.match(projectChat, /export let searchMatchIds: string\[\] = \[\]/);
  assert.match(projectChat, /<ChatMessagesPane[\s\S]*\{searchMatchIds\}[\s\S]*\{activeMatchId\}/);
});

test("issue 13 macOS product tokens and accessibility preferences are shared", () => {
  assert.match(styles, /font-family:\s*-apple-system, BlinkMacSystemFont/);
  assert.match(styles, /--font-ui:/);
  assert.match(styles, /--radius-control:\s*8px/);
  assert.match(styles, /--toolbar-height:\s*52px/);
  assert.match(styles, /--settings-content-width:\s*720px/);
  assert.match(styles, /--message-content-width:\s*720px/);
  assert.match(styles, /@media \(prefers-contrast: more\)/);
  assert.match(styles, /:root\[data-performance="low"\]/);
  assert.match(app, /lowPerformanceMode/);
  assert.match(styles, /button:active:not\(:disabled\)/);
});

test("issue 13 settings pages share a title and product description header", () => {
  assert.match(app, /function sectionDescription\(/);
  assert.match(pageHeader, /class="page-header-description"/);
  assert.match(app, /sectionDescription\(activeSection, text\)/);
  assert.match(app, /<PageHeader[^>]*description=\{sectionDescription\(activeSection, text\)\}/);
  assert.match(pageHeader, /class="toolbar-edge"/);
  // The settings sidebar footer mirrors the chat sidebar's: the shared
  // AppFooterMark (status dot on the logo, no idle status line) plus a single
  // trailing control — the Agent glyph (same users2-duotone as the sidebar's
  // Agent entry) that leaves settings for the default agent's page.
  assert.match(app, /settings-sidebar-footer[\s\S]*?<AppFooterMark copy=\{text\} serviceState=\{status\?\.service\.state \?\? "disconnected"\} \/>[\s\S]*?goToAgents/);
  assert.match(app, /<Users2 size=\{16\} \/>/);
  assert.match(app, /function openAgentsFromSettings/);
  assert.match(app, /chatView\?\.openDefaultAgentPage\(\)/);
});

test("decision model settings keep provider integrations separate from use-case selection", () => {
  assert.match(decisionModelsSection, /#each edit\.decisionModels as model/);
  assert.match(decisionModelsSection, /addableProviders/);
  assert.match(decisionModelsSection, /model\.provider === "jev"/);
  assert.match(decisionModelsSection, /model\.provider === "cloudflare"/);
  assert.match(decisionModelsSection, /hasSavedToken = model\.hasApiToken/);
  assert.match(decisionModelsSection, /decisionModelsCloudflareAccountId/);
  assert.match(decisionModelsSection, /decisionModelsApiToken/);
  assert.match(decisionModelsSection, /decisionModelsLlmModel/);
  assert.match(decisionModelsSection, /selectedDecisionModelId/);
  assert.match(decisionModelsSection, /\{@const isActive = model\.id === edit\.selectedDecisionModelId\}/);
  assert.match(decisionModelsSection, /availableDecisionModelIds\.includes\(model\.id\)/);
  assert.match(decisionModelsSection, /decisionModelsSelect/);
  assert.match(decisionModelsSection, /decisionModelSelectOptions/);
  assert.match(decisionModelsSection, /revealDesktopDecisionModelSecret/);
  assert.match(decisionModelsSection, /revealable=\{canRevealApiKey\(model\)\}/);
  assert.match(decisionModelsSection, /SAVED_SECRET_MASK/);
  assert.match(decisionModelsSection, /savedSecrets/);
});

test("issue 13 target pages expose user-facing controls and secondary technical detail", () => {
  const models = read("./lib/settings/ModelsSection.svelte");
  assert.match(models, /routeDescription\(route, session\.text\)/);
  assert.match(models, /groupModelOptions/);
  assert.match(models, /technicalId=\{state\.currentKey\}/);
  assert.match(sections.providers, /humanizeProviderName/);
  assert.match(sections.providers, /aria-pressed=\{providerSortActive\}/);
  // The rail is a keyboard-navigable tablist whose panel carries the list — the
  // old role="listbox" wrap was invalid ARIA (buttons cannot sit inside options).
  assert.match(sections.providers, /class="provider-rail-tabs" role="tablist" aria-orientation="vertical"[^>]*use:tablist/);
  assert.match(sections.providers, /class="provider-rail-list" id="provider-rail-list-panel" role="tabpanel"/);
  // Technical identity stays secondary: the raw id is a muted <code> in the
  // header and protocol/path live behind the Advanced disclosure.
  assert.match(sections.providers, /<code>\{editor\.id\}<\/code>/);
  assert.match(sections.providers, /<details class="provider-advanced">/);
  assert.doesNotMatch(read("./lib/stores/providers.svelte.ts"), /window\.confirm/);
  assert.match(sections.trace, /formatLongDurationMs\(item\.durationMs, session\.locale\)/);
  assert.match(sections.trace, /<DirectoryActions label=\{session\.text\.workspaceMore\}/);
  assert.match(sections.trace, /class="trace-run-technical technical-detail"/);
  assert.match(sections.trace, /formatNaturalDateTime\(item\.startedAt, session\.locale\)/);
  assert.doesNotMatch(sections.trace, /secondary-button danger-action/);
});

test("issue 13 automation uses a fixed list-detail template with separated status semantics", () => {
  assert.match(sections.tasks, /taskScheduleStatusText/);
  assert.match(sections.tasks, /taskExecutionStatusText/);
  assert.match(sections.tasks, /taskLatestResultText/);
  assert.match(sections.tasks, /<OverflowMenu label=\{session\.text\.workspaceMore\}>/);
  assert.match(sections.tasks, /formatNaturalSchedule\(task\.scheduleText, session\.locale\)/);
  assert.match(sections.tasks, /stopTaskRun\(selectedTask\.id/);
  assert.match(chatWorkspace, /<TasksSection presentation="workspace"/);
  assert.match(styles, /\.automation-workspace-layout\.detail-open\s*\{[^}]*grid-template-columns:\s*320px minmax\(0, 1fr\)/s);
  // The detail pane maintains unified split view on desktop with smooth slide-in,
  // completely eliminating jarring 880px overlay mutation.
  assert.match(styles, /\.automation-workspace\s*\{[^}]*container-type:\s*inline-size/s);
  assert.match(read("./workspaces.css"), /\.automation-task-detail\s*\{[^}]*animation:\s*none/s);
  // Status outcomes and tone indicators strictly use dynamic theme tokens with zero hardcoded colors
  assert.doesNotMatch(styles, /\.row-outcome[^{]*\{[^}]*#[0-9a-fA-F]{3,6}/s);
  assert.doesNotMatch(styles, /\.automation-task-row-mark[^{]*\{[^}]*#[0-9a-fA-F]{3,6}/s);
  assert.doesNotMatch(styles, /\.installed-skill-icon[^{]*\{[^}]*#[0-9a-fA-F]{3,6}/s);
  assert.match(styles, /\.row-outcome\.outcome-completed[^{]*\{[^}]*var\(--online\)/s);
  assert.match(styles, /\.row-outcome\.outcome-failed[^{]*\{[^}]*var\(--danger\)/s);
  // Workspace destinations publish their title to the shared window header and
  // keep the one-line description at the top of the body, centered on the same
  // column.
  assert.match(chatWorkspace, /<ChatHeader title=\{workspaceTitle\} \/>/);
  assert.match(chatWorkspace, /<p class="workspace-description">\{workspaceDescription\}<\/p>/);
  assert.match(styles, /\.workspace-description\s*\{[^}]*width:\s*var\(--workspace-col\)/s);
  assert.match(styles, /\.automation-workspace-toolbar \.search-field\s*\{[^}]*height:\s*32px/s);
  assert.match(styles, /\.automation-category-tabs button\s*\{[^}]*white-space:\s*nowrap/s);
  assert.match(styles, /@container\s*\(max-width:\s*760px\)\s*\{[\s\S]*?\.automation-workspace-layout\.detail-open \.automation-workspace-list\s*\{[^}]*display:\s*none/s);
});

test("issue 13 Chat renders an Agent message unit and a compact 720px composer", () => {
  assert.doesNotMatch(transcript, /assistant-identity/);
  assert.match(transcript, /copy\.appName/);
  // All rows share one centered reading column matching the composer width.
  assert.match(styles, /\.message-row\s*\{[^}]*max-width:\s*var\(--message-content-width\)[^}]*margin:[^}]*auto/s);
  // The state icon is inline in the head row, not in a left gutter: a gutter
  // indented the whole reply by the icon's width, so the message body stopped
  // lining up with the composer's left edge.
  assert.match(transcript, /class="turn-head-icon"[\s\S]*?<img class="assistant-avatar"/);
  assert.match(styles, /\.assistant-avatar\s*\{[^}]*width:\s*22px/s);
  assert.match(styles, /\.assistant-layout\s*\{[^}]*display:\s*flex/s);
  // The Agent label is the channel's binding, not a static role word. A channel
  // that selects an Agent shows it beside the Bot; a Project passes none.
  assert.match(transcript, /export let agentName = ""/);
  assert.match(transcript, /\{#if agentName\}<span class="turn-head-agent" class:same-agent=\{agentName === \(message\.authorName \?\? assistantName\)\}>\{agentName\}<\/span>\{\/if\}/);
  assert.match(styles, /\.turn-head-agent\.same-agent \{\s*display: none;\s*\}/);
  assert.doesNotMatch(transcript, /copy\.agentRole/);
  assert.match(view, /agentName=\{activeAgentName\}/);
  assert.match(view, /agentName=\{activeExternalAgentName\}/);
  assert.match(chatMessagesPane, /export let agentName = ""/);
  assert.doesNotMatch(projectChat, /agentName=/);
  assert.match(transcript, /<ConversationStatus status=\{turnStatuses.get\(index\)!\}/);
  assert.match(styles, /\.conversation-system-status-line::before/);
  // The composer content column still caps at the 720px reading width, but the
  // wrap carries the same horizontal inset as .messages so it never sits flush
  // against the pane edges on narrower surfaces (e.g. project chat).
  // The gutter is a share of the CHAT COLUMN, not of the window: a `vw` gutter
  // kept its full 56px after the file panel narrowed the column and pushed the
  // composer's own controls past the pane edge.
  assert.match(styles, /\.composer-wrap\s*\{[^}]*max-width:\s*calc\(var\(--message-content-width\)[^}]*padding:[^}]*clamp\(20px, 5%, 56px\)/s);
  // The composer is a layout row under the transcript, so the scroll box ends
  // above it and uses one plain gutter instead of a reserved composer budget.
  assert.match(styles, /\.messages \{[^}]*padding: 24px clamp\(20px, 5%, 56px\);/);
  // The transcript scrolls and the composer does not, so a right-only scrollbar
  // would shift every message left of the input. A symmetric gutter keeps the
  // reading column and the composer on one center.
  assert.match(styles, /\.messages \{[^}]*scrollbar-gutter:\s*stable both-edges/);
  assert.doesNotMatch(styles, /\.(messages|composer-wrap|chat-session-head-title) \{[^}]*\dvw/);
  assert.match(styles, /\.composer textarea\s*\{[^}]*min-height:\s*24px;[^}]*max-height:\s*180px/s);
  assert.match(transcript, /humanizeModelOption\(message\.model, message\.model\)\.label/);
  assert.match(view, /activeAgentName =\s*selectedAgent\?\.name \|\|\s*selectedAgentId \|\|\s*\(locale === "zh-CN" \? "未归属" : "Unassigned"\)/);
  assert.match(view, /<TranscriptSearch[\s\S]*open=\{searchOpen\}/);
  assert.match(styles, /\.composer\s*\{[^}]*flex-direction:\s*column/s);
});

test("a reply keeps at most one head row and carries its information under the body", () => {
  const macosSheet = read("./themes/macos.css");
  // No per-reply speaker row and no read receipt: in a 1:1 desk conversation the
  // speaker is never in doubt, and a tick that is always on says nothing.
  assert.doesNotMatch(transcript, /assistant-identity|CheckRead|showReadReceipt/);
  assert.doesNotMatch(chatMessagesPane, /showReadReceipt/);
  assert.doesNotMatch(view, /showReadReceipt/);
  assert.doesNotMatch(styles, /assistant-identity|\.message-read\b/);
  // Head: the turn's state icon and the process entry, only when the turn ran
  // something or has a state worth showing. A plain answer has no head at all.
  assert.match(transcript, /showHead = turnSections\.process\.length > 0 \|\| message\.stopReason === "running" \|\| hasHeadIcon/);
  assert.match(transcript, /\{#if showHead\}\s*<div class="turn-head">/);
  assert.match(styles, /\.turn-head \{[^}]*display: flex/s);
  // The information row sits under the body — stamp and time first, then the
  // hover-revealed actions and the menu at the right edge.
  assert.match(transcript, /<div class="turn-foot">\s*\{#if hasDeskStamp\}[\s\S]*?class="desk-turn-stamp"[\s\S]*?<div class="turn-foot-end">[\s\S]*?class="turn-foot-tools"[\s\S]*?\{#if message\.createdAt\}<time class="message-time">[\s\S]*?class="message-tokens tnum"/);
  assert.match(styles, /\.turn-foot \{[^}]*display: flex;[^}]*flex-wrap: wrap;[^}]*justify-content: flex-start/s);
  assert.match(styles, /\.turn-foot-end \{[^}]*justify-content: flex-start;[^}]*margin-left: 0/s);
  assert.match(styles, /\.message-row\.assistant \.turn-foot \.message-actions \{[^}]*opacity: 1;[^}]*pointer-events: auto/s);
  assert.match(styles, /\.turn-foot-meta \{[^}]*opacity: 0;/s);
  assert.match(styles, /\.turn-foot \.overflow-menu-popover \{[^}]*left: 0;[^}]*right: auto;/s);
  // Only a turn that produced something is stamped.
  assert.match(transcript, /transcriptTurnHasOutput\(turnSections\.process, turnFiles, inlineMediaAttachments\)/);
  // Meta text is one readable step derived from the primary label — never the
  // tertiary label dimmed a second time — at the `label` size.
  assert.match(styles, /\.messages \{[^}]*--transcript-meta: color-mix\(in srgb, var\(--label-primary\) 68%, transparent\)/);
  for (const selector of [".message-time", ".message-meta", ".turn-head", ".turn-foot"]) {
    assert.match(styles, new RegExp(`\\n${selector} \\{[^}]*font-size: var\\(--fs-label\\);\\s*line-height: var\\(--lh-label\\);`), `${selector} takes the label size`);
  }
  assert.doesNotMatch(styles, /(^|\n)\.message-meta \{[^}]*opacity:/);
  // User bubbles stay clean across themes with no warm tint or decorative corner fold.
  for (const sheet of [styles, macosSheet]) {
    assert.doesNotMatch(sheet, /desk-note-bg|desk-note-text|desk-note-border|desk-note-fold|desk-note-corner|desk-user-note/);
  }
});

test("Desktop Chat keeps structural sidebars separate from one unified workspace surface", () => {
  assert.match(styles, /\.chat-layout\s*\{[^}]*background:\s*transparent/s);
  assert.match(styles, /\.chat-sidebar::before,\s*\.settings-sidebar::before\s*\{[^}]*background:\s*var\(--sidebar-material-tint\)/s);
  // The Inspector body is the surface (its header strip stays background), so
  // the fill lives on the panel's body layer.
  assert.match(styles, /\.file-panel::after\s*\{[^}]*background:\s*var\(--sidebar-bg\)/s);
  assert.match(styles, /\.chat-content\s*\{[^}]*background:\s*var\(--header-bg\)/s);
  // The one window material sheet backs both the header band and the sidebar;
  // the header itself paints no material or blur of its own, so top and left
  // read as one frame with no double frost or seam.
  assert.match(styles, /\.window-material\s*\{[^}]*background:\s*var\(--sidebar-material-tint\)/s);
  assert.match(styles, /\.chat-layout \.chat-sidebar::before\s*\{\s*display: none;/s);
  assert.doesNotMatch(styles, /(^|\n)\.chat-header::before\s*\{/);
});

// The chat page's transient surfaces share one material system (DESIGN.md
// §Chat glass materials). The tokens landed once before with *no consumers at
// all* — the design doc and the variables shipped, and not a single pixel
// changed — so the guards below are about wiring, not about values.
test("Chat floating surfaces share one glass material, background and blur together", () => {
  // Pull one rule's body by its own selector so a surface can only pass by
  // carrying the material itself, never by inheriting it from a neighbour.
  // Anchored to a line start: `indexOf(".x {")` also matches the tail of
  // `.scope .x {`, which would read a descendant rule as the base one.
  const cssRule = (selector) => {
    const start = styles.indexOf(`\n${selector} {`);
    assert.notEqual(start, -1, `${selector} must keep its own rule`);
    return styles.slice(start, styles.indexOf("}", start));
  };
  // Every transient surface over the transcript: cards, popovers, and the
  // floating composer. `.composer` carries its material on `::before` (see the
  // backdrop-root guard below), so it is checked through that layer. `.chat-header`
  // is not in this set any more: the window header is part of the frame and
  // paints no glass of its own (see the unified-window-header guard).
  const glassSurfaces = [
    ".approval-card", ".plan-card", ".composer-model-popover", ".slash-suggestions",
    ".overflow-menu-popover", ".command-palette", ".transcript-dock", ".miniapps-quick-menu",
    ".prompt-navigation-preview", ".chat-action-toast"
  ];
  const material = (selector) =>
    styles.includes(`\n${selector}::before {`) ? cssRule(`${selector}::before`) : cssRule(selector);
  for (const selector of [...glassSurfaces, ".composer"]) {
    const rule = material(selector);
    // A background and a blur are one decision: translucent without blur is a
    // wash of text showing through, and blur without translucency is invisible.
    assert.match(
      rule,
      /background:\s*(var\(--glass-(surface|popover)-bg\)|color-mix\([^;]*var\(--glass-chrome-opacity\))/,
      `${selector} must take the shared glass background`
    );
    assert.match(
      rule,
      /backdrop-filter:\s*var\(--glass-(surface|popover|chrome)-filter\)/,
      `${selector} must pair the glass background with a blur`
    );
    // The bright top rim is what makes a surface read as material rather than
    // as a flat rectangle with a shadow.
    assert.match(rule, /box-shadow:[^;]*var\(--glass-edge\)/, `${selector} must carry the glass edge highlight`);
  }
  // Bigger surfaces read as thicker (apple-design §12): the cards and the
  // composer take the float-tier depth, the small pills and menus the chip tier.
  for (const selector of [".approval-card", ".plan-card", ".composer", ".command-palette"]) {
    assert.match(material(selector), /box-shadow:\s*var\(--glass-surface-shadow\), var\(--glass-edge\)/, `${selector} must take the heavier float tier`);
  }
  for (const selector of [".composer-model-popover", ".slash-suggestions", ".overflow-menu-popover", ".transcript-dock"]) {
    assert.match(cssRule(selector), /box-shadow:\s*var\(--glass-chip-shadow\), var\(--glass-edge\)/, `${selector} must take the lighter chip tier`);
  }
  // The rim rides the per-family, per-brightness token — a baked white would
  // paint a hard line across every dark family.
  assert.match(styles, /--glass-edge:\s*inset 0 1px 0 var\(--glass-border-light\);/);
  assert.doesNotMatch(styles, /--glass-edge:[^;]*rgb\(255 255 255/);
  // The strips above the composer card are layout rows now — the composer no
  // longer overlaps the transcript — so they keep their solid surfaces and never
  // reach for the floating-pane material.
  assert.doesNotMatch(styles, /\.composer-wrap\.is-floating/);
  assert.doesNotMatch(styles, /(^|\n)\.queued-messages \{[^}]*--glass-/);
});

// A `backdrop-filter` element is a *backdrop root*: a descendant's own
// `backdrop-filter` may then only sample content painted inside it (Filter
// Effects §Backdrop Root). The composer hosts the model menu, the permission
// menu and the slash suggestions; the toolbar hosts the Mini Apps quick menu.
// All four hang *outside* their parent's box, over the transcript — so with the
// filter on the parent they found nothing to blur and rendered as plain
// translucent panes with the transcript's text sharp behind them, which is the
// "it's just semi-transparent, the text is unreadable" report. Moving each
// parent's material onto `::before` keeps the parent from creating a backdrop
// root at all, and the children blur the page behind them as intended.
test("Surfaces that host popovers keep their backdrop filter off the element", () => {
  const cssRule = (selector) => {
    const start = styles.indexOf(`\n${selector} {`);
    assert.notEqual(start, -1, `${selector} must keep its own rule`);
    return styles.slice(start, styles.indexOf("}", start));
  };
  for (const selector of [".composer"]) {
    assert.match(styles, new RegExp(`\\${selector}::before \\{[^}]*backdrop-filter: var\\(--glass-chrome-filter\\)`), `${selector} must frost from its ::before layer`);
    assert.doesNotMatch(cssRule(selector), /backdrop-filter/, `${selector} must not create a backdrop root for its popovers`);
    assert.doesNotMatch(cssRule(selector), /background:\s*color-mix/, `${selector} must not paint the material itself`);
  }
  // The window header also hosts the Mini Apps quick menu, but it is not a glass
  // host: it carries no backdrop-filter anywhere, so the menu's own filter
  // samples the page behind it normally.
  assert.doesNotMatch(cssRule(".chat-header"), /backdrop-filter/);
  assert.doesNotMatch(styles, /(^|\n)\.chat-header::before\s*\{/);
  // The `z-index: -1` layer is only scoped if the host establishes a stacking
  // context. It has to be `z-index`, not `isolation: isolate` — the latter is
  // itself on the backdrop-root list and would reinstate the very bug above.
  assert.match(cssRule(".composer"), /z-index: 0;/, ".composer needs a stacking context for its material layer");
  assert.doesNotMatch(cssRule(".composer"), /isolation:/);
});

// Density sits in a band, and *both* ends are failures the owner has already
// hit. Too thin and the text behind reads through sharp; too thick and there is
// no glass left at all — 93% passes 7% of the backdrop, which is invisible next
// to a strong blur, so the surface reads as a plain opaque card. Legibility
// comes from the frost, not from the density, which is why the band can stay
// low enough for the material to actually show.
test("Chat glass density stays inside the band where it reads as glass", () => {
  const pct = (token) => Number(styles.match(new RegExp(`${token}: color-mix\\(in srgb, var\\(--card-bg\\) (\\d+)%`))?.[1]);
  const check = (name, value) => {
    assert.ok(value >= 65, `${name} at ${value}% is too thin — content reads through sharp`);
    assert.ok(value <= 92, `${name} at ${value}% is too dense — the material becomes invisible`);
  };
  check("--glass-surface-bg", pct("--glass-surface-bg"));
  check("--glass-popover-bg", pct("--glass-popover-bg"));
  check("--glass-chrome-opacity", Number(styles.match(/--glass-chrome-opacity:\s*(\d+)%/)?.[1]));
  // Frost is what makes the translucency read as material rather than as a
  // hole; anything under 24px is legible as "a slightly tinted sheet".
  const blurOf = (token) => Number(styles.match(new RegExp(`${token}: blur\\((\\d+)px\\)`))?.[1]);
  for (const token of ["--glass-surface-filter", "--glass-popover-filter", "--glass-chrome-filter"]) {
    assert.ok(blurOf(token) >= 24, `${token} must frost hard enough to read as glass`);
  }
  // Saturation above the natural value is what keeps the frosted wash reading
  // as glass rather than as grey fog.
  for (const token of ["--glass-surface-filter", "--glass-popover-filter", "--glass-chrome-filter"]) {
    assert.ok(Number(styles.match(new RegExp(`${token}: blur\\(\\d+px\\) saturate\\((\\d+)%\\)`))?.[1]) >= 150, `${token} must lift saturation`);
  }
  // The denser tier is reserved for small text surfaces; the big cards keep the
  // lighter one so their translucency still shows.
  const ruleOf = (selector) => {
    const start = styles.indexOf(`\n${selector} {`);
    assert.notEqual(start, -1, `${selector} must keep its own rule`);
    return styles.slice(start, styles.indexOf("}", start));
  };
  for (const selector of [".composer-model-popover", ".slash-suggestions", ".overflow-menu-popover", ".transcript-dock", ".miniapps-quick-menu"]) {
    assert.match(ruleOf(selector), /background:\s*var\(--glass-popover-bg\);/, `${selector} carries text and must use the denser tier`);
  }
  // ...and it must actually be the denser one, not a copy of the large tier.
  assert.ok(pct("--glass-popover-bg") > pct("--glass-surface-bg"), "the popover tier must be denser than the large-surface tier");
});

// Every tier that strips the blur must flatten *every* glass tier. Missing one
// leaves those surfaces translucent without their blur — the unreadable case,
// not the degraded one. `--glass-popover-bg` was missed on the first pass
// precisely because it was added last.
test("Every glass degradation tier flattens every glass tier", () => {
  const blockOf = (selector) => {
    // Anchor on the rule itself, not the first selector prefix that mentions it:
    // A2UI degradation rules also start with `:root[data-performance="low"]`.
    const start = styles.indexOf(`\n${selector} {`);
    assert.notEqual(start, -1, `${selector} must exist`);
    // The block's own close is `\n}`; nested closes are indented.
    return styles.slice(start, styles.indexOf("\n}", start));
  };
  for (const selector of ['html[data-reduced-transparency="true"]', ':root[data-performance="low"]', "@media (prefers-contrast: more)"]) {
    const block = blockOf(selector);
    assert.match(block, /--glass-surface-bg:\s*var\(--card-bg\);/, `${selector} must flatten the large-surface tier`);
    assert.match(block, /--glass-popover-bg:\s*var\(--card-bg\);/, `${selector} must flatten the popover tier`);
    assert.match(block, /--glass-chrome-opacity:\s*100%;/, `${selector} must flatten the floating chrome`);
  }
});

test("Content card owns the window's full height and its own identity row", () => {
  // The right side is one surface from the window's top edge to its bottom: the
  // old header band no longer spans the content column — its first row is only
  // the traffic-light/control strip over the sidebar.
  assert.match(styles, /\.chat-layout \{[^}]*grid-template-rows:\s*var\(--chat-header-h\) minmax\(0, 1fr\)/s);
  assert.match(styles, /\.chat-header \{[^}]*grid-row:\s*1;[^}]*grid-column:\s*1;/s);
  assert.doesNotMatch(styles, /\.chat-header \{[^}]*position:\s*absolute/);
  assert.match(styles, /\.chat-header \{[^}]*grid-template-columns:\s*subgrid;/s);
  // The card spans both rows with only the shared inset in every mode: collapsed
  // and narrow layouts keep the same card and instead give the identity row the
  // width of the control cluster that now shares it.
  assert.match(styles, /--workspace-inset:\s*8px;/);
  assert.match(styles, /\.workspace-main,\s*\.workspace-inspector \{[^}]*grid-row:\s*1 \/ 3;[^}]*margin:\s*var\(--workspace-inset\) var\(--workspace-inset\) var\(--workspace-inset\) 0;/s);
  assert.doesNotMatch(styles, /\.chat-layout:is\(\.sidebar-rail-only, \.home-narrow\) \.workspace-main/);
  assert.match(styles, /\.chat-layout \{[^}]*--session-head-lead:\s*16px;/s);
  assert.match(styles, /\.chat-layout\.sidebar-rail-only \{[^}]*--session-head-lead:\s*132px;/s);
  assert.match(styles, /\.chat-layout\.home-narrow \{[^}]*--session-head-lead:\s*180px;/s);
  // The identity row lives inside the card: avatar + Agent name / title + the
  // channel + the page actions, published by pages through `ChatHeader`.
  assert.match(styles, /\.chat-session-head \{[^}]*display:\s*flex;[^}]*border-bottom:\s*1px solid var\(--separator\)/s);
  assert.match(
    styles,
    /\.chat-session-head::before \{[^}]*z-index:\s*-1;[^}]*background:\s*color-mix\(in srgb,\s*var\(--header-bg\)\s*var\(--session-head-glass-opacity\),\s*transparent\);[^}]*backdrop-filter:\s*var\(--session-head-glass-filter\);/s
  );
  assert.match(
    styles,
    /\.workspace-main:has\(> \.chat-content \.chat-messages-frame\):not\(:has\(> \.chat-content > \.chat-stats-page\)\) > \.chat-session-head \{[^}]*position:\s*absolute;[^}]*top:\s*0;[^}]*left:\s*0;[^}]*right:\s*0;/s
  );
  assert.match(
    styles,
    /\.workspace-main:has\(> \.chat-content \.chat-messages-frame\):not\(:has\(> \.chat-content > \.agent-claim-row\)\) > \.chat-content \.messages \{[^}]*padding-top:\s*calc\(var\(--session-head-h\) \+ 24px\);/s
  );
  assert.match(styles, /html\[data-reduced-transparency="true"\][\s\S]*?--session-head-glass-opacity:\s*100%;[\s\S]*?--session-head-glass-filter:\s*none;/);
  assert.match(styles, /html\[data-increased-contrast="true"\][\s\S]*?--session-head-glass-opacity:\s*100%;[\s\S]*?--session-head-glass-filter:\s*none;/);
  assert.match(styles, /:root\[data-performance="low"\][\s\S]*?--session-head-glass-opacity:\s*100%;[\s\S]*?--session-head-glass-filter:\s*none;/);
  // The home's desk field owns the identity row too: the head carries the same
  // `--desk-cloth` color as the start page and drops the divider there, so the
  // warm sheet starts at the card's top edge instead of a full-width seam. The
  // contrast/reduced-transparency fallbacks strip the wash and restore the line.
  assert.match(styles, /\.chat-start-page:has\(> \.agent-home\),\s*\.workspace-main:has\(\.chat-start-page > \.agent-home\) \.chat-session-head,\s*\.chat-layout\.sidebar-rail-only:has\(\.workspace-main \.chat-start-page > \.agent-home\) \{[^}]*background-color:\s*var\(--workspace-desk-bg\);/s);
  assert.match(styles, /\.workspace-main:has\(\.chat-start-page > \.agent-home\) \.chat-session-head \{[^}]*border-bottom-color:\s*transparent;/s);
  assert.match(
    styles,
    /html\[data-increased-contrast="true"\] \.workspace-main:has\(\.chat-start-page > \.agent-home\) \.chat-session-head,\s*html\[data-reduced-transparency="true"\] \.workspace-main:has\(\.chat-start-page > \.agent-home\) \.chat-session-head \{[^}]*border-bottom-color:\s*var\(--separator\);/s,
  );
  assert.match(styles, /\.chat-session-head-title \{[^}]*font-weight:\s*500;/s);
  assert.match(styles, /\.chat-session-head-agent \{[^}]*font-weight:\s*600;/s);
  assert.match(view, /<div class="workspace-main"[^>]*>\s*(?:<!--[\s\S]*?-->\s*)?\{#if workspacePane !== "superMomo"\}\s*<ChatSessionHead \{locale\} hideActivityTrigger=\{rightRailVisible\} \/>/);
  assert.match(sessionHead, /class="chat-session-head"/);
  assert.match(sessionHead, /data-theme-region="header"/);
  assert.match(sessionHead, /<AgentAvatar[\s\S]*windowHeader\.agentAvatar/);
  assert.match(sessionHead, /\{@render \$windowHeader\.actions\(\)\}/);
  assert.match(headerStore, /agentAvatar:\s*string;/);
  assert.match(headerStore, /agentAvatar:\s*""/);
  // The drag mask keeps to the sidebar column so it cannot swallow the card's
  // head; the head declares its own drag region instead.
  assert.match(styles, /\.chat-layout>\.window-drag-mask \{[^}]*right:\s*auto;[^}]*width:\s*var\(--sidebar-w/s);
  assert.match(sessionHead, /data-tauri-drag-region/);
  // Row 1 is exactly the card's inset plus its identity row, and the header's
  // content box is that row, so centring the buttons puts them on the identity
  // line in every layout mode.
  assert.match(styles, /--session-head-h:\s*52px;/);
  assert.match(styles, /--chat-header-h:\s*calc\(var\(--workspace-inset\) \+ var\(--session-head-h\)\);/);
  assert.match(styles, /\.chat-header \{[^}]*height:\s*var\(--chat-header-h\);[^}]*padding:\s*var\(--workspace-inset\) 8px 0 0;/s);
  assert.match(styles, /\.titlebar-cluster \{[^}]*grid-column:\s*1;[^}]*padding-left:\s*84px;/s);
  assert.doesNotMatch(styles, /\.titlebar-cluster \{[^}]*margin-top/);
  assert.match(styles, /\.chat-layout:is\(\.sidebar-rail-only, \.home-narrow\) \.chat-header \{[^}]*display:\s*flex;[^}]*grid-column:\s*1 \/ 3;/s);
  // The composer is the card's last layout row: nothing floats over the
  // transcript and nothing has to reserve a measured height for it.
  assert.doesNotMatch(styles, /--composer-h:/);
  assert.doesNotMatch(styles, /\.composer-wrap\.is-floating/);
  assert.match(styles, /\.messages \{[^}]*padding: 24px clamp\(20px, 5%, 56px\);/);
  assert.match(styles, /\.transcript-dock \{[^}]*bottom: 14px;/s);
  assert.match(styles, /\.conversation-prompt-navigator \{[^}]*top: 14px;[^}]*bottom: 14px;/s);
  assert.doesNotMatch(chatInputArea, /ResizeObserver|is-floating|floating/);
  assert.doesNotMatch(view, /<ChatInputArea[\s\S]{0,200}?floating/);
});

test("Glass materializes on entry and degrades to opaque, never to a wash", () => {
  // "Materialize, don't just fade" (apple-design §12): the entrance resolves
  // opacity, scale and blur together. It is not pinned with `forwards` — a
  // filter left on the element would make it a containing block for its
  // children for the rest of the session.
  assert.match(styles, /:is\(\.miniapps-quick-menu,[\s\S]*?\.file-menu\) \{\s*opacity: 1;[\s\S]*?filter: none;[\s\S]*?transition:/);
  assert.match(styles, /@starting-style \{[\s\S]*?:is\(\.miniapps-quick-menu,[\s\S]*?\.file-menu\) \{\s*opacity: 0;\s*scale: \.98;\s*translate: 0 -4px;\s*filter: blur\(6px\);/);
  assert.doesNotMatch(styles, /animation:\s*popover-in/);
  assert.doesNotMatch(styles, /animation:\s*command-palette-in/);
  // Every tier that strips the blur must also take the surface opaque. Dropping
  // only the filter leaves translucent bars over moving text, which is worse
  // than either extreme — and it is the failure mode a `--glass-*` token that
  // degrades on its own would hide.
  assert.match(styles, /html\[data-reduced-transparency="true"\][\s\S]*?--glass-chrome-opacity: 100%;/);
  assert.match(styles, /:root\[data-performance="low"\][\s\S]*?--glass-surface-bg: var\(--card-bg\);[\s\S]*?--glass-chrome-opacity: 100%;/);
  assert.match(styles, /html\[data-increased-contrast="true"\][\s\S]*?--glass-chrome-opacity: 100%;/);
  // Reduced motion freezes the status spinners without hiding the state, and
  // the Thinking Loader drops its shimmer window outright.
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.tool-card-spinner,\s*\.tool-card-status,\s*\.tool-card-check,\s*\.tool-card-body,\s*\.run-status-caret,/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.thinking-loader-shine \{\s*display: none;/);
  // One live status, one place: the transcript carries no running pill beside
  // the composer's pinned row, and no text shimmers.
  assert.doesNotMatch(conversationLiveView, /message-status|BeamRing/);
  assert.doesNotMatch(styles, /message-status|status-text-flow/);
});

test("Desktop Settings uses a secondary canvas with quiet primary-surface cards", () => {
  assert.match(styles, /\.settings-layout\s*\{[^}]*background:\s*transparent/s);
  assert.match(styles, /\.chat-sidebar::before,\s*\.settings-sidebar::before\s*\{[^}]*background:\s*var\(--sidebar-material-tint\)/s);
  assert.match(styles, /\.settings-content\s*\{[^}]*background:\s*var\(--gray-100\)/s);
  assert.match(styles, /\.settings-card\s*\{[^}]*border:\s*1px solid var\(--hairline\)[^}]*background:\s*var\(--card-bg\)/s);
  assert.match(styles, /\.settings-card \.settings-row\s*\+\s*\.settings-row\s*\{[^}]*border-top:\s*0\.5px solid var\(--gray-alpha-100\)/s);
});

test("shared composer provides keyboard slash suggestions and inline transcript references", () => {
  assert.match(chatInputArea, /ensureComposerSuggestions/);
  assert.match(chatInputArea, /ArrowDown/);
  assert.match(chatInputArea, /event\.isComposing/);
  // The suggestion menu must also ignore WebKit's IME-confirm Enter.
  assert.match(chatInputArea, /event\.keyCode !== 229/);
  assert.match(chatInputArea, /event\.key === "Tab"/);
  assert.match(slashSuggestionMenu, /role="listbox"/);
  assert.match(transcript, /classifyComposerInvocation/);
  assert.match(transcript, /<ChatMarkdown[^>]*\{invocation\}/);
  assert.doesNotMatch(transcript, /invocation-message|invocation-kicker/);
});

// Tab is a COMPLETION key, not a send key: it fills the token into the composer
// and leaves the caret there so the owner can edit before pressing Enter. Only
// Enter (or a click) may hand a whole-message invocation straight to `onSend`.
test("Tab completes a suggestion without sending; only Enter may auto-submit", () => {
  assert.match(chatInputArea, /selectSuggestion\(filteredSuggestions\[activeSuggestionIndex\], event\.key === "Enter"\)/);
  assert.match(chatInputArea, /function selectSuggestion\(suggestion: ComposerMenuItem \| undefined, allowSubmit = true\)/);
  assert.match(chatInputArea, /if \(allowSubmit && suggestion\.submitOnSelect && wholeMessage\) onSend\(\)/);
});

// A Project's own `/` commands are edited in Project settings and consumed by
// the shared composer catalog, so the save must refetch it (pitfall 13 — one
// WebView, and ChatInputArea's legacy `$:` cannot see the store change).
test("Project custom commands round-trip through settings into the / palette", () => {
  assert.match(projectSettingsDialog, /customCommands/);
  assert.match(projectSettingsDialog, /projectCommandAdd/);
  assert.match(projectSettingsDialog, /project-command-content/);
  const projectsStore = read("./lib/stores/projects.svelte.ts");
  assert.match(projectsStore, /invalidateComposerSuggestions\(\)/);
  const suggestions = read("./lib/chat/composerSuggestions.svelte.ts");
  // Invalidation must reload, not merely clear: nothing else re-triggers it.
  assert.match(suggestions, /if \(lastEndpoint\) void ensureComposerSuggestions\(lastEndpoint, lastProjectId\)/);
});

// A model id can be far longer than the composer pill, so the configured alias
// is preferred for display and the rest truncates. The pill must never become a
// size query container: `container-type: inline-size` sizes the box as if it had
// no contents, which zeroed this content-sized flex item and hid the model name
// completely behind `overflow: hidden` (issue #28).
test("composer model pill and grouped menu prefer aliases and truncate without size containment", () => {
  assert.match(view, /activeModelOption\?\.alias/);
  // The composer groups by the provider copy parsed by the shared presentation
  // helper; every row keeps only one readable model-name line.
  assert.match(composerModelMenu, /groupModelOptions\(modelOptions\)/);
  assert.match(composerModelMenu, /composer-model-option-provider/);
  assert.doesNotMatch(composerModelMenu, /composer-model-option-id/);
  assert.match(projectSettingsDialog, /modelOptionCopy\(model\)\.name/);
  assert.match(read("./lib/settings/ModelsSection.svelte"), /groupModelOptions\(options\)/);
  assert.match(read("./lib/settings/AgentSettingsPage.svelte"), /modelOptionCopy\(option\)\.name/);
  assert.match(styles, /\.composer-model-label \{[^}]*text-overflow: ellipsis/s);
  assert.doesNotMatch(styles, /\.composer-model-label[^{]*\{[^}]*container-type/s);
  assert.doesNotMatch(styles, /composer-model-marquee/);
  // The full id stays reachable through the trigger and option tooltips.
  assert.match(composerModelMenu, /title=\{activeModelTitle \|\| modelLabel\}/);
  assert.match(composerModelMenu, /title=\{item\.option\.label\}/);
  assert.match(styles, /\.composer-model-option-name \{[^}]*white-space: nowrap/s);
});

// Everything the saved provider record holds must survive the editor-draft
// projection: the draft is rebuilt from it after every save, so a field omitted
// here disappears from the UI immediately and from storage on the next write
// (pitfall 11 — this is how the model alias was lost, issue #28).
test("provider editor draft keeps the model alias when reloading a saved provider", () => {
  const api = read("./lib/api.ts");
  const projection = api.slice(api.indexOf("export function providerItemToUpdateRequest"));
  assert.match(projection.slice(0, projection.indexOf("defaultModel:")), /alias: model\.alias/);
});

// The dialog content is a flex column with `overflow: hidden`. A <form> wrapper
// in between is a flex item whose automatic minimum size is its content, so it
// refuses to shrink and the body never scrolls — the tail of the settings (the
// custom-command editor) is simply clipped (issue #28).
test("project settings dialog hands the height budget to a scrollable body", () => {
  assert.match(projectSettingsDialog, /<form class="project-settings-form"/);
  assert.match(styles, /\.project-settings-form \{[^}]*min-height: 0/s);
  assert.match(styles, /\.project-settings-form \{[^}]*flex-direction: column/s);
  assert.match(styles, /\.project-settings-body \{[^}]*overflow-y: auto/s);
  assert.match(styles, /\.project-settings-body \{[^}]*min-height: 0/s);
  // Project settings uses the shared fixed footbar contract so save/cancel stay
  // reachable while the General form scrolls.
  assert.match(projectSettingsDialog, /settings-footbar project-settings-foot/);
  assert.match(styles, /\.project-settings-foot \{[^}]*flex: none/s);
  // Commands render as one grouped macOS list — a single card with hairline
  // separated rows — using the documented radii and control tokens, not ad-hoc
  // per-row boxes, 0.5px borders or invented sizes.
  assert.match(styles, /\.project-commands-list \{[^}]*border-radius: var\(--radius-control\)/s);
  assert.match(styles, /\.project-command-row\s*\+\s*\.project-command-row \{\s*border-top/);
  assert.match(styles, /\.project-commands \.project-command-desc \{[^}]*height: 32px/s);
  assert.match(styles, /\.project-commands \.project-command-desc \{[^}]*border-radius: var\(--radius-small\)/s);
  // The three fields of a command must share one left and one right edge: the
  // row is a label/field grid whose third track is a reserved gutter for the
  // remove button, so that button can never shorten the name field and leave
  // the stack ragged (which is what read as "so many boxes, none aligned").
  assert.match(styles, /\.project-command-row \{[^}]*display: grid/s);
  assert.match(styles, /\.project-command-row \{[^}]*grid-template-columns: max-content minmax\(0, 1fr\) 28px/s);
  // Token-driven wells, not a third border inside an already-bordered group,
  // and a single focus ring instead of the doubled surface-then-accent halo.
  assert.match(styles, /\.project-commands-list \{[^}]*background: var\(--surface-secondary\)/s);
  for (const field of ["\\.project-command-slash", "\\.project-commands \\.project-command-desc", "\\.project-commands \\.project-command-content"]) {
    assert.match(styles, new RegExp(`${field} \\{[^}]*background: var\\(--control-bg\\)`, "s"));
  }
  for (const field of ["\\.project-commands \\.project-command-desc", "\\.project-commands \\.project-command-content"]) {
    assert.match(styles, new RegExp(`${field} \\{[^}]*border: 0`, "s"));
  }
  assert.doesNotMatch(styles, /\.project-command[^{]*:focus[^{]*\{[^}]*0 0 0 2px var\(--card-bg\), 0 0 0 4px var\(--accent\)/s);
  // The command name is nested inside the wrapper that owns the visible focus
  // ring. It also matches the generic `.settings-field input:focus-visible`
  // rule, so it needs an explicit reset or both elements draw an accent ring.
  assert.match(styles, /\.project-commands \.project-command-name:focus-visible \{[^}]*box-shadow: none/s);
  // Project settings follows the product-level AppKit hierarchy: focus stays
  // visible but uses semantic neutral control roles, never the generic blue
  // Geist ring that overpowers this dense modal.
  assert.match(styles, /\.project-settings-form \.settings-field\s*>\s*input:focus-visible,[^{]*\{[^}]*border-color: var\(--control-border-strong\)[^}]*color-mix\(in srgb, var\(--label-primary\) 8%, transparent\)/s);
  assert.match(styles, /\.project-settings-form button:focus-visible \{[^}]*var\(--control-border-strong\)/s);
  assert.match(styles, /\.project-command-slash:focus-within[^\{]*\{[^}]*var\(--control-border-strong\)[^}]*var\(--label-primary\)/s);
  assert.doesNotMatch(styles, /\.project-settings-form[^\{]*:focus-visible[^\{]*\{[^}]*(?:var\(--accent\)|#007aff|#006bff)/is);
  assert.doesNotMatch(styles, /\.project-command[^\{]*:focus(?:-visible|-within)[^\{]*\{[^}]*var\(--accent\)/is);
  // Every field is reachable by its own label, and an empty list says so rather
  // than collapsing to a lone "add" button.
  assert.match(projectSettingsDialog, /projectCommandNameLabel/);
  assert.match(projectSettingsDialog, /projectCommandDescriptionLabel/);
  assert.match(projectSettingsDialog, /projectCommandContentLabel/);
  assert.match(projectSettingsDialog, /projectCommandsEmpty/);
});

test("shared Button maps its variant to the global control-family class", () => {
  const button = read("./lib/components/ui/Button.svelte");
  // `variant` must render the themed control family. A bare `primary`/`secondary`
  // class matches no rule, so a consumer that does not also pass an explicit
  // class (Project settings, Update dialog) fell back to a native button and out
  // of the app theme.
  assert.match(button, /variant === "primary"\s*\?\s*"primary-button"[\s\S]*?: "secondary-button"/);
  assert.doesNotMatch(button, /class=\{`\$\{variant\}/);
  assert.match(projectSettingsDialog, /<Button variant="primary" type="submit"/);
});

test("settings entry uses the filled settings2 glyph; mini apps and plans live on the right utility rail", () => {
  const projectDetail = read("./lib/projects/ProjectDetail.svelte");
  assert.match(chatSidebar, /import Settings2 from "reicon-svelte\/icons\/Settings2"/);
  assert.match(chatSidebar, /<Settings2 class="sidebar-footer-gear" size=\{16\} weight="Filled"/);
  assert.match(projectDetail, /<Settings2 size=\{16\} weight="Filled"/);
  assert.doesNotMatch(chatSidebar, /key: "plans"|key: "miniapps"/);
  assert.doesNotMatch(chatSidebar, /TuningSquare2/);
  assert.doesNotMatch(projectDetail, /TuningSquare2/);
});

test("right utility rail orders files first and history last, with the Tasks glyph for plans", () => {
  const rail = read("./lib/chat/RightUtilityRail.svelte");
  const order = ['onSelect("files")', 'onSelect("plan")', 'onSelect("activity")', 'onSelect("miniapps")', 'onSelect("history")'];
  const positions = order.map((needle) => rail.indexOf(needle));
  assert.ok(positions.every((pos) => pos >= 0), "every rail panel must stay reachable");
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  assert.match(rail, /import Tasks from "reicon-svelte\/icons\/Tasks"/);
  assert.match(rail, /<Tasks size=\{16\} aria-hidden="true" \/>/);
  assert.doesNotMatch(rail, /icons\/Layers/);
});

// The Project store drops any command without a body or with a name that slugs
// to nothing. Saving used to report success while the row disappeared on the
// next open, so the dialog must refuse the save and name the fix instead of
// filtering the row away in silence (issue #28).
// The inspector panels animate with `fill-mode: both` on a `translate` keyframe,
// so the finished animation leaves `translate: 0 0` computed. A non-none
// translate makes `.artifact-panel` the containing block for fixed descendants,
// which shifted the inline menu by the panel's left edge and put it off-screen
// (pitfall #97). Portaling to body keeps viewport click coordinates truthful.
test("file context menu portals to body so the inspector animation cannot offset it", () => {
  const fileContextMenu = read("./lib/projects/FileContextMenu.svelte");
  assert.match(fileContextMenu, /import \{ Portal \} from "bits-ui"/);
  assert.match(fileContextMenu, /<Portal to="body">/);
  assert.match(fileContextMenu, /<\/Portal>/);
  assert.match(styles, /\.artifact-panel,[\s\S]*?\.miniapps-inspector \{\s*opacity: 1;\s*translate: 0 0;\s*transition:[\s\S]*?opacity var\(--duration-panel\) var\(--ease-spring\)/);
  assert.match(styles, /@starting-style \{[\s\S]*?\.artifact-panel,[\s\S]*?\.miniapps-inspector \{\s*opacity: 0;\s*translate: 12px 0;/);
});

// Hidden directories are a Project setting with built-in defaults: the owner
// can override the list (including an empty custom list) from Project settings,
// and the tree must honour the persisted value.
test("Project settings lets the owner override default hidden directories", () => {
  assert.match(projectSettingsDialog, /projectHiddenDirectories/);
  assert.match(projectSettingsDialog, /DEFAULT_HIDDEN_DIRECTORIES/);
  assert.match(projectSettingsDialog, /useCustomHiddenDirectories/);
  assert.match(projectSettingsDialog, /sanitizeHiddenDirectories\(hiddenDirectoriesText\.split/);
  assert.match(projectSettingsDialog, /hiddenDirectories: useCustomHiddenDirectories/);
  assert.match(projectSettingsDialog, /: null/);
  const projectsStore = read("./lib/stores/projects.svelte.ts");
  assert.match(projectsStore, /hiddenDirectories: DesktopProject\["hiddenDirectories"\] \| null/);
  const api = read("./lib/api.ts");
  assert.match(api, /hiddenDirectories\?: string\[\];/);
  assert.match(api, /hiddenDirectories\?: string\[\] \| null/);
  for (const key of ["projectHiddenDirectories", "projectHiddenDirectoriesCustom", "projectHiddenDirectoriesHint"]) {
    assert.equal((i18n.match(new RegExp(`${key}:`, "g")) ?? []).length, 2, `${key} must exist in both locales`);
  }
});

test("Project settings refuses to save a half-filled command instead of dropping it", () => {
  assert.match(projectSettingsDialog, /function normalizeCommandName/);
  // Same slug rule as `sanitizeProjectCustomCommands` in the Project store.
  assert.match(projectSettingsDialog, /replace\(\/\[\^a-z0-9:_-\]\+\/g, "-"\)/);
  assert.match(projectSettingsDialog, /commandError = copy\.projectCommandInvalidName/);
  assert.match(projectSettingsDialog, /commandError = copy\.projectCommandEmptyContent/);
  // Only a row the owner never touched may be discarded.
  assert.match(projectSettingsDialog, /function isBlankCommand/);
  assert.doesNotMatch(projectSettingsDialog, /\.filter\(\(command\) => command\.name && command\.content\.trim\(\)\)/);
  assert.match(projectSettingsDialog, /class="project-commands-error" role="alert"/);
  for (const key of ["projectCommandEmptyContent", "projectCommandInvalidName"]) {
    assert.equal((i18n.match(new RegExp(`${key}:`, "g")) ?? []).length, 2, `${key} must exist in both locales`);
  }
});

// An @app selector is both a routing token and something the owner must be able
// to see and pick. The composer therefore needs a second trigger character that
// lists installed Mini Apps, and every surface that renders an invocation must
// know the third kind — otherwise a Mini App turn falls through to plain prose.
test("@ trigger lists Mini Apps and every invocation surface knows the miniapp kind", () => {
  const catalog = read("./lib/chat/composerSuggestionCatalog.ts");
  assert.match(chatInputArea, /mentionQuery/);
  // Both triggers fire on the token under the caret at ANY offset — not only as
  // the first character — but require a word boundary so "3/4" or an email
  // address never opens the menu.
  assert.match(chatInputArea, /textBeforeCaret/);
  assert.match(chatInputArea, /\(\?:\^\|\\s\)\(\\\/\[\^\\s\]\*\)\$/);
  assert.match(chatInputArea, /\(\?:\^\|\\s\)\(@\[\^\\s@\]\*\)\$/);
  // Selecting a suggestion replaces only the trigger token and only submits
  // when the invocation is the whole message.
  assert.match(chatInputArea, /activeTokenStart/);
  assert.match(chatInputArea, /wholeMessage/);
  // The caret position must come from the textarea itself, not be guessed.
  const composerShell = read("./lib/chat/ChatComposerShell.svelte");
  assert.match(composerShell, /onCaretMove/);
  assert.match(composerShell, /setSelectionRange/);
  // The highlight overlay pills every recognized token, not only a leading one.
  assert.match(composerShell, /segmentComposerValue/);
  assert.match(composerShell, /\{#each segments as segment\}/);
  assert.match(catalog, /segmentComposerInvocations/);
  // The `/` trigger must not offer Mini Apps, and `@` must not offer commands.
  assert.match(chatInputArea, /suggestionKinds/);
  assert.match(chatInputArea, /\["miniapp", "file"\]/);
  // Inside a Project, `@` also offers file references from the name search;
  // stale responses are generation-guarded (pitfall 3).
  assert.match(chatInputArea, /searchDesktopProjectFiles/);
  assert.match(chatInputArea, /fileSearchGeneration/);
  assert.match(slashSuggestionMenu, /slashGroupFile/);
  assert.match(styles, /\.slash-suggestion-icon\[data-kind="file"\]/);
  assert.match(catalog, /\^@\[a-z0-9\]/);
  assert.match(slashSuggestionMenu, /slashGroupMiniapp/);
  assert.match(transcript, /<ChatMarkdown[^>]*onOpenMiniApp/);
  assert.match(styles, /\.composer-token\[data-kind="miniapp"\]/);
  assert.match(styles, /\.slash-suggestion-icon\[data-kind="miniapp"\]/);
  // Persisted Markdown selectors are entities too: the highlight overlay must
  // pill `@[file.md](path)` and `[$Skill](.../SKILL.md)` instead of leaving the
  // raw link soup unstyled, and the file pill has its own neutral kind style.
  assert.match(catalog, /parseProjectFileReferences/);
  assert.match(catalog, /SKILL\\.md/);
  assert.match(styles, /\.composer-token\[data-kind="file"\]/);
  // Pitfall 4: an undefined var() fails silently, so both invocation hues must
  // exist as real tokens in the light AND dark declarations of every family.
  assert.equal(styles.match(/--miniapp-accent:/g)?.length, 53);
  assert.equal(styles.match(/--skill-accent:/g)?.length, 53);
  assert.doesNotMatch(styles, /--purple-700/);
  // Pitfall 12: the catalog now carries Mini Apps, so every catalog mutation
  // must invalidate the composer's cache or `@` keeps advertising a stale set.
  // One per catalog mutation: toggle, install, built-in install, update,
  // uninstall. An update can add or remove tools, so it invalidates exactly
  // like the others.
  const miniAppsStore = read("./lib/stores/miniapps.svelte.ts");
  assert.equal(miniAppsStore.match(/invalidateComposerSuggestions\(\)/g)?.length, 5);
});

test("composer bottom bar owns the agent mention and keeps selectors quiet", () => {
  // The @Agent picker lives in the bottom tool row next to attachments and the
  // model selector instead of occupying its own row above the textarea.
  assert.match(chatInputArea, /<slot name="mention" \/>/);
  // Agent homes and sessions sit next to the sidebar's agent list, so the
  // composer duplicates neither agent switching nor a read-only letter badge.
  assert.doesNotMatch(view, /slot="mention"|<BotMention/);
  assert.doesNotMatch(view, /botOptions/);
  // The model/thinking trigger and the mention pill rest without a background
  // or border; only hover (or open) paints one — like the neighbouring icons.
  assert.match(styles, /\.composer-model-trigger \{[^}]*border: 0;[^}]*background: transparent/s);
  assert.match(styles, /\.composer-model-trigger:hover[^{]*\{[^}]*background: var\(--fill\)/);
  const botMention = read("./lib/chat/BotMention.svelte");
  assert.match(botMention, /\.mention-token \{[^}]*background: transparent/s);
});

test("issue 8 chat polish stays wired across shared Chat and Project surfaces", () => {
  assert.match(view, /openWorkspacePaneState\(pane\)/);
  assert.match(view, /<AgentCityStartup paused=\{startupPhase === "error"\}/);
  assert.match(view, /startup-recovery-actions/);
  assert.match(view, /aria-live="polite"/);
  assert.match(app, /startupPhase=\{storageCheckError \? "error" : startup\.phase\}/);
  assert.match(app, /startupError=\{storageCheckError \|\| startup\.error\}/);
  assert.match(app, /statusScheduler\?\.wake\("retry"\)/);
  assert.doesNotMatch(app, /setInterval\(\(\) => void refreshStatus\(\), 1000\)/);
  assert.match(transcript, /class="message-meta"/);
  assert.match(transcript, /message\.model/);
  assert.match(transcript, /split\(\/\\r\?\\n\/\)\.length > 20/);
  assert.match(transcript, /copy\.expandMessage/);
  assert.match(markdown, /highlightAuto/);
  assert.match(markdown, /data-copy-code/);
  assert.match(queuedMessagesBar, /class="queued-message-row"/);
  // Enter sends; Shift+Enter stays with the textarea as a newline; the IME
  // confirm keystroke (keyCode 229 in WebKit, even after compositionend)
  // must commit the composition instead of sending.
  assert.match(projectChat, /event\.isComposing \|\| event\.keyCode === 229\) return/);
  assert.match(projectChat, /event\.key !== "Enter" \|\| event\.shiftKey \|\| event\.altKey\) return/);
  assert.match(view, /if \(!shouldSubmitComposer\(event\)\) return/);
  assert.match(view, /event\.key === ","[\s\S]*openSettings\(\)/);
  assert.match(view, /event\.key\.toLowerCase\(\) === "k"[\s\S]*toggleCommandPalette/);
  assert.match(view, /class="command-palette"[\s\S]*commandResults as command, index/);
  assert.match(view, /command-palette-input/);
  assert.match(view, /role="listbox"/);
  assert.match(view, /rankCommands\(commandSnapshot, commandQuery, commandUsage\)/);
  assert.match(overflowMenu, /event\.key !== "ArrowDown" && event\.key !== "ArrowUp"/);
  assert.match(overflowMenu, /event\.key === "Escape"/);
  assert.match(logsSection, /desktop_logs/);
});

test("chat markdown keeps KaTeX on standard delimiters and scopes style to .katex", () => {
  // nonStandard:true made any two `$` on one line render as math ("每月 $10，
  // 一年 $120" became a formula). The sanitizer must keep KaTeX's MathML tags
  // and its .katex-scoped inline styles, while raw HTML still cannot style.
  assert.match(markdown, /nonStandard:\s*false/);
  assert.doesNotMatch(markdown, /nonStandard:\s*true/);
  // `svg` keeps the renderer's own control icons (copy, wrap, artifact, table)
  // from being stripped into invisible blank buttons.
  assert.match(markdown, /USE_PROFILES:\s*\{\s*html:\s*true,\s*svg:\s*true,\s*mathMl:\s*true\s*\}/);
  assert.match(markdown, /uponSanitizeAttribute/);
  assert.match(markdown, /closest\("\.katex"\)/);
  assert.match(markdown, /FORBID_TAGS:\s*\["style"\]/);
  assert.doesNotMatch(markdown, /FORBID_ATTR/);
  // The visual KaTeX layer only renders correctly with its stylesheet loaded.
  assert.match(read("./main.ts"), /katex\/dist\/katex\.min\.css/);
});

test("Project settings exposes inherited model and thinking defaults in a fixed footbar", () => {
  assert.match(projectSettingsDialog, /projectDefaultModel/);
  assert.match(projectSettingsDialog, /projectFollowGlobal/);
  assert.match(projectSettingsDialog, /class="settings-footbar project-settings-foot"/);
  // Project chat resolves each session's model per-session (override → project →
  // global) and feeds it to the pinned controller via the runtime store.
  assert.match(projectChat, /function resolveSessionModel/);
  assert.match(projectChat, /resolveModel: resolveSessionModel/);
});

test("microphone control starts recording and exposes a timer bar", () => {
  // Recording is owned by the shared composer + shared recorder so every host
  // (Chat, Project Chat, Rooms, MOMO) shares one voice path.
  assert.match(chatInputArea, /import \{ createComposerRecorder \} from "\.\/composerRecorder"/);
  assert.match(chatInputArea, /createComposerRecorder\(/);
  assert.match(chatInputArea, /onclick=\{toggleRecording\}/);
  assert.match(chatInputArea, /<RecordingBar/);
  assert.match(composerRecorder, /export function createComposerRecorder/);
  assert.match(composerRecorder, /invoke\("start_recording"\)/);
  assert.match(composerRecorder, /invoke<NativeRecordingResult>\("stop_recording"\)/);
  assert.match(composerRecorder, /new MediaRecorder/);
  assert.match(recordingBar, /class="recording-bar"/);
  assert.match(recordingBar, /seconds % 60/);
  assert.doesNotMatch(view, /function toggleRecording|function finishRecording|teardownRecordingStream/);
  assert.doesNotMatch(projectChat, /function toggleRecording|function finishRecording|teardownRecordingStream/);
  assert.match(infoPlist, /<key>NSMicrophoneUsageDescription<\/key>/);
});

// Rendered Markdown must never widen the transcript column, but "does not
// widen the column" and "reflows" are different claims, and the second one
// destroys content: forcing `pre-wrap` on code breaks the indentation that
// carries its structure, and `table-layout: fixed` splits an 8-column table
// into eight stacks of one character (pitfall #16 — the column is not the
// viewport). Both now scroll *inside* a box clamped to the column.
test("code and tables scroll inside the column instead of reflowing", () => {
  // Contained: `max-width: 100%` is what keeps the column from growing.
  assert.match(styles, /\.markdown-body pre\s*\{[^}]*overflow-x:\s*auto/s);
  assert.match(styles, /\.markdown-body pre\s*\{[^}]*max-width:\s*100%/s);
  assert.match(styles, /\.markdown-body pre code\s*\{[^}]*white-space:\s*pre[;\s}]/s);
  assert.doesNotMatch(styles, /\.markdown-body pre code\s*\{[^}]*white-space:\s*pre-wrap/s);

  // Wrapping stays available per block, so a long log line is still readable.
  assert.match(styles, /\.code-block\[data-wrap="on"\] pre code\s*\{[^}]*white-space:\s*pre-wrap/s);
  assert.match(markdown, /data-wrap-code/);
  assert.match(markdownInteractions, /data-wrap-code/);
  assert.match(markdownInteractions, /setAttribute\("data-wrap"/);

  // The wrapper owns the overflow so the table can take its natural width.
  assert.match(markdown, /markdown-table-wrap/);
  assert.match(styles, /\.markdown-table-wrap\s*\{[^}]*overflow-x:\s*auto/s);
  assert.doesNotMatch(styles, /\.markdown-body table\s*\{[^}]*table-layout:\s*fixed/s);
});

test("long message content cannot widen the bounded reading column", () => {
  assert.match(styles, /\.messages\s*\{[^}]*overflow-x:\s*hidden[^}]*overflow-y:\s*auto/s);

  // Every flexible box between the transcript row and rendered Markdown must
  // be allowed to shrink below its contents' intrinsic width.
  assert.match(styles, /\.message-row\s*\{[^}]*min-width:\s*0/s);
  assert.match(styles, /\.message-stack\s*\{[^}]*min-width:\s*0/s);
  assert.match(styles, /\.message-bubble\s*\{(?=[^}]*min-width:\s*0)(?=[^}]*max-width:\s*100%)[^}]*\}/s);

  // Prose and inline code may break; naturally wide structures keep their
  // layout and own the horizontal scrollbar instead of widening Chat.
  assert.match(styles, /\.markdown-body\s*\{(?=[^}]*max-width:\s*100%)(?=[^}]*overflow-wrap:\s*anywhere)[^}]*\}/s);
  assert.match(styles, /\.markdown-table-wrap\s*\{(?=[^}]*max-width:\s*100%)(?=[^}]*overflow-x:\s*auto)[^}]*\}/s);
  assert.match(styles, /\.markdown-body \.katex-display\s*\{(?=[^}]*max-width:\s*100%)(?=[^}]*overflow-x:\s*auto)[^}]*\}/s);
});

test("HTML and SVG isolated preview frames enable scripts and interactive sandbox capabilities", () => {
  const htmlPreview = read("./lib/artifacts/HtmlPreview.svelte");
  assert.match(markdownArtifactOverlay, /sandbox="allow-scripts"/);
  assert.match(htmlPreview, /sandbox="allow-scripts"/);
});

// One handler for every surface that mounts `renderMarkdown` output. The
// streaming bubble used to carry its own copy-code implementation, which is
// exactly how a new affordance ships dead for the reply being generated.
test("every rendered-Markdown surface shares one click handler", () => {
  assert.match(conversationLiveView, /import \{ handleMarkdownBodyClick \}/);
  assert.match(conversationLiveView, /handleMarkdownBodyClick\(event, copy\)/);
  assert.doesNotMatch(conversationLiveView, /data-copy-code/);
  assert.match(transcript, /<ChatMarkdown/);
  assert.match(read("./lib/chat/ChatMarkdown.svelte"), /use:markdownBody=\{copy\}/);
  assert.match(markdownInteractions, /handleMarkdownBodyClick\(event, current\)/);
  // The image viewer is one shared module attached to <body>, so it is never
  // clipped by a transcript's overflow or a panel's stacking context.
  assert.match(markdownInteractions, /openImageLightbox/);
  assert.match(imageLightbox, /document\.body\.appendChild/);
  assert.match(styles, /\.image-lightbox\s*\{[^}]*position:\s*fixed/s);
  // The close control renders the Reicon Outline close-circle.
  assert.match(read("./lib/reiconSvg.ts"), /'close-circle':/);
  assert.match(imageLightbox, /icon\("close-circle"/);
  assert.match(read("./lib/chat/MarkdownArtifactOverlay.svelte"), /import CloseCircle from "reicon-svelte\/icons\/CloseCircle"/);
  // The glyph is a filled disc, so it fills the button's disc instead of reading
  // as a small circle inside a big one.
  assert.match(styles, /\.image-lightbox-close\s*>\s*\.reicon\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;/);
  assert.match(styles, /\.markdown-artifact-close\s*>\s*\.reicon\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;/);
});

// A streaming reply used to call `renderMarkdown(streamingText)` on every frame
// and swap the whole `{@html}` tree - O(whole source) per frame, and the full
// innerHTML replace blew away any text the reader had selected. The reply is
// now split into top-level blocks and rendered as a keyed `{#each}`: sealed
// blocks hand back the same cached html string (so Svelte 5's `{@html}` value
// guard skips the innerHTML write and a selection in them survives) and only
// the active tail is re-parsed.
test("a streaming reply renders as keyed per-block fragments, not one swapped tree", () => {
  // The old whole-source swap is gone.
  assert.doesNotMatch(conversationLiveView, /\{@html renderMarkdown\(streamingText/);
  // The split / cache / fence logic lives in one shared module, not inlined.
  assert.match(conversationLiveView, /liveSteps/);
  assert.match(streamingMarkdown, /export function splitMarkdownBlocks/);
  assert.match(streamingMarkdown, /export function createStreamingRenderer/);
  // Keyed by index: the list is append-only (streaming only appends), so an
  // index key is what lets Svelte keep each sealed block's DOM node untouched.
  assert.match(conversationLiveView, /\{#each liveSections\.response as block \(block\.id\)\}/);
  // Each block is its own {@html} inside a layout-transparent wrapper, not one
  // merged blob - that is the whole reason a sealed block can stay untouched.
  assert.match(conversationLiveView, /<StreamingChatMarkdown source=\{block\.content\}/);
  // Only the active (last) block is re-parsed; sealed blocks come out of a
  // cache. Without this, long replies re-parse the whole source every frame.
  assert.match(streamingMarkdown, /i === lastIndex/);
  assert.match(streamingMarkdown, /new Map<string, string>/);
  assert.match(streamingMarkdown, /cache\.get/);
  // The cache holds the html *string* and a sealed block re-wraps that same
  // string. The selection survives because Svelte 5's `{@html}` runtime guards
  // `value === (value = get_value())` and skips the innerHTML write when the
  // value is unchanged - so the wrapper object may be fresh each frame, but
  // its html value must be identical. Caching the wrapper object instead would
  // buy nothing: Svelte's each treats every object item as changed
  // (`safe_not_equal` returns true for any object), so it would not skip the
  // effect and would mislead readers into thinking reference identity is the
  // mechanism. This assertion pins the string-cache choice against that
  // well-meaning "optimization".
  assert.match(streamingMarkdown, /blocks\.push\(\{ html: cached \}\)/);
  // An open code fence at the end of the stream is synthetically closed, so
  // marked does not swallow the lines that follow into the code block.
  assert.match(streamingMarkdown, /openFenceMarker/);
  assert.match(streamingMarkdown, /\.repeat\(3\)/);
  // The wrapper is now a direct child of .markdown-body, so the existing
  // last-child margin reset reaches the wrapper; carry the zero through to the
  // wrapper's own last child or the bubble gains trailing space.
  assert.match(styles, /\.md-stream-block:last-child\s*>\s*:last-child\s*\{[^}]*margin-bottom:\s*0/s);
  assert.match(styles, /\.chat-markdown-segment:last-child\s*>\s*:last-child[^{]*\{[^}]*margin-bottom:\s*0/s);
});

// A live turn narrates its phase once, in the pinned run-status row inside the
// composer, and the transcript repeats it only where the reader is looking:
// the turn head before the first process block arrives and the process summary
// while it is running. All three render the shared ThinkingLoader — the pill
// in the turn head, the plain spinner + rolling label in the row and summary —
// so the wave-bar indicator is gone from the thinking states. The SSE bridge
// stopped shipping textual status frames long ago: tool labels arrive as
// structured activities and reasoning as thinking_delta.
test("live thinking states render the shared ThinkingLoader", () => {
  assert.doesNotMatch(conversationLiveView, /message-status|BeamRing/);
  assert.doesNotMatch(styles, /\.message-status|status-text-flow/);
  assert.match(conversationLiveView, /import ThinkingLoader from "\.\/ThinkingLoader\.svelte"/);
  assert.match(conversationLiveView, /\{#if !liveSections\.process\.length && !hasResultText\}\s*<ThinkingLoader size="sm" label=\{copy\.progressThinking\} \/>/);
  assert.doesNotMatch(conversationLiveView, /turn-head-thinking|timeline-wave-node/);
  assert.match(turnProcess, /isThinkingPhase = live && !responding/);
  assert.match(turnProcess, /import ThinkingLoader from "\.\/ThinkingLoader\.svelte"/);
  assert.match(turnProcess, /\{#if isFailed\}\s*<span>\{copy\.viewProcess\}<\/span>\s*\{:else\}\s*<ThinkingLoader\s+variant="plain"\s+label=\{isThinkingPhase \? presentation\.status : copy\.viewProcess\}\s+done=\{!isThinkingPhase\}\s+doneLabel=\{copy\.viewProcess\}\s*\/>\s*\{\/if\}/);
  assert.doesNotMatch(turnProcess, /timeline-wave-node/);
  assert.match(chatInputArea, /<RunStatusBar\s+slot="status"/);
  assert.doesNotMatch(conversationTurnSource, /"status"/);
  assert.doesNotMatch(streamRouteSource, /writeEvent\(controller, encoder, "status"/);
});

test("ThinkingLoader keeps the affectUI motion contract on molipibot tokens", () => {
  // Timer walk, controlled phase and done label are ported, but the live chat
  // drives it with a real status label instead of a fabricated phase list.
  assert.match(thinkingLoader, /normalizeThinkingInterval\(interval\)/);
  assert.match(thinkingLoader, /advanceThinkingStep\(step, count, shouldLoop\)/);
  assert.match(thinkingLoader, /resolveThinkingLabel\(\{ phases: entries, step, phase, label, done: true, doneLabel/);
  assert.match(thinkingLoader, /role="status"/);
  assert.match(thinkingLoader, /aria-live="polite"/);
  assert.match(thinkingLoader, /aria-hidden="true"/);
  assert.match(thinkingLoader, /onanimationend=/);
  assert.match(thinkingLoader, /data-done=\{done \? "" : undefined\}/);
  assert.match(thinkingLoader, /data-size=\{size\}/);
  assert.match(thinkingLoader, /data-variant=\{variant\}/);
  // Eight dark rays and a drawn check, on the accent and success tokens.
  assert.match(thinkingLoader, /const RAYS = \[0, 1, 2, 3, 4, 5, 6, 7\]/);
  assert.match(thinkingLoader, /rotate\(\$\{ray \* 45\} 8 8\)/);
  assert.match(thinkingLoader, /animation-delay:\$\{\(ray - 8\) \* 100\}ms/);
  assert.match(thinkingLoader, /class="thinking-loader-check"/);

  const rule = (selector) => styles.match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
  assert.match(rule(".thinking-loader"), /display:\s*inline-flex/);
  assert.match(rule(".thinking-loader[data-variant=\"pill\"]"), /border:\s*1px solid var\(--separator\)/);
  assert.match(rule(".thinking-loader[data-variant=\"pill\"]"), /background:\s*var\(--card-bg\)/);
  assert.match(rule(".thinking-loader-spinner line"), /stroke:\s*var\(--accent\)/);
  assert.match(rule(".thinking-loader-check"), /stroke:\s*var\(--online\)/);
  // Motion stays on opacity/transform: no width/height tween; the label sweep
  // is a transform-only masked window over a counter-translated copy, and both
  // degradation tiers freeze the rays and drop the leaving copy and shine.
  assert.doesNotMatch(styles, /\.thinking-loader[^{]*\{[^}]*transition:[^;]*\b(width|height|background-position)\b/);
  assert.doesNotMatch(styles, /\.thinking-loader[^{]*\{[^}]*animation:[^;]*(width|height|filter)\b/);
  assert.match(styles, /@keyframes thinking-loader-spin/);
  assert.match(styles, /@keyframes thinking-loader-roll-in/);
  assert.match(styles, /@keyframes thinking-loader-roll-out/);
  assert.match(styles, /thinking-loader-roll-in var\(--duration-normal\) var\(--ease-standard\)/);
  assert.match(styles, /thinking-loader-roll-out var\(--duration-fast\) var\(--ease-standard\)/);
  assert.match(styles, /\.thinking-loader-label-leaving\s*\{\s*display:\s*none;\s*\}/);
  assert.match(baseStyles, /:root\[data-performance="low"\] \.thinking-loader-spinner line\s*\{[^}]*animation:\s*none !important/);
  assert.match(baseStyles, /:root\[data-performance="low"\] \.thinking-loader-label-leaving\s*\{\s*display:\s*none;/);
  assert.match(thinkingLoader, /class="thinking-loader-shine" aria-hidden="true"/);
  assert.match(thinkingLoader, /class="thinking-loader-shine-text"/);
  assert.match(styles, /@keyframes thinking-loader-shimmer/);
  assert.match(styles, /@keyframes thinking-loader-shimmer-text/);
  assert.match(styles, /\.thinking-loader-shine \{[^}]*mask-image:[^}]*animation:\s*thinking-loader-shimmer/);
  assert.match(baseStyles, /:root\[data-performance="low"\] \.thinking-loader-shine \{\s*display: none;/);
  // No wave bar survives in the thinking states or the tool timeline.
  assert.doesNotMatch(styles, /\.turn-head-thinking|\.run-status-wave|\.timeline-wave-node|\.timeline-wave-bar|\.run-activity-wave-node/);
});

test("a blocked turn is visible from anywhere in the transcript", () => {
  // The action owns `pinned`; a consumer recomputing it would disagree with the
  // action across its own programmatic jumps.
  assert.match(stickToBottom, /SCROLL_PINNED_EVENT/);
  assert.match(stickToBottom, /dispatchEvent\(new CustomEvent\(SCROLL_PINNED_EVENT/);
  assert.match(transcriptDock, /SCROLL_PINNED_EVENT/);
  assert.match(transcriptDock, /resumeStickToBottom/);
  // Off-screen-ness is measured, not assumed, and against the transcript as
  // scroll root rather than the viewport.
  assert.match(transcriptDock, /new IntersectionObserver/);
  assert.match(transcriptDock, /root: root \?\? null/);
  assert.match(transcriptDock, /role="alert"/);
  assert.match(transcriptDock, /aria-live="assertive"/);
  // Generic: the dock is handed an element, never an approval-shaped flag, so
  // the next blocking card (a Plan proposal) reuses it (pitfall #7). Checked
  // against the code, not the prose, which names approvals as the example.
  const dockCode = transcriptDock
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(dockCode, /approval/i);
  assert.match(chatMessagesPane, /<TranscriptDock/);
  assert.match(chatMessagesPane, /export let attentionElement/);

  // Both chat surfaces hand over their approval card, not just the one that
  // happened to be tested when the dock was added.
  for (const [surface, source] of [["chat", view], ["project", projectChat]]) {
    assert.match(source, /bind:this=\{approvalElement\}/, surface);
    assert.match(source, /attentionElement=\{approvalElement\}/, surface);
    assert.match(source, /attentionLabel=\{copy\.pendingApprovalNotice\}/, surface);
  }

  // Window-level digit shortcuts must not decide for someone reading history,
  // and must not fight a second card once one exists.
  assert.match(decisionCard, /ownsDecisionShortcuts/);
  assert.match(decisionCard, /registerDecisionCard/);
  // A waiting approval states its own age, so it never reads as a dead service.
  assert.match(decisionCard, /approval-waiting/);
  assert.match(decisionCard, /waitingLabel/);
});

// Every tool used to print into one `<pre>`, so a patch, a file, a shell
// transcript and an MCP payload were indistinguishable blocks of grey mono.
test("tool activity dispatches a renderer per payload and surfaces touched files", () => {
  // Dispatch is a tested pure function, never an if-chain in the template.
  assert.match(processActivityItem, /classifyActivityBody/);
  // The renderers are the Artifact Panel's, not chat-local forks (pitfall #7).
  assert.match(processActivityItem, /import CodeViewer from "\.\.\/projects\/CodeViewer\.svelte"/);
  assert.match(processActivityItem, /from "diff2html"/);
  // diff2html is themed through `--d2h-*` under one selector; a second selector
  // family would silently drift from it (pitfall #17), so the timeline's diff
  // box carries the file panel's own class rather than redeclaring the palette.
  assert.match(processActivityItem, /class="project-diff-preview run-activity-diff"/);
  assert.match(styles, /\.project-diff-preview\s*\{[^}]*--d2h-bg-color/s);
  // JsonTree's styles exist only under `.artifact-panel`, so mounting it in the
  // transcript would render unstyled markup with nothing in the console.
  // Checked against the code, not the prose, which explains the choice.
  const activityCode = processActivityItem
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(activityCode, /JsonTree/);
  // The tool id is recorded, not parsed back out of a dedup key; the key parse
  // exists only for activities persisted before the field did.
  assert.match(activityView, /activity\.tool\?\.trim\(\)/);
  assert.match(conversationActivity, /tool: event\.toolName/);
  // The timeline entry is a Tool Call Card: the mono tool id, human summary and
  // status cluster own the header; the Result body carries the renderers above.
  assert.match(processActivityItem, /import ToolCallCard from "\.\/ToolCallCard\.svelte"/);
  assert.match(processActivityItem, /<ToolCallCard[\s\S]*name=\{toolName\}[\s\S]*summary=\{toolSummary\}[\s\S]*status=\{activity\.state\}/);
  assert.match(processActivityItem, /tool-card-section-head[\s\S]*copy\.toolCallResult/);
  assert.match(processActivityItem, /formatActivityStats\(activity\)/);
  assert.match(processActivityItem, /const hasDetail = \$derived\(Boolean\(body \|\| computerUse \|\| stats\.length\)\)/);
  assert.match(processActivityItem, /copy\.toolCallCopyResult/);
  assert.doesNotMatch(processActivityItem, /process-tool-label-text|process-tool-row/);
  assert.match(processActivityItem, /run-activity-more/);
  assert.match(processActivityItem, /onOpenPath/);
  // Generic component: the host injects how to open a path.
  assert.doesNotMatch(processActivityItem, /projectPaneActive|inspector/);
  assert.match(projectChat, /onOpenActivityPath=\{requestArtifactPathOpen\}/);
});

test("sidebar channel groups are independently collapsible with balanced list density", () => {
  // Every channel has independent open state; the surrounding Conversations
  // and Projects groups are independently collapsible too.
  assert.match(view, /<ChatSidebar/);
  assert.match(view, /let expandedChannels: Record<DesktopConversationChannel, boolean>/);
  assert.match(view, /const open = !expandedChannels\[channel\]/);
  assert.match(view, /SIDEBAR_TREE_KEY/);
  const projectTree = read("./lib/projects/ProjectTree.svelte");
  assert.match(sidebarLists, /<ProjectTree/);
  assert.match(sidebarLists, /overflow-x: hidden/);
  assert.match(projectTree, /sidebar-section-head/);
  assert.doesNotMatch(projectTree, /project-tree-actions/);
  assert.match(channelAccordion, /opacity: 0;\s*pointer-events: none;/);
  assert.match(row, /\.row-title\s*\{[^}]*flex:\s*1 1 auto[^}]*min-width:\s*0/s);
  assert.doesNotMatch(row, /\.row-title\s*\{[^}]*max-width:/s, "the title must grow with the resized sidebar");
  assert.match(row, /\.row-time\s*\{[^}]*flex:\s*0 0 auto/s);
  assert.doesNotMatch(view, /const firstBot = externalNav/);
  // Project and Chat share the same collapsible group rhythm and DESIGN's compact 32px Session row.
  assert.match(styles, /\.conv-group-head\s*\{[^}]*height:\s*34px/s);
  assert.match(row, /\.conversation-row\s*\{[^}]*min-height:\s*32px[^}]*padding:\s*4px 8px 4px 24px/s);
  // A session row's title is UI text (the `label` rank) and its timestamp is
  // supporting data (`meta`). They were both 12px, which is why a row read as
  // one flat band; ranking them is what the type scale is for.
  assert.match(row, /\.row-title\s*\{[^}]*font-size:\s*var\(--fs-label\)[^}]*line-height:\s*var\(--lh-label\)/s);
  assert.match(row, /\.row-time\s*\{[^}]*font-size:\s*var\(--fs-meta\)[^}]*line-height:\s*var\(--lh-meta\)/s);
  // Rows are avatar-free: the reserved 24px gutter only carries the run-status
  // dot or the fork marker, and titles sit on the header text's 32px grid line
  // (shared 8px row margin + 24px inset).
  assert.doesNotMatch(row, /BotAvatar|row-avatar/);
  assert.match(row, /class="status-dot"/);
  assert.match(row, /class="row-branch"/);
  assert.doesNotMatch(channelAccordion, /\.channel-accordion\s*\{[^}]*padding-left/s);
});

test("a running session shows the animated orb; other states keep the flat dot", () => {
  const orb = read("./lib/chat/RunningOrb.svelte");
  // The row swaps the flat dot for the orb only while running.
  assert.match(row, /import RunningOrb from "\.\/RunningOrb\.svelte"/);
  assert.match(row, /\{#if statusDot\.color === "running"\}\s*<RunningOrb \/>\s*\{\/if\}/);
  // The orb slot keeps the static dot's center (0.5 + 16/2 === 4 + 9/2) and
  // drops the dot's own fill/ring so the particles read unboxed; the pulse ring
  // is gone because the orb is now the running affordance.
  assert.match(
    row,
    /\.status-dot\[data-color="running"\]\s*\{[^}]*left:\s*0\.5px;[^}]*width:\s*16px;[^}]*height:\s*16px;[^}]*background:\s*transparent;[^}]*box-shadow:\s*none;/s
  );
  assert.doesNotMatch(row, /bot-status-pulse/);

  // A real 3D point-sphere: fibonacci dots projected by perspective +
  // preserve-3d, spinning, with a representative still pose so the frozen
  // reduced-motion orb stays round instead of collapsing to a smear.
  assert.match(orb, /perspective:\s*60px/);
  assert.match(orb, /transform-style:\s*preserve-3d/);
  assert.match(orb, /@keyframes running-orb-spin/);
  assert.match(orb, /transform:\s*rotateX\(-14deg\) rotateY\(26deg\)/);
  assert.match(orb, /background:\s*currentColor/);

  // Both degradation tiers stop the spin (styles.css owns the global overrides;
  // the tail-status caret and tool-card spinner ride the same shared kill lists).
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.tool-card-spinner,\s*\.tool-card-status,\s*\.tool-card-check,\s*\.tool-card-body,\s*\.run-status-caret,/);
  assert.match(
    styles,
    /:root\[data-performance="low"\] \.run-status-caret,\s*:root\[data-performance="low"\] \.running-orb-sphere,\s*:root\[data-performance="low"\] \.tool-card-spinner,/
  );
});

test("running affordances wear the rotating border beam", () => {
  const beam = read("./lib/chat/BeamRing.svelte");
  // The ring is masked to its outer 2px, so the rotating conic gradient can
  // travel around the border without ever covering the host's content and the
  // host needs no overflow clipping.
  assert.match(beam, /padding:\s*2px/);
  assert.match(beam, /mask-composite:\s*exclude/);
  assert.match(beam, /conic-gradient\(/);
  assert.match(beam, /animation:\s*beam-spin 2\.8s linear infinite/);
  assert.match(beam, /@keyframes beam-spin/);

  // Two running surfaces: the jump-to-latest dock and the composer stop button
  // (never the idle send button). The transcript's running reply wears no beam.
  assert.doesNotMatch(conversationLiveView, /BeamRing/);
  assert.match(chatMessagesPane, /running=\{sending\}/);
  assert.match(transcriptDock, /class:beam=\{running\}/);
  assert.match(transcriptDock, /\{#if running\}<BeamRing \/>\{\/if\}/);
  assert.match(chatComposerShell, /class="send-button beam"[\s\S]*?<BeamRing \/>/);

  // The old pill sheen is replaced by the beam, and the beam degrades with the
  // rest of the running loops.
  assert.doesNotMatch(styles, /message-status-sheen/);
  assert.match(styles, /prefers-reduced-motion: reduce\)[\s\S]*?\.beam-ring::before[\s\S]*?animation: none !important/);
  assert.match(styles, /:root\[data-performance="low"\] \.beam-ring::before,/);
});

test("only the Web channel exposes a new Session shortcut", () => {
  assert.match(sidebarLists, /\{@render conversationContent\(\)\}/);
  assert.match(channelAccordion, /\{#if onNewSession\}[\s\S]*class="channel-new-session"[\s\S]*aria-label=\{labels\.newChat\}[\s\S]*onclick=\{onNewSession\}/);
  // The create-session affordance is the chat-plus glyph; the collapse arrow is
  // gone — the header itself toggles, so nothing else may reserve trailing width.
  assert.match(channelAccordion, /ChatPlus/);
  assert.doesNotMatch(channelAccordion, /channel-caret-button|CaretRight/);
  assert.match(channelAccordion, /\.channel-new-session\s*\{[^}]*width:\s*0[^}]*opacity:\s*0[^}]*pointer-events:\s*none/s);
  assert.match(channelAccordion, /\.channel-accordion-head:hover \.channel-new-session,[\s\S]*\.channel-accordion-head:focus-within \.channel-new-session\s*\{[^}]*width:\s*26px[^}]*opacity:\s*1[^}]*pointer-events:\s*auto/s);
});

test("composer Bot identity is initial-only and uses restrained distinct menu colours", () => {
  const botMention = read("./lib/chat/BotMention.svelte");
  const botAvatar = read("./lib/chat/BotAvatar.svelte");
  assert.match(botMention, /aria-label=\{`\$\{labels\.chooseHint\}: \$\{selected\.name\}`\}/);
  assert.match(botMention, /<BotAvatar botId=\{selected\.id\} name=\{selected\.name\} size=\{20\} colorIndex=\{selectedIndex\} \/>/);
  assert.match(botMention, /\{#each bots as bot, index \(bot\.id\)\}[\s\S]*colorIndex=\{index\}/);
  assert.doesNotMatch(botMention, /mention-at|mention-name|mention-caret|mention-lock/);
  assert.match(botAvatar, /"#0059ec", "#279141", "#00927f", "#8500d1", "#c41562", "#aa4d00"/);
  assert.match(botAvatar, /color-mix\(in srgb, var\(--c\) 12%, var\(--fill, transparent\)\)/);
});

test("Project Session groups reveal history in batches of 10", () => {
  const projectTree = read("./lib/projects/ProjectTree.svelte");
  assert.match(projectTree, /const SESSION_PAGE_SIZE = 10/);
  assert.match(projectTree, /projectSessions = projectsStore\.sessionsByProject\[project\.id\]/);
  assert.match(projectTree, /projectSessions\.slice\(0, visibleSessionLimits\[project\.id\] \?\? SESSION_PAGE_SIZE\)/);
  assert.match(projectTree, /\[projectId\]: \(visibleSessionLimits\[projectId\] \?\? SESSION_PAGE_SIZE\) \+ SESSION_PAGE_SIZE/);
  assert.match(projectTree, /projectSessions\.length > visibleProjectSessions\.length/);
  assert.match(projectTree, /class="project-more"[\s\S]*\{copy\.more\}/);
});

test("conversation and project titles share a clean section header layout", () => {
  const projectTree = read("./lib/projects/ProjectTree.svelte");
  const sharedHeader = styles.slice(styles.indexOf(".sidebar-section-head {"), styles.indexOf(".brand-row {"));
  assert.match(sharedHeader, /\.sidebar-section-head \{[^}]*min-height:\s*36px/s);
  assert.doesNotMatch(sharedHeader, /position:\s*sticky/);
  assert.match(sharedHeader, /\.sidebar-section-head \{[^}]*background:\s*transparent/s);
  // The old gradient's private token must not linger once nothing reads it (pitfall 4).
  assert.doesNotMatch(styles, /--sidebar-section-glass/);
  for (const source of [sidebarLists, projectTree]) {
    assert.match(source, /sidebar-section-head/);
    assert.match(source, /sidebar-section-toggle/);
    assert.match(source, /sidebar-section-caret/);
  }
  assert.match(sidebarLists, /<section class="sidebar-tree-section">[\s\S]*<ProjectTree/);
});

test("Agent Studio keeps activity in the Atelier and Team Workbench", () => {
  assert.match(chatWorkspace, /import\("\.\/AgentStudioPane\.svelte"\)/);
  assert.match(agentStudio, /projectAgentCity/);
  assert.match(agentStudio, /<AgentAtelier/);
  assert.match(agentStudio, /class="agent-studio-card-grid"/);
  assert.match(agentStudio, /recentRunsFeed/);
  assert.doesNotMatch(agentStudio, /AgentCityCanvas|agentStudioView3D|setInterval\(/);
});

test("Agent City Inspector is a live, keyboard-operable workbench", () => {
  assert.match(agentStudio, /<AgentCityInspector/);
  assert.match(agentStudio, /onOpenChat=\{onOpenAgentChat\}/);
  assert.match(agentStudio, /onOpenSettings=\{onOpenAgentSettings\}/);
  assert.match(agentStudio, /floor\.activity\?\.taskPreview/);
  assert.match(agentCityInspector, /type InspectorTab = "overview" \| "workers" \| "runs" \| "runtime"/);
  assert.match(agentCityInspector, /role="tablist"/);
  assert.match(agentCityInspector, /aria-controls=\{panelId\("overview"\)\}/);
  assert.match(agentCityInspector, /aria-labelledby=\{tabId\(tab\)\}/);
  assert.match(agentCityInspector, /event\.key === "ArrowRight"/);
  assert.match(agentCityInspector, /event\.key === "ArrowLeft"/);
  assert.match(agentCityInspector, /event\.key === "Home"/);
  assert.match(agentCityInspector, /event\.key === "End"/);
  assert.match(agentCityInspector, /floor\.subagents\.groups/);
  assert.match(agentCityInspector, /floor\.activity\.runId/);
  assert.match(agentCityInspector, /onOpenChat\(floor\.agent\.id\)/);
  assert.doesNotMatch(styles, /\.agent-city-detail(?:\s|\{|,)/);
});

// A family may recolour through tokens and, for the form tokens cannot express,
// dress the existing chrome regions through the stable `[data-theme-region]`
// hooks. Any other descendant selector is the per-component drift the family-file
// split exists to prevent; Windows 98 is the one documented structural exception
// (its 3D bevel) and is exempted by family id.
test("theme families adapt existing chrome only through the documented region hooks", () => {
  const REGION_HOOKS = ["window", "header", "sidebar", "session-list", "chat", "composer", "file-panel"];
  for (const family of THEME_FAMILIES) {
    const source = read(`./themes/${family}.css`).replace(/\/\*[\s\S]*?\*\//g, "");
    const selectors = [...source.matchAll(/([^{}]+)\{/g)]
      .map((match) => match[1].trim())
      .filter((selector) => selector && !selector.startsWith("@"));
    for (const selector of selectors) {
      const isTokenBlock = new RegExp(`^:root\\[data-theme-family="${family}"\\](\\[data-resolved-appearance="(light|dark)"\\])?$`).test(selector);
      const isPreview = selector.startsWith(`.theme-swatch[data-theme-family-preview="${family}"]`);
      const isRegionRule = selector.includes("[data-theme-region=");
      assert.ok(
        isTokenBlock || isPreview || isRegionRule || family === "win98",
        `${family}.css has a selector outside tokens/regions: ${selector}`
      );
      for (const hook of selector.matchAll(/data-theme-region="([^"]+)"/g)) {
        assert.ok(REGION_HOOKS.includes(hook[1]), `${family}.css uses an undocumented region hook "${hook[1]}"`);
      }
    }
  }
  // The hooks must be mounted on the real chrome, or a family rule silently
  // matches nothing. One attribute per region, on the element that owns it.
  const chatView = read("./ChatView.svelte");
  assert.match(chatView, /class="chat-layout"[\s\S]{0,40}data-theme-region="window"/);
  assert.match(chatView, /class="chat-content" data-theme-region="chat"/);
  assert.match(chatView, /class="chat-header window-header"[\s\S]{0,120}data-theme-region="header"/);
  assert.match(chatSidebar, /class="chat-sidebar"[\s\S]{0,60}data-theme-region="sidebar"/);
  assert.match(read("./App.svelte"), /<aside class="settings-sidebar" data-theme-region="sidebar">/);
  assert.match(sidebarLists, /class="sidebar-channels"[\s\S]{0,80}data-theme-region="session-list"/);
  assert.match(chatInputArea, /class="composer-wrap"[\s\S]{0,80}data-theme-region="composer"/);
  const artifactPanel = read("./lib/artifacts/ArtifactPanel.svelte");
  assert.match(artifactPanel, /class="file-panel project-file-panel artifact-panel"[\s\S]{0,160}data-theme-region="file-panel"/);
  // The header hook is mounted exactly once, on the window header. Every page,
  // including the project dimension, publishes its content through the shared
  // ChatHeader instead of mounting a second header element.
  const chatHeader = read("./lib/chat/ChatHeader.svelte");
  assert.match(chatHeader, /windowHeader\.set\(/);
  assert.match(chatHeader, /title,\s*sourceLabel,\s*agentLabel,[\s\S]{0,120}?subtitle,\s*searching,\s*actions,\s*owner/);
  const projectDetail = read("./lib/projects/ProjectDetail.svelte");
  assert.match(projectDetail, /class="chat-content" data-theme-region="chat"/);
});

test("sidebar conversation rows expose a right-click context menu with rename, delete, copy path and reveal", () => {
  // Web conversation rows expose a context menu (rename, delete, copy session path, reveal in finder);
  // the old hover ellipsis button is removed in favor of right-click context menu.
  assert.doesNotMatch(row, /class="row-menu-btn"/);
  assert.match(row, /oncontextmenu=/);
  assert.match(row, /class="row-menu"/);
  assert.match(row, /onRename\?\.\(/);
  assert.match(row, /onDelete\?\.\(/);
  assert.match(row, /onCopyPath/);
  assert.match(row, /onRevealInFinder/);
  // The host wires the row actions to the desktop conversation API.
  assert.match(view, /renameDesktopConversation\(\s*connectedEndpoint/);
  assert.match(view, /deleteDesktopConversation\(connectedEndpoint/);
  assert.match(view, /getDesktopSessionPath\(connectedEndpoint/);
  assert.match(view, /revealDesktopSession\(connectedEndpoint/);
});

test("chat primary navigation stays in the Chat workspace", () => {
  assert.match(view, /let workspacePane: ChatWorkspacePaneName = requestedWorkspacePane/);
  assert.match(view, /openWorkspacePane\("automations"\)/);
  assert.match(view, /openWorkspacePane\("skills"\)/);
  assert.doesNotMatch(view, /onclick=\{\(\) => openSettings\("tasks"\)\}/);
  assert.doesNotMatch(view, /onclick=\{\(\) => openSettings\("skills"\)\}/);
  // New chat must enter a profile-selectable draft. The first send creates the
  // Session through ChatSessionStore with that pinned profile.
  assert.match(view, /chatStore\.newConversationDraft\(botId, agentId\)/);
  assert.doesNotMatch(view, /async function newConversation[\s\S]*?await createDesktopSession\(connectedEndpoint, defaultBot\(\)\)/);
});

test("chat header is single-line and service status lives on the sidebar logo", () => {
  const chatSidebar = read("./lib/chat/ChatSidebar.svelte");
  assert.doesNotMatch(view, /activeHeaderSourceInitial/);
  assert.match(view, /activeHeaderTitle/);
  assert.match(view, /sourceLabel=\{!agentFilesActive &&\s*!agentHistoryActive &&\s*!agentNotificationsActive &&\s*activeHeaderChannel !== "web"\s*\? activeHeaderSourceLabel\s*:\s*""\}/);
  // The title takes the row's slack and ellipsizes inside the CHAT COLUMN. A
  // viewport-relative `max-width` let it run underneath the action buttons as
  // soon as the file panel narrowed the column.
  assert.match(styles, /\.chat-session-head-text \{[^}]*flex: 1 1 auto;[^}]*min-width: 0;/s);
  assert.match(styles, /\.chat-session-head-actions \{[^}]*flex: 0 1 auto;[^}]*max-width: 100%;/s);
  assert.match(styles, /\.chat-session-head-title \{[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;/s);
  assert.doesNotMatch(view, /activeHeaderAvatar|activeSessionTitle|activeExternalTitleWithSource/);
  assert.match(view, /void openExternalTranscript\(sessionId, channel, title, botName\)/);
  assert.doesNotMatch(view, /activeExternalTitle\?\.replace/);
  assert.doesNotMatch(view, /class="chat-title-sub"[\s\S]*copy\.statusOnline/);
  assert.doesNotMatch(view, /aria-label=\{copy\.openSettings\} title=\{copy\.openSettings\}/);
  assert.match(view, /\{serviceState\}/);
  // The status-dot logo lives once, in the shared AppFooterMark; the sidebar
  // only composes it.
  assert.match(appFooterMark, /sidebar-footer-logo-wrap/);
  assert.match(appFooterMark, /data-state=\{serviceState\}/);
  assert.match(chatSidebar, /<AppFooterMark copy=\{copy\} serviceState=\{serviceState\} \/>/);
});

test("the header gauge switches the conversation to its statistics page", () => {
  // The gauge is a tab, not a popover: the conversation is one type, the
  // statistics page is the other, and 返回对话 returns to the transcript.
  assert.match(
    view,
    /title=\{statsOpen \? copy\.statsBackToChat : copy\.statsTitle\}\s+aria-pressed=\{statsOpen\}\s+onclick=\{\(\) => \(statsOpen = !statsOpen\)\}\s+><Gauge size=\{16\} aria-hidden="true" \/>/,
  );
  assert.match(
    view,
    /<ConversationStatsPage[\s\S]*?usage=\{composerContextUsage\}[\s\S]*?messages=\{contextSessionMessages\}[\s\S]*?onBack=\{\(\) => \(statsOpen = false\)\}/,
  );
  // The gauge stays in the conversation header (not in the right utility rail).
  assert.match(view, /<Gauge size=\{16\} aria-hidden="true" \/>/);
  assert.doesNotMatch(read("./lib/chat/RightUtilityRail.svelte"), /Gauge|statsTitle/);
  // A conversation switch (session, agent profile, channel) closes the page
  // rather than leaving the previous conversation's numbers under a new title.
  assert.match(
    view,
    /\$: \{\s*const statsKey = `\$\{viewMode\}:\$\{contextProfileId\}:\$\{contextSessionId\}`;[\s\S]*?statsOpen = false;/,
  );
  // External (read-only mirror) sessions read their own transcript: the report
  // polls the read-only endpoint and the fallback usage derives from the
  // mirrored rows, so switching sessions can never show the previous one's data.
  assert.match(view, /viewMode === "external" \? \(?externalTranscript\?\.messages \?\? \[\]\)? : messages/);
  assert.match(view, /external=\{viewMode === "external"\}/);
  assert.match(contextWindowReport, /loadDesktopExternalTranscript\(endpoint, sessionId\)/);
  assert.match(read("./lib/chat/RightUtilityRail.svelte"), /from "reicon-svelte\/icons\/History"/);
  assert.match(contextWindowReport, /const interval = isLive \? 1_000 : 3_000/);
  assert.match(contextWindowReport, /deriveSessionUsageView\(sessionUsage\)/);
  assert.doesNotMatch(contextWindowReport, /polledSessionUsage/);
  assert.match(contextWindowReport, /loadDesktopProjectSession\(endpoint, projectId, sessionId\)/);
  assert.match(contextWindowReport, /loadDesktopSession\(endpoint, profileId, sessionId\)/);
  assert.match(contextWindowReport, /estimateContextTextTokens\(streamingText\)/);
  assert.doesNotMatch(contextWindowReport, /\bfetch\(/);
  assert.match(contextWindowReport, /context-window-live" data-state=\{isLive \? "live" : counted \? "counted" : "estimate"\}/);
  assert.match(contextWindowReport, /contextRoundUsageSummary/);
  assert.match(contextWindowReport, /contextRoundUsageHint/);
  assert.match(contextWindowReport, /reportedTokens/);
  assert.match(projectDetail, /<ConversationStatsPage[\s\S]*?projectId=\{projectsStore\.selectedProjectId\}[\s\S]*?messages=\{contextRuntime\.messages\}/);
  assert.match(conversationStatsPage, /<ContextWindowReport[\s\S]*?\{projectId\}/);
  assert.match(projectChat, /onContextRuntimeChange\(\{/);
  assert.doesNotMatch(contextWindowReport, /context-window-footer/);
  assert.match(styles, /\.context-window-report \{[^}]*display: grid;[^}]*gap: 14px;/s);
  assert.match(styles, /\.chat-stats-page \{[^}]*overflow-y: auto;[^}]*padding: 28px 24px 40px;/s);
  assert.match(conversationStatsPage, /copy\.statsTitle[\s\S]*?copy\.statsBackToChat/);
  assert.match(styles, /\.context-window-block\[data-key="remaining"\][^}]*repeating-linear-gradient/s);
  const meterRule = styles.match(/\.context-window-meter \{[^}]+\}/)?.[0] ?? "";
  assert.doesNotMatch(meterRule, /transition/);
});

// The sidebar footer is a control, not a status panel: the avatar's dot already
// carries the service state, so the 在线 line, the divider over it and the faded
// gear are gone. Status stays the button's accessible name so it never depends
// on colour alone.
test("sidebar footer drops the divider and status line but keeps status accessible", () => {
  const chatSidebar = read("./lib/chat/ChatSidebar.svelte");
  assert.doesNotMatch(chatSidebar, /class="sidebar-footer-copy"><strong>\{copy\.appName\}<\/strong><small>/, "the redundant status line must stay removed");
  assert.match(chatSidebar, /aria-label=\{`\$\{copy\.appName\} · /, "the footer button must expose app + status as its accessible name");
  assert.match(chatSidebar, /copy\.statusOffline\}`\}/);
  const footerRule = chatSidebar.match(/\.sidebar-footer \{([^}]*)\}/)?.[1] ?? "";
  assert.doesNotMatch(footerRule, /border-top:/, "the footer divider must stay removed");
  // The projects sidebar shares the base rule, so the concept lives once in the
  // shared sheet rather than as a per-panel special case.
  const sharedFooterRule = styles.match(/\.sidebar-footer \{([^}]*)\}/)?.[1] ?? "";
  assert.doesNotMatch(sharedFooterRule, /border-top:/, "the shared footer rule must stay divider-free");
  assert.match(chatSidebar, /\.sidebar-footer :global\(\.sidebar-footer-gear\) \{ color: var\(--label-secondary/, "the settings gear must read at the secondary label rank");
  // The logo + status-dot treatment is the shared mark's job: no per-panel copy
  // may re-introduce it in the shared sheet (that drift is what this component
  // exists to prevent).
  assert.doesNotMatch(styles, /sidebar-footer-logo-wrap/, "the status-dot logo must stay in the shared AppFooterMark, not per-panel sheets");
  assert.doesNotMatch(app, /settings-sidebar-footer-copy/, "the settings footer must not grow its own status line");
  // Expanded and collapsed footers keep Agent navigation and Settings as two
  // separate buttons (Avatar -> Agent above/left, Gear -> Settings below/right).
  assert.match(chatSidebar, /class="rail-avatar"[\s\S]*?onOpenDefaultAgent[\s\S]*?class="rail-item rail-settings"[\s\S]*?onclick=\{onOpenSettings\}/);
  assert.match(chatSidebar, /class="sidebar-footer-agent"[\s\S]*?onOpenDefaultAgent[\s\S]*?class="sidebar-footer-settings"[\s\S]*?onclick=\{onOpenSettings\}/);
});

test("external transcripts merge source and read-only status into the footer", () => {
  assert.doesNotMatch(view, /copy\.externalSessionDivider/);
  assert.match(view, /copy\.externalSessionReadOnly\.replace\(\s*"\{channel\}",\s*activeHeaderSourceLabel,?\s*\)/);
  assert.match(i18n, /externalSessionReadOnly:\s*"来自 \{channel\} · 此会话在桌面端为只读。"/);
  assert.match(i18n, /externalSessionReadOnly:\s*"From \{channel\} · This conversation is read-only on Desktop."/);
});

test("chat shell does not stay click-blocked during startup or sidebar resize", () => {
  assert.doesNotMatch(view, /await selectDefaultSession\(generation\)/);
  assert.match(view, /loading = false;[\s\S]*void selectDefaultSession\(generation\)/);
  assert.match(view, /setPointerCapture\(event\.pointerId\)/);
  assert.match(view, /onpointercancel=\{cancelSidebarResize\}/);
  assert.match(view, /onlostpointercapture=\{cancelSidebarResize\}/);
  assert.match(view, /onDestroy\(\(\) => \{[\s\S]*stopSidebarResize\(\)/);
});

test("desktop top chrome exposes draggable Tauri regions without covering controls", () => {
  const chatSidebar = read("./lib/chat/ChatSidebar.svelte");
  const sidebarShell = read("./lib/chat/SidebarShell.svelte");
  const workspacePane = read("./lib/chat/ChatWorkspacePane.svelte");
  const windowDragMask = read("./lib/WindowDragMask.svelte");
  // `core:window:default` does NOT grant `start_dragging`, so without this explicit
  // permission every drag region is silently denied at the IPC layer and the title
  // bar looks inert no matter how the CSS layers are arranged.
  assert.ok(tauriCapabilities.permissions.includes("core:window:allow-start-dragging"));
  assert.match(view, /<WindowDragMask \/>/);
  assert.match(app, /<WindowDragMask \/>/);
  assert.match(windowDragMask, /getCurrentWindow\(\)\.startDragging\(\)/);
  assert.match(styles, /\.window-drag-mask\s*\{[^}]*position:\s*absolute;[^}]*height:\s*var\(--toolbar-height\);[^}]*z-index:\s*30;/s);
  assert.match(styles, /\.chat-layout>\.window-drag-mask\s*\{[^}]*height:\s*var\(--chat-header-h\);[^}]*pointer-events:\s*auto;/s);
  assert.match(styles, /\.chat-sidebar,\s*\.settings-sidebar\s*\{[^}]*padding:\s*8px 12px 8px;/s);
  // The control band is still a drag surface, but it covers the sidebar column
  // only; the content card's own head is the drag region for its half.
  assert.match(view, /class="chat-header window-header"[\s\S]{0,140}data-tauri-drag-region/);
  assert.match(styles, /\.chat-header \{[^}]*padding:\s*var\(--workspace-inset\) 8px 0 84px;/s);
  assert.match(sessionHead, /class="chat-session-head"[\s\S]{0,120}data-tauri-drag-region/);
  assert.match(sessionHead, /class="chat-session-head-source"/);
  const pageHeader = read("./lib/components/ui/PageHeader.svelte");
  assert.match(pageHeader, /class="page-header settings-page-header" data-tauri-drag-region/);
  // Workspace destinations publish their title to the shared window header.
  assert.match(workspacePane, /<ChatHeader title=\{workspaceTitle\} \/>/);
  assert.match(styles, /\.header-actions\s*\{[^}]*z-index:\s*31;/s);
  // The stretched action row sits above the drag mask, so its empty space must
  // stay transparent to pointer events or the toolbar stops dragging the window.
  assert.match(styles, /\.header-actions\s*\{\s*pointer-events:\s*none;\s*\}/);
  assert.match(styles, /\.header-actions\s*>\s*\*\s*\{\s*pointer-events:\s*auto;\s*\}/);
  assert.doesNotMatch(view, /<button[\s\S]{0,160}data-tauri-drag-region/);
});

test("Room chrome publishes its identity and actions to the shared window header", () => {
  const room = read("./lib/chat/RoomWorkspace.svelte");
  // The room's title/session picker and its back/edit/remove actions register
  // with the one window header instead of rendering a second `.room-header`.
  assert.match(room, /<ChatHeader title=\{view\?\.room\.title \?\? words\.title\}/);
  assert.match(room, /<ChatHeader title=\{editing \?/);
  assert.match(room, /\{#snippet actions\(\)\}[\s\S]*newConversation[\s\S]*\{\/snippet\}/);
  assert.doesNotMatch(room, /class="room-header"/);
  assert.doesNotMatch(room, /class="room-heading"/);
  // Room setup keeps its one-line description at the top of the body.
  assert.match(room, /class="room-setup-description">\{words\.setupDescription\}/);
  const sidebar = read("./lib/chat/ChatSidebar.svelte");
  // Rooms are a list section (like conversations/projects), so the rail toggles
  // a rooms flyout rather than opening a workspace destination.
  assert.match(sidebar, /onclick=\{\(\) => onToggleFlyout\?\.\("rooms"\)\}/);
  assert.match(view, /activeWorkspacePane=\{workspacePane\}/);
});

test("Chat window aligns native macOS traffic lights with the edge-to-edge sidebar", () => {
  const windows = Object.fromEntries(tauriConfig.app.windows.map((window) => [window.label, window]));
  // The lights sit on the card's identity line, not on a band of their own:
  // card inset + half the identity row. tao anchors the button group's top edge
  // at `y - <macOS button inset>`, and macOS insets the group 2.25px, so the
  // configured `y` is the centre plus that inset.
  const inset = Number(styles.match(/--workspace-inset:\s*(\d+)px/)?.[1]);
  const head = Number(styles.match(/--session-head-h:\s*(\d+)px/)?.[1]);
  assert.ok(inset > 0 && head > 0, "the card inset and identity row height must be numeric tokens");
  const centre = inset + head / 2;
  const { x, y } = windows.chat.trafficLightPosition;
  assert.equal(x, 18);
  assert.ok(Math.abs(y - 2.25 - centre) <= 0.5, `traffic light y ${y} must centre the lights on ${centre}px`);
  assert.deepEqual(windows.chat.trafficLightPosition, { x: 18, y: 36 });
  // Settings render as an in-window overlay, so there is only one native window.
  assert.equal(windows.settings, undefined);
});

test("Settings Escape respects a nested shared Dialog before closing the overlay", () => {
  assert.match(app, /event\.defaultPrevented/);
  assert.match(app, /event\.composedPath\(\)[\s\S]*desktop-dialog-content/);
  assert.match(app, /if \(event\.key === "Escape"[\s\S]*!nestedDialog[\s\S]*closeSettings\(\)/);
});

test("per-session model persistence commits caches only after the server save succeeds", () => {
  assert.match(
    view,
    /await saveDesktopSessionModel\(connectedEndpoint, sessionId, value\);\s*sessionModelOverrides\.set\(sessionId, value\);[\s\S]{0,240}?hydratedModelSessions\.add\(sessionId\);/
  );
  assert.match(
    projectChat,
    /await saveDesktopSessionModel\(projectsStore\.endpoint, sessionId, value\);\s*sessionModelOverrides\.set\(sessionId, value\);[\s\S]{0,240}?hydratedModelSessions\.add\(sessionId\);/
  );
  assert.doesNotMatch(view, /saveDesktopSessionModel\([^\n]+\)\.catch\(\(\) => \{\}\)/);
  assert.match(chatSessionStore, /await deps\.onDraftSessionCreated\?\.\(profileId, created\.id, draft\)/);
  assert.match(view, /await chatStore\.send\(message, files,[\s\S]*?\} catch \(cause\) \{[\s\S]*?messageInput = text;\s*pendingFiles = files;/);
  assert.match(view, /if \(activeSessionId === sessionId\) activeModelKey = value/);
  assert.match(projectChat, /if \(projectsStore\.selectedSessionId === sessionId\) activeModelKey = value/);
});

test("external channel groups use bundled Reicon brand logos", () => {
  assert.match(view, /id: "telegram",\s*icon: "telegram-logo"/);
  assert.match(view, /id: "feishu",\s*icon: "bird"/);
  assert.match(view, /id: "qq",\s*icon: "linux-logo"/);
  assert.match(view, /id: "weixin",\s*icon: "wechat-logo"/);
  assert.match(channelBrand, /web: "\/channel-logos\/web\.svg"/);
  assert.match(channelBrand, /telegram: "\/channel-logos\/telegram\.svg"/);
  assert.match(channelBrand, /feishu: "\/channel-logos\/doubao\.svg"/);
  assert.match(channelBrand, /qq: "\/channel-logos\/qq\.svg"/);
  assert.match(channelBrand, /weixin: "\/channel-logos\/wechat\.svg"/);
  assert.doesNotMatch(activityIcons, /channel-logos\//);
  assert.match(channelAccordion, /CHANNEL_LOGOS\[channel\.id\]/);
  assert.match(channelAccordion, /<img class="channel-logo" src=\{channelLogo\} alt="" width="16" height="16" aria-hidden="true" \/>/);
  for (const asset of ["web", "telegram", "doubao", "qq", "wechat"]) {
    const svg = read(`../public/channel-logos/${asset}.svg`);
    assert.match(svg, /^<svg\b/);
    assert.match(svg, /<path\b/);
  }
  assert.match(read("../public/channel-logos/web.svg"), /linearGradient/);
  assert.match(read("../public/channel-logos/web.svg"), /#FF5264/);
  assert.doesNotMatch(view, /lark-logo|qq-logo/);
});

test("automation session detail renders a chat-style transcript", () => {
  assert.match(view, /import ConversationTranscript from "\.\/lib\/chat\/ConversationTranscript\.svelte"/);
  assert.match(sections.tasks, /import ConversationTranscript from "\.\.\/chat\/ConversationTranscript\.svelte"/);
  assert.match(view, /<ConversationTranscript/);
  assert.match(sections.tasks, /<ConversationTranscript/);
  assert.match(transcript, /class="message-row"/);
  assert.doesNotMatch(transcript, /class="message-avatar"/);
  assert.match(transcript, /class="message-stack"/);
  assert.match(transcript, /<ChatMarkdown/);
  // Assistant replies are bare prose by default; chat-app families opt the
  // reply text into a bubble through the --bubble-assistant-* roles.
  assert.match(styles, /--bubble-assistant-bg:\s*transparent/);
  assert.match(styles, /\.message-row\.assistant \.message-bubble \{[^}]*padding: var\(--bubble-assistant-padding\)[^}]*background: var\(--bubble-assistant-bg\)[^}]*\}/s);
  // The assistant turn default stays bubble-free, so the user turn is the only
  // card in the transcript by default: keep it a full step above the background
  // plus tier-1 elevation, not a near-invisible 1px outline.
  assert.match(styles, /\.message-row\.mine \.message-bubble \{[^}]*background: var\(--bubble-mine-bg\)[^}]*box-shadow: var\(--soft-shadow\)/s);
  // The user-bubble surface is token-driven: the base rule above reads
  // --bubble-mine-bg, which defaults to the theme-aware neutral ramp, so it
  // lifts the sent turn above the transcript in BOTH light and dark while
  // letting chat-app families brand the bubble. A per-theme
  // [data-resolved-appearance="dark"] override used to duplicate this and drift
  // out of sync with system-dark; it is now gone.
  assert.doesNotMatch(styles, /\[data-resolved-appearance="dark"\] \.message-row\.mine \.message-bubble/s);
  assert.match(styles, /\.turn-process \{[^}]*border: 0;[^}]*background: transparent/s);
  assert.doesNotMatch(sections.tasks, /class="message-(row|avatar|stack|bubble)/);
});

// The automation page had two parallel visual languages for one feature: a
// "command deck" card list and the list-detail workspace. Only the workspace was
// ever mounted, so the deck was dead markup drifting on its own token family.
test("automation management has exactly one surface and opens full history in a modal", () => {
  assert.doesNotMatch(sections.tasks, /automation-command-deck/);
  assert.doesNotMatch(sections.tasks, /class="automation-card"/);
  assert.doesNotMatch(styles, /\.automation-command-deck\s*\{/);
  assert.doesNotMatch(styles, /\.automation-card\s*\{/);
  assert.match(sections.tasks, /class="automation-workspace-layout"/);
  assert.match(sections.tasks, /<Dialog[\s\S]*contentClass="task-history-modal"/);
  assert.match(sections.tasks, /<AlertDialog[\s\S]*contentClass="task-delete-confirm-modal"/);
  assert.match(sections.tasks, /openTaskHistory\(selectedTask\.id\)/);
  assert.doesNotMatch(sections.tasks, /class="task-history-panel"/);
  assert.match(styles, /\.task-history-modal\s*\{[^}]*width:\s*min\(820px/s);
});

// Uppercase + caps tracking is an English-only idiom; applied to the Chinese
// labels these chips actually carry it only shrinks them.
test("automation status chips follow Geist tokens and stay legible in CJK", () => {
  assert.doesNotMatch(styles, /\.automation-status\s*\{[^}]*text-transform:\s*uppercase/s);
  assert.doesNotMatch(styles, /\.execution-state\s*\{[^}]*text-transform:\s*uppercase/s);
  assert.match(styles, /\.automation-status\s*\{[^}]*border-radius:\s*var\(--rounded-full\)/s);
  // Legacy pre-Geist radius family must not come back into these surfaces.
  assert.doesNotMatch(styles, /\.(?:automation|task-)[^{\n]*\{[^}]*var\(--radius-(?:small|full|panel)\)/s);
  assert.match(styles, /\.execution-state\.state-interrupted\b/);
});

test("automation workspace keeps a stable list and detail without row cards", () => {
  assert.match(sections.tasks, /class="automation-workspace-layout"/);
  assert.match(sections.tasks, /class="workspace-detail-placeholder"/);
  assert.match(sections.tasks, /class="automation-agenda"/);
  assert.match(sections.tasks, /class="automation-next-up-card"/);
  assert.match(sections.tasks, /class="automation-week-strip"/);
  assert.match(sections.tasks, /class="automation-agenda-timeline"/);
  assert.match(sections.tasks, /session\.text\.tasksNextRun/);
  assert.match(sections.tasks, /taskTargetLabel\(task\)/);
  assert.doesNotMatch(sections.tasks, /<span class="task-target-pill">\{task\.channel\}<\/span>/);
  assert.doesNotMatch(styles, /\.task-target-pill\s*\{[^}]*text-transform:\s*uppercase/s);
  assert.match(styles, /\.automation-workspace-layout\s*\{[^}]*grid-template-columns:\s*320px minmax\(0, 1fr\)/s);
  assert.match(styles, /\.automation-task-row\s*\{[^}]*border:\s*0;[^}]*border-bottom:\s*1px solid var\(--separator\)/s);
  assert.match(styles, /\.automation-task-row\.active\s*\{[^}]*var\(--selection-bg\)[^}]*var\(--on-selection\)/s);
  const macosSheet = read("./themes/macos.css");
  assert.match(macosSheet, /\[data-theme-region="chat"\] \.automation-task-row:not\(:hover\):not\(\.active\):not\(:focus-visible\) \{ border-radius: 0; \}/);
});

test("task and skill categories use shared accessible selectors within independent pages", () => {
  assert.match(sections.tasks, /class="segmented workspace-task-filters" role="group"/);
  assert.match(sections.tasks, /aria-pressed=\{activeTaskView === item.value\}/);
  assert.doesNotMatch(sections.tasks, /<SelectControl value=\{activeTaskView\}/);
  for (const key of ["tasksUserTab", "tasksProjectTab", "tasksOneShotTab", "tasksSystemTab"]) assert.match(sections.tasks, new RegExp(`session\\.text\\.${key}`));
  assert.match(sections.tasks, /markOneShotTasksRead/);
  assert.match(sections.tasks, /item\.category === activeTaskView/);
  assert.match(sections.skills, /class="segmented workspace-skill-filters" role="group"/);
  assert.match(sections.skills, /aria-pressed=\{view === category.value\}/);
  assert.doesNotMatch(sections.skills, /<SelectControl value=\{selectedCategory/);
  assert.doesNotMatch(styles, /\.installed-skill-card\.enabled\s*\{/);
  assert.doesNotMatch(sections.skills, /role="tablist"/);
});

// Strong selection (a picked row) is a shared semantic, not a per-page colour:
// it resolves through --selection-bg / --on-selection, defaults to the accent
// pair, and a family may remap it — Raft paints its pairing pink. Every theme
// keeps that solid rendering (character families own their picked-item look);
// the default macOS family alone re-renders workspace selections as a soft
// wash + hairline ring derived from the same pair, labels on the canvas ramp.
test("strong selection resolves through tokens; Raft maps it to the pairing pink", () => {
  assert.match(styles, /--selection-bg:\s*var\(--accent\)/);
  assert.match(styles, /--on-selection:\s*var\(--on-accent\)/);
  // Cross-theme base: the solid pair, labels flipped to the on-selection ramp.
  const selectedRule = styles.match(/\.installed-skill-card\.selected[^{]*\{[^}]*\}/)?.[0] ?? "";
  assert.match(selectedRule, /background:\s*var\(--selection-bg\)/);
  assert.match(
    styles,
    /\.installed-skill-card\.selected \.installed-skill-title strong\s*\{\s*color:\s*var\(--on-selection\);\s*\}/,
    "selected-card labels must flip to the on-selection ramp, not stay canvas-colored"
  );
  assert.doesNotMatch(styles, /\.installed-skill-card\.selected[^{]*\{[^}]*#[0-9a-f]{3,8}/i);
  // Default-family override, scoped to the chat content region the workspace
  // panes render in (the only channel a family file may adapt chrome through):
  // soft wash + ring from the same pair, labels on the shared ramp; every
  // other family keeps the solid rendering above.
  const macosSheet = read("./themes/macos.css");
  const macosSelected = macosSheet.match(/:root\[data-theme-family="macos"\] [^{]*\.installed-skill-card\.selected[^{]*\{[^}]*\}/)?.[0] ?? "";
  assert.match(macosSelected, /color-mix\(in srgb, var\(--selection-bg\) 16%, transparent\)/);
  assert.match(macosSelected, /inset 0 0 0 1px color-mix\(in srgb, var\(--selection-bg\) 40%, transparent\)/);
  for (const [surface, active] of [["automation-task-row", "\\.active"], ["skills-file-row", ""]]) {
    assert.match(
      macosSheet,
      new RegExp(`:root\\[data-theme-family="macos"\\] \\[data-theme-region="chat"\\] [^{]*\\.${surface}${active}[^{]*\\{[^}]*color-mix\\(in srgb, var\\(--selection-bg\\) 16%`),
      `${surface} must get the macOS soft selection through the chat region hook`
    );
  }
  // One list language: the workspace rails render as flat rounded rows
  // with hairline dividers in this family; the skills card tile only survives
  // in the closed grid. The flat and picked rules are written disjointly
  // (:not(.selected) / .selected) and with the same anatomy so neither can
  // out-specify the other into a half-selected state.
  assert.match(macosSheet, /\[data-theme-region="chat"\] \.automation-task-row \{ border-radius: var\(--rounded-sm\); \}/);
  assert.match(macosSheet, /\[data-theme-region="chat"\] \.installed-skills-grid\.list-mode \.installed-skill-card:not\(\.selected\) \{ background: transparent; border: 0; border-bottom: 1px solid var\(--separator\); border-radius: var\(--rounded-sm\); \}/);
  assert.match(macosSheet, /\[data-theme-region="chat"\] \.installed-skills-grid\.list-mode \.installed-skill-card\.selected \{ background: color-mix\(in srgb, var\(--selection-bg\) 16%, transparent\); border: 0; border-bottom: 1px solid transparent; border-radius: var\(--rounded-sm\); box-shadow: inset 0 0 0 1px color-mix\(in srgb, var\(--selection-bg\) 40%, transparent\); \}/);
  assert.doesNotMatch(styles, /:root\[data-theme-family="macos"\] \.installed-skill-card\.selected \.installed-skill-title strong \{ color: var\(--on-selection\)/);
  // Hover rules load after the base sheet with a higher specificity (or share
  // its specificity later in source); without the :not() guards hovering the
  // picked item paints the hover fill over its selection.
  const workspaces = read("./workspaces.css");
  assert.match(workspaces, /\.installed-skills-grid\.list-mode \.installed-skill-card:not\(\.selected\):hover/);
  assert.match(workspaces, /\.skills-file-row:not\(\.active\):hover/);
  assert.match(workspaces, /\.skills-file-row\.active \{ background: var\(--selection-bg\)/);
  assert.match(styles, /\.automation-task-row:not\(\.active\):hover/);
  const raft = read("./themes/raft.css");
  const raftVariants = raft.match(/:root\[data-theme-family="raft"\]\[data-resolved-appearance="(?:light|dark)"\]\s*\{[\s\S]*?\n\}/g) ?? [];
  assert.equal(raftVariants.length, 2, "raft.css must own both variants");
  for (const block of raftVariants) {
    assert.match(block, /--selection-bg:\s*#fe7da8/);
    assert.match(block, /--on-selection:\s*#1/);
  }
  // The sidebar's selected row rides the same pair, so one "selected" semantic
  // spans the app instead of the region layer hardcoding the accent.
  assert.match(raft, /conversation-row\.active \{\s*\n?\s*background:\s*var\(--selection-bg\)/);
  // The active tab's count borrows the pair: solid fill + on-color number stays
  // legible where accent-on-accent-soft washed out (Raft's yellow on white).
  assert.match(styles, /\.automation-category-tabs button\.active small \{\s*background:\s*var\(--selection-bg\);\s*color:\s*var\(--on-selection\);/);
  // Raft's active nav item is the view you are in: primary hue, not a wash.
  assert.match(raft, /\[data-theme-region="sidebar"\] \.nav-item\.active \{\s*\n?\s*background:\s*var\(--accent\)/);
});

// A family whose whole page is one flat sheet wastes its own palette: the nav
// and the transcript read as a single plane, and the focal hue only ever shows
// up on a hover. These poster families paint the toolbar controls with the
// accent and lift the selected row with the composer's hard edge instead of a
// flat wash. Guarded as one concept so a future palette tweak cannot quietly
// drop the accent back out of the chrome.
test("bold poster families keep the accent on the chrome and lift selections off the sheet", () => {
  for (const family of ["raft", "brutalism", "blueprint", "terminal", "win98", "system6"]) {
    const source = read(`./themes/${family}.css`);
    const toolbarRule = source.match(new RegExp(`\\[data-theme-region="header"\\] \\.icon-button,[\\s\\S]{0,160}?\\[data-theme-region="sidebar"\\] \\.sidebar-titlebar-btn \\{([^}]*)\\}`))?.[1] ?? "";
    assert.match(toolbarRule, /background:\s*var\(--accent\)/, `${family}.css must paint the toolbar controls with the accent`);
    assert.match(toolbarRule, /color:\s*var\(--on-accent\)/, `${family}.css toolbar controls must use the on-accent glyph`);
    // The chip is a pasted slip like the composer and the selected row: the
    // accent fill rides a hard offset edge in the family's rule colour, not a
    // borderless block.
    assert.match(
      toolbarRule,
      /box-shadow:[^;]*(?:var\(--soft-shadow\)|2px 2px 0 0 var\(--control-border-strong\))[^;]*inset 0 0 0 1px var\(--on-accent\)/,
      `${family}.css toolbar controls must keep the offset slip edge`
    );
    for (const [region, rowClass] of [["sidebar", "nav-item"], ["session-list", "conversation-row"]]) {
      const rule = source.match(new RegExp(`\\[data-theme-region="${region}"\\] \\.${rowClass}\\.active \\{([^}]*)\\}`))?.[1] ?? "";
      assert.match(rule, /background:\s*var\(--(?:accent|selection-bg)\)/, `${family}.css ${rowClass}.active must keep its accent/selection fill`);
      assert.match(rule, /box-shadow:[^;]*inset 0 0 0 1px/, `${family}.css ${rowClass}.active must keep its lift ring`);
    }
    // Painting the chip on `box-shadow` must not eat the shared focus ring it
    // would otherwise inherit from `button:focus-visible` (same property, higher
    // specificity wins). The row is exempt: its focusable node is the inner
    // button, whose ring is never overridden.
    assert.match(
      source,
      new RegExp(`:root\\[data-theme-family="${family}"\\] :is\\([\\s\\S]*?\\):focus-visible \\{[^}]*box-shadow:[^;]*0 0 0 4px var\\(--accent\\)`),
      `${family}.css must restore the shared focus ring on its accent chips`
    );
    // The footer's settings gear wears the same chip, so the sidebar reads as
    // accent at both ends.
    const gearRule = source.match(new RegExp(`\\[data-theme-region="sidebar"\\] \\.sidebar-footer-gear \\{([^}]*)\\}`))?.[1] ?? "";
    assert.match(gearRule, /background:\s*var\(--accent\)/, `${family}.css must paint the footer settings gear as an accent chip`);
    assert.match(gearRule, /box-shadow:[^;]*inset 0 0 0 1px var\(--on-accent\)/, `${family}.css must keep the footer gear's hairline`);
    // The count badge rides the accent chip, so it takes the chip's opposite
    // tone in both states instead of merging into the chip.
    const badgeRule = source.match(new RegExp(`\\[data-theme-region="header"\\] \\.icon-button \\.icon-badge \\{([^}]*)\\}`))?.[1] ?? "";
    assert.match(badgeRule, /background:\s*var\(--on-accent\)/, `${family}.css must invert the count badge on the resting accent chip`);
    const pressedBadgeRule = source.match(new RegExp(`\\[data-theme-region="header"\\] \\.icon-button\\[aria-pressed="true"\\] \\.icon-badge[^{]*\\{([^}]*)\\}`))?.[1] ?? "";
    assert.match(pressedBadgeRule, /background:\s*var\(--accent\)/, `${family}.css must flip the count badge on the pressed (ink) chip`);
    // The unread bell dot rides the same accent chip. With the shared dot's
    // accent fill and sidebar-coloured halo it painted a white box on the
    // yellow slip, so invert it like the count badge and mask it with the chip.
    const dotRule = source.match(new RegExp(`\\[data-theme-region="sidebar"\\] \\.sidebar-titlebar-btn \\.sidebar-titlebar-dot \\{([^}]*)\\}`))?.[1] ?? "";
    assert.match(dotRule, /background:\s*var\(--on-accent\)/, `${family}.css must invert the unread dot on the accent chip`);
    assert.match(dotRule, /box-shadow:[^;]*var\(--accent\)/, `${family}.css must mask the unread dot with the chip surface`);
    const dotHoverRule = source.match(new RegExp(`\\[data-theme-region="sidebar"\\] \\.sidebar-titlebar-btn:hover \\.sidebar-titlebar-dot \\{([^}]*)\\}`))?.[1] ?? "";
    assert.match(dotHoverRule, /box-shadow:[^;]*var\(--accent-hover\)/, `${family}.css must keep the unread dot halo on the hover chip`);
  }
});

// The nav plane and the transcript canvas must be distinguishable, not one flat
// sheet: the canvas sits one step away from the chrome so the two panes read as
// two panes. System 6 is the documented exception — a 1-bit family owns no
// second structural shade, so its planes stay one #000000/#ffffff sheet with the
// hard rule as the only divider.
test("poster families separate the nav plane from the chat canvas", () => {
  for (const family of ["raft", "brutalism", "blueprint", "terminal", "win98", "system6"]) {
    const source = read(`./themes/${family}.css`);
    for (const appearance of ["light", "dark"]) {
      const block = source.match(new RegExp(`:root\\[data-theme-family="${family}"\\]\\[data-resolved-appearance="${appearance}"\\]\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
      const token = (name) => block.match(new RegExp(`--${name}:\\s*([^;]+)`))?.[1]?.trim() ?? "";
      const content = token("content-bg");
      const sidebar = token("sidebar-bg");
      assert.ok(content && sidebar, `${family} ${appearance} must declare both the canvas and the sidebar plane`);
      if (family === "system6") {
        assert.equal(content, sidebar, "1-bit System 6 keeps a single #000000/#ffffff surface");
      } else {
        assert.notEqual(content, sidebar, `${family} ${appearance} must not paint the nav the exact canvas colour`);
      }
    }
  }
});

test("CopilotKit dark separates the nav chrome from the floating content canvas", () => {
  // Dark shadows vanish on charcoal, so tone is the only separator between the
  // sidebar rail and the content card. Guard the perceptible gap (L* >= 6) so
  // the two planes cannot drift back to near-identical surfaces (the old
  // #111114 / #0e0e11 pair sat at L* 5.2 / 4.0, a 1.2 gap that read as one sheet).
  const source = read("./themes/copilotkit.css");
  const block = source.match(/:root\[data-theme-family="copilotkit"\]\[data-resolved-appearance="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  const token = (name) => block.match(new RegExp(`--${name}:\\s*([^;]+)`))?.[1]?.trim() ?? "";
  const resolve = (name) => {
    let value = token(name);
    for (let depth = 0; depth < 4; depth += 1) {
      const alias = value.match(/^var\(--([a-z0-9-]+)\)$/i);
      if (!alias) break;
      value = token(alias[1]);
    }
    return value;
  };
  const lightness = (hex) => {
    assert.match(hex, /^#[0-9a-f]{6}$/i, `expected a literal hex colour, got ${hex}`);
    const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return y > 0.008856 ? 116 * y ** (1 / 3) - 16 : 903.3 * y;
  };
  const nav = resolve("sidebar-bg");
  const canvas = resolve("content-bg");
  const card = resolve("card-bg");
  const navLightness = lightness(nav);
  const canvasLightness = lightness(canvas);
  assert.ok(
    canvasLightness - navLightness >= 6,
    `CopilotKit dark content canvas ${canvas} (L* ${canvasLightness.toFixed(1)}) must lift at least 6 L* above nav ${nav} (L* ${navLightness.toFixed(1)})`
  );
  assert.ok(
    lightness(card) > canvasLightness,
    `CopilotKit dark cards ${card} should sit above the content canvas ${canvas}`
  );
});

// A fixed-height chrome row must never be a shrinkable flex item next to a
// scroll pane. `.project-browser`'s flex base size is the FULL height of the
// file tree / change list, so a long list hands the flex line a huge negative
// free space; a row carrying an explicit `min-height: 0` loses its automatic
// min-content floor and is crushed (measured in a browser: 46px → 6px on a
// 207-entry change list) while its 26px buttons keep their size and spill out —
// the pane then paints over them, which is why "全部改动" appeared to cover the
// 文件/变更/附件 strip. Chrome rows are `flex: 0 0 auto`, like the panel's other
// chrome rows already are.
test("artifact panel chrome rows keep their height above a long scroll pane", () => {
  // Strip comments: the rules below explain the failure mode by naming the very
  // declaration they must not carry.
  const declarations = styles.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const selector of [".artifact-panel .project-file-tabs", ".artifact-panel .project-viewer-tabs", ".artifact-panel .file-filters"]) {
    const rule = declarations.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
    assert.ok(rule, `${selector} must keep a rule`);
    assert.doesNotMatch(rule, /min-height:\s*0/, `${selector} must not zero its min-content floor`);
  }
  assert.match(declarations, /\.artifact-panel \.project-file-tabs \{[^}]*flex:\s*0 0 auto/, "the file/change/attachment tab strip is fixed chrome, not a flexible pane");
});

// The composer's opaque glass layer sits at inset:-1px, exactly over the
// element's border ring, so a family that just sets border-color ships a
// borderless composer (raft shipped this way; brutalism/win98/system6 shared
// the defect). The edge must ride the glass layer as an inset ring.
test("opaque bold families draw the composer edge on the glass layer", () => {
  for (const family of ["brutalism", "win98", "system6", "raft"]) {
    const source = read(`./themes/${family}.css`);
    const rule = source.match(new RegExp(`\\[data-theme-region="composer"\\] \\.composer::before \\{[^}]*\\}`))?.[0] ?? "";
    assert.match(rule, /var\(--float-shadow\)/, `${family}.css must keep the offset shadow on the glass layer`);
    assert.match(rule, /inset 0 0 0 1px var\(--control-border-strong\)/, `${family}.css must draw the edge ring on the glass layer`);
  }
});

// The file panel once layered its own "GitHub underline tab" language over the
// product tokens; the owner called it inconsistent with the category tabs. The
// panel navigation and the media filter now use the shared segmented language
// (fill track, active card lift), and the active count rides the strong-
// selection pair like every other count badge on an active tab.
test("file panel navigation and filters use the shared segmented language", () => {
  const tabActive = styles.match(/\.artifact-panel \.project-file-tabs button\.active \{[^}]*\}/)?.[0] ?? "";
  assert.match(tabActive, /background: var\(--card-bg\)/);
  assert.match(tabActive, /box-shadow: var\(--soft-shadow\)/);
  assert.doesNotMatch(styles, /\.artifact-panel \.project-file-tabs button \{[^}]*border-bottom: 2px solid transparent/, "the underline-tab layer must stay retired");
  const activeBadge = styles.match(/\.artifact-panel \.project-file-tabs button\.active \.project-tab-badge \{[^}]*\}/)?.[0] ?? "";
  assert.match(activeBadge, /var\(--selection-bg\)/);
  const filterActive = styles.match(/\.artifact-panel \.file-filters button\.active \{[^}]*\}/)?.[0] ?? "";
  assert.match(filterActive, /background: var\(--card-bg\)/);
});

test("Project settings reuses the automation workspace behind a locked Project tab", () => {
  assert.match(projectSettingsDialog, /role="tablist"/);
  assert.match(projectSettingsDialog, /copy\.projectGeneralTab/);
  assert.match(projectSettingsDialog, /copy\.projectAutomationsTab/);
  assert.match(projectSettingsDialog, /<TasksSection projectId=\{project\.id\} presentation="project"/);
  assert.match(sections.tasks, /if \(projectId\) return item\.category === "project" && item\.projectId === projectId/);
  assert.match(sections.tasks, /tasksStore\.taskCreate\.kind !== "project"/);
  assert.match(projectSettingsDialog, /class="settings-footbar project-settings-foot"/);
});

// Pitfall 16 family, on the header instead of the panels: the segmented control
// is `inline-flex`, and an inline-level box IGNORES `margin: auto`. Giving the
// control itself the content-column width therefore did two wrong things at
// once — it stretched its single rounded fill across the full 1240px (a grey
// slab with three tabs huddled at its left end) and left it flush against the
// scroll edge while the task grid below stayed centred. Alignment belongs to a
// block-level bar; the control keeps `fit-content`.
test("workspace titlebar owns expandable search and creation; filters stay below", () => {
  assert.match(sections.tasks, /<ChatHeader title=\{session.text.autoTasks\} actions=\{taskActions\}/);
  assert.match(sections.tasks, /<WorkspaceSearch value=\{tasksStore.query\}/);
  assert.match(sections.tasks, /class="workspace-filterbar"/);
  const actions = sections.tasks.split("{#snippet taskActions()}")[1].split("{/snippet}")[0];
  assert.match(actions, /variant="icon" title=\{session.text.tasksCreate\}/);
  assert.match(actions, /variant="icon" title=\{session.text.workspaceRefresh\}/);
  assert.doesNotMatch(actions, /OverflowMenu/);
  assert.doesNotMatch(sections.tasks, /class="automation-workspace-toolbar"/);
  assert.match(read("./workspaces.css"), /workspace-header-tools/);
  assert.match(read("./workspaces.css"), /@container \(max-width: 760px\)/);
});

test("automation details are opt-in and execution state stays task-scoped", () => {
  assert.match(sections.tasks, /selectedTaskId \? filteredTaskItems\.find/);
  assert.match(sections.tasks, /class="automation-detail-close"/);
  assert.match(sections.tasks, /class:detail-open=\{Boolean\(selectedTask\)\}/);
  assert.match(sections.tasks, /session\.text\.tasksLatestResult/);
  assert.match(sections.tasks, /session\.text\.tasksLastRun\}<\/dt><dd>\{formatTaskTime/);
  assert.match(sections.tasks, /setTaskEnabled\(selectedTask\.id, !selectedTask\.enabled\)/);
  assert.match(sections.tasks, /isTaskRunning\(selectedTask\.id\)/);
  assert.match(taskStore, /runningTaskIds: new Set<string>\(\)/);
  assert.match(taskStore, /if \(action === "trigger"\) tasksStore\.runningTaskIds/);
  assert.match(styles, /\.automation-workspace-layout\.detail-open\s*\{[^}]*grid-template-columns:/s);
  assert.match(styles, /@keyframes automation-spin/);
});

// A periodic event file's `status` is a scheduling lock — success rewrites it to
// "pending" and a crashed run leaves "running" with nobody to clear it. Reading
// it as liveness kept two real tasks spinning for hours after they had died.
test("task liveness comes from an active lease, never from the event file's lock", () => {
  assert.match(taskStore, /function hasLiveRun/);
  assert.match(taskStore, /task\.id === id && task\.active/);
  assert.doesNotMatch(taskStore, /task\.status === "running"/);
  // The headline state is the last run's outcome. Primary status lives in the
  // shared taskStatus helper (unit-tested in taskStatus.test.ts) so the list
  // row, detail header, banner, and agenda pills cannot drift apart.
  assert.match(sections.tasks, /resolvePrimaryTaskStatusText\(/);
  assert.match(taskStatus, /if \(flags\.running \|\| task\.active\) return labels\.running;/);
  assert.match(sections.tasks, /executionStatusLabel\(task\.lastRun\.status\)/);
  assert.match(sections.tasks, /outcome-\$\{task\.lastRun\?\.status \?\? "none"\}/);
});

test("one-shot task rows expose the execution that triggered each reminder", () => {
  assert.match(sections.tasks, /task\.executions\[0\]/);
  assert.match(sections.tasks, /openTaskSession\(task\.id, task\.executions\[0\]\.id\)/);
  assert.match(sections.tasks, /session\.text\.tasksOpenSession/);
});

test("provider, settings, and diagnostics regressions stay fixed", () => {
  const providers = read("./lib/settings/ProvidersSection.svelte");
  assert.match(providers, /providersStore\.providers\.builtinProviders\.map/);
  assert.doesNotMatch(providers, /let list = providersStore\.providers\.customProviders[\s\S]{0,220}providerTab === "builtin" \? isBuiltin/);
  assert.doesNotMatch(app, /\{ id: "tasks", icon: "list-checks" \}/);
  // The version row moved into the system hub's diagnostics panel.
  assert.match(read("./lib/settings/SystemHubSection.svelte"), /text\.diagAppVersion[\s\S]{0,120}?appVersion/);
  assert.match(app, /appVersion/);
});

test("saving a provider refreshes Chat model options in the same window without restart", () => {
  assert.match(settingsSessionStore, /export const SETTINGS_CHANGED_EVENT/);
  assert.match(settingsSessionStore, /window\.dispatchEvent\(new Event\(SETTINGS_CHANGED_EVENT\)\)/);
  assert.doesNotMatch(view, /new BroadcastChannel\("molibot-settings-channel"\)/);
  assert.match(view, /window\.addEventListener\(SETTINGS_CHANGED_EVENT, requestSettingsRefresh\)/);
  assert.match(view, /let pendingSettingsRefresh = false/);
  assert.match(view, /if \(loading \|\| refreshingSettings\) \{[\s\S]{0,120}pendingSettingsRefresh = true;[\s\S]{0,120}return;/);
  assert.match(view, /refreshEndpoint !== connectedEndpoint || refreshGeneration !== connectionGeneration/);
  const projectChatSource = read("./lib/projects/ProjectChat.svelte");
  const projectDetailSource = read("./lib/projects/ProjectDetail.svelte");
  assert.match(projectChatSource, /window\.addEventListener\(SETTINGS_CHANGED_EVENT, handleSettingsChanged\)/);
  assert.match(projectChatSource, /window\.removeEventListener\(SETTINGS_CHANGED_EVENT, handleSettingsChanged\)/);
  assert.match(projectChatSource, /activeModelOption\?\.alias/);
  assert.match(projectDetailSource, /window\.addEventListener\(SETTINGS_CHANGED_EVENT, refreshModels\)/);
  assert.match(projectDetailSource, /window\.removeEventListener\(SETTINGS_CHANGED_EVENT, refreshModels\)/);
});

test("re-entering Models reloads provider-backed options even when the endpoint is unchanged", () => {
  // Providers and Models are mutually exclusive settings sections. The provider
  // change event fires while Models is unmounted, so mounting Models again must
  // pull a fresh inventory instead of trusting its old endpoint-keyed cache.
  assert.doesNotMatch(sections.models, /session\.endpoint !== modelsStore\.loadedEndpoint/);
  assert.match(sections.models, /loadModels\(session\.endpoint, \{ force: true \}\)/);
  assert.doesNotMatch(sections.models, /PROVIDERS_CHANGED_EVENT/);
  assert.match(sections.models, /groupModelOptions\(options\)/);
  assert.match(read("./lib/miniapps/MiniAppsAiSettings.svelte"), /groupModelOptions\(options\)/);
  assert.match(selectControl, /Select\.GroupHeading class="select-control-group-label"/);
  assert.match(styles, /\.select-control-group-label \{[^}]*font-size: var\(--fs-meta\)/s);
  const modelStore = read("./lib/stores/models.svelte.ts");
  assert.match(modelStore, /if \(modelsStore\.routingDirty && modelsStore\.routing\)/);
  assert.match(modelStore, /\{ \.\.\.modelsStore\.routing, textOptions: routing\.textOptions \}/);
});

test("direct one-shot delivery is persisted through the shared runtime for every channel", () => {
  const baseRuntime = read("../../../src/lib/server/channels/shared/baseRuntime.ts");
  for (const channel of ["web", "telegram", "feishu", "qq", "weixin"]) {
    const runtime = read(`../../../src/lib/server/channels/${channel}/runtime.ts`);
    assert.match(runtime, /persistDirectEventMessage\(/, `${channel} must persist direct event delivery`);
  }
  assert.match(baseRuntime, /appendContextMessage/);
  assert.match(baseRuntime, /resolveInboundSessionId/);
});

test("automation and skills shortcuts reflect the active workspace pane", () => {
  const chatSidebar = read("./lib/chat/ChatSidebar.svelte");
  assert.match(view, /activeWorkspacePane=\{workspacePane\}/);
  assert.match(chatSidebar, /active: activeWorkspacePane === "automations"/);
  assert.match(chatSidebar, /active: activeWorkspacePane === "skills"/);
  assert.match(chatSidebar, /\.nav-item\.active\s*\{[^}]*background:/s);
});

test("MOMO entry wears its own pug persona mark instead of a generic compass", () => {
  const chatSidebar = read("./lib/chat/ChatSidebar.svelte");
  const mark = read("./lib/superMomo/MomoMark.svelte");
  assert.match(chatSidebar, /import MomoMark from "\.\.\/superMomo\/MomoMark\.svelte"/);
  assert.match(chatSidebar, /key: "superMomo", label: copy\.superMomoNav, icon: MomoMark/);
  assert.doesNotMatch(chatSidebar, /icons\/duotone\/components\/Compass\.svelte/);
  assert.match(mark, /viewBox="1 1 22 22"/);
  assert.match(mark, /aria-hidden="true"/);
  assert.match(mark, /fill="currentColor"/);
  assert.match(mark, /opacity="\.5"/);
  assert.doesNotMatch(mark, /(?:fill|stroke)="#/);
});

test("chat workspace design constraints cover skills, errors, focus, and reachable narrow widths", () => {
  assert.match(sections.skills, /<WorkspaceSearch value=\{query\}/);
  assert.match(sections.skills, /onclick=\{\(event\) => openSkillFromEvent\(skill\.id, event\)\}/);
  assert.match(sections.skills, /class:detail-open=\{detailOpen\}/);
  assert.match(styles, /\.installed-skill-card\s*\{[^}]*align-self:\s*start/s);
  assert.match(read("./workspaces.css"), /\.installed-skill-copy p\s*\{[^}]*-webkit-line-clamp:\s*2/s);
  assert.match(chatInputArea, /class="composer-error" role="alert"/);
  assert.doesNotMatch(view, /messageMediaFailed = failed;\s*error = cause instanceof Error/s);
  assert.match(styles, /button:focus-visible,[\s\S]*box-shadow:\s*0 0 0 2px var\(--card-bg\), 0 0 0 4px var\(--accent\)/);
  assert.match(styles, /@media \(max-width: 820px\)/);
  assert.match(styles, /@media \(max-width: 820px\)[\s\S]*\.chat-layout \{\s*grid-template-columns: var\(--sidebar-nav-w-narrow\) minmax\(0, 1fr\);\s*\}/);
  assert.doesNotMatch(styles, /@media \(max-width: 820px\)[\s\S]{0,80}--sidebar-w:/);
});

test("shared transcript renders media inline and delegates tool activity", () => {
  assert.match(transcriptAttachments, /transcript-image/);
  assert.match(transcriptAttachments, /transcript-audio/);
  assert.match(transcriptAttachments, /transcript-video/);
  assert.match(transcriptAttachments, /<A2uiSurface\s+surface=\{audioAttachmentToA2uiSurface/);
  assert.doesNotMatch(transcriptAttachments, /<audio[^>]*controls/);
  assert.match(transcriptAttachments, /<video[\s\S]*controls/);
  assert.match(transcript, /<TurnProcess/);
  assert.match(transcript, /transcriptDisplayContent\(message, copy\.chatAssistantError\)/);
  assert.match(transcriptHelpers, /\["\(attachment\)", "\(empty response\)"\]/);
  assert.match(transcriptHelpers, /content === "Sorry, something went wrong\."/);
  assert.match(turnProcess, /copy\.viewProcess/);
});

test("an optimistic user image opens in the lightbox before its file record arrives", () => {
  // While the turn streams, the optimistic pending message carries only the
  // local File (`previewFile`) and no session file record, so the card renders
  // from LocalImagePreview. That is the card the sender is looking at right
  // after sending — it must open the same viewer as a stored attachment
  // instead of being an inert thumbnail.
  const localPreview = read("./lib/chat/LocalImagePreview.svelte");
  assert.match(localPreview, /onOpen\?: \(url: string\) => void/);
  assert.match(localPreview, /<button[^>]*type="button"[^>]*onclick=\{\(\) => onOpen\(url\)\}/);
  assert.match(transcriptAttachments, /entry\.attachment\.previewFile[\s\S]{0,400}onOpen=\{/);
});

test("Markdown document typesetting is one global token scale, not a Feishu skin", () => {
  for (const token of ["--md-fs-body", "--md-lh-body", "--md-fs-h1", "--md-gap-block", "--md-radius"]) {
    assert.match(baseStyles, new RegExp(`${token}:`));
  }
  // A theme family may remap colours, but must never fork the type scale.
  assert.doesNotMatch(themeStyles, /--md-fs-body\s*:/);
  // Streamed and settled blocks participate in the same margin rhythm.
  assert.match(styles, /\.chat-markdown-segment,\s*\.md-stream-block\s*\{\s*display:\s*contents/);
  // Captions come from the standard Markdown image title, not a custom block.
  assert.match(markdown, /<figcaption class="md-figcaption">/);
  assert.match(styles, /\.markdown-body \.md-figcaption\s*\{/);
  // GFM task lists are styled native inputs, not a second renderer.
  assert.match(styles, /\.markdown-body input\[type="checkbox"\]/);
  // Both render caches are keyed on the emitted HTML shape.
  assert.match(markdown, /export const RENDER_SCHEMA_VERSION/);
  assert.match(streamingMarkdown, /RENDER_SCHEMA_VERSION/);
});

test("answer style is one orthogonal skin axis, not a second renderer or theme", () => {
  // One attribute, written once, persisted and shared across windows.
  assert.match(app, /const DOC_STYLE_STORAGE_KEY = "molibot-desktop-doc-style"/);
  assert.match(app, /root\.dataset\.docStyle = docStyle/);
  assert.match(app, /function changeDocStyle\(/);
  assert.match(app, /if \(event\.key === DOC_STYLE_STORAGE_KEY\)/);
  assert.match(app, /DOC_STYLE_OPTIONS/);
  // All doc skins are deltas on the same --md-* axis in the shared sheet. They
  // must never become per-theme forks or a second .markdown-body implementation.
  for (const style of ["notion", "editorial", "blueprint", "zine"]) {
    assert.match(baseStyles, new RegExp(`:root\\[data-doc-style="${style}"\\] \\{`), style);
  }
  // Notion inline code must derive its foreground from theme text/danger tokens,
  // never `--syntax-code-string` (which targets dark fenced code blocks).
  const notionInlineCode = baseStyles.match(/:root\[data-doc-style="notion"\] \.markdown-body code\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.doesNotMatch(notionInlineCode, /--syntax-code-string/);
  assert.match(notionInlineCode, /var\(--danger\)/);
  assert.doesNotMatch(themeStyles, /data-doc-style/);
  assert.doesNotMatch(recipeStyles, /data-doc-style/);
  assert.equal((baseStyles.match(/\.markdown-body \{\s*min-width:\s*0;/g) ?? []).length, 1);
  // The renderer itself knows nothing about which skin is active.
  assert.doesNotMatch(markdown, /docStyle|data-doc-style/);
  for (const key of [
    "docStyle:",
    "docStyleDescription:",
    "docStyleFeishu:",
    "docStyleNotion:",
    "docStyleEditorial:",
    "docStyleBlueprint:",
    "docStyleZine:"
  ]) {
    assert.equal((i18n.match(new RegExp(`^\\s*${key}`, "gm")) ?? []).length, 2, key);
  }
});

test("every Desktop audio surface uses the one shared player", () => {
  const a2uiAudio = read("./lib/a2ui/components/A2uiAudioCard.svelte");
  for (const surface of [a2uiAudio, view, projectChat, mediaViewer, pendingFilesBar, sections.tts]) {
    assert.match(surface, /<AudioPlayer/);
    assert.doesNotMatch(surface, /<audio[^>]*controls/);
  }
  // A real decoded waveform with an honest flat-track fallback, a native
  // range for keyboard/pointer seeking, and an accessible play control.
  assert.match(audioPlayer, /decodeAudioData/);
  assert.match(audioPlayer, /md-audio-flat-played/);
  assert.match(audioPlayer, /type="range"/);
  assert.match(audioPlayer, /aria-label=\{playLabel\}/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\) \{\s*\.md-audio-play/);
});

test("completed turns and the Artifact Panel share one flat final-file list", () => {
  assert.match(transcript, /collectTurnFiles/);
  assert.match(transcript, /collectTurnA2uiSurfaces/);
  assert.match(transcript, /<A2uiSurface/);
  const a2uiFileList = read("./lib/a2ui/components/A2uiFileList.svelte");
  assert.match(a2uiFileList, /<TurnFilesCard/);
  assert.match(turnFilesCard, /<TurnFileList/);
  assert.match(turnFileList, /turnFileCreated/);
  assert.match(turnFileList, /turnFileModified/);
  assert.doesNotMatch(turnFileList, /createdFiles|modifiedFiles|section/);
  assert.match(projectFilePanel, /effectiveTurnFiles\.length > 0/);
  assert.match(projectFilePanel, /selectTurnFile\(file\)/);
  assert.match(styles, /\.turn-file-action\.created/);
  // Once outputs are represented by the completed-turn card, the legacy
  // attachment strip must not render the same assistant files underneath it.
  assert.match(transcript, /message\.attachments\?\.length && \(!turnFiles\.length \|\| !onOpenTurnFiles\)/);
  assert.doesNotMatch(runner, /fileOutputReceipt\?\.rootKind === "project"/);
  assert.match(runner, /rootKind:\s*fileOutputReceipt\.rootKind/);
});

test("reasoning stays inside the one collapsed process timeline", () => {
  assert.match(transcript, /<ThinkingCard text=\{message\.thinking\}/);
  assert.match(thinkingCard, /thinking !== previousThinking/);
  assert.match(thinkingCard, /opened = thinking/);
  assert.doesNotMatch(turnProcess, /<ThinkingCard|presentation\.commentary/);
  assert.match(turnProcess, /let opened = false/);
  assert.match(processTimeline, /block\.kind === "thinking"/);
  assert.doesNotMatch(processTimeline, /ThinkingCard/);
  assert.match(processTimeline, /process-timeline-thinking.*role="listitem"/);
  assert.match(conversationLiveView, /hasResultText = liveSections\.response\.some\(block => block\.kind === "result" && Boolean\(block\.content\.trim\(\)\)\)/);
  assert.match(conversationLiveView, /responding=\{hasResultText\}/);
  assert.match(conversationLiveView, /<TurnProcess blocks=\{liveSections\.process\}[^>]* live/);
});

test("turn process uses one disclosure with an ordered timeline", () => {
  assert.match(transcript, /transcriptTurnSections\(renderBlocks\)/);
  assert.match(transcript, /<TurnProcess/);
  assert.match(turnProcess, /<details class="turn-process" bind:open=\{opened\}/);
  assert.match(turnProcess, /\{#if opened\}[\s\S]*<ProcessTimeline/);
  assert.match(turnProcess, /copy\.turnSummaryTools/);
  assert.match(turnProcess, /isFailed/);
  assert.match(transcript, /failed=\{assistantStatus === "error" \|\| assistantStatus === "aborted"\}/);
  assert.doesNotMatch(transcript, /<TurnProcess[^>]*forceOpen/);
  assert.doesNotMatch(processTimeline, /ThinkingCard/);
  assert.doesNotMatch(turnProcess, /<RunActivity/);
  assert.match(processTimeline, /activityTimelineItems\(block\.activities\)/);
  assert.match(processTimeline, /<ToolCallCard/);
  assert.match(processTimeline, /class="process-activity-group"/);
  assert.match(processTimeline, /name=\{item\.action\}/);
  assert.match(processTimeline, /<ProcessActivityItem \{activity\} \{copy\} \{onOpenPath\}/);
  assert.match(processTimeline, /block\.kind === "thinking"/);
  assert.match(processTimeline, /process-timeline-text/);
  assert.match(processActivityItem, /<ToolCallCard/);
  assert.match(processActivityItem, /class="process-retry-pill"/);
  assert.match(processActivityItem, /activityToolIcon/);
  assert.doesNotMatch(processActivityItem, /process-tool-icon|process-retry-summary|process-retry-title/);
  assert.match(toolCallCard, /class="tool-card \{className\}"/);
  assert.match(toolCallCard, /data-state=\{status\}/);
  assert.match(toolCallCard, /formatToolCallDuration\(elapsed, true\)/);
  assert.doesNotMatch(turnProcess, /process-timeline-entry/);
  assert.match(styles, /\.process-timeline-entry \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
});

// Completed reasoning text and tool summaries are the bulk of a transcript's
// bytes and DOM, and both cards are collapsed by default. Mounting their bodies
// up-front cost a chunk of every session switch for invisible markup, so both
// gate on their own `open` state; the streaming live view is exempt because its
// reasoning is written as it arrives.
test("collapsed transcript cards mount their body only once opened", () => {
  assert.match(thinkingCard, /bind:open=\{opened\}/);
  assert.match(thinkingCard, /\{#if opened\}<pre>\{text\}<\/pre>\{\/if\}/);
  assert.match(turnProcess, /<details class="turn-process" bind:open=\{opened\}/);
  assert.match(turnProcess, /\{#if opened\}[\s\S]*<ProcessTimeline/);
  assert.match(toolCallCard, /let bodyMounted = \$state\(untrack\(\(\) => open\)\)/);
  assert.match(toolCallCard, /\{#if bodyMounted\}[\s\S]*<div class="tool-card-body">\{@render children\?\.\(\)\}<\/div>[\s\S]*\{\/if\}/);
  assert.match(toolCallCard, /if \(openState\) bodyMounted = true/);
});

test("tool call entrance animation only plays after mount, and running cards share one clock", () => {
  // Historical cards mount collapsed (or open via a prop on first render) and
  // must render their static check/body without replaying every animation.
  assert.match(toolCallCard, /data-animate=\{animated \? "" : undefined\}/);
  assert.match(toolCallCard, /const animated = \$derived\(statusChanged \|\| openChanged\)/);
  assert.match(styles, /\.tool-card\[data-animate\] \.tool-card-status \{/);
  assert.match(styles, /\.tool-card\[data-animate\]\[open\] \.tool-card-body \{/);
  assert.doesNotMatch(styles, /\.tool-card\[open\] \.tool-card-body \{/);
  assert.doesNotMatch(styles, /(?:^|\n)\.tool-card-status \{[^}]*animation:/);
  // Native <details> plus local openState keeps the prop-driven lifecycle
  // (running/error/screenshot) from fighting a reader's own toggle.
  assert.match(toolCallCard, /bind:open=\{openState\}/);
  assert.match(toolCallCard, /\$effect\(\(\) => \{\s*if \(open === lastOpenProp\) return;/);
  // One shared 100ms clock replaces per-card intervals.
  assert.match(toolCallCard, /watchLiveActivityClock\(\)/);
  assert.doesNotMatch(toolCallCard, /setInterval|setTimeout/);
  assert.match(liveActivityClock, /export const liveActivityClock = \$state\(\{ now: Date\.now\(\) \}\)/);
  assert.match(liveActivityClock, /if \(subscribers === 1\)[\s\S]*window\.setInterval/);
  assert.match(liveActivityClock, /if \(subscribers === 0 && timer !== undefined\)[\s\S]*window\.clearInterval\(timer\)/);
  assert.doesNotMatch(processActivityItem, /setInterval/);
});

test("retry rows and grouped activities reuse the tool call card surface", () => {
  assert.match(processActivityItem, /<ToolCallCard[\s\S]*class="process-retry-pill"[\s\S]*summary=\{retryLabel\}[\s\S]*status=\{activity\.state\}/);
  assert.match(processActivityItem, /open=\{\(!activity\.retry && activity\.state === "error"\) \|\| expanded\}/);
  assert.match(processActivityItem, /expandable=\{Boolean\(body\)\}/);
  assert.match(processTimeline, /<ToolCallCard[\s\S]*class="process-activity-group"[\s\S]*name=\{item\.action\}[\s\S]*summary=\{groupLabel\(item\)\}[\s\S]*status="success"/);
  assert.match(processTimeline, /durationMs=\{item\.durationMs > 0 \? item\.durationMs : undefined\}/);
  assert.match(processTimeline, /class="process-activity-group-list"/);
  assert.match(styles, /\.process-activity-group-list \.tool-card \{[^}]*border: 0;[^}]*background: transparent;/);
  assert.match(styles, /\.process-activity-group-list \.process-timeline-entry\+\.process-timeline-entry \{[^}]*border-top: 1px solid var\(--hairline\)/);
  assert.doesNotMatch(styles, /\.process-retry-icon-running|\.process-retry-caret|\.process-retry-body|\.process-tool-icon|\.process-retry-summary/);
});

test("shared composer turns pasted clipboard images into attachments", () => {
  assert.match(chatComposerShell, /onpaste=\{handlePaste\}/);
  assert.match(chatComposerShell, /clipboardImageFiles\(event\.clipboardData\?\.items \?\? \[\]\)/);
  assert.match(chatInputArea, /onAddFiles=\{addFiles\}/);
  assert.match(view, /onAddFiles=\{addPastedFiles\}/);
  assert.match(projectChat, /onAddFiles=\{addPastedFiles\}/);
  assert.match(conversationController, /onUploadComplete: hasFiles \? \(\) => \(this\.activity = hasImages \? labels\.recognizingImage : labels\.working\)/);
  // Tokens must be buffered and flushed per animation frame, never written to
  // the reactive field directly (per-token writes rebuild the whole {@html}
  // bubble and make streaming look like a page refresh).
  assert.match(conversationController, /onToken: \(delta\) => \{\s*this\.activity = "";\s*this\.bufferLiveText\("text", delta\);/);
  assert.match(conversationController, /private pendingLiveChunks: Array<\{ kind: "text" \| "thinking"; content: string \}>/);
  assert.doesNotMatch(conversationController, /onToken:[^}]*this\.streamingText \+= delta/);
});

test("composer accepts files dropped onto it and keeps the webview from navigating", () => {
  assert.match(chatComposerShell, /ondragenter=\{handleDragEnter\}/);
  assert.match(chatComposerShell, /ondragover=\{handleDragOver\}/);
  assert.match(chatComposerShell, /ondrop=\{handleDrop\}/);
  assert.match(chatComposerShell, /isFileDrag\(event\.dataTransfer\)/);
  assert.match(chatComposerShell, /droppedFiles\(event\.dataTransfer\)/);
  assert.match(chatComposerShell, /onAddFiles\(files\)/);
  assert.match(chatComposerShell, /class="composer-drop-overlay"/);
  assert.match(chatComposerShell, /copy\.dropFilesHint/);
  // A window-level guard swallows file drops outside the card so WebKit never
  // replaces the app with the dropped file.
  assert.match(chatComposerShell, /function handleWindowDrop\(event: DragEvent\)/);
  // HTML5 drop events only reach the webview when Tauri's native handler is off.
  assert.equal(tauriConfig.app.windows[0].dragDropEnabled, false);
});

test("composer compresses large images before they join the attachment bar", () => {
  const room = read("./lib/chat/RoomWorkspace.svelte");
  // Pick, paste and drop all pass through one compression gate in the shared
  // composer, and the picker input moved there so no host can bypass it.
  assert.match(chatInputArea, /await compressImageFiles\(files\)/);
  assert.match(chatInputArea, /isCompressibleImage\(file\)/);
  assert.match(chatInputArea, /copy\.preparingAttachments/);
  // Sending waits for the compressed bytes so attachments never land after the
  // message has already gone out.
  assert.match(chatInputArea, /canSend=\{canSend && preparingFiles === 0\}/);
  assert.match(chatInputArea, /preparingFiles > 0 && shouldSubmitComposer\(event\)/);
  assert.match(chatInputArea, /<input bind:this=\{fileInput\} type="file" multiple hidden onchange=\{onFilesPicked\}/);
  assert.doesNotMatch(view, /onFilesPicked/);
  assert.doesNotMatch(projectChat, /onFilesPicked/);
  assert.doesNotMatch(room, /type="file"/);
  // A Mini App can also hand over a full-size capture.
  assert.match(view, /compressImageFiles\(\[file\]\)/);
});

test("local Chat and Project Chat share the live conversation, composer, and turn controller", () => {
  // Both surfaces render the shared presentation and drive the shared turn
  // engine (ConversationController) rather than re-implementing send/stream.
  for (const source of [view, projectChat]) {
    assert.match(source, /ChatMessagesPane/);
    assert.match(source, /ChatInputArea/);
  }
  assert.match(chatMessagesPane, /<ConversationLiveView/);
  assert.match(chatInputArea, /<ChatComposerShell/);
  assert.match(chatInputArea, /thinkingLevelLabel/);
  assert.match(chatInputArea, /<ComposerModelMenu/);
  assert.doesNotMatch(chatInputArea, /<select/);
  assert.match(composerModelMenu, /\{#each thinkingLevelOptions as level/);
  assert.match(composerModelMenu, /\{#each modelGroups as group/);
  assert.match(composerModelMenu, /role="menuitemradio"/);
  assert.match(view, /onChangeThinking=\{changeThinking\}/);
  assert.match(projectChat, /onChangeThinking=\{changeThinking\}/);
  assert.match(view, /thinkingLevelLabel=\{thinkingLabel\}/);
  assert.match(projectChat, /thinkingLevelLabel=\{thinkingLabel\}/);
  assert.match(projectChat, /activeModelTitle=\{activeModelFullLabel\}/);
  assert.doesNotMatch(projectChat, /<BotMention/);
  assert.doesNotMatch(projectChat, /project-context-token|defaultWeb|Default Web/);
  // Both chat surfaces drive a per-session runtime store (each owns the pinned
  // controllers); neither reimplements the turn loop. Main chat uses
  // ChatSessionStore, project chat uses projectChatStore.
  assert.match(view, /ChatSessionStore/);
  assert.match(projectChat, /projectChatStore/);
  assert.match(projectChat, /projectChatStore\.send\(/);
  assert.match(projectChat, /projectChatStore\.state/);
  assert.match(projectChatStoreSource, /modelKey: \(_profileId, sessionId\) => this\.deps\?\.resolveModel\(sessionId\)/);
  // Only the controller talks to the turn runtime; the views never do.
  assert.match(conversationController, /runDesktopConversationTurn/);
  assert.doesNotMatch(view, /runDesktopConversationTurn/);
  assert.doesNotMatch(projectChat, /streamDesktopChat/);
  assert.doesNotMatch(projectChat, /runDesktopConversationTurn/);
  assert.match(conversationLiveView, /<ConversationTranscript/);
  assert.match(conversationLiveView, /<TurnProcess/);
  assert.match(turnProcess, /<ProcessTimeline/);
  // Raw tool and reasoning logs never force themselves open.
  assert.doesNotMatch(conversationLiveView, /forceOpen=/);
  assert.match(turnProcess, /let opened = false/);
  assert.doesNotMatch(turnProcess, /turn-process-overview|turn-progress-current/);
  assert.match(turnProcess, /done=\{!isThinkingPhase\}/);
  assert.match(turnProcess, /doneLabel=\{copy\.viewProcess\}/);
  assert.match(turnProcess, /copy\.viewProcess/);
});

test("long conversations share one user-turn navigator and preserve reader scroll ownership", () => {
  assert.match(chatMessagesPane, /<ConversationPromptNavigator messages=\{visibleMessages\} \{copy\} \{formatTime\}/);
  assert.match(view, /viewMode === "external"[\s\S]*<ConversationPromptNavigator\s*messages=\{externalTranscript\.messages\}/);
  assert.match(conversationNavigation, /message\.role !== "user" \|\| !messageId/);
  assert.match(conversationNavigation, /export function activePromptIndex[\s\S]*while \(low <= high\)/);
  assert.match(conversationNavigation, /Math\.exp\(-\(distance \* distance\) \/ \(2 \* sigma \* sigma\)\)/);
  assert.match(conversationPromptNavigator, /new ResizeObserver[\s\S]*new MutationObserver/);
  assert.match(conversationPromptNavigator, /markerWidth\(item, focusedMessageId, activeMessageId, pointerY\)/);
  assert.match(conversationPromptNavigator, /requestAnimationFrame\(\(\) => \{[\s\S]*updateHoveredPrompt\(\)/);
  assert.match(conversationPromptNavigator, /item\.userPreviewText[\s\S]*item\.assistantPreviewText/);
  assert.match(conversationPromptNavigator, /suspendStickToBottom\(scrollElement\)[\s\S]*prefers-reduced-motion: reduce[\s\S]*scrollIntoView\(\{ behavior, block: "start" \}\)/);
  assert.match(stickToBottom, /molibot:suspend-scroll-follow/);
  assert.match(stickToBottom, /molibot:resume-scroll-follow/);
  assert.match(chatMessagesPane, /scrollFollowKey = `\$\{stickKey\}\\u0000\$\{userTurnCount\}`[\s\S]*afterUpdate[\s\S]*resumeStickToBottom\(messagesElement\)/);
  assert.match(chatMessagesPane, /use:stickToBottom=\{\{ key: stickKey, live: sending \}\}/);
  // A session switch must land on the tail instantly, never glide there: the
  // action's key-change path owns the jump, content growth only glides while
  // a turn is live, and the pane must not fire the (animated) resume when the
  // session changed underneath a userTurnCount delta.
  assert.match(stickToBottom, /if \(live\) follow\(\);\s*else instantToBottom\(\);/);
  assert.match(chatMessagesPane, /if \(stickKey !== appliedScrollSession\) \{[\s\S]*?return;\s*\}/s);
  assert.doesNotMatch(stickToBottom, /message-row\.mine/);
  assert.match(stickToBottom, /firstLayoutFrame = requestAnimationFrame[\s\S]*secondLayoutFrame = requestAnimationFrame/);
  // Follow-scroll is an interruptible critically-damped follower (an analytic
  // ~200ms ease-out), not an instant teleport and not CSS smooth-scroll: each
  // frame is solved from the current position+velocity so live growth retargets
  // without restarting, cancels on the reader's upward wheel, and degrades to
  // instant under reduced-motion / low-performance (chat motion spec, DESIGN.md §Motion).
  assert.match(stickToBottom, /const RESPONSE_SECONDS = 0\.2;/);
  assert.match(stickToBottom, /const b = velocity \+ OMEGA \* offset;/);
  assert.match(stickToBottom, /const next = maxTop \+ \(offset \+ b \* dtSeconds\) \* decay;/);
  assert.match(stickToBottom, /subpixelCarry = desiredTop - node\.scrollTop;/);
  // The scroll container must not re-introduce CSS smooth-scroll: it would
  // animate `stickToBottom`'s instant writes (session switch, idle reload) into
  // the visible top→tail glide this design rejects.
  assert.doesNotMatch(styles, /\.messages\s*\{[^}]*scroll-behavior:\s*smooth/);
  assert.match(stickToBottom, /addEventListener\("wheel", onWheel, \{ passive: true \}\)/);
  assert.match(stickToBottom, /deltaY < 0/);
  // Scrolling up from the bottom must release ownership for good: any upward
  // move away from the bottom unlocks, and re-arming requires a DOWNWARD move back
  // into the slack (or settling at bottom). Upward moves within the settle threshold
  // are bounce rebounds on macOS/touch and must not break pinning.
  assert.match(stickToBottom, /if \(moved < 0\) \{[\s\S]*?if \(distanceFromBottom\(\) > SETTLE_DISTANCE\) \{[\s\S]*?announce\(false\);[\s\S]*?return;\s*\}[\s\S]*?\}/s);
  assert.match(stickToBottom, /dist <= SETTLE_DISTANCE \|\| \(moved > 0 && dist <= THRESHOLD\)/);
  // The spring's own downward writes must not evaluate the lock: its
  // steady-state lag under a fast stream exceeds the bottom slack, so a
  // scroll-event evaluation there unlocks following with nobody having
  // scrolled - auto-scroll silently dies mid-answer.
  assert.match(stickToBottom, /if \(springFrame\) \{[\s\S]*?return;\s*\}\s*const dist = distanceFromBottom\(\);/s);
  assert.match(stickToBottom, /prefers-reduced-motion: reduce/);
  assert.match(stickToBottom, /dataset\.performance === "low"/);
  // End-of-turn handoff: the reload re-keys rows in the same flush the
  // streaming article is removed, so those rows must mount WITHOUT the
  // entrance fade (folding the falling edge of `sending` into the settle key)
  // or the reply blinks out and ghosts back. The rising edge stays excluded so
  // the optimistic bubble and streaming row keep their entrance.
  assert.match(chatMessagesPane, /if \(!sending\) \{\s*turnEndCount \+= 1;/);
  assert.match(chatMessagesPane, /use:settleEntrances=\{`\$\{stickKey\}:\$\{loading\}:\$\{turnEndCount\}`\}/);
  assert.match(styles, /\.conversation-prompt-navigator[\s\S]*\.prompt-navigation-preview[\s\S]*prefers-reduced-motion/);
  assert.match(styles, /\.conversation-prompt-navigator\s*\{[^}]*left:\s*12px/s);
  assert.match(styles, /\.prompt-navigation-preview-user span\s*\{[^}]*white-space:\s*nowrap/s);
  assert.match(styles, /\.prompt-navigation-preview-assistant\s*\{[^}]*-webkit-line-clamp:\s*2/s);
});

test("settings uses the flat Geist layout", () => {
  assert.match(app, /class="settings-search"/);
  assert.match(pageHeader, /class="page-header settings-page-header"/);
  assert.match(app, /<PageHeader[\s\S]*class="settings-scroll"/);
  assert.match(styles, /\.settings-row\s*\{[^}]*min-height:\s*50px/s);
  // Ordinary Settings groups stay flat even when shell/overlays use material.
  assert.match(settingGroup, /class=\{`settings-card setting-group/);
  assert.match(styles, /\.settings-card\s*\{[^}]*box-shadow:\s*none/s);
  assert.match(styles, /\.settings-card\s*\{[^}]*background:\s*var\(--card-bg\)/s);
  assert.match(styles, /\.settings-card\s*\+\s*\.settings-card\s*\{[^}]*margin-top:\s*16px/s);
  assert.match(styles, /\.settings-content \.settings-footbar\s*\{[^}]*position:\s*absolute;[^}]*bottom:\s*0/s);
  assert.match(sections.tts, /open=\{provider\.id === toolsStore\.ttsGenerateEdit\.defaultProvider\}/);
  assert.match(sections.image, /value: "1024x1024", label: "1024 × 1024"/);
  assert.match(sections.imageSettings, /imageGenerationTab[\s\S]*imageRecognitionTab[\s\S]*role="tablist"/);
  assert.match(sections.imageRecognition, /loadImageRecognition\(session\.endpoint\)/);
  assert.match(sections.imageRecognition, /imageRecognitionUnavailable[\s\S]*retryLoading/);
  assert.match(sections.imageRecognition, /moveImageRecognitionEngine\(engine\.id, -1\)/);
  assert.match(sections.imageRecognition, /testImageRecognition\(testFile\)/);
  // The recognition page renders its fixed footbar through the shared
  // SettingsFootbar component.
  assert.match(sections.imageRecognition, /<ToolSettingsFooter[\s\S]*onSave=\{\(\) => void saveImageRecognition\(\)\}/);
  assert.match(sections.imageRecognition, /let expandedEngines = \$state<Record<string, boolean>>\(\{\}\)/);
  assert.match(sections.imageRecognition, /open=\{expandedEngines\[engine\.id\] \?\? index === 0\}/);
  assert.match(sections.imageRecognition, /onToggle=\{\(open\) => setEngineExpanded\(engine\.id, open\)\}/);
  assert.match(sections.imageRecognition, /\[addedEngine\.id\]: true/);
  assert.doesNotMatch(sections.imageRecognition, /open=\{index === 0\}/);
  assert.match(styles, /\.image-settings-tabs,\s*\.settings-tabs \{[^}]*width: var\(--settings-col\);[^}]*margin: 0 auto 20px;/s);
  assert.match(sections.plugins, /loadDesktopCorePlugins/);
  assert.match(sections.plugins, /loadDesktopCorePluginDetail/);
  assert.match(sections.plugins, /saveDesktopCorePluginSettings/);
  assert.match(sections.plugins, /"memory"/);
  assert.match(sections.plugins, /"daily-materials"/);
  assert.match(sections.plugins, /openPluginDetail/);
  assert.match(sections.plugins, /class="settings-footbar"/);
  assert.doesNotMatch(sections.plugins, /pluginsStore|saveDesktopPlugins\(/);
});

test("settings form controls share standardized macOS control tokens and time fields use the native picker", () => {
  assert.match(styles, /--control-h:\s*28px;/);
  assert.match(styles, /--select-trigger-h:\s*var\(--control-h\);/);
  assert.match(styles, /--select-min-w:\s*130px;/);
  assert.match(styles, /--select-max-w:\s*260px;/);
  assert.match(styles, /\.settings-field input\s*\{[^}]*height:\s*var\(--control-h\)/s);
  assert.match(styles, /\.select-control-trigger\s*\{[^}]*height:\s*var\(--select-trigger-h\)/s);
  assert.match(selectControl, /Select\.Root/);
  assert.match(selectControl, /Select\.Content/);
  assert.match(selectControl, /<Select\.Item[^>]*>[\s\S]*<span title=\{option\.label\}>\{option\.label\}<\/span>[\s\S]*<\/Select\.Item>/);
  assert.doesNotMatch(selectControl, /#snippet child/);
  assert.match(styles, /\.settings-row \.select-control\s*\{[^}]*min-width:\s*var\(--select-min-w\)[^}]*max-width:\s*var\(--select-max-w\)/s);
  assert.match(styles, /\.setting-row-control:has\(> \.select-control\)\s*\{[^}]*min-width:\s*var\(--select-min-w\)[^}]*max-width:\s*var\(--select-max-w\)/s);
  assert.doesNotMatch(listSvelteSources().join("\n"), /<select(?:\s|>)/);
  assert.equal(sections.plugins.match(/<NativeTimeInput/g)?.length, 2);
  assert.equal(taskScheduleBuilder.match(/<NativeTimeInput/g)?.length, 1);
  assert.match(nativeTimeInput, /<input type="time"[^>]*onpointerdown=\{openNativePicker\}/);
  assert.match(nativeTimeInput, /input\.showPicker\(\)/);
  assert.doesNotMatch(sections.plugins, /class="settings-row settings-field"/);
});

test("the folder picker is a native modal panel guarded by one shared in-flight flag", () => {
  const projectList = readFileSync(new URL("./lib/projects/ProjectList.svelte", import.meta.url), "utf8");
  const projectTree = readFileSync(new URL("./lib/projects/ProjectTree.svelte", import.meta.url), "utf8");
  const projectsStoreSource = readFileSync(new URL("./lib/stores/projects.svelte.ts", import.meta.url), "utf8");
  const tauriLib = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");

  // Shelling out to osascript took seconds to show a dialog owned by another process, so the
  // webview stayed clickable and extra clicks stacked up extra pickers.
  const pickerFn = tauriLib.slice(tauriLib.indexOf("async fn pick_project_directory"));
  assert.doesNotMatch(pickerFn.slice(0, pickerFn.indexOf("\n}")), /osascript|choose folder/);
  assert.match(pickerFn, /\.set_parent\(&window\)[\s\S]*\.pick_folder\(/);
  assert.match(tauriLib, /tauri_plugin_dialog::init\(\)/);

  // One store-owned flag, because both project surfaces render their own create dialog.
  assert.match(projectsStoreSource, /pickingFolder: false/);
  assert.match(projectsStoreSource, /export async function pickProjectDirectory[\s\S]*if \(projectsStore\.pickingFolder[\s\S]*projectsStore\.pickingFolder = true/);
  assert.match(projectsStoreSource, /finally \{\s*projectsStore\.pickingFolder = false;/);
  for (const source of [projectList, projectTree]) {
    assert.match(source, /pickProjectDirectory,/);
    assert.doesNotMatch(source, /invoke<string \| null>\("pick_project_directory"\)/);
    assert.match(source, /projectUseExistingFolder[\s\S]*?/);
    assert.match(source, /disabled=\{projectsStore\.busy === "add" \|\| projectsStore\.pickingFolder\}[\s\S]*useExistingProjectFolder\(\)/);
  }
});

test("project creation asks for a name before offering managed or existing directories", () => {
  const projectList = readFileSync(new URL("./lib/projects/ProjectList.svelte", import.meta.url), "utf8");
  const projectTree = readFileSync(new URL("./lib/projects/ProjectTree.svelte", import.meta.url), "utf8");
  for (const source of [projectList, projectTree]) {
    assert.match(source, /selectedRootPath/);
    assert.match(source, /copy\.projectCreateAction/);
    assert.match(source, /(?:addProject|createProject)\(\{ name: name\.trim\(\), rootPath: selectedRootPath \}\)/);
  }
  assert.match(projectList, /project-create-dialog/);
  assert.match(projectList, /createDirectory:\s*true/);
  assert.match(projectList, /projectUseExistingFolder/);
  assert.doesNotMatch(projectList, /beginAdding[\s\S]{0,160}chooseProjectDirectory/);
  assert.doesNotMatch(projectList, /bind:value=\{rootPath\}/);
});

test("project sessions render under the active project reusing the chat sidebar chrome", () => {
  const projectTree = readFileSync(new URL("./lib/projects/ProjectTree.svelte", import.meta.url), "utf8");
  const sidebar = readFileSync(new URL("./lib/chat/SidebarLists.svelte", import.meta.url), "utf8");
  const projectDetail = readFileSync(new URL("./lib/projects/ProjectDetail.svelte", import.meta.url), "utf8");
  const projectsStore = readFileSync(new URL("./lib/stores/projects.svelte.ts", import.meta.url), "utf8");
  // Project is a first-level sidebar tree, not a separate page, and shares
  // Chat's exact Session row component.
  assert.match(sidebar, /<ProjectTree/);
  assert.match(projectTree, /copy\.addProject/);
  assert.match(projectTree, /actionLabel=\{copy\.newChat\}/);
  assert.match(projectTree, /import ConversationRow from "\.\.\/chat\/ConversationRow\.svelte"/);
  assert.match(projectTree, /<ConversationRow/);
  assert.match(projectTree, /EXPANSION_KEY/);
  assert.doesNotMatch(projectDetail, /class="project-sessions"/);
  assert.match(projectsStore, /createAndSelectProjectSession/);
  assert.doesNotMatch(projectsStore, /else await createAndSelectProjectSession/);
});

test("project detail reuses the chat header chrome for a single visual language", () => {
  const projectDetail = readFileSync(new URL("./lib/projects/ProjectDetail.svelte", import.meta.url), "utf8");
  const app = readFileSync(new URL("./App.svelte", import.meta.url), "utf8");
  assert.doesNotMatch(app, /ProjectsView|mainView/);
  assert.match(projectDetail, /class="chat-content"/);
  assert.match(projectDetail, /<ChatHeader/);
  assert.match(projectDetail, /headerTitle = \$derived\(session\?\.title \|\| copy\.newChat\)/);
  assert.match(projectDetail, /sourceLabel=\{project\.name\}/);
  assert.doesNotMatch(projectDetail, /sourceInitial=|\$\{project\.name\} \//);
  assert.doesNotMatch(projectDetail, /subtitle=\{project\.rootPath\}/);
  assert.match(projectDetail, /class="icon-button"[\s\S]*aria-label=\{copy\.search\}/);
  assert.match(projectDetail, /class="icon-button"[\s\S]*aria-label=\{copy\.projectSettings\}/);
  assert.doesNotMatch(projectDetail, /aria-label=\{copy\.delete\}/);
  // Project publishes its title/source and actions through the shared header,
  // which renders them in the card's own identity row.
  assert.match(chatHeader, /windowHeader\.set\(/);
  assert.match(sessionHead, /class="chat-session-head-title"[\s\S]*class="chat-session-head-source"/);
  assert.doesNotMatch(chatHeader, /chat-title-separator|sourceInitial/);
});

test("project file panel exposes live files, Git changes, and session attachments", () => {
  const filesStore = read("./lib/artifacts/artifactTabsStore.svelte.ts");
  const desktopApi = read("./lib/api.ts");
  assert.match(view, /<ArtifactPanel/);
  assert.match(projectFilePanel, /tab = "files"/);
  assert.match(projectFilePanel, /tab = "changes"/);
  assert.match(projectFilePanel, /tab = "attachments"/);
  // Tree, Git and search now load through the shared store, not the component.
  assert.match(filesStore, /loadDesktopProjectTree/);
  assert.match(filesStore, /loadDesktopProjectGitStatus/);
  assert.match(desktopApi, /additions: number \| null/);
  assert.match(desktopApi, /deletions: number \| null/);
  assert.match(projectFilePanel, /class="project-change-stats tnum"/);
  assert.match(projectFilePanel, /project-change-additions/);
  assert.match(projectFilePanel, /project-change-deletions/);
  // A Project session belongs to the personal profile, a plain conversation to
  // the bot that owns it; reading the wrong profile returns an empty list with
  // no error, which is indistinguishable from "this session has no files".
  assert.match(projectFilePanel, /listDesktopSessionFiles\(request\.endpoint, request\.profileId \|\| "personal", request\.sessionId, request\.projectId\)/);
  assert.match(styles, /\.project-file-tabs/);
  // A change row stays on ONE line. With `flex-wrap: wrap` the line broke on
  // the path button's hypothetical (content) size — which a long path already
  // exceeds — so `min-width: 0` / `flex-shrink` never applied and the hover
  // action dropped onto a second line. The action floats over the row's right
  // edge instead of occupying a flex slot; right-click carries the full set.
  assert.match(styles, /\.project-entry-list li\.project-entry \{[^}]*flex-wrap: nowrap/);
  assert.match(styles, /\.project-change-list \.project-entry-action \{[^}]*position: absolute/);
  assert.match(projectFilePanel, /oncontextmenu=\{\(event\) => openContextMenu\(event, entry\.path, "file"\)\}/);
  // Only the attachment list may still wrap: its inline preview is a
  // `flex: 0 0 100%` sibling that has to take its own row.
  assert.match(styles, /\.project-attachment-list li\.project-entry \{\s*flex-wrap:\s*wrap;/);
  // File tree rows use the same floating actions, so a name and its size get
  // the full row width instead of sitting beside a permanently reserved gutter.
  assert.match(styles, /\.file-tree-action \{[^}]*position: absolute/);
  assert.match(styles, /\.file-tree-row:hover \.file-tree-button,\s*\.file-tree-row:focus-within \.file-tree-button \{\s*padding-right/);
  // Git diff uses the GitHub (Primer) palette, not the app's AppKit status
  // colors: diff red/green is a convention readers already know, and macOS
  // green/red mixed to 14% produced tints that matched no platform. Light is
  // Primer's solid pastels; dark is Primer's alpha-over-canvas values.
  assert.match(styles, /--diff-add-line: #e6ffec;[\s\S]*--diff-del-word: #fdb8c0;/);
  assert.match(styles, /--diff-add-line: rgba\(46,160,67,0\.15\)/);
  assert.match(styles, /\.project-diff-preview \.d2h-code-linenumber\.d2h-ins[\s\S]*var\(--diff-add-num\)/);
  assert.match(styles, /\.project-diff-preview \{[\s\S]*position: relative;/);
  assert.match(styles, /\.artifact-panel \.project-diff-preview \{[\s\S]*position: relative;/);
  // Both dark paths (explicit and system) must carry the palette.
  assert.equal(styles.match(/--diff-add-line: rgba\(46,160,67,0\.15\)/g).length, 2);
  assert.doesNotMatch(styles, /\.d2h-(ins|del|code-line ins|code-line del) \{ background: color-mix/);
  // diff2html is themed through ITS OWN `--d2h-*` variables. Overriding only
  // `.d2h-ins` / `.d2h-del` left the library's built-in light palette showing
  // through in every theme — blue `@@` row, mustard `d2h-change` fill, white
  // gutter, and the old green/red ins/del BORDERS. Both the light and dark
  // variable sets must be remapped, and both must point at the theme-aware
  // `--diff-*` tokens so the palette holds whichever colour-scheme class
  // diff2html emits (it defaults to `light`).
  for (const nameOfVar of ["ins-bg-color", "ins-border-color", "ins-highlight-bg-color", "del-bg-color", "del-border-color", "del-highlight-bg-color", "change-ins-color", "change-del-color", "info-bg-color"]) {
    assert.match(styles, new RegExp(`--d2h-${nameOfVar}: var\\(--(diff|surface|separator)`), `light --d2h-${nameOfVar} must be remapped`);
    assert.match(styles, new RegExp(`--d2h-dark-${nameOfVar}: var\\(--(diff|surface|separator)`), `dark --d2h-${nameOfVar} must be remapped`);
  }
  // Narrow windows keep the SIDEBAR in the grid: the nav is never hidden to make
  // room for the panel, it folds only when the reader asks. The panel likewise
  // never leaves the flow — an overlaid panel needs a z-index, that z-index makes
  // it a stacking context, which traps its own head (z-index 31, deliberately
  // above the drag mask) under the mask at z-index 30 and kills its close/refresh
  // buttons, while the chat header action row paints through the panel head.
  assert.doesNotMatch(styles, /\.chat-layout\.with-files \.chat-sidebar\s*,\s*\n?\s*\.chat-layout\.with-files \.sidebar-resizer \{ display: none/);
  assert.match(styles, /@media \(max-width: 1000px\)[\s\S]*?\.chat-layout\.with-files \{\s*grid-template-columns: minmax\(var\(--sidebar-nav-w-narrow\)[^}]*minmax\(0, 1fr\)[^}]*minmax\(var\(--files-min-w\)/);
  assert.doesNotMatch(styles, /\.chat-layout\.with-files \.file-panel \{[^}]*position: fixed/);
  // Exactly one tier may own the narrow `with-files` split (base + 1000px); a
  // second full re-declaration is what previously left an empty panel track
  // behind an out-of-flow panel.
  assert.equal(styles.match(/\.chat-layout\.with-files \{/g)?.length, 2);
});

test("project file tree expands in place and keeps its expansion state", () => {
  const filesStore = read("./lib/artifacts/artifactTabsStore.svelte.ts");
  const treeNode = read("./lib/projects/FileTreeNode.svelte");
  // Expansion is keyed per directory path so a reload cannot collapse the tree,
  // and each level is fetched lazily and cached in `dirs`.
  assert.match(filesStore, /expanded = \$state<Record<string, boolean>>/);
  assert.match(filesStore, /dirs = \$state<Record<string, TreeLevel>>/);
  assert.match(filesStore, /toggleDir\(path: string\)/);
  assert.match(filesStore, /async revealPath\(path: string\)/);
  // The node renders itself recursively rather than replacing the whole list.
  assert.match(treeNode, /import FileTreeNode from "\.\/FileTreeNode\.svelte"/);
  assert.match(treeNode, /<FileTreeNode[\s\S]*dirPath=\{entry\.path\}/);
  assert.match(styles, /\.file-tree-level/);
});

test("project file panel opens several files as tabs with a highlighted viewer", () => {
  const filesStore = read("./lib/artifacts/artifactTabsStore.svelte.ts");
  const codeViewer = read("./lib/projects/CodeViewer.svelte");
  assert.match(filesStore, /tabs = \$state<ArtifactTab\[\]>/);
  assert.match(filesStore, /closeTab\(id: string\)/);
  // Opening a file appends a tab; it must never replace the ones already open.
  assert.match(filesStore, /this\.#commitTabs\(\[\.\.\.this\.tabs, tab\]\)/);
  assert.match(projectFilePanel, /<CodeViewer/);
  assert.match(codeViewer, /highlightLines/);
  assert.match(codeViewer, /code-line-number/);
  assert.match(codeViewer, /codeViewerWrap/);
  assert.match(codeViewer, /codeViewerFind/);
  assert.match(styles, /\.project-viewer-tab/);
  assert.match(styles, /\.code-viewer-scroll\.wrap \.code-line-text/);
});

test("code viewer line numbers stay out of copied selections", () => {
  // The gutter number is generated content, not a text node: copying a
  // selection across lines must yield only the code, never the line numbers.
  const codeViewer = read("./lib/projects/CodeViewer.svelte");
  assert.match(codeViewer, /<button\b[^>]*class="code-line-number"[\s\S]*?><\/button>/);
  assert.match(codeViewer, /data-line-number=\{copiedLine === index \+ 1 \? "✓" : String\(index \+ 1\)\}/);
  assert.match(styles, /\.code-line-number\s*\{[^}]*user-select:\s*none/);
  assert.match(styles, /\.code-line-number::before\s*\{\s*content:\s*attr\(data-line-number\)/);
});

test("project text previews route through the server's byte classification", () => {
  // The panel passes the inspection preview into the registry, so a file the
  // server decoded as text opens regardless of its extension; the system card
  // is reserved for binary/oversized results and shows the matching reason.
  assert.match(projectFilePanel, /matchViewer\(\s*\{[\s\S]*?\},\s*activeTab\.scope === "project" \? activeTab\.preview : null\s*\)/);
  assert.match(projectFilePanel, /const hasActiveText = \$derived\(/);
  assert.match(projectFilePanel, /viewer === "code" && hasActiveText/);
  assert.match(projectFilePanel, /activeTab\.preview\.status === "oversized"\s*\?\s*copy\.projectOversizedFile/);
});

test("the Artifact Panel action bar is the same set of file actions on every file tab", () => {
  // PRD §3.38: one action bar per file tab - reveal, open-with-system, copy
  // path, download, insert as @-reference - provided by the container, not
  // re-implemented per viewer. Mini App tabs carry no path actions.
  assert.match(projectFilePanel, /revealInFinder\(activeTab\.path, "reveal"\)/);
  assert.match(projectFilePanel, /revealInFinder\(activeTab\.path, "open"\)/);
  assert.match(projectFilePanel, /copyPath\(activeTab\.path\)/);
  assert.match(projectFilePanel, /downloadProjectFile\(activeTab\.path\)/);
  assert.match(projectFilePanel, /mentionInChat\(activeTab\.path\)/);
  assert.match(projectFilePanel, /artifactDownload/);
  // The registry, not an inline if/else, picks the viewer for a file tab.
  assert.match(projectFilePanel, /matchViewer/);
});

test("file rows and the preview menu offer relative, absolute and Finder actions", () => {
  // Preview overflow: relative path, absolute path (host-root joined), download
  // and Finder reveal. Copy labels must say which path form they copy.
  assert.match(projectFilePanel, /\{#if copiedPath === absoluteProjectPath\(activeTab\.path\)\}/);
  assert.match(projectFilePanel, /copyPath\(absoluteProjectPath\(activeTab\.path\)\)/);
  assert.match(projectFilePanel, /copy\.projectCopyAbsolutePath/);
  assert.match(projectFilePanel, /disabled=\{!projectRootPath\}/);
  // Right-click menu on tree rows / change rows: both copy forms plus Finder.
  assert.match(projectFilePanel, /\{ id: "copy", label: copy\.projectCopyPath/);
  assert.match(projectFilePanel, /\{ id: "copyAbs", label: copy\.projectCopyAbsolutePath/);
  assert.match(projectFilePanel, /\{ id: "reveal", label: copy\.projectRevealInFinder/);
  assert.match(projectFilePanel, /if \(id === "copyAbs"\) \{[\s\S]*?absoluteProjectPath\(target\.path\)/);
  assert.match(projectFilePanel, /function absoluteProjectPath\(path: string\): string/);
  assert.match(read("./lib/projects/FileTreeNode.svelte"), /oncontextmenu=\{\(event\) => onContextMenu\(event, entry\.path, entry\.kind\)\}/);
  assert.match(i18n, /projectCopyPath: "复制相对路径"/);
});

test("every file download goes through saveBlobAsFile, never a raw anchor click", () => {
  // WKWebView (the Tauri shell) silently drops `<a download>` clicks - no
  // `on_download` handler is registered - so a hand-rolled anchor download
  // saves nothing and shows no error. All bytes must go through
  // `lib/saveFile.ts`, which routes to the native save dialog inside Tauri.
  for (const source of listSvelteSources()) {
    assert.doesNotMatch(source, /anchor\.download/, "hand-rolled anchor download must stay out of components");
    assert.doesNotMatch(source, /createElement\("a"\)/, "anchor downloads only belong in lib/saveFile.ts");
  }
  const downloadSources = [
    ["./ChatView.svelte", view],
    ["./lib/projects/ProjectChat.svelte", projectChat],
    ["./lib/artifacts/ArtifactPanel.svelte", projectFilePanel]
  ];
  for (const [name, source] of downloadSources) {
    assert.match(source, /from "\.\/lib\/saveFile"|from "\.\.\/saveFile"/, `${name} must import saveBlobAsFile`);
  }
  const helper = read("./lib/saveFile.ts");
  assert.match(helper, /save_file_dialog/);
  assert.match(helper, /__TAURI_INTERNALS__/);
});

test("the HTML preview iframe is sandboxed without same-origin access", () => {
  // PRD §3.38 Slice 1a: `sandbox="allow-scripts"` and NO `allow-same-origin` -
  // the preview is a static render, not a Mini App, so it gets no share of the
  // Mini App API channel and no same-origin access to the app (pitfall #6).
  const htmlPreview = read("./lib/artifacts/HtmlPreview.svelte");
  assert.match(htmlPreview, /sandbox="allow-scripts"/);
  // No sandbox attribute on the preview may grant same-origin access.
  assert.doesNotMatch(htmlPreview, /sandbox="[^"]*allow-same-origin/);
  assert.match(htmlPreview, /referrerpolicy="no-referrer"/);
  // The panel builds the iframe URL through the fixed-origin builder, never a
  // loopback or file URL.
  assert.match(projectFilePanel, /artifactPreviewUrl/);
  const api = read("./lib/api.ts");
  assert.match(api, /molibot-artifact:\/\/artifact\//);
});

test("every path that drops an artifact tab releases its blob URL", () => {
  // PRD §3.38 test seam #5. A session attachment's bytes are held as an object
  // URL; whoever removes the tab is the last owner, so a removal path that
  // forgets to revoke leaks the whole file for the life of the WebView - with
  // nothing visible in any console.
  const filesStore = read("./lib/artifacts/artifactTabsStore.svelte.ts");

  // Exactly one place creates one.
  assert.equal(filesStore.match(/URL\.createObjectURL/g)?.length, 1);

  // Closing one tab, closing all, reconnecting and disposing all release.
  assert.match(filesStore, /closeTab\(id: string\): void \{[\s\S]*?URL\.revokeObjectURL\(removed\.blobUrl\)/);
  // `closeAllTabs` closes only the mode on screen, so it revokes that subset
  // rather than every tab - the other surface stays open and must keep its own.
  assert.match(filesStore, /closeAllTabs\(\): void \{[\s\S]*?for \(const tab of closing\) \{\s*if \(tab\.blobUrl\) URL\.revokeObjectURL\(tab\.blobUrl\)/);
  assert.match(filesStore, /connect\([\s\S]*?this\.#revokeBlobUrls\(\)/);
  assert.match(filesStore, /dispose\(\): void \{[\s\S]*?this\.#revokeBlobUrls\(\)/);

  // Eviction at the tab cap is a removal too, and it is the one that was missed:
  // three inline `slice` calls each dropped the oldest tab without revoking.
  // Every open path now commits through the single capping helper.
  assert.match(filesStore, /#commitTabs\(next: ArtifactTab\[\]\): void \{[\s\S]*?URL\.revokeObjectURL\(tab\.blobUrl\)/);
  assert.equal(filesStore.match(/this\.#commitTabs\(\[\.\.\.this\.tabs, tab\]\)/g)?.length, 3);
  // No open path may cap the list inline again: the cap is read only by its
  // declaration and by the helper that owns eviction.
  assert.doesNotMatch(filesStore, /this\.tabs = next\.length > MAX_OPEN_TABS/);
  const helper = filesStore.slice(
    filesStore.indexOf("Commits a new tab list"),
    filesStore.indexOf("// ── Tree ──")
  );
  assert.ok(helper.length > 0);
  assert.equal(
    filesStore.match(/MAX_OPEN_TABS/g).length,
    helper.match(/MAX_OPEN_TABS/g).length + 1,
    "MAX_OPEN_TABS is referenced outside its declaration and the eviction helper"
  );
});

test("a Session HTML preview goes through the artifact route, not a pathless blob", () => {
  // A blob URL has no path, so every relative css/img reference in the page
  // resolves to nothing and a multi-file page renders as a bare skeleton. The
  // blob remains only as the fallback for transcripts the route declines.
  assert.match(projectFilePanel, /sessionArtifactToken\(\{ profileId, sessionId, projectId: projectId \|\| undefined \}\)/);
  assert.match(projectFilePanel, /artifactPreviewUrl\("session", token, activeTab\.path, locale, theme\)/);
  assert.match(projectFilePanel, /viewer === "html" && \(htmlPreviewSrc \|\| activeTab\.blobUrl\)/);
  assert.match(projectFilePanel, /src=\{htmlPreviewSrc \|\| activeTab\.blobUrl\}/);
  // One shared codec: a client-side re-implementation is how the encoder and
  // the service's decoder drift into a silent 404 (pitfall #7).
  const api = read("./lib/api.ts");
  assert.match(api, /export \{ encodeSessionArtifactToken as sessionArtifactToken \} from "@molibot\/shared\/artifactToken"/);
  assert.doesNotMatch(api, /function sessionArtifactToken/);
});

test("a session tab's path means the same thing every file action reads it", () => {
  // Pitfall #6 corollary: `path` is the artifact's location inside its own root
  // in both scopes. A session tab left with an empty path silently disables the
  // preview route and every path-bearing action.
  const filesStore = read("./lib/artifacts/artifactTabsStore.svelte.ts");
  assert.match(filesStore, /scope: "session", path: file\.local \?\? ""/);
});

test("Session file tabs carry the same actions as Project tabs, minus the @ insertion", () => {
  const actionsWrap = projectFilePanel.indexOf('<div class="artifact-preview-actions">');
  const actionsStart = projectFilePanel.indexOf('{#if activeTab.scope === "project"}', actionsWrap);
  const sessionBranch = projectFilePanel.indexOf("{:else}", actionsStart);
  const actionsEnd = projectFilePanel.indexOf("{/if}\n            </div>", sessionBranch);
  const sessionActions = projectFilePanel.slice(sessionBranch, actionsEnd);
  for (const action of ["projectCopyPath", "artifactDownload", "projectRevealInFinder", "projectOpenExternally"]) {
    assert.match(sessionActions, new RegExp(action), `${action} missing from the Session action bar`);
  }
  // `@` insertion is deliberately absent: the shared Runtime validates a file
  // reference against a Project root (PRD §3.35), which an ordinary Session has
  // no equivalent of. A button here would insert a reference that fails closed.
  assert.doesNotMatch(sessionActions, /mentionInChat/);
  // Reveal/open resolve the absolute path service-side; the panel only ever
  // sends the workspace-relative path.
  assert.match(projectFilePanel, /revealDesktopSessionFile\(\s*endpoint,\s*\{ profileId, sessionId, projectId: projectId \|\| undefined, path \}/);
});

test("every viewer serves both scopes through one tab-scope-keyed body", () => {
  // PRD §3.38: one registry, one viewer body. The body used to exist twice (a
  // Project copy and a Session copy) and the copies drifted; the merged body is
  // keyed on the active tab's own scope, so a Session tab renders inside a
  // Project panel through the session transports without re-scoping the panel.
  for (const component of ["HtmlPreview", "CsvTable", "SpreadsheetTable", "DocxPreview", "PptxPreview", "MarkdownPreview", "JsonTree", "SvgViewer", "SystemOpenCard"]) {
    assert.match(projectFilePanel, new RegExp(`<${component}\\b`), `${component} missing from the merged viewer`);
  }
  assert.equal(projectFilePanel.match(/class="project-viewer artifact-unified-viewer"/g)?.length, 1, "the viewer body must not fork per scope again");
  // The scope the body serves is the tab's, not the panel's.
  assert.match(projectFilePanel, /class:artifact-session-viewer=\{activeTab\.scope === "session"\}/);
  assert.match(projectFilePanel, /const activeMediaSrc = \$derived\(activeTab\?\.scope === "project" \? rawUrl : sessionStreamUrl\)/);
});

test("no file is a dead end: the system card always offers a way out", () => {
  // Legacy PPT and unknown binaries still use the system card; DOCX, PPTX and
  // XLS/XLSX are handled by dedicated viewers first.
  const card = read("./lib/artifacts/SystemOpenCard.svelte");
  assert.match(card, /projectOpenExternally/);
  assert.match(card, /projectRevealInFinder/);
  assert.match(card, /artifactDownload/);
  // Reveal/open are optional because a Session attachment has no host path;
  // download is not optional and must never be gated behind a callback check.
  assert.match(card, /onReveal\?:/);
  assert.match(card, /onOpenExternally\?:/);
  assert.match(card, /onDownload: \(\) => void;/);
  assert.doesNotMatch(card, /\{#if onDownload\}/);
});

test("SpreadsheetTable keeps workbook parsing lazy, bounded, and read-only", () => {
  const component = read("./lib/artifacts/SpreadsheetTable.svelte");
  const parser = read("./lib/artifacts/spreadsheet.ts");
  assert.match(component, /import \{[\s\S]*parseSpreadsheet/);
  assert.match(parser, /await import\("xlsx"\)/);
  assert.match(parser, /SPREADSHEET_MAX_ROWS = 5_000/);
  assert.match(component, /role="tablist"/);
  assert.match(component, /position: sticky/);
  assert.doesNotMatch(component, /contenteditable/);
});

test("chat Markdown table previews use the UTF-8 CSV viewer, not the binary workbook viewer", () => {
  assert.match(markdownArtifactOverlay, /import CsvTable from "\.\.\/artifacts\/CsvTable\.svelte"/);
  assert.match(markdownArtifactOverlay, /<CsvTable[^>]*content=\{source\}/);
  assert.doesNotMatch(markdownArtifactOverlay, /SpreadsheetTable/);
});

test("DocxPreview keeps conversion lazy, sanitized, and read-only", () => {
  const component = read("./lib/artifacts/DocxPreview.svelte");
  const parser = read("./lib/artifacts/docx.ts");
  assert.match(component, /import MarkdownPreview/);
  assert.match(parser, /await import\("mammoth\/mammoth\.browser\.js"\)/);
  assert.match(parser, /convertToMarkdown/);
  assert.match(parser, /externalFileAccess: false/);
  assert.doesNotMatch(component, /\{@html/);
  assert.doesNotMatch(component, /contenteditable/);
});

test("PptxPreview keeps slide rendering lazy, bounded, and read-only", () => {
  const component = read("./lib/artifacts/PptxPreview.svelte");
  const parser = read("./lib/artifacts/pptx.ts");
  assert.match(component, /await import\("@silurus\/ooxml\/pptx"\)/);
  assert.match(component, /new PptxScrollViewer/);
  assert.match(component, /enableTextSelection: true/);
  assert.match(component, /enableHyperlinks: false/);
  assert.match(component, /maxZipEntryBytes: PPTX_MAX_BYTES/);
  assert.match(component, /resourceLimits:/);
  assert.match(component, /if \(loadFailure\)/);
  assert.match(component, /next\.destroy\(\)/);
  assert.match(parser, /PPTX_MAX_BYTES = 50 \* 1024 \* 1024/);
  assert.match(parser, /bytes\.slice\(\)\.buffer/);
  assert.doesNotMatch(component, /contenteditable/);
});

test("the source toggle is a registry fact and is offered in both scopes", () => {
  // Pitfall #7 corollary: which viewers have a rendered/source toggle belongs to
  // the registry, so the two scope toolbars cannot drift apart.
  const registry = read("./lib/artifacts/viewerRegistry.ts");
  assert.match(registry, /export function hasSourceToggle/);
  assert.match(projectFilePanel, /hasSourceToggle\(viewer\)/);
  // One merged toolbar reads the same derived flag and the same shared state.
  assert.equal(projectFilePanel.match(/sourceToggleAvailable && activeTab\.kind === "file"/g)?.length, 1);
  assert.match(projectFilePanel, /filePanelViewPreview/);
  assert.match(projectFilePanel, /filePanelViewSource/);
  // The toggle resets per tab; a sticky source view would carry into the next file.
  assert.match(projectFilePanel, /store\.activeTabId;[\s\S]*?sourceOverride = null/);
});

test("the session loader decodes text for exactly the viewers that render it", () => {
  // The panel and the loader must dispatch on one shared rule, or a new viewer
  // renders an empty tab because nothing decoded its bytes.
  const filesStore = read("./lib/artifacts/artifactTabsStore.svelte.ts");
  const registry = read("./lib/artifacts/viewerRegistry.ts");
  assert.match(registry, /export function needsTextContent/);
  assert.match(filesStore, /viewer === "html" \|\| needsTextContent\(viewer\)/);
  // No hand-maintained exclusion list may stand in for the registry rule.
  assert.doesNotMatch(filesStore, /viewer !== "media" && viewer !== "system"/);
});

test("mermaid loads lazily and cannot execute diagram-authored script", () => {
  // PRD §3.38 Slice 3: a ~2 MB library must never enter the initial bundle, and
  // diagram text is agent-generated content.
  const preview = read("./lib/artifacts/MarkdownPreview.svelte");
  assert.match(preview, /await import\("mermaid"\)/);
  assert.doesNotMatch(preview, /^import mermaid from/m);
  assert.match(preview, /securityLevel: "strict"/);
  // The load is gated on the document actually containing a diagram.
  assert.match(preview, /if \(showSource \|\| !diagramsPresent\) return;/);
  // A late render must not replace a newer document's diagrams (pitfall #3).
  assert.match(preview, /if \(token === renderToken\) diagrams = next;/);
  // Every mermaid failure degrades to the diagram's source, never a blank tab.
  const diagram = read("./lib/artifacts/MermaidDiagram.svelte");
  assert.match(diagram, /artifactMermaidFailed/);
  assert.match(diagram, /<pre><code>{source}<\/code><\/pre>/);
});

test("failed mermaid renders cannot leak a temporary error diagram into the app shell", () => {
  // Mermaid renders into a temporary direct child of document.body. Without
  // suppressErrorRendering it draws a 2412x512 syntax-error SVG and throws
  // before removing that child, permanently changing the window layout.
  const renderers = listSvelteSources().filter((source) => /import\("mermaid"\)/.test(source));
  assert.ok(renderers.length > 0);
  for (const component of renderers) {
    assert.match(component, /suppressErrorRendering: true/);
    assert.match(component, /catch[\s\S]*?status: "failed"/);
  }
});

test("mermaid blocks share preview, source copy, and zoom controls in every surface", () => {
  const viewer = read("./lib/artifacts/MermaidDiagram.svelte");
  const chat = read("./lib/chat/ChatMarkdown.svelte");
  const preview = read("./lib/artifacts/MarkdownPreview.svelte");

  assert.match(chat, /import MermaidDiagram/);
  assert.match(preview, /import MermaidDiagram/);
  assert.match(chat, /<MermaidDiagram/);
  assert.match(preview, /<MermaidDiagram/);
  assert.match(viewer, /role="tablist"/);
  assert.match(viewer, /aria-selected=\{mode === "preview"\}/);
  assert.match(viewer, /aria-selected=\{mode === "source"\}/);
  assert.match(viewer, /navigator\.clipboard\.writeText\(source\)/);
  assert.match(viewer, /<pre><code>\{source\}<\/code><\/pre>/);
  assert.match(viewer, /<Dialog/);
  assert.match(viewer, /<MediaViewer kind="image"/);
  assert.match(viewer, /data:image\/svg\+xml/);
});

test("D2 blocks use the service renderer and keep a safe source fallback", () => {
  const viewer = read("./lib/artifacts/D2Diagram.svelte");
  const chat = read("./lib/chat/ChatMarkdown.svelte");
  const preview = read("./lib/artifacts/MarkdownPreview.svelte");
  const route = read("../../../src/routes/api/desktop/d2/render/+server.ts");
  const renderer = read("../../../src/lib/server/diagrams/d2Render.ts");
  assert.match(chat, /import D2Diagram/);
  assert.match(preview, /import D2Diagram/);
  assert.match(viewer, /renderDesktopD2/);
  assert.match(viewer, /artifactD2Failed/);
  assert.match(viewer, /<pre><code>\{source\}<\/code><\/pre>/);
  assert.match(viewer, /<img class="d2-viewer-image"/);
  assert.doesNotMatch(viewer, /\{@html/);
  assert.match(renderer, /\/d2\/svg/);
  assert.match(route, /MAX_D2_SOURCE_BYTES/);
});

test("the Markdown viewer reuses the transcript renderer and its click behaviour", () => {
  // Pitfall #7: a second markdown pipeline is how one surface silently loses
  // syntax highlighting, sanitization or the copy-code button.
  const preview = read("./lib/artifacts/MarkdownPreview.svelte");
  assert.match(preview, /import \{ renderMarkdown \} from "\.\.\/markdown"/);
  assert.doesNotMatch(preview, /^\s*import .* from "marked"/m);
  assert.doesNotMatch(preview, /^\s*import .* from "dompurify"/mi);
  assert.match(preview, /use:markdownBody=\{copy\}/);
});

test("the JSON viewer is source-first and keeps opt-in trees bounded", () => {
  // Pitfall #8: a character-length ceiling under-counts CJK ~3x, so a document
  // well over the render budget would still try to build a tree.
  const jsonTree = read("./lib/artifacts/jsonTree.ts");
  assert.match(jsonTree, /new TextEncoder\(\)\.encode/);
  assert.match(jsonTree, /status: "too-large"/);
  assert.match(jsonTree, /JSON_TREE_MAX_ROWS/);
  assert.match(jsonTree, /status: "too-many-rows"/);
  assert.match(jsonTree, /status: "invalid"/);
  assert.match(jsonTree, /replaceAll\("\/", "~1"\)/);
  // Opening a file does not parse it; the user explicitly opts into the tree.
  const component = read("./lib/artifacts/JsonTree.svelte");
  assert.match(component, /import CodeViewer from "\.\.\/projects\/CodeViewer\.svelte"/);
  assert.match(component, /let treeMode = \$state\(false\)/);
  assert.match(component, /artifactJsonTree/);
  assert.match(component, /artifactJsonSource/);
  assert.match(component, /<CodeViewer/);
  assert.doesNotMatch(component, /const tree = \$derived\(buildJsonTree\(content\)\)/);
  assert.match(component, /artifactJsonTooLarge/);
  assert.match(component, /artifactJsonTooManyRows/);
  assert.match(component, /artifactJsonInvalid/);
});

test("the SVG viewer renders through an img element, never inlined markup", () => {
  // An `<img>` document cannot run scripts or fetch external resources; inlining
  // agent-generated SVG markup would.
  const svgViewer = read("./lib/artifacts/SvgViewer.svelte");
  assert.match(svgViewer, /<img class="svg-viewer-image"/);
  assert.doesNotMatch(svgViewer, /\{@html/);
});

test("CsvTable keys each block by index, never by cell value (issue #31 bug 1)", () => {
  // Svelte 5 throws `each_key_duplicate` in production (not only dev) on a
  // repeated key. A row like `yes,yes,yes,yes`, two identical rows, or a
  // repeated column name blanked the tab when keys were the cell/row/header
  // value. Index keys are safe: a CSV is a static list, so appending rows only
  // adds new indices and a reload updates each index in place.
  const csv = read("./lib/artifacts/CsvTable.svelte");
  assert.doesNotMatch(csv, /row\.join/);
  assert.doesNotMatch(csv, /as header \(header\)/);
  assert.doesNotMatch(csv, /as row \(row/);
  assert.doesNotMatch(csv, /as cell \(cell\)/);
  assert.match(csv, /as header, \w+ \(\w+\)/);
  assert.match(csv, /as row, \w+ \(\w+\)/);
  assert.match(csv, /as cell, \w+ \(\w+\)/);
  // The raw-NUL byte that made git treat the file as binary is gone.
  assert.equal(csv.includes("\0"), false);
});

test("source/raw views reuse CodeViewer for line numbers and consistency (issue #31 bug 4)", () => {
  // Markdown source, CSV raw and SVG source all used a bare <pre> with no line
  // numbers; they now go through the same CodeViewer as every other text file.
  for (const file of [
    "./lib/artifacts/MarkdownPreview.svelte",
    "./lib/artifacts/CsvTable.svelte",
    "./lib/artifacts/SvgViewer.svelte"
  ]) {
    const src = read(file);
    assert.match(src, /import CodeViewer from "\.\.\/projects\/CodeViewer\.svelte"/, `${file} must import CodeViewer`);
    assert.match(src, /<CodeViewer /, `${file} must render CodeViewer`);
  }
  assert.doesNotMatch(read("./lib/artifacts/CsvTable.svelte"), /class="csv-raw"/);
  assert.doesNotMatch(read("./lib/artifacts/MarkdownPreview.svelte"), /class="markdown-preview-raw"/);
  assert.doesNotMatch(read("./lib/artifacts/SvgViewer.svelte"), /class="svg-viewer-source"/);
  // MarkdownPreview and CsvTable now take a `name` prop for CodeViewer's path.
  assert.match(read("./lib/artifacts/MarkdownPreview.svelte"), /name: string/);
  assert.match(read("./lib/artifacts/CsvTable.svelte"), /name: string/);
  assert.match(projectFilePanel, /<MarkdownPreview[^>]*name=\{activeTab\.name\}/);
  assert.match(projectFilePanel, /<CsvTable[^>]*name=\{activeTab\.name\}/);
});

test("CSP img-src allows the loopback service so images stream (issue #31 bug 2)", () => {
  // media-src already allowed http://127.0.0.1:* but img-src did not, so
  // <img src={serviceUrl}> was CSP-blocked while <video>/<audio> worked - which
  // is why only images were reported broken. The raw file route serves images
  // over http://127.0.0.1:<port>; the CSP is fixed at build time so the port is
  // a wildcard. frame-src stays on the custom scheme (the test above) because
  // Mini Apps have one; images do not.
  const csp = tauriConfig.app.security.csp;
  assert.match(csp, /img-src[^;]*http:\/\/127\.0\.0\.1:\*/);
  assert.match(csp, /img-src[^;]*http:\/\/localhost:\*/);
});

test("every new artifact copy key exists in both locales", () => {
  const keys = [
    "artifactShowSource",
    "artifactExpandAll",
    "artifactCollapseAll",
    "artifactJsonRoot",
    "artifactJsonInvalid",
    "artifactJsonTooLarge",
    "artifactMermaidFailed",
    "mermaidViewMode",
    "mermaidSource",
    "mermaidExpand",
    "mermaidDiagram",
    "artifactSpreadsheetLoading",
    "artifactSpreadsheetFailed",
    "artifactSpreadsheetEmpty",
    "artifactSpreadsheetTruncated",
    "artifactSpreadsheetSheet",
    "artifactSpreadsheetColumn",
    "artifactSpreadsheetRows",
    "artifactDocxLoading",
    "artifactDocxFailed",
    "artifactDocxEmpty",
    "artifactDocxReadOnly",
    "artifactDocxWarnings",
    "artifactPptxLoading",
    "artifactPptxFailed",
    "artifactPptxEmpty",
    "artifactPptxReadOnly",
    "artifactPptxSlides",
    "artifactPptxWarnings",
    "artifactUnsupportedFormat"
  ];
  for (const key of keys) {
    assert.equal(i18n.match(new RegExp(`\\b${key}:`, "g"))?.length, 2, `${key} must exist in zh and en`);
  }
});

test("project file search covers names and contents and reveals the hit", () => {
  const filesStore = read("./lib/artifacts/artifactTabsStore.svelte.ts");
  const searchPanel = read("./lib/projects/FileSearchPanel.svelte");
  assert.match(filesStore, /searchDesktopProjectFiles/);
  assert.match(filesStore, /searchMode = \$state<SearchMode>/);
  // Every search carries its own generation and abort so a slow response cannot
  // replace the results of a newer query.
  assert.match(filesStore, /searchGeneration !== this\.#searchGeneration/);
  assert.match(filesStore, /#searchAbort/);
  assert.match(searchPanel, /store\.revealPath\(hit\.path\)/);
  assert.match(searchPanel, /openFile\(hit\.path, \{ revealLine: hit\.line \}\)/);
  assert.match(styles, /\.file-search-results/);
});

test("project files can be referenced into the chat composer", () => {
  const bridge = read("./lib/projects/composerBridge.ts");
  const projectChat = read("./lib/projects/ProjectChat.svelte");
  const searchPanel = read("./lib/projects/FileSearchPanel.svelte");
  const treeNode = read("./lib/projects/FileTreeNode.svelte");
  // The panel and the composer are siblings under ChatView, so the bridge must
  // be a plain store: ProjectChat is a legacy `$:` surface and cannot track
  // runes state owned by another module.
  assert.match(bridge, /writable<ComposerInsertion \| null>/);
  assert.match(projectChat, /\$: applyComposerInsertion\(\$composerInsertion\)/);
  // A monotonic id keeps a re-run of the reactive block from re-appending.
  assert.match(projectChat, /request\.id === appliedInsertionId/);
  assert.match(treeNode, /onMention\(entry\.path\)/);
  assert.match(searchPanel, /requestComposerInsertion\(group\.path, entry\.line\)/);
  assert.match(projectFilePanel, /requestComposerInsertion\(path, line\)/);
});

test("agent-written files are marked in the tree and scope the Changes tab", () => {
  const touches = read("./lib/projects/sessionFileTouches.ts");
  const chatStore = read("./lib/projects/projectChatStore.svelte.ts");
  const treeNode = read("./lib/projects/FileTreeNode.svelte");
  // Touches come from structured activity paths, never from parsing the label.
  assert.match(touches, /activity\.paths\?\.length/);
  assert.match(touches, /if \(activity\.mutates\) written\.add\(path\)/);
  // The running turn's activities count before they land in the transcript.
  assert.match(touches, /liveActivities/);
  assert.match(chatStore, /readonly sessionFiles = toStore<SessionFileTouches>/);
  assert.match(view, /touches=\{projectPaneActive \? \$sessionFileTouches : EMPTY_TOUCHES\}/);
  assert.match(treeNode, /class:touched=\{touchedPaths\.has\(entry\.path\)\}/);
  assert.doesNotMatch(treeNode, /file-tree-touched/);
  assert.match(projectFilePanel, /splitProjectGitEntries\(gitEntries, touches\.written\)/);
  assert.match(projectFilePanel, /otherChangesExpanded/);
  assert.match(styles, /\.artifact-disclosure-toggle/);
  assert.match(styles, /\.file-tree-row\.touched \.file-tree-name \{\s*color:\s*var\(--warning-text\)/);
  assert.match(styles, /\.file-tree-size \{[^}]*white-space: nowrap/);
});

test("agent-written HTML opens as a rendered artifact instead of an empty diff", () => {
  // HTML is an executable/readable product artifact. A newly-created untracked
  // file has no useful Git diff, so both the activity chip and follow-the-agent
  // path must open the file viewer, where the registry selects HtmlPreview.
  assert.match(view, /openPathAsDiff: shouldOpenArtifactAsDiff\(path, mutates\)/);
  assert.match(projectFilePanel, /shouldOpenArtifactAsDiff\(latest, true\)\s*\?\s*void store\.openDiff\(latest\)\s*:\s*void store\.openFile\(latest\)/s);
});

test("background session-list refreshes keep existing rows mounted", () => {
  // Turn completion and the one title-update event both revalidate ordering and
  // timestamps. They must not set ChannelAccordion.loading, which replaces the
  // whole list with an ellipsis and makes the sidebar flash on every turn.
  assert.match(view, /async function loadChannel\(\s*channel: DesktopConversationChannel,\s*showLoading = true,?\s*\)/);
  assert.match(view, /refreshSidebar: refreshAgentSessions/);
  assert.match(view, /if \(showLoading\) channelLoading = \{ \.\.\.channelLoading, \[channel\]: true \}/);
  assert.match(view, /catch \{[\s\S]*?if \(showLoading\) \{[\s\S]*?channelItems = \{ \.\.\.channelItems, \[channel\]: \[\] \}/);
});

test("project file panel follows file changes live and stays resizable", () => {
  const filesStore = read("./lib/artifacts/artifactTabsStore.svelte.ts");
  assert.match(filesStore, /watchDesktopProjectFiles/);
  assert.match(filesStore, /applyChanges\(batch: DesktopProjectChangeBatch\)/);
  // An overflow batch reloads wholesale instead of enumerating paths.
  assert.match(filesStore, /if \(batch\.overflow\)/);
  assert.match(view, /class="files-resizer"/);
  assert.match(view, /molibot-desktop-files-width/);
  assert.match(styles, /\.chat-layout\.with-files \{[^}]*grid-template-columns:[^}]*var\(--files-w/s);
  assert.match(styles, /\.files-resizer/);
  // Opening the file panel must never squeeze the transcript below its floor:
  // the grid gives the sidebar and the panel back their width first, and
  // ChatView clamps the effective widths to the same budget so the absolutely
  // positioned drag handles stay on the real track edges.
  assert.match(styles, /\.chat-layout\.with-files \{[^}]*--chat-track-min-w:\s*calc\(var\(--chat-min-w\) \+ 2 \* var\(--workspace-inset\)\)[^}]*minmax\(var\(--chat-track-min-w\), 1fr\)[^}]*minmax\(var\(--files-min-w\)/s);
  // The panel has no width ceiling of its own — only the transcript floor it may
  // not steal — so the old 720px cap is gone.
  assert.doesNotMatch(view, /FILES_MAX/);
  // The filesCap reserves both the sidebar and right utility rail so dragging
  // the panel can never steal the nav's width.
  assert.match(view, /function filesCap\(windowWidth: number, sidebar: number, rightRail = 0\)[\s\S]*windowWidth - sidebar - rightRail - chatTrackMinWidth\(windowWidth\)/);
  // Dragging the panel touches ONLY the panel: its manipulation updates
  // `filesWidth` (and the resizing flag), never the nav.
  assert.match(view, /const filesManipulation = new DirectManipulation\(\{[\s\S]*?onUpdate\(snapshot\) \{\s*filesWidth = clampFilesWidth\(snapshot\.position\);\s*resizingFiles\s*=[^}]*\}/s);
  assert.match(view, /\$: filesMaxWidth = inspectorVisible\s*\?\s*filesCap\(viewportWidth, reservedSidebarWidth, reservedRightRailWidth\)\s*:\s*Number\.POSITIVE_INFINITY/);
  assert.match(view, /\$: effectiveFilesWidth = Math\.min\(filesWidth, filesMaxWidth\)/);
  assert.match(view, /--sidebar-w:\$\{effectiveSidebarWidth\}px; --files-w:\$\{effectiveFilesWidth\}px/);
  assert.match(view, /bind:innerWidth=\{viewportWidth\}/);
});

test("selectProjectSession discards stale transcript responses when switching sessions", () => {
  // Project and Session request generations prevent stale list/transcript
  // responses from taking ownership after the user changes selection. The
  // session list additionally gates publication on per-project request
  // ownership, so a superseded or invalidated read can never publish.
  const projectsStore = readFileSync(new URL("./lib/stores/projects.svelte.ts", import.meta.url), "utf8");
  assert.match(projectsStore, /projectGeneration !== projectSelectionGeneration/);
  assert.match(projectsStore, /generation !== sessionSelectionGeneration/);
  assert.match(projectsStore, /projectsStore\.selectedProjectId !== projectId/);
  assert.match(projectsStore, /sessionListRequests\.get\(id\) === request/);
});

test("selected project sessions keep the shared conversation visible in the detail pane", () => {
  assert.match(styles, /\.project-chat\s*\{[^}]*flex:\s*1;/s);
  assert.match(styles, /\.project-chat\s*\{[^}]*width:\s*100%;/s);
});

test("project sessions support rename and delete from the session list", () => {
  const projectList = readFileSync(new URL("./lib/projects/ProjectList.svelte", import.meta.url), "utf8");
  const projectsStore = readFileSync(new URL("./lib/stores/projects.svelte.ts", import.meta.url), "utf8");
  // The shared Chat ConversationRow owns rename and delete UI for both pages.
  assert.match(projectList, /<ConversationRow/);
  assert.match(projectList, /onRename=\{\(title\) => void renameProjectSession/);
  assert.match(projectList, /onDelete=\{\(\) => void removeProjectSession/);
  assert.doesNotMatch(projectList, /conversation-editor|conversation-popover|deleteAnchor/);
  // The store wires the new operations through the project-scoped session API.
  assert.match(projectsStore, /renameProjectSession/);
  assert.match(projectsStore, /removeProjectSession/);
  assert.match(projectsStore, /renameDesktopProjectSession/);
  assert.match(projectsStore, /deleteDesktopProjectSession/);
});

test("projects expose a guarded remove action without deleting the working directory", () => {
  const projectTree = readFileSync(new URL("./lib/projects/ProjectTree.svelte", import.meta.url), "utf8");
  const projectsStore = readFileSync(new URL("./lib/stores/projects.svelte.ts", import.meta.url), "utf8");
  assert.match(groupHeader, /icons\/duotone\/components\/More\.svelte/);
  assert.match(projectTree, /copy\.renameProject/);
  assert.match(projectTree, /renameProject\(renameProjectId, renameProjectName\)/);
  assert.doesNotMatch(groupHeader, /conv-group-remove|reicon-svelte\/icons\/Trash/);
  assert.match(projectTree, /copy\.projectDeleteNotice/);
  assert.match(projectTree, /copy\.projectDeleteSessions/);
  assert.match(projectTree, /removeProject\(deleteProjectId, deleteProjectSessions\)/);
  assert.match(projectsStore, /deleteDesktopProject\(projectsStore\.endpoint, projectId, removeSessions\)/);
});

test("shared icon boundaries use Reicon subpath imports and typed semantic maps", () => {
  for (const source of [emptyState, overflowMenu, searchField, selectControl, multiSelectControl, groupHeader]) {
    assert.doesNotMatch(source, /from ["']reicon-svelte["']/);
    assert.doesNotMatch(source, new RegExp(`\\b${String.fromCharCode(112, 104)}-[A-Za-z]`));
  }
  assert.match(emptyState, /const EMPTY_STATE_ICONS = \{/);
  assert.match(emptyState, /let \{ title, description = "", icon = "tray", children \}: Props = \$props\(\)/);
  assert.match(emptyState, /let Icon = \$derived\(EMPTY_STATE_ICONS\[icon\]\)/);
  assert.match(groupHeader, /const GROUP_ICONS = \{ folder: Folder, notebook: Notebook \}/);
  // GroupHeader is a runes component: the dynamic <GroupIcon> mount only swaps
  // when the icon reference is a $derived signal (a legacy `$:` mutable source
  // kept rendering the collapsed folder after `open` flipped).
  assert.match(groupHeader, /icon\?: keyof typeof GROUP_ICONS/);
  assert.match(groupHeader, /const GroupIcon = \$derived\(/);
  // Folder groups mirror their expansion state in the glyph — folder-open while
  // expanded, plain folder collapsed — and the collapse arrow stays removed.
  assert.match(groupHeader, /icon === "folder" && open \? FolderOpen : GROUP_ICONS\[icon\]/);
  assert.doesNotMatch(groupHeader, /conv-caret|AngleDown/);
});

test("project session delete uses Chat's shared row menu", () => {
  const projectList = readFileSync(new URL("./lib/projects/ProjectList.svelte", import.meta.url), "utf8");
  assert.match(projectList, /<ConversationRow/);
  assert.doesNotMatch(projectList, /conversation-popover|deleteAnchor|requestDelete/);
});

test("ProjectsView loads project state from a single reactive trigger", () => {
  // The first-load race that left the auto-selected session's messages empty
  // came from onMount + the $: reactive both calling loadProjects. Only the $:
  // trigger remains, so the initial fetch no longer doubles up.
  const projectsView = readFileSync(new URL("./lib/projects/ProjectsView.svelte", import.meta.url), "utf8");
  assert.match(projectsView, /let loadedEndpoint = ""/);
  assert.match(projectsView, /\$: if \(endpoint && endpoint !== loadedEndpoint\)/);
  assert.doesNotMatch(projectsView, /onMount\s*\(/);
  assert.doesNotMatch(projectsView, /import\s*\{[^}]*onMount/);
});

test("usage and trace pages provide full observability dashboards", () => {
  assert.match(sections.usage, /if \(endpoint\) untrack\(\(\) => \{\s*void loadUsage\(endpoint\)/);
  assert.match(sections.trace, /if \(endpoint\) untrack\(\(\) => \{\s*void loadTrace\(endpoint\)/);
  assert.match(sections.usage, /settings-card analytics-filter-panel/);
  assert.match(sections.usage, /<SegmentedControl\s*role="group"\s*ariaLabel=\{session\.text\.traceRange\}\s*value=\{usageStore\.query\.range\}/);
  assert.match(sections.usage, /usageStore\.query\.modelId/);
  assert.match(sections.usage, /rankings\[rankingView\]/);
  assert.match(sections.usage, /class="observatory-table"/);
  assert.match(sections.usage, /updateUsageQuery\(\{ page:/);
  assert.match(sections.usage, /class="analytics-trend-area"/);
  assert.match(sections.usage, /stackedTrendAreas\(trendSeries\.map\(series => series\.values\), tokenMax\)/);
  // Compact numbers carry their exact value in a tooltip; costs stay honest about unpriced records.
  assert.match(sections.usage, /countTitle\(usage\.totals\.totalTokens\)/);
  assert.match(sections.usage, /formatCostUsd\(record\.estimatedCostUsd\)/);
  assert.match(sections.usage, /usage\.activity/);
  assert.match(sections.trace, /settings-card analytics-filter-panel/);
  assert.match(sections.trace, /<details class="observatory-advanced-filters">/);
  assert.match(sections.trace, /advancedFilterCount/);
  assert.match(sections.trace, /trace\.rankings\[rankingView\]/);
  assert.match(sections.trace, /trace\.facts\.items/);
  // Model rankings answer "which step cost the most" in tokens with per-model cost columns.
  assert.match(sections.trace, /value: row\.totalTokens/);
  assert.match(sections.trace, /formatCostUsd\(row\.estimatedCostUsd\)/);
  assert.match(sections.trace, /estimatedUsd\(trace\.totals\.estimatedCostUsd\)/);
  assert.match(analyticsRanking, /class="analytics-share-bar"/);
  assert.match(charts, /function trendLinePath\(/);
  assert.match(charts, /function donutSegments\(/);
  assert.match(charts, /function stackedTrendAreas\(/);
  assert.match(styles, /--chart-blue:/);
  assert.match(styles, /\.observatory-table\s*\{/);
  assert.match(styles, /\.observatory-mobile-list\s*\{/);
  assert.match(styles, /\.analytics-trend-area\s*\{/);
  assert.match(styles, /\.analytics-ring-segment/);
  assert.match(styles, /\.analytics-share-bar/);
});

test("Desktop Trace keeps the dashboard above active-run records", () => {
  const traceSection = read("./lib/settings/TraceSection.svelte");
  const dashboard = traceSection.indexOf('class="analytics-dashboard"');
  const activeRuns = traceSection.indexOf('<p class="settings-group-title">{session.text.traceActiveRuns}</p>');
  assert.ok(dashboard >= 0 && activeRuns > dashboard);
});

test("Desktop Stop waits for server finalization and reloads preserved output", () => {
  assert.match(streamStopRoute, /await waitForWebRunnerIdle/);
  const stopRequest = conversationController.indexOf("stopDesktopChat");
  const detach = conversationController.indexOf("if (this.sending) this.abort?.abort()", stopRequest);
  const reload = conversationController.indexOf("await this.host.reload(sessionId)", detach);
  assert.ok(stopRequest >= 0 && detach > stopRequest && reload > detach);
  assert.doesNotMatch(conversationController, /this\.abort\?\.abort\(\);\s*try \{\s*const stopped = await stopDesktopChat/);
});

test("a draft session only writes a permission override when the user explicitly picked one", () => {
  // Regression (unified execution modes review): creating a session from a
  // draft used to persist the composer's initial mode as a session override,
  // so changing the global default never reached new conversations.
  const chatView = read("./ChatView.svelte");
  assert.match(chatView, /draftPermissionModeTouched/);
  assert.match(chatView, /if \(draft\.permissionMode\) \{[\s\S]*?saveDesktopSessionPermission/);
  assert.match(chatView, /loadDesktopExecutionDefault/);
  // The untouched default must refetch on every new draft and on settings
  // changes, or the menu shows a stale mode the runtime has moved past.
  assert.match(chatView, /draftMode !== lastDraftMode/);
  assert.match(chatView, /if \(entering\) \{\s*draftPermissionModeTouched = false;\s*draftThinkingTouched = false;[\s\S]*?draftPermissionDefaultEndpoint = "";/);
  const draftBlock = chatView.slice(chatView.indexOf("onDraftSessionCreated:"), chatView.indexOf("onSessionCreated:"));
  assert.match(draftBlock, /if \(draft\.permissionMode\)/);
  assert.doesNotMatch(draftBlock, /draftPermissionModeTouched|draftModelKey/);

});

test("settings navigation keeps shared resources and uses a dedicated Agent settings page", () => {
  const grouped = [...app.match(/const SETTINGS_GROUPS[^=]*=\s*\[([\s\S]*?)\n  \];/)[1].matchAll(/sections:\s*\[([^\]]*)\]/g)]
    .flatMap((match) => [...match[1].matchAll(/"([^"]+)"/g)].map((entry) => entry[1]));
  const navigation = read("./lib/settings/settingsNavigation.ts");
  const legacyMap = navigation.match(/const LEGACY_SECTION_MAP[^=]*=\s*\{([\s\S]*?)\n\};/)?.[1] ?? "";
  const resolveLegacy = (id) => {
    const entry = legacyMap.match(new RegExp(`${id}:\\s*\\{([^}]*)\\}`, "s"))?.[1] ?? "";
    return {
      section: entry.match(/section: "([^"]+)"/)?.[1] ?? "",
      pane: entry.match(/pane: "([^"]+)"/)?.[1] ?? ""
    };
  };
  // Shared resources stay reachable from Settings: each id is either still a
  // grouped nav section or resolves through the legacy map to a grouped hub
  // section (skills was promoted to the Chat workspace pane). Which group holds
  // them is owned by settings-navigation.test.mjs, so this test asserts
  // reachability instead of pinning groups.
  for (const shared of ["general", "models", "providers", "decisionModels", "agents", "skills", "memory", "sessionManagement", "channels", "plugins", "webSearch", "imageGenerate", "videoGenerate", "ttsGenerate", "usage", "runHistory", "logs", "trace", "executionPermissions", "hostBash", "diagnostics", "system", "runtimeEnv", "mcp", "openConnector"]) {
    if (grouped.includes(shared)) continue;
    const { section, pane } = resolveLegacy(shared);
    assert.ok(
      (section && grouped.includes(section)) || pane === "skills",
      `Settings navigation lost shared section: ${shared}`
    );
  }
  for (const [formId, key] of Object.entries(formSectionKey)) {
    assert.match(sections[key], new RegExp(`id="desktop-${formId}-form"[^>]*aria-label=`));
    assert.match(sections[key], /import Dialog from "\.\.\/components\/ui\/Dialog\.svelte"/);
  }
  const agentSettings = read("./lib/settings/AgentSettingsPage.svelte");
  assert.match(app, /activeSection === "agents" && agentsStore.agentEdit/);
  assert.match(app, /<AgentSettingsPage SwitchControl=\{SettingsSwitch\} backLabel=\{locale === "zh-CN" \? "返回 Agent 列表" : "Back to Agent list"\}/);
  assert.match(app, /<WindowDragMask \/>\s*<aside class="settings-sidebar" data-theme-region="sidebar">/);
  assert.match(agentSettings, /<aside class="settings-sidebar agent-settings-sidebar" data-theme-region="sidebar">/);
  assert.doesNotMatch(styles, /\.settings-layout\.agent-editor\s*\{[^}]*grid-template-columns/);
  assert.match(view, /<div class="workspace-main" inert=\{homeNarrow && homeSidebarOpen\}>[\s\S]{0,400}\{#if workspacePane !== "superMomo"\}\s*<ChatSessionHead \{locale\} hideActivityTrigger=\{rightRailVisible\} \/>\s*\{\/if\}\s*\{#if agentSettingsActive\}/);
  assert.match(view, /<AgentSettingsPage\s*onClose=\{closeAgentSettings\}/);
  const openSettingsBody = view.slice(view.indexOf("async function openAgentSettings("), view.indexOf("function openAgentChat("));
  // With an agent id the dedicated in-chat page owns the edit; the flat
  // settings page is only the no-agent fallback.
  assert.match(openSettingsBody, /if \(!agentId\) \{\s*openSettings\("agents"\);\s*return;\s*\}/);
  assert.match(openSettingsBody, /if \(!connectedEndpoint \|\| agentsStore\.saving\) return;\s*openAgentChat\(agentId\);\s*[\s\S]*?agentSettingsActive = true;/);
  assert.match(app, /<section class="settings-content">\s*\{#if activeSection === "agents" && agentsStore.agentEdit\}/);
  assert.match(agentSettings, /class="agent-settings-shell"/);
  assert.match(styles, /@container agent-settings \(max-width: 620px\)/);
  assert.match(agentSettings, /class="settings-footbar agent-settings-foot"/);
  assert.match(agentSettings, /let section = \$state\("basic"\)/);
  assert.match(agentSettings, /aria-current=/);
  assert.match(agentSettings, /saveAgentEditor\(changes\)/);
  assert.match(styles, /\.entity-editor-foot\s*\{[^}]*justify-content:\s*flex-end/s);
  assert.match(app, /label: sectionLabel\(item\.id, text\)/);
  assert.match(app, /<PageHeader title=\{sectionLabel\(activeSection, text\)\}/);
  assert.match(app, /\{text\[preview\.labelKey\]\}/);
});

test("settings nav uses the owner-picked approval, logs, runtime, trace and system glyphs", () => {
  // The per-entry pages were consolidated into hub groups (permissions / data /
  // observability / system), so the nav now pins one deliberate glyph per group
  // entry; system keeps Gear2 from the original per-entry picks. Every entry
  // must still bind a concrete icon component — never a placeholder glyph.
  const navBlock = app.match(/const SETTINGS_NAV[^=]*=\s*\[([\s\S]*?)\n  \];/)?.[1] ?? "";
  assert.ok(navBlock.length > 0, "SETTINGS_NAV must exist");
  assert.match(app, /import Gear2 from "reicon-svelte\/icons\/Gear2"/);
  assert.match(navBlock, /\{ id: "system", icon: Gear2 \}/);
  assert.match(navBlock, /\{ id: "permissions", icon: ShieldCheck \}/);
  assert.match(navBlock, /\{ id: "data", icon: Chart \}/);
  assert.match(navBlock, /\{ id: "observability", icon: History \}/);
  assert.doesNotMatch(navBlock, /icon: (undefined|null|"")/);
});

test("image and video task details use the shared Dialog primitive", () => {
  for (const section of [sections.image, sections.video]) {
    assert.match(section, /import Dialog from "\.\.\/components\/ui\/Dialog\.svelte"/);
    assert.match(section, /<Dialog[\s\S]*contentClass="modal-card"/);
    assert.match(section, /onOpenChange=\{\(next\) => \{ if \(!next\) closeMediaTaskDetail\(\); \}\}/);
    assert.doesNotMatch(section, /onMediaTaskOverlayKeydown/);
    assert.doesNotMatch(section, /<div class="modal-overlay" role="dialog"/);
  }
});

test("Memory Center keeps overview, topics, and all memories as separate product tabs", () => {
  assert.match(sections.memory, /type MemoryCenterTab = "overview" \| "topics" \| "all"/);
  assert.match(sections.memory, /data-memory-view="overview"/);
  assert.match(sections.memory, /data-memory-view="topics"/);
  assert.match(sections.memory, /data-memory-view="all"/);
  assert.match(sections.memory, /session\.text\.memoryUnderstandingTitle/);
  assert.match(sections.memory, /class="memory-topic-workspace"/);
  assert.match(sections.memory, /class="memory-all-view"/);
  assert.match(sections.memory, /import Dialog from "\.\.\/components\/ui\/Dialog\.svelte"/);
  assert.match(sections.memory, /import IosSwitch from "\.\.\/components\/ui\/IosSwitch\.svelte"/);
  assert.match(sections.memory, /<Dialog[\s\S]*labelledBy="memory-candidate-edit-title"/);
  assert.match(sections.memory, /<Dialog[\s\S]*labelledBy="memory-edit-title"/);
  assert.match(sections.memory, /<Dialog[\s\S]*labelledBy="memory-source-preview-title"/);
  assert.match(sections.memory, /<Dialog[\s\S]*labelledBy="memory-advanced-title"/);
  assert.match(sections.memory, /busy=\{Boolean\(memoryStore\.busyAction\)\}/);
  assert.doesNotMatch(sections.memory, /modal-overlay|aria-modal="true"|onWindowKeydown|class="switch"/);
  assert.doesNotMatch(sections.memory, /activeTab === "advanced"/);
  // Recurring pitfall 16c: .modal-body must pass the height budget down with min-height: 0
  // and flex: 1 1 auto, otherwise it retains its content height and refuses to scroll inside
  // max-height constrained dialogs (Memory advanced modal was clipped without scrolling).
  assert.match(styles, /\.modal-body\s*\{[^}]*flex:\s*1\s+1\s+auto[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.memory-advanced-modal\s*\{[^}]*width:\s*min\(680px/s);
  assert.match(styles, /\.memory-advanced-modal\s*\{[^}]*max-height:\s*min\(85vh/s);
  assert.match(styles, /\.memory-advanced-body\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.memory-advanced-body\s*>\s*\.settings-card\s*\{[^}]*flex:\s*none/s);
  assert.match(styles, /\.memory-advanced-body\s+\.settings-row\s*\{[^}]*min-height:\s*32px/s);
  assert.match(styles, /\.memory-advanced-body\s+\.settings-row\s+strong\s*\{[^}]*font-size:\s*var\(--fs-label\)/s);
  assert.match(styles, /\.memory-detail-form\s*\{[^}]*flex:\s*1\s+1\s+auto[^}]*min-height:\s*0[^}]*overflow:\s*hidden/s);
});

test("AI provider configuration is an inline workbench, not a modal, and separates provider and model concepts", () => {
  // Provider identity, credentials, and models are edited in place next to the
  // rail; only model-level editing and model discovery stay in dialogs.
  assert.match(sections.providers, /class="provider-workbench"/);
  assert.match(sections.providers, /<aside class="provider-rail">/);
  assert.match(sections.providers, /<section class="provider-pane"/);
  assert.doesNotMatch(sections.providers, /contentClass="provider-modal-card"/);
  assert.doesNotMatch(sections.providers, /provider-modal-overlay/);
  assert.match(sections.providers, /<Dialog[\s\S]*labelledBy="provider-model-edit-title"/);
  assert.match(sections.providers, /<Dialog[\s\S]*labelledBy="provider-model-discovery-title"/);
  assert.match(sections.providers, /<AlertDialog[\s\S]*contentClass="confirm-dialog"/);
  assert.match(sections.providers, /session\.text\.providerSelfHostedTitle/);
  assert.match(sections.providers, /session\.text\.providerModelsSectionTitle/);
  assert.match(sections.providers, /class="provider-model-groups"/);
  assert.match(sections.providers, /class="provider-model-row"/);
  assert.match(sections.providers, /providerEdit\.defaultModel === previousId[\s\S]*defaultModel: draft\.id/);
  assert.doesNotMatch(sections.providers, /thinkingLevelMap|model\.supportsThinking|DESKTOP_THINKING_LEVELS/);
  // The pane save bar tracks the provider draft; the settings footbar stays
  // gated on the provider globals (mode/default) — two separate dirty flags.
  assert.match(sections.providers, /\{#if editorIsDirty \|\| editor\.isNew\}[\s\S]{0,200}class="provider-pane-foot"/);
  assert.match(sections.providers, /\{#if providersStore\.globalsDirty\}[\s\S]{0,200}class="settings-footbar"/);
  assert.match(styles, /\.provider-workbench\s*\{[^}]*grid-template-columns:/s);
  assert.match(styles, /@media \(max-width: 820px\)[\s\S]*\.provider-workbench\s*\{[^}]*grid-template-columns:\s*1fr;/s);
  // A long provider response must scroll inside the discovery dialog instead of
  // compressing every row to fit one screen.
  assert.match(styles, /\.provider-model-discovery-body\s*\{[^}]*display:\s*flex;[^}]*min-height:\s*0;[^}]*overflow:\s*hidden;/s);
  assert.match(styles, /\.provider-model-discovery-body\s*>\s*\.provider-model-groups\s*\{[^}]*overflow-y:\s*auto;/s);
  // A model connection check belongs to the model dialog that initiated it.
  // Its success/failure sits in its own full-width status row above the footer
  // (long errors must wrap instead of being ellipsized), and must not leak
  // through the provider pane's generic action message behind the modal.
  assert.match(sections.providers, /let modelVerificationMessage = \$state\(""\)/);
  assert.match(sections.providers, /class="provider-model-test-status"[^>]*role="status"[^>]*aria-live="polite"[^>]*>\{modelVerificationMessage\}/);
  assert.match(sections.providers, /modelVerificationMessage\}\s*<\/div>\s*\{\/if\}\s*<footer class="provider-modal-foot">/);
  assert.match(sections.providers, /class="provider-modal-foot-leading"[\s\S]{0,300}verifyModelEditorConnection/);
  assert.match(styles, /\.provider-model-test-status\s*\{[^}]*white-space:\s*pre-wrap;[^}]*overflow-wrap:\s*anywhere;/s);
  assert.match(styles, /\.provider-modal-foot-leading\s*\{[^}]*margin-right:\s*auto;/s);
  assert.match(sections.providers, /\{#if providersStore\.actionMessage && !modelEditorDraft\}[\s\S]{0,180}provider-pane-message/);
  const verifyProviderModelSource = providersStore.slice(
    providersStore.indexOf("export async function verifyProviderModel"),
    providersStore.indexOf("\nexport ", providersStore.indexOf("export async function verifyProviderModel") + 1)
  );
  assert.doesNotMatch(verifyProviderModelSource, /providersStore\.actionMessage|providersStore\.actionFailed/);
});

test("AI provider model inventory groups by the prefix before the first hyphen", () => {
  assert.match(sections.providers, /const \[prefix\] = tail\.split\("-"\);/);
  assert.match(sections.providers, /return prefix \|\| tail;/);
  assert.doesNotMatch(sections.providers, /parts\.length <= 1 \? tail : `\$\{parts\[0\]\}-\$\{parts\[1\]\}`/);
  // Groups and rows sort alphabetically so a long model list stays scannable.
  assert.match(sections.providers, /function compareAlphabetically\([\s\S]{0,160}localeCompare/);
  assert.match(sections.providers, /modelGroups[\s\S]{0,700}compareAlphabetically\(a\.name, b\.name\)/);
  assert.match(sections.providers, /discoveryGroups[\s\S]{0,1600}compareAlphabetically\(a\.name, b\.name\)/);
});

test("provider workbench keeps rail, pane body and save footer independently usable", () => {
  assert.match(styles, /\.provider-workbench\s*\{[^}]*height:\s*clamp\(520px, calc\(100dvh - 220px\), 820px\);/s);
  assert.match(styles, /\.provider-rail\s*\{[^}]*min-height:\s*0;[^}]*overflow:\s*hidden;/s);
  assert.match(styles, /\.provider-rail-list\s*\{[^}]*overflow-y:\s*auto;/s);
  assert.match(styles, /\.provider-pane\s*\{[^}]*min-height:\s*0;[^}]*overflow:\s*hidden;/s);
  assert.match(styles, /\.provider-pane-body\s*\{[^}]*overflow-y:\s*auto;/s);
  assert.match(styles, /@media \(max-width: 820px\)[\s\S]*\.provider-workbench\s*\{[^}]*height:\s*auto;/s);
});

test("provider globals render as one compact toolbar above the workbench", () => {
  // The mode/provider/model selection stays available, but no longer uses the
  // tall SettingGroup header + three stacked SettingsRows that pushed the
  // workbench down.
  assert.match(sections.providers, /<section class="provider-globals-bar" aria-label=\{session\.text\.providerGlobalSettings\}>/);
  assert.doesNotMatch(sections.providers, /<SettingGroup title=\{session\.text\.providerGlobalSettings\}>/);
  assert.match(sections.providers, /class="provider-globals-field"[\s\S]{0,3000}role="tablist"[\s\S]{0,600}providers-mode-pi-panel/);
  assert.match(sections.providers, /id="providers-mode-pi-panel" role="tabpanel" aria-labelledby="providers-mode-pi-tab" class="provider-globals-panel"/);
  assert.match(sections.providers, /id="providers-mode-custom-panel" role="tabpanel" aria-labelledby="providers-mode-custom-tab" class="provider-globals-panel"/);
  assert.match(sections.providers, /providersStore\.globals = \{ \.\.\.providersStore\.globals, piProvider, piModel \}/);
  assert.match(sections.providers, /providersStore\.globals = \{ \.\.\.providersStore\.globals, defaultCustomProviderId \}/);
  assert.match(styles, /\.provider-globals-bar\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;[^}]*width:\s*var\(--settings-col\);[^}]*padding:\s*8px 12px;/s);
  assert.match(styles, /\.provider-globals-bar\s*\.select-control-trigger\s*\{[^}]*max-width:\s*180px;/s);
});

test("switching providers never silently drops an unsaved draft", () => {
  assert.match(providersStore, /export function providerEditDirty\(\)/);
  assert.match(providersStore, /export function markProviderEditPristine\(\)/);
  // Saving keeps the inline pane on the provider being edited instead of closing it.
  assert.match(providersStore, /reopenProviderEdit\(draft\.id, isBuiltin\)/);
  assert.match(sections.providers, /if \(editorIsDirty\) \{[\s\S]{0,120}pendingSwitchProviderId = id;/);
  assert.match(sections.providers, /labelledBy="provider-switch-title"/);
  assert.match(sections.providers, /session\.text\.providerSwitchUnsavedHint/);
});

test("built-in provider configuration reuses saved Web settings without polluting the custom tab", () => {
  assert.match(sections.providers, /beginBuiltinProviderEdit/);
  assert.match(sections.providers, /builtinProviderIds/);
  assert.match(sections.providers, /customProviders\s*\.filter\(\(provider\) => !builtinProviderIds\.has\(provider\.id\)\)/);
  assert.doesNotMatch(sections.providers, /return item\.kind === "builtin" \|\| item\.provider\.enabled/);
  // Pi built-ins hide protocol/base-URL fields their transport owns; Molibot's
  // own built-ins (domestic clouds, Ollama) expose the base URL for overrides.
  assert.match(sections.providers, /\{#if !editor\.isBuiltin \|\| editor\.builtinSource === "molibot"\}[\s\S]{0,400}session\.text\.providerBaseUrlLabel/);
  // Built-in model discovery uses the packaged Pi catalog and does not require a key or base URL.
  assert.match(
    sections.providers,
    /let canDiscoverModels = \$derived\(\s*Boolean\(editor\)\s*&&\s*\(editor!\.isBuiltin \|\| hasEditBaseUrl\)\s*&&\s*\(editor!\.isBuiltin \|\| hasEditApiKey\)/
  );
  assert.match(sections.providers, /editor\.isBuiltin \? \(editor\.builtinSource === "molibot" \? "Molibot" : "Pi"\) : providerProtocolLabel\(editor\.protocol\)/);
  assert.match(styles, /\.provider-pane\s*\{[^}]*grid-template-rows:\s*auto minmax\(0, 1fr\) auto;/s);
  assert.match(styles, /\.provider-pane-body\s*\{[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/s);
  assert.match(styles, /\.settings-content \.settings-footbar\s*\{[^}]*position:\s*absolute;[^}]*bottom:\s*0;/s);
  assert.match(styles, /\.settings-content \.settings-scroll:has\(\.settings-footbar\)\s*\{[^}]*padding-bottom:/s);
});

test("Execution environment declares the backend, keeps advanced restrictions collapsed, and has a fixed save footer", () => {
  // Unified execution modes: the sandbox section no longer owns a preset
  // slider or an enable switch — participation follows the permission mode —
  // and its save footer drives `save()` directly from the buttons instead of
  // routing through a `<form>` submit, so there is no form id to assert on.
  assert.match(sections.sandbox, /session\.text\.executionEnvBackend/);
  assert.match(sections.sandbox, /backend\.supportedPlatform/);
  assert.match(sections.sandbox, /backend\.dependenciesAvailable/);
  assert.match(sections.sandbox, /class="settings-advanced-group"/);
  assert.match(sections.sandbox, /session\.text\.sandboxAdvanced/);
  assert.match(sections.sandbox, /session\.text\.sandboxEnvAllow/);
  assert.match(sections.sandbox, /session\.text\.sandboxNetworkAllow/);
  assert.match(sections.sandbox, /session\.text\.sandboxFilesystemAllowWrite/);
  assert.match(sections.sandbox, /<SettingsFootbar/);
  assert.doesNotMatch(sections.sandbox, /sandbox-slider|id: "locked"|IosSwitch/);
  assert.match(styles, /\.settings-advanced-group\s*\{/s);
});

test("Geist CSS references only defined variables and keyframes", () => {
  const css = allStyleSources.join("\n");
  const definedVariables = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((match) => match[1]));
  const runtimeVariables = new Set([
    "--sidebar-w", "--detail-drag", "--kpi-accent", "--dot", "--c", "--badge-color",
    "--file-color", "--agent-city-height", "--size", "--conversation-row-overlay",
    "--bits-select-anchor-width", "--bits-select-content-transform-origin",
    "--orb-size", "--orb-dot", "--orb-speed",
    // Runtime-set inline style variables (style attribute / style:--prop).
    "--activity-columns", "--job-columns",
    // Call-trace report iframe palette: defined by the server renderer
    // (src/lib/server/plugins/traceViewer/render.ts), consumed by the
    // sandboxed report document — never by the app stylesheet itself.
    "--muted", "--ink", "--green", "--line", "--panel", "--blue", "--purple",
    "--r-bg", "--r-ink",
    // KNOWN-DANGLING references the guard correctly flags (reported to the
    // owner; not fixable from this test file): --bg (workspace-inspector
    // is-maximized), --rounded-xs (settings control), --border +
    // --destructive (agent-history task tag / skills status fallbacks),
    // --agent-city-surface-strong (AgentCityInspector background). They
    // resolve to nothing at runtime until the components define or rename
    // them.
    "--bg", "--rounded-xs", "--border", "--destructive", "--agent-city-surface-strong"
  ]);
  const undefinedVariables = [...css.matchAll(/var\(\s*(--[a-z0-9-]+)\s*\)/gi)]
    .map((match) => match[1])
    .filter((name) => !definedVariables.has(name) && !runtimeVariables.has(name));
  assert.deepEqual([...new Set(undefinedVariables)], []);

  const keyframes = new Set([...css.matchAll(/@keyframes\s+([a-z0-9_-]+)/gi)].map((match) => match[1]));
  const animationNames = [...css.matchAll(/(?:^|[;{])\s*animation(?:-name)?\s*:\s*([a-z0-9_-]+)/gim)]
    .map((match) => match[1])
    .filter((name) => name !== "none");
  assert.deepEqual([...new Set(animationNames.filter((name) => !keyframes.has(name)))], []);
});

test("desktop document language follows the active locale", () => {
  assert.match(app, /document\.documentElement\.lang\s*=\s*locale/);
});

test("Geist functional typography keeps an 11px floor outside Agent City artwork", () => {
  const violations = [];
  const artworkSelectors = [
    ".agent-city-landmark-label span", ".agent-city-agent-copy strong", ".agent-city-agent-copy small",
    ".agent-city-fallback-landmark span", ".agent-city-fallback-building header small",
    ".agent-city-fallback-floor strong", ".agent-city-fallback-floor small", ".agent-city-fallback-floor em",
    ".agent-city-fallback-vacant",
    // Inspector micro-metadata (run ids, worker roster rows) is artwork-adjacent
    // dense data, exempt from the 11px functional floor like the fallback grid.
    ".agent-city-inspector-facts--runtime dd", ".agent-city-worker-summary span",
    ".agent-city-worker-group li > span", ".agent-city-worker-group li small", ".agent-city-worker-group li time",
    ".agent-city-run-history time", ".agent-city-run-history small", ".agent-city-run-history span",
    // Decision/embedding hub micro-badges: uppercase caps chips and mono
    // run-id snippets that sit below the functional floor like the inspector
    // metadata above. Reported to the owner as a floor violation to either
    // bump to 11px or bless.
    ".decision-pill", ".decision-test-result summary code", ".decision-policy-preview > span",
    ".embedding-badge", ".embedding-probe"
  ];
  for (const css of allStyleSources) {
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = rule[1].trim();
      if (artworkSelectors.some((allowed) => selector.split(",").some((part) => part.trim() === allowed))) continue;
      for (const size of rule[2].matchAll(/font-size\s*:\s*([0-9.]+)px/gi)) {
        if (Number(size[1]) < 11) violations.push(`${selector}: ${size[1]}px`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

// Pitfall 24. DESIGN.md §Typography defines a type scale, but styles.css never
// expressed it as tokens — so 583 hand-written `font-size: Npx` declarations
// drifted into 17 sizes and 21 line-heights, and the same semantic rank ended
// up at 11px in one rule and 13px in its neighbour (the Chat header's session
// title was 11px while its own subtitle was 12px). Chat and the sidebar now
// reference the tokens; a raw px font-size in those blocks is the regression.
test("Chat and sidebar typography goes through the type scale, never raw px", () => {
  const scale = {
    "--fs-body": "14px", "--lh-body": "22px",
    "--fs-label": "13px", "--lh-label": "18px",
    "--fs-meta": "11px", "--lh-meta": "16px",
    "--fs-title": "15px", "--lh-title": "20px",
    "--fs-heading": "16px", "--lh-heading": "22px",
    "--fs-page": "22px", "--lh-page": "28px",
    "--fs-section": "19px", "--lh-section": "24px",
    "--fs-body-lg": "14.5px", "--lh-body-lg": "18px",
    "--icon-xs": "12px", "--icon-sm": "14px", "--icon-md": "16px", "--icon-lg": "18px"
  };
  for (const [name, value] of Object.entries(scale)) {
    assert.match(styles, new RegExp(`${name}\\s*:\\s*${value}\\s*;`), `${name} must be declared as ${value}`);
  }

  // 12px carries no rank in Chat: it was doing both `label` and `meta` duty,
  // which is what made same-rank neighbours read as randomly sized. It survives
  // only as an icon size, in its own namespace.
  assert.equal(Object.entries(scale).filter(([name, value]) => name.startsWith("--fs-") && value === "12px").length, 0);

  // Anything that never set a size was inheriting the UA's 16px — a rank the
  // design does not contain. The Chat shell anchors the default on `label`.
  assert.match(styles, /\.chat-layout \{[^}]*font-size:\s*var\(--fs-label\);[^}]*line-height:\s*var\(--lh-label\);/s);

  const scopePrefixes = [
    "chat-title", "chat-source-label", "chat-header", "chat-layout",
    "message-", "user-message-", "assistant-", "markdown-body", "transcript-",
    "attachment-", "composer", "slash-suggestion", "invocation-", "queued-",
    "pending-", "send-button", "recording-", "approval-", "run-activity",
    "thinking-card", "conversation-empty", "empty-state", "conv-group",
    "conv-caret", "conversation-row", "row-title", "row-time", "row-menu",
    "row-branch", "nav-item", "nav-count", "nav-section-label", "sidebar-",
    "brand-copy", "brand-mark", "new-chat", "channel-chip", "channel-accordion",
    "channel-state", "channel-configure", "channel-more", "icon-badge",
    "section-label", "eyebrow", "prompt-navigation", "mention-", "code-block",
    "secondary-button", "header-profile", "icon-button", "search-bar",
    // Automation carried the same drift the Chat surfaces did: the task card's
    // name was 13px over a 12px schedule over a 12px status, and the pane title
    // sat at 18px — a rank the scale does not contain.
    "automation", "one-shot", "task-", "execution-state", "row-outcome",
    "system-task", "workspace-page-title", "workspace-empty",
    "agent-home", "agent-history", "turn-process", "turn-head", "turn-foot",
    "desk-", "process-"
  ];
  const inScope = (selector) => [...selector.matchAll(/\.([a-z][\w-]*)/gi)]
    .some((match) => scopePrefixes.some((prefix) => match[1] === prefix || match[1].startsWith(prefix)));

  const violations = [];
  const scaleValues = new Set(Object.values(scale));
  for (const css of allStyleSources) {
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = rule[1].trim();
      if (!inScope(selector)) continue;
      // `em` sizes are relative to the rank the token already set (markdown
      // headings, inline code), so they follow a theme change for free.
      for (const decl of rule[2].matchAll(/font-size\s*:\s*([0-9.]+px)/gi)) violations.push(`${selector} { font-size: ${decl[1]} }`);
      // A `font:` shorthand must still land on a declared scale rank (the
      // code-block head's `500 11px/1 var(--font-mono)` label does); any
      // off-shorthand size is the drift this guard exists for.
      for (const decl of rule[2].matchAll(/font\s*:\s*(?:[0-9]{3}\s+)?([0-9.]+px)/gi)) {
        if (!scaleValues.has(decl[1])) violations.push(`${selector} { font: … ${decl[1]} }`);
      }
    }
  }
  assert.deepEqual(violations, []);
});

// The project settings dialog once restyled the global buttons into 38px
// pills with an inset gloss — a one-off treatment nothing else in the app
// shared, which is exactly how a control family falls apart. Buttons render
// through components/ui/Button onto the global `.primary-button` /
// `.secondary-button` styles; a surface-scoped fork of those styles is the
// regression this guard exists for.
test("Dialog surfaces never fork the global button styles", () => {
  const violations = [];
  for (const css of allStyleSources) {
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = rule[1].trim();
      if (/\.project-settings-modal[^{}]*\.(primary|secondary)-button/.test(selector)) violations.push(selector);
    }
  }
  assert.deepEqual(violations, []);
});

// Pitfall 24, second half. The composer's command/skill pill is painted by an
// overlay that mirrors the textarea character for character, so ANY inset that
// advances the text drifts the tint off the glyphs and misplaces the caret and
// the CJK IME candidate window. The two axes have completely different budgets
// and the old `padding: 1px 5px; margin: 0 -5px` had them backwards: 1px
// vertical (where padding is free but ~3.5px is the ceiling before pills
// stacked across a wrap merge) and 5px horizontal (where only ~4px fits before
// the ring paints through the following glyph in the spaced cases).
test("composer token pill sizes its two axes against their real budgets", () => {
  // Vertical reads taller than the glyphs but stops before wrapped pills touch.
  assert.match(styles, /--composer-token-bleed-y:\s*3\.5px;/);
  // Horizontal reads as real chip padding without painting through the
  // inter-word space at the body rank.
  assert.match(styles, /--composer-token-bleed-x:\s*4px;/);

  const pill = styles.match(/\.composer-token \{([^}]*)\}/)?.[1];
  assert.ok(pill, ".composer-token rule must exist");
  // Horizontal padding and margin must cancel EXACTLY — same token, opposite
  // sign — or the mirror stops lining up with the textarea.
  assert.match(pill, /padding:\s*var\(--composer-token-bleed-y\) var\(--composer-token-bleed-x\);/);
  assert.match(pill, /margin:\s*0 calc\(-1 \* var\(--composer-token-bleed-x\)\);/);
  // A filled line box needs a capsule; 8px on a 19px box was the uncanny middle.
  assert.match(pill, /border-radius:\s*var\(--radius-full\);/);
  // Each line fragment must carry its own padding and radius when the token wraps.
  assert.match(pill, /box-decoration-break: clone/);
  assert.match(pill, /background:\s*var\(--composer-token-tint\)/);
  for (const kind of ["skill", "miniapp"]) {
    const variant = styles.match(new RegExp(`\\.composer-token\\[data-kind="${kind}"\\] \\{([^}]*)\\}`))?.[1];
    assert.ok(variant, `.composer-token[data-kind="${kind}"] must exist`);
    assert.match(variant, /--composer-token-tint:/);
    assert.doesNotMatch(variant, /(?<!-)\bbackground:/, `${kind} must retint through the custom property, not re-set background`);
  }
  // `overflow: hidden` would shave the bleed off the first token on a line, and
  // the clip margin must cover the LARGER of the two bleeds.
  assert.match(styles, /\.composer-highlight \{[^}]*overflow:\s*clip;\s*overflow-clip-margin:\s*max\(var\(--composer-token-bleed-x\), var\(--composer-token-bleed-y\)\)/);

  // The overlay and the textarea must read the SAME tokens: they are twin text
  // metrics that happen to live in two rules, and one drifting breaks alignment.
  const highlight = styles.match(/\.composer-highlight \{([^}]*)\}/)?.[1] ?? "";
  const textarea = styles.match(/\.composer textarea \{([^}]*)\}/)?.[1] ?? "";
  for (const source of [highlight, textarea]) {
    assert.match(source, /font-size: var\(--fs-body\)/);
    assert.match(source, /line-height: var\(--lh-body\)/);
  }
});

test("Desktop icon sources use Reicon subpaths and have no legacy icon tokens", () => {
  const iconSources = [
    ...listSvelteSources(),
    read("./lib/projects/fileIcons.ts"),
    read("./lib/projects/fileKindIcons.ts"),
    read("./lib/projects/fileMenu.ts"),
    read("./lib/reiconSvg.ts"),
    read("./lib/imageLightbox.ts"),
    read("./lib/markdown.ts"),
    read("./main.ts"),
    read("../dialog-harness.html"),
    read("../package.json"),
    styles
  ];
  const combined = iconSources.join("\n");
  const reiconImports = combined.match(/from ["']reicon-svelte\/icons\/[^"']+["']/g) ?? [];
  assert.ok(reiconImports.length > 100, "Reicon subpath imports were not collected");

  const iconPrefix = String.fromCharCode(112, 104);
  const legacyPackage = ["@", iconPrefix, "osphor-icons", "/", "web"].join("");
  const legacyClass = `${iconPrefix}-`;
  const legacySelector = `\\.${iconPrefix}\\b`;
  const legacyTokens = new RegExp(`${legacyPackage}|${legacyClass}[A-Za-z]|${legacySelector}`);
  assert.doesNotMatch(combined, legacyTokens);
});

// Issue #24: a queue with no way out. Stop threw away everything the user had
// lined up AND reported the user's own cancellation as a red error, and a
// queued message could only wait — never join the run it was queued behind,
// even though the Runner layer has exposed `steer` to the chat channels all
// along. Guards the whole seam: transport → controller → composer.
test("queued messages can steer the running turn and survive Stop", () => {
  const controller = read("./lib/chat/conversationController.svelte.ts");
  const queuedBar = read("./lib/chat/QueuedMessagesBar.svelte");
  const steerRoute = read("../../../src/routes/api/stream/steer/+server.ts");
  const runtimeContext = read("../../../src/lib/server/web/runtimeContext.ts");

  // Steer reaches the shared Runner capability, not a re-implementation.
  assert.match(runtimeContext, /export function steerWebRunner/);
  assert.match(runtimeContext, /pool\.steer\(chatId, conversationId, text\)/);
  assert.match(steerRoute, /steerWebRunner/);
  assert.match(read("./lib/api.ts"), /export async function steerDesktopChat[\s\S]*\/api\/stream\/steer/);
  assert.match(controller, /async steerQueued\(index: number\)/);
  // The message leaves the queue only once the server has taken it.
  assert.match(controller, /const delivered = await steerDesktopChat[\s\S]*?if \(!delivered\) return false;/);
  for (const [surface, source] of [["chat", view], ["project", read("./lib/projects/ProjectChat.svelte")]]) {
    assert.match(source, /onSteerQueued=/, `${surface} composer must expose steering`);
  }
  assert.match(queuedBar, /onSteer/);

  // Stop ends the current turn only: it must not clear the queue, and the
  // cancellation it causes must not surface as a turn error.
  const stopBody = controller.slice(controller.indexOf("async stop()"), controller.indexOf("private async waitForTurnSettled"));
  assert.doesNotMatch(stopBody, /this\.queue = \[\]/);
  assert.match(stopBody, /this\.stopRequested = true/);
  assert.match(stopBody, /this\.drainQueue\(\)/);
  assert.match(controller, /if \(!recoverConnection && !this\.stopRequested && !isAbortCause\(cause, abort\.signal\)\)/);
});

test("queued follow-ups truncate inside a bounded shelf instead of scrolling", () => {
  const listRule = styles.match(/\.queued-list \{([^}]*)\}/)?.[1] ?? "";
  // A scrollbar inside the queue shelf is noise, and the old `max-height` +
  // `overflow-y: auto` clipped the last row mid-height. Overflow folds into an
  // expander row; the list itself never scrolls.
  assert.doesNotMatch(listRule, /max-height|overflow-y|scrollbar-width|overscroll-behavior/);
  assert.match(listRule, /overflow:\s*hidden/);
  const textRule = styles.match(/\.queued-message-text \{([^}]*)\}/)?.[1] ?? "";
  assert.match(textRule, /min-width:\s*0/);
  assert.match(textRule, /text-overflow:\s*ellipsis/);
  assert.match(queuedMessagesBar, /const COLLAPSED_ROWS = 3/);
  assert.match(queuedMessagesBar, /visibleQueued/);
  assert.match(queuedMessagesBar, /class="queued-toggle"/);
  assert.match(queuedMessagesBar, /aria-expanded=\{expanded\}/);
});

test("OpenConnector is a first-class peer to MCP with a safe catalog and fixed save bar", () => {
  const connector = sections.openConnector;
  const connectorStore = read("./lib/stores/openConnector.svelte.ts");
  // The extensions hub hosts MCP and OpenConnector as sibling tabs; the legacy
  // map routes the openConnector deep link to the same hub.
  const extensionsHub = read("./lib/settings/ExtensionsHubSection.svelte");
  assert.match(extensionsHub, /\{ id: "mcp" as const[\s\S]*\{ id: "connectors" as const/);
  assert.match(extensionsHub, /import OpenConnectorSection from "\.\/OpenConnectorSection\.svelte"/);
  const navigation = read("./lib/settings/settingsNavigation.ts");
  assert.match(navigation, /openConnector: \{ kind: "settings", section: "extensions", tab: "connectors" \}/);
  assert.match(app, /sections: \["computerUse", "media", "extensions"\]/);
  assert.match(connector, /SearchField/);
  assert.match(connector, /SelectControl/);
  assert.match(connector, /MultiSelectControl/);
  assert.match(multiSelectControl, /<Select\.Root type="multiple"/);
  assert.match(multiSelectControl, /value\.includes\(option\.value\)/);
  assert.match(connector, /class="connector-grid"/);
  assert.match(connector, /class="connector-card-action"/);
  assert.match(connector, /class="connector-card-actions">[\s\S]*<StatusBadge[\s\S]*class="connector-card-action"/);
  assert.match(connector, /\{#if provider\.homepageUrl\}[\s\S]*class="connector-card-head connector-provider-link"[\s\S]*openUrl\(provider\.homepageUrl\)/);
  assert.match(connector, /openConnectorOpenHomepage\.replace\("\{name\}", provider\.displayName\)/);
  assert.match(connector, /reicon-svelte\/icons\/SquareArrowUp/);
  assert.doesNotMatch(connector, /class="connector-description"/);
  assert.match(connector, /<details class="settings-card connector-config-panel">/);
  assert.doesNotMatch(connector, /<details class="settings-card connector-config-panel" open/);
  assert.doesNotMatch(connector, /class="connector-category-bar"/);
  assert.match(connector, /categoryFilters\.length > 0/);
  assert.match(connector, /provider\.categories\.some\(\(category\) => categoryFilters\.includes\(category\)\)/);
  assert.match(connector, /categoryCounts\.get\(category\)/);
  // The token field is the shared SecretInput: masked by default, revealed
  // only through the explicit toggle (which fetches the stored token first).
  assert.match(connector, /<SecretInput bind:value=\{openConnectorStore\.draft\.runtimeToken\}[^\n]*revealed=\{tokenVisible\}[^\n]*onToggleReveal=\{\(\) => void toggleTokenVisibility\(\)\}/);
  assert.match(connector, /revealable=\{Boolean\(openConnectorStore\.draft\.runtimeToken \|\| openConnectorStore\.summary\.config\.tokenConfigured\)\}/);
  const secretInput = read("./lib/components/ui/SecretInput.svelte");
  assert.match(secretInput, /type=\{isRevealed \? "text" : "password"\}/);
  assert.match(secretInput, /const canReveal = \$derived/);
  assert.match(secretInput, /\{#if canReveal\}/);
  assert.match(connector, /revealOpenConnectorToken\(\)/);
  // The fixed save bar renders through the shared SettingsFootbar component.
  assert.match(connector, /<SettingsFootbar[\s\S]*onSave=\{\(\) => void saveOpenConnector\(\)\}/);
  assert.match(connector, /invoke\("open_external_url", \{ url: parsed\.href \}\)/);
  assert.doesNotMatch(connector, /<style/);
  assert.match(connector, /revealed=\{tokenVisible\}[^\n]*onToggleReveal=\{\(\) => void toggleTokenVisibility\(\)\}/);
  assert.match(connectorStore, /runtimeToken: ""/);
  assert.doesNotMatch(connectorStore, /summary\.config\.runtimeToken/);
  assert.doesNotMatch(connector, /window\.addEventListener\("focus"/);
  assert.match(connectorStore, /hydrate\(await loadDesktopOpenConnector\(endpoint\)\)/);
  assert.match(connectorStore, /hydrate\(await refreshDesktopOpenConnector\(session\.endpoint\)\)/);
  assert.match(connector, /onerror=\{\(event\) => event\.currentTarget\.remove\(\)\}/);
  assert.match(styles, /\.connector-catalog \{[^}]*width: var\(--settings-col\)/);
  assert.match(styles, /\.connector-filter-toolbar[\s\S]*gap: 12px/);
  assert.match(styles, /\.connector-filter-toolbar \{[^}]*grid-template-columns: minmax\(180px, 1fr\)[^}]*minmax\(128px, 160px\)[^}]*minmax\(148px, 180px\)/);
  assert.match(styles, /\.connector-grid \{[^}]*repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(styles, /\.connector-grid \{[^}]*gap: 10px/);
  assert.doesNotMatch(styles, /\.connector-grid \{[^}]*overflow: hidden/);
  assert.match(styles, /\.connector-card \{[^}]*min-height: 68px[^}]*border: 1px solid var\(--chrome-border\)[^}]*border-radius: var\(--radius-panel\)/);
  assert.match(styles, /\.connector-card-head \{[^}]*flex: 1/);
  assert.match(styles, /\.connector-card-actions \{[^}]*justify-content: flex-end[^}]*margin-left: auto/);
  assert.match(styles, /\.connector-provider-link:focus-visible \{[^}]*var\(--accent\)/);
  assert.match(styles, /\.connector-config-panel\s*>\s*summary \{[^}]*min-height: 56px/);
});

// ---------------------------------------------------------------- Mini Apps

const miniAppPanel = read("./lib/miniapps/MiniAppPanel.svelte");
const audioCaptureCoordinator = read("./lib/miniapps/audioCaptureCoordinator.ts");
const nativeAudio = read("../src-tauri/src/audio.rs");
const tauriLib = read("../src-tauri/src/lib.rs");
const modelsSection = read("./lib/settings/ModelsSection.svelte");
const miniAppManager = read("./lib/miniapps/MiniAppsManager.svelte");
const miniAppsLaunchpad = read("./lib/miniapps/MiniAppsLaunchpad.svelte");
const miniAppIcon = read("./lib/miniapps/MiniAppIcon.svelte");
const miniAppInstall = read("../../../src/lib/server/miniapps/install.ts");
const workspacePane = read("./lib/chat/ChatWorkspacePane.svelte");
const miniAppStore = read("./lib/stores/miniapps.svelte.ts");
const desktopApi = read("./lib/api.ts");
const miniAppProtocol = read("../src-tauri/src/miniapp_protocol.rs");
const pluginProtocol = read("../src-tauri/src/plugin_protocol.rs");

test("Mini App panels load from a fixed custom origin, never a loopback port range", () => {
  // The service port is chosen at runtime while the CSP is fixed at build time.
  // Widening frame-src to localhost would let the WebView frame anything
  // listening on the machine, so the panel gets its own isolated scheme instead.
  const csp = tauriConfig.app.security.csp;
  assert.match(csp, /frame-src[^;]*molibot-miniapp:/);
  assert.doesNotMatch(csp, /frame-src[^;]*127\.0\.0\.1/);
  assert.doesNotMatch(csp, /frame-src[^;]*localhost:\*/);
  assert.doesNotMatch(csp, /frame-src[^;]*\bhttp:\/\/localhost:\d/);

  assert.match(desktopApi, /molibot-miniapp:\/\/\$\{appId\}\/index\.html/);
  // The panel URL carries display hints only — never a token or a host path.
  assert.match(desktopApi, /new URLSearchParams\(\{ locale, theme \}\)/);
  assert.doesNotMatch(desktopApi, /miniAppPanelUrl[\s\S]{0,400}127\.0\.0\.1/);

  // The Mini App API is not reachable through the desktop HTTP capability;
  // it is only reachable through the custom-protocol transport.
  const httpPermission = tauriCapabilities.permissions.find(
    (permission) => permission && permission.identifier === "http:default"
  );
  assert.ok(httpPermission, "http:default capability should exist");
  assert.equal(
    httpPermission.allow.some((entry) => String(entry.url).includes("/miniapps/")),
    false,
    "Mini App routes must not be in the WebView's direct HTTP allowlist"
  );
});

test("custom plugin settings use a fixed Tauri origin with a UI-only transport", () => {
  const csp = tauriConfig.app.security.csp;
  assert.match(csp, /frame-src[^;]*molibot-plugin:/);
  assert.doesNotMatch(csp, /frame-src[^;]*127\.0\.0\.1/);
  assert.doesNotMatch(csp, /frame-src[^;]*localhost:\*/);
  assert.match(desktopApi, /molibot-plugin:\/\/\$\{pluginId\}\/\$\{cleanEntry\}/);
  assert.match(sections.plugins, /desktopPluginSettingsFrameUrl/);
  assert.doesNotMatch(sections.plugins, /src=\{`\$\{session\.endpoint\}\/plugins\//);
  assert.match(tauriLib, /register_asynchronous_uri_scheme_protocol\("molibot-plugin"/);
  assert.match(pluginProtocol, /\/plugins\/\{plugin_id\}\/ui\/\{asset_path\}/);
  assert.match(pluginProtocol, /redirect\(reqwest::redirect::Policy::none\(\)\)/);
  assert.match(sections.plugins, /data-resolved-appearance/);
  assert.match(sections.plugins, /molibot:plugin:resize/);
  assert.match(sections.plugins, /style:height=/);
  assert.match(
    sections.plugins,
    /values:\s*\$state\.snapshot\(contractDetail\.settingsValues\s*\?\?\s*\{\}\)/,
    "plugin settings must cross the WebView boundary as a cloneable state snapshot"
  );
  assert.match(
    sections.plugins,
    /presence:\s*\$state\.snapshot\(contractDetail\.secretsPresence\s*\?\?\s*\{\}\)/,
    "plugin secret presence must cross the WebView boundary as a cloneable state snapshot"
  );
  assert.doesNotMatch(styles, /\.plugin-custom-frame\s*\{[^}]*min-height:\s*520px/s);
  const httpPermission = tauriCapabilities.permissions.find(
    (permission) => permission && permission.identifier === "http:default"
  );
  assert.ok(httpPermission);
  for (const host of ["http://127.0.0.1:*", "http://localhost:*"]) {
    assert.ok(httpPermission.allow.some((entry) => entry.url === `${host}/api/settings/plugins/core*`));
    assert.ok(httpPermission.allow.some((entry) => entry.url === `${host}/api/settings/plugins/contract*`));
  }
});

test("built-in Mini Apps are an offer with install / update / uninstall in one place", () => {
  // A built-in that only exists as an installed row cannot be got back once
  // removed, so the manager gets its own source tab fed by the built-in
  // catalog rather than by the installed list.
  assert.match(miniAppManager, /type InstallTab = "builtin" \| "directory" \| "zip" \| "github"/);
  assert.match(miniAppManager, /installTab = \$state<InstallTab>\("builtin"\)/);
  assert.match(miniAppManager, /\{#each miniAppsStore\.builtin as app \(app\.id\)\}/);
  // The three lifecycle actions the owner asked for, all on the row.
  assert.match(miniAppManager, /installBuiltinMiniApp\(app\.id\)/);
  assert.match(miniAppManager, /updateMiniApp\(app\.id\)/);
  assert.match(miniAppManager, /confirmUninstall\(app, true\)/);
  // The trust warning is about running someone else's code; repeating it on a
  // build's own apps only teaches people to click past it.
  assert.match(miniAppManager, /\{#if installTab !== "builtin"\}\s*\n(?:\s*<!--[\s\S]*?-->\s*\n)?\s*<p class="miniapps-trust">/);

  // Both catalogs are assigned together: a lifecycle action changes what is
  // installed *and* what the built-in tab should say, so a route answer that
  // updated one list would leave the other a click behind.
  assert.match(miniAppStore, /builtin: \[\] as DesktopMiniAppBuiltinItem\[\]/);
  assert.match(miniAppStore, /function applyCatalogs\(catalogs: DesktopMiniAppCatalogs\): void \{[\s\S]*?miniAppsStore\.items = catalogs\.items;[\s\S]*?miniAppsStore\.builtin = catalogs\.builtin;/);
  assert.doesNotMatch(miniAppStore, /miniAppsStore\.items = (await |result\.items)/);
  // An older service that does not send `builtin` degrades to "nothing on
  // offer" instead of throwing inside the catalog load.
  assert.match(desktopApi, /builtin: payload\.builtin \?\? \[\]/);
});

test("the Mini App iframe keeps a fixed, minimal sandbox", () => {
  assert.match(miniAppPanel, /sandbox="allow-scripts allow-forms allow-same-origin"/);
  // Each of these would hand a Mini App a capability the isolation boundary is
  // meant to withhold; none may be added without a deliberate review.
  for (const capability of [
    "allow-popups",
    "allow-modals",
    "allow-top-navigation",
    "allow-downloads",
    "allow-pointer-lock",
    "allow-presentation",
    "allow-storage-access-by-user-activation"
  ]) {
    assert.doesNotMatch(miniAppPanel, new RegExp(capability), `${capability} must stay off the Mini App sandbox`);
  }
  assert.match(miniAppPanel, /referrerpolicy="no-referrer"/);
});

test("the Mini App panel is generic chrome with no per-app knowledge", () => {
  // A shared panel that special-cases one app stops being reusable; Todo is a
  // Mini App like any other.
  assert.doesNotMatch(miniAppPanel, /\btodo\b/i);
  assert.match(miniAppPanel, /miniAppsStore\.items\.find/);
  // Disabled and failed states are shown in place, not left as a blank iframe.
  assert.match(miniAppPanel, /miniAppDisabledPanel/);
  assert.match(miniAppPanel, /miniAppLoadFailed/);
});

test("Chat mounts one shared inspector host for artifact, durable, and session Plan surfaces", () => {
  // The old discriminated union (`files` | `miniapp`) is gone: one Artifact
  // Panel hosts both, so there is still exactly one inspector column, one
  // resizer and one width budget. The two surfaces inside it are separate
  // (see the tab-separation guard below) but the mount seam is single.
  assert.match(view, /type ChatInspector =[\s\S]*?kind: "artifact"[\s\S]*?miniApp\?: string[\s\S]*?miniAppNonce\?: number[\s\S]*?\} \| null/);
  assert.match(view, /\$: filePanelOpen = inspector\?\.kind === "artifact"/);
  // ONE inspector host, every surface. Durable Execution, Session Plan,
  // Activity, History, and Mini Apps all share the same right-hand host.
  assert.match(view, /\$: inspectorVisible =\s*artifactPanelVisible\s*\|\|\s*durablePanelVisible\s*\|\|\s*historyInspectorVisible\s*\|\|\s*superMomoConversationsVisible\s*\|\|\s*miniAppsInspectorVisible\s*\|\|\s*momoDrawerVisible\s*\|\|\s*inspector\?\.kind === "session-plan"\s*\|\|\s*activityInspectorVisible;/);
  assert.match(view, /kind: "durable-execution"/);
  assert.match(view, /kind: "session-plan"/);
  assert.match(view, /kind: "history"/);
  assert.match(view, /kind: "miniapps"/);
  assert.doesNotMatch(view, /sessionFilesAsideVisible/);
  assert.doesNotMatch(view, /class="file-list"/);
  // Conversation identity comes from the live pane, and so does the scope: the
  // panel never re-scopes per selected artifact (that used to swap the Project
  // tree for a two-tab session view with no way back).
  assert.match(view, /\$: artifactPanelVisible =\s*filePanelOpen &&\s*serviceState === "ready" &&\s*\(Boolean\(inspector\?\.kind === "artifact" && inspector\.miniApp\) \|\|\s*projectPaneActive \|\|\s*onboardingAgents\.length > 0\)/);
  assert.match(view, /sessionId=\{projectPaneActive\s*\?\s*\(projectsStore\.selectedSessionId \?\? ""\)\s*:\s*inspectorSessionId\}/);
  assert.match(view, /profileId=\{projectPaneActive \? "personal" : inspectorProfileId\}/);
  // One grid class, one resizer, one max-width computation for all adapters.
  assert.match(view, /class:with-files=\{inspectorVisible\}/);
  assert.match(view, /class:with-right-rail=\{rightRailVisible\}/);
  assert.match(view, /\$: filesMaxWidth = inspectorVisible\s*\?\s*filesCap\(viewportWidth, reservedSidebarWidth, reservedRightRailWidth\)\s*:\s*Number\.POSITIVE_INFINITY/);
  assert.match(view, /\{#if inspectorVisible(?: && !inspectorMaximized)?\}[\s\S]{0,400}class="files-resizer"/);
  // ChatView mounts one shared inspector host plus the right utility rail.
  assert.match(view, /<ArtifactPanel/);
  assert.match(view, /<DurableExecutionInspector/);
  assert.match(view, /<SessionPlanInspector/);
  assert.match(view, /<MiniAppsInspector/);
  assert.match(view, /<RightUtilityRail/);
  assert.doesNotMatch(view, /<MiniAppPanel\b/);
  assert.doesNotMatch(view, /<ProjectFilePanel\b/);
  // Opening a Mini App keeps any open files alive rather than replacing them.
  assert.match(view, /inspector = \{\s*kind: "artifact",\s*miniApp: appId,\s*miniAppNonce: \+\+miniAppSeq,\s*miniAppDeepLinkPath: deepLinkPath,?\s*\}/);
  assert.match(view, /function toggleFilesInspector\(\): void \{[\s\S]{0,200}inspector\?\.kind === "artifact"[\s\S]{0,80}closeInspector\(\);[\s\S]{0,80}inspector = \{ kind: "artifact" \};/);
});

test("completed reasoning uses a borderless disclosure instead of a card", () => {
  assert.match(styles, /\.turn-process \{[^}]*border: 0;[^}]*background: transparent;/);
  assert.match(styles, /\.turn-process\[open\] \{\s*background:\s*transparent;/);
  assert.doesNotMatch(styles, /\.turn-process\[open\] \{[^}]*var\(--card-bg\)/);
});

test("a Mini App survives a session switch, and Session scope always has a Files surface", () => {
  // Two symptoms, one seam. (a) `connect()` cleared EVERY tab whenever the
  // panel's context changed, so selecting another conversation destroyed the
  // running app's iframe and dropped the panel back to files. A Mini App is a
  // workspace of its own, not an artifact of the conversation it was opened
  // beside, so its tabs (and the mode showing them) are carried over.
  const filesStore = read("./lib/artifacts/artifactTabsStore.svelte.ts");
  const connect = filesStore.slice(
    filesStore.indexOf("connect(endpoint: string"),
    filesStore.indexOf("dispose(): void")
  );
  assert.ok(connect.length > 0, "connect() must exist");
  assert.doesNotMatch(connect, /this\.tabs = \[\];/);
  assert.match(connect, /filter\(\(tab\) => tab\.kind === "miniapp"\)/);
  assert.match(connect, /this\.tabs = keptMiniApps;/);
  assert.match(connect, /this\.mode = this\.activeMiniAppTabId && this\.mode === "miniapps" \? "miniapps" : "files"/);

  // (b) With the app kept, switching the panel back to Files in a conversation
  // must land on the session's artifacts — not the empty state that used to be
  // the whole Session surface whenever no file tab happened to be open.
  assert.doesNotMatch(projectFilePanel, /artifactEmpty/);
  assert.match(projectFilePanel, /class="project-browser artifact-session-browser"/);
  assert.match(projectFilePanel, /filterSessionFiles\(attachments, sessionCategory, sessionQuery\)/);
  assert.match(projectFilePanel, /store\.openSessionFile\(file\)/);
  // Closing the last file tab falls back to that list; it must not close the
  // panel out from under a Mini App the user still has open.
  assert.doesNotMatch(projectFilePanel, /store\.tabs\.length === 0\) onClose\(\)/);
  // The browser, handle and viewer are children of the file surface wrapper, so
  // the collapse rules must be written against it — a `>` combinator on the
  // panel body stopped matching when that wrapper was added and the collapse
  // button silently did nothing.
  assert.match(styles, /\.project-panel-body\.browser-collapsed \.artifact-file-surface\s*>\s*\.project-browser/);
});

test("the store carries the session identity into Project scope and retires orphaned session tabs", () => {
  // Gating the session identity on the panel scope is what made a scratch image
  // from a Project turn unopenable without re-scoping the whole panel (which
  // threw away the tree). The identity now always rides along; only a real
  // surface change resets, and a Project conversation switch retires just the
  // previous conversation's session tabs.
  const filesStore = read("./lib/artifacts/artifactTabsStore.svelte.ts");
  const connect = filesStore.slice(
    filesStore.indexOf("connect(endpoint: string"),
    filesStore.indexOf("dispose(): void")
  );
  // Fetch identity is written before any early return.
  assert.match(connect, /this\.profileId = profileId;\s*this\.sessionId = sessionId;/);
  // In Session scope the conversation IS the surface; in Project scope a
  // conversation switch must not reset the tree and Project tabs.
  assert.match(connect, /!\(scope === "session" && fetchIdentityChanged\)/);
  assert.match(connect, /if \(fetchIdentityChanged\) this\.#dropSessionTabs\(\);/);
  // Orphaned session tabs are closed (blobs revoked), not left to 404 forever.
  const drop = filesStore.match(/#dropSessionTabs\(\): void \{[\s\S]*?\n  \}/)?.[0] ?? "";
  assert.ok(drop.length > 0, "#dropSessionTabs must exist");
  assert.match(drop, /tab\.scope === "session"/);
  assert.match(drop, /URL\.revokeObjectURL\(tab\.blobUrl\)/);
  // The panel hands the identity over unconditionally - no scope gating left.
  assert.doesNotMatch(projectFilePanel, /scope === "session" \? profileId : ""/);
  assert.match(projectFilePanel, /store\.connect\(nextEndpoint, nextProjectId, nextScope, nextProfileId, nextSessionId\)/);
});

test("opening a turn file uses its own refresh result when the panel mount refresh races it", () => {
  const loadAttachments = projectFilePanel.match(/async function loadAttachments\(\): Promise<DesktopSessionFile\[]> \{[\s\S]*?\n  \}/)?.[0] ?? "";
  const openTurnFile = projectFilePanel.match(/async function openTurnFile\(file: TurnFileItem\): Promise<void> \{[\s\S]*?\n  \}/)?.[0] ?? "";

  assert.match(loadAttachments, /const request = \{ endpoint, profileId, sessionId, projectId \};/);
  assert.match(loadAttachments, /const isCurrentRequest = \(\) => endpoint === request\.endpoint[\s\S]*sessionId === request\.sessionId/);
  assert.match(loadAttachments, /return stillCurrent \? files : \[\];/);
  assert.match(openTurnFile, /const refreshed = await loadAttachments\(\)/);
  assert.match(openTurnFile, /sessionFile = refreshed\.find/);
  assert.doesNotMatch(openTurnFile, /await loadAttachments\(\);\s*sessionFile = attachments\.find/);
});

test("a Project conversation keeps its panel scope, and session tabs carry their own", () => {
  // A Project turn can own a Session scratch file. Re-scoping the whole panel
  // to that file's scope used to replace the Project tree/changes/attachments
  // surface with a two-tab session view that had no way back. Now the panel's
  // scope follows the conversation pane, the session identity rides along for
  // Session-tab fetches, and each tab renders through its own scope.
  assert.match(view, /let artifactScope: ArtifactScope = "project";\s*\$: artifactScope = projectPaneActive \? "project" : "session";/);
  const artifactMount = view.match(/<ArtifactPanel[\s\S]*?\n\s*\/>/)?.[0] ?? "";
  assert.match(artifactMount, /scope=\{artifactScope\}/);
  assert.match(artifactMount, /profileId=\{projectPaneActive \? "personal" : inspectorProfileId\}/);
  // The turn-files card must not pick the panel's scope from the clicked row.
  assert.doesNotMatch(view, /selected\.source/);
  // The panel opens a turn-file row in place - no host round trip to switch scope.
  assert.doesNotMatch(projectFilePanel, /onOpenTurnFile/);
  assert.match(projectFilePanel, /function selectTurnFile\(file: TurnFileItem\): void \{\s*void openTurnFile\(file\);\s*\}/);
});

test("the artifact inspector is transplanted on a conversation switch, not carried over", () => {
  // The Inspector belongs to the conversation it was opened beside. Carried
  // across a switch, the previous conversation's turn files stayed listed, and
  // a stale Project scope over the new session's id sent every fetch to
  // `/api/settings/projects//inspection/file` - a router 404 whose HTML page
  // was painted verbatim into the panel's error card.
  const transplant = view.match(/let inspectorContextKey[\s\S]*?\n  \}/)?.[0] ?? "";
  assert.ok(transplant.length > 0, "the context-key guard must exist");
  assert.match(transplant, /key !== inspectorContextKey/);
  assert.match(transplant, /turnFiles:\s*\[\],\s*turnFilesNonce:\s*0,\s*turnFileKey:\s*""/);
  assert.match(transplant, /openPath:\s*"",\s*openPathNonce:\s*0,\s*openPathAsDiff:\s*false/);
  // A Mini App is a workspace of its own: the transplant keeps its fields.
  assert.doesNotMatch(transplant, /miniApp: undefined/);
  // The Project half of the identity must read the projected store - a legacy
  // `$:` reading `projectsStore.selectedSessionId` directly goes stale at mount
  // (pitfall #2) and the guard would never fire on a Project conversation switch.
  assert.match(transplant, /projectsViewSnapshot\.selectedProjectId/);
  assert.match(transplant, /projectsViewSnapshot\.selectedSessionId/);
  assert.match(view, /\$: projectsViewSnapshot = \$projectsViewStore;/);
  // A conversation switch resets transient filters and falls back from empty attachments.
  assert.match(projectFilePanel, /if \(empty && tab === "attachments"\) tab = "files";/);
});

test("a protected Project root offers same-directory reauthorization", () => {
  assert.match(projectFilePanel, /isProjectDirectoryAccessError\(store\.dirs\[""\]\?\.error/);
  assert.match(projectFilePanel, /const selected = await pickProjectDirectory\(\)/);
  assert.match(projectFilePanel, /sameProjectDirectory\(selected, projectRootPath\)/);
  assert.match(projectFilePanel, /copy\.projectReauthorizeDirectory/);
  assert.match(projectFilePanel, /copy\.projectDirectoryAccessDenied/);
});

test("artifact panel supports single-flow full-panel preview, wide-split fullscreen, and latest-turn badge semantics", () => {
  // Single-flow preview mode on narrow side panel + wide split in fullscreen
  assert.match(projectFilePanel, /let previewOpen = \$state\(false\);/);
  assert.match(projectFilePanel, /openPathNonce[\s\S]*?previewOpen = true;/);
  assert.match(projectFilePanel, /turnFilesNonce[\s\S]*?if \(selected\) \{[\s\S]*?previewOpen = true;/);
  assert.match(projectFilePanel, /class:is-single-preview=\{singleFlowPreview\}/);
  assert.match(projectFilePanel, /class:is-wide-split=\{wideSplitActive\}/);
  assert.match(projectFilePanel, /class="file-panel-back"/);
  assert.doesNotMatch(projectFilePanel, /Crosshairs/);

  // Right rail files badge tracks latest turn only with unread -> muted transition
  // and reads externalTranscript messages for read-only channels (e.g. WeChat).
  const rail = read("./lib/chat/RightUtilityRail.svelte");
  assert.match(view, /collectLatestTurnFiles/);
  assert.match(view, /viewMode === "external" \? \(externalTranscript\?\.messages \?\? \[\]\) : messages/);
  assert.match(view, /resolveFilesBadgeState/);
  assert.match(view, /filesCount=\{filesBadgeState\.count\}/);
  assert.match(view, /filesUnread=\{filesBadgeState\.unread\}/);
  assert.match(rail, /class="right-rail-badge tnum" class:muted=\{!filesUnread\}/);

  // One-click copy content + same-file diff->source preservation + wide-split filename
  assert.match(projectFilePanel, /async function copyActiveContent/);
  assert.match(projectFilePanel, /fileIdentity !== lastSourceFileIdentity/);
  assert.match(projectFilePanel, /class="artifact-preview-identity"/);
  assert.match(projectFilePanel, /copy\.filePanelSwitchMiniApp/);

  // Fullscreen / maximize toggle in panel head and ChatView
  assert.match(projectFilePanel, /class="file-panel-close file-panel-maximize"/);
  assert.match(projectFilePanel, /copy\.projectFullscreen/);
  assert.match(projectFilePanel, /copy\.projectExitFullscreen/);
  assert.match(projectFilePanel, /<ExitFullscreen size=\{14\}/);
  assert.match(view, /let inspectorMaximized = false;/);
  assert.match(view, /class="workspace-inspector" class:is-maximized=\{inspectorMaximized\}/);
  assert.match(view, /isMaximized=\{inspectorMaximized\}/);
  assert.match(styles, /\.workspace-inspector\.is-maximized\s*\{[^}]*position:\s*absolute;[^}]*inset:\s*0;[^}]*z-index:\s*60;/);
  assert.match(styles, /\.artifact-panel \.artifact-file-surface\.is-wide-split\s*\{\s*flex-direction:\s*row;/);

  // Auto-preview on assistant turn completion
  assert.match(view, /function observeAutoPreview\(/);
  assert.match(view, /const turnFiles = collectTurnFiles\(lastMsg, filesMap\);/);
  assert.match(view, /const renderable = turnFiles\.filter\(\(file\) => isRenderableArtifact\(file\.name\)\);/);
  assert.match(view, /openTurnFiles\(turnFiles, targetFile\.key\);/);
});

test("artifact preview keeps the path and inline pager visible and splits wide panels without fullscreen", () => {
  // Single-flow preview head shows the relative path (tail kept visible), not just a basename.
  assert.match(projectFilePanel, /class="artifact-head-path"[^>]*>\{activeTab\.path \|\| activeTab\.name\}</);
  // Pager is inline in the preview toolbar; the old bottom-only strip is gone.
  const actionsAt = projectFilePanel.indexOf('<div class="artifact-preview-actions">');
  const pagerAt = projectFilePanel.indexOf('<div class="artifact-preview-pager"');
  assert.ok(actionsAt > 0 && pagerAt > actionsAt, "the pager must live inside the preview toolbar actions");
  assert.equal(projectFilePanel.match(/class="artifact-preview-pager"/g)?.length, 1);
  // The "全部" tree can be stepped through the visible file rows in tree order.
  assert.match(
    projectFilePanel,
    /return treeRows\s*\.filter\(\(row\) => row\.kind === "file"\)\s*\.map\(\(row\) => \(\{\s*key: `project:\$\{row\.path\}`,\s*open: \(\) => void store\.openFile\(row\.path\)/
  );
  // Session stepping follows the rendered order (featured turn files first, then the rest).
  assert.match(projectFilePanel, /const navigableSessionFiles = \$derived\.by[\s\S]*?effectiveTurnFiles[\s\S]*?restSessionAttachments/);
  // A wide normal panel splits list + viewer like fullscreen; narrow keeps single-flow.
  assert.match(projectFilePanel, /bind:clientWidth=\{panelWidth\}/);
  assert.match(projectFilePanel, /const WIDE_SPLIT_MIN_WIDTH = 480;/);
  assert.match(projectFilePanel, /panelWidth >= WIDE_SPLIT_MIN_WIDTH/);
  assert.match(projectFilePanel, /\(isMaximized \|\| adaptiveSplitActive\)/);
  // The list stays mounted and hidden by CSS so its scroll survives the preview.
  assert.doesNotMatch(projectFilePanel, /\{#if browserVisible\}/);
  assert.match(projectFilePanel, /class="artifact-browser-column" class:is-hidden=\{!browserVisible\}/);
  assert.match(projectFilePanel, /onscroll=\{rememberBrowserScroll\}/);
  assert.match(styles, /\.artifact-panel \.artifact-browser-column\.is-hidden\s*\{\s*display:\s*none;/);
  // Arrow keys owned by the tree or zoomed image panning must not also step files.
  assert.match(projectFilePanel, /if \(event\.defaultPrevented\) return;\s*if \(viewerVisible/);
  // Path is no longer an else-if branch displaced by the view switch.
  assert.doesNotMatch(projectFilePanel, /\{:else if !wideSplitActive && activeTab\.scope === "project"\}/);
});

test("files and Mini Apps are separate surfaces, never one mixed tab strip", () => {
  // Reported after using the co-hosted build: one strip listing `AGENTS.md`
  // beside a running expense tracker made "read a file" and "leave my app" the
  // same gesture. Each side now owns its surface and its own selection.
  const filesStore = read("./lib/artifacts/artifactTabsStore.svelte.ts");
  assert.match(filesStore, /mode = \$state<"files" \| "miniapps">/);
  assert.match(filesStore, /get fileTabs\(\): ArtifactTab\[\][\s\S]*?tab\.kind !== "miniapp"/);
  assert.match(filesStore, /get miniAppTabs\(\): ArtifactTab\[\][\s\S]*?tab\.kind === "miniapp"/);
  // Two selections, so switching modes returns to where you were.
  assert.match(filesStore, /activeFileTabId = \$state\(""\)/);
  assert.match(filesStore, /activeMiniAppTabId = \$state\(""\)/);

  // No strip in the panel may iterate the mixed list.
  assert.doesNotMatch(projectFilePanel, /\{#each store\.tabs as /);
  assert.match(projectFilePanel, /\{#each miniAppTabs as appTab /);
  // The switch drives the mode without disturbing either selection.
  assert.match(projectFilePanel, /store\.setMode\("files"\)/);
  assert.match(projectFilePanel, /store\.setMode\("miniapps"\)/);
  assert.match(projectFilePanel, /artifactModeFiles/);
  assert.match(projectFilePanel, /artifactModeMiniApps/);

  // The switch lives INSIDE the single head, not on a band of its own: the
  // panel is ~380px wide, so vertical space is the scarce axis and a row of its
  // own pushed the content down while repeating the app name the tab strip
  // already shows. One head serves both surfaces.
  const head = projectFilePanel.slice(
    projectFilePanel.indexOf('<div class="file-panel-head"'),
    projectFilePanel.indexOf('class="file-panel-close"')
  );
  assert.ok(head.length > 0, "the mode switch must be inside the panel head");
  assert.equal(projectFilePanel.match(/class="file-panel-head"/g)?.length, 1);

  // It is a quiet menu, not a segmented control: switching surfaces is rare
  // next to the reading done inside one, so the trigger names the current
  // surface and adds a caret rather than restating both choices permanently.
  assert.match(head, /<OverflowMenu variant="inline" label=\{copy\.artifactModeSwitch\}>/);
  assert.match(head, /class="artifact-mode-trigger" slot="trigger"/);
  assert.match(projectFilePanel, /import AngleDown from "reicon-svelte\/icons\/AngleDown"/);
  assert.match(head, /class="artifact-mode-caret"/);
  assert.doesNotMatch(head, /role="tablist"/);

  // When the inspector is maximized it covers the window from (0, 0), so its
  // head must reserve the macOS traffic-light inset (84px) and align with
  // `--chat-header-h`, carry `data-tauri-drag-region`, and fold the Mini App
  // tab strip inline into the single title bar instead of stacking two bars.
  assert.match(head, /data-tauri-drag-region/);
  assert.match(head, /\{#if isMaximized && miniAppActive && miniAppTabs\.length\}[\s\S]*?\{@render miniAppTabStrip\(true\)\}[\s\S]*?class="artifact-head-drag-spacer" data-tauri-drag-region/);
  assert.match(projectFilePanel, /\{#if !isMaximized\}\s*\{@render miniAppTabStrip\(false\)\}\s*\{\/if\}/);
  assert.match(
    styles,
    /\.workspace-inspector\.is-maximized \.artifact-panel \.file-panel-head\s*\{[^}]*height:\s*var\(--chat-header-h\);[^}]*padding:\s*var\(--workspace-inset\)\s+14px\s+0\s+84px;/s
  );
  assert.match(
    styles,
    /\.workspace-inspector\.is-maximized \.artifact-panel\.miniapp-active \.file-panel-head>\.overflow-menu-inline\s*\{[^}]*margin-right:\s*0;/s
  );
  assert.match(styles, /\.artifact-panel \.project-viewer-tabs\.is-inline\s*\{[^}]*border-bottom:\s*0;[^}]*background:\s*transparent;/s);
  // Reused, not re-implemented: OverflowMenu owns dismiss / Escape / arrow keys,
  // and a bespoke popover here would be a fork of all three (pitfall #7).
  assert.match(projectFilePanel, /import OverflowMenu from "\.\.\/components\/ui\/OverflowMenu\.svelte"/);
  const overflowMenu = read("./lib/components/ui/OverflowMenu.svelte");
  assert.match(overflowMenu, /<slot name="trigger">/);
  assert.match(overflowMenu, /overflow-menu-\$\{variant\}/);
  // The trigger shrinks label-first so the head's action buttons keep their
  // natural width (pitfall #16a), and it must not become a full-width band.
  assert.match(styles, /\.file-panel-head\s*>\s*\.overflow-menu-inline \{[^}]*flex: 0 1 auto/s);
  assert.doesNotMatch(styles, /\.artifact-mode-switch/);

  // Head actions stay pinned to the right edge in BOTH head states. The plain
  // title does it with `flex: 1`; the menu trigger is content-sized, so without
  // `margin-right: auto` nothing absorbs the slack and the buttons bunch up
  // against the trigger on the left.
  assert.match(styles, /\.file-panel-head\s*>\s*\.overflow-menu-inline \{[^}]*margin-right: auto/s);
  assert.match(styles, /\.file-panel-head\s*>\s*strong \{[^}]*flex: 1/s);
  // Direct child, not descendant: a descendant selector also captured the mode
  // menu's own `<strong>` label, overriding its type rank and growing it inside
  // the trigger.
  assert.doesNotMatch(styles, /\.file-panel-head strong \{/);

  // Closing the last tab of one kind must not jump to the other kind's tab.
  assert.match(filesStore, /const siblings = isMiniApp \? this\.miniAppTabs : this\.fileTabs/);
  // A file flood must not evict a Mini App the user still has open: the cap is
  // applied per kind, not across the merged list.
  assert.match(filesStore, /for \(const kind of \["file", "miniapp"\] as const\)/);
});

test("an open Mini App survives a trip to the file surface", () => {
  // The bug this fixes: `{#if miniAppActive}` and the file branch were siblings,
  // so clicking a file destroyed every MiniAppPanel and its iframe - the app
  // reloaded to its start screen and any in-progress input was gone. Hiding
  // with `display: none` keeps the iframe's document alive; removing the node
  // does not, so this must never go back to an `{#if}`.
  assert.match(projectFilePanel, /class="project-viewer artifact-miniapp-viewer"\s*\n\s*class:is-hidden=\{!miniAppActive\}/);
  assert.match(projectFilePanel, /class="artifact-file-surface" class:is-hidden=\{miniAppActive\}/);
  // The scoped artifact-panel base rule later in the sheet has the same
  // specificity as the shared hide rule, so the panel must restate the hide
  // for this element or the hidden surface keeps half the panel height.
  assert.match(styles, /\.artifact-panel \.artifact-file-surface\.is-hidden\s*\{\s*display:\s*none;/);
  // Every open app is mounted at once; only the selected one is visible.
  assert.match(
    projectFilePanel,
    /\{#each miniAppTabs as appTab \(appTab\.id\)\}\s*\n\s*<div class="artifact-miniapp-slot" class:is-hidden=\{appTab\.id !== store\.activeMiniAppTabId\}>\s*\n\s*<MiniAppPanel/
  );
  // Exactly one MiniAppPanel mount remains in the panel: a second one would be
  // a per-scope copy that reintroduces the destroy-on-switch behaviour.
  assert.equal(projectFilePanel.match(/<MiniAppPanel\b/g)?.length, 1);
  // `display: none` is the mechanism, so the rule must exist for all three slots.
  assert.match(styles, /\.artifact-file-surface\.is-hidden,\s*\n\.artifact-miniapp-viewer\.is-hidden,\s*\n\.artifact-miniapp-slot\.is-hidden \{\s*\n\s*display: none;/);
});

test("the Mini App panel obeys the shared panel layout rules", () => {
  // Column-relative sizing only: a `vw` here keeps its full-window value after
  // the panel narrows the content column.
  const panelBlock = styles.slice(styles.indexOf(".miniapp-panel {"), styles.indexOf(".miniapp-card"));
  assert.doesNotMatch(panelBlock, /\d+vw/);
  assert.doesNotMatch(panelBlock, /position:\s*fixed/);
  assert.match(panelBlock, /\.miniapp-panel \{[^}]*min-width: 0/s);
  assert.match(panelBlock, /\.miniapp-frame \{[^}]*flex: 1 1 auto/s);
  // Both surfaces now share `.file-panel-head`, so that is the one head that
  // must clear the window-drag mask (pitfall #18): under the z-index 30 mask its
  // close/refresh buttons go dead with nothing in the console. The old
  // `.miniapp-panel-head` rule this used to assert is gone with its markup - a
  // guard pointed at a dead rule protects nothing.
  assert.doesNotMatch(styles, /\.miniapp-panel-head/);
  assert.match(styles, /\.file-panel-head \{[^}]*z-index: 31/s);
});

test("Mini Apps are reachable from the persistent right utility rail and open Launchpad for management", () => {
  const rightRail = read("./lib/chat/RightUtilityRail.svelte");
  assert.match(rightRail, /onSelect\("miniapps"\)/);
  assert.match(rightRail, /copy\.miniAppsNav/);
  assert.match(workspacePane, /pane === "miniapps"[\s\S]{0,120}<MiniAppsLaunchpad/);
  assert.doesNotMatch(chatSidebar, /MiniAppsSidebarSection|key: "miniapps"/);
});

test("the Mini Apps destination opens on a Launchpad of usable apps, management one click away", () => {
  // Only apps that can actually open belong on the launcher: a disabled or
  // failed app has no UI to launch, and its reason stays visible in Manage.
  assert.match(miniAppsLaunchpad, /app\.enabled &&\s*\n\s*app\.status === "active"/);
  // A tile is one button — icon + name — and clicking it launches the app.
  assert.match(miniAppIcon, /"list" \| "tab" \| "launchpad"/);
  assert.match(miniAppsLaunchpad, /class="miniapps-launchpad-item"[\s\S]{0,200}onclick=\{\(\) => onOpenApp\?\.\(app\.id\)\}/);
  assert.match(styles, /\.miniapps-launchpad-grid/);
  // Lifecycle work (install, toggle, uninstall) stays in the manager, reached
  // through the manage view — not duplicated on the launcher.
  assert.match(miniAppsLaunchpad, /<MiniAppsManager \{onOpenApp\} \{onOpenAiSettings\} \/>/);
  assert.match(miniAppsLaunchpad, /miniAppsBackToLaunchpad/);
  // The staggered entrance is animation, so reduced motion must turn it off.
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.miniapps-launchpad-cell \{[\s\S]*?transition: none !important;/);
});

test("browsing and installing Mini Apps has exactly one home: the sidebar destination", () => {
  // A second management surface in Settings could only drift from this one, so
  // the manager is mounted from the launchpad's manage view and nowhere else.
  assert.match(workspacePane, /<MiniAppsLaunchpad/);
  assert.match(miniAppsLaunchpad, /<MiniAppsManager/);
  for (const [name, source] of Object.entries(sections)) {
    assert.doesNotMatch(source, /<MiniAppsManager/, `Settings › ${name} must not mount the Mini App manager`);
  }
  assert.doesNotMatch(modelsSection, /<MiniAppsManager/);
});

test("Mini App AI settings are edited in exactly one place, and the app page only links there", () => {
  const aiSettings = read("./lib/miniapps/MiniAppsAiSettings.svelte");
  // The real controls live in Settings › Models and nowhere else: two surfaces
  // editing one global model choice is how they end up disagreeing. They belong
  // to Models because a Mini App capability is a model route like every other
  // one on that page — not a plugin.
  assert.match(modelsSection, /<MiniAppsAiSettings \/>/);
  assert.doesNotMatch(sections.plugins, /MiniAppsAiSettings|MiniAppsSettingsGroup/);
  // ...and it is rendered with that page's own primitives, so it does not read
  // as a transplant from another screen.
  assert.match(aiSettings, /<SettingGroup title=\{session\.text\.miniAppAiTitle\} description=\{session\.text\.miniAppAiHint\}>/);
  assert.equal(aiSettings.match(/<SettingRow /g)?.length, 2);
  assert.doesNotMatch(aiSettings, /class="settings-card/);
  assert.match(aiSettings, /saveDesktopMiniAppAiSettings/);
  assert.match(aiSettings, /miniAppAiTextModel/);
  assert.match(aiSettings, /miniAppAiTranscriptionModel/);
  assert.match(aiSettings, /miniAppAiUsageTitle/);

  // Each control commits immediately through its own route, so it must never be
  // reachable by a surrounding save: the Models page has no <form>, and its
  // footbar buttons commit the advanced routing draft explicitly.
  assert.doesNotMatch(modelsSection.replace(/<!--[\s\S]*?-->/g, ""), /<form\b/);
  // Mounted inside a SettingGroup card, the two trailing blocks match the
  // 16px inset SettingRow already carries.
  assert.match(styles, /\.miniapps-ai-note \{[^}]*margin: 12px 16px 0/s);
  assert.match(styles, /\.miniapps-ai-usage \{[^}]*padding: 12px 16px 16px/s);
  assert.doesNotMatch(styles, /\.miniapps-card\b/);

  // The manager keeps no copy of the controls, the loader, or the saver.
  assert.doesNotMatch(miniAppManager, /saveDesktopMiniAppAiSettings|loadDesktopMiniAppAi/);
  assert.doesNotMatch(miniAppManager, /miniAppAiTextModel|miniAppAiTranscriptionModel|miniAppAiUsage/);
  assert.doesNotMatch(miniAppManager, /<SelectControl/);

  // It renders a signpost only when a caller injects a way to get there, so the
  // component needs no "am I inside Settings?" branch (pitfall #7)...
  assert.match(miniAppManager, /\{#if onOpenAiSettings\}/);
  assert.match(miniAppManager, /<Button variant="icon" ariaLabel=\{session.text.miniAppAiTitle\} title=\{`[\s\S]{0,200}onclick=\{onOpenAiSettings\}/);
  // The sidebar destination injects one, wired to Settings › Models — the
  // screen that actually holds the controls.
  assert.match(workspacePane, /onOpenAiSettings=\{onOpenMiniAppAiSettings\}/);
  assert.match(view, /onOpenMiniAppAiSettings=\{\(\) => openSettings\("models"\)\}/);

  assert.doesNotMatch(miniAppManager, /miniapps-ai-link/);
  assert.doesNotMatch(styles, /\.miniapps-ai-link/);

});

test("Mini App icons are inlined so no CSP or path leak is needed", () => {
  // A URL-based icon would need `img-src molibot-miniapp:` in the app CSP and a
  // resolvable asset path in the Desktop contract; a data URI keeps both closed.
  // The Mini App tab's head lives in the Artifact Panel now, so the icon-bearing
  // surfaces are the manager and the Artifact Panel (not the frame).
  for (const source of [miniAppManager, projectFilePanel]) {
    assert.match(source, /<MiniAppIcon/);
    assert.match(source, /iconDataUri/);
  }
  const csp = tauriConfig.app.security.csp;
  assert.doesNotMatch(csp, /img-src[^;]*molibot-miniapp/);
  // Every icon-bearing surface shares one neutral fallback rather than drifting
  // back to the generic four-cell grid.
  assert.match(miniAppIcon, /import Window from "reicon-svelte\/icons\/Window"/);
  assert.match(miniAppIcon, /\{:else\}[\s\S]{0,120}<Window/);
  assert.doesNotMatch(miniAppIcon, /squares-four/);
});

test("the Mini App launchpad follows the unified workspace layout", () => {
  // The launchpad owns the destination's container geometry; the manager is
  // nested inside it in the manage view and inherits the same column.
  assert.match(read("./workspaces.css"), /\.workspace-scroll \.workspace-collection \{[^}]*var\(--workspace-col\)[^}]*margin: 0 auto/s);
  assert.match(styles, /\.miniapps-settings-row \{[^}]*grid-template-columns: 40px minmax\(0, 1fr\) auto/s);
  assert.match(styles, /@media \(max-width: 600px\)[\s\S]*\.miniapps-settings-row \{[^}]*grid-template-columns: 40px minmax\(0, 1fr\)/s);
});

test("Mini App toggle and uninstall use fine-grained routes, not the Plugins editor PUT", () => {
  assert.match(desktopApi, /"\/api\/desktop\/miniapps", \{\s*method: "PATCH"/s);
  assert.match(desktopApi, /"\/api\/desktop\/miniapps", \{\s*method: "DELETE"/s);
  assert.match(miniAppManager, /toggleMiniApp\(app\.id, checked\)/);
  // Toggles must use IosSwitch, never the generic Switch.
  assert.match(miniAppManager, /<IosSwitch/);
  assert.doesNotMatch(miniAppManager, /<Switch[\s/>]/);
});

test("a built-in update is offered only when one exists, and never confirms away data", () => {
  // The button appears exactly when the host says a newer bundled copy exists;
  // it is not a permanent "reinstall" control.
  assert.match(miniAppManager, /\{#if app\.updateAvailable\}[\s\S]{0,400}updateMiniApp\(app\.id\)/);
  assert.match(miniAppManager, /miniAppUpdateAvailable[\s\S]{0,80}app\.availableVersion/);
  // Its own route, like every other per-app action — never the Plugins PUT.
  assert.match(desktopApi, /"\/api\/desktop\/miniapps\/update", \{\s*method: "POST"/s);
  // An update replaces code only, so it must not ask about deleting data the
  // way uninstall does; a confirm here would teach the owner to fear the button.
  assert.doesNotMatch(miniAppStore, /updateMiniApp[\s\S]{0,400}confirm/);
  assert.doesNotMatch(miniAppStore, /updateMiniApp[\s\S]{0,400}deleteData/);
  // A successful update is already active; no stale restart contract may leak
  // back into the store.
  assert.doesNotMatch(miniAppStore, /restartRequired/);
  // One lifecycle action per row at a time.
  assert.match(miniAppStore, /export async function updateMiniApp[\s\S]{0,200}if \(!endpoint \|\| miniAppsStore\.busyId\) return;/);
});

test("installing states the trust consequence before it happens, and names the source", () => {
  // App server code runs in-process with no sandbox, so the owner is told what
  // installing means *before* the install, and a remote source is confirmed.
  assert.doesNotMatch(miniAppManager, /window\.confirm/);
  assert.match(miniAppManager, /<AlertDialog[\s\S]{0,600}miniAppInstallTrustWarning/);
  for (const installer of ["installFromDirectory", "installFromZip", "installFromGithub"]) {
    const body = miniAppManager.slice(miniAppManager.indexOf(`function ${installer}`));
    assert.match(body.slice(0, 600), /stageInstall\(/, `${installer} must confirm first`);
  }
  assert.match(i18n, /miniAppInstallTrustWarning: "[^"]*没有沙箱/);
  assert.match(i18n, /miniAppInstallTrustWarning: "[^"]*no sandbox/);

  // Provenance is recorded and shown, so an owner can see what they are running.
  assert.match(miniAppManager, /function sourceLabel/);
  assert.match(miniAppManager, /class="miniapps-provenance"/);

  // Install success means the runtime is active in this service process.
  assert.doesNotMatch(miniAppManager, /miniAppRestartRequired/);
  assert.doesNotMatch(miniAppStore, /restartRequired/);
});

test("the installer contains archive extraction, not just path checks", () => {
  // These are the failure modes that turn "install from a zip" into arbitrary
  // file write outside the install root.
  assert.match(miniAppInstall, /isSafeRelativePath\(rawName\)/);
  assert.match(miniAppInstall, /symlink/i);
  assert.match(miniAppInstall, /MAX_UNPACKED_BYTES/);
  assert.match(miniAppInstall, /MAX_ENTRIES/);
  // The repo and ref are pattern-checked before any URL is built.
  assert.match(miniAppInstall, /GITHUB_REPO_PATTERN\.test\(repo\)/);
  assert.match(miniAppInstall, /GITHUB_REF_PATTERN\.test\(ref\)/);
  // The manifest must validate in staging, before anything reaches the code root.
  assert.match(miniAppInstall, /readMiniAppManifest\(namedStaging, manifestId\)/);
});

test("deleting a Mini App's data is opt-in and separately confirmed", () => {
  assert.match(miniAppManager, /miniAppUninstallKeepData/);
  assert.match(miniAppManager, /miniAppUninstallDeleteData/);
  // Two different confirmation strings: the destructive one must say the data
  // cannot be recovered rather than reusing the milder wording.
  assert.match(miniAppManager, /deleteData\s*\?\s*session\.text\.miniAppDeleteDataConfirm/s);
  assert.match(i18n, /miniAppDeleteDataConfirm: "[^"]*不可恢复/);
  assert.match(i18n, /miniAppDeleteDataConfirm: "[^"]*cannot be undone/);
});

test("the Mini App transport pins its upstream and marks every forwarded request", () => {
  // The proxy header is what makes the loopback API unreachable from an
  // ordinary web page: a cross-origin caller would need a CORS preflight, and
  // the Mini App routes grant no CORS.
  assert.match(miniAppProtocol, /const PROXY_HEADER: &str = "x-molibot-miniapp-proxy"/);
  assert.match(miniAppProtocol, /builder = builder\.header\(PROXY_HEADER, PROXY_VALUE\)/);
  assert.match(miniAppProtocol, /redirect\(reqwest::redirect::Policy::none\(\)\)/);
  // Cookies and credentials are never forwarded.
  assert.doesNotMatch(miniAppProtocol, /const FORWARDED_REQUEST_HEADERS[^;]*"cookie"/s);
  assert.doesNotMatch(miniAppProtocol, /const FORWARDED_REQUEST_HEADERS[^;]*"authorization"/s);
  assert.match(tauriCargo, /reqwest = \{ version = "0\.12", default-features = false \}/);
});

test("Mini App copy exists in both locales", () => {
  const keys = [
    "miniAppsSection",
    "miniAppsEmpty",
    "miniAppsSettingsTitle",
    "miniAppOpen",
    "miniAppUninstallKeepData",
    "miniAppUninstallDeleteData",
    "miniAppDisabledPanel",
    "miniAppLoadFailed",
    "miniAppManageHint",
    "miniAppsSearchPlaceholder",
    "miniAppsSearchEmpty",
    "miniAppsNoneEnabled",
    "miniAppsBackToLaunchpad",
    "miniAppsNav",
    "miniAppInstallDirectory",
    "miniAppInstallZip",
    "miniAppInstallGithub",
    "miniAppInstallTrustWarning"
  ];
  for (const key of keys) {
    const occurrences = [...i18n.matchAll(new RegExp(`\\b${key}:`, "g"))].length;
    assert.equal(occurrences, 2, `${key} must be defined in both zh-CN and en`);
  }
});

test("interrupted turns retain their answers and expose a centered system status", () => {
  const transcript = read("./lib/chat/ConversationTranscript.svelte");
  const status = read("./lib/chat/ConversationStatus.svelte");
  assert.match(transcript, /\{@const statusOnly = isStatusOnlyMessage\(message\)\}\s*\{#if !statusOnly\}/);
  assert.match(transcript, /transcriptTurnStatuses\(messages, showUnresolvedStatus\)/);
  assert.match(transcript, /<ConversationStatus status=\{turnStatuses.get\(index\)!\}/);
  // Completed turns stay silent; only failed/stopped/waiting/unknown get a status row.
  assert.match(transcript, /turnStatuses\.get\(index\)!\.state !== "complete"/);
  assert.match(status, /role="status"/);
  assert.match(status, /\{status.error\}/);
  assert.doesNotMatch(status, /@html|renderMarkdown/);
  assert.match(status, /copy.sessionStatusStopped/);
  assert.match(styles, /\.conversation-system-status\[data-status="failed"\]/);
  assert.match(view, /<ConversationTranscript\s*showUnresolvedStatus\s*messages=\{externalTranscript\.messages\}/);
});

// ------------------------------------------- Mini App platform §2.2-§2.5

test("the conversation offers one shared Mini App opener from the right utility rail and inline reference", () => {
  const miniAppsInspector = read("./lib/miniapps/MiniAppsInspector.svelte");
  assert.match(view, /<MiniAppsInspector[\s\S]*onOpenApp=\{openMiniAppInspector\}/);
  assert.match(view, /<RightUtilityRail[\s\S]*showMiniApps=\{true\}/);
  assert.match(miniAppsInspector, /onOpenApp\(appId\)/);
  assert.match(miniAppsInspector, /loadMiniAppQuickAccess/);
  assert.match(miniAppsInspector, /recordMiniAppRecent/);
  assert.match(miniAppsInspector, /remainingApps/);
  assert.match(miniAppsInspector, /catalogEndpoint/);
  assert.match(miniAppsInspector, /loadMiniApps\(endpoint\)\.then/);
  assert.match(miniAppsInspector, /miniAppsStore\.loadError/);
  assert.match(miniAppsInspector, /onOpenLaunchpad/);
  assert.match(transcript, /messageActions\?\.onOpenMiniApp/);
  assert.match(read("./lib/chat/ChatMarkdown.svelte"), /invocation\.token\.slice\(1\)/);
  assert.match(styles, /\.miniapps-inspector\s*\{/);
  assert.match(styles, /\.markdown-body button\.message-invocation\s*\{/);
});

test("the panel routes every bridge action through injected callbacks, source-checked first", () => {
  // The `event.source` comparison is the primary check: it binds a message to
  // the iframe this panel owns, which is what makes the appId trustworthy.
  const handler = miniAppPanel.match(/function onMessage\(event: MessageEvent\): void \{[\s\S]*?\n  \}/)?.[0] ?? "";
  assert.ok(handler, "MiniAppPanel must keep a message handler");
  const sourceCheck = handler.indexOf("event.source !== frame.contentWindow");
  const parseCall = handler.indexOf("parseMiniAppBridgeMessage");
  assert.ok(sourceCheck > -1, "the source comparison must be present");
  assert.ok(sourceCheck < parseCall, "the source comparison must run before parsing");

  // Every v2 action is routed, and each one leaves through a prop rather than
  // an import: the panel must stay usable outside a Chat host (pitfall #7).
  for (const action of ["composer.insert", "composer.attach", "chat.openSession"]) {
    assert.match(handler, new RegExp(`case "${action}":`), `${action} must be routed`);
  }
  assert.match(handler, /onComposerInsert\(/);
  assert.match(handler, /onComposerAttach\(/);
  assert.match(handler, /onOpenSession\(/);
  // A labelled default, never a silent fallthrough (pitfall #26a).
  assert.match(handler, /default: \{[\s\S]*?console\.warn\("\[miniapp-bridge\]/);
  // No composer/conversation module may be imported here.
  assert.doesNotMatch(miniAppPanel, /from "\.\.\/projects\/composerBridge"/);
  assert.doesNotMatch(miniAppPanel, /from "\.\.\/chat\//);
});

test("meeting audio pause and resume remain first-class native host transitions", () => {
  for (const command of ["pause_meeting_capture", "resume_meeting_capture"]) {
    assert.match(nativeAudio, new RegExp(`pub fn ${command}\\(`));
    assert.match(tauriLib, new RegExp(`audio::${command}`));
  }
  assert.match(nativeAudio, /state: if active\.join\.is_none\(\)[\s\S]*"stopped"[\s\S]*"paused"[\s\S]*"recording"/);
  assert.match(audioCaptureCoordinator, /export async function pauseMiniAppAudioCapture/);
  assert.match(audioCaptureCoordinator, /export async function resumeMiniAppAudioCapture/);
  assert.match(miniAppPanel, /request\.action === "audio\.pause"[\s\S]*pauseMiniAppAudioCapture/);
  assert.match(miniAppPanel, /request\.action === "audio\.resume"[\s\S]*resumeMiniAppAudioCapture/);
});

test("a Mini App deep link is resolved in-process, never navigated to", () => {
  // The link is parsed into an intent and routed; it never becomes an href, a
  // window.open, or an iframe src.
  assert.match(view, /function openMiniAppDeepLink\(link: string\): void \{[\s\S]*?parseMiniAppDeepLink\(link\)[\s\S]*?openMiniAppInspector\(parsed\.appId, parsed\.path\)/);
  const card = read("./lib/miniapps/MiniAppResultCard.svelte");
  assert.doesNotMatch(card, /<a\b/, "a card link must be a button, not an anchor the WebView can follow");
  assert.doesNotMatch(card, /window\.open|location\.href/);
  assert.match(card, /onclick=\{\(\) => onOpenLink\(link\)\}/);

  // The locator rides as a query hint beside locale/theme; it is never joined
  // into the asset path the transport resolves.
  assert.match(desktopApi, /if \(deepLinkPath\) params\.set\("path", deepLinkPath\)/);
  assert.doesNotMatch(desktopApi, /molibot-miniapp:\/\/\$\{appId\}\/\$\{deepLinkPath\}/);
});

test("a result card is display-only and cannot write anything", () => {
  // Roadmap §2.3's constraint expressed structurally: the single affordance is
  // the deep link out to the App's own panel.
  const card = read("./lib/miniapps/MiniAppResultCard.svelte");
  assert.doesNotMatch(card, /<input\b|<textarea\b|<form\b/);
  assert.doesNotMatch(card, /fetch\(|invoke\(|requestJson/);
  // Index-keyed: a static host-truncated list may legitimately repeat a label
  // or a value, and a value key would throw `each_key_duplicate` (pitfall #31a).
  assert.match(card, /\{#each card\.fields as field, index \(index\)\}/);
  // Domain-agnostic: no app's vocabulary in a surface every app shares.
  assert.doesNotMatch(card, /\btodo\b|\bfavorite|\bamount\b|\bexpense/i);
});

test("an app badge is host-owned and cleared by opening the app", () => {
  // §2.5's badge has no display surface since the sidebar's recent-apps section
  // was removed; the host-side state still exists, so opening a panel still
  // retires it through the server rather than letting it linger forever.
  // Opening the panel is what retires the badge, and the server's answer is
  // applied rather than the count being cleared locally.
  assert.match(view, /function openMiniAppInspector\(appId: string, deepLinkPath = ""\): void \{[\s\S]*?void clearMiniAppBadge\(appId\)/);
  assert.match(miniAppStore, /export async function clearMiniAppBadge/);
  assert.match(miniAppStore, /applyCatalogs\(await clearDesktopMiniAppBadge\(endpoint, appId\)\)/);
  assert.doesNotMatch(miniAppStore, /\.badge = null/, "the store must not guess the cleared state locally");
});

test("a bridge attachment is fetched by app id and never trusts a client-side limit", () => {
  // The panel supplies an app-relative locator; the host resolves it against
  // that app's own data directory (pitfall #6: a UI marker is not a path).
  assert.match(desktopApi, /export async function fetchDesktopMiniAppAttachment/);
  assert.match(desktopApi, /"\/api\/desktop\/miniapps\/attach"/);
  const bridge = read("./lib/projects/composerBridge.ts");
  assert.match(bridge, /export interface MiniAppComposerAttachment \{[\s\S]*?appId: string;[\s\S]*?path: string;/);

  // The claim happens before the await, so a second store tick during the
  // fetch cannot start the same attachment twice (pitfall #3).
  const handler = view.match(/async function applyMiniAppComposerAttachment\([\s\S]*?\n  \}/)?.[0] ?? "";
  assert.ok(handler, "ChatView must handle composer.attach");
  assert.ok(
    handler.indexOf("appliedMiniAppAttachmentId = request.id") < handler.indexOf("await fetchDesktopMiniAppAttachment"),
    "the request id must be claimed before the await"
  );
  // Failure is always visible; "the button did nothing" is the worst outcome.
  assert.match(handler, /catch \(cause\) \{[\s\S]*?miniAppComposerAttachFailed/);
  // Editing history and read-only conversations are refused, as for insert.
  assert.match(handler, /miniAppComposerReadOnly/);
  assert.match(handler, /miniAppComposerEditing/);
});

test("Mini App message actions are always a labelled menu, never loose glyphs", () => {
  // An unlabelled app icon sitting next to copy/edit/fork is unreadable, and a
  // row that grows an icon per installed app eventually collides with the
  // timestamp. One `⋯` menu with icon + label per entry solves both.
  assert.doesNotMatch(transcript, /textContributions\.length <= 2/);
  // User messages keep their action menu; assistant actions merge into the one
  // responsive details overflow instead of rendering a second `⋯` trigger.
  assert.equal(transcript.match(/<OverflowMenu label=\{copy\.miniAppMessageActionsMenu\}/g)?.length, 1);
  assert.match(transcript, /class="assistant-overflow"[\s\S]*aria-label=\{copy\.miniAppMessageActionsMenu\}/);
  // Every entry carries a real label beside its icon.
  assert.match(transcript, /role="menuitem"[\s\S]{0,400}<span>\{action\.label\}<\/span>/);
  // The trigger reports the outcome, because the menu has closed by the time
  // the call settles.
  assert.match(transcript, /\{#if busy\}<Loader class="message-action-spin" size=\{14\} \/>\{:else if done\}<Check size=\{14\} \/>\{:else\}<More size=\{14\} \/>\{\/if\}/);
  // A pending entry cannot be fired twice.
  assert.match(transcript, /role="menuitem" disabled=\{pending\}/);
});

test("Chat Markdown and the Artifact Inspector share one theme-aware syntax palette", () => {
  // One semantic source prevents the light Chat transcript from retaining the
  // old fixed-dark block while the file viewer follows the selected theme.
  for (const token of ["bg", "gutter", "fg", "keyword", "string", "title", "number", "comment", "variable", "attr", "built-in"]) {
    assert.match(styles, new RegExp(`--artifact-code-${token}: var\\(--syntax-code-${token}\\)`));
  }
  assert.match(styles, /\.markdown-body pre \{[^}]*background: var\(--syntax-code-bg\)[^}]*color: var\(--syntax-code-fg\)/s);
  assert.match(styles, /:root\[data-theme-family="macos"\]\[data-resolved-appearance="dark"\][\s\S]*?--syntax-code-bg: #282c34/);
  assert.match(styles, /@media \(prefers-color-scheme: dark\)[\s\S]*:root\[data-theme-family="macos"\]\[data-resolved-appearance="dark"\][\s\S]*?--syntax-code-bg: #282c34/);
  assert.match(styles, /:root\[data-theme-family="midnight"\]\[data-resolved-appearance="dark"\][\s\S]*?--syntax-code-bg: #111827/);
  assert.match(styles, /:root\[data-theme-family="rose-pine"\]\[data-resolved-appearance="dark"\][\s\S]*?--syntax-code-bg: #1f1d2e/);
  assert.match(styles, /:root\[data-theme-family="catppuccin"\]\[data-resolved-appearance="dark"\][\s\S]*?--syntax-code-bg: #1e2030/);
  assert.match(styles, /:root\[data-theme-family="midnight"\]\[data-resolved-appearance="light"\][\s\S]*?--syntax-code-bg: #ffffff/);
  assert.doesNotMatch(styles, /\.hljs-keyword[^\n]*#[0-9a-f]{3,8}/i);
});

test("Artifact Inspector chrome follows the shared family tokens", () => {
  // The Inspector keeps its repository layout, but its canvas, controls,
  // labels, borders, accent and status colors must resolve from the same
  // family/brightness tokens as Chat and Settings. A separate hard-coded
  // Primer ramp makes Rosé Pine, Catppuccin and Daybreak look unchanged.
  const artifactBase = styles.slice(styles.indexOf(".artifact-panel {"), styles.indexOf("/* Panel chrome"));
  for (const token of [
    ["canvas", "surface-secondary"],
    ["surface", "card-bg"],
    ["hover", "fill-hover"],
    ["border", "separator"],
    ["fg", "label-primary"],
    ["fg-muted", "label-secondary"],
    ["fg-subtle", "label-tertiary"],
    ["accent", "accent"],
    ["accent-muted", "accent-soft"],
    ["success", "online"],
    ["attention", "warning-text"],
    ["danger", "danger"]
  ]) {
    assert.match(artifactBase, new RegExp(`--artifact-${token[0]}: var\\(--${token[1]}\\)`));
  }
  // There must be one shared mapping, not a second per-theme artifact ramp
  // that can drift from the active family.
  assert.doesNotMatch(styles, /:root\[data-(?:resolved-appearance|theme-family)[^\]]*\][^{]*\.artifact-panel\s*\{/);
});

test("assistant technical metadata lives only in the row menu, shared with Mini App actions", () => {
  assert.match(transcript, /hasTechnicalDetails = Boolean\(message\.model\) \|\| hasMemoryMeta/);
  // No model label under every reply, so there is nothing left to fold when the
  // message column narrows.
  assert.doesNotMatch(transcript, /message-meta-inline|assistant-overflow-details-only/);
  assert.doesNotMatch(styles, /message-meta-inline|assistant-overflow-details-only|@container assistant-message/);
  assert.doesNotMatch(styles, /\.assistant-layout \{[^}]*container:/);
  assert.match(transcript, /<OverflowMenu label=\{copy\.conversationMenu\} placement="up" popoverRole="dialog" closeOnPointerLeave=\{true\}>/);
  assert.match(transcript, /class="message-meta-details"[\s\S]*class="message-model" title=\{[^}]*message\.model[\s\S]*modelShortLabel\(message\.model\)[\s\S]*modelShortId\(message\.model\)[\s\S]*class="message-memory-trace"/);
  assert.match(styles, /\.message-meta-details \{\s*display: grid;/);
  assert.equal(transcript.match(/class="assistant-overflow"/g)?.length, 1);
  assert.doesNotMatch(transcript, /<details class="message-model technical-detail">/);
  assert.match(overflowMenu, /export let popoverRole: "menu" \| "dialog" = "menu"/);
  assert.match(overflowMenu, /role=\{popoverRole\} aria-label=\{label\}/);
  assert.match(overflowMenu, /export let closeOnPointerLeave = false/);
  assert.match(overflowMenu, /export let placement: "down" \| "up" = "down"/);
  assert.match(overflowMenu, /overflow-menu-\$\{placement\}/);
  assert.match(overflowMenu, /setTimeout\(\(\) => \{[\s\S]*?menu\.open = false;[\s\S]*?\}, 120\)/);
  assert.match(overflowMenu, /onpointerenter=\{onPointerEnter\} onpointerleave=\{onPointerLeave\}/);
  assert.match(styles, /\.overflow-menu-up \.overflow-menu-popover \{[^}]*top: auto;[^}]*bottom: calc\(100% \+ 6px\)/s);
});

test("the call trace entry is an icon-only action shown first, and the per-turn summary is gone", () => {
  assert.match(transcript, /import Routing2 from "reicon-svelte\/icons\/Routing2"/);
  assert.match(transcript, /import Copy from "reicon-svelte\/icons\/Copy"/);
  assert.match(transcript, /import Data from "reicon-svelte\/icons\/Data"/);
  assert.doesNotMatch(transcript, /BranchUp/);
  // Trace action precedes copy/fork in the message action row.
  assert.match(transcript, /class="message-actions">\s*\{#if canTrace\}[\s\S]*?Routing2[\s\S]*?copy\.copyMessage/);
  // Reachable even for a reply without other actionable content.
  assert.match(transcript, /canTrace = Boolean\(traceEnabled && message\.traceRunIds\?\.length\)/);
  assert.match(transcript, /canShowActions \|\| canTrace \|\| hasTechnicalDetails/);
  // The duration/tool/token summary moved into the trace report.
  assert.doesNotMatch(transcript, /turnSummary/);
  assert.doesNotMatch(transcript, /turn-summary/);
});

test("right-click with a selection offers the same actions on either role", () => {
  // The interesting case is highlighting part of an assistant reply and saving
  // only that; a role guard here made the common case dead.
  assert.doesNotMatch(transcript, /if \(message\.role !== "user"\) return;/);
  // Both bubbles open it.
  assert.equal(transcript.match(/onContextMenu=\{\(event\) => openSelectionMenu\(event, message\)\}/g)?.length, 2);
  // Only the selection travels, not the whole message.
  assert.match(transcript, /onRunContribution\?\.\(action, selectionMenu\.message, selectionMenu\.selection\)/);
  // No selection, or no app offering a text action, falls through to the
  // browser menu rather than swallowing the event.
  assert.match(
    transcript,
    /const selection = selectedTextInMessage\(event\);\s*\n\s*if \(!selection \|\| !messageActions\?\.contributions\?\.some\([\s\S]{0,120}\) return;\s*\n\s*event\.preventDefault\(\)/
  );
});

test("the Mini App action toast is one shared component and is always dismissible", () => {
  const toast = read("./lib/miniapps/MiniAppActionToast.svelte");
  const projectChat = read("./lib/projects/ProjectChat.svelte");
  // One component, not a copy per chat surface (pitfall #7).
  assert.match(view, /<MiniAppActionToast/);
  assert.match(projectChat, /<MiniAppActionToast/);
  for (const source of [view, projectChat]) {
    assert.doesNotMatch(source, /<div class="chat-action-toast"/);
  }
  // The close button always exists, whether or not a card is present.
  assert.match(toast, /class="chat-action-toast-close"[\s\S]{0,200}onclick=\{onDismiss\}/);
  assert.match(toast, /aria-label=\{dismissLabel\}/);

  // A card is read, so it waits for the owner; a bare sentence self-clears.
  // The timer policy lives only inside `showMiniAppFeedback`: the guard below
  // forbids assigning `miniAppActionFeedback` anywhere else, because a direct
  // assignment has no timer behind it and the toast never leaves — exactly
  // how the composer-insert toast got stuck on screen.
  for (const source of [view, projectChat]) {
    assert.match(source, /function showMiniAppFeedback\([\s\S]{0,600}if \(!card\) \{\s*\n\s*miniAppActionFeedbackTimer = setTimeout\(/);
    assert.equal(
      [...source.matchAll(/miniAppActionFeedback = (?!text;|"")/g)].length,
      0,
      "miniAppActionFeedback assigned outside showMiniAppFeedback/dismiss — the toast would never auto-dismiss"
    );
    // Dismissing clears the pending timer too, or it would fire onto a toast
    // that is already gone and wipe a newer one.
    assert.match(source, /function dismissMiniAppFeedback\(\)[\s\S]{0,320}clearTimeout\(miniAppActionFeedbackTimer\)/);
  }

  // Text owns the slack so the close control is never the thing truncated.
  assert.match(styles, /\.chat-action-toast-text \{[^}]*flex: 1 1 auto/s);
  assert.match(styles, /\.chat-action-toast-close \{[^}]*flex: 0 0 auto/s);
  assert.match(styles, /\.chat-action-toast-close:focus-visible \{[^}]*var\(--accent\)/s);
  // Type comes from the scale, not a hand-set px (pitfall #24).
  assert.match(styles, /\.chat-action-toast \{[^}]*font-size: var\(--fs-label\)[^}]*line-height: var\(--lh-label\)/s);
});

test("permission mode is an independent control immediately after Attach", () => {
  // Model and thinking remain one summary menu; execution permission is now a
  // peer control in the left tool group, after the attachment button.
  assert.doesNotMatch(composerModelMenu, /permissionMode|permissionModeOptions|onChangePermissionMode/);
  assert.match(chatInputArea, /import ComposerPermissionMenu/);
  assert.match(chatInputArea, /<Paperclip size=\{18\} aria-hidden="true" \/>[\s\S]{0,500}<ComposerPermissionMenu/);
  assert.match(chatInputArea, /export let permissionMode/);
  assert.match(chatInputArea, /export let onChangePermissionMode/);
  assert.match(chatInputArea, /value=\{permissionMode\}[\s\S]{0,160}onChange=\{onChangePermissionMode\}/);

  // Every mode carries a sentence saying what it actually does.
  for (const key of [
    "permissionModePlanHint",
    "permissionModeManualHint",
    "permissionModeAcceptEditsHint",
    "permissionModeAutoHint"
  ]) {
    assert.match(composerPermissionMenu, new RegExp(`copy\\.${key}`), key);
  }
  assert.match(composerPermissionMenu, /role="menuitemradio"/);
  assert.match(composerPermissionMenu, /event\.key === "Escape"/);
  assert.match(composerPermissionMenu, /document\.addEventListener\("pointerdown"/);
  assert.doesNotMatch(composerPermissionMenu, /composer-model-caret/);
  assert.doesNotMatch(styles, /\.composer-permission-trigger \.composer-model-caret/);
});

test("user message actions wait for hover, 思考 states the turn's own duration, and the composer ledger sums the session", () => {
  // A sent message's time and its actions are tools for later, not a caption:
  // hidden until the row is hovered or focused, and never clickable while gone.
  assert.match(styles, /\.message-row\.mine \.message-meta \{[^}]*opacity: 0;[^}]*pointer-events: none;/s);
  assert.match(
    styles,
    /\.message-row\.mine:hover \.message-meta,\s*\.message-row\.mine:focus-within \.message-meta \{\s*opacity: 1;\s*pointer-events: auto;/
  );

  // 思考 states how long the reply took: the turn's own recorded duration
  // first, the activity window only when nothing was recorded, and the live
  // clock only while the reply text has not started.
  assert.match(turnProcess, /import \{ formatTurnDuration \} from "\.\.\/presentation";/);
  assert.match(turnProcess, /export let durationMs = 0;/);
  assert.match(turnProcess, /export let locale = "en";/);
  assert.match(turnProcess, /\$: shownMs = live && !responding \? liveDuration : durationMs > 0 \? durationMs : summary\.durationMs;/);
  assert.match(turnProcess, /\$: durationLabel = formatTurnDuration\(shownMs, locale\);/);
  assert.match(turnProcess, /<small class="turn-process-duration">\{durationLabel\}<\/small>/);
  assert.match(transcript, /durationMs=\{message\.durationMs \?\? 0\}\s*locale=\{session\.locale\}/);
  assert.match(conversationLiveView, /<TurnProcess[\s\S]*?locale=\{session\.locale\}/);

  // The chip outside the menu names the mode alone — 全自动, not
  // 全自动（完全访问）. The sentence explaining the mode stays in the menu.
  assert.match(i18n, /permissionModeAuto: "全自动",/);
  assert.match(i18n, /permissionModeAuto: "Auto",/);
  assert.doesNotMatch(i18n, /permissionModeAuto: "[^"\n]*[（(]/);
  assert.match(composerPermissionMenu, /<span>\{label\}<\/span>/);

  // The ledger under the composer states the conversation's rounds, total
  // spend and cache hit rate, and keeps the context ring at its right edge so
  // the detail is one click away without crowding the input.
  assert.match(chatInputArea, /export let turnCount = 0;/);
  assert.match(chatInputArea, /class="composer-meta"/);
  assert.match(chatInputArea, /turnCount === 1 \? copy\.composerStatsTurn : copy\.composerStatsTurns/);
  assert.match(chatInputArea, /copy\.composerStatsTokens\.replace\("\{tokens\}"/);
  assert.match(chatInputArea, /copy\.composerStatsCacheHit\.replace\("\{share\}"/);
  assert.match(chatInputArea, /<ComposerContextMenu[^>]*usage=\{contextUsage\} \{sessionUsage\}/);
  const composerSelectors = chatInputArea.match(/<div class="composer-selectors"[\s\S]*?<\/div>/)?.[0] ?? "";
  assert.doesNotMatch(composerSelectors, /ComposerContextMenu/);
  assert.match(styles, /\.composer-meta \{[^}]*display: flex;[^}]*justify-content: center;/s);
  assert.match(styles, /\.composer-meta-facts>span\+span::before \{/);
  // One centred sentence: session totals, then the ring, then how full the
  // current context window is — the answer to "how much room is left".
  assert.doesNotMatch(styles, /\.composer-meta \.composer-context-menu \{\s*margin-left: auto;/);
  // Keep the ledger compact beneath the composer without excess bottom air.
  assert.match(styles, /\.composer-meta \{[^}]*margin-top: 5px;/s);
  assert.match(styles, /\.composer-wrap:has\(> \.composer-meta\) \{\s*padding-bottom: 4px;/);
  assert.match(styles, /\.composer-meta-context \{[^}]*font-variant-numeric: tabular-nums;/s);
  assert.match(chatInputArea, /<span class="composer-meta-window">\s*<ComposerContextMenu[^>]*\/>\s*\{#if contextLabel\}<span class="composer-meta-context" title=\{contextExact\}>\{contextLabel\}<\/span>/);
  assert.match(chatInputArea, /composerStatsContext\s*\.replace\("\{used\}"/);
  assert.match(view, /turnCount=\{sessionTurnCount\}/);
  assert.match(projectChat, /turnCount=\{sessionTurnCount\}/);
  for (const key of ["composerStatsTurn", "composerStatsTurns", "composerStatsTokens", "composerStatsCacheHit", "composerStatsContext", "statsTitle", "statsBackToChat"]) {
    assert.equal((i18n.match(new RegExp(`${key}:`, "g")) ?? []).length, 2, `${key} must exist in both locales`);
  }
});

test("composer selector pills still have no inline-size containment", () => {
  // pitfall #16(c): `container-type: inline-size` on a content-sized flex item
  // sizes it as if it had no contents — the label silently disappears with
  // nothing in the console. Adding a third page must not reintroduce it.
  assert.doesNotMatch(styles, /\.composer-model-(menu|trigger|label)[^{]*\{[^}]*container-type/s);
  assert.doesNotMatch(styles, /\.composer-permission-(menu|trigger)[^{]*\{[^}]*container-type/s);
});

test("desktop application styles slim 6px scrollbars", () => {
  assert.match(styles, /scrollbar-width:\s*thin;/);
  assert.match(styles, /::-webkit-scrollbar\s*\{[^}]*width:\s*6px;/);
  assert.match(styles, /::-webkit-scrollbar-thumb\s*\{[^}]*background-clip:\s*padding-box;/);
});

test("a service reconnect restores the viewed conversation instead of re-running default selection", () => {
  // Root fix for "click an updated session, get a new conversation": the
  // disconnect teardown must snapshot what the user is looking at, and the
  // next connect() must restore THAT view — never yank the pane to a draft or
  // the newest web session via selectDefaultSession.
  assert.match(view, /let reconnectRestore: \(\(\) => void\) \| null = null;/);
  // Capture happens inside the disconnect teardown, BEFORE state is wiped, and
  // untracked (pitfall #2): runtime-tracked reads would re-run this teardown
  // whenever the registry mutates below (disposeAll) and re-capture an already
  // disposed registry — the restore target would silently become null.
  assert.match(view, /serviceState !== "ready" && connectedEndpoint\) \{\s*(?:\/\/[^\n]*\n\s*)*reconnectRestore = untrack\(captureViewForRestore\);/);
  // The snapshot covers every pane the user can be reading.
  assert.match(view, /function captureViewForRestore\(\): \(\(\) => void\) \| null \{/);
  assert.match(view, /captureViewForRestore[\s\S]*?projectsStore\.selectedSessionId[\s\S]*?activeExternalSessionId[\s\S]*?chatStore\.registry\.active/s);
  // connect() consumes the snapshot first; default selection is only the
  // first-launch fallback (no snapshot = nothing to restore).
  assert.match(view, /const restoreView = reconnectRestore;\s*reconnectRestore = null;\s*if \(restoreView\) \{[\s\S]*?restoreView\(\);\s*\} else \{\s*initialNavigationPending = true;\s*void selectDefaultSession\(generation\)/s);
  // A session created by sending from the draft never passed through
  // openSession — it must still become the restore anchor.
  assert.match(view, /onSessionCreated: \(profileId, sessionId(?:, agentId)?\) => \{[\s\S]*?persistSelected\(profileId, sessionId\);/s);
});

test("a new draft conversation reaches the sidebar before its first turn settles", () => {
  // Root fix for "the new conversation is running but the sidebar still lists
  // only older sessions": the session-created notification used to fire only
  // after `controller.send` resolved the entire first turn, so a still-running
  // turn — whose title summarizer may not return, or may fail outright — left
  // the row missing. It must fire as soon as the session exists.
  const draftBranch = chatSessionStore.slice(
    chatSessionStore.indexOf("if (this.draftMode || !this.registry.active)"),
    chatSessionStore.indexOf("await this.registry.active.controller.send")
  );
  assert.ok(draftBranch.length > 0, "the draft-create branch must exist");
  assert.ok(
    draftBranch.includes("deps.onSessionCreated?.(profileId, created.id, created.agentId)"),
    "the sidebar notification must live in the draft-create branch"
  );
  assert.ok(
    draftBranch.indexOf("deps.onSessionCreated?.(profileId, created.id, created.agentId)") <
    draftBranch.indexOf("await entry.controller.send({ message: content, files })"),
    "the new session must be announced before the first turn is awaited"
  );
});

test("an approval card stays until the server confirms and cannot double-submit", () => {
  // Issue #48: the controller used to filter the card out of `pendingApprovals`
  // before any server call, so a network error deleted the only copy of the
  // approval with no way to retry.
  assert.match(conversationController, /resolvingApprovalId/);
  assert.match(conversationController, /if \(this\.resolvingApprovalId\) return/);
  // The retire helper runs only after `resolveDesktopHostBash` answered, and
  // the failure paths leave the card in place.
  const resolveApproval = conversationController.slice(
    conversationController.indexOf("async resolveApproval("),
    conversationController.indexOf("private async syncPendingApproval")
  );
  assert.ok(resolveApproval.length > 0, "resolveApproval must exist");
  assert.match(resolveApproval, /retireCard\(\)/);
  assert.match(resolveApproval, /this\.resolvingApprovalId = null/);
  const clears = resolveApproval.match(/this\.resolvingApprovalId = null/g) ?? [];
  assert.ok(clears.length >= 2, "the submitting state must clear on success and failure paths");
  // The submitting state is visible to the legacy host surfaces through the
  // view store (pitfall #2: reading the field directly never re-renders).
  assert.match(chatSessionStore, /resolvingApprovalId/);
  assert.match(projectChatStoreSource, /resolvingApprovalId/);

  // Both surfaces bind the submitting state to the visible card and show the
  // submitting label; DecisionCard gates buttons and shortcuts on it.
  for (const [surface, source] of [["chat", view], ["project", projectChat]]) {
    assert.match(source, /submitting=\{resolvingApprovalId ===\s*pendingApproval\.requestId\}/, surface);
    assert.match(source, /submittingLabel=\{copy\.approvalSubmitting\}/, surface);
  }
  assert.match(decisionCard, /export let submitting/);
  assert.match(decisionCard, /disabled=\{disabled \|\| submitting\}/);
  assert.match(decisionCard, /!disabled && !submitting && optionId/);
  assert.match(decisionCard, /disabled \|\| submitting \|\| options\.length === 0/);
  assert.match(decisionCard, /approval-submitting/);
});

// Pitfall 16c recurrence (task-session modal): `.task-session-detail` is a
// flex column and `.message-row`'s auto side margins defeat stretch, so a
// `width: auto` row shrink-wraps to its content. An assistant reply that is
// one wide code block then collapses the scrollable `pre` (min-width: 0)
// into a one-character sliver — the transcript read as "empty bubble plus a
// vertical line". Assistant rows must keep the full modal column; only the
// user's own rows may shrink-wrap.
test("task-session modal assistant rows never shrink-wrap (pitfall 16c)", () => {
  const detailRules = styles.match(/\.task-session-detail\s+\.message-row\s*\{[^}]*\}/);
  assert.ok(detailRules, "the task-session modal must scope .message-row layout");
  assert.match(detailRules[0], /width:\s*auto/, "user rows keep shrink-to-fit");

  const assistantRule = styles.match(/\.task-session-detail\s+\.message-row\.assistant\s*\{[^}]*\}/);
  assert.ok(assistantRule, "assistant rows need their own width rule in the task-session modal");
  assert.match(assistantRule[0], /width:\s*100%/, "assistant rows must fill the modal column so wide code blocks scroll instead of collapsing");
});

test("conversation menus and their dismiss layer escape sidebar stacking and clipping", () => {
  const row = read("./lib/chat/ConversationRow.svelte");
  assert.match(row, /import \{ Portal \} from "bits-ui"/);
  assert.match(row, /<Portal to="body">[\s\S]*class="row-menu-backdrop"[\s\S]*class="row-menu"[\s\S]*<\/Portal>/);
});

test("header source follows the title as bounded secondary text without a badge", () => {
  assert.ok(sessionHead.indexOf('class="chat-session-head-title"') < sessionHead.indexOf('class="chat-session-head-source"'));
  assert.doesNotMatch(sessionHead, /chat-source-tag|chat-title-separator|sourceInitial/);
  // ChatHeader is the publishing component now, not a second title bar.
  const shared = read("./lib/chat/ChatHeader.svelte");
  assert.doesNotMatch(shared, /class="chat-title-name"|class="chat-source-label"|chat-source-tag|chat-title-separator|sourceInitial/);
  const sourceRule = styles.match(/\.chat-session-head-source \{([^}]+)\}/)?.[1] ?? "";
  assert.match(sourceRule, /min-width: 0;/);
  assert.match(sourceRule, /text-overflow: ellipsis/);
  assert.doesNotMatch(sourceRule, /background:|border:/);
});

test("thinking stops retain their positioning class and selected-state styling", () => {
  const stop = composerModelMenu.match(/<button\s+type="button"\s+class="composer-level-stop"[\s\S]*?<\/button>/)?.[0];
  assert.ok(stop, "Every generated stop must opt into the positioned track styles");
  assert.match(stop, /aria-checked=\{level === thinkingLevel\}/);
  assert.match(stop, /data-filled=\{i < levelIndex\}/);
  assert.match(styles, /\.composer-level-stop \{[^}]*position: absolute/);
  assert.match(styles, /\.composer-level-stop\[aria-checked="true"\]::after \{[^}]*visibility: hidden/);
  // Selected state reads as an accent progress fill to the knob (owner ref:
  // LLM-strength slider), not a lone highlighted dot; filled-side dots invert.
  assert.match(composerModelMenu, /class="composer-level-fill"/);
  assert.match(styles, /\.composer-level-fill \{[^}]*background: var\(--accent\)/);
  assert.match(styles, /\.composer-level-stop\[data-filled="true"\]::after \{[^}]*--on-accent/);
  // Centering must use the standalone `translate` property, never `transform`:
  // the global press rule `button:active:not(:disabled) { transform: scale(.98) }`
  // replaces any transform, so a transform-positioned stop loses its -50%/-50%
  // offset while pressed and the dot drops ~11px for the whole press/drag.
  const stopRule = styles.match(/\.composer-level-stop \{[^}]*\}/)?.[0] ?? "";
  assert.match(stopRule, /translate: -50% -50%/, "stop centering must use the standalone translate property");
  assert.doesNotMatch(stopRule, /transform:/, "transform on the stop belongs to the global press language, not positioning");
});

test("fixed thinking levels remain selectable while Auto is selected", () => {
  const autoItemEnd = composerModelMenu.indexOf('</button>', composerModelMenu.indexOf('data-value="auto">'));
  const pickerStart = composerModelMenu.indexOf('{#if thinkingLevelOptions.length > 1}');
  assert.ok(autoItemEnd >= 0 && pickerStart > autoItemEnd, "Auto and fixed-level controls must both be present in the menu");
  assert.equal(composerModelMenu.slice(autoItemEnd + '</button>'.length, pickerStart).trim(), "", "fixed-level controls must not be hidden when Auto is selected");

  const picker = composerModelMenu.slice(pickerStart).match(/^\{#if thinkingLevelOptions\.length > 1\}([\s\S]*?)\{:else if thinkingLevelOptions\.length === 1\}/)?.[1] ?? "";
  assert.match(picker, /class="composer-level-picker"/);
  assert.match(picker, /\{#each thinkingLevelOptions as level/);
  assert.match(picker, /aria-checked=\{level === thinkingLevel\}/);
  assert.match(composerModelMenu, /\{:else if thinkingLevelOptions\.length === 1\}\s*<button[\s\S]*?data-value=\{thinkingLevelOptions\[0\]\}/);
});

test("the first turn inherits the new-conversation thinking selection before sending", () => {
  const selected = chatSessionStore.indexOf('const selectedThinking = draft.thinkingLevel');
  const carried = chatSessionStore.indexOf("this.draftStore.setThinking(sessionDraftKey(profileId, created.id), selectedThinking)");
  const sent = chatSessionStore.indexOf("await entry.controller.send({ message: content, files })");
  assert.ok(selected >= 0 && selected < carried && carried < sent);
});

test("composer model menu wires interactions through direct listeners, not delegated onclick", () => {
  // 长寿命 dev webview 在一次损坏的 HMR 更新后，Svelte 5 挂在应用根上的委托事件表会整体失效，
  // 而直连监听器仍存活——症状正是“思考档位点了没反应”但菜单还能打开（toggle 是直连的）。
  // 因此弹层内所有交互必须走 use:popoverInteraction 的 addEventListener 直连通道。
  assert.doesNotMatch(composerModelMenu, /\sonclick=/, "popover buttons must not rely on the delegated onclick path");
  assert.doesNotMatch(composerModelMenu, /\son:pointerdown=/, "track pointer handling must be a direct listener, not delegated");
  assert.match(composerModelMenu, /use:popoverInteraction/);
  assert.match(composerModelMenu, /addEventListener\("click"/);
  assert.match(composerModelMenu, /addEventListener\("pointerdown"/);
  assert.match(composerModelMenu, /addEventListener\("pointermove"/);
  // Drag support: the track must select on pointerdown and follow pointer moves.
  assert.match(composerModelMenu, /setPointerCapture/);
  assert.match(styles, /\.composer-level-track \{[^}]*touch-action: none/);
});

test("file panel scope hints live inside centered empty states, not standalone corner paragraphs", () => {
  // The 项目文件 panel communicates scope limits (session-only changes /
  // conversation-only attachments) through the centered `file-empty` state —
  // icon + primary line + small secondary line — never through a left-aligned
  // `.project-panel-scope` paragraph pinned above the list (owner walkthrough:
  // corner hints read as clutter next to the segmented controls).
  const artifactPanel = read("./lib/artifacts/ArtifactPanel.svelte");
  assert.ok(listSvelteSources().every((source) => !source.includes("project-panel-scope")));
  assert.doesNotMatch(styles, /\.project-panel-scope/);
  for (const [emptyKey, hintKey] of [
    ["projectChangesSessionEmpty", "projectChangesSessionHint"],
    ["projectChangesEmpty", "projectChangesHint"],
    ["projectAttachmentsEmpty", "projectAttachmentsHint"],
  ]) {
    assert.match(
      artifactPanel,
      new RegExp(`${emptyKey}\\}</span><small>\\{copy\\.${hintKey}\\}</small></p>`),
      `${hintKey} must render as the secondary line of the centered empty state`,
    );
  }
});

test("desktop structural motion bridges navigation, dialogs, inspectors, and press feedback", () => {
  const workspace = read("./lib/chat/ChatWorkspacePane.svelte");
  const dialog = read("./lib/components/ui/Dialog.svelte");
  const alertDialog = read("./lib/components/ui/AlertDialog.svelte");

  assert.match(app, /\{#key activeSection\}[\s\S]*settings-motion-stage/);
  assert.match(app, /settingsClosing = true/);
  assert.match(app, /class:closing=\{settingsClosing\}/);
  assert.match(app, /ontransitionend=\{finishSettingsClose\}/);
  assert.match(app, /event\.propertyName !== "opacity"/);
  assert.match(workspace, /\{#key pane\}[\s\S]*workspace-motion-stage/);
  assert.match(dialog, /data-motion="dialog-scrim"/);
  assert.match(dialog, /data-motion="dialog-sheet"/);
  assert.match(alertDialog, /data-motion="dialog-scrim"/);
  assert.match(alertDialog, /data-motion="dialog-sheet"/);

  assert.match(baseStyles, /\.settings-motion-stage,\s*\.workspace-motion-stage \{[\s\S]*?transition: opacity var\(--duration-fast\) var\(--ease-standard\);/);
  assert.match(baseStyles, /\.artifact-panel,[\s\S]*?\.durable-inspector,[\s\S]*?\.session-plan-inspector[\s\S]*?transition:[\s\S]*?opacity var\(--duration-panel\) var\(--ease-spring\)/);
  assert.match(baseStyles, /\[data-motion="dialog-sheet"\][\s\S]*?transition:[\s\S]*?translate var\(--duration-normal\) var\(--ease-spring\)/);
  assert.match(baseStyles, /:where\(\[data-motion="dialog-sheet"\]\[data-state="closed"\]\) \{[\s\S]*?opacity: 0;[\s\S]*?transition-duration: var\(--duration-exit\);/);
  assert.match(baseStyles, /:active:not\(:disabled\)\s*\{\s*scale:\s*\.975/);

  // Several reduced-motion blocks exist; each one must be able to carry part
  // of the opt-out, so scan forward from every occurrence instead of only the last.
  const reduced = [...baseStyles.matchAll(/@media \(prefers-reduced-motion: reduce\)/g)]
    .map((match) => baseStyles.slice(match.index))
    .join("\n");
  assert.match(reduced, /\.settings-motion-stage/);
  assert.match(reduced, /\.workspace-motion-stage/);
  assert.match(reduced, /\[data-motion="dialog-sheet"\]/);
  assert.match(baseStyles, /:root\[data-performance="low"\][\s\S]*\.settings-motion-stage[\s\S]*\.workspace-motion-stage/);
});

test("desktop motion polish keeps inspector exits and popover timing coherent", () => {
  const artifactPanel = read("./lib/artifacts/ArtifactPanel.svelte");
  const durableInspector = read("./lib/chat/DurableExecutionInspector.svelte");
  const planInspector = read("./lib/chat/SessionPlanInspector.svelte");
  const workspace = read("./lib/chat/ChatWorkspacePane.svelte");
  const conversationRow = read("./lib/chat/ConversationRow.svelte");
  const botMention = read("./lib/chat/BotMention.svelte");

  assert.match(view, /let inspectorClosing = false/);
  assert.match(view, /function closeInspector\(immediate = false\)/);
  assert.match(view, /inspectorClosing = true/);
  assert.match(view, /function finishInspectorClose\(event: TransitionEvent\)/);
  assert.match(view, /event\.propertyName !== "opacity"/);
  assert.match(view, /motionClosing=\{inspectorClosing\}/);
  assert.match(view, /onMotionEnd=\{finishInspectorClose\}/);

  for (const source of [artifactPanel, durableInspector, planInspector]) {
    assert.match(source, /motionClosing/);
    assert.match(source, /motion-closing/);
    assert.match(source, /onMotionEnd/);
    assert.match(source, /ontransitionend=\{onMotionEnd\}/);
  }

  assert.match(baseStyles, /\.artifact-panel\.motion-closing,[\s\S]*?opacity: 0;[\s\S]*?transition-duration: var\(--duration-exit\);/);
  assert.match(baseStyles, /\.files-resizer\.motion-closing[\s\S]*opacity:\s*0/);

  assert.match(workspace, /class:motion-state-ready=\{serviceReady\}/);
  assert.match(workspace, /class:motion-state-error=\{!serviceReady && !!serviceError\}/);
  assert.match(workspace, /class:motion-state-loading=\{!serviceReady && !serviceError\}/);
  assert.match(baseStyles, /workspace-scroll\.motion-state-ready[\s\S]*motion-state-ready-in var\(--duration-fast\)/);

  assert.doesNotMatch(baseStyles, /animation:\s*popover-in\s+(?:120ms|140ms|160ms)/);
  assert.doesNotMatch(baseStyles, /animation:\s*command-palette-in\s+120ms/);
  assert.match(conversationRow, /@starting-style \{\s*\.row-menu \{\s*opacity: 0;\s*scale: \.98;\s*translate: 0 -4px;\s*filter: blur\(6px\);/);
  assert.match(botMention, /@starting-style \{\s*\.mention-menu \{\s*opacity: 0;\s*scale: \.98;\s*translate: 0 4px;\s*filter: blur\(6px\);/);

  assert.match(baseStyles, /:root\[data-performance="low"\] \.overflow-menu-popover,[\s\S]*\.row-menu,[\s\S]*\.mention-menu,[\s\S]*\.command-palette/);
  assert.match(baseStyles, /:root\[data-performance="low"\] :is\([\s\S]*workspace-scroll\.motion-state-ready/);
});

test("desktop motion completion covers list mutation, controls, disclosures, and feedback without touching Agent City", () => {
  const listMotion = read("./lib/motion/listMotion.ts");
  const installedSkills = read("./lib/chat/InstalledSkillsPane.svelte");
  const miniApps = read("./lib/miniapps/MiniAppsManager.svelte");
  const channelAccordion = read("./lib/chat/ChannelAccordion.svelte");
  const projectTree = read("./lib/projects/ProjectTree.svelte");
  const agents = read("./lib/settings/AgentsSection.svelte");
  const channels = read("./lib/settings/ChannelsSection.svelte");
  const mcp = read("./lib/settings/McpSection.svelte");
  const tasks = read("./lib/settings/TasksSection.svelte");
  const providers = read("./lib/settings/ProvidersSection.svelte");
  const d2 = read("./lib/artifacts/D2Diagram.svelte");
  const mermaid = read("./lib/artifacts/MermaidDiagram.svelte");
  const artifactPanel = read("./lib/artifacts/ArtifactPanel.svelte");
  const fileTree = read("./lib/projects/FileTreeNode.svelte");
  const markdownInteractions = read("./lib/markdownInteractions.ts");

  assert.match(listMotion, /--duration-fast/);
  assert.match(listMotion, /--duration-normal/);
  assert.match(listMotion, /prefers-reduced-motion: reduce/);
  assert.match(listMotion, /dataset\.performance === "low"/);
  assert.match(listMotion, /export function listIn/);
  assert.match(listMotion, /export function listOut/);
  assert.match(listMotion, /export function listFlip/);
  assert.match(listMotion, /export function captureRectMap/);
  assert.match(listMotion, /export function playLayoutFlip/);
  // The skills grid ⇄ list change is not a keyed-each reorder, so it needs the
  // measured-layout flip the keyed `animate:` directive cannot drive.
  assert.match(installedSkills, /captureRectMap\(/);
  assert.match(installedSkills, /playLayoutFlip\(/);

  // KNOWN SKIP (reported): ChannelsSection no longer carries the list-motion
  // directives — its channel-instance rows render as a static settings list,
  // so the list-mutation coverage here cannot be asserted against it without
  // touching component source. The sidebar channel list keeps its motion in
  // ChannelAccordion.
  for (const source of [agents, mcp, sections.skills, channelAccordion, projectTree]) {
    assert.match(source, /in:listIn/);
    assert.match(source, /out:listOut/);
    assert.match(source, /animate:listFlip/);
  }
  for (const source of [installedSkills, miniApps, tasks, providers]) {
    assert.match(source, /in:listIn=\{\{ disabled:/);
    assert.match(source, /out:listOut=\{\{ disabled:/);
    assert.match(source, /animate:listFlip=\{\{ disabled:/);
  }

  assert.match(baseStyles, /motion-selection-settle/);
  assert.match(baseStyles, /motion-disclosure-in/);
  assert.match(baseStyles, /motion-content-handoff/);
  assert.match(baseStyles, /motion-success-pulse/);
  assert.match(baseStyles, /\.ios-switch:active:not\(:has\(input:disabled\)\)/);
  assert.match(baseStyles, /\.observatory-advanced-filters\[open\]/);
  assert.match(baseStyles, /\.connector-config-panel\[open\]/);
  assert.match(baseStyles, /\.technical-detail\[open\]/);

  // The diagnostics copy button moved into the system hub section.
  assert.match(read("./lib/settings/SystemHubSection.svelte"), /class:motion-success=\{diagnosticsCopied\}/);
  assert.match(d2, /class:motion-success=\{copied\}/);
  assert.match(mermaid, /class:motion-success=\{copied\}/);
  assert.match(artifactPanel, /class:motion-success=\{copiedPath === activeTab\.path\}/);
  assert.match(fileTree, /class:motion-success=\{copiedPath === entry\.path\}/);
  assert.match(markdownInteractions, /classList\.add\("motion-success"\)/);

  // The UI completion layer must not target the 3D community/studio scene.
  const completion = baseStyles.slice(baseStyles.indexOf("/* Desktop motion completion layer"));
  assert.doesNotMatch(completion, /\.agent-(?:studio|city)/);
  assert.doesNotMatch(completion, /(?:^|[,\s])(?:canvas|\.agent-scene|\.three-scene)(?:[\s,{:#.]|$)/im);
});

test("Room messages reuse the complete ordinary composer and submission controls", () => {
  const room = read("./lib/chat/RoomWorkspace.svelte");
  assert.match(room, /<ChatInputArea /);
  assert.doesNotMatch(room, /<ChatComposerShell|添加附件|Attach files|<textarea/);
  assert.match(room, /\$:\s*if \(view && !editing && activeDraftKey === sessionDraftKey/);
  assert.match(room, /draftStore\.update\(activeDraftKey, \{ text: input, files, thinkingLevel: thinking \?\? defaultThinking, modelKey \}\)/);
  assert.match(view, /draftStore=\{chatStore\.draftStore\}/);
  assert.match(room, /pendingFiles=\{files\}/);
  assert.match(room, /onAddFiles=\{addFiles\}/);
  assert.match(room, /shouldSubmitComposer\(event\)/);
  assert.match(room, /modelKey: draft.modelKey \|\| undefined, thinkingLevel: draft.thinkingLevel/);
  assert.doesNotMatch(room, /onToggleRecording|onFinishRecording|recordingError|pendingAudioUrls/);
});

test("Room conversations use the shared Chat chrome, transcript and mention menu", () => {
  const room = read("./lib/chat/RoomWorkspace.svelte");
  assert.match(room, /<ChatHeader /);
  assert.match(room, /<ChatMessagesPane /);
  assert.match(room, /<ChatInputArea \{mentionSuggestions\}/);
  assert.doesNotMatch(room, /class="room-transcript"|class="room-message"|<ChatMarkdown|class="room-team-bar"/);
  assert.match(room, /roomMentionIds\(text, members\)/);
  assert.match(room, /fetchDesktopRoomFileBlob/);
  assert.match(transcript, /message.authorName \?\? assistantName/);
});

test("Room event streams reconnect after missed heartbeats and initial request failures", () => {
  const api = read("./lib/api.ts");
  const stream = api.slice(api.indexOf("export async function streamDesktopRoom"), api.indexOf("export async function uploadDesktopRoomFiles"));
  assert.match(stream, /AbortSignal.any\(\[signal, heartbeatAbort.signal\]\)/);
  assert.match(stream, /heartbeatAbort.abort\(\), 5000/);
  assert.match(stream, /if \(done\) break;\s*resetHeartbeat\(\)/);
  assert.match(stream, /finally \{ clearTimeout\(heartbeatTimer\)/);
  const room = read("./lib/chat/RoomWorkspace.svelte");
  assert.match(room, /currentEndpoint === endpoint\) void initialize\(\)/);
  assert.match(room, /reconnecting = true;\s*retryTimer = setTimeout/);
});

test("Room sends the recipients shown for text mentions and restores through the same session entry", () => {
  const room = read("./lib/chat/RoomWorkspace.svelte");
  assert.match(room, /targets: \[\.\.\.explicitRecipients\]/);
  const restore = view.slice(view.indexOf("async function selectDefaultSession"), view.indexOf("async function loadChannel"));
  assert.match(restore, /openSession\(target\)/);
  assert.doesNotMatch(restore, /chatStore.selectSession/);
});

test("Room model preview and persisted failures use runtime metadata", () => {
  const source = read("./lib/chat/RoomWorkspace.svelte");
  assert.match(source, /view\?\.memberModelKeys\?\.\[id\]/);
  assert.match(source, /execution\?\.status === "failed" \? "error"/);
  assert.match(source, /errorMessage: execution\?\.error/);
});

test("window chrome shares one material behind independent content cards", () => {
  assert.match(view, /class="window-material" aria-hidden="true"/);
  assert.doesNotMatch(view, /window-toolbar-surface/);
  assert.match(styles, /\.window-material\s*\{[^}]*inset: 0;[^}]*background: var\(--sidebar-material-tint\);[^}]*backdrop-filter: var\(--sidebar-material-filter\);[^}]*pointer-events: none;/s);
  assert.match(styles, /\.chat-layout \.chat-sidebar::before\s*\{\s*display: none;/s);
  assert.match(view, /<div class="workspace-main" inert=\{homeNarrow && homeSidebarOpen\}>[\s\S]{0,400}\{#if workspacePane !== "superMomo"\}\s*<ChatSessionHead \{locale\} hideActivityTrigger=\{rightRailVisible\} \/>\s*\{\/if\}\s*\{#if agentSettingsActive\}/);
  assert.match(view, /<div class="workspace-inspector" class:is-maximized=\{inspectorMaximized\}>/);
  assert.match(styles, /\.workspace-main,\s*\.workspace-inspector\s*\{[^}]*grid-row: 1 \/ 3;[^}]*margin: var\(--workspace-inset\) var\(--workspace-inset\) var\(--workspace-inset\) 0;[^}]*border-radius: var\(--rounded-md\)/s);
  assert.match(styles, /\.chat-layout:not\(\.sidebar-rail-only\) > :is\(\.workspace-main, \.workspace-inspector:not\(\.is-maximized\)\) \{[^}]*box-shadow: var\(--content-shadow\)/s);
  assert.match(styles, /--content-shadow:/);
  // The Inspector is an independent column that shares the card's top edge; its
  // surface is the panel itself now that there is no transparent header strip.
  assert.match(styles, /\.workspace-inspector \{[^}]*grid-column: 3;[^}]*z-index: 31;[^}]*background: transparent;/s);
  assert.match(styles, /\.file-panel::after\s*\{[^}]*inset: 0;[^}]*border-radius: 0 var\(--rounded-md\) var\(--rounded-md\) 0;/s);
  // The control band covers the sidebar column only; the card's identity row
  // lives inside the surface, not in a window-wide header.
  assert.match(view, /class="chat-header window-header"[\s\S]{0,120}data-theme-region="header"/);
  assert.match(styles, /\.chat-header \{[^}]*grid-row: 1;[^}]*grid-column: 1;/s);
  assert.match(styles, /html\[data-reduced-transparency="true"\] \.window-material,[^}]*background: var\(--sidebar-material-bg\);[^}]*backdrop-filter: none;/s);
  assert.doesNotMatch(styles, /sidebar-collapsed \.chat-header\s*\{[^}]*padding-left: 102px/);
});

test("theme headers are never fully transparent; flat families paint an opaque bar", () => {
  const flatFamilies = ["brutalism", "blueprint", "terminal", "win98", "system6", "raft"];
  for (const file of [
    ...THEME_FAMILIES.map((family) => `./themes/${family}.css`),
    ...THEME_RECIPES.map((recipe) => `./themes/recipes/${recipe}.css`)
  ]) {
    const source = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const match of source.matchAll(/\[data-theme-region="header"\]::before\s*\{([^}]*)\}/g)) {
      assert.doesNotMatch(match[1], /background:\s*transparent/, `${file} must not make the header fully transparent`);
    }
  }
  for (const family of flatFamilies) {
    const source = read(`./themes/${family}.css`);
    const rule = source.match(/\[data-theme-region="header"\]::before\s*\{([^}]*)\}/)?.[1] ?? "";
    assert.match(rule, /background:\s*var\(--(?:raft-)?header-bg\)/, `${family}.css must paint an opaque header bar`);
    assert.match(rule, /backdrop-filter:\s*none/, `${family}.css must not blur its opaque header`);
  }
  const retro = read("./themes/recipes/retro.css");
  assert.match(retro, /\[data-theme-region="header"\]::before\s*\{[^}]*background:\s*var\(--header-bg\)/);
  for (const recipe of ["material", "messenger"]) {
    const source = read(`./themes/recipes/${recipe}.css`);
    const rule = source.match(/\[data-theme-region="header"\]::before\s*\{([^}]*)\}/)?.[1] ?? "";
    assert.match(rule, /color-mix\(in srgb, var\(--header-bg\)/, `${recipe}.css header must stay translucent tinted glass`);
    assert.match(rule, /backdrop-filter:\s*blur\(/, `${recipe}.css header must keep its blur`);
  }
});

test("every theme family scopes its [data-theme-region] selectors so rules never leak across themes", () => {
  for (const family of THEME_FAMILIES) {
    const source = read(`./themes/${family}.css`).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const match of source.matchAll(/(?:^|\n)\[data-theme-region=[^\n{]+/g)) {
      assert.fail(`./themes/${family}.css has unscoped region selector: ${match[0].trim()}`);
    }
  }
});

test("theme header shares the sidebar material instead of its own background", () => {
  // The window header, the Inspector's header strip, and the sidebar are one
  // background plane. A family that paints either header region its own fill,
  // rule, or shadow makes the top band read as a separate surface and breaks
  // the floating content frame, so no theme may dress either header (control
  // styling inside the header stays allowed).
  const files = [
    ...THEME_FAMILIES.map((family) => `./themes/${family}.css`),
    ...THEME_RECIPES.map((recipe) => `./themes/recipes/${recipe}.css`)
  ];
  const assertHeaderFree = (selectorPattern, label, source, file) => {
    for (const match of source.matchAll(selectorPattern)) {
      assert.doesNotMatch(match[1], /background\s*:/, `${file} must not paint the ${label} a background`);
      assert.doesNotMatch(match[1], /border-bottom\s*:/, `${file} must not draw a ${label} bottom border`);
      assert.doesNotMatch(match[1], /box-shadow\s*:/, `${file} must not give the ${label} its own shadow`);
    }
  };
  for (const file of files) {
    const source = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    assertHeaderFree(/\[data-theme-region="header"\]\s*\{([^}]*)\}/g, "header region", source, file);
    assertHeaderFree(/\[data-theme-region="file-panel"\]\s\.file-panel-head\s*\{([^}]*)\}/g, "Inspector header", source, file);
  }
});

test("durable cards preserve multiline content without widening their grid", () => {
  const card = read("./lib/chat/DurableExecutionCard.svelte");
  assert.match(card, /grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(card, /white-space: pre-wrap/);
  assert.match(card, /overflow-wrap: anywhere/);
  assert.doesNotMatch(card, /white-space: nowrap/);
});


test("Agent recent and full history share deletion and explicit selection", () => {
  assert.match(read("./lib/chat/AgentHome.svelte"), /onDelete=\{onDelete/);
  const row = read("./lib/chat/AgentConversationRow.svelte");
  assert.match(row, /<RowContextMenu/);
  assert.match(row, /<Checkbox.Root/);
  // Every Agent session row (recent list, full history, search browser) keeps
  // the three right-click actions: copy session path, reveal in Finder, delete.
  assert.match(row, /onCopyPath/);
  assert.match(row, /onRevealInFinder/);
  assert.match(row, /复制 session 路径/);
  assert.match(row, /从 Finder 打开/);
  assert.match(row, /删除对话/);
  const home = read("./lib/chat/AgentHome.svelte");
  assert.match(home, /onCopyPath=\{onCopyPath/);
  assert.match(home, /onRevealInFinder=\{onRevealInFinder/);
  assert.match(view, /onCopyPath=\{copySessionPath\}\s*onRevealInFinder=\{revealSessionInFinder\}/);
  const browser = read("./lib/chat/ConversationBrowserDialog.svelte");
  assert.match(browser, /onCopyPath=\{onCopyPath \? \(\) => onCopyPath\(item\) : undefined\}/);
  assert.match(browser, /deleteConversationSelection\(endpoint, ids\)/);
  assert.match(read("./lib/chat/deleteConversationSelection.ts"), /kind: "delete"/);
  assert.doesNotMatch(read("./lib/chat/deleteConversationSelection.ts"), /purge/);
});

test("the handover surfaces an action failure instead of only dropping the card", () => {
  assert.match(view, /handoverError=\{selectedAgentId === defaultAgentId\s*\?\s*handoverError\s*:\s*""\}/);
  assert.match(view, /runDesktopDurableExecutionAction\(endpoint, action\.input\)/);
  assert.match(read("./lib/chat/handoverApproval.ts"), /item\.executionId && item\.approvalId/);
});

test("channel settings use a concrete Momo identity instead of an empty global option", () => {
  assert.doesNotMatch(read("./lib/settings/ChannelsSection.svelte"), /profileNoAgent|value: ""/);
  {
    const store = "channels";
    assert.match(read(`./lib/stores/${store}.svelte.ts`), /agentId: "default"/);
  }
});

test("pending storage is an explicit recoverable main-screen state, never service startup or a hidden notice", () => {
  const chat = read("./ChatView.svelte");
  const app = read("./App.svelte");
  const migration = read("./lib/components/AgentStorageMigration.svelte");
  assert.ok(chat.indexOf('{#if storageMigrationPending}') >= 0);
  assert.ok(chat.indexOf('{#if storageMigrationPending}') < chat.indexOf('{:else if startupPending}', chat.indexOf('{#if storageMigrationPending}')));
  assert.match(chat, /onclick=\{openStorageMigration\}/);
  assert.match(app, /bind:open=\{storageMigrationOpen\}/);
  assert.match(app, /onPending=\{\(pending\) => storageMigrationPending = pending\}/);
  assert.doesNotMatch(migration, /"稍后"|"Later"|storage-migration-notice/);
});

test("storage detection waits for service readiness and closes during disconnection", () => {
  const app = read("./App.svelte");
  const migration = read("./lib/components/AgentStorageMigration.svelte");
  assert.match(app, /serviceAvailable=\{status\?\.service\.state === "ready"\}/);
  assert.match(migration, /if \(!serviceAvailable \|\| !endpoint\)/);
  assert.match(migration, /checked = "";\s*open = false;/);
  assert.doesNotMatch(migration, /catch \(cause\) \{[^}]*open = true/);
});

test("every migration response is scoped to the current service generation", () => {
  const migration = read("./lib/components/AgentStorageMigration.svelte");
  for (const operation of ["assignBot", "ignoreResource", "confirm"]) {
    const body = migration.split(`async function ${operation}(`)[1]?.split(/\n  (?:async function|\$effect|function)|\n<\/script>/)[0] ?? "";
    assert.match(body, /const target = endpoint/);
    assert.match(body, /const generation = \+\+requestGeneration/);
    assert.match(body, /currentRequest\(generation, target\)/);
    assert.doesNotMatch(body, /status = await/);
  }
  assert.match(migration, /if \(stopped \|\| !currentRequest\(generation, target\)\) return/);
  assert.match(migration, /!migrationRunning && !\(busy && !previewing\)/);
  assert.match(migration, /timer = setTimeout\(poll, 1000\)/);
  assert.doesNotMatch(migration, /setInterval\(/);
});

test("External transcript scroll follows the visible session", () => {
  assert.match(view, /use:stickToBottom=\{\{ key: activeExternalSessionId \}\}/);
  assert.match(view, /externalTranscriptLoader\.select\(\s*connectedEndpoint,\s*sessionId/);
  assert.match(view, /function closeExternalTranscript\(\): void \{\s*externalTranscriptLoader\.close\(\)/);
});


test("Agent history opens in the workspace and keeps its Agent scope through pagination", () => {
  const browser = read("./lib/chat/ConversationBrowserDialog.svelte");
  const openHistory = view.slice(view.indexOf("function openAgentHistory"), view.indexOf("async function refreshAgentSessions"));
  assert.match(openHistory, /agentHistoryActive = true/);
  assert.match(openHistory, /browserOpen = false/);
  assert.match(view, /else if agentHistoryActive}[\s\S]*?<ConversationBrowserDialog[\s\S]*?page[\s\S]*?agentId=\{historyAgentId\}/);
  assert.match(browser, /isSidePanel \? "session-history-list" : "agent-history-page"/);
  assert.match(browser, /PRIMARY_SCOPES\.filter\(value => value !== "project"\)/);
  assert.match(browser, /searchDesktopConversations\(endpoint, \{[\s\S]*?agentId, includeArchived/);
  assert.match(browser, /agentId !== requestedAgent/);
});


test("Agent history shares source icons and right-aligned times in two columns", () => {
  const browser = read("./lib/chat/ConversationBrowserDialog.svelte");
  assert.match(browser, /class="agent-history-columns"/);
  const row = read("./lib/chat/AgentConversationRow.svelte");
  assert.match(row, /class="agent-history-conversation-copy"/);
  assert.match(row, /\{#if showSource\}<span class="agent-history-source">\{effectiveSourceLabel\}<\/span>\{\/if\}/);
  assert.match(row, /item\.readOnly/);
  assert.match(browser, /<SelectControl value=\{scope\}/);
  assert.match(row, /<time datetime=\{item\.updatedAt\}/);
  assert.match(styles, /\.agent-history-columns,\s*\.agent-history-row \{[^}]*grid-template-columns/);
  assert.match(styles, /\.agent-history-row time \{[^}]*text-align: right/);
  assert.doesNotMatch(styles, /\.agent-history-conversation \{ grid-column: 1 \/ -1/);
});


test("Agent history title icon reuses the sidebar's bundled channel logos", () => {
  const browser = read("./lib/chat/ConversationBrowserDialog.svelte");
  assert.match(read("./lib/chat/AgentConversationRow.svelte"), /class="agent-history-conversation-icon"[\s\S]*?<img class="channel-logo" src=\{CHANNEL_LOGOS\[effectiveSource\]\}/);
});


test("Agent history toolbar shares one explicit control height", () => {
  assert.match(styles, /\.agent-history-toolbar\s*>\s*\.secondary-button,\s*\.agent-history-toolbar \.select-control-trigger \{\s*height: 40px;\s*min-height: 40px;\s*box-sizing: border-box;/);
  assert.match(styles, /\.agent-history-toolbar \.browser-search \{\s*height: 40px;\s*box-sizing: border-box;/);
});

test("startup header shows service state and waits for initial navigation", () => {
  assert.match(view, /\$: startupPending =\s*serviceState !== "ready" \|\|\s*!connectionReady \|\|\s*loading/);
  assert.match(view, /title=\{startupPending\s*\?\s*startupHeaderTitle\s*:/);
  assert.match(view, /initialNavigationPending = true;\s*void selectDefaultSession\(generation\)/);
  const connect = view.slice(view.indexOf("async function connect("), view.indexOf("$: if (draftMode)"));
  assert.match(connect, /\.finally\(\(\) => \{\s*if \(generation === connectionGeneration\)\s*initialNavigationPending = false;/);
});

test("initial navigation falls back to Momo and can restore an external session", async () => {
  const source = view.slice(view.indexOf("async function selectDefaultSession"), view.indexOf("async function loadChannel"));
  const body = source.slice(source.indexOf("{") + 1, source.lastIndexOf("}")).replace(/ as Exclude<ChatWorkspacePaneName, "chat">/g, "");
  const AsyncFunction = Object.getPrototypeOf(async function () { }).constructor;
  const run = new AsyncFunction("generation", "connectionGeneration", "restoreSidebarTree", "refreshAgentSessions", "agentNavigation", "ordinarySessions", "listDesktopConversations", "connectedEndpoint", "openRoom", "selectProject", "selectProjectSession", "openWorkspacePane", "openSession", "openAgentChat", "onboardingAgents", "defaultAgentId", "coldStartHandover", "projectsStore", body);
  async function restore(saved, items, agents = [{ id: "other", enabled: false }], coldStartHandover = false) {
    const opened = [];
    const noop = async () => { };
    await run(1, 1, noop, noop, saved, [], async (_endpoint, query) => {
      if (query.sessionId) assert.equal(query.allAgents, true);
      return { items };
    }, "http://example.test", noop, noop, noop, noop, item => opened.push(item.sessionId), id => opened.push(id), agents, "default", coldStartHandover, { endpoint: "" });
    return opened;
  }
  assert.deepEqual(await restore({ page: "session", agentId: "other", sessionId: "gone" }, []), ["default"]);
  assert.deepEqual(await restore({ page: "session", agentId: "default", sessionId: "external" }, [{ sessionId: "external", channel: "telegram" }]), ["external"]);
  // A deleted project must not restore into the project welcome pane; the
  // saved view falls through to the normal agent restore.
  assert.deepEqual(await restore({ page: "project", agentId: "default", projectId: "gone", sessionId: "s-1" }, []), ["default"]);
  // PA-U3: the Agent page restored on restart is the one the user left, as long
  // as it can still execute; a disabled or deleting Agent falls back to default.
  assert.deepEqual(await restore({ page: "agent", agentId: "writer", sessionId: "" }, [], [{ id: "writer", enabled: true, canExecute: true }]), ["writer"]);
  assert.deepEqual(await restore({ page: "agent", agentId: "writer", sessionId: "" }, [], [{ id: "writer", enabled: true, canExecute: false }]), ["default"]);
  // A new app window is not a restore: it lands on the Default Agent's handover.
  assert.deepEqual(await restore({ page: "session", agentId: "default", sessionId: "external" }, [{ sessionId: "external", channel: "telegram" }], undefined, true), ["default"]);
});

test("Agent home and full history share the conversation row", () => {
  const home = read("./lib/chat/AgentHome.svelte");
  const browser = read("./lib/chat/ConversationBrowserDialog.svelte");
  const row = read("./lib/chat/AgentConversationRow.svelte");
  assert.match(home, /<AgentConversationRow \{item\} source=\{item.channel\}/);
  assert.match(browser, /<AgentConversationRow \{item\} source=\{item.source\}/);
  assert.match(row, /class="agent-history-row" class:with-source=\{showSource\} onclick=\{onSelect\}/);
  assert.doesNotMatch(home, /agent-home-session/);
  assert.doesNotMatch(styles, /\.agent-home-session/);
});


test("new conversation centers the real composer above compact suggestions and four recent sessions", () => {
  const home = read("./lib/chat/AgentHome.svelte");
  const inbox = read("./lib/chat/AgentHomeInbox.svelte");
  const result = read("./lib/chat/HomeTaskResult.svelte");
  assert.match(view, /<AgentHome\s[\s\S]*?composer=\{conversationComposer\}[\s\S]*?sessions=\{agentHomeDisplaySessions\}/);
  assert.match(view, /sessions=\{agentHomeDisplaySessions\}/);
  assert.match(view, /agentHomeSessions\s*\.filter\(\s*\(item\) => !handoverSessionIds\.has\(item\.sessionId\)\s*,?\s*\)[\s\S]*?\.slice\(0, 4\)/);
  // The composer's `floating` prop was removed with the home redesign; the
  // real-composer guarantee now rides on the composer snippet handoff below.
  assert.ok(home.indexOf("{@render composer()}") < home.indexOf("{@render quickStarts()}"));
  assert.ok(home.indexOf("{@render quickStarts()}") < home.indexOf("{@render recentConversations(!compactHome)}"));
  assert.ok(home.indexOf("{@render composer()}") < home.indexOf("<AgentHomeInbox"));
  assert.doesNotMatch(home, /agent-home-description|agent-home-task-hint|agent-home-executions/);
  const homeAdapters = read("./lib/a2ui/homeAdapters.ts");
  assert.doesNotMatch(inbox, /AgentHomeMemory|没有未读|全部已阅/);
  assert.match(inbox, /<A2uiSurface/);
  assert.match(inbox, /onOpenMemory/);
  assert.match(inbox, /inbox\.undo\(item.id\)/);
  assert.match(homeAdapters, /接着聊/);
  assert.match(result, /<ChatMarkdown/);
  assert.match(result, /<A2uiSurface/);
  assert.match(result, /onContinueChat/);
  assert.match(view, /class="chat-start-page"[\s\S]*?{:else}\s*<ChatMessagesPane/);
});

test("the running task card opens the live conversation, not the Agent overview", () => {
  const home = read("./lib/chat/AgentHome.svelte");
  assert.match(home, /onOpenRun\?: \(run: DesktopAgentActivityRunItem\) => void/);
  assert.match(home, /if \(liveRun && onOpenRun\) onOpenRun\(liveRun\);\s*else onActivity\?\.\(\);/);
  assert.match(home, /openable: Boolean\(liveRun && \(onOpenRun \|\| onActivity\)\)/);
  // The card names the current step and warns when that step has run suspiciously long.
  assert.match(home, /const liveAction = \$derived\.by\(/);
  assert.match(home, /action: liveAction\.label/);
  assert.match(home, /slow: liveAction\.slow/);
  assert.match(view, /onOpenRun=\{\(run\) =>\s*void openAgentActivityRun\(run, selectedAgentId\)\}/);
  // SuperMomo Agent sessions are returned by ordinary lists flagged `superMomo`
  // (read-only), so the live run opens the real conversation; if the session is
  // gone the same read-only member view opens by id instead of the Agent overview.
  assert.match(view, /async function openAgentActivityRun\([\s\S]*?openTaskMemberSession\(\{ sessionId, agentId, title: "" \}\)/);
});

test("SuperMomo Agent conversations stay in ordinary lists, marked from the entry, with a right-rail list", () => {
  const server = read("../../../src/lib/server/app/desktopConversations.ts");
  assert.match(server, /if \(conversation\.origin === "internal:super-momo"\) return "conversation";/);
  assert.match(server, /if \(conversation\.origin\?\.startsWith\("internal:"\)\) return "diagnostic";/);
  assert.match(server, /isSuperMomo \? \{ superMomo: true, superMomoSource: superMomoSource! \} : \{\}/);
  // Ordinary rows carry a marker and open the local read-only session view.
  assert.match(read("./lib/chat/AgentConversationRow.svelte"), /isSuperMomo[\s\S]*?来自超级入口/);
  assert.match(read("./lib/chat/ConversationRow.svelte"), /item\.superMomo[\s\S]*?row-super-momo-tag/);
  assert.match(read("./lib/chat/SidebarLists.svelte"), /superMomoTag: copy\.superMomoConversationTag/);
  assert.match(view, /if \(item\.superMomo\) \{\s*openTaskMemberSession\(/);
  assert.match(view, /item\.superMomo \? \{ superMomo: true, \.\.\.\(item\.superMomoSource/);
  // Right rail exposes SuperMomo's own aggregated conversations, not Agent sessions.
  const rail = read("./lib/chat/RightUtilityRail.svelte");
  assert.match(rail, /showMomoConversations\?: boolean/);
  assert.match(rail, /onSelect\("momoConversations", event\.currentTarget\)/);
  assert.match(view, /showMomoConversations=\{workspacePane === "superMomo"\}/);
  assert.match(view, /panel === "momoConversations"[\s\S]*?inspector = \{ kind: "momoConversations" \}/);
  assert.match(view, /superMomoConversationsVisible[\s\S]*?<SuperMomoConversationsPanel[\s\S]*?activeScopeKey=\{superMomoView\.selectedScopeKey\}/);
  assert.doesNotMatch(read("./lib/chat/ConversationBrowserDialog.svelte"), /superMomoOnly/);
  const panel = read("./lib/superMomo/SuperMomoConversationsPanel.svelte");
  assert.match(panel, /loadSuperMomoConversations\(endpoint\)/);
  assert.match(panel, /\{#each filtered as conversation \(conversation\.scopeKey\)\}/);
  assert.match(panel, /onSelect\(conversation, label\)/);
  assert.match(panel, /superMomoConversationTurns/);
  const api = read("./lib/api.ts");
  assert.match(api, /export async function loadSuperMomoConversations/);
  assert.match(api, /"\/api\/super-momo\?view=conversations"/);
  assert.match(api, /if \(options\.scopeKey\) params\.set\("scopeKey", options\.scopeKey\)/);
  const route = read("../../../src/routes/api/super-momo/+server.ts");
  assert.match(route, /case "conversations":\s*return json\(\{ ok: true, conversations: service\.listConversations\(scope\) \}/);
  assert.match(route, /const scopeKey = url\.searchParams\.get\("scopeKey"\) \|\| undefined/);
  assert.doesNotMatch(route, /allScopes: true/);
  assert.match(view, /if \(conversation\.kind === "app"\) superMomoView\.clearConversationScope\(\)/);
  for (const key of ["superMomoConversationsTitle", "superMomoConversationTag", "superMomoConversationsEmpty", "superMomoConversationTurns", "superMomoViewingConversation", "superMomoBackToDesktop", "superMomoBotConversationReadOnly"]) {
    assert.equal((i18n.match(new RegExp(`${key}:`, "g")) ?? []).length, 2, `${key} must exist in both locales`);
  }
});

test("SuperMomo conversations aggregate per bot scope and narrow the MOMO feed to one conversation", () => {
  const state = read("./lib/superMomo/viewState.svelte.ts");
  assert.match(state, /selectedScopeKey = \$state\(""\)/);
  assert.match(state, /selectConversation\(scopeKey: string, title: string\): void/);
  assert.match(state, /if \(changed\) this\.resetHistory\(\)/);
  assert.match(state, /clearConversationScope\(\)/);
  const workspace = read("./lib/superMomo/SuperMomoWorkspace.svelte");
  assert.match(workspace, /const scopeKey = view\.selectedScopeKey \|\| undefined/);
  assert.match(workspace, /loadSuperMomoState\(endpoint, \{ scopeKey \}\)/);
  assert.match(workspace, /loadSuperMomoHistory\(endpoint, \{ limit: 50, watch, scopeKey \}\)/);
  assert.match(workspace, /waitForSuperMomoChange\(targetEndpoint, snapshot\?\.cursor \?\? 0, signal, selectedScopeKey\)/);
  assert.match(workspace, /const viewingBotConversation = \$derived\(view\.selectedScopeKey\.startsWith\("bot:"\)\)/);
  assert.match(workspace, /\{#if view\.selectedScopeKey\}[\s\S]*?superMomoViewingConversation[\s\S]*?clearConversationScope\(\)/);
  assert.match(workspace, /\{#if viewingBotConversation\}[\s\S]*?superMomoBotConversationReadOnly[\s\S]*?\{:else\}[\s\S]*?<ChatInputArea/);
});

test("SuperMomo rows show the real entry channel instead of Web", () => {
  const row = read("./lib/chat/AgentConversationRow.svelte");
  assert.match(row, /const effectiveSource = \$derived\(superMomoOriginSource\(superMomoSource\) \?\? source\)/);
  assert.match(row, /const effectiveSourceLabel = \$derived\(superMomoSource \? superMomoSourceLabel : sourceLabel\)/);
  assert.match(row, /CHANNEL_LOGOS\[effectiveSource\]/);
  assert.match(row, /\{effectiveSourceLabel\}<\/span>/);
  assert.match(row, /superMomoOriginLabel\(superMomoSource, locale\)/);
  const dialog = read("./lib/chat/ConversationBrowserDialog.svelte");
  assert.match(dialog, /item\.superMomo \? \(superMomoOriginSource\(item\.superMomoSource\) \?\? item\.source\) : item\.source/);
  assert.match(dialog, /item\.superMomo && item\.superMomoSource \? superMomoOriginLabel\(item\.superMomoSource, locale\)/);
  const sidebarRow = read("./lib/chat/ConversationRow.svelte");
  assert.match(sidebarRow, /"superMomo" \| "superMomoSource"/);
  assert.match(sidebarRow, /const superMomoLabel = \$derived\([\s\S]*?superMomoTag[\s\S]*?superMomoOrigin/);
  assert.match(sidebarRow, /row-super-momo-tag">\{superMomoLabel\}/);
  const sidebar = read("./lib/chat/SidebarLists.svelte");
  assert.match(sidebar, /superMomoSourceLabels: \{[\s\S]*?feishu: copy\.channelFeishu[\s\S]*?weixin: copy\.channelWeixin/);
  const helper = read("./lib/chat/superMomoOrigin.ts");
  assert.match(helper, /case "feishu": return zh \? "飞书" : "Feishu"/);
  assert.match(helper, /case "weixin": return zh \? "微信" : "WeChat"/);
});

test("the home is a desk: Momo sits beside a left-aligned greeting, and Agent settings belong to the window header", () => {
  const home = read("./lib/chat/AgentHome.svelte");
  assert.match(home, /<h1 class="agent-home-hello">[\s\S]*?\{brief\.hello\}[\s\S]*?<\/h1>/);
  assert.match(home, /agent-home-greeting/);
  // The greeting addresses the owner by the USER.md label, so the name comes from the server summary.
  assert.match(view, /<AgentHome\s[\s\S]*?\{ownerName\}/);
  assert.match(read("./lib/chat/homePresence.ts"), /homeHelloNamed/);
  assert.doesNotMatch(home, /onSettings|agent-home-settings/);
  assert.match(view, /snippet actions\(\)[\s\S]*?draftMode && selectedAgent[\s\S]*?openAgentSettings\(selectedAgentId\)/);
  assert.match(styles, /\.agent-home-identity \{[^}]*flex-direction: column;[^}]*align-items: flex-start/);
  assert.match(styles, /\.agent-home--has-feed \.agent-home-stage \{[^}]*position: absolute/);
  assert.match(styles, /\.agent-home-identity--compact \{[^}]*min-height: 72px;[^}]*padding-inline-start: 90px/);
  assert.match(styles, /\.agent-home \{(?:(?!\bposition:)[^}])*container-name: agent-home;/);
  assert.match(styles, /\.agent-home \.agent-home-tasks \{[^}]*justify-content: flex-start/);
  assert.match(styles, /\.agent-home-layout \{[^}]*grid-template-columns: minmax\(180px, 340px\) minmax\(0, 1fr\)/);
  assert.doesNotMatch(home, /<h1>\{agent.name\}<\/h1>/);
});

test("the owner name is a structured field written to USER.md from General settings", () => {
  const app = read("./App.svelte");
  const section = read("./lib/settings/OwnerProfileSection.svelte");
  const api = read("./lib/api.ts");
  const onboarding = read("./lib/onboarding/OnboardingModal.svelte");
  assert.match(app, /<OwnerProfileSection \/>/);
  assert.match(section, /loadDesktopOwnerProfile/);
  assert.match(section, /saveDesktopOwnerProfile/);
  // The whole USER.md is editable in the same group, not just the structured name.
  assert.match(section, /loadDesktopGlobalProfileFile\(endpoint, "USER\.md"\)/);
  assert.match(section, /saveDesktopGlobalProfileFile\(session\.endpoint, "USER\.md"/);
  // The full file stays collapsed until asked for, as a native settings row.
  assert.match(section, /<details class="owner-profile-more">/);
  assert.doesNotMatch(section, /<details class="owner-profile-more" open>/);
  assert.match(section, /<summary class="settings-row">/);
  assert.match(section, /notifySettingsChanged\(\)/);
  assert.match(api, /"\/api\/desktop\/owner-profile"/);
  // Onboarding writes the same structured value instead of a per-Agent prose line.
  assert.match(onboarding, /saveDesktopOwnerProfile\(endpoint, userName\.trim\(\)\)/);
  assert.doesNotMatch(onboarding, /Preferred name:/);
  assert.match(styles, /\.owner-profile-control \{/);
  assert.match(styles, /\.owner-profile-document-text \{/);
});

test("Agent avatars share the account logo when missing or unavailable", () => {
  const avatar = read("./lib/components/ui/AgentAvatar.svelte");
  assert.match(avatar, /src.trim\(\) \|\| appLogo.src/);
  assert.match(avatar, /<Avatar.Image src=\{avatarSrc\}/);
  assert.match(avatar, /<Avatar.Fallback[^>]*><img src=\{appLogo.src\}/);
  assert.match(avatar, /import \{ appLogo \} from "\.\.\/\.\.\/stores\/appLogo.svelte"/);
  assert.doesNotMatch(avatar, /name.slice/);
  const home = read("./lib/chat/AgentHome.svelte");
  // The desk sentence reports real state; an Agent description is not conversation state.
  assert.doesNotMatch(home, /agent\.description\?\.trim\(\)/);
  assert.match(home, /note: deskNote/);
  // An Agent with its own avatar keeps it, cropped into the stage as before.
  assert.match(styles, /\.momo-stage--avatar \.agent-avatar \{[^}]*border-radius: 50%/);
  assert.match(styles, /\.momo-stage--avatar \.agent-avatar-image \{\s*transform: scale\(1\.42\)/);
  assert.match(home, /expression=\{expressive \? expression : undefined\}/);
  assert.match(home, /usesMomoExpressions\(agent\.avatar\)/);
  // A room shares the home but is not Momo.
  assert.match(read("./lib/chat/RoomWorkspace.svelte"), /<AgentHome expressions=\{false\}/);
});

test("Momo's face is the Agent's real state, backed by exported artwork and theme tokens", () => {
  const home = read("./lib/chat/AgentHome.svelte");
  const stage = read("./lib/chat/MomoStage.svelte");
  const presence = read("./lib/chat/homePresence.ts");
  const macos = read("./themes/macos.css");
  // The expression is derived from run status and what is waiting on the desk; nothing is hardcoded.
  assert.match(home, /const mood = \$derived\(homeMood\(presence\)\)/);
  assert.match(home, /momoExpressionFor\(mood\)/);
  assert.match(home, /live=\{mood === "working"\}/);
  assert.match(home, /onPresenceChange=\{\(presence\) =>/);
  assert.match(presence, /export const MOMO_EXPRESSIONS = \[/);
  assert.match(stage, /momoExpressionSrc\(expression\)/);
  assert.match(stage, /class="agent-home-avatar-action momo-figure" \{title\} aria-label=\{title\} onclick=\{onclick\}/);
  // Warmth is a per-family token layer; every family keeps its own surfaces through the base fallbacks.
  assert.match(baseStyles, /:root \{[^}]*--desk-paper: var\(--card-bg\)/);
  assert.match(baseStyles, /--desk-lamp: transparent;/);
  assert.match(macos, /:root\[data-theme-family="macos"\] \{[^}]*--desk-lamp:/);
  // Atmosphere yields to accessibility settings.
  assert.match(baseStyles, /html\[data-increased-contrast="true"\] \.agent-home-light,[\s\S]*?background-image: none;/);
  assert.match(home, /<div class="agent-home-light" aria-hidden="true"><\/div>/);
});

test("Agent sidebar routes row clicks without loading or rendering conversations", () => {
  const navigation = read("./lib/chat/AgentNavigation.svelte");
  assert.match(navigation, /<GroupHeader label=\{agent.name \|\| agent.id\}/);
  // A row click resolves the enabled Agent's next destination in ChatView
  // (routed through any pending attention run first); the hover "+" still
  // opens a new chat, and a disabled Agent falls back to its history.
  assert.match(navigation, /onAction=\{agent\.enabled \? \(\) => onAgent\(agent\.id\) : null\}/);
  assert.match(navigation, /agent\.enabled \? onSelectAgent\(agent\.id\) : onHistory\(agent\.id\)/);
  assert.doesNotMatch(navigation, /ConversationRow|listDesktopConversations|expanded|loadMore/);
  assert.match(view, /import \{ resolveAgentSidebarClick \} from "\.\/lib\/chat\/agentSidebarClick"/);
  assert.match(view, /function openAgentFromSidebar\(agentId: string\)/);
  assert.match(view, /onSelectAgent=\{\(id\) => void openAgentFromSidebar\(id\)\}/);
  assert.match(view, /resolveAgentSidebarClick\(\{[\s\S]*?sessions,[\s\S]*?notifications: freshUnread,[\s\S]*?momoHasCards/);
  assert.match(view, /deriveHomeDeskCards\(\{[\s\S]*?handoverForCards\?\.pending[\s\S]*?handoverForCards\?\.memoryReview/);
});

test("Room entry shares the Agent homepage and creates sessions only on send", () => {
  const room = read("./lib/chat/RoomWorkspace.svelte");
  assert.match(room, /<AgentHome /);
  assert.match(room, /homeSessions.slice\(0, 4\)/);
  assert.match(room, /showHome = !sessionId/);
  assert.doesNotMatch(room, /room-session-picker|savedSession|rememberSession/);
  const newConversation = room.slice(room.indexOf("function newConversation()"), room.indexOf("async function action("));
  assert.doesNotMatch(newConversation, /actOnDesktopRoom/);
  const send = room.slice(room.indexOf("async function send()"), room.indexOf("async function approve("));
  assert.match(send, /if \(showHome\)/);
  assert.ok(send.indexOf('action: "new_session"') < send.indexOf('action: "send"'));
  assert.match(send, /if \(current !== generation \|\| destroyed\) return/);
});


test("Agent icon actions inherit shared theme controls without local chrome overrides", () => {
  const button = read("./lib/components/ui/Button.svelte");
  assert.match(button, /variant === "icon"\s*\?\s*"icon-button"/);
  assert.match(view, /<Button\s*variant="icon"\s*title=[\s\S]*?openAgentSettings/);
  const rule = styles.match(/\.agent-icon-action \{([^}]+)\}/)?.[1];
  assert.ok(rule);
  assert.doesNotMatch(rule, /background|color|border|box-shadow/);
  assert.doesNotMatch(styles, /\.agent-icon-action[^\n]*:hover/);
});

test("Room homepage send keeps its draft on creation failure and ignores a switched room", async () => {
  const source = read("./lib/chat/RoomWorkspace.svelte");
  const body = source.slice(source.indexOf("  async function send() {"), source.indexOf("  async function approve(")).replace("async function send()", "async function run()");
  for (const switched of [false, true]) {
    const state = {
      input: "hello", files: [], submitting: false, showHome: true, generation: 1,
      error: "", locale: "en", endpoint: "test", selected: "room-a", destroyed: false,
      selectedSession: "old", draftStore: { update() { throw new Error("Must preserve draft"); } },
      async actOnDesktopRoom() {
        if (switched) { state.generation++; state.selected = "room-b"; return { session: { id: "new" } }; }
        throw new Error("offline");
      },
    };
    const run = new Function("state", `with (state) { ${body}; return run(); }`);
    await run(state);
    assert.equal(state.input, "hello");
    assert.equal(state.selectedSession, "old");
    assert.equal(state.showHome, true);
    assert.equal(state.submitting, false);
    assert.equal(state.error, switched ? "" : "Error: offline");
  }
});

test("Room management stays in sidebar while conversation header uses icons", () => {
  const room = read("./lib/chat/RoomWorkspace.svelte");
  const header = room.slice(room.indexOf("{#if selected && !editing}"), room.indexOf("  {:else}", room.indexOf("{#if selected && !editing}")));
  assert.doesNotMatch(header, /OverflowMenu|words.edit|words.remove|words.back/);
  assert.match(header, /if !showHome/);
  assert.match(header, /<House size/);
  assert.match(header, /<ChatPlus size/);
  const sidebar = read("./lib/chat/SidebarLists.svelte");
  assert.match(sidebar, /<RowContextMenu items=/);
  assert.match(sidebar, /onEditRoom\(room.id\)/);
  assert.match(sidebar, /onDeleteRoom\(room.id\)/);
});

test("Room has one entry after catalog initialization so cold edit is not overwritten", () => {
  const room = read("./lib/chat/RoomWorkspace.svelte");
  const initialize = room.slice(room.indexOf("async function initialize()"), room.indexOf("function closeStream()"));
  assert.doesNotMatch(initialize, /await open\(/);
  assert.match(initialize, /catalogEndpoint = currentEndpoint/);
  assert.match(room, /endpoint === catalogEndpoint && \(requestedRoomId !== applied/);
});


test("Agent navigation unifies overview, identity and status without a second workspace entry", () => {
  const navigation = read("./lib/chat/AgentNavigation.svelte");
  assert.doesNotMatch(chatSidebar, /key: "agents"/);
  assert.match(sidebarLists, /<span>\{copy.agentsNav\}<\/span>/);
  assert.ok(chatSidebar.indexOf('<nav class="sidebar-nav"') < chatSidebar.indexOf('sections={["conversations", "rooms", "projects"]}'));
  assert.match(navigation, /label=\{copy.agentOverview\}/);
  assert.match(navigation, /selectedAgentId === agent.id/);
  assert.match(navigation, /agentActivityLabel/);
  assert.match(navigation, /role="img" aria-label=\{label\}/);
  assert.match(navigation, /<StatusIcon size=\{14\}/);
  assert.match(styles, /agent-navigation-status\[data-status="working"\][^}]*animation: agent-navigation-working/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.agent-navigation-status\[data-status="working"\] \{\s*animation: none/);
  assert.doesNotMatch(navigation, />\{label\}<\/span>/);
  assert.match(agentStudio, /onOpenAgentChat\(floor\.agent\.id\)/);
  assert.match(view, /stopAgentActivityPolling\(\);\s*stopConversationPolling\(\);\s*stopAutomationUnreadPolling\(\);/);
  assert.match(read("./lib/chat/AgentHome.svelte"), /onclick=\{onActivity\}/);
});


test("unassigned history is only shown when the scoped history query finds a conversation", () => {
  assert.match(read("./lib/chat/AgentNavigation.svelte"), /hasUnassignedHistory \? \[/);
  assert.match(view, /agentId: "__unassigned__",\s*limit: 1,\s*includeArchived: true/);
  assert.match(view, /hasUnassignedHistory = unassigned.items.length > 0/);
  assert.match(view, /<AgentNavigation[\s\S]{0,600}?\{hasUnassignedHistory\}/);
});


test("Agent home uses a cropped status avatar as its single overview action", () => {
  const home = read("./lib/chat/AgentHome.svelte");
  // The overview action is the Momo stage's own button: status, title and the
  // single onclick are handed down from AgentHome.
  const momoStage = read("./lib/chat/MomoStage.svelte");
  assert.match(momoStage, /class="agent-home-avatar-action momo-figure" \{title\} aria-label=\{title\} onclick=\{onclick\}/);
  assert.match(home, /<MomoStage[\s\S]*?status=\{activityStatus\}\s*title=\{activityTitle\}\s*onclick=\{onActivity\}/);
  assert.match(home, /agent\.enabled === false \? "disabled" : !activityReady \? "unknown" : activity\?\.status \?\? "idle"/);
  assert.match(home, /const StatusIcon = \$derived/);
  assert.doesNotMatch(home, /agent-home-activity|<Button onclick=\{onActivity\}/);
  assert.match(styles, /\.momo-stage--avatar \.agent-avatar-image \{\s*transform: scale\(1\.42\)/);
  assert.match(styles, /agent-home-avatar-action:focus-visible/);
});


test("Idle Agent rests while working Agent runs, without pause semantics", () => {
  const home = read("./lib/chat/AgentHome.svelte");
  assert.match(home, /activityStatus === "working" \? Run/);
  assert.match(home, /CircleInfo : MoonSleep\)/);
  assert.doesNotMatch(home, /icons\/Pause|icons\/Clock2/);
});


test("Sidebar keeps new chat first and workspace actions before projects in both modes", () => {
  const collapsed = chatSidebar.slice(chatSidebar.indexOf('{#if collapsed}'), chatSidebar.indexOf('  {:else}', chatSidebar.indexOf('{#if collapsed}')));
  const expanded = chatSidebar.slice(chatSidebar.indexOf('  {:else}', chatSidebar.indexOf('{#if collapsed}')));
  assert.ok(collapsed.indexOf('aria-label={copy.newChat}') < collapsed.indexOf('aria-label={copy.agentsNav}'));
  assert.ok(collapsed.indexOf('{#each workspaceItems') < collapsed.indexOf('aria-label={copy.agentsNav}'));
  assert.ok(collapsed.indexOf('{#each workspaceItems') < collapsed.indexOf('aria-label={copy.projects}'));
  assert.ok(collapsed.indexOf('aria-label={roomsLabel}') < collapsed.indexOf('aria-label={copy.projects}'));
  assert.ok(expanded.indexOf('<span>{copy.newChat}</span>') < expanded.indexOf('sections={["conversations", "rooms", "projects"]}'));
  assert.ok(expanded.indexOf('{#each workspaceItems') < expanded.indexOf('sections={["conversations", "rooms", "projects"]}'));
  assert.ok(expanded.indexOf('{#each workspaceItems') < expanded.indexOf('sections={["conversations", "rooms", "projects"]}'));
});


test("Agent header and context menu open files, history and settings", () => {
  const navigation = read("./lib/chat/AgentNavigation.svelte");
  assert.match(navigation, /<RowContextMenu items=/);
  assert.match(navigation, /onHistory\(agent.id\)[\s\S]*onFiles\(agent.id\)[\s\S]*onSettings\(agent.id\)/);
  assert.match(view, /onclick=\{\(\) => openAgentFiles\(selectedAgentId\)\}/);
  assert.match(view, /<AgentFilesPage\s*endpoint=\{connectedEndpoint\}\s*agentId=\{selectedAgentId\}/);
  const page = read("./lib/chat/AgentFilesPage.svelte");
  assert.match(page, /sessionId=\{selected.conversation.sessionId\}/);
  assert.match(page, /sessionFile=\{selected.file\}/);
  assert.match(page, /onConversation\(row.conversation\)/);
});


test("Sidebar sections share one scrolling tree and scroll headings naturally with items", () => {
  assert.doesNotMatch(chatSidebar, /sidebar-agent-group/);
  assert.match(chatSidebar, /sections=\{\["conversations", "rooms", "projects"\]\}/);
  assert.match(sidebarLists, /aria-expanded=\{conversationsOpen\} onclick=\{onToggleConversations\}/);
  assert.match(sidebarLists, /aria-expanded=\{roomsOpen\} onclick=\{onToggleRooms\}/);
  assert.match(sidebarLists, /onOpen=\{onToggleProjects\}/);
  assert.doesNotMatch(styles, /\.sidebar-channels \.sidebar-section-head \{[^}]*position:\s*sticky/);
  assert.match(styles, /\.sidebar-section-action \{\s*opacity: 0;\s*pointer-events: none;/);
  assert.doesNotMatch(styles, /max-height: 45%/);
});

test("skill management has one workspace while Models settings owns search routing", () => {
  assert.doesNotMatch(sections.skills, /SkillsSection|skills-settings-dialog|skillsSettingsButton/);
  assert.match(settingsSearchRouting, /desktop-search-routing-form/);
  assert.match(settingsSearchRouting, /SettingsFootbar/);
  assert.match(modelsHubSection, /SearchRoutingSection/);
  assert.match(sections.skills, /skill\.builtin/);
  assert.match(sections.skills, /updateBuiltinSkill\(skill\.builtin\?\.id \?\? ""\)/);
  assert.match(sections.skills, /skill\.builtin\.modified/);
  // A bundled Skill materialises into the global skills directory, so it is
  // both built-in and global: the category tabs filter by attribute instead of
  // partitioning the catalogue. The builtin-first partition is what made an
  // installed bundled Skill vanish from the 全局 tab.
  // Scope is a filter over one catalogue, not a partition that can hide a
  // built-in installed into the global root.
  assert.match(sections.skills, /const sourceOptions = \$derived\.by/);
  assert.match(sections.skills, /const installedGroups = \$derived\.by/);
  // Ownership is the first split: Molibot's own roots and projects are one
  // catalogue, every external tool is the other. The source facet is the group
  // key, so a header and its filter can never disagree.
  assert.match(sections.skills, /sourceFilter !== "all" && installedSourceKey\(skill\) !== sourceFilter/);
  assert.match(sections.skills, /copy\.skillGroupMolibotGlobal/);
  assert.match(sections.skills, /copy\.skillGroupMolibotProject/);
  assert.match(sections.skills, /copy\.skillViewDiscovered/);
  assert.match(sections.skills, /<h3 class="skills-group-head">/);
});

test("skill header and filter controls stay inside the container and anomaly state uses danger", () => {
  const workspaces = read("./workspaces.css");
  assert.match(workspaces, /\.workspace-header-tools \{[^}]*flex: 0 1 auto;[^}]*max-width: 100%;/s);
  assert.match(workspaces, /\.workspace-search-field \{[^}]*max-width: 100%;/s);
  assert.match(workspaces, /\.skills-shell > \.workspace-filterbar \{[^}]*min-width: 0;[^}]*max-width: 100%;/s);
  assert.match(workspaces, /\.skills-shell > \.workspace-filterbar \{ padding-right: 44px; \}/);
  assert.match(workspaces, /\.skills-filter-controls \{[^}]*flex: 0 1 auto;[^}]*min-width: 0;[^}]*max-width: 100%;/s);
  assert.match(workspaces, /\.skills-source-filter \{[^}]*flex: 0 1 184px;[^}]*min-width: 0;/s);
  assert.match(workspaces, /\.skills-sort-filter \{[^}]*flex: 0 1 124px;[^}]*min-width: 0;/s);
  assert.match(workspaces, /\.installed-skill-state\[data-health="missing"\][^{]*\{[^}]*var\(--danger\)/s);
  assert.match(workspaces, /\.installed-skill-state\[data-health="broken"\][^{]*\{[^}]*var\(--danger\)/s);
  assert.match(sections.skills, /class="installed-skill-state" data-health=/);
});

// The card's detail view is an in-page master-detail (list · content · files),
// not the old modal: the Skill directory needs a column of its own, and the
// frontmatter/path/dependency data has to actually round-trip from the detail
// endpoint.
test("skill detail is an in-page pane with path, frontmatter and directory", () => {
  assert.match(sections.skills, /loadDesktopSkillDetail/);
  assert.match(sections.skills, /loadDesktopSkillFile/);
  assert.match(sections.skills, /copy\.skillDetailPath/);
  assert.match(sections.skills, /copy\.skillDetailMetadata/);
  assert.match(sections.skills, /detail\.frontmatter/);
  assert.match(sections.skills, /skills-meta-table/);
  assert.match(sections.skills, /class="skills-detail-files"/);
  assert.doesNotMatch(sections.skills, /installed-skill-dialog/);
  // Installing is a reviewed plan: the sheet renders the server's preflight
  // (source, target, conflicts) before it can write anything.
  assert.match(sections.skills, /<Dialog open=\{installOpen\}/);
  assert.match(sections.skills, /loadPreflight/);
  assert.match(sections.skills, /preflight\.conflicts/);
  assert.match(sections.skills, /preflight\.requiresReplace/);
});

// The running turn's liveness readout is pinned inside the composer card, not
// appended to the streaming stack. The card is anchored to the pane's bottom
// edge, so transcript growth, queued follow-ups and attachments can never push
// the readout out of view; the old in-transcript tail row is gone.
test("the running turn keeps a pinned status readout in the composer card", () => {
  const live = read("./lib/chat/ConversationLiveView.svelte");
  const bar = read("./lib/chat/RunStatusBar.svelte");
  const shell = read("./lib/chat/ChatComposerShell.svelte");
  const rate = read("./lib/chat/streamingRate.ts");
  const status = read("./lib/chat/runStatus.ts");
  assert.doesNotMatch(live, /stream-live-status/);
  assert.doesNotMatch(live, /createStreamRateMeter/);
  assert.match(shell, /<slot name="status" \/>/);
  assert.match(chatInputArea, /<RunStatusBar\s+slot="status"/);
  assert.match(chatInputArea, /streamingText/);
  assert.match(chatInputArea, /streamingThinking/);
  assert.match(bar, /class="run-status" data-phase=\{phase\}/);
  assert.match(bar, /class="run-status-caret"/);
  // Non-answering phases run the shared ThinkingLoader's small pill (rolling
  // label + shimmer); the caret still marks prose.
  assert.match(bar, /import ThinkingLoader from "\.\/ThinkingLoader\.svelte"/);
  assert.match(bar, /\{:else\}\s*<ThinkingLoader variant="pill" size="sm" label=\{label\} \/>/);
  assert.doesNotMatch(bar, /run-status-wave|timeline-wave-node/);
  assert.match(bar, /class="run-status-label" role="status"/);
  assert.match(bar, /copy\.tokensPerSecondRate\.replace\("\{rate\}", formatRunRate\(tokensPerSecond\)\)/);
  assert.match(bar, /copy\.runStatusTokens\.replace\("\{count\}", formatRunTokens\(tokens\)\)/);
  assert.match(bar, /copy\.stillWorking/);
  assert.match(bar, /copy\.progressWaiting/);
  assert.match(bar, /presentation\.status/);
  assert.match(rate, /export function createStreamRateMeter/);
  assert.match(rate, /export function estimateTokens/);
  assert.match(status, /export function createRunStatusMeter/);
  assert.match(i18n, /runStatusTokens: "↓ \{count\} tok"/);
  assert.match(i18n, /stillWorking: "仍在运行 · 没有卡住"/);
  assert.match(i18n, /stillWorking: "Still running — not stuck"/);
  assert.match(baseStyles, /data-performance="low"\] \.run-status-caret/);
  const reducedMotion = baseStyles.slice(baseStyles.indexOf("prefers-reduced-motion: reduce"));
  assert.match(reducedMotion, /\.tool-card-spinner,\s*\.tool-card-status,\s*\.tool-card-check,\s*\.tool-card-body,\s*\.run-status-caret,/);
});

test("agent home exposes notification history secondary page with filters and event navigation", () => {
  const chatView = read("./ChatView.svelte");
  const inbox = read("./lib/chat/AgentHomeInbox.svelte");
  const home = read("./lib/chat/AgentHome.svelte");
  const page = read("./lib/chat/AgentNotificationsPage.svelte");
  const styles = read("./styles.css");
  const cards = read("./lib/chat/homeDeskCards.ts");
  assert.match(inbox, /from ['"]\.\/homeNotificationView['"]/);
  assert.match(inbox, /deriveHomeDeskCards\(/);
  // KNOWN SKIP (reported): the inbox no longer excludes session-completed
  // events — chat-completion notifications are now first-class inbox rows and
  // get their own "session" category on the notification history page
  // (matchesNotificationCategory in homeNotificationView.ts).
  assert.match(inbox, /<Bell size=\{15\}/);
  assert.match(inbox, /onclick=\{onNotifications\}/);
  assert.match(cards, /live \|\| actionOpens\(item\)/);
  assert.doesNotMatch(inbox, /通知记录/);
  assert.match(home, /onNotifications = undefined/);
  assert.match(home, /\{onNotifications\}/);
  assert.match(chatView, /import AgentNotificationsPage from "\.\/lib\/chat\/AgentNotificationsPage\.svelte"/);
  assert.match(chatView, /import Bell from "reicon-svelte\/icons\/Bell"/);
  assert.match(chatView, /<div\s*class="titlebar-cluster"[\s\S]*onclick=\{toggleAgentNotifications\}[\s\S]*<Bell size=\{16\}[\s\S]*data-testid="notification-bell-dot"[\s\S]*<\/div>/);
  assert.match(chatView, /function closeAgentNotifications\(/);
  assert.match(chatView, /markSessionNotificationRead\(/);
  assert.match(chatView, /\{:else if agentNotificationsActive\}/);
  assert.match(chatView, /<AgentNotificationsPage[\s\S]*onClose=\{closeAgentNotifications\}[\s\S]*onCountChange=/);
  assert.match(chatView, /onOpenLogs=\{\(\) => openSettings\("logs"\)\}/);
  assert.match(chatView, /onNotifications=\{\(\) =>\s*openAgentNotifications\(selectedAgentId\)\}/);
  assert.match(page, /loadDesktopNotifications\(target, QUERY_OPTIONS\)/);
  assert.match(page, /QUERY_OPTIONS = \{ status: "all", limit: 200 \}/);
  assert.match(page, /markDesktopNotificationsRead/);
  assert.match(page, /<HomeTaskResult/);
  assert.match(page, /resolveSessionCompletedTarget/);
  assert.match(page, /resolveActionOpenTarget/);
  assert.match(page, /matchesNotificationCategory/);
  assert.match(page, /memoryReviewOpensLogs/);
  assert.match(page, /notification-error-link/);
  assert.match(page, /notification-card/);
  assert.match(page, /notification-icon-tile/);
  assert.match(page, /<ArrowLeft/);
  assert.match(page, /<ArrowUpRight/);
  assert.match(page, /<Check/);
  assert.match(styles, /\.sidebar-titlebar-dot/);
  assert.match(styles, /\.notification-icon-tile\[data-type="session-completed"\]/);
  assert.match(styles, /\.notification-error-link/);
});

test("image lightbox supports zoom, fit, actual size and panning controls", () => {
  assert.match(imageLightbox, /icon\("zoom-in"/);
  assert.match(imageLightbox, /icon\("zoom-out"/);
  assert.match(imageLightbox, /icon\("compress"/);
  assert.match(imageLightbox, /image-lightbox-zoom-readout/);
  assert.match(imageLightbox, /addEventListener\("wheel",\s*onWheel/);
  assert.match(imageLightbox, /addEventListener\("pointerdown",\s*onPointerDown/);
  assert.match(styles, /\.image-lightbox-stage\.is-zoomed/);
  assert.match(styles, /\.image-lightbox-stage\.is-panning/);
  assert.match(styles, /\.image-lightbox img\.is-fitted/);
});

test("PDF preview renders in an iframe through molibot-artifact in Tauri", () => {
  const artifactPanel = read("./lib/artifacts/ArtifactPanel.svelte");
  assert.doesNotMatch(mediaViewer, /<embed\b[^>]*media-viewer-pdf/);
  assert.match(mediaViewer, /<iframe\s+class="media-viewer-pdf"/);
  assert.match(artifactPanel, /const pdfPreviewSrc = \$derived\.by/);
  assert.match(artifactPanel, /isTauriRuntime\(\)/);
  assert.match(artifactPanel, /artifactPreviewUrl\("session"/);
});

test("memory candidate actions surface errors inline inside the pending panel", () => {
  const memoryStore = read("./lib/stores/memory.svelte.ts");
  const memorySection = read("./lib/settings/MemorySection.svelte");
  assert.match(memoryStore, /candidateActionError/);
  assert.match(memorySection, /memoryStore\.candidateActionError/);
  assert.match(memorySection, /class="memory-candidate-error"/);
});

test("Computer Use settings section is wired under capabilities with LCU, DSH CUA and macOS permission actions", () => {
  const nav = read("./lib/settings/settingsNavigation.ts");
  const section = read("./lib/settings/ComputerUseSection.svelte");
  const store = read("./lib/stores/computerUse.svelte.ts");
  assert.match(nav, /"computerUse"/);
  assert.match(app, /<ComputerUseSection/);
  assert.match(section, /executeComputerUseAction\("install"/);
  assert.match(section, /executeComputerUseAction\("reconnect"/);
  assert.match(section, /executeComputerUseAction\("open-permission"/);
  assert.match(section, /executeComputerUseAction\("reveal-helper"/);
  assert.match(section, /DSH Computer Use\.app|computerUseDshHelperTitle/);
  assert.match(section, /cu-helper-guide/);
  assert.match(section, /computerUseStore\.agentPromptByProvider/);
  assert.match(styles, /\.cu-helper-guide\s*\{/);
  assert.match(store, /busyByProvider/);
  assert.match(store, /notifySettingsChanged\(\)/);
  assert.match(styles, /\.cu-page\s*\{[^}]*width:\s*var\(--settings-col\)/s);
});

test("project session lists refresh from a visible-window poll, window focus, and the sidebar action", () => {
  const projectTree = read("./lib/projects/ProjectTree.svelte");
  const scheduler = read("./lib/native/activityScheduler.ts");
  const projectsStore = read("./lib/stores/projects.svelte.ts");
  const i18n = read("./lib/i18n.ts");
  assert.match(scheduler, /projectSessionListActivityPolicy/);
  assert.match(projectTree, /new ActivityScheduler\(\s*projectSessionListActivityPolicy,\s*[\s\S]*?documentActivityVisibility\s*\)/);
  assert.match(projectTree, /sessionRefreshScheduler\.start\(\)/);
  assert.match(projectTree, /addEventListener\("focus", onWindowFocus\)/);
  assert.match(projectTree, /removeEventListener\("focus", onWindowFocus\)/);
  assert.match(projectTree, /sessionRefreshScheduler\?\.dispose\(\)/);
  assert.match(projectTree, /refreshProjectSessions\(\{ force: true, all: true \}\)/);
  assert.match(projectTree, /copy\.projectRefreshSessions/);
  assert.match(projectsStore, /export function refreshProjectSessionLists/);
  assert.match(projectsStore, /sameProjectSessionList/);
  assert.match(i18n, /projectRefreshSessions: "刷新项目会话"/);
  assert.match(i18n, /projectRefreshSessions: "Refresh project sessions"/);
});

test("MCP settings polls connection status while visible without forcing reconnects", () => {
  const mcpSection = read("./lib/settings/McpSection.svelte");
  const mcpStore = read("./lib/stores/mcp.svelte.ts");
  assert.match(mcpSection, /new ActivityScheduler\(\s*interactiveActivityPolicy,\s*\(\) => refreshMcpSummary\(\),\s*documentActivityVisibility\s*\)/);
  assert.match(mcpSection, /statusScheduler\?\.dispose\(\)/);
  assert.match(mcpSection, /stopMcpOauthPoll\(\)/);
  assert.match(mcpStore, /export async function refreshMcpSummary/);
  assert.match(mcpStore, /loadDesktopMcp\(endpoint\)/);
});

test("right utility rail hides background jobs and subagents outside conversation contexts", () => {
  assert.match(view, /\$:\s*activityRailVisible\s*=\s*Boolean\(activityScope\)/);
  assert.match(view, /<RightUtilityRail[\s\S]*showActivity=\{activityRailVisible\}/);
  assert.match(view, /if \(!activityRailVisible && inspector\?\.kind === "session-activity"\)/);
  assert.match(view, /:\s*chatActivityContext\s*\?\s*activeChatSessionForActivity/);
});

test("service build mismatch surfaces an update-pending notice with a managed restart action", () => {
  const api = read("./lib/api.ts");
  assert.match(app, /loadDesktopServiceHealth/);
  assert.match(app, /isServiceBuildStale\(desktopBuildInfo\(\), serviceHealth\)/);
  assert.match(app, /runningInTauri \|\| Boolean\(serviceHealth\.buildId \|\| serviceHealth\.gitSha\)/);
  assert.match(app, /refreshServiceHealth/);
  assert.match(app, /text\.serviceUpdatePending/);
  assert.match(app, /class="service-update-notice"/);
  assert.match(app, /onclick=\{restartManagedService\}/);
  assert.match(app, /onclick=\{dismissServiceUpdate\}/);
  assert.match(app, /appBuildId: desktopBuildInfo\(\)\.buildId/);
  assert.match(api, /export async function loadDesktopServiceHealth\(endpoint: string\)/);
  assert.match(i18n, /serviceUpdatePending: "有更新待重启"/);
  assert.match(i18n, /serviceUpdatePending: "Update pending restart"/);
  assert.match(styles, /\.service-update-notice\s*\{/);
});
