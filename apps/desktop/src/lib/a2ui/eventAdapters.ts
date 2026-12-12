import type {
  A2uiComponentNode,
  A2uiSurface
} from "@molibot/shared/a2ui/types";
import type { Translation } from "../i18n";
import type { EventPrompt } from "../chat/eventPrompt";
import { eventKindEyebrow } from "../chat/eventPrompt";
import { summarizeHeadline } from "./homeAdapters";

/**
 * A scheduled trigger is not something the owner typed, so it never renders as
 * a chat bubble: the envelope becomes a compact card that says what fired, and
 * the instruction stays readable underneath.
 */
export function eventTriggerToA2uiSurface(input: {
  prompt: EventPrompt;
  copy: Translation;
  testId?: string;
}): A2uiSurface {
  const { prompt, copy, testId } = input;
  const instruction = prompt.text.replace(/\s+/g, " ").trim();
  const headline = summarizeHeadline(instruction);

  const components: Record<string, A2uiComponentNode> = {};
  const children: string[] = [];
  if (headline.preview) {
    components.detail = { type: "text", content: headline.preview, variant: "muted" };
    children.push("detail");
  }
  components.root = { type: "stack", direction: "vertical", gap: "sm", children };

  return {
    version: "a2ui/1.0",
    surfaceId: `event:${prompt.filename || "trigger"}${prompt.schedule ? `:${prompt.schedule}` : ""}`,
    eyebrow: eventKindEyebrow(prompt.kind, copy),
    title: headline.title || instruction || copy.homeEventTriggered,
    variant: "briefing",
    tone: "accent",
    compact: true,
    ...(testId ? { testId } : {}),
    root: "root",
    components
  };
}
