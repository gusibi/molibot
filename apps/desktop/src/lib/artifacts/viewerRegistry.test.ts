import test from "node:test";
import assert from "node:assert/strict";
import {
  matchViewer,
  isInlineViewer,
  isRenderableArtifact,
  needsTextContent,
  hasSourceToggle,
  isTemplateDocument,
  type ArtifactMeta
} from "./viewerRegistry";
import { shouldOpenArtifactAsDiff } from "./artifactOpenMode";

function meta(name: string, overrides: Partial<ArtifactMeta> = {}): ArtifactMeta {
  return { name, scope: "project", ...overrides };
}

test("image / audio / video / pdf map to the media viewer", () => {
  assert.equal(matchViewer(meta("photo.png")), "media");
  assert.equal(matchViewer(meta("song.mp3")), "media");
  assert.equal(matchViewer(meta("clip.mp4")), "media");
  assert.equal(matchViewer(meta("doc.pdf")), "media");
});

test("svg gets its own viewer so the source stays one toggle away", () => {
  // Ahead of the media check: SVG's MIME is `image/svg+xml`, so a plain media
  // dispatch would render it with no way back to the markup.
  assert.equal(matchViewer(meta("logo.svg")), "svg");
  assert.equal(matchViewer(meta("logo.svg", { mimeType: "image/svg+xml" })), "svg");
  assert.equal(matchViewer(meta("logo.svg", { mimeType: "" })), "svg");
});

test("markdown and json get structured viewers, other text stays source", () => {
  assert.equal(matchViewer(meta("readme.md")), "markdown");
  assert.equal(matchViewer(meta("readme.markdown")), "markdown");
  assert.equal(matchViewer(meta("data.json")), "json");
  assert.equal(matchViewer(meta("app.ts")), "code");
  assert.equal(matchViewer(meta("style.css")), "code");
  assert.equal(matchViewer(meta("notes.txt")), "code");
  assert.equal(matchViewer(meta("config.yaml")), "code");
});

test("a declared markdown/json MIME reaches its viewer without a matching extension", () => {
  assert.equal(matchViewer(meta("notes", { mimeType: "text/markdown" })), "markdown");
  assert.equal(matchViewer(meta("payload", { mimeType: "application/json" })), "json");
});

test("CSV and TSV map to the table viewer", () => {
  assert.equal(matchViewer(meta("rows.csv")), "csv");
  assert.equal(matchViewer(meta("rows.tsv")), "csv");
  assert.equal(matchViewer(meta("rows.csv", { mimeType: "text/csv" })), "csv");
});

test("XLSX workbooks map to the spreadsheet viewer", () => {
  assert.equal(matchViewer(meta("legacy.xls")), "spreadsheet");
  assert.equal(matchViewer(meta("rows.xlsx")), "spreadsheet");
  assert.equal(
    matchViewer(meta("rows", { mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })),
    "spreadsheet"
  );
});

test("HTML maps to the sandboxed preview viewer, not source", () => {
  assert.equal(matchViewer(meta("page.html")), "html");
  assert.equal(matchViewer(meta("page.htm")), "html");
  assert.equal(matchViewer(meta("page.xhtml")), "html");
  // An empty declared MIME does not downgrade an HTML file to source.
  assert.equal(matchViewer(meta("page.html", { mimeType: "" })), "html");
});

test("written HTML artifacts open rendered while other writes open as diffs", () => {
  assert.equal(shouldOpenArtifactAsDiff("report.html", true), false);
  assert.equal(shouldOpenArtifactAsDiff("nested/PAGE.HTM", true), false);
  assert.equal(shouldOpenArtifactAsDiff("page.xhtml", true), false);
  assert.equal(shouldOpenArtifactAsDiff("src/app.ts", true), true);
  assert.equal(shouldOpenArtifactAsDiff("report.html", false), false);
});

test("Office formats without an inline viewer fall through to the system card", () => {
  assert.equal(matchViewer(meta("legacy.ppt")), "system");
  assert.equal(matchViewer(meta("blob.unknownext")), "system");
});

