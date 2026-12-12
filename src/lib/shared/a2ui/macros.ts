/**
 * Server/shared A2UI MacroExpander.
 *
 * A macro is a high-level component the model writes in one node. Before the
 * surface reaches the client, `expandA2uiMacros` expands it into standard A2UI
 * components, keeping the macro's id at its root and naming generated children
 * `<id>__<type>_<n>`. Clients render plain standard A2UI with zero macro code.
 */

const MAX_MACRO_DEPTH = 16;

export interface A2uiMacroContext {
  rootId: string;
  emit: (node: Record<string, unknown>, preferredId?: string) => string;
}

export interface A2uiMacroDefinition {
  name: string;
  description: string;
  expand: (raw: Record<string, unknown>, ctx: A2uiMacroContext) => Record<string, unknown> | null;
}

export function defineA2uiMacro(definition: A2uiMacroDefinition): A2uiMacroDefinition {
  return definition;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const match = value.match(/-?\d+(?:\.\d+)?/);
    if (match) {
      const parsed = Number(match[0]);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

function strOrNum(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(Math.round(value * 10) / 10);
  }
  return str(value);
}

/**
 * Expands `weather_report` (including shorthand `hourly: { labels, values }`
 * format) into the dedicated `weather_card` component.
 */
export const weatherReportMacro = defineA2uiMacro({
  name: "weather_report",
  description:
    "Weather hero card: location, temperature, condition, high?, low?, feelsLike?, humidity?, wind?, unit?, hourly?:[{ time, temp, condition?, precip? }] | { labels:string[], values:number[] }, daily?:[{ day, condition?, low, high, precip? }].",
  expand(raw) {
    const location = str(raw.location || raw.place);
    const rawUnit = str(raw.unit);
    const unit = rawUnit === "C" || rawUnit === "c" ? "°C" : rawUnit === "F" || rawUnit === "f" ? "°F" : rawUnit || "°C";
    const tempVal = raw.temperature ?? raw.temp ?? raw.currentTemp ?? raw.current;
    const temperature = typeof tempVal === "number" && Number.isFinite(tempVal)
      ? `${Math.round(tempVal * 10) / 10}${unit}`
      : str(tempVal);
    const condition = str(raw.condition);
    if (!location || (!temperature && !condition)) return null;

    let hourlyItems: Array<Record<string, unknown>> | undefined;

    if (Array.isArray(raw.hourly)) {
      hourlyItems = raw.hourly
        .map((entry) => asRecord(entry))
        .filter((entry): entry is Record<string, unknown> => Boolean(entry));
    } else {
      const hourlyRec = asRecord(raw.hourly);
      if (hourlyRec && Array.isArray(hourlyRec.labels) && Array.isArray(hourlyRec.values)) {
        const hourlyValues = hourlyRec.values;
        hourlyItems = hourlyRec.labels.slice(0, 12).map((label, idx) => {
          const val = hourlyValues[idx];
          const numVal = parseNumber(val);
          return {
            time: typeof label === "string" ? label : String(label ?? ""),
            temp: numVal !== undefined ? `${Math.round(numVal)}°` : str(val),
            condition
          };
        });
      }
    }

    const high = raw.high !== undefined ? raw.high : undefined;
    const low = raw.low !== undefined ? raw.low : undefined;
    const feelsLike = raw.feelsLike ?? raw.feels_like;
    const humidity = raw.humidity;
    const wind = strOrNum(raw.wind);

    return {
      type: "weather_card",
      location,
      ...(temperature ? { temperature } : {}),
      condition: condition || "Clear",
      unit,
      ...(high !== undefined ? { high } : {}),
      ...(low !== undefined ? { low } : {}),
      ...(feelsLike !== undefined ? { feelsLike } : {}),
      ...(humidity !== undefined ? { humidity } : {}),
      ...(wind ? { wind } : {}),
      ...(hourlyItems?.length ? { hourly: hourlyItems } : {}),
      ...(Array.isArray(raw.daily) ? { daily: raw.daily } : {})
    };
  }
});

export const kpiDashboardMacro = defineA2uiMacro({
  name: "kpi_dashboard",
  description:
    "KPI dashboard grid: metrics:[{ label, value, delta?, caption?, tone?, sparkline?:number[] }], columns?:2|3|4, note?:string.",
  expand(raw, ctx) {
    if (!Array.isArray(raw.metrics) || raw.metrics.length === 0) return null;
    const metricIds: string[] = [];
    for (const item of raw.metrics.slice(0, 12)) {
      const rec = asRecord(item);
      if (!rec) continue;
      const label = str(rec.label);
      const value = str(rec.value);
      if (!label || !value) continue;
      metricIds.push(
        ctx.emit({
          type: "metric",
          label,
          value,
          ...(str(rec.delta) ? { delta: str(rec.delta) } : {}),
          ...(str(rec.caption) ? { caption: str(rec.caption) } : {}),
          ...(str(rec.tone) ? { tone: str(rec.tone) } : {}),
          ...(Array.isArray(rec.sparkline) ? { sparkline: rec.sparkline } : {})
        })
      );
    }
    if (metricIds.length === 0) return null;

    const columns =
      raw.columns === 4 ? 4 : raw.columns === 3 ? 3 : raw.columns === 2 ? 2 : metricIds.length >= 3 ? 3 : 2;
    const note = str(raw.note);
    if (!note) {
      return {
        type: "grid",
        columns,
        children: metricIds
      };
    }

    const gridId = ctx.emit({
      type: "grid",
      columns,
      children: metricIds
    });
    const noteId = ctx.emit({
      type: "callout",
      tone: "neutral",
      body: note
    });

    return {
      type: "stack",
      direction: "vertical",
      gap: "sm",
      children: [gridId, noteId]
    };
  }
});

export const defaultA2uiMacros: ReadonlyMap<string, A2uiMacroDefinition> = new Map(
  [weatherReportMacro, kpiDashboardMacro].map((m) => [m.name, m])
);

/**
 * Expands any macro nodes in `components` into plain A2UI standard nodes.
 * Supports nested macro expansion up to 16 levels while keeping each macro's
 * original id at its root.
 */
export function expandA2uiMacros(
  rawComponents: Record<string, unknown>,
  macros: ReadonlyMap<string, A2uiMacroDefinition> = defaultA2uiMacros
): Record<string, unknown> {
  let current: Record<string, unknown> = { ...rawComponents };

  for (let pass = 0; pass < MAX_MACRO_DEPTH; pass++) {
    let expandedAny = false;
    const next: Record<string, unknown> = {};

    for (const [id, rawNode] of Object.entries(current)) {
      const rec = asRecord(rawNode);
      const type = rec ? str(rec.type) : "";
      const macro = type ? macros.get(type) : undefined;
      if (!macro || !rec) {
        next[id] = rawNode;
        continue;
      }

      const generated: Record<string, unknown> = {};
      const counters = new Map<string, number>();
      const ctx: A2uiMacroContext = {
        rootId: id,
        emit(node, preferredId) {
          const childType = str(node.type) || "node";
          const count = (counters.get(childType) ?? 0) + 1;
          counters.set(childType, count);
          const childId = preferredId || `${id}__${childType}_${count}`;
          generated[childId] = node;
          return childId;
        }
      };

      const rootReplacement = macro.expand(rec, ctx);
      if (!rootReplacement) {
        continue;
      }

      next[id] = rootReplacement;
      for (const [childId, childNode] of Object.entries(generated)) {
        if (!(childId in next) && !(childId in current)) {
          next[childId] = childNode;
        }
      }
      expandedAny = true;
    }

    current = next;
    if (!expandedAny) break;
  }

  return current;
}
