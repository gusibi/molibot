import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { getRuntime } from "$lib/server/app/runtime";
import { getProjectStore } from "$lib/server/projects/store";
import { SqliteTraceStore } from "$lib/server/agent/hooks/traceStore.js";
import {
  buildDesktopTraceSummary,
  resolveDesktopTraceWindow,
  sanitizeDesktopTraceQuery
} from "$lib/server/app/desktopTrace";
import type { DesktopTraceResponse } from "$lib/shared/desktop";

export const GET: RequestHandler = async ({ url }) => {
  const runtime = getRuntime();
  const timeZone = runtime.getSettings().timezone;
  const query = sanitizeDesktopTraceQuery({
    range: url.searchParams.get("range"),
    factType: url.searchParams.get("factType"),
    botId: url.searchParams.get("botId"),
    channel: url.searchParams.get("channel"),
    chatId: url.searchParams.get("chatId"),
    sessionId: url.searchParams.get("sessionId"),
    runId: url.searchParams.get("runId"),
    agentId: url.searchParams.get("agentId"),
    modelId: url.searchParams.get("modelId"),
    page: url.searchParams.get("page"),
    pageSize: url.searchParams.get("pageSize")
  });

  const store = new SqliteTraceStore();
  try {
    const settings = runtime.getSettings();
    const window = resolveDesktopTraceWindow(query.range, timeZone);
    const facts = store.listAnalyticsFacts(window.startDate, window.endDate, timeZone);
    const summary = buildDesktopTraceSummary(timeZone, query, facts, {
      settings,
      getConversationProjectId: (sessionId) => runtime.sessions.getConversationProjectId(sessionId)
    });
    const agentNames = new Map(settings.agents.map(agent => [agent.id, agent.name]));
    const projectNames = new Map(getProjectStore().list().map(project => [project.id, project.name]));
    for (const row of [...summary.rankings.agents, ...summary.options.agents]) {
      if (row.id.startsWith("project:")) {
        const projectId = row.id.slice("project:".length);
        row.label = projectNames.get(projectId) ?? projectId;
      } else {
        row.label = agentNames.get(row.id) ?? row.id;
      }
    }
    const payload: DesktopTraceResponse = { ok: true, summary };
    return json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  } finally {
    store.close();
  }
};
