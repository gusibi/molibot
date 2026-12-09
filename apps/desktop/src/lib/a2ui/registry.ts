import type { Component } from "svelte";
import type { A2uiComponentNode, A2uiComponentType, A2uiSurface } from "@molibot/shared/a2ui/types";
import type { A2uiRenderContext } from "./context";
import A2uiStack from "./components/A2uiStack.svelte";
import A2uiGrid from "./components/A2uiGrid.svelte";
import A2uiSection from "./components/A2uiSection.svelte";
import A2uiMetric from "./components/A2uiMetric.svelte";
import A2uiKeyValue from "./components/A2uiKeyValue.svelte";
import A2uiTable from "./components/A2uiTable.svelte";
import A2uiCallout from "./components/A2uiCallout.svelte";
import A2uiTimeline from "./components/A2uiTimeline.svelte";
import A2uiTabs from "./components/A2uiTabs.svelte";
import A2uiText from "./components/A2uiText.svelte";
import A2uiChart from "./components/A2uiChart.svelte";
import A2uiMiniAppCard from "./components/A2uiMiniAppCard.svelte";
import A2uiFileList from "./components/A2uiFileList.svelte";

export interface A2uiNodeComponentProps<T extends A2uiComponentNode = A2uiComponentNode> {
  node: T;
  surface: A2uiSurface;
  ctx: A2uiRenderContext;
  depth: number;
  visited: ReadonlySet<string>;
}

export type A2uiComponentRenderer = Component<any>;

export interface A2uiCatalogRegistry {
  get(type: A2uiComponentType | string): A2uiComponentRenderer | undefined;
  register(type: string, component: A2uiComponentRenderer): void;
  has(type: string): boolean;
  types(): string[];
}

export function createA2uiRegistry(
  initial: Record<string, A2uiComponentRenderer> = {}
): A2uiCatalogRegistry {
  const map = new Map<string, A2uiComponentRenderer>(Object.entries(initial));
  return {
    get: (type) => map.get(type),
    register: (type, component) => {
      map.set(type, component);
    },
    has: (type) => map.has(type),
    types: () => [...map.keys()]
  };
}

/**
 * Default Desktop A2UI component catalog.
 * Add new components here so both `render_ui` and adapted native cards
 * resolve through one unified registry.
 */
export const defaultA2uiRegistry: A2uiCatalogRegistry = createA2uiRegistry({
  stack: A2uiStack,
  grid: A2uiGrid,
  section: A2uiSection,
  metric: A2uiMetric,
  key_value: A2uiKeyValue,
  table: A2uiTable,
  callout: A2uiCallout,
  timeline: A2uiTimeline,
  tabs: A2uiTabs,
  text: A2uiText,
  chart: A2uiChart,
  miniapp_card: A2uiMiniAppCard,
  file_list: A2uiFileList
});
