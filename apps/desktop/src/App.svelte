<script lang="ts">
  import ArrowLeft from "reicon-svelte/icons/ArrowLeft";
  import ArrowsRotate from "reicon-svelte/icons/ArrowsRotate";
  import X from "reicon-svelte/icons/X";
  import Chart from "reicon-svelte/icons/Chart";
  import Cpu from "reicon-svelte/icons/Cpu";
  import Database from "reicon-svelte/icons/Database";
  import Desktop from "reicon-svelte/icons/Desktop";
  import Gear from "reicon-svelte/icons/Gear";
  import Globe from "reicon-svelte/icons/Globe";
  import History from "reicon-svelte/icons/History";
  import Magnifier from "reicon-svelte/icons/Magnifier";
  import Palette from "reicon-svelte/icons/Palette";
  import Plug from "reicon-svelte/icons/Plug";
  import PuzzlePiece from "reicon-svelte/icons/PuzzlePiece";
  import Radio from "reicon-svelte/icons/Radio";
  import Check from "reicon-svelte/icons/Check";
  import ShieldCheck from "reicon-svelte/icons/ShieldCheck";
  import Tuning from "reicon-svelte/icons/Tuning";
  import XCircle from "reicon-svelte/icons/XCircle";
  import Gear2 from "reicon-svelte/icons/Gear2";
  import { invoke } from "@tauri-apps/api/core";
  import { getVersion } from "@tauri-apps/api/app";
  import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
  import { onMount } from "svelte";
  import ChatView from "./ChatView.svelte";
  import AppFooterMark from "./lib/components/AppFooterMark.svelte";
  import SegmentedControl from "./lib/components/ui/SegmentedControl.svelte";
  import Users2 from "./lib/icons/duotone/components/Users2.svelte";
  import AgentSettingsPage from "./lib/settings/AgentSettingsPage.svelte";
  import { agentsStore } from "./lib/stores/agents.svelte";
  import AgentsSection from "./lib/settings/AgentsSection.svelte";
  import OwnerProfileSection from "./lib/settings/OwnerProfileSection.svelte";
  import ChannelsSection from "./lib/settings/ChannelsSection.svelte";
  import MemorySection from "./lib/settings/MemorySection.svelte";
  import ComputerUseSection from "./lib/settings/ComputerUseSection.svelte";
  import ComputerUseHud from "./lib/computerUse/ComputerUseHud.svelte";
  import ProvidersSection from "./lib/settings/ProvidersSection.svelte";
  import ModelsHubSection from "./lib/settings/ModelsHubSection.svelte";
  import MediaToolsSection from "./lib/settings/MediaToolsSection.svelte";
  import ExtensionsHubSection from "./lib/settings/ExtensionsHubSection.svelte";
  import PermissionsHubSection from "./lib/settings/PermissionsHubSection.svelte";
  import DataHubSection from "./lib/settings/DataHubSection.svelte";
  import ObservabilityHubSection from "./lib/settings/ObservabilityHubSection.svelte";
  import SystemHubSection from "./lib/settings/SystemHubSection.svelte";
  import MomoAvatarSection from "./lib/settings/MomoAvatarSection.svelte";
  import SuperMomoLiveReplySection from "./lib/settings/SuperMomoLiveReplySection.svelte";
  import {
    DEVELOPER_SETTINGS_SECTIONS,
    SETTINGS_MODE_STORAGE_KEY,
    SETTINGS_SEARCH_KEYWORDS,
    isSettingsSectionVisible,
    normalizeSettingsMode,
    resolveSettingsTarget,
    type SettingsComplexityMode,
    type SettingsGroupId,
    type SettingsSection,
    type SettingsTabMap
  } from "./lib/settings/settingsNavigation";
  import WindowDragMask from "./lib/WindowDragMask.svelte";
  import { APP_LOGOS, appLogo, appLogoLabel, initializeAppLogo, setAppLogo } from "./lib/stores/appLogo.svelte";
  import AgentStorageMigration from "./lib/components/AgentStorageMigration.svelte";
  import UpdateDialog from "./lib/components/UpdateDialog.svelte";
  import {
    updaterStore,
    checkForUpdates,
    downloadAndInstallUpdate,
    relaunchApp
  } from "./lib/stores/updater.svelte";
  import PageHeader from "./lib/components/ui/PageHeader.svelte";
  import SelectControl from "./lib/components/ui/SelectControl.svelte";
  import SettingGroup from "./lib/components/ui/SettingGroup.svelte";
  import SettingRow from "./lib/components/ui/SettingRow.svelte";
  import SettingsActionMessage from "./lib/components/ui/SettingsActionMessage.svelte";
  import SettingsSwitch from "./lib/settings/SettingsSwitch.svelte";
  import StatusBadge from "./lib/components/ui/StatusBadge.svelte";
  import type { ReiconComponent } from "./lib/components/ui/iconTypes";
  import { humanizeModelOption } from "./lib/presentation";
  import { session, SETTINGS_CHANGED_EVENT, NAVIGATE_SETTINGS_EVENT } from "./lib/stores/session.svelte";
  import { setTaskFeedbackPublisher } from "./lib/stores/tasks.svelte";
  import { initialLocale, normalizeLocale, translator, type Locale } from "./lib/i18n";
  import { initialStartupState, reduceStartup, type StartupState } from "./lib/native/startupCoordinator";
  import { ActivityScheduler, desktopStatusPolicy } from "./lib/native/activityScheduler";
  import { FeedbackCoordinator, browserFeedbackAdapter, createTauriFeedbackAdapter, requestFeedbackPermission, type FeedbackAdapter } from "./lib/native/feedbackCoordinator";
  import { HapticCoordinator, browserHapticAdapter, createTauriHapticAdapter, type HapticAdapter } from "./lib/native/hapticCoordinator";
  import { createTauriWindowState, createWindowState, type WindowStateAdapter, type WindowStateSnapshot } from "./lib/native/windowState";
  import {
    buildDiagnosticsSummary,
    loadDesktopBootstrap,
    loadDesktopModels,
    loadDesktopServiceHealth,
    normalizeAppearance,
    normalizeThemeFamily,
    shouldShowServiceReconnect,
    summarizeDesktopReadiness,
    type DesktopReadiness,
    type DesktopAppearance,
    type DesktopServiceHealth,
    type DesktopThemeFamily
  } from "./lib/api";
  import { desktopBuildInfo, isServiceBuildStale } from "./lib/buildInfo";
  import { hydrateImportedTheme, ThemeImportError, toStoredImportedTheme, type ImportedTheme } from "./lib/theme/vscodeTheme";
  import { applyImportedThemeStyle, clearImportedThemeStyle } from "./lib/theme/themeStyle";
  import { THEME_RECIPE_BY_FAMILY } from "./lib/theme/recipes";
  import { deleteImportedTheme, listImportedThemes, listThemeDirectories, openThemeDirectory, pickThemeSourceFile, saveImportedTheme, type ThemeSourceDirectory } from "./lib/native/importedThemes";

  type Ownership = "managed" | "external";
  type CloseBehavior = "background" | "quit";
  type NotificationPreference = "off" | "enabled";
  type HapticPreference = "off" | "system";
  type DesktopStatus = {
    service: {
      endpoint: string | null;
      ownership: Ownership | null;
      state: "disconnected" | "ready" | "incompatible" | "error";
      version: string | null;
    };
    launchAtLogin: boolean;
    closeBehavior: CloseBehavior;
    notificationPreference: NotificationPreference;
    hapticPreference: HapticPreference;
  };

  let activeTabs: SettingsTabMap = {
    models: "routing",
    media: "search",
    extensions: "mcp",
    permissions: "execution",
    data: "usage",
    observability: "history",
    system: "runtime"
  };
  let locale: Locale =((stored) => stored ? normalizeLocale(stored) : initialLocale())(localStorage.getItem("molibot-desktop-locale"));
  let text = translator(locale);
  let status: DesktopStatus | null = null;
  let storageReady = false;
  let storageMigrationPending = false;
  let storageMigrationOpen = false;
  let storageCheckError = "";
  let startup: StartupState = initialStartupState;
  let statusScheduler: ActivityScheduler | null = null;
  let windowStateAdapter: WindowStateAdapter | null = null;
  let windowStateUnsubscribe: (() => void) | null = null;
  let windowState: WindowStateSnapshot | null = null;
  let feedbackAdapter: FeedbackAdapter = browserFeedbackAdapter;
  let feedbackCoordinator: FeedbackCoordinator | null = null;
  let feedbackActionCleanup: (() => void) | null = null;
  let feedbackAnnouncement = "";
  let serviceTransitionGeneration = 0;
  let serviceFetchFailed = false;
  let serviceHealth: DesktopServiceHealth | null = null;
  let serviceHealthRequest = 0;
  let dismissedServiceBuildKey = "";
  let hapticAdapter: HapticAdapter = browserHapticAdapter;
  let hapticCoordinator: HapticCoordinator | null = null;
  let startupDelayTimer: number | null = null;
  let busy = false;
  let error = "";
  let ownershipText = "";
  let serviceEndpointText = "";
  let activeSection: SettingsSection = "general";
  let readiness: DesktopReadiness | null = null;
  let loadedReadinessEndpoint = "";
  let diagnosticsCopied = false;
  let appVersion: string | null = null;
  let servicePort = 3040;
  let servicePortLoadedFrom = "";
  let servicePortBusy = false;
  let systemAppearanceQuery: MediaQueryList | null = null;
  let onSystemAppearanceChange: (() => void) | null = null;
  const APPEARANCE_STORAGE_KEY = "molibot-desktop-appearance";
  const THEME_FAMILY_STORAGE_KEY = "molibot-desktop-theme-family";
  const IMPORTED_THEME_STORAGE_KEY = "molibot-desktop-imported-theme";
  const LOW_PERFORMANCE_STORAGE_KEY = "molibot-desktop-low-performance";
  const DOC_STYLE_STORAGE_KEY = "molibot-desktop-doc-style";
  /** Document typography skin. Orthogonal to the theme family: a theme owns
      colour and surfaces, a doc style owns Markdown reading rhythm. */
  type DocStyle = "feishu" | "notion" | "editorial" | "blueprint" | "zine";
  function normalizeDocStyle(value: string | null): DocStyle {
    return value === "notion" || value === "editorial" || value === "blueprint" || value === "zine"
      ? value
      : "feishu";
  }
  const runningInTauri = "__TAURI_INTERNALS__" in window;
  let appearance: DesktopAppearance = normalizeAppearance(localStorage.getItem(APPEARANCE_STORAGE_KEY));
  let themeFamily: DesktopThemeFamily = normalizeThemeFamily(localStorage.getItem(THEME_FAMILY_STORAGE_KEY));
  let docStyle: DocStyle = normalizeDocStyle(localStorage.getItem(DOC_STYLE_STORAGE_KEY));
  let importedThemes: ImportedTheme[] = [];
  let activeImportedThemeId: string | null = localStorage.getItem(IMPORTED_THEME_STORAGE_KEY);
  let themeImportBusy = false;
  let themeImportError = "";
  let themeDirectories: ThemeSourceDirectory[] = [];
  let themeDirectoryBusy = "";
  let themeDirectoryError = "";
  let lowPerformance = localStorage.getItem(LOW_PERFORMANCE_STORAGE_KEY) === "true";
  const previewPane = new URL(window.location.href).searchParams.get("pane");
  let requestedChatPane: "chat" | "automations" | "skills" | "agents" = !runningInTauri && ["automations", "skills", "agents"].includes(previewPane ?? "")
    ? previewPane as "automations" | "skills" | "agents"
    : "chat";
  let settingsScrolled = false;

  function applyWindowState(snapshot: WindowStateSnapshot): void {
    windowState = snapshot;
    const root = document.documentElement;
    root.dataset.windowActive = snapshot.active ? "true" : "false";
    root.dataset.nativeTheme = snapshot.theme;
    root.dataset.scale = String(snapshot.scaleFactor);
    root.dataset.reducedTransparency = snapshot.reducedTransparency ? "true" : "false";
    root.dataset.increasedContrast = snapshot.increasedContrast ? "true" : "false";
  }

  function nativeThemeFor(value: DesktopAppearance): "light" | "dark" | null {
    if (value === "system") return null;
    return value === "light" ? "light" : "dark";
  }

  function resolvedAppearance(value: DesktopAppearance): "light" | "dark" {
    if (value !== "system") return value;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  async function startWindowState(): Promise<void> {
    windowStateAdapter = runningInTauri ? await createTauriWindowState() : createWindowState();
    await windowStateAdapter.setTheme(effectiveNativeTheme(appearance));
    applyWindowState(windowStateAdapter.snapshot);
    windowStateUnsubscribe = windowStateAdapter.subscribe(applyWindowState);
    await windowStateAdapter.start();
  }

  async function startFeedback(): Promise<void> {
    feedbackAdapter = runningInTauri ? await createTauriFeedbackAdapter() : browserFeedbackAdapter;
    feedbackCoordinator = new FeedbackCoordinator(
      feedbackAdapter,
      () => windowState?.active ?? document.hasFocus(),
      () => status?.notificationPreference ?? "off",
      (message) => { feedbackAnnouncement = message; }
    );
    setTaskFeedbackPublisher((event) => publishFeedback(event));
    feedbackActionCleanup = await feedbackAdapter.onAction?.(() => {
      void invoke("show_main_window");
    }) ?? null;
  }

  async function startHaptics(): Promise<void> {
    hapticAdapter = runningInTauri ? await createTauriHapticAdapter() : browserHapticAdapter;
    hapticCoordinator = new HapticCoordinator(hapticAdapter, () => status?.hapticPreference ?? "system");
  }

  function commitHaptic(gestureId: string): void {
    void hapticCoordinator?.commit(gestureId);
  }

  function activeImportedTheme(): ImportedTheme | null {
    if (!activeImportedThemeId) return null;
    return importedThemes.find((theme) => theme.id === activeImportedThemeId) ?? null;
  }

  // The native window appearance must agree with the resolved ramp: a
  // single-variant imported theme overrides the user brightness control.
  function effectiveNativeTheme(value: DesktopAppearance): "light" | "dark" | null {
    return activeImportedTheme()?.variant ?? nativeThemeFor(value);
  }

  function applyTheme(value: DesktopAppearance, family: DesktopThemeFamily): void {
    const root = document.documentElement;
    // One attribute drives both Markdown skins. Keeping it here (rather than
    // in changeDocStyle) means cold start, system-appearance changes, imported
    // themes and cross-window storage events all apply the same value.
    root.dataset.docStyle = docStyle;
    const imported = activeImportedTheme();
    root.dataset.appearance = value;
    void windowStateAdapter?.setTheme(effectiveNativeTheme(value));
    if (imported) {
      // A single-variant import owns its own light/dark state, so brightness
      // resolves to the theme's declared variant instead of the user control.
      root.dataset.themeFamily = `imported-${imported.id}`;
      delete root.dataset.themeRecipe;
      root.dataset.resolvedAppearance = imported.variant;
      applyImportedThemeStyle(document, imported);
      return;
    }
    clearImportedThemeStyle(document);
    root.dataset.themeFamily = family;
    root.dataset.themeRecipe = THEME_RECIPE_BY_FAMILY[family];
    root.dataset.resolvedAppearance = resolvedAppearance(value);
  }

  function transitionTheme(): void {
    const root = document.documentElement;
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.classList.add("theme-transition");
      window.setTimeout(() => root.classList.remove("theme-transition"), 300);
    }
  }

  function changeAppearance(value: DesktopAppearance): void {
    appearance = value;
    localStorage.setItem(APPEARANCE_STORAGE_KEY, value);
    transitionTheme();
    applyTheme(value, themeFamily);
  }

  function changeDocStyle(value: DocStyle): void {
    docStyle = value;
    localStorage.setItem(DOC_STYLE_STORAGE_KEY, value);
    transitionTheme();
    applyTheme(appearance, themeFamily);
  }

  function changeThemeFamily(value: DesktopThemeFamily): void {
    if (activeImportedThemeId) {
      activeImportedThemeId = null;
      localStorage.removeItem(IMPORTED_THEME_STORAGE_KEY);
    }
    themeFamily = value;
    localStorage.setItem(THEME_FAMILY_STORAGE_KEY, value);
    transitionTheme();
    applyTheme(appearance, value);
  }

  function changeImportedTheme(id: string): void {
    activeImportedThemeId = id;
    localStorage.setItem(IMPORTED_THEME_STORAGE_KEY, id);
    transitionTheme();
    applyTheme(appearance, themeFamily);
  }

  function importedSwatchColors(theme: ImportedTheme): { side: string; body: string } {
    return {
      side: theme.tokens["--sidebar-bg"] ?? theme.tokens["--panel-bg"] ?? "#000000",
      body: theme.tokens["--mac-window-background"] ?? theme.tokens["--card-bg"] ?? "#ffffff"
    };
  }

  async function refreshImportedThemes(): Promise<void> {
    const stored = await listImportedThemes();
    importedThemes = stored
      .map(hydrateImportedTheme)
      .filter((theme): theme is ImportedTheme => theme !== null);
  }

  async function loadImportedThemes(): Promise<void> {
    if (!runningInTauri) return;
    try {
      await refreshImportedThemes();
    } catch {
      importedThemes = [];
    }
    if (activeImportedThemeId && !importedThemes.some((theme) => theme.id === activeImportedThemeId)) {
      activeImportedThemeId = null;
      localStorage.removeItem(IMPORTED_THEME_STORAGE_KEY);
    }
    applyTheme(appearance, themeFamily);
  }

  const THEME_DIRECTORY_NAMES: Record<string, string> = {
    vscode: "VS Code",
    "vscode-insiders": "VS Code Insiders",
    antigravity: "Antigravity",
    cursor: "Cursor",
    vscodium: "VSCodium",
    windsurf: "Windsurf"
  };

  async function loadThemeDirectories(): Promise<void> {
    if (!runningInTauri) return;
    try {
      themeDirectories = await listThemeDirectories();
    } catch {
      themeDirectories = [];
    }
  }

  function themeDirectoryLabel(directory: ThemeSourceDirectory): string {
    const base = directory.id.replace(/-extensions$/, "");
    const name = THEME_DIRECTORY_NAMES[base] ?? base;
    const prefix = directory.kind === "extensions" ? text.openExtensionDirectory : text.openThemeDirectory;
    return `${prefix} · ${name}`;
  }

  async function openThemeDirectoryAction(id: string): Promise<void> {
    if (!runningInTauri || themeDirectoryBusy) return;
    themeDirectoryBusy = id;
    themeDirectoryError = "";
    try {
      await openThemeDirectory(id);
    } catch (cause) {
      themeDirectoryError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      themeDirectoryBusy = "";
    }
  }

  function themeImportErrorMessage(cause: unknown): string {
    if (cause instanceof ThemeImportError) {
      return cause.code === "json-parse" ? text.themeImportInvalidJson : text.themeImportUnsupported;
    }
    return cause instanceof Error ? cause.message : String(cause);
  }

  async function importVscodeTheme(): Promise<void> {
    if (!runningInTauri || themeImportBusy) return;
    themeImportBusy = true;
    themeImportError = "";
    try {
      const file = await pickThemeSourceFile();
      if (!file) return;
      const stored = toStoredImportedTheme(file.contents);
      await saveImportedTheme(stored);
      await refreshImportedThemes();
      changeImportedTheme(stored.id);
    } catch (cause) {
      themeImportError = themeImportErrorMessage(cause);
    } finally {
      themeImportBusy = false;
    }
  }

  async function removeImportedTheme(id: string): Promise<void> {
    if (!runningInTauri || themeImportBusy) return;
    themeImportBusy = true;
    themeImportError = "";
    try {
      await deleteImportedTheme(id);
      await refreshImportedThemes();
      if (activeImportedThemeId === id) {
        activeImportedThemeId = null;
        localStorage.removeItem(IMPORTED_THEME_STORAGE_KEY);
        applyTheme(appearance, themeFamily);
      }
    } catch (cause) {
      themeImportError = themeImportErrorMessage(cause);
    } finally {
      themeImportBusy = false;
    }
  }

  function applyPerformanceMode(value: boolean): void {
    const automaticallyReduced = window.matchMedia("(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce)").matches
      || (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4);
    document.documentElement.dataset.performance = value || automaticallyReduced ? "low" : "standard";
  }

  function changePerformanceMode(value: boolean): void {
    lowPerformance = value;
    localStorage.setItem(LOW_PERFORMANCE_STORAGE_KEY, String(value));
    applyPerformanceMode(value);
  }

  // Geist owns a single accent (blue-700), defined as --accent / --accent-soft
  // in styles.css per theme. No user-selectable accent palette.

  const DOC_STYLE_OPTIONS: {
    value: DocStyle;
    labelKey: "docStyleFeishu" | "docStyleNotion" | "docStyleEditorial" | "docStyleBlueprint" | "docStyleZine";
  }[] = [
    { value: "feishu", labelKey: "docStyleFeishu" },
    { value: "notion", labelKey: "docStyleNotion" },
    { value: "editorial", labelKey: "docStyleEditorial" },
    { value: "blueprint", labelKey: "docStyleBlueprint" },
    { value: "zine", labelKey: "docStyleZine" }
  ];
  const APPEARANCE_OPTIONS: { value: DesktopAppearance; labelKey: "appearanceLight" | "appearanceDark" | "appearanceSystem" }[] = [
    { value: "light", labelKey: "appearanceLight" },
    { value: "dark", labelKey: "appearanceDark" },
    { value: "system", labelKey: "appearanceSystem" }
  ];

  const THEME_FAMILY_PREVIEWS: {
    value: DesktopThemeFamily;
    labelKey:
      | "themeFamilyMacos"
      | "themeFamilyCopilotKit"
      | "themeFamilyRosePine"
      | "themeFamilyCatppuccin"
      | "themeFamilyMidnight"
      | "themeFamilyWin98"
      | "themeFamilyTerminal"
      | "themeFamilyBrutalism"
      | "themeFamilyRaft"
      | "themeFamilyBlueprint"
      | "themeFamilySystem6"
      | "themeFamilyCyberpunk"
      | "themeFamilyIos"
      | "themeFamilyAndroid"
      | "themeFamilyOffice"
      | "themeFamilyWps"
      | "themeFamilyWhatsapp"
      | "themeFamilyWechat"
      | "themeFamilyTelegram"
      | "themeFamilyDiscord"
      | "themeFamilyQq"
      | "themeFamilyCandy"
      | "themeFamilyCartoon"
      | "themeFamilyFacebook"
      | "themeFamilyGoogle"
      | "themeFamilyFeishu";
    lightVariantKey:
      | "themeVariantMacosLight"
      | "themeVariantCopilotKitLight"
      | "themeVariantDawn"
      | "themeVariantLatte"
      | "themeVariantDaybreak"
      | "themeVariantWin98Classic"
      | "themeVariantTerminalPaper"
      | "themeVariantBrutalismPoster"
      | "themeVariantRaftCream"
      | "themeVariantBlueprintVellum"
      | "themeVariantSystem6White"
      | "themeVariantCyberpunkDaylight"
      | "themeVariantIosLight"
      | "themeVariantAndroidLight"
      | "themeVariantOfficeDay"
      | "themeVariantWpsPaper"
      | "themeVariantWhatsappLight"
      | "themeVariantWechatLight"
      | "themeVariantTelegramLight"
      | "themeVariantDiscordLight"
      | "themeVariantQqSky"
      | "themeVariantCandyMarshmallow"
      | "themeVariantCartoonDay"
      | "themeVariantFacebookLight"
      | "themeVariantGoogleLight"
      | "themeVariantFeishuLight";
    darkVariantKey:
      | "themeVariantMacosDark"
      | "themeVariantCopilotKitDark"
      | "themeVariantMoon"
      | "themeVariantMacchiato"
      | "themeVariantMidnight"
      | "themeVariantWin98Midnight"
      | "themeVariantTerminalPhosphor"
      | "themeVariantBrutalismNight"
      | "themeVariantRaftInk"
      | "themeVariantBlueprintDiazotype"
      | "themeVariantSystem6Black"
      | "themeVariantCyberpunkMidnight"
      | "themeVariantIosDark"
      | "themeVariantAndroidDark"
      | "themeVariantOfficeNight"
      | "themeVariantWpsNight"
      | "themeVariantWhatsappDark"
      | "themeVariantWechatDark"
      | "themeVariantTelegramDark"
      | "themeVariantDiscordDark"
      | "themeVariantQqNight"
      | "themeVariantCandyDarkChocolate"
      | "themeVariantCartoonNight"
      | "themeVariantFacebookDark"
      | "themeVariantGoogleDark"
      | "themeVariantFeishuDark";
  }[] = [
    { value: "macos", labelKey: "themeFamilyMacos", lightVariantKey: "themeVariantMacosLight", darkVariantKey: "themeVariantMacosDark" },
    { value: "copilotkit", labelKey: "themeFamilyCopilotKit", lightVariantKey: "themeVariantCopilotKitLight", darkVariantKey: "themeVariantCopilotKitDark" },
    { value: "rose-pine", labelKey: "themeFamilyRosePine", lightVariantKey: "themeVariantDawn", darkVariantKey: "themeVariantMoon" },
    { value: "catppuccin", labelKey: "themeFamilyCatppuccin", lightVariantKey: "themeVariantLatte", darkVariantKey: "themeVariantMacchiato" },
    { value: "midnight", labelKey: "themeFamilyMidnight", lightVariantKey: "themeVariantDaybreak", darkVariantKey: "themeVariantMidnight" },
    { value: "win98", labelKey: "themeFamilyWin98", lightVariantKey: "themeVariantWin98Classic", darkVariantKey: "themeVariantWin98Midnight" },
    { value: "terminal", labelKey: "themeFamilyTerminal", lightVariantKey: "themeVariantTerminalPaper", darkVariantKey: "themeVariantTerminalPhosphor" },
    { value: "brutalism", labelKey: "themeFamilyBrutalism", lightVariantKey: "themeVariantBrutalismPoster", darkVariantKey: "themeVariantBrutalismNight" },
    { value: "raft", labelKey: "themeFamilyRaft", lightVariantKey: "themeVariantRaftCream", darkVariantKey: "themeVariantRaftInk" },
    { value: "blueprint", labelKey: "themeFamilyBlueprint", lightVariantKey: "themeVariantBlueprintVellum", darkVariantKey: "themeVariantBlueprintDiazotype" },
    { value: "system6", labelKey: "themeFamilySystem6", lightVariantKey: "themeVariantSystem6White", darkVariantKey: "themeVariantSystem6Black" },
    { value: "cyberpunk", labelKey: "themeFamilyCyberpunk", lightVariantKey: "themeVariantCyberpunkDaylight", darkVariantKey: "themeVariantCyberpunkMidnight" },
    { value: "ios", labelKey: "themeFamilyIos", lightVariantKey: "themeVariantIosLight", darkVariantKey: "themeVariantIosDark" },
    { value: "android", labelKey: "themeFamilyAndroid", lightVariantKey: "themeVariantAndroidLight", darkVariantKey: "themeVariantAndroidDark" },
    { value: "office", labelKey: "themeFamilyOffice", lightVariantKey: "themeVariantOfficeDay", darkVariantKey: "themeVariantOfficeNight" },
    { value: "wps", labelKey: "themeFamilyWps", lightVariantKey: "themeVariantWpsPaper", darkVariantKey: "themeVariantWpsNight" },
    { value: "whatsapp", labelKey: "themeFamilyWhatsapp", lightVariantKey: "themeVariantWhatsappLight", darkVariantKey: "themeVariantWhatsappDark" },
    { value: "wechat", labelKey: "themeFamilyWechat", lightVariantKey: "themeVariantWechatLight", darkVariantKey: "themeVariantWechatDark" },
    { value: "telegram", labelKey: "themeFamilyTelegram", lightVariantKey: "themeVariantTelegramLight", darkVariantKey: "themeVariantTelegramDark" },
    { value: "discord", labelKey: "themeFamilyDiscord", lightVariantKey: "themeVariantDiscordLight", darkVariantKey: "themeVariantDiscordDark" },
    { value: "qq", labelKey: "themeFamilyQq", lightVariantKey: "themeVariantQqSky", darkVariantKey: "themeVariantQqNight" },
    { value: "candy", labelKey: "themeFamilyCandy", lightVariantKey: "themeVariantCandyMarshmallow", darkVariantKey: "themeVariantCandyDarkChocolate" },
    { value: "cartoon", labelKey: "themeFamilyCartoon", lightVariantKey: "themeVariantCartoonDay", darkVariantKey: "themeVariantCartoonNight" },
    { value: "facebook", labelKey: "themeFamilyFacebook", lightVariantKey: "themeVariantFacebookLight", darkVariantKey: "themeVariantFacebookDark" },
    { value: "google", labelKey: "themeFamilyGoogle", lightVariantKey: "themeVariantGoogleLight", darkVariantKey: "themeVariantGoogleDark" },
    { value: "feishu", labelKey: "themeFamilyFeishu", lightVariantKey: "themeVariantFeishuLight", darkVariantKey: "themeVariantFeishuDark" }
  ];

  const SETTINGS_NAV: { id: SettingsSection; icon: ReiconComponent }[] = [
    { id: "general", icon: Gear },
    { id: "appearance", icon: Palette },
    { id: "providers", icon: Plug },
    { id: "models", icon: Cpu },
    { id: "agents", icon: Users2 },
    { id: "channels", icon: Radio },
    { id: "memory", icon: Database },
    { id: "computerUse", icon: Desktop },
    { id: "media", icon: Globe },
    { id: "extensions", icon: PuzzlePiece },
    { id: "permissions", icon: ShieldCheck },
    { id: "data", icon: Chart },
    { id: "observability", icon: History },
    { id: "system", icon: Gear2 }
  ];

  // Groups follow one axis: what the pages in them configure. Every section belongs to
  // exactly one group, and the group answers a single question (see DESIGN.md, settings
  // navigation taxonomy). A guard test keeps the coverage total and exclusive.
  const SETTINGS_GROUPS: { id: SettingsGroupId; sections: SettingsSection[] }[] = [
    { id: "general", sections: ["general", "appearance"] },
    { id: "models", sections: ["providers", "models"] },
    { id: "assistant", sections: ["agents", "channels", "memory"] },
    { id: "capabilities", sections: ["computerUse", "media", "extensions"] },
    { id: "system", sections: ["permissions", "data", "observability", "system"] }
  ];

  let settingsFilter = "";
  let settingsMode: SettingsComplexityMode = normalizeSettingsMode(localStorage.getItem(SETTINGS_MODE_STORAGE_KEY));

  function setSettingsMode(next: SettingsComplexityMode): void {
    settingsMode = next;
    try {
      localStorage.setItem(SETTINGS_MODE_STORAGE_KEY, next);
    } catch {}
  }

  function toggleSettingsMode(): void {
    setSettingsMode(settingsMode === "developer" ? "basic" : "developer");
  }

  $: localizedSettingsNav = SETTINGS_NAV.map((item) => ({
    ...item,
    label: sectionLabel(item.id, text),
    keywords: SETTINGS_SEARCH_KEYWORDS[item.id],
    locale
  }));
  $: filteredSettingsNav = localizedSettingsNav.filter((item) => {
    const query = settingsFilter.trim().toLocaleLowerCase(locale);
    if (!isSettingsSectionVisible(item.id, { mode: settingsMode, query, activeSection })) return false;
    return !query || `${item.label} ${item.id} ${item.keywords}`.toLocaleLowerCase(locale).includes(query);
  });
  $: localizedSettingsGroups = SETTINGS_GROUPS.map((group) => ({
    ...group,
    label: settingsGroupLabel(group.id, locale),
    items: group.sections.map((section) => filteredSettingsNav.find((item) => item.id === section)).filter((item): item is (typeof localizedSettingsNav)[number] => Boolean(item))
  })).filter((group) => group.items.length > 0);

  function settingsGroupLabel(group: SettingsGroupId, currentLocale: Locale): string {
    const zh = currentLocale === "zh-CN";
    if (group === "models") return zh ? "模型" : "Models";
    if (group === "assistant") return zh ? "助手" : "Assistant";
    if (group === "capabilities") return zh ? "能力" : "Capabilities";
    if (group === "system") return zh ? "安全与系统" : "Security & System";
    return zh ? "常规" : "General";
  }

  function sectionLabel(section: SettingsSection, copy: typeof text): string {
    switch (section) {
      case "appearance": return copy.appearance;
      case "providers": return copy.providers;
      case "models": return copy.models;
      case "agents": return copy.agents;
      case "channels": return copy.channels;
      case "memory": return copy.memory;
      case "computerUse": return copy.computerUse;
      case "media": return copy.mediaTools;
      case "extensions": return copy.extensions;
      case "permissions": return copy.permissionsHub;
      case "data": return copy.dataHub;
      case "observability": return copy.observabilityHub;
      case "system": return copy.systemSettings;
      default: return copy.general;
    }
  }

  function sectionDescription(section: SettingsSection, copy: typeof text): string {
    switch (section) {
      case "appearance": return copy.appearanceHint;
      case "providers": return copy.providersHint;
      case "models": return copy.modelsHint;
      case "agents": return copy.agentsHint;
      case "channels": return copy.channelsHint;
      case "memory": return copy.memoryHint;
      case "computerUse": return copy.computerUseHint;
      case "media": return copy.mediaToolsHint;
      case "extensions": return copy.extensionsHint;
      case "permissions": return copy.permissionsHubHint;
      case "data": return copy.dataHubHint;
      case "observability": return copy.observabilityHubHint;
      case "system": return copy.systemSettingsHint;
      default: return copy.generalHint;
    }
  }

  function selectSettingsSection(section: SettingsSection): void {
    activeSection = section;
    settingsScrolled = false;
  }

  const LOCALE_STORAGE_KEY = "molibot-desktop-locale";

  function changeLocale(value: string): void {
    locale = normalizeLocale(value);
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  }
  // Settings render as an in-window overlay on top of the live chat window
  // (ChatView stays mounted), so opening settings never tears down the
  // conversation. There is no longer a dedicated settings window.
  let settingsOpen = false;
  let settingsClosing = false;
  let chatView: ChatView;

  function serviceStateLabel(state: "disconnected" | "ready" | "incompatible" | "error" | undefined, copy: typeof text): string {
    if (state === "ready") return copy.diagStateReady;
    if (state === "incompatible") return copy.diagStateIncompatible;
    if (state === "error") return copy.diagStateError;
    return copy.diagStateDisconnected;
  }




  $: serviceReady = storageReady && status?.service.state === "ready" && !!status?.service.endpoint;
  $: serviceBuildKey = serviceHealth
    ? `${serviceHealth.buildId ?? ""}@${serviceHealth.startedAt ?? ""}@${serviceHealth.sourceStale ? "stale" : "fresh"}`
    : "";
  $: serviceUpdatePending = Boolean(
    serviceHealth &&
    serviceBuildKey !== dismissedServiceBuildKey &&
    (runningInTauri || Boolean(serviceHealth.buildId || serviceHealth.gitSha)) &&
    isServiceBuildStale(desktopBuildInfo(), serviceHealth)
  );
  // Mirror shell state into the shared session store consumed by extracted
  // runes-mode section components.
  $: session.endpoint = status?.service.endpoint ?? null;
  $: session.serviceReady = serviceReady;
  $: session.locale = locale;
  $: session.text = text;
  $: document.documentElement.lang = locale;
  $: if (settingsOpen && activeSection === "general" && serviceReady && status?.service.endpoint
    && status.service.endpoint !== loadedReadinessEndpoint) {
    void loadReadiness(status.service.endpoint);
  }

  async function loadReadiness(endpoint: string): Promise<void> {
    loadedReadinessEndpoint = endpoint;
    try {
      const [profiles, textModel] = await Promise.all([
        loadDesktopBootstrap(endpoint),
        loadDesktopModels(endpoint, "text")
      ]);
      readiness = summarizeDesktopReadiness(profiles, textModel);
    } catch (cause) {
      loadedReadinessEndpoint = "";
      error = cause instanceof Error ? cause.message : String(cause);
    }
  }

  async function copyDiagnostics(): Promise<void> {
    const summary = buildDiagnosticsSummary({
      appVersion,
      serviceVersion: status?.service.version ?? null,
      ownership: status?.service.ownership ?? null,
      endpoint: status?.service.endpoint ?? null,
      state: status?.service.state ?? "disconnected",
      appBuildId: desktopBuildInfo().buildId,
      serviceBuildId: serviceHealth?.buildId ?? null,
      serviceStartedAt: serviceHealth?.startedAt ?? null
    });
    try {
      await navigator.clipboard.writeText(summary);
      diagnosticsCopied = true;
      window.setTimeout(() => (diagnosticsCopied = false), 1500);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }
  }

  async function loadAppVersion(): Promise<void> {
    if (!runningInTauri) {
      appVersion = "preview";
      return;
    }
    try {
      appVersion = await getVersion();
    } catch {
      appVersion = null;
    }
  }





  // Revert the page-level draft to its pristine loaded snapshot (the "Discard"
  // action on the unsaved-changes save bar).

  $: text = translator(locale);
  $: ownershipText = !status?.service.ownership
    ? text.unavailable
    : status.service.ownership === "managed"
      ? text.managed
      : text.external;
  $: serviceEndpointText = status?.service.endpoint ?? (status ? text.unavailable : text.serviceStarting);

  function publishFeedback(event: Parameters<FeedbackCoordinator["publish"]>[0]): void {
    void feedbackCoordinator?.publish(event);
  }

  function publishCommandResult(result: { id: string; status: "executed" | "disabled" | "failed" | "unknown" }): void {
    publishFeedback({
      id: `command:${result.id}:${result.status}`,
      kind: "command",
      terminal: true,
      title: text.appName,
      body: result.status === "executed" ? text.commandCompleted : text.commandFailed
    });
  }

  function publishServiceTransition(previous: DesktopStatus | null, next: DesktopStatus): void {
    if (!previous || previous.service.state === next.service.state) return;
    const recovered = next.service.state === "ready" && Boolean(next.service.endpoint);
    publishFeedback({
      id: `service:${++serviceTransitionGeneration}`,
      kind: "service",
      terminal: true,
      title: text.appName,
      body: recovered ? text.serviceRecovered : text.serviceUnavailable
    });
  }

  function applyStartupStatus(next: DesktopStatus): void {
    startup = reduceStartup(startup, {
      type: "status",
      ready: next.service.state === "ready" && Boolean(next.service.endpoint),
      recoverable: next.service.state !== "incompatible" && next.service.state !== "error"
    });
  }

  async function refreshServiceHealth(endpoint: string | null): Promise<void> {
    const request = ++serviceHealthRequest;
    if (!endpoint || status?.service.state !== "ready") {
      serviceHealth = null;
      return;
    }
    const health = await loadDesktopServiceHealth(endpoint);
    if (request !== serviceHealthRequest) return;
    if (status?.service.endpoint !== endpoint || status?.service.state !== "ready") return;
    serviceHealth = health;
  }

  function dismissServiceUpdate(): void {
    dismissedServiceBuildKey = serviceBuildKey;
  }

  async function refreshStatus(): Promise<void> {
    error = "";
    if (!runningInTauri) {
      const previewEnabled = import.meta.env.VITE_MOLIBOT_PREVIEW === "1";
      status = {
        service: {
          endpoint: previewEnabled ? `${window.location.origin}/molibot-api` : null,
          ownership: previewEnabled ? "managed" : null,
          state: previewEnabled ? "ready" : "disconnected",
          version: previewEnabled ? "preview" : null
        },
        launchAtLogin: false,
        closeBehavior: "background",
        notificationPreference: "off",
        hapticPreference: "system"
      };
      applyStartupStatus(status);
      if (status.service.endpoint && status.service.state === "ready") {
        void refreshServiceHealth(status.service.endpoint);
      } else {
        serviceHealthRequest++;
        serviceHealth = null;
      }
      return;
    }
    try {
      const previous = status;
      const nextStatus = await invoke<DesktopStatus>("desktop_status");
      status = nextStatus;
      serviceFetchFailed = false;
      applyStartupStatus(nextStatus);
      publishServiceTransition(previous, nextStatus);
      const endpoint = nextStatus.service.endpoint;
      if (endpoint && status.service.state === "ready" && servicePortLoadedFrom !== endpoint) {
        const response = await tauriFetch(`${endpoint}/api/settings/system`);
        const payload = await response.json();
        if (response.ok && payload?.ok) {
          servicePort = Number(payload.serverPort) || 3040;
          servicePortLoadedFrom = endpoint;
        }
      }
      if (endpoint && nextStatus.service.state === "ready") {
        void refreshServiceHealth(endpoint);
      } else {
        serviceHealthRequest++;
        serviceHealth = null;
      }
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
      startup = reduceStartup(startup, { type: "failed", error });
      serviceHealthRequest++;
      serviceHealth = null;
      if (serviceFetchFailed) return;
      serviceFetchFailed = true;
      publishFeedback({
        id: `service:${++serviceTransitionGeneration}`,
        kind: "service",
        terminal: true,
        title: text.appName,
        body: text.serviceUnavailable
      });
    }
  }

  function retryStartup(): void {
    startup = reduceStartup(startup, { type: "retry" });
    statusScheduler?.wake("retry");
  }

  function openStartupDiagnostics(): void {
    openSettings("diagnostics");
  }

  function openStartupLogs(): void {
    if (runningInTauri) void invoke("open_desktop_log");
  }

  async function saveServicePort(): Promise<void> {
    const endpoint = status?.service.endpoint;
    if (!endpoint) return;
    servicePortBusy = true;
    error = "";
    try {
      const response = await tauriFetch(`${endpoint}/api/settings/system`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serverPort: Number(servicePort) })
      });
      const payload = await response.json();
      if (!response.ok || !payload?.ok) throw new Error(payload?.error || text.servicePortSaveFailed);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      servicePortBusy = false;
    }
  }

  async function restartManagedService(): Promise<void> {
    servicePortBusy = true;
    error = "";
    try {
      await saveServicePort();
      if (error) return;
      servicePortLoadedFrom = "";
      await invoke("restart_service");
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      servicePortBusy = false;
    }
  }

  async function setLoginStart(enabled: boolean): Promise<boolean> {
    if (!status) throw new Error("Desktop status is unavailable");
    if (busy) return status.launchAtLogin;
    if (!runningInTauri) {
      status = { ...status, launchAtLogin: enabled };
      return enabled;
    }
    busy = true;
    error = "";
    try {
      const actual = await invoke<boolean>("set_login_start", { enabled });
      status = { ...status, launchAtLogin: actual };
      return actual;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
      throw cause;
    } finally {
      busy = false;
    }
  }

  async function setCloseBehavior(closeBehavior: CloseBehavior): Promise<CloseBehavior> {
    if (!status) throw new Error("Desktop status is unavailable");
    if (busy) return status.closeBehavior;
    if (!runningInTauri) {
      status = { ...status, closeBehavior };
      return closeBehavior;
    }
    busy = true;
    error = "";
    try {
      const actual = await invoke<CloseBehavior>("set_close_behavior", { closeBehavior });
      status = { ...status, closeBehavior: actual };
      return actual;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
      throw cause;
    } finally {
      busy = false;
    }
  }

  async function setNotificationPreference(enabled: boolean): Promise<void> {
    if (!status || busy) return;
    if (!enabled) {
      await saveNotificationPreference("off");
      return;
    }
    const permission = await requestFeedbackPermission(feedbackAdapter);
    if (permission !== "granted") {
      feedbackAnnouncement = text.nativeNotificationsPermissionDenied;
      return;
    }
    await saveNotificationPreference("enabled");
  }

  async function saveNotificationPreference(notificationPreference: NotificationPreference): Promise<void> {
    if (!status) throw new Error("Desktop status is unavailable");
    if (!runningInTauri) {
      status = { ...status, notificationPreference };
      return;
    }
    busy = true;
    error = "";
    try {
      const actual = await invoke<NotificationPreference>("set_notification_preference", { notificationPreference });
      status = { ...status, notificationPreference: actual };
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
      throw cause;
    } finally {
      busy = false;
    }
  }

  async function saveHapticPreference(hapticPreference: HapticPreference): Promise<void> {
    if (!status) throw new Error("Desktop status is unavailable");
    if (!runningInTauri) {
      status = { ...status, hapticPreference };
      return;
    }
    busy = true;
    error = "";
    try {
      const actual = await invoke<HapticPreference>("set_haptic_preference", { hapticPreference });
      status = { ...status, hapticPreference: actual };
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
      throw cause;
    } finally {
      busy = false;
    }
  }

  function toggleHapticPreference(enabled: boolean): void {
    void saveHapticPreference(enabled ? "system" : "off").catch(() => {});
  }

  function toggleNotificationPreference(enabled: boolean): void {
    void setNotificationPreference(enabled).catch(() => {});
  }

  function toggleCloseBehavior(): void {
    if (!status || busy) return;
    void setCloseBehavior(status.closeBehavior === "background" ? "quit" : "background").catch(() => {});
  }

  function toggleLoginStart(): void {
    if (!status || busy) return;
    void setLoginStart(!status.launchAtLogin).catch(() => {});
  }

  function applySettingsNavigation(rawSection?: string, requestedTab?: string): void {
    const target = resolveSettingsTarget(rawSection, requestedTab);
    if (target.kind === "workspace") {
      settingsOpen = false;
      settingsClosing = false;
      chatView?.openWorkspace(target.pane);
      return;
    }
    selectSettingsSection(target.section);
    if (target.tab && target.section in activeTabs) {
      activeTabs = { ...activeTabs, [target.section]: target.tab };
    }
    settingsClosing = false;
    settingsOpen = true;
  }

  function openSettings(section?: string): void {
    if (section) {
      applySettingsNavigation(section);
      return;
    }
    settingsClosing = false;
    settingsOpen = true;
  }

  function settingsMotionDisabled(): boolean {
    return document.documentElement.dataset.performance === "low"
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function closeSettings(): void {
    if (!settingsOpen || settingsClosing) return;
    if (settingsMotionDisabled()) {
      settingsOpen = false;
      return;
    }
    settingsClosing = true;
  }

  // The settings footer's "A" control mirrors the chat footer's settings entry:
  // it leaves settings for the default agent's page, the page this app is built
  // around.
  function openAgentsFromSettings(): void {
    chatView?.openDefaultAgentPage();
    closeSettings();
  }

  function finishSettingsClose(event: TransitionEvent): void {
    if (!settingsClosing || event.target !== event.currentTarget || event.propertyName !== "opacity") return;
    settingsOpen = false;
    settingsClosing = false;
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    const nestedDialog = event.composedPath().some(
      (target) => target instanceof HTMLElement && target.classList.contains("desktop-dialog-content")
    );
    if (event.key === "Escape" && settingsOpen && !event.defaultPrevented && !nestedDialog) closeSettings();
  }

  function onThemeStorage(event: StorageEvent): void {
    if (event.key === LOCALE_STORAGE_KEY) {
      locale = normalizeLocale(event.newValue);
      return;
    }
    if (event.key === APPEARANCE_STORAGE_KEY) {
      appearance = normalizeAppearance(event.newValue);
      applyTheme(appearance, themeFamily);
      return;
    }
    if (event.key === DOC_STYLE_STORAGE_KEY) {
      docStyle = normalizeDocStyle(event.newValue);
      applyTheme(appearance, themeFamily);
      return;
    }
    if (event.key === IMPORTED_THEME_STORAGE_KEY) {
      activeImportedThemeId = event.newValue || null;
      applyTheme(appearance, themeFamily);
      return;
    }
    if (event.key !== THEME_FAMILY_STORAGE_KEY) return;
    themeFamily = normalizeThemeFamily(event.newValue);
    applyTheme(appearance, themeFamily);
  }

  onMount(() => {
    applyTheme(appearance, themeFamily);
    applyPerformanceMode(lowPerformance);
    systemAppearanceQuery = window.matchMedia("(prefers-color-scheme: dark)");
    onSystemAppearanceChange = () => {
      if (appearance === "system") applyTheme(appearance, themeFamily);
    };
    systemAppearanceQuery.addEventListener("change", onSystemAppearanceChange);
    void startWindowState();
    void startFeedback();
    void startHaptics();
    void initializeAppLogo();
    void loadImportedThemes();
    void loadThemeDirectories();
    const onSettingsChanged = () => {
      if (status?.service.endpoint) void loadReadiness(status.service.endpoint);
    };
    const onNavigateSettings = (event: Event) => {
      const custom = event as CustomEvent<{ section?: string; tab?: string }>;
      if (custom.detail?.section) {
        applySettingsNavigation(custom.detail.section, custom.detail.tab);
      }
    };
    window.addEventListener(SETTINGS_CHANGED_EVENT, onSettingsChanged);
    window.addEventListener(NAVIGATE_SETTINGS_EVENT, onNavigateSettings);
    window.addEventListener("storage", onThemeStorage);
    void loadAppVersion();
    startupDelayTimer = window.setTimeout(() => {
      startup = reduceStartup(startup, { type: "delayed" });
    }, 8_000);
    statusScheduler = new ActivityScheduler(
      desktopStatusPolicy,
      refreshStatus,
      {
        hidden: () => document.hidden,
        subscribe(listener) {
          const onVisibilityChange = () => {
            if (!document.hidden) listener();
          };
          document.addEventListener("visibilitychange", onVisibilityChange);
          return () => document.removeEventListener("visibilitychange", onVisibilityChange);
        }
      }
    );
    statusScheduler.start();
    return () => {
      if (startupDelayTimer) window.clearTimeout(startupDelayTimer);
      startupDelayTimer = null;
      statusScheduler?.dispose();
      statusScheduler = null;
      windowStateUnsubscribe?.();
      windowStateUnsubscribe = null;
      windowStateAdapter?.dispose();
      windowStateAdapter = null;
      windowState = null;
      feedbackActionCleanup?.();
      feedbackActionCleanup = null;
      feedbackCoordinator = null;
      hapticCoordinator = null;
      setTaskFeedbackPublisher(null);
      window.removeEventListener(SETTINGS_CHANGED_EVENT, onSettingsChanged);
      window.removeEventListener(NAVIGATE_SETTINGS_EVENT, onNavigateSettings);
      window.removeEventListener("storage", onThemeStorage);
      if (onSystemAppearanceChange) systemAppearanceQuery?.removeEventListener("change", onSystemAppearanceChange);
      onSystemAppearanceChange = null;
      systemAppearanceQuery = null;
    };
  });
</script>

<svelte:head>
  <title>{settingsOpen ? text.settings : text.appName}</title>
</svelte:head>

<svelte:window onkeydown={onWindowKeydown} />

{#if feedbackAnnouncement}
  <p class="sr-only" role="status" aria-live="polite">{feedbackAnnouncement}</p>
{/if}

<div class="desktop-shell">
<div class="chat-host" class:is-hidden={settingsOpen}>
  <ChatView bind:this={chatView}
    copy={text}
    {locale}
    {storageMigrationPending}
    openStorageMigration={() => storageMigrationOpen = true}
    startupPhase={storageCheckError ? "error" : startup.phase}
    startupError={storageCheckError || startup.error}
    {retryStartup}
    {openStartupDiagnostics}
    {openStartupLogs}
    serviceEndpoint={status?.service.endpoint ?? null}
    serviceState={storageReady ? (status?.service.state ?? "disconnected") : "disconnected"}
    serviceOwnership={status?.service.ownership ?? null}
    onHapticCommit={commitHaptic}
    onCommandResult={publishCommandResult}
    onFeedback={publishFeedback}
    {openSettings}
    settingsVisible={settingsOpen}
    requestedWorkspacePane={requestedChatPane}
  />
</div>

{#if serviceUpdatePending && !settingsOpen}
  <aside class="service-update-notice" role="status" aria-live="polite">
    <span class="service-update-notice-icon" aria-hidden="true"><ArrowsRotate size={15} /></span>
    <span class="service-update-notice-body">
      <strong>{text.serviceUpdatePending}</strong>
      <span>{text.serviceUpdatePendingDescription}</span>
    </span>
    {#if status?.service.ownership === "managed"}
      <button
        class="service-update-notice-action"
        type="button"
        onclick={restartManagedService}
        disabled={servicePortBusy}
      >
        {servicePortBusy ? text.restartingService : text.restartService}
      </button>
    {/if}
    <button
      class="service-update-notice-close"
      type="button"
      aria-label={text.serviceUpdateDismiss}
      title={text.serviceUpdateDismiss}
      onclick={dismissServiceUpdate}
    >
      <X size={14} aria-hidden="true" />
    </button>
  </aside>
{/if}
</div>

{#if settingsOpen}
  <div class="settings-overlay" class:closing={settingsClosing} role="dialog" aria-modal="true" aria-label={text.settings}>
  <main class="settings-layout" class:agent-editor={activeSection === "agents" && Boolean(agentsStore.agentEdit)} class:closing={settingsClosing} ontransitionend={finishSettingsClose}>
    <WindowDragMask />
    <aside class="settings-sidebar" data-theme-region="sidebar">
      <div class="settings-titlebar-space" data-tauri-drag-region aria-hidden="true"></div>
      <button class="settings-back" type="button" onclick={closeSettings}>
        <ArrowLeft size={16} aria-hidden="true" />
        <span>{text.back}</span>
      </button>
      <div class="settings-search">
        <Magnifier size={16} aria-hidden="true" />
        <input type="search" autocomplete="off" spellcheck="false" bind:value={settingsFilter} aria-label={text.settingsSearch} placeholder={text.settingsSearch} />
        {#if settingsFilter}
          <button type="button" aria-label={text.clearSettingsSearch} onclick={() => (settingsFilter = "")}><XCircle size={16} weight="Filled" aria-hidden="true" /></button>
        {/if}
      </div>
      <nav class="settings-nav-list" aria-label={text.settings}>
        {#each localizedSettingsGroups as group (group.id)}
          <p class="settings-nav-group-label">{group.label}</p>
          {#each group.items as item (item.id)}
            {@const NavIcon = item.icon}
            <button class:active={activeSection === item.id} class="settings-nav" type="button" aria-label={item.label} aria-current={activeSection === item.id ? "page" : undefined} title={item.label} onclick={() => selectSettingsSection(item.id)}>
              <span class="nav-tile" aria-hidden="true"><NavIcon size={16} weight="Filled" /></span>
              <span class="nav-label">{item.label}</span>
            </button>
          {/each}
        {:else}
          <p class="settings-search-empty">{text.settingsSearchEmpty}</p>
        {/each}
      </nav>
      {#if !settingsFilter.trim()}
        <div class="settings-mode-bar">
          <button
            type="button"
            class="settings-mode-toggle"
            class:active={settingsMode === "developer"}
            aria-pressed={settingsMode === "developer"}
            title={text.settingsDeveloperModeDescription}
            onclick={toggleSettingsMode}
          >
            <span class="settings-mode-toggle-main">
              <Tuning size={15} aria-hidden="true" />
              <span>{text.settingsDeveloperMode}</span>
            </span>
            {#if settingsMode === "basic"}
              <span class="settings-mode-pill">+{DEVELOPER_SETTINGS_SECTIONS.length}</span>
            {:else}
              <span class="settings-mode-pill active"><Check size={12} aria-hidden="true" /></span>
            {/if}
          </button>
        </div>
      {/if}
      <div class="settings-sidebar-footer">
        <AppFooterMark copy={text} serviceState={status?.service.state ?? "disconnected"} />
        <button type="button" class="settings-footer-agents" aria-label={text.goToAgents} title={text.goToAgents} onclick={openAgentsFromSettings}>
          <Users2 size={16} />
        </button>
      </div>
    </aside>
    <section class="settings-content">
      {#if activeSection === "agents" && agentsStore.agentEdit}
        <AgentSettingsPage SwitchControl={SettingsSwitch} backLabel={locale === "zh-CN" ? "返回 Agent 列表" : "Back to Agent list"} />
      {:else}
      {#key activeSection}
        <div class="settings-motion-stage" data-motion-surface="settings">
      <PageHeader title={sectionLabel(activeSection, text)} description={sectionDescription(activeSection, text)} dataPage={false} scrolled={settingsScrolled} />

      <div class="settings-scroll" data-section={activeSection} onscroll={(event) => (settingsScrolled = event.currentTarget.scrollTop > 2)}>

      {#if activeSection === "general"}
        <OwnerProfileSection />
        <SuperMomoLiveReplySection copy={text} />
        <SettingGroup title={locale === "zh-CN" ? "界面与启动" : "Interface and startup"} ariaLabel={text.general}>
          <SettingRow title={text.uiLanguage}>
            <SelectControl value={locale} ariaLabel={text.uiLanguage} options={[{ value: "zh-CN", label: "简体中文" }, { value: "en", label: "English" }]} onChange={changeLocale} />
          </SettingRow>
          <SettingRow title={text.launchAtLogin} description={text.launchAtLoginDescription}>
            <SettingsSwitch
              checked={status?.launchAtLogin ?? false}
              ariaLabel={text.launchAtLogin}
              disabled={!status || busy}
              onCheckedChange={setLoginStart}
            />
          </SettingRow>
          <SettingRow title={text.closeToMenuBar} description={text.closeToMenuBarDescription}>
            <SettingsSwitch
              checked={status?.closeBehavior === "background"}
              ariaLabel={text.closeToMenuBar}
              disabled={!status || busy}
              onCheckedChange={toggleCloseBehavior}
            />
          </SettingRow>
          <SettingRow title={text.nativeNotifications} description={text.nativeNotificationsDescription}>
            <SettingsSwitch
              checked={status?.notificationPreference === "enabled"}
              ariaLabel={text.nativeNotifications}
              disabled={!status || busy}
              onCheckedChange={toggleNotificationPreference}
            />
          </SettingRow>
          <SettingRow title={text.hapticFeedback} description={text.hapticFeedbackDescription}>
            <SettingsSwitch
              checked={status?.hapticPreference === "system"}
              ariaLabel={text.hapticFeedback}
              disabled={!status || busy}
              onCheckedChange={toggleHapticPreference}
            />
          </SettingRow>
          <SettingRow title={text.lowPerformanceMode} description={text.lowPerformanceModeDescription}>
            <SettingsSwitch checked={lowPerformance} ariaLabel={text.lowPerformanceMode} onCheckedChange={changePerformanceMode} />
          </SettingRow>
          <SettingRow title={text.settingsDeveloperMode} description={text.settingsDeveloperModeDescription}>
            <SettingsSwitch
              checked={settingsMode === "developer"}
              ariaLabel={text.settingsDeveloperMode}
              onCheckedChange={(checked) => setSettingsMode(checked ? "developer" : "basic")}
            />
          </SettingRow>
        </SettingGroup>

        <SettingGroup title={text.softwareUpdate} description={text.softwareUpdateHint}>
          <SettingRow
            title={text.softwareUpdate}
            description={updaterStore.available
              ? `${text.updateAvailable}: v${updaterStore.newVersion}`
              : updaterStore.readyToRestart
                ? `${text.updateReady}: v${updaterStore.newVersion}`
                : `${text.currentVersion}: v${appVersion ?? updaterStore.currentVersion ?? "..."}`}
          >
            {#if updaterStore.readyToRestart}
              <button
                class="primary-button"
                type="button"
                onclick={relaunchApp}
              >
                {text.restartToUpdate}
              </button>
            {:else if updaterStore.downloading}
              <button class="secondary-button" type="button" disabled>
                {updaterStore.downloadProgress}%
              </button>
            {:else if updaterStore.available}
              <button
                class="primary-button"
                type="button"
                onclick={downloadAndInstallUpdate}
              >
                {text.downloadAndInstall}
              </button>
            {:else}
              <button
                class="secondary-button"
                type="button"
                disabled={updaterStore.checking}
                onclick={() => checkForUpdates(true)}
              >
                {updaterStore.checking ? text.checkingUpdates : text.checkUpdates}
              </button>
            {/if}
          </SettingRow>
        </SettingGroup>
      {:else if activeSection === "appearance"}
        <SettingGroup title={text.theme} contentClass="appearance-card">
          <div class="appearance-block">
            <p class="appearance-label">{text.appearanceMode}</p>
            <p class="appearance-description">{text.appearanceModeDescription}</p>
            <SegmentedControl
              class="appearance-segmented"
              ariaLabel={text.appearanceMode}
              value={appearance}
              options={APPEARANCE_OPTIONS.map((option) => ({ value: option.value, label: text[option.labelKey] }))}
              onChange={(value) => changeAppearance(value)}
            />
          </div>
          <div class="appearance-block">
            <p class="appearance-label">{text.docStyle}</p>
            <p class="appearance-description">{text.docStyleDescription}</p>
            <SegmentedControl
              class="appearance-segmented appearance-segmented-doc"
              ariaLabel={text.docStyle}
              value={docStyle}
              options={DOC_STYLE_OPTIONS.map((option) => ({ value: option.value, label: text[option.labelKey] }))}
              onChange={(value) => changeDocStyle(value)}
            />
          </div>
          <div class="appearance-block">
            <p class="appearance-label">{text.themeFamily}</p>
            <p class="appearance-description">{text.themeFamilyDescription}</p>
            <div class="theme-grid theme-family-grid">
              {#each THEME_FAMILY_PREVIEWS as preview (preview.value)}
                <button
                  type="button"
                  class="theme-swatch"
                  class:active={!activeImportedThemeId && themeFamily === preview.value}
                  data-theme-family-preview={preview.value}
                  data-theme-preview-appearance={appearance}
                  aria-pressed={!activeImportedThemeId && themeFamily === preview.value}
                  onclick={() => changeThemeFamily(preview.value)}
                >
                  <span class="theme-preview" aria-hidden="true"><span class="tp-side"><i></i><i></i><i></i></span><span class="tp-body"><i></i><i></i><i></i><span class="tp-composer"></span></span></span>
                  <span class="theme-name">{text[preview.labelKey]}</span>
                  {#if !activeImportedThemeId && themeFamily === preview.value}<span class="appearance-selected" aria-hidden="true"><Check size={12} /></span>{/if}
                  <span class="theme-variants">{text[preview.lightVariantKey]} · {text[preview.darkVariantKey]}</span>
                </button>
              {/each}
            </div>
          </div>
          <div class="appearance-block">
            <p class="appearance-label">{text.importedThemes}</p>
            <p class="appearance-description">{text.importedThemesDescription}</p>
            {#if importedThemes.length > 0}
              <div class="theme-grid theme-family-grid">
                {#each importedThemes as item (item.id)}
                  <div class="imported-theme" class:active={activeImportedThemeId === item.id}>
                    <button
                      type="button"
                      class="theme-swatch"
                      class:active={activeImportedThemeId === item.id}
                      aria-pressed={activeImportedThemeId === item.id}
                      onclick={() => changeImportedTheme(item.id)}
                    >
                      <span class="theme-preview" aria-hidden="true">
                        <span class="tp-side" style={`background:${importedSwatchColors(item).side}`}></span>
                        <span class="tp-body" style={`background:${importedSwatchColors(item).body}`}></span>
                      </span>
                      <span class="theme-name">{item.name}</span>
                      <span class="theme-variants">{item.variant === "dark" ? text.appearanceDark : text.appearanceLight}</span>
                    </button>
                    <button
                      type="button"
                      class="imported-theme-remove"
                      aria-label={text.removeImportedTheme}
                      title={text.removeImportedTheme}
                      onclick={() => removeImportedTheme(item.id)}
                    >
                      <XCircle size={14} />
                    </button>
                  </div>
                {/each}
              </div>
            {:else}
              <p class="imported-themes-empty">{text.importedThemesEmpty}</p>
            {/if}
            <div class="imported-theme-actions">
              <button
                class="secondary-button"
                type="button"
                onclick={importVscodeTheme}
                disabled={!runningInTauri || themeImportBusy}
              >
                {themeImportBusy ? text.importingTheme : text.importVscodeTheme}
              </button>
              {#if !runningInTauri}<span class="imported-theme-note">{text.importedThemeDesktopOnly}</span>{/if}
            </div>
            {#if themeImportError}<p class="imported-theme-error" role="alert">{themeImportError}</p>{/if}
            {#if runningInTauri && themeDirectories.some((directory) => directory.hasThemes)}
              <div class="theme-directory-block">
                <p class="appearance-description">{text.themeDirectoryHint}</p>
                <div class="theme-directory-actions">
                  {#each themeDirectories.filter((directory) => directory.hasThemes) as directory (directory.id)}
                    <button
                      class="secondary-button theme-directory-button"
                      type="button"
                      title={directory.path}
                      disabled={themeDirectoryBusy === directory.id}
                      onclick={() => openThemeDirectoryAction(directory.id)}
                    >
                      {themeDirectoryLabel(directory)}
                    </button>
                  {/each}
                </div>
              </div>
            {/if}
            {#if themeDirectoryError}<p class="imported-theme-error" role="alert">{themeDirectoryError}</p>{/if}
            <details class="imported-theme-help">
              <summary>{text.importedThemeHelpTitle}</summary>
              <div class="imported-theme-help-body">
                <p><strong>{text.importedThemeHelpSupportedLabel}</strong>{text.importedThemeHelpSupported}</p>
                <p><strong>{text.importedThemeHelpWhereLabel}</strong>{text.importedThemeHelpWhere}</p>
                <p><strong>{text.importedThemeHelpHowLabel}</strong>{text.importedThemeHelpHow}</p>
              </div>
            </details>
          </div>
          <div class="appearance-block">
            <p class="appearance-label">{text.appLogo}</p>
            <p class="appearance-description">{text.appLogoDescription}</p>
            {#if appLogo.error}<p class="appearance-description settings-error-copy" role="alert">{text.appLogoError}: {appLogo.error}</p>{/if}
            <div class="logo-grid" role="group" aria-label={text.appLogo} aria-busy={appLogo.busy}>
              {#each APP_LOGOS as logo (logo.id)}
                <button
                  type="button"
                  class="logo-swatch"
                  class:active={appLogo.id === logo.id}
                  aria-pressed={appLogo.id === logo.id}
                  disabled={!appLogo.ready || appLogo.busy}
                  onclick={() => void setAppLogo(logo.id)}
                >
                  <span class="logo-preview" aria-hidden="true"><img src={`/app-icons/${logo.id}.png`} alt="" width="44" height="44" /></span>
                  <span class="logo-name">{appLogoLabel(logo, locale)}</span>
                  {#if appLogo.id === logo.id}<span class="appearance-selected" aria-hidden="true"><Check size={12} /></span>{/if}
                </button>
              {/each}
            </div>
          </div>
        </SettingGroup>
        <MomoAvatarSection copy={text} />
      {:else if activeSection === "providers"}
        <ProvidersSection />
      {:else if activeSection === "models"}
        <ModelsHubSection bind:activeTab={activeTabs.models} />
      {:else if activeSection === "agents"}
        <AgentsSection />
      {:else if activeSection === "channels"}
        <ChannelsSection />
      {:else if activeSection === "memory"}
        <MemorySection SwitchControl={SettingsSwitch} />
      {:else if activeSection === "computerUse"}
        <ComputerUseSection onAskAgent={() => closeSettings()} />
      {:else if activeSection === "media"}
        <MediaToolsSection bind:activeTab={activeTabs.media} />
      {:else if activeSection === "extensions"}
        <ExtensionsHubSection bind:activeTab={activeTabs.extensions} />
      {:else if activeSection === "permissions"}
        <PermissionsHubSection bind:activeTab={activeTabs.permissions} />
      {:else if activeSection === "data"}
        <DataHubSection bind:activeTab={activeTabs.data} />
      {:else if activeSection === "observability"}
        <ObservabilityHubSection bind:activeTab={activeTabs.observability} />
      {:else}
        <SystemHubSection
          bind:activeTab={activeTabs.system}
          {appVersion}
          serviceVersion={status?.service.version ?? null}
          serviceState={status?.service.state ?? "disconnected"}
          serviceStateText={serviceStateLabel(status?.service.state, text)}
          ownership={status?.service.ownership ?? null}
          {ownershipText}
          serviceEndpoint={status?.service.endpoint ?? null}
          {serviceEndpointText}
          {serviceReady}
          bind:servicePort
          {servicePortBusy}
          {diagnosticsCopied}
          onRestartService={restartManagedService}
          onCopyDiagnostics={copyDiagnostics}
        />
      {/if}

      {#if error || session.error}<SettingsActionMessage message={error || session.error} tone="error" />{/if}
      {#if shouldShowServiceReconnect(serviceReady)}
        <footer class="settings-footbar settings-footbar-notice">
          <button class="secondary-button" type="button" onclick={refreshStatus}>{text.reconnectService}</button>
        </footer>
      {/if}
      </div>
        </div>
      {/key}
      {/if}
    </section>
  </main>
  </div>
{/if}

<ComputerUseHud endpoint={status?.service.state === "ready" ? (status.service.endpoint ?? null) : null} {locale} />

<UpdateDialog {locale} />

<AgentStorageMigration serviceAvailable={status?.service.state === "ready"} onError={(error) => storageCheckError = error} endpoint={status?.service.endpoint ?? null} {locale} bind:open={storageMigrationOpen} onPending={(pending) => storageMigrationPending = pending} onReady={(ready) => storageReady = ready} />
