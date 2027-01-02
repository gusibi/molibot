import { loadDesktopComputerUse, runDesktopComputerUseAction } from "../api";
import type {
  ComputerUseConsentMode,
  ComputerUsePermissionId,
  ComputerUseProviderId,
  DesktopComputerUseAction,
  DesktopComputerUseSummary
} from "@molibot/desktop-contract";
import { notifySettingsChanged, session } from "./session.svelte";

export const computerUseStore = $state({
  summary: null as DesktopComputerUseSummary | null,
  loading: false,
  checkingUpdates: false,
  endpoint: "",
  /** Independent per-provider busy state so installing/upgrading one engine never blocks the other. */
  busyByProvider: { lcu: "", "dsh-cua": "", "cua-driver": "" } as Record<ComputerUseProviderId, DesktopComputerUseAction | "">,
  openingPermission: "" as ComputerUsePermissionId | "",
  actionMessage: "",
  globalError: "",
  errorByProvider: { lcu: "", "dsh-cua": "", "cua-driver": "" } as Record<ComputerUseProviderId, string>,
  agentPromptByProvider: { lcu: "", "dsh-cua": "", "cua-driver": "" } as Record<ComputerUseProviderId, string>,
  doctorOutputByProvider: { lcu: "", "dsh-cua": "", "cua-driver": "" } as Record<ComputerUseProviderId, string>
});

let loadGeneration = 0;

export async function loadComputerUse(endpoint: string, options: { checkUpdates?: boolean } = {}): Promise<void> {
  const generation = ++loadGeneration;
  const endpointChanged = computerUseStore.endpoint !== endpoint;
  computerUseStore.endpoint = endpoint;
  if (endpointChanged) {
    computerUseStore.summary = null;
    computerUseStore.actionMessage = "";
    computerUseStore.globalError = "";
    computerUseStore.errorByProvider = { lcu: "", "dsh-cua": "", "cua-driver": "" };
    computerUseStore.agentPromptByProvider = { lcu: "", "dsh-cua": "", "cua-driver": "" };
    computerUseStore.doctorOutputByProvider = { lcu: "", "dsh-cua": "", "cua-driver": "" };
  }
  if (options.checkUpdates) {
    computerUseStore.checkingUpdates = true;
  } else {
    computerUseStore.loading = true;
  }
  try {
    const summary = await loadDesktopComputerUse(endpoint, options);
    if (generation !== loadGeneration) return;
    computerUseStore.summary = summary;
  } catch (cause) {
    if (generation !== loadGeneration) return;
    computerUseStore.globalError = cause instanceof Error ? cause.message : String(cause);
  } finally {
    if (generation === loadGeneration) {
      computerUseStore.loading = false;
      computerUseStore.checkingUpdates = false;
    }
  }
}

export async function executeComputerUseAction(
  action: DesktopComputerUseAction,
  options: {
    providerId?: ComputerUseProviderId;
    consentMode?: ComputerUseConsentMode;
    permission?: ComputerUsePermissionId;
  } = {}
): Promise<boolean> {
  const endpoint = session.endpoint;
  if (!endpoint) return false;
  const providerId = options.providerId;
  if (providerId) {
    if (computerUseStore.busyByProvider[providerId]) return false;
    computerUseStore.busyByProvider[providerId] = action;
    computerUseStore.errorByProvider[providerId] = "";
    computerUseStore.agentPromptByProvider[providerId] = "";
    if (action === "doctor") {
      computerUseStore.doctorOutputByProvider[providerId] = "";
    }
  } else if (action === "open-permission" && options.permission) {
    if (computerUseStore.openingPermission) return false;
    computerUseStore.openingPermission = options.permission;
    computerUseStore.globalError = "";
  }
  computerUseStore.actionMessage = "";

  try {
    const response = await runDesktopComputerUseAction(endpoint, {
      action,
      providerId,
      consentMode: options.consentMode,
      permission: options.permission
    });
    if (response.summary) {
      computerUseStore.summary = response.summary;
    }
    if (providerId && response.doctorOutput) {
      computerUseStore.doctorOutputByProvider[providerId] = response.doctorOutput;
    }
    if (!response.ok) {
      const message = response.error || "Operation failed.";
      if (providerId) {
        computerUseStore.errorByProvider[providerId] = message;
        computerUseStore.agentPromptByProvider[providerId] = response.agentPrompt ?? "";
      } else {
        computerUseStore.globalError = message;
      }
      return false;
    }
    if (providerId && response.agentPrompt) {
      computerUseStore.agentPromptByProvider[providerId] = response.agentPrompt;
    }
    if (response.message) {
      computerUseStore.actionMessage = response.message;
    }
    if (["install", "upgrade", "configure-mcp", "reconnect", "enable", "disable", "remove-mcp", "set-consent"].includes(action)) {
      notifySettingsChanged();
    }
    return true;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    if (providerId) {
      computerUseStore.errorByProvider[providerId] = message;
    } else {
      computerUseStore.globalError = message;
    }
    return false;
  } finally {
    if (providerId) {
      computerUseStore.busyByProvider[providerId] = "";
    } else if (action === "open-permission") {
      computerUseStore.openingPermission = "";
    }
  }
}
