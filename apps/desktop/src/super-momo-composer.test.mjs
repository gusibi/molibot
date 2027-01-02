import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const workspace = readFileSync(new URL("./lib/superMomo/SuperMomoWorkspace.svelte", import.meta.url), "utf8");
const drawer = readFileSync(new URL("./lib/superMomo/SuperMomoDrawer.svelte", import.meta.url), "utf8");
const rightRail = readFileSync(new URL("./lib/chat/RightUtilityRail.svelte", import.meta.url), "utf8");
const inputArea = readFileSync(new URL("./lib/chat/ChatInputArea.svelte", import.meta.url), "utf8");
const avatar = readFileSync(new URL("./lib/superMomo/SuperMomoAvatar.svelte", import.meta.url), "utf8");
const pug = readFileSync(new URL("./lib/superMomo/pugCharacter.ts", import.meta.url), "utf8");
const avatarCatalog = readFileSync(new URL("./lib/superMomo/avatarCatalog.ts", import.meta.url), "utf8");
const avatarSection = readFileSync(new URL("./lib/settings/MomoAvatarSection.svelte", import.meta.url), "utf8");
const avatarStore = readFileSync(new URL("./lib/stores/momoAvatar.svelte.ts", import.meta.url), "utf8");
const appSource = readFileSync(new URL("./App.svelte", import.meta.url), "utf8");

function listSources(dir = new URL("./", import.meta.url)) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
    if (entry.isDirectory()) return listSources(url);
    return entry.name.endsWith(".svelte") || entry.name.endsWith(".ts") ? [readFileSync(url, "utf8")] : [];
  });
}

test("MOMO reuses the shared Agent/Project composer with auto routing only", () => {
  // The shared composer owns input, attachments, voice and optional selectors;
  // MOMO only flips the model/permission switches off and keeps attachments on.
  assert.match(workspace, /import ChatInputArea from "\.\.\/chat\/ChatInputArea\.svelte"/);
  assert.match(workspace, /<ChatInputArea/);
  assert.match(workspace, /showModelMenu=\{false\}/);
  assert.match(workspace, /showPermissionSelector=\{false\}/);
  assert.doesNotMatch(workspace, /showFileTool=\{false\}|showRecordingTool=\{false\}/);
  assert.match(workspace, /pendingFiles=\{pendingFiles\}/);
  assert.match(workspace, /onAddFiles=\{addPendingFiles\}/);
  assert.match(workspace, /onRemoveFile=\{removePendingFile\}/);
  assert.match(workspace, /attachLongPastes/);
  assert.doesNotMatch(workspace, /onToggleRecording|onFinishRecording|onDismissRecordingError/);
  assert.match(workspace, /copy\.superMomoEmptyHint/);
  assert.doesNotMatch(workspace, /targetMode|superMomoTargetAgent|superMomoTargetProject|super-momo-composer/);
  assert.match(inputArea, /export let showModelMenu = true/);
  assert.match(inputArea, /export let showPermissionSelector = true/);
  assert.match(inputArea, /showPermissionSelector && onChangePermissionMode && permissionModeOptions\.length > 1/);
});

const workspaces = readFileSync(new URL("./workspaces.css", import.meta.url), "utf8");

