export type A2uiVersion = "a2ui/1.0";

export type A2uiTone = "neutral" | "accent" | "positive" | "warning" | "danger";

export interface A2uiStackNode {
  type: "stack";
  direction?: "vertical" | "horizontal";
  gap?: "sm" | "md" | "lg";
  children: string[];
}

export interface A2uiGridNode {
  type: "grid";
  columns?: 2 | 3 | 4;
  children: string[];
}

export interface A2uiSectionNode {
  type: "section";
  title?: string;
  children: string[];
}

export interface A2uiMetricNode {
  type: "metric";
  label: string;
  value: string;
  delta?: string;
  caption?: string;
  tone?: A2uiTone;
  sparkline?: number[];
}

export interface A2uiKeyValueItem {
  label: string;
  value: string;
  tone?: A2uiTone;
  mono?: boolean;
}

export interface A2uiKeyValueNode {
  type: "key_value";
  items: A2uiKeyValueItem[];
}

export interface A2uiTableColumn {
  key: string;
  label: string;
  align?: "left" | "center" | "right";
  mono?: boolean;
}

export type A2uiTableCellValue = string | number | boolean | null;

export interface A2uiTableNode {
  type: "table";
  columns: A2uiTableColumn[];
  rows: Array<Record<string, A2uiTableCellValue>>;
  searchable?: boolean;
  sortable?: boolean;
}

export interface A2uiCalloutNode {
  type: "callout";
  tone?: A2uiTone;
  title?: string;
  body: string;
}

export type A2uiTimelineStatus = "done" | "active" | "pending" | "error";

export interface A2uiTimelineItem {
  title: string;
  detail?: string;
  meta?: string;
  status?: A2uiTimelineStatus;
}

export interface A2uiTimelineNode {
  type: "timeline";
  items: A2uiTimelineItem[];
}

export interface A2uiTabItem {
  id: string;
  label: string;
  child: string;
}

export interface A2uiTabsNode {
  type: "tabs";
  tabs: A2uiTabItem[];
  defaultTabId?: string;
}

export interface A2uiTextNode {
  type: "text";
  content: string;
  variant?: "body" | "muted" | "mono";
}

export type A2uiChartKind = "bar" | "line" | "horizontal_bar" | "area" | "pie";

export interface A2uiChartSeries {
  name: string;
  values: Array<number | null>;
  tone?: A2uiTone;
}

export interface A2uiChartNode {
  type: "chart";
  kind: A2uiChartKind;
  title?: string;
  unit?: string;
  labels: string[];
  series: A2uiChartSeries[];
  showValues?: boolean;
  donut?: boolean;
}

export type A2uiProgressVariant = "bar" | "ring" | "gauge";

export interface A2uiProgressNode {
  type: "progress";
  variant?: A2uiProgressVariant;
  label?: string;
  value: number;
  max?: number;
  caption?: string;
  tone?: A2uiTone;
  showValue?: boolean;
}

export interface A2uiComparisonItem {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  highlight?: boolean;
}

export interface A2uiComparisonRow {
  label: string;
  values: Record<string, A2uiTableCellValue>;
}

export interface A2uiComparisonNode {
  type: "comparison";
  items: A2uiComparisonItem[];
  rows: A2uiComparisonRow[];
}

export interface A2uiAccordionItem {
  id: string;
  title: string;
  summary?: string;
  child?: string;
  body?: string;
  defaultOpen?: boolean;
}

export interface A2uiAccordionNode {
  type: "accordion";
  items: A2uiAccordionItem[];
  allowMultiple?: boolean;
}

export interface A2uiTagItem {
  label: string;
  tone?: A2uiTone;
}

export interface A2uiTagListNode {
  type: "tag_list";
  items: A2uiTagItem[];
}

export interface A2uiLinkCardItem {
  title: string;
  url: string;
  description?: string;
  domain?: string;
  badge?: string;
}

export interface A2uiLinkCardNode {
  type: "link_card";
  items: A2uiLinkCardItem[];
}

export interface A2uiAgendaItem {
  time: string;
  title: string;
  location?: string;
  detail?: string;
  attendees?: string[];
  status?: A2uiTimelineStatus;
}

export interface A2uiAgendaNode {
  type: "agenda";
  items: A2uiAgendaItem[];
}

export interface A2uiImageGridItem {
  src: string;
  alt?: string;
  caption?: string;
  badge?: string;
}

export type A2uiImageGalleryLayout = "auto" | "bento" | "grid" | "carousel";

export interface A2uiImageGridNode {
  type: "image_grid" | "image_gallery";
  title?: string;
  layout?: A2uiImageGalleryLayout;
  columns?: 2 | 3 | 4;
  items: A2uiImageGridItem[];
}

