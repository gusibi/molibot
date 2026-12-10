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

test("tier 1-3 components sanitize safely, drop unsafe URLs, and render clean Markdown fallbacks", () => {
  const surface = sanitizeA2uiSurface({
    surfaceId: "full-catalog",
    title: "Catalog Demo",
    root: "root",
    components: {
      root: {
        type: "stack",
        children: [
          "m1",
          "prog",
          "pie",
          "area",
          "cmp",
          "acc",
          "tags",
          "links",
          "agenda",
          "imgs",
          "entity",
          "follow",
          "picker",
          "btns"
        ]
      },
      m1: { type: "metric", label: "MRR", value: "$42k", delta: "+12%", sparkline: [30, 34, 38, 42] },
      prog: { type: "progress", variant: "gauge", label: "Quota", value: 78, max: 100, tone: "positive" },
      pie: { type: "chart", kind: "pie", title: "Mix", labels: ["Web", "Desktop"], series: [{ name: "Share", values: [35, 65] }] },
      area: { type: "chart", kind: "area", title: "Trend", labels: ["Mon", "Tue"], series: [{ name: "Visits", values: [10, 22] }] },
      cmp: {
        type: "comparison",
        items: [
          { id: "a", title: "Plan A", badge: "Best", highlight: true },
          { id: "b", title: "Plan B" }
        ],
        rows: [{ label: "Offline", values: { a: true, b: false } }]
      },
      acc: {
        type: "accordion",
        items: [
          { id: "q1", title: "Nested", child: "acc_body", defaultOpen: true },
          { id: "q2", title: "Inline", body: "Plain explanation" }
        ]
      },
      acc_body: { type: "text", content: "Nested content" },
      tags: { type: "tag_list", items: [{ label: "TypeScript", tone: "accent" }, "Svelte 5"] },
      links: {
        type: "link_card",
        items: [
          { title: "CopilotKit", url: "https://a2ui.open.bot/components", description: "Catalog" },
          { title: "Bad", url: "javascript:alert(1)" }
        ]
      },
      agenda: {
        type: "agenda",
        items: [{ time: "09:30", title: "Design Review", location: "Room 3A", attendees: ["Ada", "Lin"], status: "active" }]
      },
      imgs: {
        type: "image_grid",
        columns: 2,
        items: [
          { src: "https://example.com/a.png", alt: "Preview A", caption: "First" },
          { src: "javascript:alert(2)", alt: "Blocked" }
        ]
      },
      entity: {
        type: "entity_card",
        title: "Molibot",
        subtitle: "Personal Assistant",
        badge: "Active",
        tags: ["Local"],
        fields: [{ label: "Version", value: "2.9.85", mono: true }]
      },
      follow: {
        type: "follow_up",
        label: "Next steps",
        items: [{ label: "Compare pricing", prompt: "Compare pricing for Plan A and Plan B" }]
      },
      picker: {
        type: "choice_picker",
        label: "Pick focus",
        multiple: true,
        options: [
          { id: "ui", label: "UI" },
          { id: "perf", label: "Performance" }
        ],
        defaultSelected: ["ui"]
      },
      btns: {
        type: "button_group",
        buttons: [
          { id: "go", label: "Approve", variant: "primary", prompt: "Proceed with Plan A" },
          { id: "bad", label: "Unsafe", url: "javascript:void(0)" }
        ]
      }
    }
  });

  assert.ok(surface);
  assert.equal(surface.components.m1?.type, "metric");
  if (surface.components.m1?.type === "metric") {
    assert.deepEqual(surface.components.m1.sparkline, [30, 34, 38, 42]);
  }
  assert.equal(surface.components.links?.type, "link_card");
  if (surface.components.links?.type === "link_card") {
    assert.equal(surface.components.links.items.length, 1);
    assert.equal(surface.components.links.items[0]?.domain, "a2ui.open.bot");
  }
  assert.equal(surface.components.imgs?.type, "image_grid");
  if (surface.components.imgs?.type === "image_grid") {
    assert.equal(surface.components.imgs.items.length, 1);
  }
  assert.equal(surface.components.btns?.type, "button_group");
  if (surface.components.btns?.type === "button_group") {
    assert.equal(surface.components.btns.buttons.length, 1);
  }

  const md = renderA2uiSurfaceToMarkdown(surface);
  assert.match(md, /Quota\*\*: 78%/);
  assert.match(md, /\| Offline \| ✓ \| ✗ \|/);
  assert.match(md, /Nested content/);
  assert.match(md, /\[CopilotKit\]\(https:\/\/a2ui\.open\.bot\/components\)/);
  assert.match(md, /\*\*09:30\*\* Design Review @ Room 3A/);
  assert.match(md, /\[Approve\]/);
});

test("server macros expand into standard A2UI components keeping the macro id at root", () => {
  const surface = sanitizeA2uiSurface({
    surfaceId: "macro-demo",
    title: "Trip & Weather",
    root: "root",
    components: {
      root: { type: "stack", children: ["flt", "prod", "wx", "kpi"] },
      flt: {
        type: "flight_card",
        airline: "Pacific Air",
        flightNumber: "PA 214",
        fromCode: "SFO",
        toCode: "JFK",
        departTime: "07:15",
        arriveTime: "15:52",
        duration: "5h 37m",
        stops: 0,
        price: "$289",
        badge: "Cheapest",
        actionLabel: "Select flight"
      },
      prod: {
        type: "product_card",
        name: "Studio Headphones",
        price: "$249",
        compareAt: "$329",
        rating: 4.6,
        reviews: 2184,
        badge: "Best seller",
        specs: ["ANC", "40h battery"],
        actionLabel: "Choose"
      },
      wx: {
        type: "weather_report",
        location: "Lisbon",
        temperature: "22°C",
        condition: "Sunny",
        high: "24°C",
        low: "16°C",
        hourly: { labels: ["09:00", "12:00", "15:00"], values: [18, 22, 24] },
        daily: [{ day: "Thu", condition: "Sunny", high: "24°C", low: "16°C" }]
      },
      kpi: {
        type: "kpi_dashboard",
        metrics: [
          { label: "Active", value: "1,240", delta: "+8%" },
          { label: "Errors", value: "0.2%", tone: "positive" }
        ],
        note: "All systems healthy."
      }
    }
  });

  assert.ok(surface);
  // Dedicated domain cards stay first-class; macros expand into standard nodes keeping their root id.
  assert.equal(surface.components.flt?.type, "flight_card");
  assert.equal(surface.components.prod?.type, "product_card");
  assert.equal(surface.components.wx?.type, "weather_card");
  assert.equal(surface.components.kpi?.type, "stack");
  assert.equal(surface.components.kpi__grid_1?.type, "grid");
  assert.equal(surface.components.kpi__callout_1?.type, "callout");
  if (surface.components.wx?.type === "weather_card") {
    assert.equal(surface.components.wx.hourly?.length, 3);
    assert.equal(surface.components.wx.daily?.[0]?.low, 16);
    assert.equal(surface.components.wx.daily?.[0]?.high, 24);
  }

  const md = renderA2uiSurfaceToMarkdown(surface);
  assert.match(md, /Pacific Air PA 214.*SFO → JFK/);
  assert.match(md, /Studio Headphones/);
  assert.match(md, /Lisbon/);
  assert.match(md, /All systems healthy\./);
});
