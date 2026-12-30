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

const workspaces = readFileSync(new URL("./workspaces.css", import.meta.url), "utf8");

test("MOMO workspace keeps a quiet feed aligned with the shared composer", () => {
  assert.match(workspace, /class="super-momo-feed"/);
  assert.match(workspace, /class="super-momo-entry"/);
  assert.match(workspace, /class="super-momo-prompt"/);
  assert.match(workspace, /class="super-momo-rail"/);
  assert.doesNotMatch(workspace, /super-momo-card/);
  assert.match(workspaces, /\.super-momo-stream \{[^}]*padding: 24px clamp\(20px, 5%, 56px\) 40px;/s);
  assert.match(workspaces, /\.super-momo-feed \{[^}]*max-width: var\(--message-content-width\);/s);
});

test("MOMO route metadata shows the configured target name without repeating the kind", () => {
  assert.match(workspace, /function agentName\(agentId\?: string\): string/);
  assert.match(workspace, /configView\?\.agents\.find\(\(agent\) => agent\.id === agentId\)\?\.name \?\? agentId/);
  assert.match(workspace, /function requestRouteLabel\(request: SuperMomoRequest\): string/);
  assert.match(workspace, /<span class="super-momo-entry-route">\{requestRouteLabel\(group\.request\)\}<\/span>/);
  assert.doesNotMatch(workspace, /routeLabel\(group\.request\.routeKind\)\}\{#if requestTargetLabel/);
});
