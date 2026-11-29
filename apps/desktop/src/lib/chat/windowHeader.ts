import { writable } from "svelte/store";
import type { Snippet } from "svelte";

/**
 * The content pane's identity: the session head inside the pane's own surface.
 * Pages do not render their own title bar; they publish their title, secondary
 * context and action row here, and the shared pane (`ChatView` → `ChatSessionHead`)
 * renders them at the top of the content card, next to the Agent's avatar
 * (see DESIGN.md: one content surface).
 *
 * `actions` is a Svelte snippet owned by whichever page is mounted, so it keeps
 * that page's handlers and reactive state. Each provider carries an `owner`
 * token and only clears the store on unmount when it still owns it, so a page
 * swap can never blank out the page that mounted in its place.
 */
export type WindowHeaderContent = {
  title: string;
  sourceLabel: string;
  agentLabel: string;
  agentAvatar: string;
  onAgentClick: (() => void) | null;
  subtitle: string;
  searching: boolean;
  actions: Snippet | null;
  owner: symbol | null;
};

export const emptyWindowHeader: WindowHeaderContent = {
  title: "",
  sourceLabel: "",
  agentLabel: "",
  agentAvatar: "",
  onAgentClick: null,
  subtitle: "",
  searching: false,
  actions: null,
  owner: null
};

export const windowHeader = writable<WindowHeaderContent>({ ...emptyWindowHeader });
