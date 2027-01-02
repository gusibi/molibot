import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { imageContentFromSavedAttachment } from "$lib/server/channels/shared/attachmentImageContents.js";
import { resolveWebInboundFileMeta } from "$lib/server/web/attachments.js";
import type { InboundMedia, InboundMediaAttachment } from "./executor.js";

/**
 * Stage desktop-picked files for one MOMO submission. The executor later copies
 * these bytes into whichever Agent/Project session routing chooses; the
 * staging directory is removed when the request settles.
 */
export async function stageDesktopUploads(files: File[], uploadId: string): Promise<InboundMedia> {
  const workspaceDir = mkdtempSync(path.join(tmpdir(), "molibot-momo-upload-"));
  try {
    const attachmentDir = path.join(workspaceDir, "attachments");
    mkdirSync(attachmentDir, { recursive: true });
    const attachments: InboundMediaAttachment[] = [];
    const imageContents: InboundMedia["imageContents"] = [];
    const safeId = uploadId.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 64) || "upload";

    for (const [index, file] of files.entries()) {
      const bytes = Buffer.from(await file.arrayBuffer());
      if (bytes.length === 0) continue;
      const original = file.name || `upload-${index + 1}.bin`;
      const meta = resolveWebInboundFileMeta(file);
      const safeName = original.replace(/[^a-zA-Z0-9._-]+/g, "_") || `upload-${index + 1}.bin`;
      const local = `attachments/${safeId}-${index}-${safeName}`;
      writeFileSync(path.join(workspaceDir, local), bytes);
      const attachment: InboundMediaAttachment = {
        original,
        local,
        mediaType: meta.mediaType,
        ...(meta.mimeType ? { mimeType: meta.mimeType } : {}),
        size: bytes.length,
        isImage: meta.mediaType === "image",
        isAudio: meta.mediaType === "audio",
        isVideo: meta.mediaType === "video",
        workspaceDir
      };
      attachments.push(attachment);
      const image = imageContentFromSavedAttachment(attachment, bytes);
      if (image) imageContents.push(image);
    }
    if (!attachments.length) throw new Error("Files are required");
    return { workspaceDir, attachments, imageContents, cleanupDirs: [workspaceDir] };
  } catch (error) {
    rmSync(workspaceDir, { recursive: true, force: true });
    throw error;
  }
}

export function cleanupStagedUploads(media: InboundMedia | undefined): void {
  for (const dir of media?.cleanupDirs ?? []) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup.
    }
  }
}
