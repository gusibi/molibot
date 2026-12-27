import assert from "node:assert/strict";
import test from "node:test";
import { flattenSkillFrontmatter } from "$lib/server/skills/frontmatterView.js";

test("frontmatter display expands nested maps to dotted keys and keeps scalars", () => {
  const rows = flattenSkillFrontmatter({
    name: "pdf",
    description: "Work with PDFs",
    metadata: JSON.stringify({ openclaw: { emoji: "📄" } }),
    aliases: JSON.stringify(["doc", "paper"])
  });

  assert.deepEqual(rows, [
    { key: "name", value: "pdf" },
    { key: "description", value: "Work with PDFs" },
    { key: "metadata.openclaw.emoji", value: "📄" },
    { key: "aliases", value: "doc, paper" }
  ]);
});
