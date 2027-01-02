<script lang="ts">
  import ArrowLeft from "reicon-svelte/icons/ArrowLeft";
  import FolderPlus from "reicon-svelte/icons/FolderPlus";
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { parsePluginToHostMessage, type HostToPluginMessage } from "@molibot/shared/pluginBridge";
  import SettingsSwitch from "./SettingsSwitch.svelte";
  import NativeTimeInput from "../components/ui/NativeTimeInput.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import SettingGroup from "../components/ui/SettingGroup.svelte";
  import SettingRow from "../components/ui/SettingRow.svelte";
  import PiExtensionsSection from "./PiExtensionsSection.svelte";
  import { session, navigateSettings, notifySettingsChanged, NAVIGATE_SETTINGS_EVENT } from "../stores/session.svelte";
  import {
    desktopPluginSettingsFrameUrl,
    installDesktopContractPluginFromDirectory,
    invokeDesktopContractPluginAction,
    loadDesktopContractPluginDetail,
    loadDesktopContractPlugins,
    loadDesktopCorePluginDetail,
    loadDesktopCorePlugins,
    performDesktopContractPluginLifecycle,
    saveDesktopContractPluginSettings,
    saveDesktopCorePluginSettings,
    setDesktopContractPluginEnabled,
    setDesktopCorePluginEnabled,
    type DesktopContractPluginDetail,
    type DesktopContractPluginItem,
    type DesktopCorePluginDetail,
    type DesktopCorePluginId,
    type DesktopCorePluginItem,
    type DesktopPluginCategory,
    type DesktopPluginTriggerRunRecord
  } from "../api";
  import SettingsField from "../components/ui/SettingsField.svelte";
  import AlertDialog from "../components/ui/AlertDialog.svelte";

  type PluginGroupKey = "core" | DesktopPluginCategory;

  const PLUGIN_GROUP_ORDER: readonly PluginGroupKey[] = [
    "core",
    "trigger",
    "agent",
    "publishing",
    "observability",
    "integration",
    "general"
  ];

  type ManagedPlugin = {
    id: string;
    name: string;
    version: string;
    description: string;
    sourceKind: string;
    enabled: boolean;
    status: "active" | "disabled" | "error" | "incompatible";
    hasSettings: boolean;
    iconUri?: string;
    management: "core" | "contract";
    category: PluginGroupKey;
  };

  type CoreDraft = DesktopCorePluginDetail["values"];

  let corePlugins = $state<DesktopCorePluginItem[]>([]);
  let contractPlugins = $state<DesktopContractPluginItem[]>([]);
  let selectedPluginId = $state<string | null>(null);
  let coreDetail = $state<DesktopCorePluginDetail | null>(null);
  let contractDetail = $state<DesktopContractPluginDetail | null>(null);
  let coreDraft = $state<CoreDraft | null>(null);
  let loadingList = $state(false);
  let loadingDetail = $state(false);
  let listMessage = $state("");
  let listMessageTone = $state<"error" | "success">("error");
  let importingPlugin = $state(false);
  let showManualImport = $state(false);
  let manualImportPath = $state("");
  let pendingImportPath = $state<string | null>(null);
  let pendingLifecycle = $state<{
    action: "uninstall" | "clear-cache" | "delete-config" | "delete-data";
    title: string;
    description: string;
    confirmLabel: string;
  } | null>(null);
  let detailMessage = $state("");
  let formValues = $state<Record<string, unknown>>({});
  let secretReplacements = $state<Record<string, string>>({});
  let secretClears = $state<Set<string>>(new Set());
  let savingDetail = $state(false);
  let refreshingRuns = $state(false);
  let customFrame = $state<HTMLIFrameElement | null>(null);
  let customFrameReady = $state(false);
  let customFrameHeight = $state(320);
  let pluginTheme = $state<"light" | "dark">("light");
  let pluginThemeFamily = $state("");
  let loadedEndpoint = $state("");

  let isChinese = $derived(session.locale === "zh-CN");
  let localeKey = $derived<"zh" | "en">(isChinese ? "zh" : "en");
  let copy = $derived(isChinese ? {
    installed: "已安装插件",
    installedDescription: "内置功能随 Molibot 提供；外置插件从独立插件目录加载。",
    importFromDirectory: "从本地目录导入",
    importing: "导入中…",
    importPathPlaceholder: "输入包含 package.json 的本地插件目录路径",
    importConfirmAction: "导入",
    importCancel: "取消",
    importTrustWarning: "确认从该本地目录导入插件？插件将在独立子进程中运行，并按其 manifest 声明申请宿主能力（如 MCP 调用、提交看板任务）。请仅导入可信代码。",
    imported: (name: string) => `已导入插件「${name}」，可在下方启用并配置。`,
    importedUpdated: (name: string) => `已更新插件「${name}」（旧版本已自动备份）。`,
    importedVerified: (name: string) => `已校验并登记插件「${name}」。`,
    importFailed: "导入插件失败",
    empty: "暂无可用插件",
    loadFailed: "部分插件加载失败",
    back: "返回插件列表",
    loading: "加载插件中…",
    settings: "设置",
    details: "详情",
    builtIn: "内置",
    external: "外置目录",
    enabled: "已启用",
    disabled: "已禁用",
    memoryName: "记忆后端",
    memoryDescription: "管理记忆存储、反思时间与通知。",
    dailyName: "每日素材 / 每日回顾",
    dailyDescription: "从授权会话提取每日素材并写入指定项目。",
    configuration: "插件配置",
    isolatedConfiguration: "外置插件配置独立存储，不写入全局设置。",
    memoryBackend: "记忆后端",
    embeddingTitle: "记忆向量",
    embeddingLexical: "尚未选定向量模型，使用关键词检索。",
    embeddingCurrent: (model: string, provider: string) => `已配置 ${model}（${provider}）`,
    embeddingManage: "管理向量模型",
    idleExtractionMinutes: "静默提取延迟",
    idleExtractionHint: "会话暂停多少分钟后后台提取记忆（默认 1.5 分钟，且早于渠道自动压缩）",
    idleExtractionUnit: "分钟",
    reflectionSettings: "记忆反思",
    reflectionTime: "每日反思时间",
    reflectionModel: "反思模型",
    reflectionModelHint: "用于每日反思和静默记忆提取。",
    followReflectionModel: "跟随压缩专用模型或文本模型",
    reflectionNotifications: "反思完成后通知",
    dailyTime: "每日执行时间",
    project: "写入项目",
    noProject: "暂不选择项目",
    outputDirectory: "输出目录",
    promptPath: "提示词文件",
    scanBudget: "扫描 Token 预算",
    scanModel: "扫描模型",
    followDefaultModel: "跟随默认模型",
    notifications: "执行完成后通知",
    save: "保存设置",
    saving: "保存中…",
    saved: "插件设置已保存",
    noConfiguration: "该插件无需额外配置。",
    storageLifecycle: "存储与生命周期",
    clearCache: "清空缓存",
    clearCacheDescription: "删除可重新生成的缓存文件。",
    clear: "清空",
    deleteConfig: "删除配置",
    deleteConfigDescription: "删除插件的独立配置。",
    deleteData: "删除业务数据",
    deleteDataDescription: "删除插件持久化的数据文件。",
    remove: "删除",
    uninstall: "卸载插件",
    uninstallDescription: "移除插件代码，默认保留配置与数据。",
    uninstallAction: "卸载",
    clearSecret: "清除",
    configuredSecret: "已配置密钥（输入新值替换）",
    executionHistory: "执行记录",
    executionHistoryDescription: "记录该触发器的每次定时轮询、手动同步与测试拉取（保留最近 20 条）。",
    refreshRuns: "刷新",
    refreshingRuns: "刷新中…",
    noRuns: "暂无执行记录。启用插件后将按计划自动轮询，也可在上方手动测试或同步。",
    scheduleActive: (cron: string) => `定时轮询已启用（${cron}）`,
    scheduleInactive: "定时轮询未启用（启用插件后自动注册）",
    runSources: { schedule: "定时", manual: "手动", test: "测试" } as Record<"schedule" | "manual" | "test", string>,
    runStatuses: { ok: "成功", skipped: "跳过", error: "失败" } as Record<"ok" | "skipped" | "error", string>,
    runSummary: (run: DesktopPluginTriggerRunRecord) => {
      const parts: string[] = [];
      if (run.scanned !== undefined) parts.push(`扫描 ${run.scanned}`);
      if (run.matched !== undefined) parts.push(`命中 ${run.matched}`);
      if (run.created !== undefined) parts.push(`新建 ${run.created}`);
      if (run.newCount !== undefined && run.created === undefined) parts.push(`新增 ${run.newCount}`);
      if (run.skippedExisting !== undefined) parts.push(`跳过 ${run.skippedExisting}`);
      if (run.reason) parts.push(run.reason);
      return parts.join(" · ") || "执行完成";
    },
    categories: {
      core: { title: "核心能力", description: "随 Molibot 运行时内置的基础能力。" },
      trigger: { title: "任务触发器", description: "定时或按事件拉取外部内容，自动创建计划看板任务。" },
      agent: { title: "Agent 与执行", description: "扩展外部子代理或执行环境。" },
      publishing: { title: "发布与分发", description: "将生成的内容导出或发布到外部平台。" },
      observability: { title: "调试与观测", description: "查看调用链、耗时、Token 与诊断报告。" },
      integration: { title: "集成与工具", description: "连接第三方服务或补充通用工具能力。" },
      general: { title: "其他插件", description: "未指定分类或通用类型的已安装插件。" }
    } as Record<PluginGroupKey, { title: string; description: string }>
  } : {
    installed: "Installed Plugins",
    installedDescription: "Built-ins ship with Molibot; external plugins load from isolated plugin directories.",
    importFromDirectory: "Import from folder",
    importing: "Importing…",
    importPathPlaceholder: "Path to a local plugin directory containing package.json",
    importConfirmAction: "Import",
    importCancel: "Cancel",
    importTrustWarning: "Import this plugin from the local directory? Plugin code runs in a worker process with the capabilities declared in its manifest. Only import code you trust.",
    imported: (name: string) => `Imported "${name}". Enable and configure it below.`,
    importedUpdated: (name: string) => `Updated "${name}" (previous copy backed up).`,
    importedVerified: (name: string) => `Verified and registered "${name}".`,
    importFailed: "Failed to import plugin",
    empty: "No plugins available",
    loadFailed: "Some plugins failed to load",
    back: "Back to plugins",
    loading: "Loading plugins…",
    settings: "Configure",
    details: "Details",
    builtIn: "Built in",
    external: "External directory",
    enabled: "Enabled",
    disabled: "Disabled",
    memoryName: "Memory Backend",
    memoryDescription: "Manage memory storage, reflection time, and notifications.",
    dailyName: "Daily Materials / Review",
    dailyDescription: "Extract daily material from authorized conversations into a project.",
    configuration: "Plugin Configuration",
    isolatedConfiguration: "External plugin configuration is isolated from global settings.",
    memoryBackend: "Memory backend",
    embeddingTitle: "Memory embeddings",
    embeddingLexical: "No embedding model selected. Using keyword search.",
    embeddingCurrent: (model: string, provider: string) => `Configured model · ${model} (${provider})`,
    embeddingManage: "Manage Embedding Models",
    idleExtractionMinutes: "Idle extraction delay",
    idleExtractionHint: "Minutes of inactivity before background memory extraction runs (default 1.5 min, ahead of channel auto-compaction)",
    idleExtractionUnit: "min",
    reflectionSettings: "Memory reflection",
    reflectionTime: "Daily reflection time",
    reflectionModel: "Reflection model",
    reflectionModelHint: "Used for daily reflection and idle memory extraction.",
    followReflectionModel: "Follow compaction or text model",
    reflectionNotifications: "Notify after reflection",
    dailyTime: "Daily run time",
    project: "Destination project",
    noProject: "No project selected",
    outputDirectory: "Output directory",
    promptPath: "Prompt file",
    scanBudget: "Scan token budget",
    scanModel: "Scan model",
    followDefaultModel: "Follow default model",
    notifications: "Notify after completion",
    save: "Save Settings",
    saving: "Saving…",
    saved: "Plugin settings saved",
    noConfiguration: "This plugin does not require additional configuration.",
    storageLifecycle: "Storage & Lifecycle",
    clearCache: "Clear Cache",
    clearCacheDescription: "Delete cache files that can be regenerated.",
    clear: "Clear",
    deleteConfig: "Delete Configuration",
    deleteConfigDescription: "Delete the plugin's isolated configuration.",
    deleteData: "Delete Domain Data",
    deleteDataDescription: "Delete the plugin's persisted data files.",
    remove: "Delete",
    uninstall: "Uninstall Plugin",
    uninstallDescription: "Remove plugin code while retaining configuration and data.",
    uninstallAction: "Uninstall",
    clearSecret: "Clear",
    configuredSecret: "Secret configured (type to replace)",
    executionHistory: "Execution History",
    executionHistoryDescription: "Records recent scheduled polls, manual syncs, and test runs (latest 20).",
    refreshRuns: "Refresh",
    refreshingRuns: "Refreshing…",
    noRuns: "No execution records yet. Enable the plugin for scheduled polling, or run a test/sync above.",
    scheduleActive: (cron: string) => `Scheduled polling active (${cron})`,
    scheduleInactive: "Scheduled polling inactive (enable the plugin to register)",
    runSources: { schedule: "Scheduled", manual: "Manual", test: "Test" } as Record<"schedule" | "manual" | "test", string>,
    runStatuses: { ok: "OK", skipped: "Skipped", error: "Failed" } as Record<"ok" | "skipped" | "error", string>,
    runSummary: (run: DesktopPluginTriggerRunRecord) => {
      const parts: string[] = [];
      if (run.scanned !== undefined) parts.push(`scanned ${run.scanned}`);
      if (run.matched !== undefined) parts.push(`matched ${run.matched}`);
      if (run.created !== undefined) parts.push(`created ${run.created}`);
      if (run.newCount !== undefined && run.created === undefined) parts.push(`new ${run.newCount}`);
      if (run.skippedExisting !== undefined) parts.push(`skipped ${run.skippedExisting}`);
      if (run.reason) parts.push(run.reason);
      return parts.join(" · ") || "Completed";
    },
    categories: {
      core: { title: "Core", description: "Built-in capabilities shipped directly with Molibot." },
      trigger: { title: "Task Triggers", description: "Poll or receive external items and turn them into Kanban tasks." },
      agent: { title: "Agents & Execution", description: "External subagents and execution runtimes." },
      publishing: { title: "Publishing", description: "Export or publish generated outputs to external destinations." },
      observability: { title: "Observability", description: "Inspect call traces, timing, tokens, and diagnostic reports." },
      integration: { title: "Integrations", description: "Connect third-party services and utility capabilities." },
      general: { title: "General", description: "General-purpose or uncategorized installed plugins." }
    } as Record<PluginGroupKey, { title: string; description: string }>
  });

  let managedPlugins = $derived<ManagedPlugin[]>([
    ...corePlugins.map((plugin) => ({
      id: plugin.id,
      name: plugin.id === "memory" ? copy.memoryName : copy.dailyName,
      version: plugin.version,
      description: plugin.id === "memory" ? copy.memoryDescription : copy.dailyDescription,
      sourceKind: copy.builtIn,
      enabled: plugin.enabled,
      status: plugin.enabled ? "active" as const : "disabled" as const,
      hasSettings: true,
      management: "core" as const,
      category: "core" as const
    })),
    ...contractPlugins.map((plugin) => ({
      id: plugin.id,
      name: plugin.name,
      version: plugin.version,
      description: plugin.description,
      sourceKind: plugin.source.kind === "directory" ? copy.external : plugin.source.kind === "builtin" ? copy.builtIn : plugin.source.kind,
      enabled: plugin.enabled,
      status: plugin.status,
      hasSettings: plugin.hasSettings,
      iconUri: plugin.iconUri,
      management: "contract" as const,
      category: (plugin.category ?? "general") as PluginGroupKey
    }))
  ]);
  let groupedPlugins = $derived(
    PLUGIN_GROUP_ORDER
      .map((key) => ({
        key,
        meta: copy.categories[key],
        items: managedPlugins.filter((plugin) => plugin.category === key)
      }))
      .filter((group) => group.items.length > 0)
  );
  let selectedPlugin = $derived(managedPlugins.find((plugin) => plugin.id === selectedPluginId) ?? null);

  function isCorePluginId(value: string): value is DesktopCorePluginId {
    return value === "memory" || value === "daily-materials";
  }

  function pluginIconSource(iconUri: string | undefined): string {
    if (!iconUri) return "";
    return iconUri.startsWith("/") ? `${session.endpoint}${iconUri}` : iconUri;
  }

  function submitDirectoryImport(directoryPath: string): void {
    const trimmed = directoryPath.trim();
    if (!session.endpoint || !trimmed || importingPlugin) return;
    pendingImportPath = trimmed;
  }

  async function confirmDirectoryImport(): Promise<void> {
    const trimmed = pendingImportPath;
    pendingImportPath = null;
    if (!session.endpoint || !trimmed || importingPlugin) return;
    importingPlugin = true;
    listMessage = "";
    try {
      const result = await installDesktopContractPluginFromDirectory(session.endpoint, trimmed);
      showManualImport = false;
      manualImportPath = "";
      await refreshPluginList();
      listMessageTone = "success";
      listMessage = result.alreadyInstalled
        ? copy.importedVerified(result.name)
        : result.replaced
          ? copy.importedUpdated(result.name)
          : copy.imported(result.name);
      notifySettingsChanged();
    } catch (error) {
      listMessageTone = "error";
      listMessage = `${copy.importFailed}: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      importingPlugin = false;
    }
  }

  async function importPluginFromDirectory(): Promise<void> {
    if (!session.endpoint || importingPlugin) return;
    try {
      const picked = await invoke<string | null>("pick_project_directory");
      if (!picked) return;
      await submitDirectoryImport(picked);
    } catch {
      // Outside the Tauri runtime (e.g. browser dev preview), fall back to manual path input.
      showManualImport = true;
    }
  }

  async function refreshPluginList(): Promise<void> {
    if (!session.endpoint || loadingList) return;
    loadingList = true;
    listMessage = "";
    listMessageTone = "error";
    const [coreResult, contractResult] = await Promise.allSettled([
      loadDesktopCorePlugins(session.endpoint),
      loadDesktopContractPlugins(session.endpoint)
    ]);
    if (coreResult.status === "fulfilled") corePlugins = coreResult.value;
    if (contractResult.status === "fulfilled") contractPlugins = contractResult.value;
    const failures = [coreResult, contractResult].filter((result) => result.status === "rejected") as PromiseRejectedResult[];
    if (failures.length > 0) {
      listMessage = `${copy.loadFailed}: ${failures.map((failure) => failure.reason instanceof Error ? failure.reason.message : String(failure.reason)).join(" · ")}`;
    }
    loadingList = false;
  }

  async function openPluginDetail(pluginId: string): Promise<void> {
    if (!session.endpoint) return;
    selectedPluginId = pluginId;
    loadingDetail = true;
    detailMessage = "";
    coreDetail = null;
    contractDetail = null;
    coreDraft = null;
    customFrameReady = false;
    try {
      if (isCorePluginId(pluginId)) {
        const detail = await loadDesktopCorePluginDetail(session.endpoint, pluginId);
        coreDraft = structuredClone(detail.values);
        coreDetail = detail;
      } else {
        contractDetail = await loadDesktopContractPluginDetail(session.endpoint, pluginId);
        formValues = { ...(contractDetail?.settingsValues ?? {}) };
        secretReplacements = {};
        secretClears = new Set();
      }
    } catch (error) {
      detailMessage = error instanceof Error ? error.message : String(error);
    } finally {
      loadingDetail = false;
    }
  }

  function formatRunDuration(ms: number): string {
    if (!Number.isFinite(ms) || ms < 0) return "0ms";
    if (ms < 1000) return `${Math.round(ms)}ms`;
    return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  }

  function formatRunTime(iso: string): string {
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return iso;
    }
  }

  async function refreshContractDetailSilently(pluginId: string): Promise<void> {
    if (!session.endpoint) return;
    try {
      const latest = await loadDesktopContractPluginDetail(session.endpoint, pluginId);
      if (latest && contractDetail?.item.id === pluginId) {
        contractDetail = latest;
        formValues = { ...(latest.settingsValues ?? {}) };
      }
    } catch {
      // Keep current detail on transient refresh failure.
    }
  }

  async function refreshTriggerRuns(): Promise<void> {
    if (!session.endpoint || !contractDetail?.item.trigger || refreshingRuns) return;
    const pluginId = contractDetail.item.id;
    refreshingRuns = true;
    try {
      await refreshContractDetailSilently(pluginId);
    } finally {
      refreshingRuns = false;
    }
  }

  function backToList(): void {
    selectedPluginId = null;
    coreDetail = null;
    contractDetail = null;
    coreDraft = null;
    detailMessage = "";
    void refreshPluginList();
  }

  async function togglePlugin(plugin: ManagedPlugin, enabled: boolean): Promise<void> {
    if (!session.endpoint) return;
    detailMessage = "";
    try {
      if (plugin.management === "core" && isCorePluginId(plugin.id)) {
        const persisted = await setDesktopCorePluginEnabled(session.endpoint, plugin.id, enabled);
        corePlugins = corePlugins.map((item) => item.id === plugin.id ? { ...item, enabled: persisted } : item);
        if (coreDraft && selectedPluginId === plugin.id) coreDraft = { ...coreDraft, enabled: persisted };
      } else {
        await setDesktopContractPluginEnabled(session.endpoint, plugin.id, enabled);
        contractPlugins = contractPlugins.map((item) => item.id === plugin.id ? { ...item, enabled, status: enabled ? "active" : "disabled" } : item);
        if (contractDetail?.item.id === plugin.id) {
          contractDetail = { ...contractDetail, item: { ...contractDetail.item, enabled, status: enabled ? "active" : "disabled" } };
          if (contractDetail.item.trigger) void refreshTriggerRuns();
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (selectedPluginId === null) {
        listMessageTone = "error";
        listMessage = message;
      }
      else detailMessage = message;
    }
  }

  async function saveCoreSettings(): Promise<void> {
    if (!session.endpoint || !selectedPluginId || !isCorePluginId(selectedPluginId) || !coreDraft || savingDetail) return;
    savingDetail = true;
    detailMessage = "";
    try {
      const { reflectionNotificationTarget, ...values } = coreDraft;
      // The displayed default can be an automatic fallback. Only pin a target when edited.
      await saveDesktopCorePluginSettings(session.endpoint, selectedPluginId, {
        ...values,
        ...(reflectionNotificationTarget !== coreDetail?.values.reflectionNotificationTarget ? { reflectionNotificationTarget } : {})
      });
      await openPluginDetail(selectedPluginId);
      detailMessage = copy.saved;
      notifySettingsChanged();
      await refreshPluginList();
    } catch (error) {
      detailMessage = error instanceof Error ? error.message : String(error);
    } finally {
      savingDetail = false;
    }
  }

  async function saveContractSettings(): Promise<void> {
    if (!session.endpoint || !contractDetail || savingDetail) return;
    savingDetail = true;
    detailMessage = "";
    try {
      const patch: { values?: Record<string, unknown>; secrets?: { replace?: Record<string, string>; clear?: string[] } } = { values: formValues };
      if (Object.keys(secretReplacements).length > 0 || secretClears.size > 0) patch.secrets = { replace: secretReplacements, clear: Array.from(secretClears) };
      await saveDesktopContractPluginSettings(session.endpoint, contractDetail.item.id, patch);
      await openPluginDetail(contractDetail.item.id);
      detailMessage = copy.saved;
    } catch (error) {
      detailMessage = error instanceof Error ? error.message : String(error);
    } finally {
      savingDetail = false;
    }
  }

  function handleLifecycleAction(action: "uninstall" | "clear-cache" | "delete-config" | "delete-data"): void {
    if (!session.endpoint || !contractDetail) return;
    const meta = action === "clear-cache"
      ? { title: copy.clearCache, description: copy.clearCacheDescription, confirmLabel: copy.clear }
      : action === "delete-config"
        ? { title: copy.deleteConfig, description: copy.deleteConfigDescription, confirmLabel: copy.remove }
        : action === "delete-data"
          ? { title: copy.deleteData, description: copy.deleteDataDescription, confirmLabel: copy.remove }
          : { title: copy.uninstall, description: copy.uninstallDescription, confirmLabel: copy.uninstallAction };
    pendingLifecycle = { action, ...meta };
  }

  async function confirmLifecycleAction(): Promise<void> {
    const target = pendingLifecycle;
    pendingLifecycle = null;
    const pluginId = contractDetail?.item.id;
    if (!session.endpoint || !pluginId || !target) return;
    detailMessage = "";
    try {
      await performDesktopContractPluginLifecycle(session.endpoint, pluginId, target.action);
      if (target.action === "uninstall") backToList();
      else await openPluginDetail(pluginId);
    } catch (error) {
      detailMessage = error instanceof Error ? error.message : String(error);
    }
  }

  function postToCustomPlugin(message: HostToPluginMessage): void {
    customFrame?.contentWindow?.postMessage(message, "*");
  }

  function readPluginTheme(): "light" | "dark" {
    return document.documentElement.dataset.resolvedAppearance === "dark" ? "dark" : "light";
  }

  function readPluginThemeTokens(): Record<string, string> {
    const styles = getComputedStyle(document.documentElement);
    return {
      background: styles.getPropertyValue("--card-bg").trim(),
      surface: styles.getPropertyValue("--surface-secondary").trim(),
      foreground: styles.getPropertyValue("--label-primary").trim(),
      muted: styles.getPropertyValue("--label-secondary").trim(),
      border: styles.getPropertyValue("--separator").trim(),
      accent: styles.getPropertyValue("--accent").trim(),
      accentHover: styles.getPropertyValue("--accent-hover").trim(),
      onAccent: styles.getPropertyValue("--on-accent").trim(),
      danger: styles.getPropertyValue("--danger").trim(),
      warning: styles.getPropertyValue("--warning").trim(),
      success: (styles.getPropertyValue("--success") || styles.getPropertyValue("--online")).trim()
    };
  }

  function postCustomPluginBootstrap(): void {
    if (!contractDetail) return;
    postToCustomPlugin({ type: "molibot:host:bootstrap", version: 1, pluginId: contractDetail.item.id, pluginVersion: contractDetail.item.version, locale: isChinese ? "zh-CN" : "en-US", theme: pluginTheme, themeTokens: readPluginThemeTokens(), enabled: contractDetail.item.enabled });
  }

  async function handleCustomPluginMessage(event: MessageEvent): Promise<void> {
    if (!customFrame?.contentWindow || event.source !== customFrame.contentWindow || !contractDetail || !session.endpoint) return;
    const message = parsePluginToHostMessage(event.data);
    if (!message) return;
    const replyError = (error: unknown) => postToCustomPlugin({ type: "molibot:host:error", correlationId: message.correlationId, error: error instanceof Error ? error.message : String(error) });
    try {
      if (message.type === "molibot:plugin:ready") customFrameReady = true;
      else if (message.type === "molibot:plugin:resize") customFrameHeight = message.height;
      else if (message.type === "molibot:plugin:get_settings") postToCustomPlugin({ type: "molibot:host:settings_data", correlationId: message.correlationId, values: $state.snapshot(contractDetail.settingsValues ?? {}) });
      else if (message.type === "molibot:plugin:get_secrets_presence") postToCustomPlugin({ type: "molibot:host:secrets_presence", correlationId: message.correlationId, presence: $state.snapshot(contractDetail.secretsPresence ?? {}) });
      else if (message.type === "molibot:plugin:save_settings") {
        const pluginId = contractDetail.item.id;
        await saveDesktopContractPluginSettings(session.endpoint, pluginId, { values: message.values });
        await refreshContractDetailSilently(pluginId);
        postToCustomPlugin({ type: "molibot:host:saved", correlationId: message.correlationId });
      } else if (message.type === "molibot:plugin:save_secrets") {
        const pluginId = contractDetail.item.id;
        await saveDesktopContractPluginSettings(session.endpoint, pluginId, { secrets: { replace: message.replace, clear: message.clear } });
        await refreshContractDetailSilently(pluginId);
        postToCustomPlugin({ type: "molibot:host:saved", correlationId: message.correlationId });
      } else if (message.type === "molibot:plugin:invoke_action") {
        const shouldRefreshRuns = Boolean(contractDetail.item.trigger);
        try {
          const result = await invokeDesktopContractPluginAction(session.endpoint, contractDetail.item.id, message.action, message.input);
          postToCustomPlugin({ type: "molibot:host:action_result", correlationId: message.correlationId, result });
        } finally {
          if (shouldRefreshRuns) void refreshTriggerRuns();
        }
      }
    } catch (error) {
      replyError(error);
    }
  }

  onMount(() => {
    window.addEventListener("message", handleCustomPluginMessage);
    const handleNavigate = (event: Event) => {
      const custom = event as CustomEvent<{ pluginId?: string }>;
      if (custom.detail?.pluginId) {
        void openPluginDetail(custom.detail.pluginId);
      }
    };
    window.addEventListener(NAVIGATE_SETTINGS_EVENT, handleNavigate);
    pluginTheme = readPluginTheme();
    pluginThemeFamily = document.documentElement.dataset.themeFamily ?? "";
    const themeObserver = new MutationObserver(() => {
      pluginTheme = readPluginTheme();
      pluginThemeFamily = document.documentElement.dataset.themeFamily ?? "";
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-resolved-appearance", "data-theme-family"] });
    return () => {
      window.removeEventListener("message", handleCustomPluginMessage);
      window.removeEventListener(NAVIGATE_SETTINGS_EVENT, handleNavigate);
      themeObserver.disconnect();
    };
  });

  $effect(() => {
    const endpoint = session.serviceReady ? session.endpoint : "";
    if (!endpoint) {
      loadedEndpoint = "";
      return;
    }
    if (endpoint === loadedEndpoint) return;
    loadedEndpoint = endpoint;
    void refreshPluginList();
  });

  $effect(() => {
    const locale = session.locale;
    const enabled = contractDetail?.item.enabled;
    const theme = pluginTheme;
    const themeFamily = pluginThemeFamily;
    if (customFrameReady && contractDetail && locale && enabled !== undefined && theme && themeFamily !== undefined) postCustomPluginBootstrap();
  });
</script>

{#snippet notificationTargetRow(targets: DesktopCorePluginDetail["notificationTargets"], value: string)}
  <SettingRow
    title={session.text.memoryReflectionNotificationTarget}
    description={targets.length ? session.text.memoryReflectionNotificationTargetHint : session.text.memoryReflectionNotificationTargetEmpty}
  >
    {#if targets.length}
      <SelectControl
        {value}
        options={targets}
        ariaLabel={session.text.memoryReflectionNotificationTarget}
        onChange={(reflectionNotificationTarget) => {
          if (coreDraft) coreDraft = { ...coreDraft, reflectionNotificationTarget };
        }}
      />
    {:else}
      <button class="secondary-button" type="button" onclick={() => navigateSettings("channels")}>{session.text.channels}</button>
    {/if}
  </SettingRow>
{/snippet}

<div class="plugin-settings-page">
  {#if selectedPluginId === null}
    <div class="plugin-detail-toolbar">
      <span class="plugin-detail-message" aria-live="polite">{#if listMessage && listMessageTone === "success"}{listMessage}{/if}</span>
      <button class="secondary-button plugin-import-button" type="button" disabled={importingPlugin || !session.endpoint} onclick={importPluginFromDirectory}>
        <FolderPlus size={14} aria-hidden="true" />{importingPlugin ? copy.importing : copy.importFromDirectory}
      </button>
    </div>
    {#if showManualImport}
      <div class="plugin-manual-import">
        <input
          type="text"
          bind:value={manualImportPath}
          placeholder={copy.importPathPlaceholder}
          autocomplete="off"
          spellcheck="false"
          disabled={importingPlugin}
          onkeydown={(event) => { if (event.key === "Enter") void submitDirectoryImport(manualImportPath); }}
        />
        <button class="primary-button" type="button" disabled={importingPlugin || !manualImportPath.trim()} onclick={() => submitDirectoryImport(manualImportPath)}>{importingPlugin ? copy.importing : copy.importConfirmAction}</button>
        <button class="secondary-button" type="button" disabled={importingPlugin} onclick={() => { showManualImport = false; manualImportPath = ""; }}>{copy.importCancel}</button>
      </div>
    {/if}
    {#if listMessage && listMessageTone === "error"}<p class="plugin-page-message error" aria-live="polite">{listMessage}</p>{/if}
    {#if loadingList && managedPlugins.length === 0}
      <SettingGroup title={copy.installed} description={copy.installedDescription} contentClass="plugin-catalog-card">
        <p class="plugin-empty-state">{copy.loading}</p>
      </SettingGroup>
    {:else if managedPlugins.length === 0}
      <SettingGroup title={copy.installed} description={copy.installedDescription} contentClass="plugin-catalog-card">
        <p class="plugin-empty-state">{copy.empty}</p>
      </SettingGroup>
    {:else}
      {#each groupedPlugins as group (group.key)}
        <SettingGroup title={group.meta.title} description={group.meta.description} contentClass="plugin-catalog-card">
          {#each group.items as plugin (plugin.id)}
            <div class="plugin-catalog-row">
              <button class="plugin-identity-button" type="button" onclick={() => openPluginDetail(plugin.id)}>
                <span class="plugin-icon" aria-hidden="true">{#if plugin.iconUri}<img src={pluginIconSource(plugin.iconUri)} alt="" width="24" height="24" />{:else}{plugin.name.charAt(0).toUpperCase()}{/if}</span>
                <span class="plugin-copy"><span class="plugin-title-line"><strong>{plugin.name}</strong><small>{plugin.version === "built-in" ? plugin.sourceKind : `v${plugin.version} · ${plugin.sourceKind}`}</small></span><span class="plugin-description" title={plugin.description}>{plugin.description}</span></span>
              </button>
              <span class="plugin-row-actions"><SettingsSwitch checked={plugin.enabled} ariaLabel={plugin.name} onCheckedChange={(enabled) => togglePlugin(plugin, enabled)} /><button class="secondary-button" type="button" onclick={() => openPluginDetail(plugin.id)}>{plugin.hasSettings ? copy.settings : copy.details}</button></span>
            </div>
          {/each}
        </SettingGroup>
      {/each}
    {/if}
    <PiExtensionsSection endpoint={session.serviceReady ? session.endpoint ?? "" : ""} locale={session.locale} />
  {:else}
    <div class="plugin-detail-toolbar"><button class="tertiary-button" type="button" onclick={backToList}><ArrowLeft size={14} aria-hidden="true" />{copy.back}</button>{#if detailMessage}<span class="plugin-detail-message" aria-live="polite">{detailMessage}</span>{/if}</div>

    {#if loadingDetail}
      <div class="settings-card"><p class="plugin-empty-state">{copy.loading}</p></div>
    {:else if selectedPlugin}
      <SettingGroup contentClass="plugin-summary-card">
        <div class="plugin-summary">
          <span class="plugin-icon large" aria-hidden="true">{#if selectedPlugin.iconUri}<img src={pluginIconSource(selectedPlugin.iconUri)} alt="" width="40" height="40" />{:else}{selectedPlugin.name.charAt(0).toUpperCase()}{/if}</span>
          <span class="plugin-copy"><span class="plugin-title-line"><strong>{selectedPlugin.name}</strong><small>{selectedPlugin.version === "built-in" ? selectedPlugin.sourceKind : `v${selectedPlugin.version} · ${selectedPlugin.sourceKind}`}</small></span><span class="plugin-description" title={selectedPlugin.description}>{selectedPlugin.description}</span></span>
          <span class="plugin-summary-toggle"><small>{selectedPlugin.enabled ? copy.enabled : copy.disabled}</small><SettingsSwitch checked={selectedPlugin.enabled} ariaLabel={selectedPlugin.name} onCheckedChange={(enabled) => togglePlugin(selectedPlugin, enabled)} /></span>
        </div>
      </SettingGroup>

      {#if coreDetail?.id === "memory" && coreDraft && "backend" in coreDraft}
        {@const embedding = coreDetail.embedding}
        <SettingGroup title={copy.configuration}>
          <SettingRow title={copy.memoryBackend}><SelectControl value={coreDraft.backend} ariaLabel={copy.memoryBackend} options={coreDetail.backends} onChange={(backend) => coreDraft = { ...coreDraft!, backend }} /></SettingRow>
          <SettingRow
            title={copy.embeddingTitle}
            description={embedding
              ? copy.embeddingCurrent(embedding.model, embedding.providerName)
              : copy.embeddingLexical}
          >
            <button class="secondary-button" type="button" onclick={() => navigateSettings("embeddingModels")}>{copy.embeddingManage}</button>
          </SettingRow>
          <SettingRow title={copy.idleExtractionMinutes} description={copy.idleExtractionHint} stacked>
            <div class="idle-delay-inline">
              <div class="bento-preset-row" role="group" aria-label={copy.idleExtractionMinutes}>
                {#each [1, 1.5, 2, 3, 5] as preset (preset)}
                  <button
                    type="button"
                    class="bento-preset-chip"
                    class:active={coreDraft.idleExtractionMinutes === preset}
                    aria-pressed={coreDraft.idleExtractionMinutes === preset}
                    onclick={() => { if (coreDraft && "backend" in coreDraft) coreDraft = { ...coreDraft, idleExtractionMinutes: preset }; }}
                  >{preset} {copy.idleExtractionUnit}</button>
                {/each}
              </div>
              <div class="bento-unit-input bento-unit-input--compact">
                <input
                  type="number"
                  min="0.5"
                  max="120"
                  step="0.5"
                  value={coreDraft.idleExtractionMinutes}
                  aria-label={copy.idleExtractionMinutes}
                  oninput={(event) => {
                    const parsed = Number((event.currentTarget as HTMLInputElement).value);
                    if (!Number.isFinite(parsed) || parsed < 0.5) return;
                    if (coreDraft && "backend" in coreDraft) {
                      coreDraft = { ...coreDraft, idleExtractionMinutes: Math.min(120, Math.round(parsed * 10) / 10) };
                    }
                  }}
                  onblur={(event) => {
                    if (!coreDraft || !("backend" in coreDraft)) return;
                    const parsed = Number((event.currentTarget as HTMLInputElement).value);
                    const normalized = Number.isFinite(parsed)
                      ? Math.min(120, Math.max(0.5, Math.round(parsed * 10) / 10))
                      : 1.5;
                    coreDraft = { ...coreDraft, idleExtractionMinutes: normalized };
                    (event.currentTarget as HTMLInputElement).value = String(normalized);
                  }}
                />
                <span>{copy.idleExtractionUnit}</span>
              </div>
            </div>
          </SettingRow>
        </SettingGroup>
        <SettingGroup title={copy.reflectionSettings}>
          <SettingRow title={copy.reflectionTime}><NativeTimeInput bind:value={coreDraft.reflectionTime} ariaLabel={copy.reflectionTime} /></SettingRow>
          <SettingRow title={copy.reflectionModel} description={copy.reflectionModelHint}>
            <SelectControl
              value={coreDraft.reflectionModelKey}
              ariaLabel={copy.reflectionModel}
              options={[{ value: "", label: copy.followReflectionModel }, ...coreDetail.models]}
              onChange={(reflectionModelKey) => coreDraft = { ...coreDraft!, reflectionModelKey }}
            />
          </SettingRow>
          <SettingRow title={copy.reflectionNotifications}><SettingsSwitch checked={coreDraft.reflectionNotifications} ariaLabel={copy.reflectionNotifications} onCheckedChange={(reflectionNotifications) => coreDraft = { ...coreDraft!, reflectionNotifications }} /></SettingRow>
          {@render notificationTargetRow(coreDetail.notificationTargets, coreDraft.reflectionNotificationTarget)}
        </SettingGroup>
      {:else if coreDetail?.id === "daily-materials" && coreDraft && "projectId" in coreDraft}
        <SettingGroup title={copy.configuration}>
          <SettingRow title={copy.dailyTime}><NativeTimeInput bind:value={coreDraft.time} ariaLabel={copy.dailyTime} /></SettingRow>
          <SettingRow title={copy.project}><SelectControl value={coreDraft.projectId} ariaLabel={copy.project} options={[{ value: "", label: copy.noProject }, ...coreDetail.projects]} onChange={(projectId) => coreDraft = { ...coreDraft!, projectId }} /></SettingRow>
          <SettingRow title={copy.outputDirectory}><input value={coreDraft.dir} autocomplete="off" spellcheck="false" aria-label={copy.outputDirectory} oninput={(event) => coreDraft = { ...coreDraft!, dir: event.currentTarget.value }} /></SettingRow>
          <SettingRow title={copy.promptPath}><input value={coreDraft.promptPath} autocomplete="off" spellcheck="false" aria-label={copy.promptPath} oninput={(event) => coreDraft = { ...coreDraft!, promptPath: event.currentTarget.value }} /></SettingRow>
          <SettingRow title={copy.scanBudget}><input type="number" min="8000" max="900000" step="1000" autocomplete="off" aria-label={copy.scanBudget} value={coreDraft.scanTokenBudget} oninput={(event) => coreDraft = { ...coreDraft!, scanTokenBudget: Number(event.currentTarget.value) }} /></SettingRow>
          <SettingRow title={copy.scanModel}><SelectControl value={coreDraft.scanModelKey} ariaLabel={copy.scanModel} options={[{ value: "", label: copy.followDefaultModel }, ...coreDetail.models]} onChange={(scanModelKey) => coreDraft = { ...coreDraft!, scanModelKey }} /></SettingRow>
          <SettingRow title={copy.notifications}><SettingsSwitch checked={coreDraft.notifications} ariaLabel={copy.notifications} onCheckedChange={(notifications) => coreDraft = { ...coreDraft!, notifications }} /></SettingRow>
          {@render notificationTargetRow(coreDetail.notificationTargets, coreDraft.reflectionNotificationTarget)}
        </SettingGroup>
      {:else if contractDetail?.manifest?.settings?.mode === "schema"}
        <SettingGroup title={copy.configuration} description={copy.isolatedConfiguration} contentClass="plugin-schema-form">
          {#if contractDetail.presentation && contractDetail.presentation.length > 0}
            {#each contractDetail.presentation as field (field.key)}
              {@const labelText = field.label[localeKey] || field.label.zh}
              {@const descText = field.description ? (field.description[localeKey] || field.description.zh) : ""}
              {@const isConfigured = Boolean(contractDetail.secretsPresence?.[field.key]?.present)}
              <SettingsField label={labelText} wide>{#if descText}<small>{descText}</small>{/if}
                {#if field.secret}
                  <span class="plugin-secret-control"><input type="password" autocomplete="new-password" spellcheck="false" placeholder={isConfigured ? copy.configuredSecret : (field.placeholder || "")} value={secretReplacements[field.key] ?? ""} oninput={(event) => { const value = event.currentTarget.value; secretReplacements = { ...secretReplacements, [field.key]: value }; if (value) { const next = new Set(secretClears); next.delete(field.key); secretClears = next; } }} />{#if isConfigured}<button class="secondary-button danger-action" type="button" onclick={() => { const next = new Set(secretClears); next.add(field.key); secretClears = next; secretReplacements = { ...secretReplacements, [field.key]: "" }; }}>{copy.clearSecret}</button>{/if}</span>
                {:else}<input autocomplete="off" aria-label={labelText} placeholder={field.placeholder || ""} value={String(formValues[field.key] ?? "")} oninput={(event) => formValues = { ...formValues, [field.key]: event.currentTarget.value }} />{/if}
              </SettingsField>
            {/each}
          {:else if contractDetail.schema?.properties}
            {#each Object.entries(contractDetail.schema.properties as Record<string, any>) as [propKey, propDef] (propKey)}
              {#if propDef.type === "boolean"}<SettingRow title={propDef.title || propKey} description={propDef.description || ""}><SettingsSwitch checked={Boolean(formValues[propKey])} ariaLabel={propDef.title || propKey} onCheckedChange={(value) => formValues = { ...formValues, [propKey]: value }} /></SettingRow>
              {:else}<SettingsField label={propDef.title || propKey} wide>{#if propDef.description}<small>{propDef.description}</small>{/if}<input type={propDef.type === "number" ? "number" : "text"} autocomplete="off" value={String(formValues[propKey] ?? "")} oninput={(event) => formValues = { ...formValues, [propKey]: propDef.type === "number" ? Number(event.currentTarget.value) : event.currentTarget.value }} /></SettingsField>{/if}
            {/each}
          {/if}
        </SettingGroup>
      {:else if contractDetail?.manifest?.settings?.mode === "custom"}
        <SettingGroup contentClass="plugin-custom-card"><iframe bind:this={customFrame} src={desktopPluginSettingsFrameUrl(contractDetail.item.id, contractDetail.manifest.settings.ui.entry)} title={`${contractDetail.item.name} ${copy.settings}`} sandbox="allow-scripts" class="plugin-custom-frame" style:height={`${customFrameHeight}px`}></iframe></SettingGroup>
      {:else if contractDetail}
        <SettingGroup><p class="plugin-empty-state">{copy.noConfiguration}</p></SettingGroup>
      {/if}

      {#if contractDetail?.item.trigger}
        {@const runs = contractDetail.triggerRuns ?? []}
        {@const schedule = contractDetail.triggerSchedule}
        <SettingGroup title={copy.executionHistory} description={copy.executionHistoryDescription} contentClass="plugin-trigger-history-card">
          <button slot="action" class="tertiary-button" type="button" disabled={refreshingRuns} onclick={refreshTriggerRuns}>
            {refreshingRuns ? copy.refreshingRuns : copy.refreshRuns}
          </button>
          <div class="plugin-trigger-schedule">
            <span class={`plugin-trigger-dot ${schedule?.enabled ? "active" : ""}`} aria-hidden="true"></span>
            <span>{schedule?.enabled && schedule.schedule ? copy.scheduleActive(schedule.schedule) : copy.scheduleInactive}</span>
          </div>
          {#if runs.length === 0}
            <p class="plugin-empty-state">{copy.noRuns}</p>
          {:else}
            <div class="plugin-trigger-run-list">
              {#each runs as run (run.id)}
                <div class="plugin-trigger-run-row">
                  <div class="plugin-trigger-run-head">
                    <span class={`plugin-trigger-badge status-${run.status}`}>{copy.runStatuses[run.status]}</span>
                    <span class="plugin-trigger-badge source">{copy.runSources[run.source]}</span>
                    <span class="plugin-trigger-run-time">{formatRunTime(run.startedAt)}</span>
                    <span class="plugin-trigger-run-duration">{formatRunDuration(run.durationMs)}</span>
                  </div>
                  {#if run.error}
                    <p class="plugin-trigger-run-error">{run.error}</p>
                  {:else}
                    <p class="plugin-trigger-run-summary">{copy.runSummary(run)}</p>
                  {/if}
                </div>
              {/each}
            </div>
          {/if}
        </SettingGroup>
      {/if}

      {#if contractDetail}
        <SettingGroup title={copy.storageLifecycle}>
          <SettingRow title={copy.clearCache} description={copy.clearCacheDescription}><button class="secondary-button" type="button" onclick={() => handleLifecycleAction("clear-cache")}>{copy.clear}</button></SettingRow>
          {#if contractDetail.retainedState.hasConfig}<SettingRow title={copy.deleteConfig} description={copy.deleteConfigDescription}><button class="secondary-button danger-action" type="button" onclick={() => handleLifecycleAction("delete-config")}>{copy.remove}</button></SettingRow>{/if}
          {#if contractDetail.retainedState.hasData}<SettingRow title={copy.deleteData} description={copy.deleteDataDescription}><button class="secondary-button danger-action" type="button" onclick={() => handleLifecycleAction("delete-data")}>{copy.remove}</button></SettingRow>{/if}
          <SettingRow title={copy.uninstall} description={copy.uninstallDescription}><button class="secondary-button danger-action" type="button" onclick={() => handleLifecycleAction("uninstall")}>{copy.uninstallAction}</button></SettingRow>
        </SettingGroup>
      {/if}

      {#if coreDetail || contractDetail?.manifest?.settings?.mode === "schema"}
        <div class="settings-footbar"><span class="settings-footbar-label" aria-live="polite">{detailMessage}</span><div class="settings-footbar-actions"><button class="primary-button" type="button" disabled={savingDetail} onclick={coreDetail ? saveCoreSettings : saveContractSettings}>{savingDetail ? copy.saving : copy.save}</button></div></div>
      {/if}
    {/if}
  {/if}
</div>

{#if pendingImportPath}
  <AlertDialog
    open={Boolean(pendingImportPath)}
    busy={importingPlugin}
    contentClass="modal-card"
    labelledBy="plugin-import-title"
    describedBy="plugin-import-desc"
    onOpenChange={(open) => { if (!open) pendingImportPath = null; }}
  >
    <header class="modal-head"><strong id="plugin-import-title">{copy.importFromDirectory}</strong></header>
    <div class="modal-body">
      <p id="plugin-import-desc">{copy.importTrustWarning}</p>
      <p class="plugin-import-path">{pendingImportPath}</p>
    </div>
    <footer class="provider-modal-foot">
      <button class="secondary-button" type="button" disabled={importingPlugin} onclick={() => (pendingImportPath = null)}>{copy.importCancel}</button>
      <button class="primary-button" type="button" disabled={importingPlugin} onclick={() => void confirmDirectoryImport()}>{importingPlugin ? copy.importing : copy.importConfirmAction}</button>
    </footer>
  </AlertDialog>
{/if}

{#if pendingLifecycle}
  <AlertDialog
    open={Boolean(pendingLifecycle)}
    contentClass="modal-card"
    labelledBy="plugin-lifecycle-title"
    describedBy="plugin-lifecycle-desc"
    onOpenChange={(open) => { if (!open) pendingLifecycle = null; }}
  >
    <header class="modal-head"><strong id="plugin-lifecycle-title">{pendingLifecycle.title}</strong></header>
    <div class="modal-body"><p id="plugin-lifecycle-desc">{pendingLifecycle.description}</p></div>
    <footer class="provider-modal-foot">
      <button class="secondary-button" type="button" onclick={() => (pendingLifecycle = null)}>{copy.importCancel}</button>
      <button class={pendingLifecycle.action === "clear-cache" ? "primary-button" : "primary-button danger-action"} type="button" onclick={() => void confirmLifecycleAction()}>{pendingLifecycle.confirmLabel}</button>
    </footer>
  </AlertDialog>
{/if}


<style>
  .plugin-import-path {
    margin: 10px 0 0;
    color: var(--label-secondary);
    font-size: var(--fs-meta);
    line-height: var(--lh-meta);
    overflow-wrap: anywhere;
  }
</style>
