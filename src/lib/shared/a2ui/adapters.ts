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

/**
 * Adapts a transcript/message audio attachment into a unified A2UI `audio_card`
 * surface so voice notes, TTS replies, and agent audio outputs share one card shell.
 */
export function audioAttachmentToA2uiSurface(input: {
  id: string;
  src: string;
  title?: string;
  subtitle?: string;
  duration?: string;
  badge?: string;
  transcript?: string;
  downloadable?: boolean;
  tags?: string[];
}): A2uiSurface {
  return {
    version: "a2ui/1.0",
    surfaceId: `audio:${input.id}`,
    compact: true,
    root: "root",
    components: {
      root: {
        type: "audio_card",
        src: input.src,
        ...(input.title ? { title: input.title } : {}),
        ...(input.subtitle ? { subtitle: input.subtitle } : {}),
        ...(input.duration ? { duration: input.duration } : {}),
        ...(input.badge ? { badge: input.badge } : {}),
        ...(input.transcript ? { transcript: input.transcript } : {}),
        ...(input.downloadable !== undefined ? { downloadable: input.downloadable } : {}),
        ...(input.tags?.length ? { tags: input.tags } : {})
      }
    }
  };
}
