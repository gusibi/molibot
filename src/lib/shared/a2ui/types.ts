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

export type A2uiChartKind = "bar" | "line" | "horizontal_bar";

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
  | A2uiMiniAppCardNode
  | A2uiFileListNode;

export type A2uiComponentType = A2uiComponentNode["type"];

export interface A2uiSurface {
  version: A2uiVersion;
  surfaceId: string;
  title?: string;
  subtitle?: string;
  root: string;
  components: Record<string, A2uiComponentNode>;
}
