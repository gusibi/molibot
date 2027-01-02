import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("attention digest settings live in the MOMO right-side settings drawer, not the global settings page", () => {
  const app = read("./App.svelte");
  const nav = read("./lib/settings/settingsNavigation.ts");
  const drawer = read("./lib/superMomo/SuperMomoDrawer.svelte");
  const section = read("./lib/superMomo/AttentionDigestSettings.svelte");
  const api = read("./lib/api.ts");
  const styles = read("./styles.css");
  const workspaces = read("./workspaces.css");
  const i18n = read("./lib/i18n.ts");

  assert.doesNotMatch(app, /AttentionDigest/);
  assert.doesNotMatch(nav, /"attention"/);
  assert.match(drawer, /import AttentionDigestSettings from "\.\/AttentionDigestSettings\.svelte"/);
  assert.match(drawer, /<AttentionDigestSettings \{copy\} \/>/);
  assert.match(drawer, /copy\.attentionDigest/);
  for (const shared of ["SettingGroup", "SettingRow", "SettingsSwitch", "SelectControl", "Button", "SettingsFootbar"]) {
    assert.match(section, new RegExp(`import ${shared} from`), `must reuse ${shared}`);
  }
  assert.match(section, /id="desktop-attention-digest-form"/);
  assert.match(section, /saveAttentionDigestSettings\(/);
  assert.match(section, /loadAttentionDigestSettings\(/);
  assert.match(section, /trackUnsaved\(/);
  assert.match(section, /sources\.githubActions/);
  assert.match(section, /sources\.enterpriseMail/);
  assert.match(section, /includeTaskResults/);
  assert.doesNotMatch(section, /(^|[^\w.$])fetch\s*\(/, "must go through lib/api.ts");
  assert.match(api, /\/api\/settings\/attention-digest/);
  assert.match(styles, /\.attention-list-item\s*\{/);
  assert.match(styles, /\.attention-list-editor\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/s);
  assert.match(workspaces, /\.super-momo-settings-shell/);
  assert.match(workspaces, /\.super-momo-settings-shell \[role="tabpanel"\]:not\(\[hidden\]\)/);
  assert.match(i18n, /attentionDigest: "/);
});
