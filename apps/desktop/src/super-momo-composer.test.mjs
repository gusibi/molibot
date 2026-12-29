import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workspace = readFileSync(new URL("./lib/superMomo/SuperMomoWorkspace.svelte", import.meta.url), "utf8");
const inputArea = readFileSync(new URL("./lib/chat/ChatInputArea.svelte", import.meta.url), "utf8");

test("MOMO reuses the shared Agent/Project composer with auto routing only", () => {
  assert.match(workspace, /import ChatInputArea from "\.\.\/chat\/ChatInputArea\.svelte"/);
  assert.match(workspace, /<ChatInputArea/);
  assert.match(workspace, /showModelMenu=\{false\}/);
  assert.match(workspace, /copy\.superMomoTargetAuto/);
  assert.doesNotMatch(workspace, /targetMode|superMomoTargetAgent|superMomoTargetProject|super-momo-composer/);
  assert.match(inputArea, /export let showModelMenu = true/);
});
