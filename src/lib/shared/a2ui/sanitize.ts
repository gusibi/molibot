import type {
  A2uiChartKind,
  A2uiChartSeries,
  A2uiComponentNode,
  A2uiFileListItem,
  A2uiKeyValueItem,
  A2uiMiniAppField,
  A2uiSurface,
  A2uiTabItem,
  A2uiTableCellValue,
  A2uiTableColumn,
  A2uiTimelineItem,
  A2uiTimelineStatus,
  A2uiTone
} from "./types.js";

const MAX_NODES = 64;
const MAX_DEPTH = 8;
const MAX_CHILDREN = 32;
const MAX_ITEMS = 50;
const MAX_TABLE_COLUMNS = 16;
const MAX_TABLE_ROWS = 100;
const MAX_SHORT_TEXT = 180;
const MAX_BODY_TEXT = 2000;
const MAX_CELL_TEXT = 240;

const VALID_TONES = new Set<A2uiTone>(["neutral", "accent", "positive", "warning", "danger"]);
const VALID_TIMELINE_STATUS = new Set<A2uiTimelineStatus>(["done", "active", "pending", "error"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cleanText(value: unknown, maxLen = MAX_SHORT_TEXT): string {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n?/g, "\n").trim().slice(0, maxLen);
}

function cleanOptionalText(value: unknown, maxLen = MAX_SHORT_TEXT): string | undefined {
  const text = cleanText(value, maxLen);
  return text || undefined;
}

function cleanTone(value: unknown): A2uiTone | undefined {
  return typeof value === "string" && VALID_TONES.has(value as A2uiTone)
    ? (value as A2uiTone)
    : undefined;
}

function cleanIdList(value: unknown, limit = MAX_CHILDREN): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const id = cleanText(item, 80);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= limit) break;
  }
  return out;
}

