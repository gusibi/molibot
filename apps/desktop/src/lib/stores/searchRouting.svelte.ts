import { loadDesktopSearchRouting, saveDesktopSearchRouting } from "../api";
import type { DesktopSearchRoutingConfig } from "@molibot/desktop-contract";
import { session, setError } from "./session.svelte";

/** Shared local/decision search routing settings for skills, tools, and MCP. */
export const searchRoutingStore = $state({
  draft: null as DesktopSearchRoutingConfig | null,
  pristine: "",
  loading: false,
  saving: false,
  saved: false,
  error: "",
  endpoint: ""
});

function cloneRouting(routing: DesktopSearchRoutingConfig): DesktopSearchRoutingConfig {
  return {
    ...routing,
    skills: { ...routing.skills },
    tools: { ...routing.tools },
    mcp: { ...routing.mcp },
    decisionModels: routing.decisionModels.map((model) => ({ ...model }))
  };
}

export async function loadSearchRouting(endpoint: string): Promise<void> {
  searchRoutingStore.endpoint = endpoint;
  searchRoutingStore.loading = true;
  searchRoutingStore.saved = false;
  searchRoutingStore.error = "";
  try {
    const routing = await loadDesktopSearchRouting(endpoint);
    searchRoutingStore.draft = cloneRouting(routing);
    searchRoutingStore.pristine = JSON.stringify(searchRoutingStore.draft);
  } catch (cause) {
    setError(cause);
    searchRoutingStore.error = session.error;
  } finally {
    searchRoutingStore.loading = false;
  }
}

export async function saveSearchRouting(): Promise<void> {
  const endpoint = session.endpoint;
  const draft = searchRoutingStore.draft;
  if (!endpoint || !draft || searchRoutingStore.saving) return;
  searchRoutingStore.saving = true;
  searchRoutingStore.saved = false;
  searchRoutingStore.error = "";
  session.error = "";
  try {
    const routing = await saveDesktopSearchRouting(endpoint, {
      decisionModelId: draft.decisionModelId,
      timeoutMs: draft.timeoutMs,
      minConfidence: draft.minConfidence,
      skills: { ...draft.skills },
      tools: { ...draft.tools },
      mcp: { ...draft.mcp }
    });
    searchRoutingStore.draft = cloneRouting(routing);
    searchRoutingStore.pristine = JSON.stringify(searchRoutingStore.draft);
    searchRoutingStore.saved = true;
  } catch (cause) {
    setError(cause);
    searchRoutingStore.error = session.error;
  } finally {
    searchRoutingStore.saving = false;
  }
}

export function discardSearchRouting(): void {
  if (searchRoutingStore.pristine) {
    searchRoutingStore.draft = JSON.parse(searchRoutingStore.pristine) as DesktopSearchRoutingConfig;
  }
  searchRoutingStore.saved = false;
  searchRoutingStore.error = "";
}
