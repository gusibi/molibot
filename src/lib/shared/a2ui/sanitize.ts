import { expandA2uiMacros } from "./macros.js";
import type {
  A2uiAccordionItem,
  A2uiAgendaItem,
  A2uiButtonItem,
  A2uiButtonVariant,
  A2uiChartKind,
  A2uiChartSeries,
  A2uiChoiceOption,
  A2uiComparisonItem,
  A2uiComparisonRow,
  A2uiComponentNode,
  A2uiEntityField,
  A2uiFileListItem,
  A2uiFollowUpItem,
  A2uiImageGridItem,
  A2uiKeyValueItem,
  A2uiLinkCardItem,
  A2uiMiniAppField,
  A2uiProgressVariant,
  A2uiSurface,
  A2uiTabItem,
  A2uiTableCellValue,
  A2uiTableColumn,
  A2uiTagItem,
  A2uiTimelineItem,
  A2uiTimelineStatus,
  A2uiTone,
  A2uiWeatherDailyItem,
  A2uiWeatherHourlyItem
} from "./types.js";

const MAX_NODES = 96;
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
const VALID_CHART_KINDS = new Set<A2uiChartKind>(["bar", "line", "horizontal_bar", "area", "pie"]);
const VALID_PROGRESS_VARIANTS = new Set<A2uiProgressVariant>(["bar", "ring", "gauge"]);
const VALID_BUTTON_VARIANTS = new Set<A2uiButtonVariant>(["primary", "secondary", "danger"]);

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

