import type { MiniAppResultCard } from "../miniappCard.js";
import type { A2uiFileListItem, A2uiSurface } from "./types.js";

/**
 * Adapts a Mini App shortcut card into a standard A2UI surface so all turn
 * cards share one component registry and rendering pipeline.
 */
export function miniAppCardToA2uiSurface(
  card: MiniAppResultCard,
  index = 0
): A2uiSurface {
  const key = card.link ? `miniapp:${card.link}` : `miniapp:${card.title}:${index}`;
  return {
    version: "a2ui/1.0",
    surfaceId: key,
    root: "root",
    components: {
      root: {
        type: "miniapp_card",
        ...(card.icon ? { icon: card.icon } : {}),
        title: card.title,
        ...(card.subtitle ? { subtitle: card.subtitle } : {}),
        fields: card.fields.map((field) => ({ label: field.label, value: field.value })),
        ...(card.link ? { link: card.link } : {})
      }
    }
  };
}

/**
 * Adapts completed-turn output files into a standard A2UI surface.
 */
export function turnFilesToA2uiSurface(files: A2uiFileListItem[]): A2uiSurface | null {
  if (files.length === 0) return null;
  return {
    version: "a2ui/1.0",
    surfaceId: "turn:files",
    root: "root",
    components: {
      root: {
        type: "file_list",
        files
      }
    }
  };
}
