import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { momLog } from "$lib/server/agent/common/log.js";
import { defaultRuntimeSettings, type RuntimeSettings } from "$lib/server/settings/index.js";
import type { createDecisionModelProvider } from "$lib/server/agent/decision/adaptiveThinking.js";
import {
  normalizeSearchText,
  searchTextCandidates,
  searchWithRouting,
  type SearchCandidateDescriptor,
  type SearchMatch
} from "./decisionSearch.js";

export interface DeferredToolEntry {
  name: string;
  label: string;
  description: string;
  keywords: string[];
  tool: AgentTool<any>;
}

const toolSearchSchema = Type.Object({
  query: Type.String({
    description: "Query to find deferred tools. Use \"select:<tool_name>\" for direct selection, or keywords to search."
  }),
  maxResults: Type.Optional(Type.Number({ description: "Maximum number of matches to return. Defaults to 5." }))
});

function normalize(input: string): string {
  return normalizeSearchText(input);
}

function describeEntry(entry: DeferredToolEntry): SearchCandidateDescriptor {
  return {
    key: entry.name,
    label: entry.name,
    description: entry.description || entry.tool.description || "",
    aliases: entry.keywords
  };
}

function searchableText(entry: DeferredToolEntry): string {
  return normalize([
    entry.name,
    entry.label,
    entry.description,
    ...entry.keywords
  ].join(" "));
}

function explainEntryScore(query: string, entry: DeferredToolEntry): {
  name: string;
  normalizedName: string;
  searchableText: string;
  score: number;
  reasons: string[];
} {
  const normalizedQuery = normalize(query);
  const normalizedName = normalize(entry.name);
  const haystack = searchableText(entry);
  const reasons: string[] = [];
  if (!normalizedQuery) {
    return { name: entry.name, normalizedName, searchableText: haystack, score: 0, reasons: ["empty_query"] };
  }
  const match = searchTextCandidates(query, [entry], describeEntry)[0];
  const score = match?.score ?? 0;
  reasons.push(...(match?.reasons ?? []));

  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  for (const term of terms) {
    if (!haystack.includes(term)) reasons.push(`miss:${term}`);
  }

  return {
    name: entry.name,
    normalizedName,
    searchableText: haystack,
    score,
    reasons
  };
}

function parseQueryTerms(query: string): { requiredTerms: string[]; optionalTerms: string[] } {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  const requiredTerms: string[] = [];
  const optionalTerms: string[] = [];
  for (const term of terms) {
    if (term.startsWith("+") && term.length > 1) requiredTerms.push(term.slice(1));
    else optionalTerms.push(term);
  }
  return { requiredTerms, optionalTerms };
}

function entryMatchesRequiredTerms(entry: DeferredToolEntry, requiredTerms: string[]): boolean {
  if (requiredTerms.length === 0) return true;
  const normalizedName = normalize(entry.name);
  return requiredTerms.every((term) => normalizedName.includes(normalize(term)));
}

