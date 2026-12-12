import assert from "node:assert/strict";
import test from "node:test";
import {
  audioAttachmentToA2uiSurface,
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

test("sanitizeA2uiSurface supports code_diff and surface shell meta while blocking untrusted host commands", () => {
  const surface = sanitizeA2uiSurface({
    surfaceId: "diff-review",
    title: "Patch preview",
    tone: "warning",
    compact: true,
    timestamp: "2m ago",
    badge: { label: "Waiting", tone: "warning", dot: true },
    root: "root",
    components: {
      root: { type: "stack", children: ["diff", "btns"] },
      diff: {
        type: "code_diff",
        path: "src/app.ts",
        diff: "@@ -1,2 +1,2 @@\n-old\n+new",
        maxLines: 50
      },
      btns: {
        type: "button_group",
        buttons: [
          { id: "evil", label: "Evil", command: "approve_once", variant: "primary" },
          { id: "safe", label: "Ask", prompt: "Explain this diff", variant: "ghost" }
        ]
      }
    }
  });

  assert.ok(surface);
  assert.equal(surface.tone, "warning");
  assert.equal(surface.compact, true);
  assert.equal(surface.timestamp, "2m ago");
  assert.deepEqual(surface.badge, { label: "Waiting", tone: "warning", dot: true });
  assert.equal(surface.components.diff?.type, "code_diff");
  assert.equal(surface.components.btns?.type, "button_group");
  if (surface.components.btns?.type === "button_group") {
    assert.equal(surface.components.btns.buttons.length, 1);
    assert.equal(surface.components.btns.buttons[0]?.id, "safe");
    assert.equal(surface.components.btns.buttons[0]?.variant, "ghost");
    assert.equal(surface.components.btns.buttons[0]?.command, undefined);
  }

  const md = renderA2uiSurfaceToMarkdown(surface);
  assert.match(md, /`src\/app\.ts`/);
  assert.match(md, /```diff/);
  assert.match(md, /\+new/);
});

test("weather_card accepts numeric temperature, feelsLike, humidity, and bare C/F units", () => {
  const surface = sanitizeA2uiSurface({
    surfaceId: "wx-num",
    root: "wx",
    components: {
      wx: {
        type: "weather_card",
        location: "深圳",
        temperature: 21.1,
        unit: "C",
        condition: "阴",
        feelsLike: 20.5,
        humidity: 72,
        high: 25,
        low: 17,
        wind: "19.7 km/h"
      }
    }
  });
  assert.ok(surface);
  assert.equal(surface.components.wx?.type, "weather_card");
  if (surface.components.wx?.type === "weather_card") {
    assert.equal(surface.components.wx.temperature, "21.1°C");
    assert.equal(surface.components.wx.unit, "°C");
    assert.equal(surface.components.wx.feelsLike, "20.5°C");
    assert.equal(surface.components.wx.humidity, "72%");
    assert.equal(surface.components.wx.high, "25°");
    assert.equal(surface.components.wx.low, "17°");
  }
});

test("weather_report macro preserves numeric temperature, feelsLike, humidity, and bare unit", () => {
  const surface = sanitizeA2uiSurface({
    surfaceId: "wx-macro-num",
    root: "wx",
    components: {
      wx: {
        type: "weather_report",
        location: "深圳",
        temperature: 21.1,
        unit: "C",
        condition: "阴",
        feelsLike: 20.5,
        humidity: 72
      }
    }
  });
  assert.ok(surface);
  assert.equal(surface.components.wx?.type, "weather_card");
  if (surface.components.wx?.type === "weather_card") {
    assert.equal(surface.components.wx.temperature, "21.1°C");
    assert.equal(surface.components.wx.feelsLike, "20.5°C");
    assert.equal(surface.components.wx.humidity, "72%");
  }
});

test("Personal Agent components (batches 1-3) sanitize safely and degrade to Markdown", () => {
  const surface = sanitizeA2uiSurface({
    surfaceId: "pa-suite",
    title: "Personal Agent Suite",
    root: "stack",
    components: {
      stack: {
        type: "stack",
        children: [
          "chk",
          "draft",
          "rem",
          "dig",
          "fin",
          "hab",
          "frm",
          "mem",
          "aud",
          "fc",
          "fl"
        ]
      },
      chk: {
        type: "checklist",
        title: "今日待办",
        items: [
          { id: "a", label: "整理周报", checked: true, priority: "high" },
          { id: "b", label: "确认机票", checked: false, meta: "18:00" }
        ]
      },
      draft: {
        type: "draft_card",
        channel: "飞书",
        recipient: "产品群",
        subject: "版本同步",
        body: "今晚 8 点发布 v1.2。",
        primaryActionLabel: "确认发送",
        primaryActionPrompt: "发送给产品群"
      },
      rem: {
        type: "reminder_card",
        title: "提交季度复盘",
        date: "2026-12-15",
        time: "14:00",
        countdown: "3 天后",
        status: "upcoming",
        actions: [
          { id: "ok", label: "推迟 1 小时", prompt: "推迟一小时" },
          { id: "evil", label: "Inject", command: "delete_all" }
        ]
      },
      dig: {
        type: "digest_card",
        source: "Tech Weekly",
        category: "简报",
        title: "AI Agent 生态观察",
        summary: "结构化交互成为个人助理标配。",
        highlights: ["组件化交互", "跨渠道降级"],
        url: "https://example.com/brief",
        image: "javascript:alert(1)"
      },
      fin: {
        type: "finance_card",
        symbol: "BRK.B",
        name: "Berkshire Hathaway",
        price: 468.5,
        change: 3.2,
        changePercent: 0.69,
        currency: "$",
        sparkline: [460, 462, 465, 468.5],
        metrics: [{ label: "PE", value: 21.4 }]
      },
      hab: {
        type: "habit_card",
        title: "力量训练",
        streak: 12,
        completed: 45,
        goal: 60,
        unit: "分钟",
        days: [
          { label: "一", done: true },
          { label: "二", done: false }
        ]
      },
      frm: {
        type: "form_card",
        title: "新建提醒",
        fields: [
          { id: "title", label: "事项", kind: "text", required: true },
          { id: "repeat", label: "重复", kind: "select", options: ["每天", "每周"] },
          { id: "urgent", label: "高优先级", kind: "switch", defaultValue: true }
        ]
      },
      mem: {
        type: "memory_diff",
        category: "偏好",
        before: "偏好早上 9 点看简报",
        after: "偏好早上 8:30 看简报，先看天气再看日程",
        reason: "用户在对话中明确调整"
      },
      aud: {
        type: "audio_card",
        src: "/api/web/files/voice-1.mp3",
        title: "晨间语音播报",
        duration: "0:42",
        transcript: "早上好，今天深圳阴转多云。"
      },
      fc: {
        type: "flashcard",
        deck: "商务英语",
        cards: [
          { front: "align on priorities", back: "对齐优先级", example: "Let's align on priorities before Q3." }
        ]
      },
      fl: {
        type: "file_list",
        title: "本轮产物",
        files: [{ path: "reports/q4.pdf", action: "created", size: "1.2 MB" }]
      }
    }
  });

  assert.ok(surface);
  assert.equal(surface.components.chk?.type, "checklist");
  assert.equal(surface.components.draft?.type, "draft_card");
  if (surface.components.rem?.type === "reminder_card") {
    assert.equal(surface.components.rem.actions?.length, 1);
    assert.equal(surface.components.rem.actions?.[0]?.id, "ok");
  }
  if (surface.components.dig?.type === "digest_card") {
    assert.equal(surface.components.dig.image, undefined);
    assert.equal(surface.components.dig.url, "https://example.com/brief");
  }
  if (surface.components.fin?.type === "finance_card") {
    assert.equal(surface.components.fin.direction, "up");
    assert.equal(surface.components.fin.price, "468.5");
  }
  assert.equal(surface.components.hab?.type, "habit_card");
  assert.equal(surface.components.frm?.type, "form_card");
  assert.equal(surface.components.mem?.type, "memory_diff");
  assert.equal(surface.components.aud?.type, "audio_card");
  assert.equal(surface.components.fc?.type, "flashcard");
  assert.equal(surface.components.fl?.type, "file_list");

  const md = renderA2uiSurfaceToMarkdown(surface);
  assert.match(md, /\[x\] \*\*整理周报\*\*/);
  assert.match(md, /BRK\.B/);
  assert.match(md, /align on priorities/);
  assert.match(md, /reports\/q4\.pdf/);

  const audioSurface = audioAttachmentToA2uiSurface({
    id: "v1",
    src: "blob:https://local/abc",
    title: "voice.m4a",
    downloadable: true
  });
  assert.equal(audioSurface.components.root?.type, "audio_card");
});
