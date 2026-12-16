import type { ComputerUseScreenshot } from "./activityTracker.js";

/**
 * Extracts the last image content block from a tool result.
 *
 * Computer Use engines return MCP content as text plus base64 image blocks
 * (DSH screenshot inspection, LCU screenshots). The screenshot is kept in
 * memory by the activity tracker and served by the local desktop API; it is
 * never embedded in persisted conversation activities.
 */
export function extractComputerUseScreenshot(result: unknown): ComputerUseScreenshot | undefined {
  if (!result || typeof result !== "object") return undefined;
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return undefined;
  for (let index = content.length - 1; index >= 0; index -= 1) {
    const block = content[index] as { type?: unknown; data?: unknown; mimeType?: unknown };
    if (block?.type !== "image" || typeof block.data !== "string" || typeof block.mimeType !== "string") continue;
    if (!block.mimeType.startsWith("image/")) continue;
    const data = stripDataUrl(block.data, block.mimeType);
    if (!data) continue;
    return { mimeType: block.mimeType, data };
  }
  return undefined;
}

function stripDataUrl(data: string, mimeType: string): string {
  const prefix = `data:${mimeType};base64,`;
  return data.startsWith(prefix) ? data.slice(prefix.length) : data;
}
