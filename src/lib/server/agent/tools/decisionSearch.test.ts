import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDecisionSearchQuestion,
  normalizeSearchText,
  searchTextCandidates,
  searchWithRouting,
  type SearchCandidateDescriptor,
  type SearchMatch
} from "./decisionSearch.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { DecisionModelSettings, RuntimeSettings } from "$lib/server/settings/schema.js";

interface Candidate {
  id: string;
  name: string;
  description: string;
  aliases?: string[];
}

const candidates: Candidate[] = [
  { id: "a", name: "imageGenerate", description: "Generate images from text", aliases: ["image", "poster"] },
  { id: "b", name: "ttsGenerate", description: "Convert text into speech", aliases: ["tts", "voice"] }
];

function describe(candidate: Candidate): SearchCandidateDescriptor {
  return {
    key: candidate.id,
    label: candidate.name,
    description: candidate.description,
    aliases: candidate.aliases
  };
}

const decisionModel = {
  id: "llm:main",
  name: "Main",
  provider: "llm",
  enabled: true,
  llmModelKey: "custom:test|m1",
  baseUrl: "",
  apiKey: "",
  modelId: "",
  accountId: "",
  apiToken: "",
  llmProvider: ""
} as unknown as DecisionModelSettings;

function settingsWith(
  target: Partial<Record<"skills" | "tools" | "mcp", { localEnabled?: boolean; decisionEnabled?: boolean }>> = {},
  overrides: Partial<RuntimeSettings["searchRouting"]> = {}
): RuntimeSettings {
  const base = defaultRuntimeSettings;
  return {
    ...base,
    searchRouting: {
      decisionModelId: "",
      timeoutMs: 200,
      minConfidence: 0.6,
      skills: { localEnabled: true, decisionEnabled: false },
      tools: { localEnabled: true, decisionEnabled: false },
      mcp: { localEnabled: true, decisionEnabled: false },
      ...overrides,
      ...Object.fromEntries(
        Object.entries(target).map(([key, value]) => [
          key,
          { ...(base.searchRouting as any)[key], ...value }
        ])
      )
    },
    adaptiveThinking: {
      ...base.adaptiveThinking,
      selectedDecisionModelId: "llm:main",
      decisionModels: [decisionModel]
    }
  } as RuntimeSettings;
}

function providerReturning(level: string, confidence: number) {
  let calls = 0;
  return {
    get calls() { return calls; },
    provider: {
      decide: async () => {
        calls += 1;
        return { level, confidence, provider: "fake" };
      }
    }
  };
}

test("question exposes request as state and candidates as choices plus none for every target", () => {
  for (const target of ["skills", "tools", "mcp"] as const) {
    const { context, question, choices } = buildDecisionSearchQuestion(target, "find a voice tool", candidates, describe);
    assert.match(context.state, /find a voice tool/);
    assert.deepEqual(Object.keys(question.criteria), ["none", "s0", "s1"]);
    assert.equal(choices.get("s0")?.id, "a");
    assert.ok(question.instructions.includes('"none"'));
  }
});

test("local-only routing never calls the decision model", async () => {
  const fake = providerReturning("s0", 0.95);
  const result = await searchWithRouting({
    target: "tools",
    intent: "voice",
    candidates,
    describe,
    localSearch: (query) => searchTextCandidates(query, candidates, describe),
    maxResults: 5,
    settings: settingsWith({ tools: { localEnabled: true, decisionEnabled: false } }),
    createProvider: async () => fake.provider as any
  });
  assert.equal(fake.calls, 0);
  assert.equal(result.source, "local");
  assert.equal(result.matches[0]?.item.name, "ttsGenerate");
  assert.equal(result.decision.attempted, false);
});

test("decision routing is skipped when local search has a clear winner", async () => {
  const fake = providerReturning("s0", 0.95);
  const result = await searchWithRouting({
    target: "tools",
    intent: "imageGenerate",
    candidates,
    describe,
    localSearch: (query) => searchTextCandidates(query, candidates, describe),
    maxResults: 5,
    settings: settingsWith({ tools: { localEnabled: true, decisionEnabled: true } }),
    createProvider: async () => fake.provider as any,
    localWinnerMinScore: 70
  });
  assert.equal(fake.calls, 0);
  assert.equal(result.source, "local");
  assert.equal(result.matches[0]?.item.name, "imageGenerate");
});

