/**
 * Drag-and-drop input for the shared composer. A drop and a paste are the same
 * operation — hand the host File objects — so both funnel into `onAddFiles`.
 */

/** The slice of `DataTransfer` the composer reads; kept structural for tests. */
export interface DragPayload {
  readonly types?: ArrayLike<string> | null;
  readonly files?: ArrayLike<File> | null;
}

/**
 * Distinguishes a file drag from dragging selected text or a link. Only file
 * drags take over the composer; everything else keeps the textarea's native
 * drop behavior.
 */
export function isFileDrag(dataTransfer: DragPayload | null | undefined): boolean {
  const types = dataTransfer?.types;
  if (!types) return false;
  for (let index = 0; index < types.length; index += 1) {
    if (types[index] === "Files") return true;
  }
  return false;
}

/**
 * The files a drop delivered. Folders arrive as zero-byte entries with no
 * readable content, so they are skipped exactly like the file picker skips
 * them (`onFilesPicked` filters `size > 0`).
 */
export function droppedFiles(dataTransfer: DragPayload | null | undefined): File[] {
  const files = dataTransfer?.files;
  if (!files) return [];
  const dropped: File[] = [];
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (file && file.size > 0) dropped.push(file);
  }
  return dropped;
}
