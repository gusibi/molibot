import test from "node:test";
import assert from "node:assert/strict";
import {
  availableSessionCategories,
  classifySessionFileCategory,
  filterSessionFiles,
  isImageThumbnailCandidate,
  splitProjectGitEntries
} from "./filePanelHelpers";

const makeFile = (
  id: string,
  original: string,
  mediaType: "image" | "video" | "audio" | "file" = "file",
  createdAt = "2026-12-23T10:00:00Z",
  size = 1024
) => ({
  id,
  origin: "generated" as const,
  original,
  local: `uploads/${original}`,
  mediaType,
  size,
  createdAt
});

test("classifySessionFileCategory groups html, images, docs, media, and code intuitively", () => {
  assert.equal(classifySessionFileCategory(makeFile("1", "code-art.html")), "web");
  assert.equal(classifySessionFileCategory(makeFile("2", "chart.svg")), "web");
  assert.equal(classifySessionFileCategory(makeFile("3", "photo.png", "image")), "image");
  assert.equal(classifySessionFileCategory(makeFile("4", "report.md")), "doc");
  assert.equal(classifySessionFileCategory(makeFile("5", "sheet.xlsx")), "doc");
  assert.equal(classifySessionFileCategory(makeFile("6", "clip.mp4", "video")), "media");
  assert.equal(classifySessionFileCategory(makeFile("7", "main.ts")), "code");
});

test("availableSessionCategories stays hidden for <= 5 files and omits empty categories", () => {
  const few = [makeFile("1", "a.html"), makeFile("2", "b.png", "image")];
  assert.deepEqual(availableSessionCategories(few), []);

  const many = [
    makeFile("1", "a.html"),
    makeFile("2", "b.png", "image"),
    makeFile("3", "c.png", "image"),
    makeFile("4", "d.md"),
    makeFile("5", "e.md"),
    makeFile("6", "f.html")
  ];
  assert.deepEqual(availableSessionCategories(many), ["all", "web", "image", "doc"]);
});

test("filterSessionFiles filters by category/query and sorts newest first", () => {
  const files = [
    makeFile("1", "old.html", "file", "2026-12-23T08:00:00Z"),
    makeFile("2", "new-art.html", "file", "2026-12-23T12:00:00Z"),
    makeFile("3", "pic.png", "image", "2026-12-23T11:00:00Z")
  ];
  const webs = filterSessionFiles(files, "web", "");
  assert.deepEqual(
    webs.map((f) => f.id),
    ["2", "1"]
  );
  assert.deepEqual(
    filterSessionFiles(files, "all", "art").map((f) => f.id),
    ["2"]
  );
});

test("isImageThumbnailCandidate respects image types and size cap", () => {
  assert.equal(isImageThumbnailCandidate(makeFile("1", "a.png", "image", undefined, 200_000)), true);
  assert.equal(isImageThumbnailCandidate(makeFile("2", "huge.png", "image", undefined, 9_000_000)), false);
  assert.equal(isImageThumbnailCandidate(makeFile("3", "a.html", "file", undefined, 1024)), false);
});

test("splitProjectGitEntries separates session changes from other dirty files", () => {
  const entries = [{ path: "a.md" }, { path: "b.md" }, { path: "c.md" }];
  const { sessionEntries, otherEntries } = splitProjectGitEntries(entries, new Set(["b.md"]));
  assert.deepEqual(sessionEntries, [{ path: "b.md" }]);
  assert.deepEqual(otherEntries, [{ path: "a.md" }, { path: "c.md" }]);
});
