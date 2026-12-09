import assert from "node:assert/strict";
import test from "node:test";
import { collectExplicitA2uiSurfaces, collectTurnA2uiSurfaces, formatTurnCopyText } from "./turnSurfaces";

test("collectExplicitA2uiSurfaces deduplicates repeated surfaceId keeping the latest", () => {
  const surfaces = collectExplicitA2uiSurfaces({
    activities: [
      {
        key: "c1",
        kind: "tool",
        tool: "render_ui",
        label: "Render UI",
        state: "success",
        a2uiSurface: {
          version: "a2ui/1.0",
          surfaceId: "kpi",
          title: "Old",
          root: "r",
          components: { r: { type: "text", content: "v1" } }
        }
      },
      {
        key: "c2",
        kind: "tool",
        tool: "render_ui",
        label: "Render UI",
        state: "error",
        a2uiSurface: {
          version: "a2ui/1.0",
          surfaceId: "failed",
          root: "r",
          components: { r: { type: "text", content: "ignored" } }
        }
      },
      {
        key: "c3",
        kind: "tool",
        tool: "render_ui",
        label: "Render UI",
        state: "success",
        a2uiSurface: {
          version: "a2ui/1.0",
          surfaceId: "kpi",
          title: "Latest",
          root: "r",
          components: { r: { type: "text", content: "v2" } }
        }
      }
    ]
  });

  assert.equal(surfaces.length, 1);
  assert.equal(surfaces[0]?.title, "Latest");
});

test("collectTurnA2uiSurfaces unifies render_ui, file_list, and miniapp_card surfaces", () => {
  const surfaces = collectTurnA2uiSurfaces(
    {
      activities: [
        {
          key: "c1",
          kind: "tool",
          tool: "render_ui",
          label: "Render UI",
          state: "success",
          a2uiSurface: {
            version: "a2ui/1.0",
            surfaceId: "summary",
            root: "r",
            components: { r: { type: "metric", label: "Score", value: "98" } }
          }
        },
        {
          key: "c2",
          kind: "tool",
          tool: "miniapp__cal__list",
          label: "Calendar",
          state: "success",
          miniAppCard: {
            title: "Standup",
            fields: [{ label: "Time", value: "10:00" }],
            link: "molibot://miniapp/cal/1"
          }
        }
      ]
    },
    {
      includeTurnFiles: true,
      nonMediaTurnFiles: [
        { key: "project:src/a.ts", path: "src/a.ts", name: "a.ts", action: "modified", source: "project" }
      ]
    }
  );

  assert.deepEqual(
    surfaces.map((s) => s.components[s.root]?.type),
    ["metric", "file_list", "miniapp_card"]
  );
});

test("formatTurnCopyText includes prose and Markdown fallback for charts and A2UI surfaces", () => {
  const copied = formatTurnCopyText({
    role: "assistant",
    content: "美国名义 GDP 过去 10 年稳步增长。",
    activities: [
      {
        key: "ui-1",
        kind: "tool",
        tool: "render_ui",
        label: "Render UI",
        state: "success",
        a2uiSurface: {
          version: "a2ui/1.0",
          surfaceId: "gdp",
          title: "美国 GDP 2015-2024",
          root: "c1",
          components: {
            c1: {
              type: "chart",
              kind: "line",
              title: "名义 GDP 同比增速",
              unit: "%",
              labels: ["2023", "2024"],
              series: [{ name: "增速", values: [6.74, 5.34] }]
            }
          }
        }
      }
    ]
  });

  assert.match(copied, /美国名义 GDP 过去 10 年稳步增长。/);
  assert.match(copied, /### 美国 GDP 2015-2024/);
  assert.match(copied, /#### 名义 GDP 同比增速 \(%\)/);
  assert.match(copied, /\| 2024 \| 5\.34 \|/);

  // Works even when prose content is empty (A2UI-only assistant turn)
  const uiOnly = formatTurnCopyText({
    role: "assistant",
    content: "",
    activities: [
      {
        key: "ui-2",
        kind: "tool",
        tool: "render_ui",
        label: "Render UI",
        state: "success",
        a2uiSurface: {
          version: "a2ui/1.0",
          surfaceId: "only-card",
          root: "m1",
          components: { m1: { type: "metric", label: "2024 GDP", value: "29.30 万亿美元" } }
        }
      }
    ]
  });
  assert.equal(uiOnly, "- **2024 GDP**: 29.30 万亿美元");
});