test("PPTX presentations map to the presentation viewer", () => {
  assert.equal(matchViewer(meta("deck.pptx")), "pptx");
  assert.equal(
    matchViewer(meta("deck", { mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" })),
    "pptx"
  );
});

test("DOCX documents map to the document viewer", () => {
  assert.equal(matchViewer(meta("report.docx")), "docx");
  assert.equal(matchViewer(meta("report", { mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })), "docx");
});

test("text dotfiles such as .gitignore open as code, not the system card (issue #31 bug 3)", () => {
  // extensionOf treats the whole filename as the extension (`.gitignore` ->
  // ext `.gitignore`), so without shared text-dotfile recognition these fell
  // through to "binary" -> "system" and the panel showed no contents.
  assert.equal(matchViewer(meta(".gitignore")), "code");
  assert.equal(matchViewer(meta(".gitattributes")), "code");
  assert.equal(matchViewer(meta(".dockerignore")), "code");
  assert.equal(matchViewer(meta(".editorconfig")), "code");
  assert.equal(matchViewer(meta(".npmrc")), "code");
  // A binary dotfile still gets the system card.
  assert.equal(matchViewer(meta(".DS_Store")), "system");
});

test("server-decoded text overrides the unknown-extension binary guess", () => {
  // The Project inspection API classifies content by bytes; an extension-less
  // or unusual-extension text file (`.env.example`, `go.mod`, `go.sum`,
  // `Makefile`) must open as source instead of landing on a system card.
  for (const name of [".env.example", "go.mod", "go.sum", "Makefile", "notes.custom"]) {
    assert.equal(matchViewer(meta(name), { status: "text" }), "code", `${name} decoded as text must open as code`);
    assert.equal(matchViewer(meta(name), { status: "binary" }), "system", `${name} decoded as binary stays on the card`);
    assert.equal(matchViewer(meta(name), { status: "oversized" }), "system", `${name} past the ceiling stays on the card`);
    // Without server detection (Session scope) the name guess is unchanged.
    assert.equal(matchViewer(meta(name)), "system", `${name} without a preview keeps the name-based guess`);
  }
  // Office extensions whose bytes turn out to be plain text (e.g. RTF source)
  // are also readable as source rather than a dead-end card.
  assert.equal(matchViewer(meta("notes.rtf"), { status: "text" }), "code");
  assert.equal(matchViewer(meta("notes.rtf"), { status: "binary" }), "system");
});

test("empty declared MIME falls back to the extension, not to a plain file", () => {
  // Pitfall #26e: the WebView hands over an empty File.type for drag-and-drop
  // and unknown formats. A screenshot must still reach the media viewer.
  assert.equal(matchViewer(meta("screenshot.png", { mimeType: "" })), "media");
  assert.equal(matchViewer(meta("screenshot.png", { mimeType: "application/octet-stream" })), "media");
  assert.equal(matchViewer(meta("voice.m4a", { mimeType: "" })), "media");
  assert.equal(matchViewer(meta("clip.mov", { mimeType: "" })), "media");
});

test("declared MIME wins over a misleading extension", () => {
  assert.equal(matchViewer(meta("data.bin", { mimeType: "image/png" })), "media");
  assert.equal(matchViewer(meta("payload.dat", { mimeType: "application/pdf" })), "media");
  assert.equal(matchViewer(meta("payload.dat", { mimeType: "text/csv" })), "csv");
});

test("project and session scopes dispatch identically", () => {
  // The scope only affects the action bar / @-reference target, never the viewer.
  for (const name of ["photo.png", "app.ts", "doc.pdf", "report.docx", "deck.pptx", "logo.svg"]) {
    assert.equal(
      matchViewer(meta(name, { scope: "project" })),
      matchViewer(meta(name, { scope: "session" })),
      `${name} should dispatch the same viewer in both scopes`
    );
  }
});

test("isInlineViewer flags everything except the system card", () => {
  assert.equal(isInlineViewer("code"), true);
  assert.equal(isInlineViewer("media"), true);
  assert.equal(isInlineViewer("markdown"), true);
  assert.equal(isInlineViewer("json"), true);
  assert.equal(isInlineViewer("svg"), true);
  assert.equal(isInlineViewer("spreadsheet"), true);
  assert.equal(isInlineViewer("docx"), true);
  assert.equal(isInlineViewer("pptx"), true);
  assert.equal(isInlineViewer("system"), false);
});

test("needsTextContent covers exactly the viewers that render decoded text", () => {
  // media/html stream bytes through a URL; system renders no content at all.
  for (const viewer of ["code", "csv", "markdown", "json", "svg"] as const) {
    assert.equal(needsTextContent(viewer), true, `${viewer} needs text`);
  }
  for (const viewer of ["media", "html", "spreadsheet", "docx", "pptx", "system", "diff"] as const) {
    assert.equal(needsTextContent(viewer), false, `${viewer} must not need text`);
  }
});

test("hasSourceToggle is a registry fact, not a template condition", () => {
  assert.equal(hasSourceToggle("markdown"), true);
  assert.equal(hasSourceToggle("svg"), true);
  // HTML joins so a template partial can fall back to readable source.
  assert.equal(hasSourceToggle("html"), true);
  // CSV owns its own Table/Raw switch inside the viewer.
  assert.equal(hasSourceToggle("csv"), false);
  assert.equal(hasSourceToggle("code"), false);
});

test("template directives mark an HTML document as source, not a page", () => {
  assert.equal(isTemplateDocument('{{- if or (.Params.mermaid) (.Site.Params.mermaid) -}}'), true);
  assert.equal(isTemplateDocument("{% extends \"base.html\" %}"), true);
  assert.equal(isTemplateDocument("<%= user.name %>"), true);
  assert.equal(isTemplateDocument("<?php echo $title; ?>"), true);
  assert.equal(isTemplateDocument("<?= $title ?>"), true);
  // A directive only counts in the head window; deep in the body it is a page
  // that merely prints braces.
  const pad = "<!doctype html><html><head><title>t</title></head><body>" + "x".repeat(5000);
  assert.equal(isTemplateDocument(`${pad}{{ next }}`), false);
  assert.equal(isTemplateDocument("<!doctype html><html><head></head><body><p>hi</p></body></html>"), false);
  assert.equal(isTemplateDocument(""), false);
});

test("isRenderableArtifact identifies rich preview artifacts for auto-preview", () => {
  assert.equal(isRenderableArtifact("index.html"), true);
  assert.equal(isRenderableArtifact("report.md"), true);
  assert.equal(isRenderableArtifact("chart.png"), true);
  assert.equal(isRenderableArtifact("vector.svg"), true);
  assert.equal(isRenderableArtifact("data.csv"), true);
  assert.equal(isRenderableArtifact("table.xlsx"), true);
  assert.equal(isRenderableArtifact("document.docx"), true);
  assert.equal(isRenderableArtifact("slides.pptx"), true);
  assert.equal(isRenderableArtifact("doc.pdf"), true);
  assert.equal(isRenderableArtifact("summary.json"), true);
  assert.equal(isRenderableArtifact("main.ts"), false);
  assert.equal(isRenderableArtifact("Cargo.toml"), false);
  assert.equal(isRenderableArtifact("random.bin"), false);
});