function sanitizeNode(raw: unknown): A2uiComponentNode | null {
  if (!isRecord(raw)) return null;
  const type = typeof raw.type === "string" ? raw.type.trim() : "";

  switch (type) {
    case "stack": {
      const children = cleanIdList(raw.children);
      if (children.length === 0) return null;
      const direction = raw.direction === "horizontal" ? "horizontal" : "vertical";
      const gap = raw.gap === "sm" || raw.gap === "lg" ? raw.gap : "md";
      return { type: "stack", direction, gap, children };
    }
    case "grid": {
      const children = cleanIdList(raw.children);
      if (children.length === 0) return null;
      const columns = raw.columns === 3 ? 3 : raw.columns === 4 ? 4 : 2;
      return { type: "grid", columns, children };
    }
    case "section": {
      const children = cleanIdList(raw.children);
      if (children.length === 0) return null;
      const title = cleanOptionalText(raw.title, MAX_SHORT_TEXT);
      return { type: "section", ...(title ? { title } : {}), children };
    }
    case "metric": {
      const label = cleanText(raw.label, 80);
      const value = cleanText(raw.value, 80);
      if (!label || !value) return null;
      const delta = cleanOptionalText(raw.delta, 60);
      const caption = cleanOptionalText(raw.caption, MAX_SHORT_TEXT);
      const tone = cleanTone(raw.tone);
      return {
        type: "metric",
        label,
        value,
        ...(delta ? { delta } : {}),
        ...(caption ? { caption } : {}),
        ...(tone ? { tone } : {})
      };
    }
    case "key_value": {
      if (!Array.isArray(raw.items)) return null;
      const items: A2uiKeyValueItem[] = [];
      for (const entry of raw.items) {
        if (!isRecord(entry)) continue;
        const label = cleanText(entry.label, 80);
        const value = cleanText(entry.value, MAX_BODY_TEXT);
        if (!label || !value) continue;
        const tone = cleanTone(entry.tone);
        items.push({
          label,
          value,
          ...(tone ? { tone } : {}),
          ...(entry.mono === true ? { mono: true } : {})
        });
        if (items.length >= MAX_ITEMS) break;
      }
      if (items.length === 0) return null;
      return { type: "key_value", items };
    }
    case "table": {
      if (!Array.isArray(raw.columns) || !Array.isArray(raw.rows)) return null;
      const columns: A2uiTableColumn[] = [];
      const colKeys = new Set<string>();
      for (const entry of raw.columns) {
        if (!isRecord(entry)) continue;
        const key = cleanText(entry.key, 60);
        const label = cleanText(entry.label, 80);
        if (!key || !label || colKeys.has(key)) continue;
        colKeys.add(key);
        const align = entry.align === "right" || entry.align === "center" ? entry.align : "left";
        columns.push({
          key,
          label,
          align,
          ...(entry.mono === true ? { mono: true } : {})
        });
        if (columns.length >= MAX_TABLE_COLUMNS) break;
      }
      if (columns.length === 0) return null;
      const rows: Array<Record<string, A2uiTableCellValue>> = [];
      for (const entry of raw.rows) {
        if (!isRecord(entry)) continue;
        const row: Record<string, A2uiTableCellValue> = {};
        for (const col of columns) {
          const val = entry[col.key];
          if (typeof val === "string") row[col.key] = val.trim().slice(0, MAX_CELL_TEXT);
          else if (typeof val === "number" && Number.isFinite(val)) row[col.key] = val;
          else if (typeof val === "boolean") row[col.key] = val;
          else row[col.key] = null;
        }
        rows.push(row);
        if (rows.length >= MAX_TABLE_ROWS) break;
      }
      return {
        type: "table",
        columns,
        rows,
        ...(raw.searchable === true ? { searchable: true } : {}),
        ...(raw.sortable === false ? { sortable: false } : { sortable: true })
      };
    }
    case "callout": {
      const body = cleanText(raw.body, MAX_BODY_TEXT);
      if (!body) return null;
      const title = cleanOptionalText(raw.title, MAX_SHORT_TEXT);
      const tone = cleanTone(raw.tone) ?? "neutral";
      return { type: "callout", tone, ...(title ? { title } : {}), body };
    }
    case "timeline": {
      if (!Array.isArray(raw.items)) return null;
      const items: A2uiTimelineItem[] = [];
      for (const entry of raw.items) {
        if (!isRecord(entry)) continue;
        const title = cleanText(entry.title, MAX_SHORT_TEXT);
        if (!title) continue;
        const detail = cleanOptionalText(entry.detail, MAX_BODY_TEXT);
        const meta = cleanOptionalText(entry.meta, 80);
        const status = typeof entry.status === "string" && VALID_TIMELINE_STATUS.has(entry.status as A2uiTimelineStatus)
          ? (entry.status as A2uiTimelineStatus)
          : undefined;
        items.push({
          title,
          ...(detail ? { detail } : {}),
          ...(meta ? { meta } : {}),
          ...(status ? { status } : {})
        });
        if (items.length >= MAX_ITEMS) break;
      }
      if (items.length === 0) return null;
      return { type: "timeline", items };
    }
    case "tabs": {
      if (!Array.isArray(raw.tabs)) return null;
      const tabs: A2uiTabItem[] = [];
      const seenIds = new Set<string>();
      for (const entry of raw.tabs) {
        if (!isRecord(entry)) continue;
        const id = cleanText(entry.id, 60);
        const label = cleanText(entry.label, 60);
        const child = cleanText(entry.child, 80);
        if (!id || !label || !child || seenIds.has(id)) continue;
        seenIds.add(id);
        tabs.push({ id, label, child });
        if (tabs.length >= 8) break;
      }
      if (tabs.length === 0) return null;
      const defaultTabId = cleanOptionalText(raw.defaultTabId, 60);
      return {
        type: "tabs",
        tabs,
        ...(defaultTabId && seenIds.has(defaultTabId) ? { defaultTabId } : {})
      };
    }
    case "text": {
      const content = cleanText(raw.content, MAX_BODY_TEXT);
      if (!content) return null;
      const variant = raw.variant === "muted" || raw.variant === "mono" ? raw.variant : "body";
      return { type: "text", content, variant };
    }
    case "chart": {
      const kind: A2uiChartKind =
        raw.kind === "line" || raw.kind === "horizontal_bar" ? raw.kind : "bar";
      if (!Array.isArray(raw.labels) || !Array.isArray(raw.series)) return null;
      const labels = raw.labels
        .map((item) => cleanText(typeof item === "number" ? String(item) : item, 48))
        .filter(Boolean)
        .slice(0, 40);
      if (labels.length === 0) return null;

      const series: A2uiChartSeries[] = [];
      for (const entry of raw.series) {
        if (!isRecord(entry) || !Array.isArray(entry.values)) continue;
        const rawValues = entry.values;
        const name = cleanText(entry.name, 60) || `Series ${series.length + 1}`;
        const values = labels.map((_, idx) => {
          const val = rawValues[idx];
          if (typeof val === "number" && Number.isFinite(val)) return val;
          if (typeof val === "string" && val.trim() !== "") {
            const parsed = Number(val.replace(/[,%$]/g, ""));
            return Number.isFinite(parsed) ? parsed : null;
          }
          return null;
        });
        if (!values.some((v) => v !== null)) continue;
        const tone = cleanTone(entry.tone);
        series.push({ name, values, ...(tone ? { tone } : {}) });
        if (series.length >= 6) break;
      }
      if (series.length === 0) return null;

      const title = cleanOptionalText(raw.title, MAX_SHORT_TEXT);
      const unit = cleanOptionalText(raw.unit, 40);
      return {
        type: "chart",
        kind,
        ...(title ? { title } : {}),
        ...(unit ? { unit } : {}),
        labels,
        series,
        ...(raw.showValues === true ? { showValues: true } : {})
      };
    }
    case "miniapp_card": {
      const title = cleanText(raw.title, 120);
      if (!title) return null;
      const icon = cleanOptionalText(raw.icon, 60);
      const subtitle = cleanOptionalText(raw.subtitle, MAX_SHORT_TEXT);
      const link = cleanOptionalText(raw.link, 500);
      const fields: A2uiMiniAppField[] = [];
      if (Array.isArray(raw.fields)) {
        for (const entry of raw.fields) {
          if (!isRecord(entry)) continue;
          const label = cleanText(entry.label, 60);
          const value = cleanText(entry.value, MAX_SHORT_TEXT);
          if (!label || !value) continue;
          fields.push({ label, value });
          if (fields.length >= 12) break;
        }
      }
      return {
        type: "miniapp_card",
        ...(icon ? { icon } : {}),
        title,
        ...(subtitle ? { subtitle } : {}),
        fields,
        ...(link ? { link } : {})
      };
    }
    case "file_list": {
      if (!Array.isArray(raw.files)) return null;
      const files: A2uiFileListItem[] = [];
      for (const entry of raw.files) {
        if (!isRecord(entry)) continue;
        const key = cleanText(entry.key, 240);
        const path = cleanText(entry.path, 400);
        const name = cleanText(entry.name, 160);
        const action = entry.action === "created" ? "created" : "modified";
        const source = entry.source === "project" ? "project" : "session";
        if (!key || !path || !name) continue;
        const fileId = cleanOptionalText(entry.fileId, 160);
        files.push({
          key,
          path,
          name,
          action,
          source,
          ...(fileId ? { fileId } : {})
        });
        if (files.length >= MAX_ITEMS) break;
      }
      if (files.length === 0) return null;
      return { type: "file_list", files };
    }
    default:
      return null;
  }
}

