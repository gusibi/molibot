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
        "Flat map of component id -> node. Supported standard types: " +
        "stack { type:'stack', direction?:'vertical'|'horizontal', gap?:'sm'|'md'|'lg', children:string[] }, " +
        "grid { type:'grid', columns?:2|3|4, children:string[] }, " +
        "section { type:'section', title?, children:string[] }, " +
        "metric { type:'metric', label, value, delta?, caption?, tone?:'neutral'|'accent'|'positive'|'warning'|'danger', sparkline?:number[] }, " +
        "progress { type:'progress', variant?:'bar'|'ring'|'gauge', label?, value:number, max?:number, caption?, tone?, showValue? }, " +
        "key_value { type:'key_value', items:[{ label, value, tone?, mono? }] }, " +
        "table { type:'table', columns:[{ key, label, align?:'left'|'center'|'right', mono? }], rows:[{...}], searchable?, sortable? }, " +
        "comparison { type:'comparison', items:[{ id, title, subtitle?, badge?, highlight? }], rows:[{ label, values:{ [itemId]: string|number|boolean|null } }] }, " +
        "accordion { type:'accordion', items:[{ id, title, summary?, child?, body?, defaultOpen? }], allowMultiple? }, " +
        "tag_list { type:'tag_list', items:[{ label, tone? }] }, " +
        "callout { type:'callout', tone?, title?, body }, " +
        "timeline { type:'timeline', items:[{ title, detail?, meta?, status?:'done'|'active'|'pending'|'error' }] }, " +
        "agenda { type:'agenda', items:[{ time, title, location?, detail?, attendees?:string[], status? }] }, " +
        "tabs { type:'tabs', tabs:[{ id, label, child }], defaultTabId? }, " +
        "chart { type:'chart', kind:'bar'|'line'|'horizontal_bar'|'area'|'pie', title?, unit?, labels:string[], series:[{ name, values:(number|null)[], tone? }], showValues?, donut? }, " +
        "link_card { type:'link_card', items:[{ title, url, description?, domain?, badge? }] }, " +
        "image_gallery { type:'image_gallery', title?, layout?:'auto'|'bento'|'grid'|'carousel', columns?:2|3|4, items:[{ src, alt?, caption?, badge? }] }, " +
        "entity_card { type:'entity_card', title, subtitle?, avatar?, badge?, tone?, description?, tags?:string[], fields?:[{ label, value, mono? }] }, " +
        "follow_up { type:'follow_up', label?, items:[{ label, prompt, submit? }] }, " +
        "choice_picker { type:'choice_picker', label?, prompt?, multiple?, options:[{ id, label, description? }], defaultSelected?:string[], submitLabel? }, " +
        "button_group { type:'button_group', buttons:[{ id, label, variant?:'primary'|'secondary'|'danger', prompt?, url?, submit? }] }, " +
        "weather_card { type:'weather_card', location, temperature, condition, high?, low?, feelsLike?, humidity?, wind?, unit?, hourly?:[{ time, temp, condition?, precip? }], daily?:[{ day, condition?, low:number, high:number, precip? }] }, " +
        "flight_card { type:'flight_card', airline, flightNumber?, fromCode, toCode, fromCity?, toCity?, departTime?, arriveTime?, duration?, stops?:number, price, cabin?, date?, badge?, actionLabel?, actionPrompt? }, " +
        "product_card { type:'product_card', name, price, compareAt?, image?, rating?, reviews?, badge?, specs?:string[], actionLabel?, actionPrompt?, url? }, " +
        "text { type:'text', content, variant?:'body'|'muted'|'mono' }. " +
        "Server-expanded macros (expanded automatically into standard components): " +
        "weather_report (shorthand macro expanding to weather_card, also accepts hourly:{ labels, values }), " +
        "kpi_dashboard { type:'kpi_dashboard', metrics:[{ label, value, delta?, caption?, tone?, sparkline? }], columns?:2|3|4, note? }."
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
      "Render a structured interactive A2UI card in the Desktop/Web chat timeline for charts (bar, line, horizontal_bar, area, pie), KPI metrics (with sparklines), progress/gauges, comparison tables, accordions, timelines, agendas, link/entity/image cards, interactive follow-ups/choice pickers/action buttons, or server-expanded macros (flight_card, product_card, weather_report, kpi_dashboard). " +
      "Prefer this tool over writing standalone HTML files whenever the user asks for charts, dashboards, comparisons, or visual summaries. " +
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
