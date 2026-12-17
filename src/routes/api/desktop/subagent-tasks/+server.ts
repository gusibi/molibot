import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { listDesktopSubagentTasks } from "$lib/server/app/desktopSubagentTasks";

export const GET: RequestHandler = async ({ url }) => {
  const sessionId = url.searchParams.get("sessionId")?.trim() || undefined;
  const agentId = url.searchParams.get("agentId")?.trim() || undefined;
  const projectId = url.searchParams.get("projectId")?.trim() || undefined;
  const roomId = url.searchParams.get("roomId")?.trim() || undefined;
  const rawLimit = Number(url.searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(rawLimit) ? rawLimit : 50;
  return json(
    listDesktopSubagentTasks({ sessionId, agentId, projectId, roomId, limit }),
    { headers: { "Cache-Control": "no-store" } }
  );
};
