import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { ProjectStore, sanitizeProjectCustomCommands, validateProjectRootPath } from "./store.js";

test("ProjectStore creates stable slugs, rejects duplicate roots, updates, and removes", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "molibot-project-store-"));
  const firstRoot = path.join(root, "first");
  const secondRoot = path.join(root, "second");
  fs.mkdirSync(firstRoot);
  fs.mkdirSync(secondRoot);
  const store = new ProjectStore(path.join(root, "settings.sqlite"));
  try {
    const first = store.create({ name: "My Wiki", rootPath: firstRoot });
    const second = store.create({ name: "My Wiki", rootPath: secondRoot, instructions: "Use pnpm." });
    assert.equal(first.id, "my-wiki");
    assert.equal(second.id, "my-wiki-2");
    assert.equal(store.get(first.id)?.rootPath, fs.realpathSync(firstRoot));
    assert.deepEqual(store.list().map((item) => item.id).sort(), ["my-wiki", "my-wiki-2"]);
    assert.throws(() => store.create({ name: "Duplicate", rootPath: firstRoot }), /already registered/);

    assert.throws(() => store.update(first.id, { name: "Renamed", rootPath: secondRoot }), /already registered/);
    const updated = store.update(first.id, { name: "Renamed", instructions: "Keep it small.", modelKey: "custom|p1|m1", thinkingLevel: "max", toolProgress: "new", showReasoning: "off", runLogNotice: false });
    assert.equal(updated?.id, "my-wiki");
    assert.equal(updated?.name, "Renamed");
    assert.equal(store.get(first.id)?.modelKey, "custom|p1|m1");
    assert.equal(store.get(first.id)?.thinkingLevel, "max");
    assert.equal(store.get(first.id)?.toolProgress, "new");
    assert.equal(store.get(first.id)?.showReasoning, "off");
    assert.equal(store.get(first.id)?.runLogNotice, false);
    assert.equal(store.remove(first.id), true);
    assert.equal(store.get(first.id), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("sanitizeProjectCustomCommands slugs names, drops empties, de-dupes", () => {
  const commands = sanitizeProjectCustomCommands([
    { name: "  Code Review ", content: "review it", description: " check " },
    { name: "code-review", content: "dupe" },       // dropped: duplicate slug
    { name: "empty", content: "   " },               // dropped: blank content
    { name: "", content: "no name" },                // dropped: no name
    "not an object"
  ]);
  assert.deepEqual(commands, [{ name: "code-review", content: "review it", description: "check" }]);
});

test("ProjectStore round-trips custom commands across a fresh store", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "molibot-project-commands-"));
  const dbFile = path.join(root, "settings.sqlite");
  const projectRoot = path.join(root, "project");
  fs.mkdirSync(projectRoot);
  try {
    const store = new ProjectStore(dbFile);
    const project = store.create({ name: "Cmd Project", rootPath: projectRoot });
    assert.equal(store.get(project.id)?.customCommands, undefined);
    store.update(project.id, {
      customCommands: [
        { name: "translate", content: "Translate to English:", description: "i18n" },
        { name: "  ", content: "dropped" }
      ]
    });
    // A fresh store instance proves the column persisted, not just the cache.
    const reloaded = new ProjectStore(dbFile).get(project.id);
    assert.deepEqual(reloaded?.customCommands, [{ name: "translate", content: "Translate to English:", description: "i18n" }]);
    // Clearing removes the column value again.
    store.update(project.id, { customCommands: [] });
    assert.equal(new ProjectStore(dbFile).get(project.id)?.customCommands, undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("ProjectStore round-trips hidden directories across a fresh store", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "molibot-project-hidden-dirs-"));
  const dbFile = path.join(root, "settings.sqlite");
  const projectRoot = path.join(root, "project");
  fs.mkdirSync(projectRoot);
  try {
    const store = new ProjectStore(dbFile);
    const project = store.create({ name: "Hidden Project", rootPath: projectRoot });
    assert.equal(store.get(project.id)?.hiddenDirectories, undefined);
    store.update(project.id, {
      hiddenDirectories: [" node_modules/ ", ".cache", "node_modules", "src/generated", "", "../escape"]
    });
    // A fresh store instance proves the column persisted, and single-segment names survive.
    assert.deepEqual(new ProjectStore(dbFile).get(project.id)?.hiddenDirectories, ["node_modules", ".cache"]);
    // An explicit empty array means "hide none" and must not collapse to the default.
    store.update(project.id, { hiddenDirectories: [] });
    assert.deepEqual(new ProjectStore(dbFile).get(project.id)?.hiddenDirectories, []);
    // null clears the override back to the built-in default.
    store.update(project.id, { hiddenDirectories: null });
    assert.equal(new ProjectStore(dbFile).get(project.id)?.hiddenDirectories, undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("ProjectStore round-trips an Auto thinking default", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "molibot-project-thinking-"));
  const dbFile = path.join(root, "settings.sqlite");
  const projectRoot = path.join(root, "project");
  fs.mkdirSync(projectRoot);
  try {
    const store = new ProjectStore(dbFile);
    const project = store.create({ name: "Adaptive Project", rootPath: projectRoot, thinkingLevel: "auto" });
    assert.equal(project.thinkingLevel, "auto");
    assert.equal(new ProjectStore(dbFile).get(project.id)?.thinkingLevel, "auto");
    store.update(project.id, { thinkingLevel: null });
    assert.equal(new ProjectStore(dbFile).get(project.id)?.thinkingLevel, undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("validateProjectRootPath rejects unsafe and invalid roots", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "molibot-project-validation-"));
  const originalDataDir = storagePaths.dataDir;
  try {
    const dataDir = path.join(root, "data");
    const projectDir = path.join(root, "project");
    const file = path.join(root, "file.txt");
    fs.mkdirSync(path.join(dataDir, "nested"), { recursive: true });
    fs.mkdirSync(projectDir);
    const projectAlias = path.join(root, "project-alias");
    fs.symlinkSync(projectDir, projectAlias);
    fs.writeFileSync(file, "x");
    storagePaths.dataDir = dataDir;

    for (const invalid of ["relative", path.join(root, "missing"), file, dataDir, path.join(dataDir, "nested"), root, path.parse(root).root, os.homedir()]) {
      assert.equal(validateProjectRootPath(invalid).ok, false, invalid);
    }
    assert.deepEqual(validateProjectRootPath(projectDir), { ok: true, resolved: fs.realpathSync(projectDir) });
    assert.deepEqual(validateProjectRootPath(projectAlias), { ok: true, resolved: fs.realpathSync(projectDir) });
  } finally {
    storagePaths.dataDir = originalDataDir;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("ProjectStore can create a unique managed directory and register it atomically", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "molibot-managed-project-"));
  const managedRoot = path.join(root, "Molibot Projects");
  const store = new ProjectStore(path.join(root, "settings.sqlite"), managedRoot);
  try {
    const first = store.create({ name: "Product / Notes", createDirectory: true });
    const second = store.create({ name: "Product / Notes", createDirectory: true });
    assert.equal(fs.statSync(first.rootPath).isDirectory(), true);
    assert.equal(fs.statSync(second.rootPath).isDirectory(), true);
    assert.equal(path.dirname(first.rootPath), fs.realpathSync(managedRoot));
    assert.notEqual(first.rootPath, second.rootPath);
    assert.deepEqual(fs.readdirSync(first.rootPath), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("ProjectStore persists and isolates channel conversation bindings", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "molibot-project-binding-"));
  const dbFile = path.join(root, "settings.sqlite");
  const projectRoot = path.join(root, "project");
  fs.mkdirSync(projectRoot);
  try {
    const store = new ProjectStore(dbFile);
    const project = store.create({ name: "Mobile Project", rootPath: projectRoot });
    assert.equal(store.setChannelBinding("feishu", "work", "chat-1", project.id)?.id, project.id);
    assert.equal(new ProjectStore(dbFile).getChannelBinding("feishu", "work", "chat-1")?.id, project.id);
    assert.equal(store.getChannelBinding("feishu", "other", "chat-1"), null);
    assert.equal(store.getChannelBinding("telegram", "work", "chat-1"), null);
    assert.equal(store.setChannelBinding("feishu", "work", "chat-1", null), null);
    assert.equal(store.getChannelBinding("feishu", "work", "chat-1"), null);
    assert.throws(() => store.setChannelBinding("feishu", "work", "chat-1", "missing"), /Unknown Project/);
    store.setChannelBinding("feishu", "work", "chat-1", project.id);
    store.remove(project.id);
    assert.equal(store.getChannelBinding("feishu", "work", "chat-1"), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("ProjectStore pins a channel scope to one Project conversation and resets it on Project change", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "molibot-project-conversation-"));
  const dbFile = path.join(root, "settings.sqlite");
  const firstRoot = path.join(root, "first");
  const secondRoot = path.join(root, "second");
  fs.mkdirSync(firstRoot);
  fs.mkdirSync(secondRoot);
  try {
    const store = new ProjectStore(dbFile);
    const first = store.create({ name: "First", rootPath: firstRoot });
    const second = store.create({ name: "Second", rootPath: secondRoot });
    store.setChannelBinding("feishu", "work", "chat-1", first.id);
    assert.equal(store.getChannelConversation("feishu", "work", "chat-1"), null);

    store.setChannelConversation("feishu", "work", "chat-1", "conv-a");
    assert.equal(new ProjectStore(dbFile).getChannelConversation("feishu", "work", "chat-1"), "conv-a");

    // Re-selecting the same Project keeps the pinned conversation.
    store.setChannelBinding("feishu", "work", "chat-1", first.id);
    assert.equal(store.getChannelConversation("feishu", "work", "chat-1"), "conv-a");

    // Switching to another Project drops the stale conversation.
    store.setChannelBinding("feishu", "work", "chat-1", second.id);
    assert.equal(store.getChannelConversation("feishu", "work", "chat-1"), null);

    store.setChannelConversation("feishu", "work", "chat-1", "conv-b");
    store.setChannelConversation("feishu", "work", "chat-1", null);
    assert.equal(store.getChannelConversation("feishu", "work", "chat-1"), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
