import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { storagePaths } from "$lib/server/infra/db/storage";
import { parseSkillFrontmatter } from "$lib/server/agent/skills/skillFrontmatter";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults";
import {
  installBuiltInAgentTemplate,
  listBuiltInAgentTemplates,
  resolveBuiltInAgentTemplatesRoot
} from "./builtInAgentTemplates";
import { buildSystemPrompt, buildSystemPromptPreview } from "./prompt";
import { normalizeEditableBody } from "./profiles";

test("shipped Agent profiles render once, override global identity and preserve Bot directives", () => {
  const dataRoot = mkdtempSync(path.join(tmpdir(), "molibot-shipped-prompts-"));
  const agentsRoot = path.join(dataRoot, "agents");
  const workspaceDir = path.join(dataRoot, "moli-f", "bots", "template-test");
  const originalDataDir = storagePaths.dataDir;
  try {
    storagePaths.dataDir = dataRoot;
    const globalDir = path.join(dataRoot, "agents", "default");
    mkdirSync(globalDir, { recursive: true });
    mkdirSync(workspaceDir, { recursive: true });
    // Distinguish the shared layers: collaboration rules accumulate, identity
    // files resolve to the most specific scope. One sentinel reused everywhere
    // cannot tell "the global AGENTS.md was included" from "the global identity
    // leaked".
    const globalSentinels: Record<string, string> = {
      "AGENTS.md": "GLOBAL-AGENTS-SENTINEL",
      "SOUL.md": "GLOBAL-SOUL-SENTINEL",
      "IDENTITY.md": "GLOBAL-IDENTITY-SENTINEL"
    };
    for (const [name, sentinel] of Object.entries(globalSentinels)) {
      writeFileSync(path.join(globalDir, name), `# ${name}\n\n${sentinel}`);
    }
    writeFileSync(path.join(workspaceDir, "BOT.md"), "# BOT.md\n\nBOT-DIRECTIVE-SENTINEL");
    for (const template of listBuiltInAgentTemplates({ agentsRoot })) {
      assert.match(template.version, /^\d+\.\d+\.\d+$/);
      const { agentDir } = installBuiltInAgentTemplate(template.id, { agentsRoot });
      const options: NonNullable<Parameters<typeof buildSystemPrompt>[4]> = {
        channel: "feishu", timezone: "UTC",
        settings: {
          ...defaultRuntimeSettings,
          // A bot binding only resolves when the Agent exists in settings;
          // otherwise the binding is rejected and the Agent's profile never
          // renders. Register the installed template before binding to it.
          agents: [
            ...defaultRuntimeSettings.agents,
            { id: template.id, name: template.name, description: template.description, enabled: true }
          ],
          channels: {
            ...defaultRuntimeSettings.channels,
            feishu: { instances: [{ id: "template-test", name: "Test", enabled: true,
              agentId: template.id, credentials: {}, allowedChatIds: [] }] }
          }
        }
      };
      const prompt = buildSystemPrompt(workspaceDir, "chat", "session", "", options);
      assert.equal(buildSystemPromptPreview(workspaceDir, "chat", "session", "", options), prompt);
      // Shared collaboration rules reach every Agent...
      assert.equal(prompt.split("GLOBAL-AGENTS-SENTINEL").length - 1, 1, `${template.id} must include the shared AGENTS.md once`);
      // ...while identity resolves to the most specific scope, so the global
      // SOUL/IDENTITY never leak into a shipped Agent's prompt.
      assert.doesNotMatch(prompt, /GLOBAL-SOUL-SENTINEL/);
      assert.doesNotMatch(prompt, /GLOBAL-IDENTITY-SENTINEL/);
      assert.equal(prompt.split("BOT-DIRECTIVE-SENTINEL").length - 1, 1);
      for (const name of ["AGENTS.md", "SOUL.md", "IDENTITY.md"]) {
        const body = normalizeEditableBody(readFileSync(path.join(agentDir, name), "utf8"))
          .replaceAll("${dataRoot}", dataRoot);
        // The shared and Agent AGENTS.md accumulate under ONE synthesized
        // "# AGENTS.md" heading, so the Agent copy contributes its body only.
        const needle = name === "AGENTS.md" ? body.replace(/^# AGENTS\.md\s*\n?/, "").trim() : body;
        assert.equal(prompt.split(needle).length - 1, 1, `${template.id}/${name} must render once`);
      }
      assert.doesNotMatch(prompt, /14 年以上买方|~\/\.molibot\/skills\/miniapp-creator/);
    }
  } finally {
    storagePaths.dataDir = originalDataDir;
    rmSync(dataRoot, { recursive: true, force: true });
  }
});

/**
 * The v2 authoring standard for shipped Agent templates.
 *
 * These are shipped assets, so the limits live here as a machine guard instead
 * of a separate spec doc: a template that drifts back into a 400-line resident
 * playbook, or that redeclares slash commands already owned by
 * `<skills-protocol>`, fails the suite. The shape the limits enforce:
 *
 * - `IDENTITY.md` — who the role is and is not (a few lines, no workflow).
 * - `SOUL.md` — tone and judgment style (no business rules).
 * - `AGENTS.md` — quality bar, task-depth adaptation, tool/evidence gate,
 *   high-frequency failures. No fixed 5-step playbook and no duplicated global
 *   safety rules.
 */
const TEMPLATE_SIZE_LIMITS = {
  "AGENTS.md": { lines: 100, chars: 5000 },
  "SOUL.md": { lines: 30, chars: 2000 },
  "IDENTITY.md": { lines: 12, chars: 1000 }
} as const;
// `/name`, `"/name"`, and `| `/name` |` are slash-command declarations. Paths
// (`references/doc.md`) and ratios (`TAM / SAM`) never have a lowercase word
// immediately after the slash, so they do not match.
const SLASH_COMMAND_DECLARATION = /(?:^|[\s(|（"'`])\/[a-z][a-z0-9-]*/;
// A fixed opening label like "结论：" on every reply makes professional agents
// sound alike and fights natural conversation; keep role guidance about what
// matters, not a mandatory reply template.
const FORCED_CONCLUSION_OPENING = /先给结论|先说结论|以[「“"']?结论[：:]?[」”"']?开头|每条回复(?:都)?(?:要|需|必须)?先(?:给|说)结论/;

test("shipped Agent templates follow the v2 authoring standard", () => {
  const templatesRoot = resolveBuiltInAgentTemplatesRoot();
  const ids = readdirSync(templatesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((id) =>
      ["AGENTS.md", "SOUL.md", "IDENTITY.md"].every((name) => existsSync(path.join(templatesRoot, id, name)))
    );
  assert.ok(ids.length >= 16, `expected at least 16 shipped templates, found ${ids.length}`);

  for (const id of ids) {
    const dir = path.join(templatesRoot, id);
    const frontmatter = parseSkillFrontmatter(readFileSync(path.join(dir, "AGENTS.md"), "utf8"));
    assert.ok(frontmatter, `${id}/AGENTS.md must start with frontmatter`);
    for (const key of ["name", "description", "category", "source", "version"]) {
      assert.ok(String(frontmatter?.[key] ?? "").trim(), `${id}/AGENTS.md frontmatter is missing ${key}`);
    }
    assert.match(String(frontmatter?.version), /^\d+\.\d+\.\d+$/, `${id}/AGENTS.md version must be semver`);
    // `read_when` is stripped before the prompt is rendered, so it was pure
    // maintenance cost; the standard forbids bringing it back.
    assert.equal(frontmatter?.read_when, undefined, `${id}/AGENTS.md must not carry unused read_when metadata`);

    for (const [fileName, limit] of Object.entries(TEMPLATE_SIZE_LIMITS)) {
      const body = normalizeEditableBody(readFileSync(path.join(dir, fileName), "utf8"));
      assert.ok(body.length > 0, `${id}/${fileName} must not be empty`);
      const lines = body.split("\n").length;
      assert.ok(lines <= limit.lines, `${id}/${fileName} is ${lines} lines; the v2 standard caps it at ${limit.lines}`);
      assert.ok(body.length <= limit.chars, `${id}/${fileName} is ${body.length} chars; the v2 standard caps it at ${limit.chars}`);
      assert.doesNotMatch(
        body,
        SLASH_COMMAND_DECLARATION,
        `${id}/${fileName} declares a slash command; skills-protocol owns /skill-name`
      );
      assert.doesNotMatch(
        body,
        FORCED_CONCLUSION_OPENING,
        `${id}/${fileName} forces a conclusion-label opening on every reply`
      );
    }
  }
  const defaultSoul = readFileSync(path.join(templatesRoot, "SOUL.template.md"), "utf8");
  assert.match(defaultSoul, /不要求每条回复都“先结论后展开”/);
  assert.doesNotMatch(defaultSoul, FORCED_CONCLUSION_OPENING);
});
