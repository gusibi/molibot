import type { A2uiComponentNode, A2uiSurface, A2uiTableCellValue } from "./types.js";

function escapeTableCell(value: A2uiTableCellValue | undefined): string {
  if (value === null || value === undefined) return "—";
  return String(value).replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function timelineMarker(status?: string): string {
  switch (status) {
    case "done":
      return "[x]";
    case "active":
      return "[-]";
    case "error":
      return "[!]";
    default:
      return "[ ]";
  }
}

function renderNode(
  id: string,
  surface: A2uiSurface,
  visited: Set<string>
): string {
  if (visited.has(id)) return "";
  const node: A2uiComponentNode | undefined = surface.components[id];
  if (!node) return "";
  visited.add(id);

  switch (node.type) {
    case "stack":
    case "grid": {
      return node.children
        .map((childId) => renderNode(childId, surface, new Set(visited)))
        .filter(Boolean)
        .join("\n\n");
    }
    case "section": {
      const body = node.children
        .map((childId) => renderNode(childId, surface, new Set(visited)))
        .filter(Boolean)
        .join("\n\n");
      if (!body) return "";
      return node.title ? `#### ${node.title}\n\n${body}` : body;
    }
    case "metric": {
      const delta = node.delta ? ` (${node.delta})` : "";
      const caption = node.caption ? ` — ${node.caption}` : "";
      return `- **${node.label}**: ${node.value}${delta}${caption}`;
    }
    case "key_value": {
      return node.items
        .map((item) => {
          const renderedValue = item.mono ? `\`${item.value}\`` : item.value;
          return `- **${item.label}**: ${renderedValue}`;
        })
        .join("\n");
    }
    case "table": {
      const header = `| ${node.columns.map((col) => escapeTableCell(col.label)).join(" | ")} |`;
      const divider = `| ${node.columns.map((col) => {
        if (col.align === "right") return "---:";
        if (col.align === "center") return ":---:";
        return "---";
      }).join(" | ")} |`;
      const rows = node.rows.map((row) =>
        `| ${node.columns.map((col) => escapeTableCell(row[col.key])).join(" | ")} |`
      );
      return [header, divider, ...rows].join("\n");
    }
    case "callout": {
      const lines = node.body.split("\n").map((line) => `> ${line}`);
      if (node.title) {
        return [`> **${node.title}**`, ...lines].join("\n");
      }
      return lines.join("\n");
    }
    case "timeline": {
      return node.items
        .map((item) => {
          const meta = item.meta ? ` (${item.meta})` : "";
          const detail = item.detail ? ` — ${item.detail}` : "";
          return `- ${timelineMarker(item.status)} **${item.title}**${meta}${detail}`;
        })
        .join("\n");
    }
    case "tabs": {
      return node.tabs
        .map((tab) => {
          const body = renderNode(tab.child, surface, new Set(visited));
          if (!body) return "";
          return `#### ${tab.label}\n\n${body}`;
        })
        .filter(Boolean)
        .join("\n\n");
    }
    case "text": {
      return node.variant === "mono" ? `\`${node.content}\`` : node.content;
    }
    case "chart": {
      const unitSuffix = node.unit ? ` (${node.unit})` : "";
      const heading = node.title ? `#### ${node.title}${unitSuffix}\n\n` : "";
      const header = `| Category | ${node.series.map((s) => escapeTableCell(s.name + (node.title ? "" : unitSuffix))).join(" | ")} |`;
      const divider = `| --- | ${node.series.map(() => "---:").join(" | ")} |`;
      const rows = node.labels.map((label, idx) =>
        `| ${escapeTableCell(label)} | ${node.series.map((s) => escapeTableCell(s.values[idx])).join(" | ")} |`
      );
      return `${heading}${[header, divider, ...rows].join("\n")}`;
    }
    case "miniapp_card": {
      const lines: string[] = [];
      const heading = node.subtitle ? `**${node.title}** — ${node.subtitle}` : `**${node.title}**`;
      lines.push(heading);
      for (const field of node.fields) {
        lines.push(`- **${field.label}**: ${field.value}`);
      }
      return lines.join("\n");
    }
    case "file_list": {
      return node.files
        .map((file) => `- \`${file.path}\` (${file.action})`)
        .join("\n");
    }
  }
}

/**
 * Renders any A2UI surface to clean GFM Markdown so non-web channels (Feishu,
 * Telegram, QQ, Weixin), clipboard copy, and plain-text transcripts degrade gracefully.
 */
export function renderA2uiSurfaceToMarkdown(surface: A2uiSurface): string {
  const parts: string[] = [];
  if (surface.title) {
    parts.push(`### ${surface.title}`);
  }
  if (surface.subtitle) {
    parts.push(surface.subtitle);
  }
  const body = renderNode(surface.root, surface, new Set());
  if (body) parts.push(body);
  return parts.join("\n\n").trim();
}
