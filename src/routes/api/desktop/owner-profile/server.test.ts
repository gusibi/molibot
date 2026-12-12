import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const dataDir = mkdtempSync(join(tmpdir(), "molibot-owner-profile-route-"));
process.env.DATA_DIR = dataDir;
const { GET, PUT } = await import("./+server.js");
const { ownerProfilePath } = await import("$lib/server/agent/prompts/ownerProfile.js");

test.after(() => rmSync(dataDir, { recursive: true, force: true }));

async function get(): Promise<{ status: number; payload: any }> {
  const response = await GET({} as any);
  return { status: response.status, payload: await response.json() };
}

async function put(body: unknown): Promise<{ status: number; payload: any }> {
  const response = await PUT({ request: new Request("http://isolated.invalid/api/desktop/owner-profile", { method: "PUT", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }) } as any);
  return { status: response.status, payload: await response.json() };
}

test("an unset name reads as empty before anything is written", async () => {
  assert.deepEqual(await get(), { status: 200, payload: { ok: true, name: "" } });
});

test("saving the name writes the structured block into the global USER.md", async () => {
  assert.deepEqual(await put({ name: "Voldemomo" }), { status: 200, payload: { ok: true, name: "Voldemomo" } });
  assert.deepEqual((await get()).payload, { ok: true, name: "Voldemomo" });
  const file = readFileSync(ownerProfilePath(dataDir), "utf8");
  assert.match(file, /<!-- molibot:owner-profile:start -->\n- 称呼：Voldemomo\n<!-- molibot:owner-profile:end -->/);
  // The rest of the file stays a normal USER.md.
  assert.match(file, /^---\ntitle:/);
  assert.match(file, /# USER\.md/);
});

test("a later save replaces the block instead of stacking another one", async () => {
  await put({ name: "Ada" });
  const file = readFileSync(ownerProfilePath(dataDir), "utf8");
  assert.equal(file.match(/molibot:owner-profile:start/g)?.length, 1);
  assert.match(file, /- 称呼：Ada/);
  const prose = `${file}\n## 我加的段\n\n- 不要动我\n`;
  writeFileSync(ownerProfilePath(dataDir), prose, "utf8");
  await put({ name: "顾思" });
  assert.match(readFileSync(ownerProfilePath(dataDir), "utf8"), /## 我加的段\n\n- 不要动我/);
});

test("clearing the field empties the name without deleting the owner's prose", async () => {
  assert.equal((await put({ name: "  " })).payload.name, "");
  assert.equal((await get()).payload.name, "");
  assert.match(readFileSync(ownerProfilePath(dataDir), "utf8"), /不要动我/);
});

test("a missing or non-string name is rejected without touching the file", async () => {
  const before = readFileSync(ownerProfilePath(dataDir), "utf8");
  assert.equal((await put({})).status, 400);
  assert.equal((await put({ name: 42 })).status, 400);
  assert.equal(readFileSync(ownerProfilePath(dataDir), "utf8"), before);
  assert.equal(existsSync(ownerProfilePath(dataDir)), true);
});
