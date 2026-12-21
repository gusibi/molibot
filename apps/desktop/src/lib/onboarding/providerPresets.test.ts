import assert from "node:assert/strict";
import test from "node:test";
import {
  ONBOARDING_PROVIDER_PRESETS,
  ONBOARDING_STARTER_CARDS,
  findOnboardingPreset
} from "./providerPresets";

test("onboarding provides 9 domestic/mainstream presets with valid defaults", () => {
  assert.equal(ONBOARDING_PROVIDER_PRESETS.length, 9);
  const ids = ONBOARDING_PROVIDER_PRESETS.map((preset) => preset.id);
  assert.deepEqual(ids, [
    "deepseek",
    "dashscope",
    "volcengine",
    "zhipu",
    "moonshotai-cn",
    "siliconflow",
    "openrouter",
    "modelscope",
    "ollama"
  ]);

  for (const preset of ONBOARDING_PROVIDER_PRESETS) {
    assert.ok(preset.nameZh.trim(), `${preset.id} missing nameZh`);
    assert.ok(preset.nameEn.trim(), `${preset.id} missing nameEn`);
    assert.match(preset.baseUrl, /^https?:\/\//, `${preset.id} invalid baseUrl`);
    assert.ok(preset.defaultModel.trim(), `${preset.id} missing defaultModel`);
    assert.ok(preset.contextWindow >= 8192, `${preset.id} invalid contextWindow`);
    assert.ok(preset.tags.includes("text"), `${preset.id} missing text tag`);
  }
});

test("ollama preset does not require an API key while cloud presets do", () => {
  const ollama = findOnboardingPreset("ollama");
  assert.ok(ollama);
  assert.equal(ollama.requiresApiKey, false);

  for (const preset of ONBOARDING_PROVIDER_PRESETS) {
    if (preset.id === "ollama") continue;
    assert.equal(preset.requiresApiKey, true, `${preset.id} should require an API key`);
  }
});

test("starter cards cover prompt and channel actions with bilingual copy", () => {
  assert.equal(ONBOARDING_STARTER_CARDS.length, 3);
  assert.ok(ONBOARDING_STARTER_CARDS.some((card) => card.kind === "channels"));
  for (const card of ONBOARDING_STARTER_CARDS) {
    assert.ok(card.titleZh && card.titleEn);
    assert.ok(card.descriptionZh && card.descriptionEn);
    if (card.kind === "prompt") {
      assert.ok(card.promptZh && card.promptEn);
    }
  }
});
