// External channel (bot instance) settings — state + orchestration.
import { deleteDesktopChannel, loadDesktopBotFiles, loadDesktopChannels, saveDesktopBotFiles, saveDesktopChannel, testDesktopChannel } from "../api";
import type { DesktopChannelDisplaySettings, DesktopChannelIdleCompactionSettings, DesktopChannelSaveRequest, DesktopChannelSuperEntrySettings, DesktopChannelsSummary, DesktopExternalChannel } from "@molibot/desktop-contract";
import type { Locale } from "../i18n";
import { emptyProfileFiles } from "../settings/profileFiles";
import { session, setError } from "./session.svelte";

export const DESKTOP_CHANNELS: DesktopExternalChannel[] = ["telegram", "feishu", "qq", "weixin"];
/** Web is the app's own channel: rendered in the same settings, with a reduced form. */
export const WEB_CHANNEL: DesktopExternalChannel = "web";

export const CHANNEL_FIELD_CONFIG: Record<DesktopExternalChannel, { visible: string[]; secret: string[] }> = {
  telegram: { visible: ["streamOutput"], secret: ["token"] },
  feishu: { visible: ["appId", "streamOutput"], secret: ["appSecret", "verificationToken", "encryptKey"] },
  qq: { visible: ["appId"], secret: ["clientSecret"] },
  weixin: { visible: ["baseUrl"], secret: [] },
  web: { visible: [], secret: [] }
};

export function defaultChannelIdleCompaction(channel: string): DesktopChannelIdleCompactionSettings {
  return {
    enabled: channel === "feishu" || channel === "weixin",
    idleMinutes: 60,
    minContextTokens: 4000
  };
}

export function defaultChannelSuperEntry(): DesktopChannelSuperEntrySettings {
  return { enabled: false, allowedAgentIds: [], allowedProjectIds: [] };
}

// The editor always carries a display object (empty = follow global), while the
// wire request keeps it optional/null so absent clears every override.
export type ChannelEditor = Omit<DesktopChannelSaveRequest, "display" | "idleCompaction" | "superEntry"> & {
  display: DesktopChannelDisplaySettings;
  idleCompaction: DesktopChannelIdleCompactionSettings;
  superEntry: DesktopChannelSuperEntrySettings;
  isNew: boolean;
  files: Record<string, string>;
};
type QrModule = { toDataURL: (text: string, options?: Record<string, unknown>) => Promise<string> };

export function externalChannelLabel(channel: DesktopExternalChannel, currentLocale: Locale): string {
  if (channel === "weixin") return currentLocale === "zh-CN" ? "微信" : "WeChat";
  if (channel === "feishu") return currentLocale === "zh-CN" ? "飞书" : "Feishu";
  if (channel === "web") return "Web";
  if (channel === "qq") return "QQ";
  return "Telegram";
}

export const channelsStore = $state({
  channels: null as DesktopChannelsSummary | null,
  loading: false,
  error: "",
  endpoint: "",
  channelEdit: null as ChannelEditor | null,
  saving: false,
  editorLoading: false,
  testing: false,
  actionMessage: "",
  qrLink: "",
  qrImage: "",
  qrLoading: false,
  qrError: ""
});

let listGeneration = 0;

let qrModulePromise: Promise<QrModule> | null = null;

export async function loadChannels(endpoint: string): Promise<void> {
  const generation = ++listGeneration;
  channelsStore.error = "";
  channelsStore.endpoint = endpoint;
  channelsStore.loading = true;
  session.error = "";
  try {
    const channels = await loadDesktopChannels(endpoint);
    if (generation !== listGeneration) return;
    channelsStore.channels = channels;
  } catch (cause) {
    if (generation !== listGeneration) return;
    channelsStore.error = cause instanceof Error ? cause.message : String(cause);
    channelsStore.endpoint = "";
  } finally {
    if (generation === listGeneration) channelsStore.loading = false;
  }
}

