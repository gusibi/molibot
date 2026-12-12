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
  numbered?: boolean;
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
  /** Local asset a trusted host adapter attaches to the chip (e.g. a channel logo). */
  icon?: string;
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

export type A2uiButtonVariant = "primary" | "secondary" | "danger" | "ghost";

export interface A2uiButtonItem {
  id: string;
  label: string;
  variant?: A2uiButtonVariant;
  prompt?: string;
  url?: string;
  submit?: boolean;
  /** Host-handled application command (used by trusted workflow/home adapters). */
  command?: string;
  payload?: Record<string, unknown>;
  disabled?: boolean;
  loading?: boolean;
  /**
   * Set by a trusted host adapter on a button that toggles a region it owns, so
   * assistive tech hears the toggle state. Model-emitted buttons never carry it.
   */
  expanded?: boolean;
}

export interface A2uiButtonGroupNode {
  type: "button_group";
  buttons: A2uiButtonItem[];
  /** Enable keyboard decision shortcuts (1..9, Cmd+Enter for defaultId, Esc for dangerId). */
  shortcuts?: boolean;
  shortcutScopeId?: string;
  defaultId?: string;
  dangerId?: string;
  disabled?: boolean;
  submitting?: boolean;
  submittingLabel?: string;
}

export interface A2uiCodeDiffNode {
  type: "code_diff";
  path?: string;
  diff: string;
  maxLines?: number;
  truncatedLabel?: string;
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
  size?: string;
  mimeType?: string;
  url?: string;
}

export interface A2uiFileListNode {
  type: "file_list";
  title?: string;
  subtitle?: string;
  files: A2uiFileListItem[];
}

export interface A2uiChecklistItem {
  id: string;
  label: string;
  detail?: string;
  checked?: boolean;
  badge?: string;
  meta?: string;
  priority?: "high" | "medium" | "low";
}

export interface A2uiChecklistNode {
  type: "checklist";
  title?: string;
  items: A2uiChecklistItem[];
  interactive?: boolean;
  showProgress?: boolean;
  submitLabel?: string;
  submitPrompt?: string;
}

export interface A2uiDraftCardNode {
  type: "draft_card";
  channel?: string;
  recipient?: string;
  subject?: string;
  body: string;
  editable?: boolean;
  tone?: A2uiTone;
  badge?: string;
  primaryActionLabel?: string;
  primaryActionPrompt?: string;
  secondaryActionLabel?: string;
  secondaryActionPrompt?: string;
}

export type A2uiReminderStatus = "upcoming" | "due" | "done" | "snoozed";

export interface A2uiReminderCardNode {
  type: "reminder_card";
  title: string;
  date?: string;
  time?: string;
  countdown?: string;
  recurrence?: string;
  location?: string;
  notes?: string;
  status?: A2uiReminderStatus;
  tone?: A2uiTone;
  actions?: A2uiButtonItem[];
}

export interface A2uiDigestCardNode {
  type: "digest_card";
  source?: string;
  category?: string;
  date?: string;
  readTime?: string;
  title: string;
  summary?: string;
  highlights?: string[];
  image?: string;
  url?: string;
  badge?: string;
  tags?: string[];
  actionLabel?: string;
  actionPrompt?: string;
}

export interface A2uiFinanceMetric {
  label: string;
  value: string;
  mono?: boolean;
}

export interface A2uiFinanceCardNode {
  type: "finance_card";
  symbol: string;
  name?: string;
  market?: string;
  price: string;
  change?: string;
  changePercent?: string;
  direction?: "up" | "down" | "flat";
  currency?: string;
  sparkline?: number[];
  metrics?: A2uiFinanceMetric[];
  updatedAt?: string;
  badge?: string;
}

export interface A2uiHabitDay {
  label: string;
  done: boolean;
  value?: number;
}

export interface A2uiHabitCardNode {
  type: "habit_card";
  title: string;
  subtitle?: string;
  streak?: number;
  streakUnit?: string;
  completed?: number;
  goal?: number;
  unit?: string;
  tone?: A2uiTone;
  days?: A2uiHabitDay[];
  actionLabel?: string;
  actionPrompt?: string;
}

export type A2uiFormFieldKind =
  | "text"
  | "textarea"
  | "number"
  | "date"
  | "time"
  | "select"
  | "switch";

export interface A2uiFormOption {
  value: string;
  label: string;
}

export interface A2uiFormField {
  id: string;
  label: string;
  kind: A2uiFormFieldKind;
  placeholder?: string;
  defaultValue?: string | number | boolean;
  required?: boolean;
  options?: A2uiFormOption[];
  help?: string;
}

export interface A2uiFormCardNode {
  type: "form_card";
  title?: string;
  description?: string;
  fields: A2uiFormField[];
  submitLabel?: string;
  submitPrompt?: string;
}

export interface A2uiMemoryDiffNode {
  type: "memory_diff";
  category?: string;
  scope?: string;
  title?: string;
  before?: string;
  after: string;
  reason?: string;
  confidence?: string;
  badge?: string;
  actions?: A2uiButtonItem[];
}

export interface A2uiAudioCardNode {
  type: "audio_card";
  src: string;
  title?: string;
  subtitle?: string;
  duration?: string;
  badge?: string;
  transcript?: string;
  downloadable?: boolean;
  tags?: string[];
}

export interface A2uiFlashcardItem {
  id?: string;
  front: string;
  frontHint?: string;
  back: string;
  example?: string;
  audioSrc?: string;
  tag?: string;
}

export interface A2uiFlashcardNode {
  type: "flashcard";
  deck?: string;
  cards: A2uiFlashcardItem[];
  actionPrompt?: string;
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
  | A2uiCodeDiffNode
  | A2uiWeatherCardNode
  | A2uiFlightCardNode
  | A2uiProductCardNode
  | A2uiMiniAppCardNode
  | A2uiFileListNode
  | A2uiChecklistNode
  | A2uiDraftCardNode
  | A2uiReminderCardNode
  | A2uiDigestCardNode
  | A2uiFinanceCardNode
  | A2uiHabitCardNode
  | A2uiFormCardNode
  | A2uiMemoryDiffNode
  | A2uiAudioCardNode
  | A2uiFlashcardNode;

export type A2uiComponentType = A2uiComponentNode["type"];

export type A2uiSurfaceAction =
  | { kind: "send_prompt"; prompt: string; label?: string }
  | { kind: "fill_prompt"; prompt: string; label?: string }
  | { kind: "open_url"; url: string; label?: string }
  | { kind: "command"; command: string; payload?: Record<string, unknown>; label?: string };

export interface A2uiSurfaceBadge {
  label: string;
  tone?: A2uiTone;
  dot?: boolean;
}

export type A2uiSurfaceVariant =
  | "default"
  | "approval"
  | "briefing"
  | "plan"
  | "memory"
  | "materials"
  | "channel"
  | "alert";

export interface A2uiSurface {
  version: A2uiVersion;
  surfaceId: string;
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  variant?: A2uiSurfaceVariant;
  badge?: A2uiSurfaceBadge;
  timestamp?: string;
  timestampIso?: string;
  waitingSince?: number;
  waitingLabel?: string;
  tone?: A2uiTone;
  compact?: boolean;
  headerAction?: A2uiSurfaceAction;
  dismissAction?: A2uiSurfaceAction;
  dismissLabel?: string;
  testId?: string;
  decisionId?: string;
  root: string;
  components: Record<string, A2uiComponentNode>;
}
