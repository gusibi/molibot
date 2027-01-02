import type { SuperMomoConfigView, SuperMomoRequest, SuperMomoRequestGroup, SuperMomoStateView } from "@molibot/shared/superMomo";
import type { SuperMomoAvatarPose } from "./avatarCatalog";

export function activeSuperMomoRequests(requests: SuperMomoRequest[] | undefined): SuperMomoRequest[] {
  return (requests ?? []).filter((item) =>
    item.status === "queued"
    || item.status === "running"
    || item.status === "waiting_approval"
    || item.status === "needs_clarification"
  );
}

/** Shared runtime gesture and expression state for MOMO's avatar. */
export function superMomoAvatarPose(view: SuperMomoViewState): SuperMomoAvatarPose {
  const requests = view.stateView?.requests ?? [];
  if (view.sendError) return "concern";
  if (
    requests.some((item) => item.status === "waiting_approval" || item.status === "needs_clarification")
    || (view.stateView?.clarifications ?? []).some((item) => item.status === "pending")
  ) {
    return "listen";
  }
  if (view.sending) return "think";
  if (activeSuperMomoRequests(requests).length > 0) return "work";
  if (requests[0]?.status === "failed") return "concern";
  return "idle";
}

export class SuperMomoViewState {
  stateView = $state.raw<SuperMomoStateView | null>(null);
  configView = $state.raw<SuperMomoConfigView | null>(null);
  draft = $state("");
  correction = $state<{ requestId: string; groupId: string; text: string }>();
  sending = $state(false);
  pendingSend?: { id: string; draft: string; files?: File[] };
  sendError = $state("");
  notice = $state("");
  history = $state.raw<SuperMomoRequestGroup[]>([]);
  cursor = $state<string>();
  hasMore = $state(false);
  watch = new Set<string>();
  reading?: { requestId?: string; offset: number; top: number; atEnd: boolean };
  routingDraft = $state<string[] | null>(null);
  dataResetSeq = $state(0);
  refreshSeq = $state(0);
  /** Empty shows the desktop MOMO conversation; a scope key opens one selected channel conversation. */
  selectedScopeKey = $state("");
  selectedConversationTitle = $state("");

  selectConversation(scopeKey: string, title: string): void {
    const changed = this.selectedScopeKey !== scopeKey;
    this.selectedScopeKey = scopeKey;
    this.selectedConversationTitle = title;
    if (changed) this.resetHistory();
    else this.requestRefresh();
  }

  clearConversationScope(): void {
    if (!this.selectedScopeKey) return;
    this.selectedScopeKey = "";
    this.selectedConversationTitle = "";
    this.resetHistory();
  }

  requestRefresh(): void {
    this.refreshSeq += 1;
  }

  resetHistory(): void {
    this.history = [];
    this.cursor = undefined;
    this.hasMore = false;
    this.watch.clear();
    this.reading = undefined;
    this.correction = undefined;
    this.notice = "";
  }

  requestDataReset(): void {
    this.resetHistory();
    this.dataResetSeq += 1;
  }
}