function getChildIds(node: A2uiComponentNode): string[] {
  switch (node.type) {
    case "stack":
    case "grid":
    case "section":
      return node.children;
    case "tabs":
      return node.tabs.map((tab) => tab.child);
    default:
      return [];
  }
}

function pruneChildren(
  node: A2uiComponentNode,
  validIds: Set<string>
): A2uiComponentNode | null {
  switch (node.type) {
    case "stack":
    case "grid":
    case "section": {
      const children = node.children.filter((id) => validIds.has(id));
      if (children.length === 0) return null;
      return { ...node, children };
    }
    case "tabs": {
      const tabs = node.tabs.filter((tab) => validIds.has(tab.child));
      if (tabs.length === 0) return null;
      const defaultTabId = node.defaultTabId && tabs.some((tab) => tab.id === node.defaultTabId)
        ? node.defaultTabId
        : undefined;
      return {
        type: "tabs",
        tabs,
        ...(defaultTabId ? { defaultTabId } : {})
      };
    }
    default:
      return node;
  }
}

/**
 * Validates and sanitizes an untrusted A2UI surface payload into a safe, acyclic
 * component graph. Returns `null` when the payload has no valid root component.
 */
export function sanitizeA2uiSurface(raw: unknown): A2uiSurface | null {
  if (!isRecord(raw)) return null;
  const surfaceId = cleanText(raw.surfaceId, 100);
  const root = cleanText(raw.root, 80);
  if (!surfaceId || !root || !isRecord(raw.components)) return null;

  const parsed = new Map<string, A2uiComponentNode>();
  for (const [rawId, rawNode] of Object.entries(raw.components)) {
    const id = cleanText(rawId, 80);
    if (!id) continue;
    const node = sanitizeNode(rawNode);
    if (node) parsed.set(id, node);
    if (parsed.size >= MAX_NODES) break;
  }

  if (!parsed.has(root)) return null;

  // Walk from root with cycle + depth protection to keep only reachable acyclic nodes.
  const reachable = new Set<string>();
  const stack = new Set<string>();

  function visit(id: string, depth: number): boolean {
    if (depth > MAX_DEPTH || stack.has(id)) return false;
    const node = parsed.get(id);
    if (!node) return false;
    if (reachable.has(id)) return true;

    stack.add(id);
    const childIds = getChildIds(node);
    if (childIds.length > 0) {
      let validChildCount = 0;
      for (const childId of childIds) {
        if (visit(childId, depth + 1)) validChildCount++;
      }
      if (validChildCount === 0) {
        stack.delete(id);
        return false;
      }
    }
    stack.delete(id);
    reachable.add(id);
    return true;
  }

  if (!visit(root, 0)) return null;

  const components: Record<string, A2uiComponentNode> = {};
  for (const id of reachable) {
    const node = parsed.get(id);
    if (!node) continue;
    const pruned = pruneChildren(node, reachable);
    if (pruned) components[id] = pruned;
  }

  if (!components[root]) return null;

  const title = cleanOptionalText(raw.title, MAX_SHORT_TEXT);
  const subtitle = cleanOptionalText(raw.subtitle, MAX_SHORT_TEXT);

  return {
    version: "a2ui/1.0",
    surfaceId,
    ...(title ? { title } : {}),
    ...(subtitle ? { subtitle } : {}),
    root,
    components
  };
}
