import type { DesktopConversationActivity } from "@molibot/desktop-contract";
import {
  miniAppCardToA2uiSurface,
  renderA2uiSurfaceToMarkdown,
  turnFilesToA2uiSurface,
  type A2uiSurface
} from "@molibot/shared/a2ui/index";
import { collectTurnMiniAppCards } from "../chat/turnMiniAppCards";
import type { TurnFileItem } from "../chat/turnFiles";

export interface TurnA2uiMessageLike {
  activities?: DesktopConversationActivity[];
  steps?: Array<{ kind: string; activity?: DesktopConversationActivity }>;
}

/**
 * Collects explicit `render_ui` A2UI surfaces from a completed or in-progress
 * assistant turn, deduplicating by `surfaceId` (keeping the latest emission).
 */
export function collectExplicitA2uiSurfaces(message: TurnA2uiMessageLike): A2uiSurface[] {
  const stepActivities =
    message.steps?.flatMap((step) => (step.kind === "activity" && step.activity ? [step.activity] : [])) ?? [];
  const activities = stepActivities.some((activity) => activity.a2uiSurface)
    ? stepActivities
    : (message.activities ?? []);

  const surfaces = new Map<string, A2uiSurface>();
  for (const activity of activities) {
    if (activity.state !== "success" || !activity.a2uiSurface) continue;
    const surface = activity.a2uiSurface;
    if (surfaces.has(surface.surfaceId)) surfaces.delete(surface.surfaceId);
    surfaces.set(surface.surfaceId, surface);
  }
  return [...surfaces.values()];
}

/**
 * Unifies all turn-level structured UI cards into one ordered A2UI surface list:
 * 1. Explicit `render_ui` surfaces emitted by the agent
 * 2. Completed-turn output files adapted to `file_list`
 * 3. Mini App shortcut cards adapted to `miniapp_card`
 */
export function collectTurnA2uiSurfaces(
  message: TurnA2uiMessageLike,
  options: {
    nonMediaTurnFiles?: TurnFileItem[];
    includeTurnFiles?: boolean;
  } = {}
): A2uiSurface[] {
  const result: A2uiSurface[] = [...collectExplicitA2uiSurfaces(message)];

  if (options.includeTurnFiles && options.nonMediaTurnFiles?.length) {
    const fileSurface = turnFilesToA2uiSurface(
      options.nonMediaTurnFiles.map((file) => ({
        key: file.key,
        path: file.path,
        name: file.name,
        action: file.action,
        source: file.source,
        ...(file.fileId ? { fileId: file.fileId } : {})
      }))
    );
    if (fileSurface) result.push(fileSurface);
  }

  const miniAppCards = collectTurnMiniAppCards(message);
  for (let index = 0; index < miniAppCards.length; index++) {
    result.push(miniAppCardToA2uiSurface(miniAppCards[index], index));
  }

  return result;
}

/**
 * Formats the clipboard copy text for a transcript message, combining the
 * prose Markdown with Markdown renderings of any A2UI surfaces (charts,
 * tables, metrics, timelines, callouts, Mini App cards) attached to the turn.
 */
export function formatTurnCopyText(
  message: TurnA2uiMessageLike & { role?: string; content?: string }
): string {
  const prose = String(message.content ?? "").trim();
  if (message.role && message.role !== "assistant") return prose;

  const surfaces = collectTurnA2uiSurfaces(message, { includeTurnFiles: false });
  const surfaceMarkdown = surfaces
    .map((surface) => renderA2uiSurfaceToMarkdown(surface))
    .filter(Boolean);

  if (surfaceMarkdown.length === 0) return prose;
  return [prose, ...surfaceMarkdown].filter(Boolean).join("\n\n");
}