test("MOMO workspace keeps a quiet feed aligned with the shared composer", () => {
  assert.match(workspace, /class="super-momo-feed"/);
  assert.match(workspace, /class="super-momo-entry"/);
  assert.match(workspace, /class="super-momo-prompt"/);
  assert.doesNotMatch(workspace, /super-momo-rail|super-momo-intro|super-momo-tabs/);
  assert.match(drawer, /class="super-momo-drawer"/);
  assert.match(drawer, /class="super-momo-drawer-status"/);
  assert.match(rightRail, /\| "momoStatus"\s*\|\s*"momoSearch"[\s\S]*?\| "momoSettings"/);
  assert.doesNotMatch(workspaces, /\.super-momo-dialog \{|\.super-momo-intro \{/);
  assert.match(workspaces, /\.super-momo-stream \{[^}]*padding: 48px clamp\(20px, 5%, 56px\) 32px;/s);
  assert.match(workspaces, /\.super-momo-scope-bar \+ \.super-momo-stream \{[^}]*padding-top: 12px;/s);
  assert.match(workspaces, /\.super-momo-feed \{[^}]*max-width: var\(--message-content-width\);/s);
});

test("MOMO route metadata shows the configured target name without repeating the kind", () => {
  assert.match(workspace, /function agentName\(agentId\?: string\): string/);
  assert.match(workspace, /configView\?\.agents\.find\(\(agent\) => agent\.id === agentId\)\?\.name \?\? agentId/);
  assert.match(workspace, /<OverflowMenu label=\{copy\.superMomoReplyDetails\}/);
  assert.match(workspace, /<time datetime=\{message\.createdAt\}>/);
  assert.doesNotMatch(workspace, /super-momo-entry-head/);
});

test("MOMO top-center header hosts the oversized pug Bloub avatar and no other page does", () => {
  assert.match(workspace, /import SuperMomoAvatar from "\.\/SuperMomoAvatar\.svelte"/);
  assert.match(workspace, /avatarPose = \$derived\(superMomoAvatarPose\(view\)\)/);
  assert.match(workspace, /<div class="super-momo-actions" data-theme-region="header">\s*<WindowDragMask \/>\s*<div class="super-momo-actions-avatar">\s*<SuperMomoAvatar pose=\{avatarPose\} size=\{96\} \/>/);
  assert.match(workspaces, /\.super-momo-actions \{[^}]*height: var\(--session-head-h\);[^}]*border-bottom: 1px solid var\(--separator\);/s);
  assert.match(workspaces, /\.super-momo-drawer-head \{[^}]*height: var\(--session-head-h\);/s);
  assert.match(workspaces, /\.super-momo-actions::before \{[^}]*background: color-mix\(in srgb, var\(--header-bg\) var\(--session-head-glass-opacity\), transparent\);/s);
  assert.match(workspaces, /\.super-momo-actions-avatar \{[^}]*top: 0;[^}]*left: 50%;[^}]*transform: translateX\(-50%\);/s);
  assert.doesNotMatch(drawer, /SuperMomoAvatar/);
  const importers = listSources().filter((source) => source.includes("@meowsora/bloub-svelte"));
  assert.equal(importers.length, 2, "Bloub stays limited to MOMO's avatar component and avatar catalog");
  const hosts = listSources().filter((source) => source.includes('from "./SuperMomoAvatar.svelte"') || source.includes('from "../superMomo/SuperMomoAvatar.svelte"'));
  assert.equal(hosts.length, 2, "the avatar is hosted only by the MOMO header and the settings preview");
});

