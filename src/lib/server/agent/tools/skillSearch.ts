import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { loadSkillsFromWorkspace, modelDiscoverableSkills, searchSkillsLocally, type LoadedSkill } from "$lib/server/agent/skills/skills.js";
import { momLog } from "$lib/server/agent/common/log.js";
import type { createDecisionModelProvider } from "$lib/server/agent/decision/adaptiveThinking.js";
import type { DecisionProvider } from "$lib/server/agent/decision/contracts.js";
import type { RuntimeSettings } from "$lib/server/settings/index.js";
import {
  buildDecisionSearchQuestion,
  searchViaDecisionModel,
  searchWithRouting,
  type SearchCandidateDescriptor,
  type SearchMatch
} from "./decisionSearch.js";

const skillSearchSchema = Type.Object({
  intent: Type.String(),
  maxResults: Type.Optional(Type.Number())
});

function describeSkill(skill: LoadedSkill): SearchCandidateDescriptor {
  return {
    key: skill.filePath,
    label: skill.name,
    description: skill.description,
    aliases: skill.aliases
  };
}

/** Builds the decision-model question: the intent is state, each skill is a choice. */
export function buildSkillSearchQuestion(intent: string, skills: LoadedSkill[]): ReturnType<typeof buildDecisionSearchQuestion<LoadedSkill>> {
  return buildDecisionSearchQuestion("skills", intent, skills, describeSkill);
}

/** Routes one skill-search intent through a decision-model provider. */
export async function searchSkillsViaDecisionModel(
  intent: string,
  skills: LoadedSkill[],
  options: {
    provider: DecisionProvider;
    minConfidence: number;
    timeoutMs: number;
    modelId?: string;
    signal?: AbortSignal;
  }
): Promise<{ match: SearchMatch<LoadedSkill> | null; diagnostics: string[] }> {
  return searchViaDecisionModel({
    target: "skills",
    intent,
    candidates: skills,
    describe: describeSkill,
    ...options
  });
}

export function createSkillSearchTool(options: {
  workspaceDir: string;
  agentId?: string;
  chatId: string;
  projectRoot?: string;
  getSettings: () => RuntimeSettings;
  /** Test seam; production resolves the configured decision adapter. */
  createProvider?: typeof createDecisionModelProvider;
}): AgentTool<typeof skillSearchSchema> {
  return {
    name: "skillSearch",
    label: "skillSearch",
    description:
      "Search installed skills before using generic tools. Use this for non-trivial tasks that may require a reusable skill, external search, media generation, scripting, or workflow execution.",
    parameters: skillSearchSchema,
    execute: async (toolCallId, params, signal) => {
      const settings = options.getSettings();
      const { skills: loadedSkills } = loadSkillsFromWorkspace(options.workspaceDir, options.chatId, {
        disabledSkillPaths: settings.disabledSkillPaths,
        agentDisabledSkillPaths: settings.agents.find(agent => agent.id === options.agentId)?.disabledSkillPaths,
        projectRoot: options.projectRoot
      });
      const skills = modelDiscoverableSkills(loadedSkills);
      const intent = String(params.intent ?? "").trim();
      const maxResults = Math.max(1, Math.min(10, Number(params.maxResults ?? 5) || 5));
      const targetConfig = settings.searchRouting.skills;
      const requestedDecisionModelId = settings.searchRouting.decisionModelId.trim()
        || settings.adaptiveThinking.selectedDecisionModelId.trim();
      momLog("runner", "skill_search_start", {
        chatId: options.chatId,
        toolCallId,
        intent,
        maxResults,
        localEnabled: targetConfig.localEnabled,
        decisionEnabled: targetConfig.decisionEnabled,
        decisionModelId: requestedDecisionModelId,
        skillCount: skills.length
      });
      if (!intent) {
        momLog("runner", "skill_search_end", {
          chatId: options.chatId,
          toolCallId,
          source: "none",
          matchedCount: 0,
          matches: [],
          diagnostics: ["empty_intent"]
        });
        return {
          content: [{ type: "text", text: "No search intent provided." }],
          details: { matches: [], source: "none" }
        };
      }

      const routed = await searchWithRouting({
        target: "skills",
        intent,
        candidates: skills,
        describe: describeSkill,
        localSearch: (query) => searchSkillsLocally(skills, query, maxResults).map((match) => ({
          item: match.skill,
          score: match.score,
          reasons: match.reasons
        })),
        maxResults,
        settings,
        signal,
        createProvider: options.createProvider
      });
      const { matches, source, diagnostics } = routed;

      if (targetConfig.localEnabled) {
        momLog("runner", "skill_search_local_result", {
          chatId: options.chatId,
          toolCallId,
          intent,
          source: routed.localMatches.length > 0 ? "local" : "none",
          matchedCount: routed.localMatches.length,
          matches: routed.localMatches.map((match) => ({
            name: match.item.name,
            score: match.score,
            reasons: match.reasons
          }))
        });
      }
      if (routed.decision.attempted) {
        momLog("runner", "skill_search_decision_result", {
          chatId: options.chatId,
          toolCallId,
          intent,
          decisionModelId: routed.decision.modelId,
          matched: Boolean(routed.decision.match),
          match: routed.decision.match
            ? {
              name: routed.decision.match.item.name,
              score: routed.decision.match.score,
              reasons: routed.decision.match.reasons
            }
            : null,
          diagnostics: routed.decision.diagnostics
        });
      }

      if (matches.length === 0) {
        const suffix = diagnostics.length > 0 ? `\nDiagnostics:\n- ${diagnostics.join("\n- ")}` : "";
        momLog("runner", "skill_search_end", {
          chatId: options.chatId,
          toolCallId,
          intent,
          source,
          matchedCount: 0,
          matches: [],
          diagnostics
        });
        return {
          content: [{ type: "text", text: `No matching skill found for: ${intent}${suffix}` }],
          details: { matches: [], source, diagnostics }
        };
      }

      const lines = matches.map((match, index) => {
        const reasons = match.reasons.length > 0 ? ` reasons=${match.reasons.join(", ")}` : "";
        return `${index + 1}. ${match.item.name}\n   skill_file: ${match.item.filePath}\n   scope: ${match.item.scope}\n   score: ${match.score}${reasons}`;
      });
      if (diagnostics.length > 0) {
        lines.push("Diagnostics:");
        for (const row of diagnostics) lines.push(`- ${row}`);
      }
      momLog("runner", "skill_search_end", {
        chatId: options.chatId,
        toolCallId,
        intent,
        source,
        matchedCount: matches.length,
        matches: matches.map((match) => ({
          name: match.item.name,
          filePath: match.item.filePath,
          scope: match.item.scope,
          score: match.score,
          reasons: match.reasons
        })),
        diagnostics
      });
      return {
        content: [{ type: "text", text: lines.join("\n") }],
        details: {
          matches: matches.map((match) => ({
            name: match.item.name,
            filePath: match.item.filePath,
            scope: match.item.scope,
            score: match.score,
            reasons: match.reasons
          })),
          source,
          diagnostics
        }
      };
    }
  };
}
