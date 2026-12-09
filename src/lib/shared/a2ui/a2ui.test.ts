import assert from "node:assert/strict";
import test from "node:test";
import {
  miniAppCardToA2uiSurface,
  renderA2uiSurfaceToMarkdown,
  sanitizeA2uiSurface,
  turnFilesToA2uiSurface
} from "./index.js";

test("sanitizeA2uiSurface accepts a valid multi-component surface and strips unreachable nodes", () => {
  const surface = sanitizeA2uiSurface({
    surfaceId: "summary-1",
    title: "Release overview",
    subtitle: "Build 0.9.84 metrics",
    root: "layout",
    components: {
      layout: { type: "stack", direction: "vertical", gap: "md", children: ["kpis", "details", "missing"] },
      kpis: { type: "grid", columns: 2, children: ["m1", "m2"] },
      m1: { type: "metric", label: "Pass rate", value: "99.4%", delta: "+0.6%", tone: "positive" },
      m2: { type: "metric", label: "Latency", value: "142ms", caption: "p95" },
      details: {
        type: "table",
        columns: [
          { key: "suite", label: "Suite" },
          { key: "duration", label: "Duration", align: "right", mono: true }
        ],
        rows: [
          { suite: "desktop", duration: "1.8s" },
          { suite: "server", duration: "3.2s" }
        ]
      },
      orphan: { type: "text", content: "should be dropped" }
    }
  });

  assert.ok(surface);
  assert.equal(surface.version, "a2ui/1.0");
  assert.equal(surface.root, "layout");
  assert.deepEqual(Object.keys(surface.components).sort(), ["details", "kpis", "layout", "m1", "m2"]);
  assert.equal(surface.components.layout?.type, "stack");
  if (surface.components.layout?.type === "stack") {
    assert.deepEqual(surface.components.layout.children, ["kpis", "details"]);
  }
});

test("sanitizeA2uiSurface rejects cyclic graphs and unknown root types", () => {
  const cyclic = sanitizeA2uiSurface({
    surfaceId: "loop",
    root: "a",
    components: {
      a: { type: "stack", children: ["b"] },
      b: { type: "stack", children: ["a"] }
    }
  });
  assert.equal(cyclic, null);

  const unknown = sanitizeA2uiSurface({
    surfaceId: "bad",
    root: "a",
    components: {
      a: { type: "script_tag", html: "<script>alert(1)</script>" }
    }
  });
  assert.equal(unknown, null);
});

test("renderA2uiSurfaceToMarkdown produces clean GFM for non-web channels", () => {
  const surface = sanitizeA2uiSurface({
    surfaceId: "report",
    title: "Weekly status",
    root: "root",
    components: {
      root: { type: "stack", children: ["m1", "tbl", "tl", "note"] },
      m1: { type: "metric", label: "Merged PRs", value: "14", delta: "+3" },
      tbl: {
        type: "table",
        columns: [
          { key: "name", label: "Module" },
          { key: "status", label: "Status", align: "right" }
        ],
        rows: [{ name: "a2ui", status: "ready" }]
      },
      tl: {
        type: "timeline",
        items: [
          { title: "Schema", status: "done", meta: "10:00" },
          { title: "Renderer", status: "active" }
        ]
      },
      note: { type: "callout", title: "Heads up", body: "Markdown fallback works everywhere." }
    }
  });
  assert.ok(surface);

  const md = renderA2uiSurfaceToMarkdown(surface);
  assert.match(md, /### Weekly status/);
  assert.match(md, /- \*\*Merged PRs\*\*: 14 \(\+3\)/);
  assert.match(md, /\| Module \| Status \|/);
  assert.match(md, /\| a2ui \| ready \|/);
  assert.match(md, /- \[x\] \*\*Schema\*\* \(10:00\)/);
  assert.match(md, /> \*\*Heads up\*\*\n> Markdown fallback works everywhere\./);
});

test("adapters convert MiniAppResultCard and TurnFiles into valid A2UI surfaces", () => {
  const miniApp = miniAppCardToA2uiSurface({
    icon: "calendar",
    title: "Standup",
    subtitle: "Today 10:00",
    fields: [{ label: "Room", value: "3F-A" }],
    link: "molibot://miniapp/cal/event/1"
  });
  assert.equal(miniApp.components.root?.type, "miniapp_card");
  assert.match(renderA2uiSurfaceToMarkdown(miniApp), /\*\*Standup\*\* — Today 10:00/);

  const files = turnFilesToA2uiSurface([
    { key: "project:src/a.ts", path: "src/a.ts", name: "a.ts", action: "modified", source: "project" }
  ]);
  assert.ok(files);
  assert.equal(files.components.root?.type, "file_list");
  assert.match(renderA2uiSurfaceToMarkdown(files), /`src\/a\.ts` \(modified\)/);
  assert.equal(turnFilesToA2uiSurface([]), null);
});

test("chart component sanitizes numeric strings and degrades to GFM table in Markdown", () => {
  const surface = sanitizeA2uiSurface({
    surfaceId: "gdp-chart",
    title: "US Nominal GDP",
    root: "c1",
    components: {
      c1: {
        type: "chart",
        kind: "bar",
        title: "2015-2024",
        unit: "T USD",
        labels: ["2022", "2023", "2024"],
        series: [{ name: "GDP", values: ["26.05", 27.81, 29.3], tone: "accent" }],
        showValues: true
      }
    }
  });
  assert.ok(surface);
  assert.equal(surface.components.c1?.type, "chart");
  if (surface.components.c1?.type === "chart") {
    assert.deepEqual(surface.components.c1.series[0]?.values, [26.05, 27.81, 29.3]);
  }
  const md = renderA2uiSurfaceToMarkdown(surface);
  assert.match(md, /#### 2015-2024 \(T USD\)/);
  assert.match(md, /\| 2024 \| 29\.3 \|/);
});
