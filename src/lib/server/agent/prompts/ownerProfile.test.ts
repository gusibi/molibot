import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  OWNER_PROFILE_BLOCK_END,
  OWNER_PROFILE_BLOCK_START,
  ownerProfilePath,
  parseOwnerDisplayName,
  readOwnerDisplayName,
  upsertOwnerProfileBlock,
  writeOwnerDisplayName
} from "./ownerProfile.js";

test("reads the owner's labeled name from older USER.md files", () => {
  assert.equal(parseOwnerDisplayName("- 昵称: Voldemomo"), "Voldemomo");
  assert.equal(parseOwnerDisplayName("- 称呼：顾思"), "顾思");
  assert.equal(parseOwnerDisplayName("## 基本信息\n\n- 名字: Alex Chen"), "Alex Chen");
  // Onboarding writes this inside its marker section.
  assert.equal(parseOwnerDisplayName("<!-- molibot:onboarding:start -->\nPreferred name: 老大\n<!-- molibot:onboarding:end -->"), "老大");
  assert.equal(parseOwnerDisplayName("**Preferred name:** Ada"), "Ada");
  assert.equal(parseOwnerDisplayName("Preferred name: `momo`"), "momo");
});

test("never turns unrelated USER.md content into a name", () => {
  assert.equal(parseOwnerDisplayName(""), null);
  assert.equal(parseOwnerDisplayName("# USER.md\n\n## 协作关键信息\n\n- user_id: `7706709760`"), null);
  assert.equal(parseOwnerDisplayName("- 宠物：八哥犬，名字“魔魔”"), null);
  assert.equal(parseOwnerDisplayName("- 决策方式：用户拍板，Moli 负责落地"), null);
  assert.equal(parseOwnerDisplayName("title: \"User Profile\""), null);
  assert.equal(parseOwnerDisplayName("Preferred name: Not specified"), null);
  assert.equal(parseOwnerDisplayName("- 称呼："), null);
});

test("the structured block wins over older labelled lines, including when cleared", () => {
  const content = [
    "# USER.md",
    "",
    "- 昵称: OldName",
    "",
    OWNER_PROFILE_BLOCK_START,
    "- 称呼：NewName",
    OWNER_PROFILE_BLOCK_END,
    "",
    "- 称呼：HeaderName"
  ].join("\n");
  assert.equal(parseOwnerDisplayName(content), "NewName");
  // Clearing the field must not resurrect a hand-written line elsewhere in the file.
  const cleared = content.replace("- 称呼：NewName", "- 称呼：");
  assert.equal(parseOwnerDisplayName(cleared), null);
});

test("upserting the block preserves prose, frontmatter and metadata", () => {
  const original = '---\ntitle: "User Profile"\n---\n\n# USER.md\n\n- 昵称: Voldemomo\n\n## 协作\n\n- 直接\n\n---\nlast_updated: 2026-03-26\nowner: user\n';
  const written = upsertOwnerProfileBlock(original, "  顾思  ");
  assert.match(written, /# USER\.md\n\n<!-- molibot:owner-profile:start -->\n- 称呼：顾思\n<!-- molibot:owner-profile:end -->\n/);
  assert.match(written, /## 协作\n\n- 直接/);
  assert.match(written, /last_updated: 2026-03-26\nowner: user/);
  assert.equal(parseOwnerDisplayName(written), "顾思");

  const replaced = upsertOwnerProfileBlock(written, "Ada");
  assert.equal((replaced.match(/molibot:owner-profile:start/g) ?? []).length, 1);
  assert.equal(parseOwnerDisplayName(replaced), "Ada");

  // Newlines and comment markers cannot break the block.
  assert.equal(parseOwnerDisplayName(upsertOwnerProfileBlock("", "Ada\n<!-- x -->")), "Ada x");
});

test("reads and writes USER.md in the global profile layer only", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "molibot-owner-profile-"));
  try {
    assert.equal(readOwnerDisplayName(dataDir), null);
    assert.equal(writeOwnerDisplayName("Voldemomo", dataDir), "Voldemomo");
    assert.equal(readOwnerDisplayName(dataDir), "Voldemomo");

    // A later write replaces the block instead of appending another one.
    assert.equal(writeOwnerDisplayName("Voldemomo II", dataDir), "Voldemomo II");
    assert.equal(readOwnerDisplayName(dataDir), "Voldemomo II");
    assert.match(ownerProfilePath(dataDir), /agents[\\/]default[\\/]USER\.md$/);

    // The file stays a normal USER.md: defaults exist and the owner's prose survives.
    writeFileSync(ownerProfilePath(dataDir), `${readFile(dataDir)}\n## 附加\n\n- 保留我\n`, "utf8");
    assert.equal(writeOwnerDisplayName("", dataDir), "");
    assert.equal(readOwnerDisplayName(dataDir), null);
    assert.match(readFile(dataDir), /保留我/);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

function readFile(dataDir: string): string {
  return readFileSync(ownerProfilePath(dataDir), "utf8");
}
