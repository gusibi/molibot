import {
  loadSuperMomoLiveReplySettings,
  saveSuperMomoLiveReplySettings,
  type DesktopSuperMomoLiveReplyOption,
  type DesktopSuperMomoLiveReplySettings
} from "../api";
import type { SuperMomoLiveReplyConfig } from "@molibot/shared/superMomo";

export const superMomoLiveReplyStore = $state({
  loading: false,
  saving: false,
  loadedEndpoint: "",
  config: null as SuperMomoLiveReplyConfig | null,
  options: [] as DesktopSuperMomoLiveReplyOption[],
  error: "",
  saved: false
});

let inflight: Promise<void> | null = null;

export function loadSuperMomoLiveReply(endpoint: string): Promise<void> {
  if (inflight) return inflight;
  superMomoLiveReplyStore.loading = true;
  superMomoLiveReplyStore.error = "";
  const run = loadSuperMomoLiveReplySettings(endpoint)
    .then((settings) => {
      applySettings(settings);
      superMomoLiveReplyStore.loadedEndpoint = endpoint;
    })
    .catch((cause) => {
      superMomoLiveReplyStore.error = cause instanceof Error ? cause.message : String(cause);
    })
    .finally(() => {
      superMomoLiveReplyStore.loading = false;
      if (inflight === run) inflight = null;
    });
  inflight = run;
  return run;
}

export async function saveSuperMomoLiveReply(
  endpoint: string,
  input: { enabled: boolean; modelKey: string }
): Promise<void> {
  if (superMomoLiveReplyStore.saving) return;
  superMomoLiveReplyStore.saving = true;
  superMomoLiveReplyStore.error = "";
  superMomoLiveReplyStore.saved = false;
  try {
    applySettings(await saveSuperMomoLiveReplySettings(endpoint, input));
    superMomoLiveReplyStore.saved = true;
  } catch (cause) {
    superMomoLiveReplyStore.error = cause instanceof Error ? cause.message : String(cause);
  } finally {
    superMomoLiveReplyStore.saving = false;
  }
}

function applySettings(settings: DesktopSuperMomoLiveReplySettings): void {
  superMomoLiveReplyStore.config = settings.config;
  superMomoLiveReplyStore.options = settings.options;
}
