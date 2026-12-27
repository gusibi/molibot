import assert from "node:assert/strict";
import test from "node:test";
import { Type } from "@sinclair/typebox";
import { createToolSearchTool, type DeferredToolEntry } from "$lib/server/agent/tools/toolSearch.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";

function createDeferredEntry(): DeferredToolEntry {
  return {
    name: "imageGenerate",
    label: "imageGenerate",
    description: "Generate high-quality images based on text descriptions, save locally, and automatically send to chat.",
    keywords: [
      "image",
      "generate",
      "poster"
    ],
    tool: {
      name: "imageGenerate",
      label: "imageGenerate",
      description: "Generate high-quality images based on text descriptions.",
      parameters: Type.Object({ prompt: Type.String() }),
      execute: async () => ({ content: [{ type: "text", text: "ok" }], details: {} })
    }
  };
}

function createTtsDeferredEntry(): DeferredToolEntry {
  return {
    name: "ttsGenerate",
    label: "ttsGenerate",
    description: "Convert text into speech audio, save locally, and automatically send to chat.",
    keywords: ["tts", "speech", "voiceover"],
    tool: {
      name: "ttsGenerate",
      label: "ttsGenerate",
      description: "Convert text into speech audio.",
      parameters: Type.Object({ text: Type.String() }),
      execute: async () => ({ content: [{ type: "text", text: "ok" }], details: {} })
    }
  };
}

test("toolSearch loads imageGenerate by direct deferred-tool selection", async () => {
  const loadedNames: string[] = [];
  const tool = createToolSearchTool({
    chatId: "chat-1",
    getDeferredTools: () => [createDeferredEntry()],
    loadDeferredTools: (toolNames) => {
      loadedNames.push(...toolNames);
      return toolNames;
    }
  });

  const result = await tool.execute("call-1", {
    query: "select:imageGenerate"
  });
  const text = result.content.map((item: any) => String(item.text ?? "")).join("\n");

  assert.deepEqual(loadedNames, ["imageGenerate"]);
  assert.deepEqual(result.details.loaded, ["imageGenerate"]);
  assert.match(text, /Loaded deferred tools: imageGenerate/);
  assert.match(text, /"name":"imageGenerate"/);
});

test("toolSearch loads ttsGenerate by direct deferred-tool selection", async () => {
  const loadedNames: string[] = [];
  const tool = createToolSearchTool({
    chatId: "chat-1",
    getDeferredTools: () => [createTtsDeferredEntry()],
    loadDeferredTools: (toolNames) => {
      loadedNames.push(...toolNames);
      return toolNames;
    }
  });

  const result = await tool.execute("call-1", { query: "select:ttsGenerate" });
  const text = result.content.map((item: any) => String(item.text ?? "")).join("\n");

  assert.deepEqual(loadedNames, ["ttsGenerate"]);
  assert.deepEqual(result.details.loaded, ["ttsGenerate"]);
  assert.match(text, /Loaded deferred tools: ttsGenerate/);
  assert.match(text, /"name":"ttsGenerate"/);
});

test("toolSearch reports malformed direct selections while loading valid matches", async () => {
  const loadedNames: string[] = [];
  const tool = createToolSearchTool({
    chatId: "chat-selection",
    getDeferredTools: () => [createDeferredEntry(), createTtsDeferredEntry()],
    loadDeferredTools: (names) => { loadedNames.push(...names); return names; }
  });
  const result = await tool.execute("partial", {
    query: "select:imageGenerate,miniapp note create_note tool schema"
  });
  const text = result.content.map((item: any) => item.text ?? "").join("\n");
  assert.deepEqual(loadedNames, ["imageGenerate"]);
  assert.deepEqual(result.details.unmatched, ["miniapp note create_note tool schema"]);
  assert.match(text, /Unmatched direct selections/);
  assert.match(text, /without select:/);
  assert.match(text, /Available deferred tools: imageGenerate, ttsGenerate/);
  assert.match(text, /"name":"imageGenerate"/);

  const missing = await tool.execute("missing", { query: "select:unknown" });
  assert.deepEqual(missing.details.unmatched, ["unknown"]);
  assert.deepEqual(missing.details.loaded, []);
  assert.deepEqual(loadedNames, ["imageGenerate"]);
});

function searchSettings(localEnabled: boolean, decisionEnabled: boolean): RuntimeSettings {
  return {
    ...defaultRuntimeSettings,
    searchRouting: {
      ...defaultRuntimeSettings.searchRouting,
      tools: { localEnabled, decisionEnabled }
    },
    adaptiveThinking: {
      ...defaultRuntimeSettings.adaptiveThinking,
      selectedDecisionModelId: "llm:main",
      decisionModels: [{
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
      } as any]
    }
  } as RuntimeSettings;
}

test("toolSearch uses the decision model when local keywords are ambiguous and the switch is on", async () => {
  const loadedNames: string[] = [];
  let decideCalls = 0;
  const tool = createToolSearchTool({
    chatId: "chat-decision",
    getDeferredTools: () => [createDeferredEntry(), createTtsDeferredEntry()],
    loadDeferredTools: (names) => { loadedNames.push(...names); return names; },
    getSettings: () => searchSettings(true, true),
    createProvider: async () => ({
      decide: async () => {
        decideCalls += 1;
        return { level: "s1", confidence: 0.9, provider: "fake" };
      }
    }) as any
  });
  const result = await tool.execute("decision", { query: "make voice audio" });
  assert.equal(decideCalls, 1);
  assert.deepEqual(loadedNames, ["ttsGenerate"]);
  assert.equal(result.details.source, "local+decision");
});

test("toolSearch resolves a semantic match when local search is off and skips decision on a clear local winner", async () => {
  const loadedNames: string[] = [];
  let decideCalls = 0;
  const tool = createToolSearchTool({
    chatId: "chat-decision-off",
    getDeferredTools: () => [createDeferredEntry(), createTtsDeferredEntry()],
    loadDeferredTools: (names) => { loadedNames.push(...names); return names; },
    getSettings: () => searchSettings(false, true),
    createProvider: async () => ({
      decide: async () => {
        decideCalls += 1;
        return { level: "s1", confidence: 0.9, provider: "fake" };
      }
    }) as any
  });
  const semantic = await tool.execute("decision-only", { query: "voice" });
  assert.equal(decideCalls, 1);
  assert.deepEqual(loadedNames, ["ttsGenerate"]);
  assert.equal(semantic.details.source, "decision");

  decideCalls = 0;
  const localOnly = createToolSearchTool({
    chatId: "chat-local",
    getDeferredTools: () => [createDeferredEntry(), createTtsDeferredEntry()],
    loadDeferredTools: (names) => names,
    getSettings: () => searchSettings(true, true),
    createProvider: async () => ({
      decide: async () => {
        decideCalls += 1;
        return { level: "s1", confidence: 0.9, provider: "fake" };
      }
    }) as any
  });
  const exact = await localOnly.execute("exact", { query: "imageGenerate" });
  assert.equal(decideCalls, 0);
  assert.equal(exact.details.source, "local");
});
