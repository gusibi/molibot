import assert from "node:assert/strict";
import test from "node:test";
import { droppedFiles, isFileDrag } from "./composerDrop";

test("text and link drags keep the textarea's native drop behavior", () => {
  assert.equal(isFileDrag({ types: ["text/plain"] }), false);
  assert.equal(isFileDrag({ types: ["text/uri-list", "text/plain"] }), false);
  assert.equal(isFileDrag({}), false);
  assert.equal(isFileDrag(null), false);
});

test("file drags are recognized and empty entries are skipped", () => {
  assert.equal(isFileDrag({ types: ["Files"] }), true);
  const note = new File(["hello"], "note.txt", { type: "text/plain" });
  const screenshot = new File(["png"], "shot.png", { type: "image/png" });
  // A folder arrives as a zero-byte entry.
  const folder = new File([], "Assets", { type: "" });
  assert.deepEqual(droppedFiles({ files: [note, folder, screenshot] }), [note, screenshot]);
  assert.deepEqual(droppedFiles(null), []);
});
