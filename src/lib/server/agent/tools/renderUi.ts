import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { renderA2uiSurfaceToMarkdown, sanitizeA2uiSurface, type A2uiSurface } from "$lib/shared/a2ui/index.js";

const renderUiSchema = Type.Object({
  surfaceId: Type.String({
    description: "Stable identifier for this UI card within the current turn (e.g. 'summary', 'comparison'). Reusing an id replaces the earlier card."
  }),
  title: Type.Optional(Type.String({
    description: "Concise surface heading (no decorative uppercase kickers)."
  })),
  subtitle: Type.Optional(Type.String({
    description: "Optional one-line supporting summary under the heading."
  })),
  root: Type.String({
    description: "Key of the root component inside `components`."
  }),
  components: Type.Record(
    Type.String(),
    Type.Any(),
    {
      description:
        "Flat map of component id -> node. Supported types: " +
        "stack { type:'stack', direction?:'vertical'|'horizontal', gap?:'sm'|'md'|'lg', children:string[] }, " +
        "grid { type:'grid', columns?:2|3|4, children:string[] }, " +
        "section { type:'section', title?, children:string[] }, " +
        "metric { type:'metric', label, value, delta?, caption?, tone?:'neutral'|'accent'|'positive'|'warning'|'danger' }, " +
        "key_value { type:'key_value', items:[{ label, value, tone?, mono? }] }, " +
        "table { type:'table', columns:[{ key, label, align?:'left'|'center'|'right', mono? }], rows:[{...}], searchable?, sortable? }, " +
        "callout { type:'callout', tone?, title?, body }, " +
        "timeline { type:'timeline', items:[{ title, detail?, meta?, status?:'done'|'active'|'pending'|'error' }] }, " +
        "tabs { type:'tabs', tabs:[{ id, label, child }], defaultTabId? }, " +
        "chart { type:'chart', kind:'bar'|'line'|'horizontal_bar', title?, unit?, labels:string[], series:[{ name, values:(number|null)[], tone? }], showValues? }, " +
        "text { type:'text', content, variant?:'body'|'muted'|'mono' }."
    }
  )
});

export interface RenderUiToolDetails {
  a2uiSurface: A2uiSurface;
}

export function createRenderUiTool(): AgentTool<typeof renderUiSchema, RenderUiToolDetails | Record<string, never>> {
  return {
    name: "render_ui",
    label: "Render UI",
    description:
      "Render a structured interactive A2UI card in the Desktop/Web chat timeline for charts (bar, line, horizontal_bar), KPI metrics, comparison tables, key-value specs, timelines, callouts, or tabbed views. " +
      "Prefer this tool over writing standalone HTML files whenever the user asks for charts, dashboards, or visual summaries. " +
      "Keep the surrounding prose concise instead of duplicating the card contents verbatim.",
    parameters: renderUiSchema,
    async execute(_toolCallId, params) {
      const surface = sanitizeA2uiSurface(params);
      if (!surface) {
        throw new Error(
          "Invalid A2UI surface: verify `surfaceId`, `root` exists in `components`, all referenced children are acyclic, and every node uses a supported component type."
        );
      }

      const markdownFallback = renderA2uiSurfaceToMarkdown(surface);
      const summary = surface.title
        ? `Rendered UI card "${surface.title}" (${Object.keys(surface.components).length} components).`
        : `Rendered UI card "${surface.surfaceId}" (${Object.keys(surface.components).length} components).`;

      return {
        content: [
          {
            type: "text",
            text: `${summary}\n\n${markdownFallback}`
          }
        ],
        details: {
          a2uiSurface: surface
        }
      };
    }
  };
}
