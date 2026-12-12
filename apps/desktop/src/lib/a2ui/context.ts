import type { A2uiSurfaceAction } from "@molibot/shared/a2ui/types";
import type { Translation } from "../i18n";
import type { TurnFileItem } from "../chat/turnFiles";

export interface A2uiRenderContext {
  copy: Translation;
  onOpenMiniAppLink?: ((link: string) => void) | null;
  onOpenTurnFiles?: ((files: TurnFileItem[], selectedKey?: string) => void) | null;
  onAction?: ((action: A2uiSurfaceAction) => void) | null;
  onPreviewImage?: ((items: Array<{ src: string; alt?: string }>, index?: number) => void) | null;
  onDownloadAudio?: (() => void) | null;
  /** Original TurnFileItem lookup by key so adapted file_list nodes preserve full file metadata. */
  turnFilesByKey?: ReadonlyMap<string, TurnFileItem>;
}
