export type PromptChannel = "telegram" | "feishu" | "qq" | "weixin" | "web";

export function buildPromptChannelSections(channel: PromptChannel): string[] {
  switch (channel) {
    case "web":
      return [
        "## Rich Response UI (Desktop / Web)\n" +
        "- You have access to the deferred `render_ui` tool for presenting structured interactive A2UI cards directly inside the Desktop/Web reply; load its schema via `toolSearch({ query: \"select:render_ui\" })` before calling it.\n" +
        "- **Prefer calling `render_ui`** whenever the user asks for: (1) **data & visuals** — charts (`bar` | `line` | `horizontal_bar` | `area` | `pie`), KPI metrics/dashboards, progress/gauges, tables, comparisons, timelines, agendas, tabs, accordions, key-value specs, callouts, link/entity/gallery/file lists; (2) **domain cards** — weather, flights, products, stock/crypto finance quotes, news/article briefings (`digest_card`), reminders, habit streaks, audio/TTS players, study flashcards, memory diffs; or (3) **interactive cards** — checklists/todos, editable message/email drafts (`draft_card`), quick forms, choice pickers, and action buttons.\n" +
        "- Do **not** generate standalone `.html` files or upload web pages just to display ordinary charts, dashboards, briefings, or cards — only write HTML files if the user explicitly asks for an HTML file, a shareable web URL, or a custom web app.\n" +
        "- Keep the surrounding Markdown prose concise (lead with conclusions and data sources) instead of repeating the card contents verbatim. Skip `render_ui` for short conversational replies."
      ];
    case "telegram":
    case "feishu":
    case "qq":
    case "weixin":
    default:
      return [];
  }
}