test("MOMO avatar defaults to the plush material and is customizable from settings", () => {
  assert.match(avatar, /<BloubBot[\s\S]*?state=\{behavior\}[\s\S]*?\{shape\}[\s\S]*?\{expression\}[\s\S]*?\{color\}[\s\S]*?\{material\}[\s\S]*?follow=\{true\}/);
  assert.match(avatar, /resolveMomoAvatarShape\(momoAvatar\)/);
  assert.match(avatar, /resolveMomoAvatarPoseExpression\(momoAvatar, pose\)/);
  assert.match(avatar, /resolveMomoAvatarColor\(momoAvatar\)/);
  assert.match(avatar, /momoAvatar\.material/);
  assert.match(avatar, /aria-hidden="true"/);
  assert.match(avatar, /document\.documentElement\.dataset\.resolvedAppearance === "dark" \? "dark" : "light"/);
  assert.match(avatar, /document\.documentElement\.dataset\.performance === "low"/);
  assert.match(avatar, /window\.matchMedia\("\(prefers-reduced-motion: reduce\)"\)/);
  assert.doesNotMatch(avatar, /defineMaterial|<canvas|<svg|webgl/i);
  // The pug comes from Bloub's public definition helpers, never a preset shape.
  assert.match(pug, /export const pugShape = defineShape\(\{/);
  assert.match(pug, /export const pugFace = defineExpression\(\{/);
  assert.match(pug, /export const pugColor = defineColor\(\{/);
  assert.doesNotMatch(pug, /defineMaterial|#version 300 es|vec2/);
  // Defaults: plush pug, and every Bloub shape/material/color/expression stays selectable.
  assert.match(avatarCatalog, /shape: "pug",\s*material: "plush",\s*color: "pug",\s*expression: "pug"/);
  assert.match(avatarCatalog, /\["flat", "plush", "sticker", "matrix"\]/);
  assert.match(avatarCatalog, /MOMO_AVATAR_SHAPES: readonly MomoAvatarShape\[\] = \["pug", "pug-dog", "schnauzer", "cat", \.\.\.SHAPES\.map/);
  assert.match(avatarCatalog, /MOMO_AVATAR_COLORS: readonly MomoAvatarColor\[\] = \["pug", \.\.\.COLORS\.map/);
  assert.match(avatarCatalog, /MOMO_AVATAR_EXPRESSIONS: readonly MomoAvatarExpression\[\] = \["pug", \.\.\.EXPRESSIONS\.map/);
  assert.match(avatarCatalog, /SUPER_MOMO_POSE_EXPRESSION[\s\S]*?listen: "curious"[\s\S]*?think: "unsure"[\s\S]*?work: "focus"[\s\S]*?concern: "concern"/);
  // Settings: preview plus shape/material/expression pickers and color swatches.
  assert.match(avatarSection, /<SuperMomoAvatar size=\{96\} \/>/);
  assert.match(avatarSection, /copy\.momoAvatarShape[\s\S]*copy\.momoAvatarMaterial[\s\S]*copy\.momoAvatarExpression[\s\S]*copy\.momoAvatarColor/);
  assert.match(avatarSection, /updateMomoAvatar\(\{ shape: value as MomoAvatarShape \}\)/);
  assert.match(avatarSection, /updateMomoAvatar\(\{ material: value as MomoAvatarMaterial \}\)/);
  assert.match(avatarSection, /updateMomoAvatar\(\{ expression: value as MomoAvatarExpression \}\)/);
  assert.match(avatarSection, /updateMomoAvatar\(\{ color: swatch\.id \}\)/);
  assert.match(avatarSection, /resetMomoAvatar/);
  assert.doesNotMatch(avatarSection, /defineMaterial|<canvas|<svg|webgl/i);
  // The section lives inside Appearance, with no new settings navigation entry.
  assert.match(appSource, /import MomoAvatarSection from "\.\/lib\/settings\/MomoAvatarSection\.svelte"/);
  assert.match(appSource, /activeSection === "appearance"[\s\S]*<\/SettingGroup>\s*<MomoAvatarSection copy=\{text\} \/>\s*\{:else if activeSection === "providers"\}/);
  // Persistence lives in a desktop-local storage store shared by preview and MOMO page.
  assert.match(avatarStore, /MOMO_AVATAR_STORAGE_KEY/);
  assert.match(avatarStore, /storage\?\.setItem/);
});

test("MOMO stays quiet and makes destructive actions deliberate", () => {
  const channelsSection = readFileSync(new URL("./lib/settings/ChannelsSection.svelte", import.meta.url), "utf8");
  // System-owned decisions and noisy metadata leave the surface.
  assert.doesNotMatch(workspace, /superMomoNewSession|super-momo-new-session|loadSuperMomoEvents|superMomoRefresh/);
  assert.match(workspace, /status !== "completed"/);
  assert.match(workspace, /class="super-momo-system-message" role="status"/);
  // Search runs while typing and hides filters until asked for.
  assert.match(drawer, /scheduleSearch\(\)/);
  assert.match(drawer, /<details class="super-momo-search-filters">/);
  // Backups are discovered, not typed; restore/delete need a second confirmation.
  assert.match(drawer, /loadSuperMomoBackups/);
  assert.match(drawer, /confirming === "restore"/);
  assert.match(drawer, /confirming === "delete"/);
  assert.match(drawer, /localNotice/);
  assert.doesNotMatch(drawer, /window\.confirm/);
  // Bot settings pick projects by name instead of asking for raw IDs.
  assert.match(channelsSection, /loadDesktopProjects/);
  assert.doesNotMatch(channelsSection, /superMomoAllowedProjectsPlaceholder/);
  // Typing invalidates in-flight search; a failed search offers retry; memory hides internal IDs.
  assert.match(drawer, /function scheduleSearch\(\)[\s\S]{0,250}searchGeneration \+= 1/);
  assert.match(drawer, /searching = true;\s*\n\s*searchMoreLoading = false;/);
  assert.match(drawer, /copy\.superMomoRetry/);
  assert.match(drawer, /project\.name \|\| project\.id/);
  assert.doesNotMatch(drawer, /<span>\{project\.id\}<\/span>/);
  assert.doesNotMatch(drawer, /\{item\.scope\}/);
  // Approval and clarification clicks acknowledge immediately while the request is in flight.
  assert.match(workspace, /class="super-momo-busy"/);
});

test("MOMO replies reuse the shared Agent/Project markdown renderer", () => {
  assert.match(workspace, /import ChatMarkdown from "\.\.\/chat\/ChatMarkdown\.svelte"/);
  assert.match(workspace, /import StreamingChatMarkdown from "\.\.\/chat\/StreamingChatMarkdown\.svelte"/);
  assert.match(workspace, /<ChatMarkdown[\s\S]*?source=\{message\.content\}[\s\S]*?\{copy\}[\s\S]*?\{endpoint\}[\s\S]*?className="super-momo-message-body markdown-body"/);
  assert.match(workspace, /<StreamingChatMarkdown[\s\S]*?source=\{group\.request\.streamingText\}[\s\S]*?className="super-momo-message-body markdown-body"/);
  assert.doesNotMatch(workspace, /<pre class="super-momo-streaming">/);
  assert.doesNotMatch(workspace, /<p>\{message\.content\}<\/p>/);
  assert.match(workspace, /class="super-momo-stream" data-theme-region="chat"/);
  assert.match(workspaces, /\.super-momo-message\[data-role="notice"\] \.super-momo-message-body \{/);
  assert.doesNotMatch(workspaces, /\.super-momo-streaming \{/);
});

test("MOMO staged summaries, jump hint and live-reply settings follow the live-reply contract", () => {
  const liveStore = readFileSync(new URL("./lib/stores/superMomoLiveReply.svelte.ts", import.meta.url), "utf8");
  const liveSection = readFileSync(new URL("./lib/settings/SuperMomoLiveReplySection.svelte", import.meta.url), "utf8");
  const api = readFileSync(new URL("./lib/api.ts", import.meta.url), "utf8");
  const i18n = readFileSync(new URL("./lib/i18n.ts", import.meta.url), "utf8");
  // Staged summaries are explicitly labeled and never replace main streaming text or approval/clarification controls.
  assert.match(workspace, /group\.request\.liveSummary && !group\.request\.streamingText && !group\.pendingApproval && group\.clarification\?\.status !== "pending" && \(group\.request\.status === "running" \|\| group\.request\.status === "queued"\)/);
  assert.match(workspace, /class="super-momo-message super-momo-staged-summary" data-role="assistant" data-staged="true"/);
  assert.match(workspace, /copy\.superMomoStagedLabel/);
  assert.match(workspace, /source=\{group\.request\.liveSummary\}/);
  assert.match(workspace, /contentKey=\{`super-momo-staged-\$\{group\.request\.id\}`\}/);
  // Preview patches update the live summary from the watch snapshot without touching history order or draft state.
  assert.match(workspace, /const previews = new Map\(update\.previews\.map\(item => \[item\.id, item\]\)\)/);
  assert.match(workspace, /streamingText: preview\.streamingText, liveSummary: preview\.liveSummary/);
  assert.match(workspace, /view\.stateView = \{ \.\.\.snapshot, cursor: update\.cursor, requests: snapshot\.requests\.map\(patch\) \}/);
  // Off-screen completion exposes only a light jump hint anchored to the existing reading anchors.
  assert.match(workspace, /function noteCompletedTasks\(\): void/);
  assert.match(workspace, /function entryVisible\(requestId: string\): boolean/);
  assert.match(workspace, /data-momo-reading-anchor=\{group\.request\.id\}/);
  assert.match(workspace, /offscreenCompleted = \{[\s\S]*?requestId: candidate\.request\.id/);
  assert.match(workspace, /function jumpToCompleted\(\): Promise<void>/);
  assert.match(workspace, /destination\.scrollIntoView\(\{ block: "center" \}\)/);
  assert.match(workspace, /class="super-momo-jump-hint" onclick=\{\(\) => void jumpToCompleted\(\)\}/);
  assert.match(workspace, /copy\.superMomoOffscreenCompleted\.replace\("\{request\}", offscreenCompleted\.text\)/);
  assert.match(workspaces, /\.super-momo-message\.super-momo-staged-summary\[data-role="assistant"\] \{/);
  assert.match(workspaces, /\.super-momo-staged-label \{/);
  assert.match(workspaces, /\.super-momo-jump-wrap \{/);
  assert.match(workspaces, /\.super-momo-jump-hint \{/);
  // Settings make extra usage, data boundaries, selected model and fallbacks explicit.
  assert.match(appSource, /import SuperMomoLiveReplySection from "\.\/lib\/settings\/SuperMomoLiveReplySection\.svelte"/);
  assert.match(appSource, /<SuperMomoLiveReplySection copy=\{text\} \/>/);
  assert.match(liveSection, /\$props\(\)/);
  assert.match(liveSection, /\$effect\(\(\) => \{/);
  assert.match(liveSection, /\$derived\(superMomoLiveReplyStore\.config\)/);
  assert.match(liveSection, /loadSuperMomoLiveReply\(endpoint\)/);
  assert.match(liveSection, /saveSuperMomoLiveReply\(session\.endpoint/);
  assert.match(liveSection, /copy\.superMomoLiveReplyDataHint/);
  assert.match(liveSection, /copy\.superMomoLiveReplyUsageHint/);
  assert.match(liveSection, /copy\.superMomoLiveReplyReasonThinkingOff/);
  assert.match(liveSection, /copy\.superMomoLiveReplyCurrentModel/);
  // Desktop API calls go through api.ts requestJson, not raw fetch.
  assert.match(api, /export async function loadSuperMomoLiveReplySettings/);
  assert.match(api, /export async function saveSuperMomoLiveReplySettings/);
  assert.match(api, /"\/api\/settings\/super-momo-live-reply"/);
  assert.match(api, /method: "PUT"/);
  assert.match(liveStore, /loadSuperMomoLiveReplySettings/);
  assert.match(liveStore, /saveSuperMomoLiveReplySettings/);
  assert.match(liveStore, /saveChain/);
  assert.match(liveStore, /latestSaveInput/);
  assert.doesNotMatch(liveStore, /if \(saving\) return/);
  assert.doesNotMatch(liveStore, /\bfetch\(/);
  assert.doesNotMatch(liveSection, /\bfetch\(/);
  const keys = [...i18n.matchAll(/^\s+(superMomoLiveReply|superMomoStagedLabel|superMomoOffscreenCompleted)[A-Za-z]*:/gm)].length;
  assert.ok(keys >= 34, "both locales must define the live reply copy");
});

test("MOMO transcript puts theme-coloured user bubbles on the right and neutral reply bubbles on the left", () => {
  // User requests and in-flight supplements sit in a right-aligned bubble filled with the theme accent.
  assert.match(workspace, /class="super-momo-user-turn"[\s\S]*?class="super-momo-user-bubble"[\s\S]*?class="super-momo-request-text"/);
  assert.match(workspace, /class="super-momo-user-turn"[\s\S]*?class="super-momo-user-bubble"[\s\S]*?class="super-momo-supplement"/);
  assert.match(workspace, /\{#snippet requestAttachments\(attachments\?: SuperMomoAttachmentRef\[\]\)\}/);
  assert.match(workspace, /\{@render requestAttachments\(group\.request\.attachments\)\}/);
  assert.match(workspace, /\{@render requestAttachments\(supplement\.attachments\)\}/);
  assert.match(workspace, /class="super-momo-attachments" aria-label=\{copy\.superMomoAttachments\}/);
  assert.match(workspaces, /\.super-momo-attachment \{[^}]*background: color-mix\(in srgb, currentColor 14%, transparent\);/s);
  assert.match(workspaces, /\.super-momo-user-turn \{[^}]*justify-items: end;/s);
  assert.match(workspaces, /\.super-momo-user-turn:has\(\.super-momo-user-avatar\) \{[^}]*grid-template-columns: minmax\(0, 1fr\) auto;/s);
  assert.match(workspaces, /\.super-momo-user-bubble \{[^}]*max-width: 88%;[^}]*border: 1px solid var\(--accent\);[^}]*border-radius: var\(--rounded-md\);[^}]*background: var\(--accent\);[^}]*box-shadow: var\(--soft-shadow\);[^}]*color: var\(--on-accent\);/s);
  // Bot-scope senders show their channel logo as an avatar beside the bubble instead of text inside it.
  assert.match(workspace, /import \{ CHANNEL_LOGOS \} from "\.\.\/chat\/channelBrand"/);
  assert.match(workspace, /\{#snippet sourceAvatar\(request: SuperMomoRequest\)\}/);
  assert.match(workspace, /class="super-momo-user-avatar" role="img" aria-label=\{sourceLabel\(request\)\}/);
  assert.match(workspace, /<img src=\{CHANNEL_LOGOS\[channel\]\} alt="" width="20" height="20" \/>/);
  assert.match(workspace, /\{@render sourceAvatar\(group\.request\)\}/);
  assert.match(workspace, /\{@render sourceAvatar\(supplement\)\}/);
  assert.doesNotMatch(workspace, /super-momo-request-text">\{#if sourceLabel/);
  assert.match(workspaces, /\.super-momo-user-avatar \{[^}]*grid-column: 2;[^}]*grid-row: 1;[^}]*border-radius: var\(--rounded-full\);/s);
  // Replies keep the neutral bubble surface so MOMO reads as a conversation distinct from the bare-prose Agent transcript.
  assert.match(workspaces, /\.super-momo-message\[data-role="assistant"\] \{[^}]*padding: 10px 14px;[^}]*border: 1px solid var\(--gray-alpha-200\);[^}]*border-radius: var\(--rounded-md\);[^}]*background: color-mix\(in srgb, var\(--gray-200\) 86%, var\(--card-bg\)\);[^}]*box-shadow: var\(--soft-shadow\);[^}]*color: var\(--label-primary\);/s);
  assert.doesNotMatch(workspaces, /\.super-momo-message\[data-role="assistant"\] \{[^}]*--bubble-assistant/s);
  assert.match(workspaces, /\.super-momo-user-turn \.super-momo-request-state \{[^}]*grid-column: 1;[^}]*justify-content: flex-end;/s);
});

test("MOMO desktop opens channel conversations separately and shows the live step and stuck hint", () => {
  const pane = readFileSync(new URL("./lib/chat/ChatWorkspacePane.svelte", import.meta.url), "utf8");
  const activity = readFileSync(new URL("./lib/chat/agentActivity.ts", import.meta.url), "utf8");
  assert.match(pane, /<SuperMomoWorkspace[^>]*\{activities\}[^>]*view=\{superMomoView\}/);
  assert.match(workspace, /activities = \[\]/);
  assert.match(workspace, /function liveStep\(/);
  assert.match(workspace, /function sourceLabel\(/);
  assert.match(workspace, /import \{ AGENT_STEP_SLOW_MS, agentActionLabel, agentElapsedLabel, agentStepIsSlow \} from "\.\.\/chat\/agentActivity"/);
  assert.match(activity, /export function agentActionLabel\(/);
  assert.match(activity, /export function agentStepIsSlow\(/);
  // The stream renders one scope at a time; history within it stays newest first and never mixes other scopes.
  assert.match(workspace, /function compareNewerFirst\(/);
  assert.doesNotMatch(workspace, /firstSendSeq/);
  assert.match(workspace, /const scopeKey = view\.selectedScopeKey \|\| undefined/);
  assert.doesNotMatch(workspace, /superMomoViewAllConversations/);
  assert.match(workspace, /class="super-momo-scope-bar" role="status">\s*<span class="super-momo-scope-label">[\s\S]*?<span class="super-momo-scope-spacer" aria-hidden="true"><\/span>\s*<Button/);
  assert.match(workspace, /\.super-momo-scope-bar \{[^}]*grid-template-columns: minmax\(0, 1fr\) 96px minmax\(0, 1fr\);/s);
  assert.match(workspace, /\.super-momo-scope-bar > :global\(button\) \{[^}]*grid-column: 3;[^}]*justify-self: end;/s);
  assert.match(workspace, /class="super-momo-live-step"/);
  assert.match(workspace, /class="super-momo-current-activity"/);
  assert.match(workspace, /copy\.agentStepSlow/);
  assert.match(workspace, /class="super-momo-source"/);
  assert.match(workspace, /copy\.channelFeishu/);
  assert.match(workspace, /copy\.channelWeixin/);
  assert.match(workspaces, /\.super-momo-live-step \{/);
  assert.match(workspaces, /\.super-momo-source \{/);
});

test("MOMO never labels routing as queued and never exposes raw wait codes", () => {
  const i18n = readFileSync(new URL("./lib/i18n.ts", import.meta.url), "utf8");
  assert.match(workspace, /case "queued": return waitingReason === "routing" \? copy\.superMomoRequestStatusRouting : copy\.superMomoRequestStatusQueued;/);
  assert.match(workspace, /function waitingReasonLabel\(reason\?: string\): string/);
  assert.match(workspace, /reason\.startsWith\("waiting_for_request:"\) \|\| reason\.startsWith\("waiting_for_session:"\)\) return copy\.superMomoWaitingForPrevious;/);
  assert.match(workspace, /requestStatusLabel\(group\.request\.status, group\.request\.waitingReason\)/);
  assert.match(workspace, /requestStatusLabel\(request\.status, request\.waitingReason\)/);
  assert.doesNotMatch(workspace, /\{group\.request\.waitingReason\}/);
  assert.doesNotMatch(workspace, /copy\.superMomoRoutingPending/);
  for (const key of ["superMomoRequestStatusRouting", "superMomoWaitingForPrevious"]) {
    assert.equal((i18n.match(new RegExp(`${key}:`, "g")) ?? []).length, 2, `${key} must exist in both locales`);
  }
});
