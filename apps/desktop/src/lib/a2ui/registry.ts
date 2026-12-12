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
import A2uiProgress from "./components/A2uiProgress.svelte";
import A2uiComparison from "./components/A2uiComparison.svelte";
import A2uiAccordion from "./components/A2uiAccordion.svelte";
import A2uiTagList from "./components/A2uiTagList.svelte";
import A2uiLinkCard from "./components/A2uiLinkCard.svelte";
import A2uiAgenda from "./components/A2uiAgenda.svelte";
import A2uiImageGallery from "./components/A2uiImageGallery.svelte";
import A2uiEntityCard from "./components/A2uiEntityCard.svelte";
import A2uiFollowUp from "./components/A2uiFollowUp.svelte";
import A2uiChoicePicker from "./components/A2uiChoicePicker.svelte";
import A2uiButtonGroup from "./components/A2uiButtonGroup.svelte";
import A2uiCodeDiff from "./components/A2uiCodeDiff.svelte";
import A2uiWeatherCard from "./components/A2uiWeatherCard.svelte";
import A2uiFlightCard from "./components/A2uiFlightCard.svelte";
import A2uiProductCard from "./components/A2uiProductCard.svelte";
import A2uiMiniAppCard from "./components/A2uiMiniAppCard.svelte";
import A2uiFileList from "./components/A2uiFileList.svelte";
import A2uiChecklist from "./components/A2uiChecklist.svelte";
import A2uiDraftCard from "./components/A2uiDraftCard.svelte";
import A2uiReminderCard from "./components/A2uiReminderCard.svelte";
import A2uiDigestCard from "./components/A2uiDigestCard.svelte";
import A2uiFinanceCard from "./components/A2uiFinanceCard.svelte";
import A2uiHabitCard from "./components/A2uiHabitCard.svelte";
import A2uiFormCard from "./components/A2uiFormCard.svelte";
import A2uiMemoryDiff from "./components/A2uiMemoryDiff.svelte";
import A2uiAudioCard from "./components/A2uiAudioCard.svelte";
import A2uiFlashcard from "./components/A2uiFlashcard.svelte";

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
  progress: A2uiProgress,
  comparison: A2uiComparison,
  accordion: A2uiAccordion,
  tag_list: A2uiTagList,
  link_card: A2uiLinkCard,
  agenda: A2uiAgenda,
  image_gallery: A2uiImageGallery,
  image_grid: A2uiImageGallery,
  entity_card: A2uiEntityCard,
  follow_up: A2uiFollowUp,
  choice_picker: A2uiChoicePicker,
  button_group: A2uiButtonGroup,
  code_diff: A2uiCodeDiff,
  weather_card: A2uiWeatherCard,
  flight_card: A2uiFlightCard,
  product_card: A2uiProductCard,
  miniapp_card: A2uiMiniAppCard,
  file_list: A2uiFileList,
  checklist: A2uiChecklist,
  draft_card: A2uiDraftCard,
  reminder_card: A2uiReminderCard,
  digest_card: A2uiDigestCard,
  finance_card: A2uiFinanceCard,
  habit_card: A2uiHabitCard,
  form_card: A2uiFormCard,
  memory_diff: A2uiMemoryDiff,
  audio_card: A2uiAudioCard,
  flashcard: A2uiFlashcard
});
