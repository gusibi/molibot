import type { A2uiComponentNode, A2uiSurface, A2uiTableCellValue } from "./types.js";

function escapeTableCell(value: A2uiTableCellValue | undefined): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "✓" : "✗";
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
    case "progress": {
      const max = node.max ?? 100;
      const pct = Math.round(Math.min(100, Math.max(0, (node.value / max) * 100)));
      const label = node.label ? `**${node.label}**: ` : "";
      const caption = node.caption ? ` — ${node.caption}` : "";
      return `- ${label}${pct}% (${node.value}/${max})${caption}`;
    }
    case "comparison": {
      const header = `| Criteria | ${node.items.map((item) => escapeTableCell(item.badge ? `${item.title} (${item.badge})` : item.title)).join(" | ")} |`;
      const divider = `| --- | ${node.items.map(() => "---").join(" | ")} |`;
      const rows = node.rows.map((row) =>
        `| ${escapeTableCell(row.label)} | ${node.items.map((item) => escapeTableCell(row.values[item.id])).join(" | ")} |`
      );
      return [header, divider, ...rows].join("\n");
    }
    case "accordion": {
      return node.items
        .map((item) => {
          const parts: string[] = [];
          if (item.body) parts.push(item.body);
          if (item.child) {
            const nested = renderNode(item.child, surface, new Set(visited));
            if (nested) parts.push(nested);
          }
          const summary = item.summary ? ` — ${item.summary}` : "";
          return `#### ${item.title}${summary}\n\n${parts.join("\n\n")}`;
        })
        .join("\n\n");
    }
    case "tag_list": {
      return node.items.map((item) => `\`${item.label}\``).join(" · ");
    }
    case "link_card": {
      return node.items
        .map((item) => {
          const desc = item.description ? ` — ${item.description}` : "";
          return `- [${item.title}](${item.url})${desc}`;
        })
        .join("\n");
    }
    case "agenda": {
      return node.items
        .map((item) => {
          const loc = item.location ? ` @ ${item.location}` : "";
          const detail = item.detail ? ` — ${item.detail}` : "";
          return `- ${timelineMarker(item.status)} **${item.time}** ${item.title}${loc}${detail}`;
        })
        .join("\n");
    }
    case "image_gallery":
    case "image_grid": {
      const heading = node.title ? `#### ${node.title}\n\n` : "";
      return (
        heading +
        node.items
          .map((item) => `![${item.alt ?? item.caption ?? "image"}](${item.src})`)
          .join("\n\n")
      );
    }
    case "entity_card": {
      const lines: string[] = [];
      const badge = node.badge ? ` [${node.badge}]` : "";
      const subtitle = node.subtitle ? ` — ${node.subtitle}` : "";
      lines.push(`**${node.title}**${badge}${subtitle}`);
      if (node.description) lines.push(node.description);
      if (node.tags?.length) lines.push(node.tags.map((t) => `\`${t}\``).join(" · "));
      if (node.fields?.length) {
        for (const f of node.fields) {
          lines.push(`- **${f.label}**: ${f.mono ? `\`${f.value}\`` : f.value}`);
        }
      }
      return lines.join("\n");
    }
    case "follow_up": {
      const heading = node.label ? `**${node.label}**\n` : "";
      return `${heading}${node.items.map((item) => `- ${item.label}`).join("\n")}`;
    }
    case "choice_picker": {
      const heading = node.label ? `**${node.label}**\n` : "";
      return `${heading}${node.options
        .map((opt) => `- ${opt.label}${opt.description ? ` — ${opt.description}` : ""}`)
        .join("\n")}`;
    }
    case "button_group": {
      return node.buttons
        .map((btn) => (btn.url ? `[${btn.label}](${btn.url})` : `[${btn.label}]`))
        .join(" · ");
    }
    case "weather_card": {
      const lines: string[] = [`**${node.location}** — ${node.temperature} · ${node.condition}`];
      const meta = [
        node.high || node.low ? `H ${node.high ?? "—"} / L ${node.low ?? "—"}` : "",
        node.humidity ? `Humidity ${node.humidity}` : "",
        node.wind ? `Wind ${node.wind}` : ""
      ].filter(Boolean);
      if (meta.length) lines.push(meta.join(" · "));
      if (node.daily?.length) {
        for (const d of node.daily) {
          lines.push(`- **${d.day}**: ${d.condition ?? ""} ${d.low}° / ${d.high}°`);
        }
      }
      return lines.join("\n");
    }
    case "flight_card": {
      const head = `**${node.airline}${node.flightNumber ? ` ${node.flightNumber}` : ""}** · ${node.fromCode} → ${node.toCode} (${node.price})`;
      const detail = [node.date, node.departTime && node.arriveTime ? `${node.departTime}–${node.arriveTime}` : "", node.duration, node.cabin].filter(Boolean).join(" · ");
      return detail ? `${head}\n${detail}` : head;
    }
    case "product_card": {
      const priceLine = node.compareAt ? `${node.price} (was ${node.compareAt})` : node.price;
      const lines = [`**${node.name}** — ${priceLine}`];
      if (node.specs?.length) {
        for (const s of node.specs) lines.push(`- ${s}`);
      }
      return lines.join("\n");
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