export function beginNewChannel(channel: DesktopExternalChannel): void {
  channelsStore.channelEdit = {
    isNew: true,
    channel,
    id: `${channel}-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)}`,
    name: "",
    enabled: true,
    agentId: "default",
    permissionMode: null as "plan" | "manual" | "accept_edits" | "auto" | null,
    allowedChatIds: [],
    fields: channel === "weixin" ? { baseUrl: "https://ilinkai.weixin.qq.com" } : channel === "telegram" || channel === "feishu" ? { streamOutput: "true" } : {},    secretValues: {},
    clearSecrets: [],
    display: {} as DesktopChannelDisplaySettings,
    idleCompaction: defaultChannelIdleCompaction(channel),
    superEntry: defaultChannelSuperEntry(),
    files: emptyProfileFiles()
  };
  channelsStore.actionMessage = "";
}

export async function beginChannelEdit(channel: DesktopExternalChannel, instanceId: string): Promise<void> {
  const endpoint = session.endpoint;
  const instance = channelsStore.channels?.groups.find((group) => group.channel === channel)?.instances.find((item) => item.id === instanceId);
  if (!endpoint || !instance || channelsStore.editorLoading) return;
  channelsStore.editorLoading = true;
  try {
    channelsStore.channelEdit = {
      isNew: false,
      channel,
      previousId: instance.id,
      id: instance.id,
      name: instance.name,
      enabled: instance.enabled,
      agentId: instance.agentId,
      permissionMode: instance.permissionMode,
      allowedChatIds: [...instance.allowedChatIds],
      fields: { ...instance.fields },
      secretValues: {},
      clearSecrets: [],
      display: { ...(instance.display ?? {}) },
      idleCompaction: (() => {
        const fallback = defaultChannelIdleCompaction(channel);
        return {
          enabled: instance.idleCompaction?.enabled ?? fallback.enabled,
          idleMinutes: instance.idleCompaction?.idleMinutes ?? fallback.idleMinutes,
          minContextTokens: instance.idleCompaction?.minContextTokens ?? fallback.minContextTokens
        };
      })(),
      superEntry: {
        enabled: instance.superEntry?.enabled ?? false,
        allowedAgentIds: [...(instance.superEntry?.allowedAgentIds ?? [])],
        allowedProjectIds: [...(instance.superEntry?.allowedProjectIds ?? [])]
      },
      files: { ...emptyProfileFiles(), ...(await loadDesktopBotFiles(endpoint, channel, instance.id)) }
    };
    channelsStore.actionMessage = "";
  } catch (cause) {
    setError(cause);
  } finally {
    channelsStore.editorLoading = false;
  }
}

export function updateChannelEdit(updater: (draft: ChannelEditor) => ChannelEditor): void {
  if (channelsStore.channelEdit) channelsStore.channelEdit = updater(channelsStore.channelEdit);
}

export function toggleChannelSecretClear(key: string): void {
  updateChannelEdit((draft) => ({
    ...draft,
    clearSecrets: draft.clearSecrets?.includes(key)
      ? draft.clearSecrets.filter((item) => item !== key)
      : [...(draft.clearSecrets ?? []), key]
  }));
}

