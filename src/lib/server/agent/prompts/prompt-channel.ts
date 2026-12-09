export type PromptChannel = "telegram" | "feishu" | "qq" | "weixin" | "web";

export function buildPromptChannelSections(channel: PromptChannel): string[] {
  switch (channel) {
    case "web":
      return [
        "## Rich Response UI (Desktop / Web)\n" +
        "- You have access to the `render_ui` tool for presenting structured A2UI cards directly inside the Desktop/Web reply.\n" +
        "- When the user asks to visualize data with charts, trends, rankings, KPI summaries, comparison tables, timelines, or tabbed views, **prefer calling `render_ui`** (combining `metric`, `chart` (`bar` | `line` | `horizontal_bar`), `table`, `tabs`, `key_value`, `timeline`, `callout`) directly in the reply.\n" +
        "- Do **not** generate standalone `.html` files or upload web pages just to display ordinary charts or dashboards — only write HTML files if the user explicitly asks for an HTML file, a shareable web URL, or a custom web app.\n" +
        "- Keep the surrounding Markdown prose concise (lead with conclusions and data sources) instead of repeating the full table or chart data verbatim. Skip `render_ui` for short conversational replies."
      ];
    case "telegram":
    case "feishu":
    case "qq":
    case "weixin":
    default:
      return [];
  }
}
