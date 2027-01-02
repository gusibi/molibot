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
  latestSaveInput = input;
  if (saveChain) return saveChain;
  saveChain = (async () => {
    superMomoLiveReplyStore.error = "";
    while (latestSaveInput) {
      const next = latestSaveInput;
      latestSaveInput = null;
      superMomoLiveReplyStore.saving = true;
      superMomoLiveReplyStore.saved = false;
      try {
        applySettings(await saveSuperMomoLiveReplySettings(endpoint, next));
        superMomoLiveReplyStore.saved = true;
      } catch (cause) {
        superMomoLiveReplyStore.error = cause instanceof Error ? cause.message : String(cause);
      } finally {
        superMomoLiveReplyStore.saving = false;
      }
    }
    saveChain = null;
  })();
  return saveChain;
}

let saveChain: Promise<void> | null = null;
let latestSaveInput: { enabled: boolean; modelKey: string } | null = null;

function applySettings(settings: DesktopSuperMomoLiveReplySettings): void {
  superMomoLiveReplyStore.config = settings.config;
  superMomoLiveReplyStore.options = settings.options;
}