export interface A2uiEntityField {
  label: string;
  value: string;
  mono?: boolean;
}

export interface A2uiEntityCardNode {
  type: "entity_card";
  title: string;
  subtitle?: string;
  avatar?: string;
  badge?: string;
  tone?: A2uiTone;
  description?: string;
  tags?: string[];
  fields?: A2uiEntityField[];
}

export interface A2uiFollowUpItem {
  label: string;
  prompt: string;
  submit?: boolean;
}

export interface A2uiFollowUpNode {
  type: "follow_up";
  label?: string;
  items: A2uiFollowUpItem[];
}

export interface A2uiChoiceOption {
  id: string;
  label: string;
  description?: string;
}

export interface A2uiChoicePickerNode {
  type: "choice_picker";
  label?: string;
  prompt?: string;
  multiple?: boolean;
  options: A2uiChoiceOption[];
  defaultSelected?: string[];
  submitLabel?: string;
}

export type A2uiButtonVariant = "primary" | "secondary" | "danger";

export interface A2uiButtonItem {
  id: string;
  label: string;
  variant?: A2uiButtonVariant;
  prompt?: string;
  url?: string;
  submit?: boolean;
}

export interface A2uiButtonGroupNode {
  type: "button_group";
  buttons: A2uiButtonItem[];
}

export interface A2uiMiniAppField {
  label: string;
  value: string;
}

export interface A2uiMiniAppCardNode {
  type: "miniapp_card";
  icon?: string;
  title: string;
  subtitle?: string;
  fields: A2uiMiniAppField[];
  link?: string;
}

export interface A2uiFileListItem {
  key: string;
  path: string;
  name: string;
  action: "created" | "modified";
  source: "project" | "session";
  fileId?: string;
}

export interface A2uiFileListNode {
  type: "file_list";
  files: A2uiFileListItem[];
}

export interface A2uiWeatherHourlyItem {
  time: string;
  temp: string;
  condition?: string;
  precip?: string;
}

export interface A2uiWeatherDailyItem {
  day: string;
  condition?: string;
  low: number;
  high: number;
  precip?: string;
}

export interface A2uiWeatherCardNode {
  type: "weather_card";
  location: string;
  temperature: string;
  condition: string;
  unit?: string;
  high?: string;
  low?: string;
  feelsLike?: string;
  humidity?: string;
  wind?: string;
  hourly?: A2uiWeatherHourlyItem[];
  daily?: A2uiWeatherDailyItem[];
}

export interface A2uiFlightCardNode {
  type: "flight_card";
  airline: string;
  flightNumber?: string;
  fromCode: string;
  toCode: string;
  fromCity?: string;
  toCity?: string;
  departTime?: string;
  arriveTime?: string;
  duration?: string;
  stops?: number;
  stopsLabel?: string;
  price: string;
  cabin?: string;
  date?: string;
  badge?: string;
  actionLabel?: string;
  actionPrompt?: string;
}

export interface A2uiProductCardNode {
  type: "product_card";
  name: string;
  price: string;
  compareAt?: string;
  image?: string;
  rating?: number;
  reviews?: number;
  badge?: string;
  specs?: string[];
  actionLabel?: string;
  actionPrompt?: string;
  url?: string;
}

export type A2uiComponentNode =
  | A2uiStackNode
  | A2uiGridNode
  | A2uiSectionNode
  | A2uiMetricNode
  | A2uiKeyValueNode
  | A2uiTableNode
  | A2uiCalloutNode
  | A2uiTimelineNode
  | A2uiTabsNode
  | A2uiTextNode
  | A2uiChartNode
  | A2uiProgressNode
  | A2uiComparisonNode
  | A2uiAccordionNode
  | A2uiTagListNode
  | A2uiLinkCardNode
  | A2uiAgendaNode
  | A2uiImageGridNode
  | A2uiEntityCardNode
  | A2uiFollowUpNode
  | A2uiChoicePickerNode
  | A2uiButtonGroupNode
  | A2uiWeatherCardNode
  | A2uiFlightCardNode
  | A2uiProductCardNode
  | A2uiMiniAppCardNode
  | A2uiFileListNode;

export type A2uiComponentType = A2uiComponentNode["type"];

export type A2uiSurfaceAction =
  | { kind: "send_prompt"; prompt: string; label?: string }
  | { kind: "fill_prompt"; prompt: string; label?: string }
  | { kind: "open_url"; url: string; label?: string };

export interface A2uiSurface {
  version: A2uiVersion;
  surfaceId: string;
  title?: string;
  subtitle?: string;
  root: string;
  components: Record<string, A2uiComponentNode>;
}