function parseDirectSelections(query: string): string[] | null {
  const direct = query.match(/^select:(.+)$/i)?.[1]?.trim();
  if (!direct) return null;
  return direct
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

function buildFunctionSchema(entry: DeferredToolEntry): Record<string, unknown> {
  return {
    description: entry.tool.description ?? entry.description,
    name: entry.tool.name,
    parameters: entry.tool.parameters
  };
}

function buildFunctionsBlock(entries: DeferredToolEntry[]): string {
  return [
    "<functions>",
    ...entries.map((entry) => `<function>${JSON.stringify(buildFunctionSchema(entry))}</function>`),
    "</functions>"
  ].join("\n");
}

export function createToolSearchTool(options: {
  chatId: string;
  getDeferredTools: () => DeferredToolEntry[];
  loadDeferredTools: (toolNames: string[]) => string[];
  getSettings?: () => RuntimeSettings;
  /** Test seam; production resolves the configured decision adapter. */
  createProvider?: typeof createDecisionModelProvider;
}): AgentTool<typeof toolSearchSchema> {
  return {
    name: "toolSearch",
    label: "toolSearch",
    description: [
      "Fetches full schema definitions for deferred tools so they can be called.",
      "Deferred tools appear by name in <available-deferred-tools> messages. Until fetched, only the name is known.",
      "Use select:<tool_name> or select:<tool_a>,<tool_b> for direct selection, keywords for search, or +term to require a term in the tool name."
    ].join("\n"),
    parameters: toolSearchSchema,
    executionMode: "sequential",
    execute: async (toolCallId, params, signal) => {
      const query = String(params.query ?? "").trim();
      const normalizedQuery = normalize(query);
      const maxResults = Math.max(1, Math.min(10, Number(params.maxResults ?? 5) || 5));
      const deferredTools = options.getDeferredTools();
      const settings = options.getSettings?.() ?? defaultRuntimeSettings;
      momLog("runner", "tool_search_start", {
        chatId: options.chatId,
        toolCallId,
        query,
        normalizedQuery,
        maxResults,
        localEnabled: settings.searchRouting.tools.localEnabled,
        decisionEnabled: settings.searchRouting.tools.decisionEnabled,
        deferredToolCount: deferredTools.length,
        deferredTools: deferredTools.map((entry) => ({
          name: entry.name,
          normalizedName: normalize(entry.name),
          keywords: entry.keywords
        }))
      });

      if (!query) {
        return {
          content: [{ type: "text", text: "No tool search query provided." }],
          details: { matches: [], loaded: [] }
        };
      }

      const directSelections = parseDirectSelections(query);
      const parsedTerms = parseQueryTerms(query);
      momLog("runner", "tool_search_query_parsed", {
        chatId: options.chatId,
        toolCallId,
        query,
        normalizedQuery,
        directSelections,
        requiredTerms: parsedTerms.requiredTerms,
        optionalTerms: parsedTerms.optionalTerms
      });

      let matches: DeferredToolEntry[] = [];
      let source: "none" | "local" | "decision" | "local+decision" | "direct" = "none";
      let diagnostics: string[] = [];

      if (directSelections) {
        matches = deferredTools.filter((entry) =>
          directSelections.some((selected) => normalize(selected) === normalize(entry.name))
        );
        source = matches.length > 0 ? "direct" : "none";
        momLog("runner", "tool_search_direct_candidates", {
          chatId: options.chatId,
          toolCallId,
          query,
          directSelections,
          candidates: deferredTools.map((entry) => ({
            name: entry.name,
            normalizedName: normalize(entry.name),
            selected: directSelections.some((selected) => normalize(selected) === normalize(entry.name))
          }))
        });
      } else {
        const { requiredTerms, optionalTerms } = parsedTerms;
        const scoringQuery = optionalTerms.length > 0 ? optionalTerms.join(" ") : requiredTerms.join(" ");
        const eligible = deferredTools.filter((entry) => entryMatchesRequiredTerms(entry, requiredTerms));
        const localSearch = (searchQuery: string): SearchMatch<DeferredToolEntry>[] =>
          searchTextCandidates(searchQuery, eligible, describeEntry);

        const routed = await searchWithRouting({
          target: "tools",
          intent: scoringQuery,
          candidates: eligible,
          describe: describeEntry,
          localSearch,
          maxResults,
          settings,
          signal,
          createProvider: options.createProvider,
          localWinnerMinScore: 70
        });
        matches = routed.matches.map((match) => match.item);
        source = routed.source;
        diagnostics = routed.diagnostics;

        if (settings.searchRouting.tools.localEnabled) {
          const scoredByName = new Map(routed.localMatches.map((match) => [match.item.name, match.score]));
          momLog("runner", "tool_search_candidates", {
            chatId: options.chatId,
            toolCallId,
            query,
            scoringQuery,
            requiredTerms,
            candidates: eligible.map((entry) => {
              const explanation = explainEntryScore(scoringQuery, entry);
              return {
                name: entry.name,
                requiredMatch: true,
                score: scoredByName.get(entry.name) ?? 0,
                normalizedName: explanation.normalizedName,
                searchableText: explanation.searchableText,
                reasons: explanation.reasons
              };
            })
          });
        }
        if (routed.decision.attempted) {
          momLog("runner", "tool_search_decision_result", {
            chatId: options.chatId,
            toolCallId,
            query,
            decisionModelId: routed.decision.modelId,
            matched: Boolean(routed.decision.match),
            match: routed.decision.match ? routed.decision.match.item.name : null,
            diagnostics: routed.decision.diagnostics
          });
        }
      }

      const unmatched = directSelections?.filter((selected) =>
        !matches.some((entry) => normalize(selected) === normalize(entry.name))
      ) ?? [];
      const selectionWarning = unmatched.length > 0
        ? `Unmatched direct selections: ${unmatched.join(", ")}\nselect: accepts exact tool names only. Search keywords in a separate query without select:.\nAvailable deferred tools: ${deferredTools.map((entry) => entry.name).join(", ") || "(none)"}`
        : "";

      const loaded = options.loadDeferredTools(matches.map((entry) => entry.name));
      momLog("runner", "tool_search_end", {
        chatId: options.chatId,
        toolCallId,
        query,
        source,
        matchedCount: matches.length,
        matches: matches.map((entry) => entry.name),
        loaded,
        diagnostics
      });

      const diagnosticsSuffix = diagnostics.length > 0
        ? `\nDiagnostics:\n${diagnostics.map((row) => `- ${row}`).join("\n")}`
        : "";

      if (matches.length === 0) {
        return {
          content: [{
            type: "text",
            text: selectionWarning
              || `No deferred tool matched: ${query}\nAvailable deferred tools: ${deferredTools.map((entry) => entry.name).join(", ") || "(none)"}${diagnosticsSuffix}`
          }],
          details: { matches: [], loaded: [], unmatched, source, diagnostics }
        };
      }

      const lines = [
        ...(selectionWarning ? [selectionWarning] : []),
        loaded.length > 0
          ? `Loaded deferred tools: ${loaded.join(", ")}`
          : "Matching deferred tools were already loaded.",
        "The matched tools' complete JSONSchema definitions are below. After this result, call the loaded tool directly if it is needed.",
        "",
        buildFunctionsBlock(matches),
        ...(diagnostics.length > 0 ? ["", "Diagnostics:", ...diagnostics.map((row) => `- ${row}`)] : [])
      ];

      return {
        content: [{ type: "text", text: lines.join("\n") }],
        addedToolNames: loaded,
        details: {
          matches: matches.map((entry) => ({
            name: entry.name,
            description: entry.description,
            keywords: entry.keywords,
            schema: buildFunctionSchema(entry)
          })),
          loaded,
          unmatched,
          source,
          diagnostics
        }
      };
    }
  };
}