export async function saveChannelEditor(): Promise<void> {
  const endpoint = session.endpoint;
  const channelEdit = channelsStore.channelEdit;
  if (!endpoint || !channelEdit || channelsStore.saving || !channelEdit.id.trim()) return;
  channelsStore.saving = true;
  session.error = "";
  try {
    channelsStore.channels = await saveDesktopChannel(endpoint, {
      channel: channelEdit.channel,
      previousId: channelEdit.isNew ? undefined : channelEdit.previousId,
      id: channelEdit.id.trim(),
      name: channelEdit.name,
      enabled: channelEdit.enabled,
      agentId: channelEdit.agentId,
      permissionMode: channelEdit.permissionMode,
      allowedChatIds: channelEdit.allowedChatIds,
      fields: channelEdit.fields,
      secretValues: channelEdit.secretValues,
      clearSecrets: channelEdit.clearSecrets,
      display: channelEdit.display,
      idleCompaction: channelEdit.channel === "web"
        ? undefined
        : {
            enabled: Boolean(channelEdit.idleCompaction.enabled),
            idleMinutes: Math.max(5, Math.min(10080, Math.round(Number(channelEdit.idleCompaction.idleMinutes) || 60))),
            minContextTokens: Math.max(500, Math.min(200000, Math.round(Number(channelEdit.idleCompaction.minContextTokens) || 4000)))
          },
      superEntry: channelEdit.channel === "web"
        ? null
        : {
            enabled: Boolean(channelEdit.superEntry.enabled),
            allowedAgentIds: [...channelEdit.superEntry.allowedAgentIds],
            allowedProjectIds: [...channelEdit.superEntry.allowedProjectIds]
          }
    });
    await saveDesktopBotFiles(endpoint, channelEdit.channel, channelEdit.id.trim(), channelEdit.files);
    channelsStore.channelEdit = null;
    channelsStore.actionMessage = session.text.channelSaved;
  } catch (cause) {
    setError(cause);
  } finally {
    channelsStore.saving = false;
  }
}

export async function removeChannelInstance(channel: DesktopExternalChannel, instanceId: string): Promise<void> {
  const endpoint = session.endpoint;
  if (!endpoint || channelsStore.saving || !window.confirm(session.text.channelDeleteConfirm)) return;
  channelsStore.saving = true;
  try {
    channelsStore.channels = await deleteDesktopChannel(endpoint, channel, instanceId);
    if (channelsStore.channelEdit?.channel === channel && channelsStore.channelEdit.previousId === instanceId) channelsStore.channelEdit = null;
    channelsStore.actionMessage = session.text.channelDeleted;
  } catch (cause) {
    setError(cause);
  } finally {
    channelsStore.saving = false;
  }
}

export async function testChannelEditor(): Promise<void> {
  const endpoint = session.endpoint;
  const channelEdit = channelsStore.channelEdit;
  if (!endpoint || !channelEdit || channelEdit.channel !== "feishu" || channelsStore.testing) return;
  channelsStore.testing = true;
  try {
    const result = await testDesktopChannel(endpoint, {
      channel: channelEdit.channel,
      instanceId: channelEdit.previousId ?? channelEdit.id,
      fields: channelEdit.fields,
      secretValues: channelEdit.secretValues
    });
    channelsStore.actionMessage = result.ok ? `${session.text.channelTestPassed}${result.label ? ` · ${result.label}` : ""}` : `${session.text.channelTestFailed}: ${result.error ?? ""}`;
  } catch (cause) {
    channelsStore.actionMessage = `${session.text.channelTestFailed}: ${cause instanceof Error ? cause.message : String(cause)}`;
  } finally {
    channelsStore.testing = false;
  }
}

export async function generateChannelQr(): Promise<void> {
  const link = channelsStore.qrLink.replace(/\s+/g, "").trim();
  channelsStore.qrLink = link;
  channelsStore.qrImage = "";
  channelsStore.qrError = "";
  if (!link) {
    channelsStore.qrError = session.text.channelQrMissing;
    return;
  }
  channelsStore.qrLoading = true;
  try {
    qrModulePromise ??= import("qrcode") as Promise<QrModule>;
    const qr = await qrModulePromise;
    channelsStore.qrImage = await qr.toDataURL(link, { width: 320, margin: 2, errorCorrectionLevel: "M" });
  } catch (cause) {
    channelsStore.qrError = cause instanceof Error ? cause.message : String(cause);
  } finally {
    channelsStore.qrLoading = false;
  }
}

export function clearChannelQr(): void {
  channelsStore.qrLink = "";
  channelsStore.qrImage = "";
  channelsStore.qrError = "";
}
