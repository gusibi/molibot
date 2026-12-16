import type { RequestHandler } from "@sveltejs/kit";
import { computerUseActivityTracker } from "$lib/server/agent/computerUse/index.js";

export const GET: RequestHandler = ({ url }) => {
  const key = url.searchParams.get("key")?.trim();
  if (!key || key.length > 200) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const screenshot = computerUseActivityTracker.getScreenshot(key);
  if (!screenshot) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const bytes = Buffer.from(screenshot.data, "base64");
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": screenshot.mimeType,
      "Cache-Control": "no-store",
      "Content-Length": String(bytes.byteLength)
    }
  });
};
