import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const appSource = readFileSync(new URL("./App.svelte", import.meta.url), "utf8");
const apiSource = readFileSync(new URL("./lib/api.ts", import.meta.url), "utf8");
const capabilities = JSON.parse(
  readFileSync(new URL("../src-tauri/capabilities/default.json", import.meta.url), "utf8")
);
const httpPermission = capabilities.permissions.find(
  (permission) => permission?.identifier === "http:default"
);
const allowedUrls = new Set(httpPermission?.allow?.map((entry) => entry.url) ?? []);

function scopePatterns(host) {
  const prefix = `http://${host}:*`;
  return [...allowedUrls].filter((url) => url.startsWith(prefix)).map((url) => url.slice(prefix.length));
}

function patternMatches(path, pattern) {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\*/g, ".*");
  return new RegExp(`^${escaped}$`).test(path);
}

// Root-cause guard for the recurring class: an `/api/...` route the desktop
// calls but leaves out of the Tauri HTTP scope fails at runtime with
// "url not allowed on the configured scope". Scan every API route in the
// desktop sources (quoted or template literal) and require both hosts to cover it.
test("desktop HTTP scope covers every /api route the desktop calls", () => {
  const sources = `${apiSource}\n${appSource}`;
  const routes = new Set([...sources.matchAll(/(?:["'`]|\$\{[^}]*\})(\/api\/[A-Za-z0-9/_.-]*)/g)].map((match) => match[1]));
  assert.ok(routes.size > 0);
  for (const host of ["127.0.0.1", "localhost"]) {
    const patterns = scopePatterns(host);
    for (const route of routes) {
      assert.ok(
        patterns.some((pattern) => patternMatches(route, pattern)),
        `${route} is missing from the ${host} desktop HTTP scope`
      );
    }
  }
});

test("desktop HTTP scope covers the MOMO API with query parameters", () => {
  for (const host of ["127.0.0.1", "localhost"]) {
    assert.ok(allowedUrls.has(`http://${host}:*/api/super-momo*`));
    assert.ok(scopePatterns(host).some((pattern) =>
      patternMatches("/api/super-momo?view=state", pattern)
    ));
  }
});

test("desktop HTTP scope allows reading and saving the shared system settings", () => {
  assert.ok(allowedUrls.has("http://127.0.0.1:*/api/settings/system"));
  assert.ok(allowedUrls.has("http://localhost:*/api/settings/system"));
  assert.match(appSource, /\$\{endpoint\}\/api\/settings\/system/);
  assert.equal(appSource.includes("`${endpoint}/api/settings`"), false);
  assert.match(appSource, /payload\.serverPort/);
});

test("desktop HTTP scope allows the Adaptive Thinking settings and test routes", () => {
  for (const host of ["127.0.0.1", "localhost"]) {
    assert.ok(allowedUrls.has(`http://${host}:*/api/settings/adaptive-thinking`));
    assert.ok(allowedUrls.has(`http://${host}:*/api/settings/adaptive-thinking/test`));
  }
});

test("desktop HTTP scope allows the embedding lane settings route", () => {
  for (const host of ["127.0.0.1", "localhost"]) {
    assert.ok(allowedUrls.has(`http://${host}:*/api/settings/embedding-models*`));
  }
});

test("desktop HTTP scope allows the MOMO live-reply settings route", () => {
  for (const host of ["127.0.0.1", "localhost"]) {
    assert.ok(allowedUrls.has(`http://${host}:*/api/settings/super-momo-live-reply`));
  }
});

test("desktop HTTP scope allows the attention digest settings route", () => {
  for (const host of ["127.0.0.1", "localhost"]) {
    assert.ok(allowedUrls.has(`http://${host}:*/api/settings/attention-digest`));
  }
});

test("desktop HTTP scope allows project registry and session routes", () => {
  assert.ok(allowedUrls.has("http://127.0.0.1:*/api/settings/projects*"));
  assert.ok(allowedUrls.has("http://localhost:*/api/settings/projects*"));
});

// Regression guard: the session-management settings section calls
// `/api/settings/session-auto-archive`; missing it from this scope surfaced as
// "url not allowed on the configured scope" on every policy action. Any new
// `/api/settings/...` family used by the desktop MUST be added here too.
test("desktop HTTP scope allows the session auto-archive policy API", () => {
  for (const host of ["127.0.0.1", "localhost"]) {
    assert.ok(allowedUrls.has(`http://${host}:*/api/settings/session-auto-archive*`));
  }
});

test("desktop HTTP scope allows only the image recognition projection and test route", () => {
  for (const host of ["127.0.0.1", "localhost"]) {
    assert.ok(allowedUrls.has(`http://${host}:*/api/desktop/image-recognition`));
    assert.ok(allowedUrls.has(`http://${host}:*/api/settings/image-recognition/test`));
  }
});

test("desktop HTTP scope grants only the two plugin settings API families", () => {
  for (const host of ["127.0.0.1", "localhost"]) {
    assert.ok(allowedUrls.has(`http://${host}:*/api/settings/plugins/core*`));
    assert.ok(allowedUrls.has(`http://${host}:*/api/settings/plugins/contract*`));
    assert.equal(allowedUrls.has(`http://${host}:*/api/settings/plugins*`), false);
  }
});

test("desktop can request a conversation prompt preview with its query parameters", () => {
  for (const host of ["127.0.0.1", "localhost"]) {
    assert.ok(scopePatterns(host).some((pattern) =>
      patternMatches("/api/web/system-prompt?profileId=default&sessionId=example&query=draft", pattern)
    ));
  }
});
