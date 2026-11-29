import type { DesktopConversationActivity, DesktopMiniAppResultCard } from "@molibot/desktop-contract";

interface TurnMiniAppCardMessage {
  activities?: DesktopConversationActivity[];
  steps?: Array<{ kind: string; activity?: DesktopConversationActivity }>;
}

/**
 * Collects display-only Mini App shortcut cards from a completed assistant turn.
 *
 * When a turn calls the same Mini App target more than once (e.g. re-previewing
 * after resolving local images), keep only the latest card for that link so the
 * transcript shows one up-to-date shortcut rather than a stack of duplicates.
 */
export function collectTurnMiniAppCards(message: TurnMiniAppCardMessage): DesktopMiniAppResultCard[] {
  const stepActivities = message.steps?.flatMap((step) => step.kind === "activity" && step.activity ? [step.activity] : []) ?? [];
  const activities = stepActivities.some((activity) => activity.miniAppCard) ? stepActivities : (message.activities ?? []);
  const cards = new Map<string, DesktopMiniAppResultCard>();

  for (const activity of activities) {
    if (activity.state !== "success" || !activity.miniAppCard) continue;
    const card = activity.miniAppCard;
    const dedupeKey = card.link ? `link:${card.link}` : `title:${card.title}`;
    if (cards.has(dedupeKey)) cards.delete(dedupeKey);
    cards.set(dedupeKey, card);
  }

  return [...cards.values()];
}