function cleanSafeHttpUrl(value: unknown, maxLen = 1000): string | undefined {
  const raw = cleanText(value, maxLen);
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function cleanSafeImageSrc(value: unknown, maxLen = 1000): string | undefined {
  const raw = cleanText(value, maxLen);
  if (!raw) return undefined;
  if (raw.startsWith("/") && !raw.startsWith("//")) {
    return raw;
  }
  return cleanSafeHttpUrl(raw, maxLen);
}

function extractDomain(url: string): string | undefined {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

function cleanCellValue(val: unknown): A2uiTableCellValue {
  if (typeof val === "string") return val.trim().slice(0, MAX_CELL_TEXT);
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "boolean") return val;
  return null;
}

function cleanSparkline(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const nums: number[] = [];
  for (const item of value) {
    if (typeof item === "number" && Number.isFinite(item)) {
      nums.push(item);
      if (nums.length >= 40) break;
    }
  }
  return nums.length >= 2 ? nums : undefined;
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
      const sparkline = cleanSparkline(raw.sparkline);
      return {
        type: "metric",
        label,
        value,
        ...(delta ? { delta } : {}),
        ...(caption ? { caption } : {}),
        ...(tone ? { tone } : {}),
        ...(sparkline ? { sparkline } : {})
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
          row[col.key] = cleanCellValue(entry[col.key]);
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
        const status =
          typeof entry.status === "string" && VALID_TIMELINE_STATUS.has(entry.status as A2uiTimelineStatus)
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
        typeof raw.kind === "string" && VALID_CHART_KINDS.has(raw.kind as A2uiChartKind)
          ? (raw.kind as A2uiChartKind)
          : "bar";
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
        ...(raw.showValues === true ? { showValues: true } : {}),
        ...(kind === "pie" && raw.donut === false ? { donut: false } : kind === "pie" ? { donut: true } : {})
      };
    }
    case "progress": {
      const value = typeof raw.value === "number" && Number.isFinite(raw.value) ? raw.value : NaN;
      if (!Number.isFinite(value)) return null;
      const max = typeof raw.max === "number" && Number.isFinite(raw.max) && raw.max > 0 ? raw.max : 100;
      const variant: A2uiProgressVariant =
        typeof raw.variant === "string" && VALID_PROGRESS_VARIANTS.has(raw.variant as A2uiProgressVariant)
          ? (raw.variant as A2uiProgressVariant)
          : "bar";
      const label = cleanOptionalText(raw.label, 120);
      const caption = cleanOptionalText(raw.caption, MAX_SHORT_TEXT);
      const tone = cleanTone(raw.tone) ?? "accent";
      return {
        type: "progress",
        variant,
        ...(label ? { label } : {}),
        value: Math.max(0, value),
        max,
        ...(caption ? { caption } : {}),
        tone,
        showValue: raw.showValue !== false
      };
    }
    case "comparison": {
      if (!Array.isArray(raw.items) || !Array.isArray(raw.rows)) return null;
      const items: A2uiComparisonItem[] = [];
      const seenIds = new Set<string>();
      for (const entry of raw.items) {
        if (!isRecord(entry)) continue;
        const id = cleanText(entry.id, 60);
        const title = cleanText(entry.title, 80);
        if (!id || !title || seenIds.has(id)) continue;
        seenIds.add(id);
        const subtitle = cleanOptionalText(entry.subtitle, 100);
        const badge = cleanOptionalText(entry.badge, 40);
        items.push({
          id,
          title,
          ...(subtitle ? { subtitle } : {}),
          ...(badge ? { badge } : {}),
          ...(entry.highlight === true ? { highlight: true } : {})
        });
        if (items.length >= 6) break;
      }
      if (items.length < 2) return null;

      const rows: A2uiComparisonRow[] = [];
      for (const entry of raw.rows) {
        if (!isRecord(entry) || !isRecord(entry.values)) continue;
        const label = cleanText(entry.label, 100);
        if (!label) continue;
        const values: Record<string, A2uiTableCellValue> = {};
        for (const item of items) {
          values[item.id] = cleanCellValue(entry.values[item.id]);
        }
        rows.push({ label, values });
        if (rows.length >= MAX_ITEMS) break;
      }
      if (rows.length === 0) return null;
      return { type: "comparison", items, rows };
    }
    case "accordion": {
      if (!Array.isArray(raw.items)) return null;
      const items: A2uiAccordionItem[] = [];
      const seenIds = new Set<string>();
      for (let i = 0; i < raw.items.length; i++) {
        const entry = raw.items[i];
        if (!isRecord(entry)) continue;
        const id = cleanText(entry.id, 60) || `item-${i + 1}`;
        const title = cleanText(entry.title, MAX_SHORT_TEXT);
        if (!title || seenIds.has(id)) continue;
        const child = cleanOptionalText(entry.child, 80);
        const body = cleanOptionalText(entry.body, MAX_BODY_TEXT);
        if (!child && !body) continue;
        seenIds.add(id);
        const summary = cleanOptionalText(entry.summary, MAX_SHORT_TEXT);
        items.push({
          id,
          title,
          ...(summary ? { summary } : {}),
          ...(child ? { child } : {}),
          ...(body ? { body } : {}),
          ...(entry.defaultOpen === true ? { defaultOpen: true } : {})
        });
        if (items.length >= 20) break;
      }
      if (items.length === 0) return null;
      return {
        type: "accordion",
        items,
        ...(raw.allowMultiple === true ? { allowMultiple: true } : {})
      };
    }
    case "tag_list": {
      if (!Array.isArray(raw.items)) return null;
      const items: A2uiTagItem[] = [];
      for (const entry of raw.items) {
        if (typeof entry === "string") {
          const label = cleanText(entry, 60);
          if (label) items.push({ label });
        } else if (isRecord(entry)) {
          const label = cleanText(entry.label, 60);
          if (!label) continue;
          const tone = cleanTone(entry.tone);
          items.push({ label, ...(tone ? { tone } : {}) });
        }
        if (items.length >= 24) break;
      }
      if (items.length === 0) return null;
      return { type: "tag_list", items };
    }
    case "link_card": {
      if (!Array.isArray(raw.items)) return null;
      const items: A2uiLinkCardItem[] = [];
      for (const entry of raw.items) {
        if (!isRecord(entry)) continue;
        const title = cleanText(entry.title, 140);
        const url = cleanSafeHttpUrl(entry.url);
        if (!title || !url) continue;
        const description = cleanOptionalText(entry.description, 320);
        const domain = cleanOptionalText(entry.domain, 80) ?? extractDomain(url);
        const badge = cleanOptionalText(entry.badge, 40);
        items.push({
          title,
          url,
          ...(description ? { description } : {}),
          ...(domain ? { domain } : {}),
          ...(badge ? { badge } : {})
        });
        if (items.length >= 16) break;
      }
      if (items.length === 0) return null;
      return { type: "link_card", items };
    }
    case "agenda": {
      if (!Array.isArray(raw.items)) return null;
      const items: A2uiAgendaItem[] = [];
      for (const entry of raw.items) {
        if (!isRecord(entry)) continue;
        const time = cleanText(entry.time, 60);
        const title = cleanText(entry.title, MAX_SHORT_TEXT);
        if (!time || !title) continue;
        const location = cleanOptionalText(entry.location, 100);
        const detail = cleanOptionalText(entry.detail, MAX_BODY_TEXT);
        const attendees = Array.isArray(entry.attendees)
          ? entry.attendees.map((a) => cleanText(a, 60)).filter(Boolean).slice(0, 10)
          : [];
        const status =
          typeof entry.status === "string" && VALID_TIMELINE_STATUS.has(entry.status as A2uiTimelineStatus)
            ? (entry.status as A2uiTimelineStatus)
            : undefined;
        items.push({
          time,
          title,
          ...(location ? { location } : {}),
          ...(detail ? { detail } : {}),
          ...(attendees.length ? { attendees } : {}),
          ...(status ? { status } : {})
        });
        if (items.length >= MAX_ITEMS) break;
      }
      if (items.length === 0) return null;
      return { type: "agenda", items };
    }
    case "image_gallery":
    case "image_grid": {
      if (!Array.isArray(raw.items)) return null;
      const items: A2uiImageGridItem[] = [];
      for (const entry of raw.items) {
        if (!isRecord(entry)) continue;
        const src = cleanSafeImageSrc(entry.src);
        if (!src) continue;
        const alt = cleanOptionalText(entry.alt, 140);
        const caption = cleanOptionalText(entry.caption, MAX_SHORT_TEXT);
        const badge = cleanOptionalText(entry.badge, 40);
        items.push({
          src,
          ...(alt ? { alt } : {}),
          ...(caption ? { caption } : {}),
          ...(badge ? { badge } : {})
        });
        if (items.length >= 24) break;
      }
      if (items.length === 0) return null;
      const layout =
        raw.layout === "bento" || raw.layout === "grid" || raw.layout === "carousel"
          ? raw.layout
          : "auto";
      const columns = raw.columns === 3 ? 3 : raw.columns === 4 ? 4 : 2;
      const title = cleanOptionalText(raw.title, MAX_SHORT_TEXT);
      return {
        type: type === "image_gallery" ? "image_gallery" : "image_grid",
        ...(title ? { title } : {}),
        layout,
        columns,
        items
      };
    }
    case "entity_card": {
      const title = cleanText(raw.title, 120);
      if (!title) return null;
      const subtitle = cleanOptionalText(raw.subtitle, MAX_SHORT_TEXT);
      const avatar = cleanSafeImageSrc(raw.avatar);
      const badge = cleanOptionalText(raw.badge, 48);
      const tone = cleanTone(raw.tone);
      const description = cleanOptionalText(raw.description, 600);
      const tags = Array.isArray(raw.tags)
        ? raw.tags.map((t) => cleanText(t, 48)).filter(Boolean).slice(0, 12)
        : [];
      const fields: A2uiEntityField[] = [];
      if (Array.isArray(raw.fields)) {
        for (const entry of raw.fields) {
          if (!isRecord(entry)) continue;
          const label = cleanText(entry.label, 60);
          const value = cleanText(entry.value, MAX_SHORT_TEXT);
          if (!label || !value) continue;
          fields.push({ label, value, ...(entry.mono === true ? { mono: true } : {}) });
          if (fields.length >= 12) break;
        }
      }
      return {
        type: "entity_card",
        title,
        ...(subtitle ? { subtitle } : {}),
        ...(avatar ? { avatar } : {}),
        ...(badge ? { badge } : {}),
        ...(tone ? { tone } : {}),
        ...(description ? { description } : {}),
        ...(tags.length ? { tags } : {}),
        ...(fields.length ? { fields } : {})
      };
    }
    case "follow_up": {
      if (!Array.isArray(raw.items)) return null;
      const items: A2uiFollowUpItem[] = [];
      for (const entry of raw.items) {
        if (typeof entry === "string") {
          const text = cleanText(entry, 160);
          if (text) items.push({ label: text, prompt: text, submit: true });
        } else if (isRecord(entry)) {
          const label = cleanText(entry.label, 120);
          const prompt = cleanText(entry.prompt ?? entry.label, 500);
          if (!label || !prompt) continue;
          items.push({ label, prompt, submit: entry.submit !== false });
        }
        if (items.length >= 8) break;
      }
      if (items.length === 0) return null;
      const label = cleanOptionalText(raw.label, 80);
      return { type: "follow_up", ...(label ? { label } : {}), items };
    }
    case "choice_picker": {
      if (!Array.isArray(raw.options)) return null;
      const options: A2uiChoiceOption[] = [];
      const seenIds = new Set<string>();
      for (let i = 0; i < raw.options.length; i++) {
        const entry = raw.options[i];
        if (typeof entry === "string") {
          const label = cleanText(entry, 100);
          const id = `opt-${i + 1}`;
          if (label && !seenIds.has(id)) {
            seenIds.add(id);
            options.push({ id, label });
          }
        } else if (isRecord(entry)) {
          const id = cleanText(entry.id, 60) || `opt-${i + 1}`;
          const label = cleanText(entry.label, 100);
          if (!label || seenIds.has(id)) continue;
          seenIds.add(id);
          const description = cleanOptionalText(entry.description, 200);
          options.push({ id, label, ...(description ? { description } : {}) });
        }
        if (options.length >= 16) break;
      }
      if (options.length === 0) return null;
      const defaultSelected = Array.isArray(raw.defaultSelected)
        ? raw.defaultSelected
            .map((id) => cleanText(id, 60))
            .filter((id) => seenIds.has(id))
            .slice(0, raw.multiple === true ? 16 : 1)
        : [];
      const label = cleanOptionalText(raw.label, 120);
      const prompt = cleanOptionalText(raw.prompt, 240);
      const submitLabel = cleanOptionalText(raw.submitLabel, 48);
      return {
        type: "choice_picker",
        ...(label ? { label } : {}),
        ...(prompt ? { prompt } : {}),
        ...(raw.multiple === true ? { multiple: true } : {}),
        options,
        ...(defaultSelected.length ? { defaultSelected } : {}),
        ...(submitLabel ? { submitLabel } : {})
      };
    }
    case "button_group": {
      if (!Array.isArray(raw.buttons)) return null;
      const buttons: A2uiButtonItem[] = [];
      const seenIds = new Set<string>();
      for (let i = 0; i < raw.buttons.length; i++) {
        const entry = raw.buttons[i];
        if (!isRecord(entry)) continue;
        const id = cleanText(entry.id, 60) || `btn-${i + 1}`;
        const label = cleanText(entry.label, 80);
        const prompt = cleanOptionalText(entry.prompt, 500);
        const url = cleanSafeHttpUrl(entry.url);
        if (!label || (!prompt && !url) || seenIds.has(id)) continue;
        seenIds.add(id);
        const variant: A2uiButtonVariant =
          typeof entry.variant === "string" && VALID_BUTTON_VARIANTS.has(entry.variant as A2uiButtonVariant)
            ? (entry.variant as A2uiButtonVariant)
            : "secondary";
        buttons.push({
          id,
          label,
          variant,
          ...(prompt ? { prompt } : {}),
          ...(url ? { url } : {}),
          ...(prompt ? { submit: entry.submit !== false } : {})
        });
        if (buttons.length >= 8) break;
      }
      if (buttons.length === 0) return null;
      return { type: "button_group", buttons };
    }
    case "weather_card": {
      const location = cleanText(raw.location || raw.place, 120);
      const temperature = cleanText(raw.temperature || raw.temp, 32);
      const condition = cleanText(raw.condition, 80);
      if (!location || (!temperature && !condition)) return null;
      const unit = cleanOptionalText(raw.unit, 12);
      const high = cleanOptionalText(raw.high, 24);
      const low = cleanOptionalText(raw.low, 24);
      const feelsLike = cleanOptionalText(raw.feelsLike, 24);
      const humidity = cleanOptionalText(raw.humidity, 24);
      const wind = cleanOptionalText(raw.wind, 40);

      const parseNum = (v: unknown): number | undefined => {
        if (typeof v === "number" && Number.isFinite(v)) return v;
        if (typeof v === "string") {
          const m = v.match(/-?\d+(?:\.\d+)?/);
          if (m) {
            const n = Number(m[0]);
            if (Number.isFinite(n)) return n;
          }
        }
        return undefined;
      };

      const hourly: A2uiWeatherHourlyItem[] = [];
      if (Array.isArray(raw.hourly)) {
        for (const entry of raw.hourly) {
          if (!isRecord(entry)) continue;
          const time = cleanText(entry.time, 32);
          const temp = cleanText(
            typeof entry.temp === "number" ? `${Math.round(entry.temp)}°` : entry.temp,
            24
          );
          if (!time || !temp) continue;
          const cond = cleanOptionalText(entry.condition, 60);
          const precip = cleanOptionalText(entry.precip, 24);
          hourly.push({
            time,
            temp,
            ...(cond ? { condition: cond } : {}),
            ...(precip ? { precip } : {})
          });
          if (hourly.length >= 12) break;
        }
      }

      const daily: A2uiWeatherDailyItem[] = [];
      if (Array.isArray(raw.daily)) {
        for (const entry of raw.daily) {
          if (!isRecord(entry)) continue;
          const day = cleanText(entry.day, 40);
          const lowNum = parseNum(entry.low);
          const highNum = parseNum(entry.high);
          if (!day || lowNum === undefined || highNum === undefined) continue;
          const cond = cleanOptionalText(entry.condition, 60);
          const precip = cleanOptionalText(entry.precip, 24);
          daily.push({
            day,
            low: Math.min(lowNum, highNum),
            high: Math.max(lowNum, highNum),
            ...(cond ? { condition: cond } : {}),
            ...(precip ? { precip } : {})
          });
          if (daily.length >= 10) break;
        }
      }

      return {
        type: "weather_card",
        location,
        temperature: temperature || "—",
        condition: condition || "Clear",
        ...(unit ? { unit } : {}),
        ...(high ? { high } : {}),
        ...(low ? { low } : {}),
        ...(feelsLike ? { feelsLike } : {}),
        ...(humidity ? { humidity } : {}),
        ...(wind ? { wind } : {}),
        ...(hourly.length ? { hourly } : {}),
        ...(daily.length ? { daily } : {})
      };
    }
    case "flight_card": {
      const airline = cleanText(raw.airline, 80);
      const fromCode = cleanText(raw.fromCode || raw.from, 16);
      const toCode = cleanText(raw.toCode || raw.to, 16);
      const price = cleanText(raw.price, 40);
      if (!airline || !fromCode || !toCode || !price) return null;
      const flightNumber = cleanOptionalText(raw.flightNumber, 32);
      const fromCity = cleanOptionalText(raw.fromCity, 60);
      const toCity = cleanOptionalText(raw.toCity, 60);
      const departTime = cleanOptionalText(raw.departTime || raw.depart, 24);
      const arriveTime = cleanOptionalText(raw.arriveTime || raw.arrive, 24);
      const duration = cleanOptionalText(raw.duration, 32);
      const stops = typeof raw.stops === "number" && Number.isFinite(raw.stops) ? Math.max(0, Math.round(raw.stops)) : undefined;
      const stopsLabel = cleanOptionalText(raw.stopsLabel, 32);
      const cabin = cleanOptionalText(raw.cabin, 40);
      const date = cleanOptionalText(raw.date, 40);
      const badge = cleanOptionalText(raw.badge, 40);
      const actionLabel = cleanOptionalText(raw.actionLabel, 60);
      const actionPrompt = cleanOptionalText(raw.actionPrompt, 320);
      return {
        type: "flight_card",
        airline,
        fromCode,
        toCode,
        price,
        ...(flightNumber ? { flightNumber } : {}),
        ...(fromCity ? { fromCity } : {}),
        ...(toCity ? { toCity } : {}),
        ...(departTime ? { departTime } : {}),
        ...(arriveTime ? { arriveTime } : {}),
        ...(duration ? { duration } : {}),
        ...(stops !== undefined ? { stops } : {}),
        ...(stopsLabel ? { stopsLabel } : {}),
        ...(cabin ? { cabin } : {}),
        ...(date ? { date } : {}),
        ...(badge ? { badge } : {}),
        ...(actionLabel ? { actionLabel } : {}),
        ...(actionPrompt ? { actionPrompt } : {})
      };
    }
    case "product_card": {
      const name = cleanText(raw.name || raw.title, 140);
      const price = cleanText(raw.price, 40);
      if (!name || !price) return null;
      const compareAt = cleanOptionalText(raw.compareAt, 40);
      const image = cleanSafeImageSrc(raw.image);
      const rating = typeof raw.rating === "number" && Number.isFinite(raw.rating)
        ? Math.min(5, Math.max(0, raw.rating))
        : undefined;
      const reviews = typeof raw.reviews === "number" && Number.isFinite(raw.reviews)
        ? Math.max(0, Math.round(raw.reviews))
        : undefined;
      const badge = cleanOptionalText(raw.badge, 48);
      const specs = Array.isArray(raw.specs)
        ? raw.specs.map((s) => cleanText(s, 100)).filter(Boolean).slice(0, 8)
        : [];
      const actionLabel = cleanOptionalText(raw.actionLabel, 60);
      const actionPrompt = cleanOptionalText(raw.actionPrompt, 320);
      const url = cleanSafeHttpUrl(raw.url);
      return {
        type: "product_card",
        name,
        price,
        ...(compareAt ? { compareAt } : {}),
        ...(image ? { image } : {}),
        ...(rating !== undefined ? { rating } : {}),
        ...(reviews !== undefined ? { reviews } : {}),
        ...(badge ? { badge } : {}),
        ...(specs.length ? { specs } : {}),
        ...(actionLabel ? { actionLabel } : {}),
        ...(actionPrompt ? { actionPrompt } : {}),
        ...(url ? { url } : {})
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
    case "accordion":
      return node.items.map((item) => item.child).filter((id): id is string => Boolean(id));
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
      const defaultTabId =
        node.defaultTabId && tabs.some((tab) => tab.id === node.defaultTabId)
          ? node.defaultTabId
          : undefined;
      return {
        type: "tabs",
        tabs,
        ...(defaultTabId ? { defaultTabId } : {})
      };
    }
    case "accordion": {
      const items = node.items
        .map((item) => {
          const validChild = item.child && validIds.has(item.child) ? item.child : undefined;
          if (!validChild && !item.body) return null;
          return {
            id: item.id,
            title: item.title,
            ...(item.summary ? { summary: item.summary } : {}),
            ...(validChild ? { child: validChild } : {}),
            ...(item.body ? { body: item.body } : {}),
            ...(item.defaultOpen ? { defaultOpen: true } : {})
          };
        })
        .filter((item): item is A2uiAccordionItem => item !== null);
      if (items.length === 0) return null;
      return {
        type: "accordion",
        items,
        ...(node.allowMultiple ? { allowMultiple: true } : {})
      };
    }
    default:
      return node;
  }
}

/**
 * Validates and sanitizes an untrusted A2UI surface payload into a safe, acyclic
 * component graph. Expands any registered macros first so clients always render
 * plain standard A2UI components. Returns `null` when the payload has no valid root.
 */
export function sanitizeA2uiSurface(raw: unknown): A2uiSurface | null {
  if (!isRecord(raw)) return null;
  const surfaceId = cleanText(raw.surfaceId, 100);
  const root = cleanText(raw.root, 80);
  if (!surfaceId || !root || !isRecord(raw.components)) return null;

  const expandedComponents = expandA2uiMacros(raw.components);

  const parsed = new Map<string, A2uiComponentNode>();
  for (const [rawId, rawNode] of Object.entries(expandedComponents)) {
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
      const hasInlineBody =
        node.type === "accordion" && node.items.some((item) => Boolean(item.body));
      if (validChildCount === 0 && !hasInlineBody) {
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