test("decision routing resolves semantic matches when local search is off or ambiguous", async () => {
  const fake = providerReturning("s1", 0.91);
  const result = await searchWithRouting({
    target: "mcp",
    intent: "speak out loud",
    candidates,
    describe,
    localSearch: () => [],
    maxResults: 5,
    settings: settingsWith({ mcp: { localEnabled: false, decisionEnabled: true } }),
    createProvider: async () => fake.provider as any
  });
  assert.equal(fake.calls, 1);
  assert.equal(result.source, "decision");
  assert.equal(result.matches[0]?.item.name, "ttsGenerate");
  assert.equal(result.matches[0]?.score, 91);
  assert.ok(result.matches[0]?.reasons.includes("decision_model"));
  assert.equal(result.decision.attempted, true);
  assert.equal(result.decision.modelId, "llm:main");
});

test("decision routing merges a semantic match ahead of weak local matches and respects maxResults", async () => {
  const fake = providerReturning("s1", 0.9);
  const result = await searchWithRouting({
    target: "tools",
    intent: "generate",
    candidates,
    describe,
    localSearch: () => [{ item: candidates[0]!, score: 30, reasons: ["local_weak"] }],
    maxResults: 1,
    settings: settingsWith({ tools: { localEnabled: true, decisionEnabled: true } }),
    createProvider: async () => fake.provider as any,
    localWinnerMinScore: 70
  });
  assert.equal(fake.calls, 1);
  assert.equal(result.source, "local+decision");
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0]?.item.name, "ttsGenerate");
});

test("decision routing degrades to local matches when the model fails or times out", async () => {
  const failing = await searchWithRouting({
    target: "tools",
    intent: "voice",
    candidates,
    describe,
    localSearch: () => [{ item: candidates[1]!, score: 20, reasons: ["local_weak"] }],
    maxResults: 5,
    settings: settingsWith({ tools: { localEnabled: true, decisionEnabled: true } }),
    createProvider: async () => ({
      decide: async () => { throw new Error("boom"); }
    }) as any,
    localWinnerMinScore: 70
  });
  assert.equal(failing.source, "local");
  assert.equal(failing.matches[0]?.item.name, "ttsGenerate");
  assert.match(failing.diagnostics.join("\n"), /decision_search_failed: boom/);

  const hanging = await searchWithRouting({
    target: "tools",
    intent: "voice",
    candidates,
    describe,
    localSearch: () => [],
    maxResults: 5,
    settings: settingsWith({ tools: { localEnabled: false, decisionEnabled: true } }, { timeoutMs: 15 }),
    createProvider: async () => ({
      decide: ({ signal }: { signal: AbortSignal }) => new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      })
    }) as any
  });
  assert.equal(hanging.source, "none");
  assert.equal(hanging.matches.length, 0);
  assert.match(hanging.diagnostics.join("\n"), /timeout after 15ms/);
});

test("decision routing reports missing or disabled model selections without calling providers", async () => {
  let called = false;
  const noSelection = await searchWithRouting({
    target: "skills",
    intent: "news",
    candidates,
    describe,
    localSearch: () => [],
    maxResults: 5,
    settings: settingsWith({ skills: { localEnabled: false, decisionEnabled: true } }, { decisionModelId: "missing" }),
    createProvider: async () => {
      called = true;
      return null;
    }
  });
  assert.equal(called, false);
  assert.match(noSelection.diagnostics.join("\n"), /decision_model_not_found:missing/);
});

test("both switches off returns nothing even when candidates exist", async () => {
  let called = false;
  const result = await searchWithRouting({
    target: "skills",
    intent: "voice",
    candidates,
    describe,
    localSearch: () => [{ item: candidates[0]!, score: 100, reasons: ["local"] }],
    maxResults: 5,
    settings: settingsWith({ skills: { localEnabled: false, decisionEnabled: false } }),
    createProvider: async () => { called = true; return null; }
  });
  assert.equal(called, false);
  assert.equal(result.source, "none");
  assert.equal(result.matches.length, 0);
});

test("shared keyword scoring handles camelCase, exact names, phrases, and term weights", () => {
  assert.equal(normalizeSearchText("imageGenerate_tool"), "image generate tool");

  const matches: SearchMatch<Candidate>[] = searchTextCandidates("tts generate", candidates, describe);
  assert.equal(matches[0]?.item.name, "ttsGenerate");

  const exact = searchTextCandidates("image generate", candidates, describe);
  assert.equal(exact[0]?.item.name, "imageGenerate");
  assert.equal(exact[0]?.score, 100);

  const phrase = searchTextCandidates("into speech", candidates, describe);
  assert.equal(phrase[0]?.item.name, "ttsGenerate");
  assert.equal(phrase[0]?.score, 70);

  assert.equal(searchTextCandidates("", candidates, describe).length, 0);
});
