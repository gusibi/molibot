<script lang="ts">
  import AngleDown from "reicon-svelte/icons/AngleDown";
  import AngleLeft from "reicon-svelte/icons/AngleLeft";
  import AngleRight from "reicon-svelte/icons/AngleRight";
  import At from "reicon-svelte/icons/At";
  import BranchUp from "reicon-svelte/icons/BranchUp";
  import CaretRight from "reicon-svelte/icons/CaretRight";
  import Check from "reicon-svelte/icons/Check";
  import CodeFile from "reicon-svelte/icons/CodeFile";
  import Compress from "reicon-svelte/icons/Compress";
  import Copy from "reicon-svelte/icons/Copy";
  import Download from "reicon-svelte/icons/Download";
  import ExitFullscreen from "reicon-svelte/icons/ExitFullscreen";
  import Expand from "reicon-svelte/icons/Expand";
  import Folder from "reicon-svelte/icons/Folder";
  import FolderOpen from "reicon-svelte/icons/FolderOpen";
  import FileUp from "reicon-svelte/icons/FileUp";
  import Grid from "reicon-svelte/icons/Grid";
  import Home from "reicon-svelte/icons/Home";
  import Loader from "reicon-svelte/icons/Loader";
  import Magnifier from "reicon-svelte/icons/Magnifier";
  import Paperclip from "reicon-svelte/icons/Paperclip";
  import Refresh from "reicon-svelte/icons/Refresh";
  import RowVertical from "reicon-svelte/icons/RowVertical";
  import SquareArrowUp from "reicon-svelte/icons/SquareArrowUp";
  import X from "reicon-svelte/icons/X";
  import type { DesktopSessionFile } from "@molibot/desktop-contract";
  import { onDestroy, untrack } from "svelte";
  import type { Translation } from "../i18n";
  import { tablist } from "../a11y/tablist";
  import { rawPreviewKindFromName } from "@molibot/shared/filePreview";
  import { desktopFileContentUrl, fetchDesktopFileBlob, fetchDesktopProjectRawBlob, isTauriRuntime, listDesktopSessionFiles, artifactPreviewUrl, sessionArtifactToken, revealDesktopSessionFile } from "../api";
  import { saveBlobAsFile } from "../saveFile";
  import { html as renderDiffHtml } from "diff2html";
  import CodeViewer from "../projects/CodeViewer.svelte";
  import FileContextMenu from "../projects/FileContextMenu.svelte";
  import FileSearchPanel from "../projects/FileSearchPanel.svelte";
  import FileTreeNode from "../projects/FileTreeNode.svelte";
  import MediaViewer from "../projects/MediaViewer.svelte";
  import MiniAppPanel from "../miniapps/MiniAppPanel.svelte";
  import MiniAppIcon from "../miniapps/MiniAppIcon.svelte";
  import OverflowMenu from "../components/ui/OverflowMenu.svelte";
  import { miniAppsStore } from "../stores/miniapps.svelte";
  import { pickProjectDirectory, projectsStore } from "../stores/projects.svelte";
  import { fileIconKind, fileIconStyle, formatSize } from "../projects/fileIcons";
  import { isProjectDirectoryAccessError, sameProjectDirectory } from "../projects/projectDirectoryAccess";
  import { FILE_KIND_ICONS } from "../projects/fileKindIcons";
  import type { FileMenuItem } from "../projects/fileMenu";
  import {
    requestComposerInsertion,
    requestMiniAppComposerAttachment,
    requestMiniAppComposerInsertion,
    requestMiniAppSessionOpen
  } from "../projects/composerBridge";
  import type { SessionFileTouches } from "../projects/sessionFileTouches";
  import { ArtifactTabsStore, flattenTree, type ArtifactTab } from "./artifactTabsStore.svelte";
  import { shouldOpenArtifactAsDiff } from "./artifactOpenMode";
  import { matchViewer, hasSourceToggle, isTemplateDocument, type ArtifactScope } from "./viewerRegistry";
  import { resolveRelativeResourcePath } from "./markdownImages";
  import {
    availableSessionCategories,
    classifySessionFileCategory,
    filterSessionFiles,
    isImageThumbnailCandidate,
    splitProjectGitEntries,
    type SessionFileCategory
  } from "./filePanelHelpers";
  import HtmlPreview from "./HtmlPreview.svelte";
  import CsvTable from "./CsvTable.svelte";
  import SpreadsheetTable from "./SpreadsheetTable.svelte";
  import DocxPreview from "./DocxPreview.svelte";
  import PptxPreview from "./PptxPreview.svelte";
  import MarkdownPreview from "./MarkdownPreview.svelte";
  import JsonTree from "./JsonTree.svelte";
  import SvgViewer from "./SvgViewer.svelte";
  import SystemOpenCard from "./SystemOpenCard.svelte";
  import { matchesSessionOutputPath, type TurnFileItem } from "../chat/turnFiles";

  /**
   * Artifact Panel - the single right-hand inspector surface.
   *
   * Files and Mini Apps are two surfaces sharing one panel, switched by the
   * head's segmented control (PRD §3.38 revision 2). They deliberately do NOT
   * share a tab strip: one strip listing `AGENTS.md` beside a running expense
   * tracker made "go read a file" and "leave my app" look like the same gesture,
   * and each side keeps its own selection so switching returns you to where you
   * were.
   *
   * The Mini App surface stays mounted whenever any app is open and is hidden
   * with CSS, never removed - `display: none` keeps an iframe's document alive,
   * an `{#if}` destroys it.
   *
   * File tabs dispatch their viewer through the shared registry (`matchViewer`)
   * so no per-format `if/else` lives in the template, and every file tab shares
   * one action bar (reveal / open-with-system / copy path / download, plus
   * insert-as-`@`-reference in Project scope).
   */
  let {
    endpoint,
    projectId,
    projectRootPath = "",
    sessionId,
    profileId = "",
    scope,
    touches,
    miniApp = "",
    miniAppNonce = 0,
    miniAppDeepLinkPath = "",
    sessionFile = null,
    sessionFileNonce = 0,
    openPath = "",
    openPathNonce = 0,
    openPathAsDiff = false,
    turnFiles = [],
    turnFilesNonce = 0,
    turnFileKey = "",
    latestTurnFiles = [],
    readOnly = false,
    locale,
    theme,
    copy,
    onClose,
    motionClosing = false,
    onMotionEnd = () => {},
    isMaximized = false,
    onToggleMaximize
  }: {
    endpoint: string;
    projectId: string;
    /** Canonical Project root used to validate a native reauthorization pick. */
    projectRootPath?: string;
    sessionId: string;
    /** Web profile id for session-scope attachment fetches. */
    profileId?: string;
    scope: ArtifactScope;
    touches: SessionFileTouches;
    /** Mini App id to open on mount or on a live open request. */
    miniApp?: string;
    /** Bumped by the host to re-open `miniApp` even when the id is unchanged. */
    miniAppNonce?: number;
    /** App-defined locator when `miniApp` was opened from a deep link. */
    miniAppDeepLinkPath?: string;
    /** A chat attachment to open as a session-scope tab (Slice 1b). */
    sessionFile?: DesktopSessionFile | null;
    /** Bumped by the host so re-opening the same attachment re-activates its tab. */
    sessionFileNonce?: number;
    /**
     * Project-relative path to open as a tab, requested from outside the panel
     * (today: a file chip on a transcript's tool-activity list).
     */
    openPath?: string;
    /** Bumped by the host so re-requesting the same path re-activates its tab. */
    openPathNonce?: number;
    /** Open the path's diff rather than its contents — used for a written file. */
    openPathAsDiff?: boolean;
    /** Flat file results selected from one completed assistant turn. */
    turnFiles?: TurnFileItem[];
    turnFilesNonce?: number;
    turnFileKey?: string;
    /** Files produced by the most recent assistant turn (always kept current). */
    latestTurnFiles?: TurnFileItem[];
    /** True for read-only external channel views (hides auto-preview toggle). */
    readOnly?: boolean;
    locale: string;
    theme: "light" | "dark";
    copy: Translation;
    onClose: () => void;
    motionClosing?: boolean;
    onMotionEnd?: (event: TransitionEvent) => void;
    isMaximized?: boolean;
    onToggleMaximize?: () => void;
  } = $props();

  const store = new ArtifactTabsStore();

  /** Single-flow state: false shows the file list/tree, true shows the preview. */
  let previewOpen = $state(false);
  /** Measured panel width; a wide normal panel splits list + preview without fullscreen. */
  let panelWidth = $state(0);
  /** Below this the panel is too narrow for a tree beside a viewer. */
  const WIDE_SPLIT_MIN_WIDTH = 480;
  /** Remembered list scroll position across preview/mode hides (imperative, not reactive). */
  let browserScrollTop = 0;
  /** In wide mode, lets the user collapse/expand the left list column. */
  let wideSidebarCollapsed = $state(false);
  let lastObservedFileOpenSeq = 0;

  let tab = $state<"files" | "changes" | "attachments">("files");
  let attachments = $state<DesktopSessionFile[]>([]);
  let attachmentsLoading = $state(false);
  let attachmentsError = $state("");
  let copiedPath = $state("");
  let copiedContentId = $state("");
  let attachmentGeneration = 0;
  /** Dynamic category filter + filename query for the Session file list (shown only when > 5 files). */
  let sessionCategory = $state<SessionFileCategory>("all");
  let sessionQuery = $state("");
  /** Tracks thumbnails that failed to load so they fall back cleanly to file icons. */
  let brokenThumbIds = $state<Record<string, boolean>>({});
  /** Whether unrelated repository Git changes (outside this session) are expanded. */
  let otherChangesExpanded = $state(false);

  const FOLLOW_KEY = "molibot-desktop-file-follow";
  let panelElement = $state<HTMLElement | null>(null);
  let browserElement = $state<HTMLElement | null>(null);
  let viewerElement = $state<HTMLElement | null>(null);

  /** Auto-preview newly written files when the agent finishes or edits in real time. */
  let followAgentWrites = $state(localStorage.getItem(FOLLOW_KEY) !== "0");
  let lastFollowedPath = $state("");
  let followSession = $state("");

  let diffLayout = $state<"line-by-line" | "side-by-side">("line-by-line");
  /**
   * The user's explicit rendered/source choice; `null` defers to each viewer's
   * default. Markdown and SVG default rendered. HTML defaults rendered too -
   * unless the document carries template directives (`isTemplateDocument`), in
   * which case it is source wearing an `.html` extension: rendered it would show
   * stray `{{ }}` text and run its scripts against nothing. Derived next to
   * `viewer`/`activeText`, which decide the fallback.
   */
  let sourceOverride = $state<boolean | null>(null);
  /** Bumps to reload the HtmlPreview iframe after the agent rewrites the file. */
  let htmlRefreshKey = $state(0);

  let menu = $state<{ x: number; y: number; path: string; kind: string; items: FileMenuItem[] } | null>(null);
  let actionError = $state("");
  let reauthorizingProject = $state(false);
  let appliedTurnFilesNonce = $state(0);

  const activeTab = $derived(store.activeTab);
  const treeRows = $derived(flattenTree(store.dirs, store.expanded));
  const gitEntries = $derived(store.git?.status === "ok" ? store.git.entries : []);
  const dirtyPaths = $derived(new Set(gitEntries.map((entry) => entry.path)));
  const splitGit = $derived(splitProjectGitEntries(gitEntries, touches.written));
  const sessionEntries = $derived(splitGit.sessionEntries);
  const otherEntries = $derived(splitGit.otherEntries);
  const effectiveTurnFiles = $derived(turnFiles.length ? turnFiles : latestTurnFiles);
  const hasExpandedDirs = $derived(Object.values(store.expanded).some(Boolean));
  const diffHtml = $derived(
    activeTab?.kind === "diff" && activeTab.diff?.status === "diff" && activeTab.diff.content
      ? renderDiffHtml(activeTab.diff.content, {
          drawFileList: false,
          outputFormat: diffLayout,
          matching: "lines",
          renderNothingWhenEmpty: false
        })
      : ""
  );

  /** Path segments of the open tab, each carrying the directory it points at. */
  const breadcrumb = $derived.by(() => {
    const segments = (activeTab?.path ?? "").split("/").filter(Boolean);
    let prefix = "";
    return segments.map((name, index) => {
      prefix = prefix ? `${prefix}/${name}` : name;
      return { name, path: prefix, isLast: index === segments.length - 1 };
    });
  });

  /** What the viewer can stream for the open tab when it is not decodable text. */
  const rawKind = $derived(activeTab ? rawPreviewKindFromName(activeTab.name) : "file");
  /** Project raw streaming URL; session tabs stream through `sessionStreamUrl` instead. */
  const rawUrl = $derived(
    activeTab && activeTab.scope === "project" ? store.rawFileUrl(activeTab.path, activeTab.version) : ""
  );
  /** Streaming URL for a session-scope attachment (Range-supported, so video seeks). */
  const sessionStreamUrl = $derived(
    activeTab?.scope === "session" && activeTab.fileId
      ? store.sessionFileUrl(activeTab.fileId, activeTab.version)
      : ""
  );
  /** Whichever stream serves the open tab; every media-grade viewer reads this. */
  const activeMediaSrc = $derived(activeTab?.scope === "project" ? rawUrl : sessionStreamUrl);
  /**
   * Registry dispatch for the active file tab; drives the viewer body. Tabs
   * carry a declared MIME and media type, so they are passed through - the
   * store's loader dispatches on exactly the same inputs, and the two must
   * never disagree about a tab.
   */
  const viewer = $derived(
    activeTab && activeTab.kind === "file"
      ? matchViewer(
          {
            name: activeTab.name,
            mimeType: activeTab.mimeType,
            mediaType: activeTab.mediaType,
            scope: activeTab.scope
          },
          activeTab.scope === "project" ? activeTab.preview : null
        )
      : null
  );
  /** Whether the current viewer offers a rendered/source toggle at all. */
  const sourceToggleAvailable = $derived(Boolean(viewer && hasSourceToggle(viewer)));
  /** Decoded text for the active tab, whichever scope loaded it. */
  const activeText = $derived(
    activeTab?.kind !== "file"
      ? ""
      : activeTab.scope === "project"
        ? activeTab.preview?.status === "text"
          ? activeTab.preview.content
          : ""
        : activeTab.textContent
  );
  /**
   * Decoded text is ready to render. Project tabs trust the server's byte
   * detection (`text`), even for an empty file; Session tabs decode their own
   * blob, so an empty decode means there is no text to show.
   */
  const hasActiveText = $derived(
    activeTab?.kind === "file" && (
      activeTab.scope === "project"
        ? activeTab.preview?.status === "text"
        : activeText !== ""
    )
  );
  /** Rendered/source switch: the user's explicit choice wins, else the viewer default. */
  const showSource = $derived(
    sourceOverride ?? (viewer === "html" && activeText !== "" && isTemplateDocument(activeText))
  );
  /**
   * Iframe URL for the HTML preview, served through the artifact route in both
   * scopes.
   *
   * A blob URL has no path, so every relative `css/`, `img/` and `../assets/`
   * reference inside the page resolves to nothing - a multi-file page renders as
   * a bare skeleton. Routing Session previews through the same root-scoped
   * transport as Project previews is what makes those references work. Session
   * tabs fall back to their blob only when no route URL can be built (an
   * external read-only transcript, which the route declines to serve).
   */
  const htmlPreviewSrc = $derived.by(() => {
    if (viewer !== "html" || activeTab?.kind !== "file") return "";
    if (activeTab.scope === "project") {
      return projectId ? artifactPreviewUrl("project", projectId, activeTab.path, locale, theme) : "";
    }
    if (!sessionId || !activeTab.path) return "";
    const token = sessionArtifactToken({ profileId, sessionId, projectId: projectId || undefined });
    return artifactPreviewUrl("session", token, activeTab.path, locale, theme);
  });

  /**
   * Iframe URL for PDF previews. In Tauri, loopback URLs are blocked by CSP
   * `frame-src` / `object-src`, so PDFs route through the same `molibot-artifact://`
   * scheme as HTML previews; browser dev mode and external sessions without a
   * workspace path fall back to the direct media stream.
   */
  const pdfPreviewSrc = $derived.by(() => {
    if (rawKind !== "pdf" || !activeTab) return "";
    if (!isTauriRuntime()) return activeMediaSrc;
    let url = "";
    if (activeTab.scope === "project") {
      url = projectId && activeTab.path ? artifactPreviewUrl("project", projectId, activeTab.path, locale, theme) : "";
    } else if (sessionId && activeTab.path) {
      const token = sessionArtifactToken({ profileId, sessionId, projectId: projectId || undefined });
      url = artifactPreviewUrl("session", token, activeTab.path, locale, theme);
    }
    if (!url) return activeMediaSrc;
    return activeTab.version ? `${url}&v=${encodeURIComponent(String(activeTab.version))}` : url;
  });

  /**
   * Rewrites a markdown preview's relative image references to loadable URLs.
   *
   * A leaf-bundle `index.md` references its images by name
   * (`![alt](cloudflare-error-1102.png)`), but the preview renders in the
   * app's own document, where that relative src resolves against the app
   * origin and loads nothing. Resolving against the markdown file's own
   * directory and streaming the bytes through the file routes the panel
   * already uses — the raw Project route here, the artifact Session route (the
   * same transport the HTML preview rides) there — makes a moved-with-its-
   * images document render whole. References that are not relative (absolute
   * URLs, data URIs, paths escaping the root) pass through untouched.
   */
  const markdownImageResolver = $derived.by(() => {
    if (viewer !== "markdown" || activeTab?.kind !== "file" || !activeTab.path) return undefined;
    const baseDirectory = activeTab.path.includes("/")
      ? activeTab.path.slice(0, activeTab.path.lastIndexOf("/"))
      : "";
    if (activeTab.scope === "project") {
      if (!projectId) return undefined;
      return (href: string): string | null => {
        const resolved = resolveRelativeResourcePath(baseDirectory, href);
        return resolved ? store.rawFileUrl(resolved, activeTab.version) : null;
      };
    }
    if (!sessionId) return undefined;
    const token = sessionArtifactToken({ profileId, sessionId, projectId: projectId || undefined });
    return (href: string): string | null => {
      const resolved = resolveRelativeResourcePath(baseDirectory, href);
      return resolved ? artifactPreviewUrl("session", token, resolved, locale, theme) : null;
    };
  });

  /** Loads binary document bytes through the authorized desktop transport. */
  async function loadActiveBinaryBytes(): Promise<Blob> {
    const tab = store.activeTab;
    if (!tab || tab.kind !== "file") throw new Error("No binary document is selected.");
    if (tab.scope === "project") {
      return await fetchDesktopProjectRawBlob(endpoint, projectId, tab.path, tab.version);
    }
    if (!tab.fileId) throw new Error("The binary attachment is unavailable.");
    return await fetchDesktopFileBlob(endpoint, profileId || "personal", sessionId, tab.fileId, false, projectId || undefined);
  }
  /**
   * The Session artifact list - every file this conversation produced or
   * received. It is the Files surface in Session scope, where there is no
   * Project tree: without it, opening a Mini App beside a conversation left the
   * Files side of the panel showing nothing at all.
   */
  const panelTitle = $derived(scope === "project" ? copy.projectFilesPanel : copy.files);
  const sessionCategories = $derived(availableSessionCategories(attachments));
  const showSessionControls = $derived(attachments.length > 5);
  const filteredAttachments = $derived(filterSessionFiles(attachments, sessionCategory, sessionQuery));

  /** Session-scope files from the latest turn, deduplicated against the main list below. */
  const latestTurnSessionIds = $derived(
    new Set(
      effectiveTurnFiles
        .filter((item) => item.source === "session")
        .map((item) => item.fileId || item.path)
    )
  );
  const restSessionAttachments = $derived(
    sessionQuery.trim() || sessionCategory !== "all"
      ? filteredAttachments
      : filteredAttachments.filter(
          (file) => !latestTurnSessionIds.has(file.id) && !latestTurnSessionIds.has(file.local)
        )
  );

  /** True while the panel is showing its Mini App surface rather than files. */
  const miniAppActive = $derived(store.mode === "miniapps");
  const projectSearchActive = $derived(scope === "project" && store.searchOpen && !miniAppActive);
  const miniAppTabs = $derived(store.miniAppTabs);
  const fileTabs = $derived(store.fileTabs);
  /**
   * A normal (non-fullscreen) panel wide enough to keep the tree/list beside
   * the preview gets the same split as fullscreen. Search keeps its stacked
   * results-above-viewer layout (pitfall #80), so it stays out of this mode.
   */
  const adaptiveSplitActive = $derived(
    !miniAppActive && !projectSearchActive && !isMaximized && previewOpen
      && Boolean(activeTab) && panelWidth >= WIDE_SPLIT_MIN_WIDTH
  );
  /** Narrow side-panel single-flow preview mode (replaces vertical split). */
  const singleFlowPreview = $derived(
    !miniAppActive && !projectSearchActive && !isMaximized && previewOpen
      && Boolean(activeTab) && !adaptiveSplitActive
  );
  /** Wide split mode (left list/tree + right viewer): fullscreen or a wide panel. */
  const wideSplitActive = $derived(!miniAppActive && Boolean(activeTab) && (isMaximized || adaptiveSplitActive));
  /** Whether the viewer pane is currently visible. */
  const viewerVisible = $derived(!miniAppActive && Boolean(activeTab) && (previewOpen || isMaximized));
  /** Whether the browser/list pane is currently visible (kept mounted, hidden by CSS). */
  const browserVisible = $derived(!miniAppActive && !singleFlowPreview && (!wideSplitActive || !wideSidebarCollapsed));
  /** Whether the currently previewed project file has Git changes (enables Diff | Full switch). */
  const activeTabHasDiff = $derived(
    Boolean(activeTab && activeTab.scope === "project" && dirtyPaths.has(activeTab.path))
  );
  /** Stable per-file identity across `file` and `diff` tabs of the same file. */
  const activeFileIdentity = $derived(
    activeTab ? `${activeTab.scope}:${activeTab.path || activeTab.fileId}` : ""
  );
  let lastSourceFileIdentity = "";
  /** Viewer type for the active tab even when currently viewing its diff. */
  const activeFileViewer = $derived(
    activeTab
      ? matchViewer({
          name: activeTab.name,
          mimeType: activeTab.mimeType,
          mediaType: activeTab.mediaType,
          scope: activeTab.scope
        })
      : null
  );
  const activeCanPreviewRendered = $derived(Boolean(activeFileViewer && hasSourceToggle(activeFileViewer)));

  /**
   * Session attachments in the order the list renders them: the current turn's
   * generated group first (when unfiltered), then the rest of the visible list.
   * Stepping must follow what the user sees, not the raw newest-first array.
   */
  const navigableSessionFiles = $derived.by<DesktopSessionFile[]>(() => {
    const showFeatured = effectiveTurnFiles.length > 0 && !sessionQuery.trim() && sessionCategory === "all";
    if (!showFeatured) return filteredAttachments;
    const ordered: DesktopSessionFile[] = [];
    const seen = new Set<string>();
    for (const file of effectiveTurnFiles) {
      const matched = attachments.find((candidate) =>
        (file.fileId && candidate.id === file.fileId) || matchesSessionOutputPath(candidate.local, file.path)
      );
      if (matched && !seen.has(matched.id)) {
        seen.add(matched.id);
        ordered.push(matched);
      }
    }
    for (const file of restSessionAttachments) {
      if (!seen.has(file.id)) {
        seen.add(file.id);
        ordered.push(file);
      }
    }
    return ordered;
  });

  /** Ordered list of sibling items for quick ‹ 1 / N › stepping while previewing. */
  interface NavigableItem {
    key: string;
    open: () => void;
  }
  const navigableItems = $derived.by<NavigableItem[]>(() => {
    if (scope === "session") {
      return navigableSessionFiles.map((file) => ({
        key: `session:${file.id}`,
        open: () => void store.openSessionFile(file)
      }));
    }
    if (tab === "changes") {
      const list = otherChangesExpanded || sessionEntries.length === 0
        ? [...sessionEntries, ...otherEntries]
        : sessionEntries;
      return list.map((entry) => ({
        key: `project:${entry.path}`,
        open: () => void store.openDiff(entry.path)
      }));
    }
    if (tab === "attachments") {
      return attachments.map((file) => ({
        key: `session:${file.id}`,
        open: () => void store.openSessionFile(file)
      }));
    }
    // "全部" tree: the visible file rows in tree order, so stepping matches the list.
    return treeRows
      .filter((row) => row.kind === "file")
      .map((row) => ({
        key: `project:${row.path}`,
        open: () => void store.openFile(row.path)
      }));
  });
  const activeNavKey = $derived(
    !activeTab
      ? ""
      : activeTab.scope === "session"
        ? `session:${activeTab.fileId}`
        : `project:${activeTab.path}`
  );
  const activeNavIndex = $derived(
    activeNavKey ? navigableItems.findIndex((item) => item.key === activeNavKey) : -1
  );

  /** Mini App catalog entry for the visible app's head. */
  const miniAppEntry = $derived(
    store.activeMiniAppTab
      ? miniAppsStore.items.find((item) => item.id === store.activeMiniAppTab!.appId) ?? null
      : null
  );

  /** Catalog entry for any Mini App tab, for its own tab label and icon. */
  function miniAppInfo(appId: string) {
    return miniAppsStore.items.find((item) => item.id === appId) ?? null;
  }

  function categoryLabel(category: SessionFileCategory): string {
    if (category === "all") return copy.fileFilterAll;
    if (category === "web") return copy.filePanelCatWeb;
    if (category === "image") return copy.filePanelCatImage;
    if (category === "doc") return copy.filePanelCatDoc;
    if (category === "media") return copy.filePanelCatMedia;
    return copy.filePanelCatCode;
  }

  function originLabel(origin: DesktopSessionFile["origin"]): string {
    if (origin === "generated") return copy.filePanelOriginGenerated;
    if (origin === "uploaded") return copy.filePanelOriginUploaded;
    return "";
  }

  function sessionThumbSrc(file: DesktopSessionFile): string {
    return desktopFileContentUrl(endpoint, profileId || "personal", sessionId, file.id, false, projectId || undefined);
  }

  function exitPreviewToList(): void {
    previewOpen = false;
    queueMicrotask(() => {
      if (scope === "project" && tab === "files") {
        const path = store.activeTab?.scope === "project" ? store.activeTab.path : "";
        if (path) focusTreeRow(path);
        return;
      }
      browserElement?.querySelector<HTMLElement>(".project-entry-button.selected, .artifact-file-row.selected")?.focus();
    });
  }

  /**
   * Remembers the list scroll as the user scrolls, because the browser column
   * is hidden (not unmounted) while a preview or Mini App is on screen and has
   * to return to the same row when shown again.
   */
  function rememberBrowserScroll(event: Event): void {
    if (!browserVisible) return;
    browserScrollTop = (event.currentTarget as HTMLElement).scrollTop;
  }

  function stepPreview(delta: -1 | 1): void {
    if (activeNavIndex < 0 || navigableItems.length < 2) return;
    const nextIndex = (activeNavIndex + delta + navigableItems.length) % navigableItems.length;
    navigableItems[nextIndex]?.open();
  }

  function switchActiveToDiff(): void {
    if (!activeTab || activeTab.scope !== "project" || !activeTab.path) return;
    void store.openDiff(activeTab.path);
  }

  function switchActiveToFile(asSource: boolean): void {
    if (!activeTab) return;
    if (activeTab.kind === "diff" && activeTab.scope === "project" && activeTab.path) {
      sourceOverride = asSource;
      void store.openFile(activeTab.path);
      return;
    }
    sourceOverride = asSource;
  }

  function toggleFollow(): void {
    followAgentWrites = !followAgentWrites;
    localStorage.setItem(FOLLOW_KEY, followAgentWrites ? "1" : "0");
  }

  function statusType(entry: { indexStatus: string; worktreeStatus: string; untracked: boolean }): string {
    if (entry.untracked) return "untracked";
    if (entry.indexStatus === "D" || entry.worktreeStatus === "D") return "deleted";
    if (entry.indexStatus === "A") return "added";
    if (entry.indexStatus === "R") return "renamed";
    return "modified";
  }

  function statusLabel(entry: { indexStatus: string; worktreeStatus: string; untracked: boolean }): string {
    const labels: Record<string, string> = {
      untracked: copy.projectFileUntracked,
      deleted: copy.projectFileDeleted,
      added: copy.projectFileAdded,
      renamed: copy.projectFileRenamed,
      modified: copy.projectFileModified
    };
    return labels[statusType(entry)];
  }

  function changeStatsLabel(entry: { additions: number | null; deletions: number | null; binary: boolean }): string {
    if (entry.binary) return copy.projectDiffBinary;
    const additions = entry.additions === null ? "—" : `+${entry.additions}`;
    const deletions = entry.deletions === null ? "—" : `−${entry.deletions}`;
    return `${additions} ${deletions}`;
  }

  function mentionInChat(path: string, line = 0): void {
    requestComposerInsertion(path, line);
  }

  async function revealInFinder(path: string, mode: "reveal" | "open"): Promise<void> {
    actionError = "";
    try {
      await store.revealInFinder(path, mode);
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : String(cause);
    }
  }

  /**
   * Session peer of `revealInFinder`. A chat attachment lives in the Session
   * workspace, not a Project root, so it goes through the Session route; the
   * absolute path is resolved service-side and never reaches this component.
   */
  async function revealSessionFile(path: string, mode: "reveal" | "open"): Promise<void> {
    actionError = "";
    if (!path || !sessionId) return;
    try {
      await revealDesktopSessionFile(
        endpoint,
        { profileId, sessionId, projectId: projectId || undefined, path },
        mode
      );
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : String(cause);
    }
  }

  async function downloadProjectFile(path: string): Promise<void> {
    actionError = "";
    try {
      const blob = await fetchDesktopProjectRawBlob(endpoint, projectId, path);
      await saveBlobAsFile(blob, path.split("/").pop() || path);
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : String(cause);
    }
  }

  /** Downloads a session attachment through the same authorized route that fetched it. */
  async function downloadSessionFile(tab: ArtifactTab): Promise<void> {
    if (!tab.fileId) return;
    actionError = "";
    try {
      const blob = await fetchDesktopFileBlob(endpoint, profileId, sessionId, tab.fileId, true, projectId || undefined);
      await saveBlobAsFile(blob, tab.name);
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : String(cause);
    }
  }

  function contextMenuItems(path: string, kind: string): FileMenuItem[] {
    const isDirectory = kind === "directory";
    return [
      isDirectory
        ? { id: "toggle", label: store.expanded[path] ? copy.projectCollapseFolder : copy.projectExpandFolder, icon: CaretRight }
        : { id: "open", label: copy.projectOpenFile, icon: FileUp },
      { id: "diff", label: copy.projectViewDiff, icon: CodeFile, disabled: isDirectory || !dirtyPaths.has(path) },
      { id: "mention", label: copy.projectMentionInChat, icon: At, startsGroup: true },
      { id: "copy", label: copy.projectCopyPath, icon: Copy },
      // Joining onto the root needs the canonical root the host passes for
      // reauthorization; without it the item has nothing truthful to copy.
      { id: "copyAbs", label: copy.projectCopyAbsolutePath, icon: Copy, disabled: !projectRootPath },
      { id: "reveal", label: copy.projectRevealInFinder, icon: FolderOpen, startsGroup: true },
      { id: "external", label: copy.projectOpenExternally, icon: SquareArrowUp }
    ];
  }

  function openContextMenu(event: MouseEvent, path: string, kind: string): void {
    event.preventDefault();
    event.stopPropagation();
    menu = { x: event.clientX, y: event.clientY, path, kind, items: contextMenuItems(path, kind) };
  }

  /** Keyboard route to the same menu (Shift+F10 / ContextMenu key on the focused row). */
  function openContextMenuForKeyboard(event: KeyboardEvent, path: string, kind: string): void {
    if (!((event.key === "F10" && event.shiftKey) || event.key === "ContextMenu")) return;
    event.preventDefault();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, path, kind, items: contextMenuItems(path, kind) };
  }

  function runMenuAction(id: string): void {
    const target = menu;
    if (!target) return;
    if (id === "toggle") store.toggleDir(target.path);
    else if (id === "open") void store.openFile(target.path);
    else if (id === "diff") void store.openDiff(target.path);
    else if (id === "mention") mentionInChat(target.path);
    else if (id === "copy") void copyPath(target.path);
    else if (id === "copyAbs") {
      const absolute = absoluteProjectPath(target.path);
      if (absolute) void copyPath(absolute);
    }
    else if (id === "reveal") void revealInFinder(target.path, "reveal");
    else if (id === "external") void revealInFinder(target.path, "open");
  }

  function focusTreeRow(path: string): void {
    store.cursorPath = path;
    queueMicrotask(() => {
      const row = browserElement?.querySelector<HTMLElement>(`[data-tree-path="${CSS.escape(path)}"] .file-tree-button`);
      row?.focus();
      row?.scrollIntoView({ block: "nearest" });
    });
  }

  /** Finder/VS Code arrow-key semantics: ← collapses or climbs, -> expands or descends. */
  function onTreeKeydown(event: KeyboardEvent): void {
    if (!treeRows.length) return;
    const index = treeRows.findIndex((row) => row.path === store.cursorPath);
    const current = index >= 0 ? treeRows[index] : null;

    // ⌘↓ opens with the default app, so it has to be checked before plain ↓ moves the cursor.
    if ((event.metaKey || event.ctrlKey) && event.key === "ArrowDown") {
      if (!current) return;
      event.preventDefault();
      void revealInFinder(current.path, "open");
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const next = index < 0 ? (delta > 0 ? 0 : treeRows.length - 1) : Math.min(treeRows.length - 1, Math.max(0, index + delta));
      focusTreeRow(treeRows[next].path);
      return;
    }
    if (!current) return;

    if (event.key === "ArrowRight") {
      event.preventDefault();
      if (current.kind !== "directory") return;
      if (!current.expanded) store.toggleDir(current.path);
      else if (index + 1 < treeRows.length && treeRows[index + 1].depth > current.depth) focusTreeRow(treeRows[index + 1].path);
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (current.kind === "directory" && current.expanded) {
        store.toggleDir(current.path);
        return;
      }
      for (let scan = index - 1; scan >= 0; scan -= 1) {
        if (treeRows[scan].depth < current.depth) {
          focusTreeRow(treeRows[scan].path);
          return;
        }
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (current.kind === "directory") store.toggleDir(current.path);
      else if (current.kind === "file") void store.openFile(current.path);
    }
  }

  async function copyPath(path: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(path);
      copiedPath = path;
      setTimeout(() => { if (copiedPath === path) copiedPath = ""; }, 1200);
    } catch { /* clipboard unavailable */ }
  }

  /** Absolute host path for a Project-relative path; empty when the host gave no root. */
  function absoluteProjectPath(path: string): string {
    const root = projectRootPath.replace(/\/+$/, "");
    if (!root) return "";
    const relative = path.replace(/^\/+/, "");
    return relative ? `${root}/${relative}` : root;
  }

  async function copyActiveContent(): Promise<void> {
    if (!activeTab || !activeText) return;
    try {
      await navigator.clipboard.writeText(activeText);
      const id = activeTab.id;
      copiedContentId = id;
      setTimeout(() => { if (copiedContentId === id) copiedContentId = ""; }, 1200);
    } catch { /* clipboard unavailable */ }
  }

  async function loadAttachments(): Promise<DesktopSessionFile[]> {
    const current = ++attachmentGeneration;
    const request = { endpoint, profileId, sessionId, projectId };
    const isCurrentRequest = () => endpoint === request.endpoint
      && profileId === request.profileId
      && sessionId === request.sessionId
      && projectId === request.projectId;
    attachmentsLoading = true;
    attachmentsError = "";
    try {
      // A Project session belongs to the built-in personal profile; a plain
      // conversation belongs to whichever bot owns it, so the host's profile id
      // wins when it has one. Reading the wrong profile returns an empty list
      // with no error, which is indistinguishable from "no files".
      const files = request.sessionId
        ? await listDesktopSessionFiles(request.endpoint, request.profileId || "personal", request.sessionId, request.projectId)
        : [];
      const stillCurrent = isCurrentRequest();
      if (current === attachmentGeneration && stillCurrent) attachments = files;
      return stillCurrent ? files : [];
    } catch (cause) {
      const stillCurrent = isCurrentRequest();
      if (current === attachmentGeneration && stillCurrent) attachmentsError = cause instanceof Error ? cause.message : String(cause);
      return [];
    } finally {
      if (current === attachmentGeneration && isCurrentRequest()) attachmentsLoading = false;
    }
  }

  async function reauthorizeProjectDirectory(): Promise<void> {
    if (!projectRootPath || reauthorizingProject) return;
    actionError = "";
    reauthorizingProject = true;
    try {
      const selected = await pickProjectDirectory();
      if (!selected) {
        if (projectsStore.error) actionError = projectsStore.error;
        return;
      }
      if (!sameProjectDirectory(selected, projectRootPath)) {
        actionError = copy.projectDirectoryWrongSelection.replace("{path}", projectRootPath);
        return;
      }
      await Promise.all([store.loadDir("", { force: true }), store.loadGit()]);
      if (isProjectDirectoryAccessError(store.dirs[""]?.error)) {
        actionError = copy.projectDirectoryAccessStillDenied;
      }
    } finally {
      reauthorizingProject = false;
    }
  }

  async function openTurnFile(file: TurnFileItem): Promise<void> {
    actionError = "";
    store.setMode("files");
    if (file.source === "project") {
      await store.openFile(file.path);
      return;
    }

    let sessionFile = attachments.find((candidate) =>
      (file.fileId && candidate.id === file.fileId) || matchesSessionOutputPath(candidate.local, file.path)
    );
    if (!sessionFile) {
      const refreshed = await loadAttachments();
      sessionFile = refreshed.find((candidate) =>
        (file.fileId && candidate.id === file.fileId) || matchesSessionOutputPath(candidate.local, file.path)
      );
    }
    if (!sessionFile) {
      actionError = copy.turnFileUnavailable;
      return;
    }
    await store.openSessionFile(sessionFile);
  }

  function selectTurnFile(file: TurnFileItem): void {
    void openTurnFile(file);
  }

  async function downloadAttachment(file: DesktopSessionFile): Promise<void> {
    try {
      const blob = await fetchDesktopFileBlob(endpoint, profileId || "personal", sessionId, file.id, true, projectId);
      await saveBlobAsFile(blob, file.original);
    } catch (cause) {
      attachmentsError = cause instanceof Error ? cause.message : String(cause);
    }
  }

  function isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  function onPanelKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      if (projectSearchActive) {
        event.preventDefault();
        store.closeSearch();
        return;
      }
      if (isMaximized) {
        event.preventDefault();
        onToggleMaximize?.();
        return;
      }
      if (singleFlowPreview) {
        event.preventDefault();
        exitPreviewToList();
        return;
      }
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "p") {
      if (scope === "project") {
        event.preventDefault();
        store.searchOpen = true;
        store.setSearchMode("name");
      }
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "f") {
      if (scope === "project") {
        event.preventDefault();
        store.searchOpen = true;
        store.setSearchMode("content");
      }
      return;
    }
    // A child that owns arrow keys (tree navigation, zoomed image panning)
    // prevents default before the event bubbles here; don't also step files.
    if (event.defaultPrevented) return;
    if (viewerVisible && !isTypingTarget(event.target) && navigableItems.length > 1) {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        stepPreview(-1);
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        stepPreview(1);
      }
    }
  }

  /**
   * Closing a tab falls back to the surface behind it - the Project tree, or
   * the Session artifact list - so the panel never closes itself out from under
   * a Mini App the user still has open in the other mode.
   */
  function handleCloseTab(id: string): void {
    store.closeTab(id);
  }

  /**
   * The store carries both identities at once: the surface (Project or plain
   * session) it renders, and the conversation's session identity its
   * Session-scope tabs fetch through. Gating the session identity on the scope
   * is what used to make a Session-scope tab unopenable inside a Project.
   */
  $effect(() => {
    const nextEndpoint = endpoint;
    const nextProjectId = projectId;
    const nextScope = scope;
    const nextProfileId = profileId;
    const nextSessionId = sessionId;
    untrack(() => store.connect(nextEndpoint, nextProjectId, nextScope, nextProfileId, nextSessionId));
  });

  // Any file or diff open (tree click, list click, search result, external jump)
  // enters the unified full-panel preview immediately.
  $effect(() => {
    const seq = store.fileOpenSeq;
    untrack(() => {
      if (seq > lastObservedFileOpenSeq && store.activeFileTabId) {
        lastObservedFileOpenSeq = seq;
        previewOpen = true;
        if (projectSearchActive) store.closeSearch();
      }
    });
  });

  // A live "open Mini App" request from the host: open it as a tab. The nonce
  // bumps even when the id repeats so a second click on an already-open app
  // re-activates its tab. Runs after `connect` so the tab lands in the right scope.
  // A host request with no Mini App (e.g. selecting Files on the right rail while
  // the panel is mounted) is the matching request to return to the file surface.
  $effect(() => {
    const nonce = miniAppNonce;
    const appId = miniApp;
    const deepLinkPath = miniAppDeepLinkPath;
    if (!appId) {
      untrack(() => {
        nonce;
        if (store.mode !== "files") store.setMode("files");
      });
      return;
    }
    untrack(() => {
      nonce;
      store.openMiniApp(appId, deepLinkPath);
    });
  });

  // A live "open this path" request from a surface outside the panel. Mirrors
  // the Mini App effect above rather than inventing a second mechanism: the
  // nonce is what makes a repeat request for the same path re-activate its tab.
  $effect(() => {
    const nonce = openPathNonce;
    const path = openPath;
    const asDiff = openPathAsDiff;
    if (!path || scope !== "project") return;
    untrack(() => {
      nonce;
      store.setMode("files");
      previewOpen = true;
      void (asDiff ? store.openDiff(path) : store.openFile(path));
      void store.revealPath(path);
      store.cursorPath = path;
    });
  });

  // A live "open chat attachment" request: open it as a session-scope tab.
  $effect(() => {
    const nonce = sessionFileNonce;
    const file = sessionFile;
    if (!file) return;
    untrack(() => {
      nonce;
      previewOpen = true;
      void store.openSessionFile(file);
    });
  });

  // Reset rendered/source override only when switching to a DIFFERENT file,
  // preserving an explicit Source pick when stepping from Diff → File on the same file.
  $effect(() => {
    const fileIdentity = activeFileIdentity;
    store.activeTabId;
    untrack(() => {
      if (fileIdentity !== lastSourceFileIdentity) {
        lastSourceFileIdentity = fileIdentity;
        sourceOverride = null;
      }
    });
  });

  // When entering fullscreen without an open file, auto-open the most relevant
  // file so the right-hand canvas is immediately useful instead of a stretched list.
  $effect(() => {
    const maximized = isMaximized;
    untrack(() => {
      if (!maximized || miniAppActive || activeTab) return;
      if (effectiveTurnFiles.length > 0) {
        void openTurnFile(effectiveTurnFiles[0]);
      } else if (scope === "session" && filteredAttachments.length > 0) {
        void store.openSessionFile(filteredAttachments[0]);
      } else if (scope === "project" && sessionEntries.length > 0) {
        void store.openDiff(sessionEntries[0].path);
      } else if (scope === "project" && gitEntries.length > 0) {
        void store.openDiff(gitEntries[0].path);
      }
    });
  });

  /**
   * In single-flow preview the list that held focus is hidden, so arrow-key
   * paging and Escape would have no keydown target inside the panel. Move
   * focus to the viewer when the user opened it while working inside the
   * panel, but never steal typing focus from the composer (auto-preview).
   */
  let wasSingleFlowPreview = false;
  $effect(() => {
    const single = singleFlowPreview;
    untrack(() => {
      if (single && !wasSingleFlowPreview) {
        wasSingleFlowPreview = true;
        const active = document.activeElement;
        const insidePanel = active === document.body || (panelElement?.contains(active) ?? false);
        if (insidePanel) {
          queueMicrotask(() => {
            if (singleFlowPreview) viewerElement?.focus({ preventScroll: true });
          });
        }
      } else if (!single) {
        wasSingleFlowPreview = false;
      }
    });
  });

  // Follow-the-agent for HTML: when the watcher reloads the active HTML tab's
  // preview (the agent rewrote the file), reload the iframe so the user sees the
  // new version without clicking. `preview` is reassigned on every reload.
  $effect(() => {
    const preview = activeTab?.preview;
    if (viewer === "html" && preview) {
      untrack(() => { htmlRefreshKey += 1; });
    }
  });

  $effect(() => {
    const nonce = turnFilesNonce;
    const selected = turnFiles.find((file) => file.key === turnFileKey);
    untrack(() => {
      if (!nonce || nonce === appliedTurnFilesNonce || !turnFiles.length) return;
      appliedTurnFilesNonce = nonce;
      store.setMode("files");
      if (selected) {
        previewOpen = true;
        void openTurnFile(selected);
      } else if (turnFiles.length === 1) {
        previewOpen = true;
        void openTurnFile(turnFiles[0]);
      } else {
        previewOpen = false;
        if (scope === "project") tab = "changes";
      }
    });
  });

  $effect(() => {
    if (fileTabs.length === 0 && previewOpen) {
      previewOpen = false;
    }
  });

  // Reset filters and return to list when switching conversations/projects.
  $effect(() => {
    const identity = `${endpoint}:${projectId}:${profileId}:${sessionId}`;
    untrack(() => {
      identity;
      previewOpen = false;
      browserScrollTop = 0;
      if (browserElement) browserElement.scrollTop = 0;
      sessionCategory = "all";
      sessionQuery = "";
      brokenThumbIds = {};
      otherChangesExpanded = false;
      if (tab === "attachments") tab = "files";
      void loadAttachments();
    });
  });

  // Restore the list scroll when the browser column becomes visible again
  // (back from preview, sidebar uncollapsed, Mini App closed).
  $effect(() => {
    if (!browserVisible) return;
    const top = browserScrollTop;
    queueMicrotask(() => {
      if (browserElement && browserVisible) browserElement.scrollTop = top;
    });
  });

  // If attachments become empty while viewing the dynamic Attachments tab, return to Files.
  $effect(() => {
    const empty = attachments.length === 0;
    untrack(() => {
      if (empty && tab === "attachments") tab = "files";
    });
  });

  // Follow the agent: when it writes a new file, surface that file's diff and
  // point the tree at it, so the panel keeps up with the run without clicking.
  // Opening a session adopts its existing history silently - only writes that
  // land while the session is on screen pull the viewer along.
  $effect(() => {
    const key = `${projectId}:${sessionId}`;
    const written = [...touches.written];
    const latest = written[written.length - 1] ?? "";
    const shouldFollow = followAgentWrites && !readOnly;
    untrack(() => {
      if (followSession !== key) {
        followSession = key;
        lastFollowedPath = latest;
        return;
      }
      if (!shouldFollow || !latest || latest === lastFollowedPath) return;
      lastFollowedPath = latest;
      shouldOpenArtifactAsDiff(latest, true)
        ? void store.openDiff(latest)
        : void store.openFile(latest);
      void store.revealPath(latest);
      store.cursorPath = latest;
    });
  });

  onDestroy(() => {
    store.dispose();
  });
</script>

{#snippet miniAppTabStrip(inline: boolean)}
  <div class="project-viewer-tabs" class:is-inline={inline} role="tablist" aria-label={copy.artifactModeMiniApps} use:tablist>
    {#each miniAppTabs as appTab (appTab.id)}
      {@const info = miniAppInfo(appTab.appId)}
      <div class="project-viewer-tab" class:active={appTab.id === store.activeMiniAppTabId}>
        <button
          type="button"
          role="tab"
          id={`miniapp-tab-${appTab.id}`}
          aria-selected={appTab.id === store.activeMiniAppTabId}
          aria-controls="miniapp-viewer-panel"
          title={info?.name ?? appTab.appId}
          onclick={() => store.selectTab(appTab.id, "miniapp")}
        >
          {#if info?.iconDataUri}
            <MiniAppIcon src={info.iconDataUri} label={info.name} size="tab" />
          {:else}
            <Grid size={16} aria-hidden="true" />
          {/if}
          <span>{info?.name ?? appTab.appId}</span>
        </button>
        <button type="button" class="project-viewer-tab-close" aria-label={copy.closeTab} title={copy.closeTab} onclick={() => handleCloseTab(appTab.id)}>
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    {/each}
  </div>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside
  class="file-panel project-file-panel artifact-panel"
  class:motion-closing={motionClosing}
  data-theme-region="file-panel"
  class:miniapp-active={miniAppActive}
  class:is-single-preview={singleFlowPreview}
  class:is-wide-split={wideSplitActive}
  aria-label={panelTitle}
  bind:this={panelElement}
  bind:clientWidth={panelWidth}
  onkeydown={onPanelKeydown}
  ontransitionend={onMotionEnd}
>
  <div class="file-panel-head" data-tauri-drag-region>
    {#if singleFlowPreview && activeTab}
      <button
        type="button"
        class="file-panel-back"
        aria-label={copy.filePanelBack}
        title={`${copy.filePanelBack} (Esc)`}
        onclick={exitPreviewToList}
      >
        <AngleLeft size={16} aria-hidden="true" />
      </button>
      {@const HeadIcon = FILE_KIND_ICONS[fileIconKind(activeTab.name, "file")]}
      <HeadIcon class="file-panel-icon" size={16} style={fileIconStyle(activeTab.name, "file")} aria-hidden="true" />
      <strong class="artifact-head-path" data-tauri-drag-region title={activeTab.path || activeTab.name}>{activeTab.path || activeTab.name}</strong>
    {:else if miniAppTabs.length}
      <OverflowMenu variant="inline" label={copy.artifactModeSwitch}>
        <span class="artifact-mode-trigger" slot="trigger">
          {#if miniAppActive}<Grid size={16} aria-hidden="true" />{:else}<Folder size={16} aria-hidden="true" />{/if}
          <strong class="artifact-mode-current">{miniAppActive ? copy.artifactModeMiniApps : copy.artifactModeFiles}</strong>
          <AngleDown class="artifact-mode-caret" size={12} aria-hidden="true" />
        </span>
        <button role="menuitem" type="button" aria-current={!miniAppActive} onclick={() => store.setMode("files")}>
          <Folder size={16} aria-hidden="true" />
          <span>{copy.artifactModeFiles}</span>
          {#if !miniAppActive}<Check class="artifact-mode-tick" size={12} aria-hidden="true" />{/if}
        </button>
        <button role="menuitem" type="button" aria-current={miniAppActive} onclick={() => store.setMode("miniapps")}>
          <Grid size={16} aria-hidden="true" />
          <span>{copy.artifactModeMiniApps}</span>
          <span class="artifact-mode-count">{miniAppTabs.length}</span>
          {#if miniAppActive}<Check class="artifact-mode-tick" size={12} aria-hidden="true" />{/if}
        </button>
      </OverflowMenu>
    {:else}
      <Folder class="file-panel-icon" size={16} aria-hidden="true" />
      <strong data-tauri-drag-region>{panelTitle}</strong>
    {/if}

    {#if isMaximized && miniAppActive && miniAppTabs.length}
      <span class="artifact-head-divider" aria-hidden="true"></span>
      {@render miniAppTabStrip(true)}
      <div class="artifact-head-drag-spacer" data-tauri-drag-region aria-hidden="true"></div>
    {/if}

    {#if !miniAppActive}
      {#if singleFlowPreview && miniAppTabs.length > 0}
        <button
          type="button"
          class="project-panel-refresh"
          aria-label={copy.filePanelSwitchMiniApp}
          title={copy.filePanelSwitchMiniApp}
          onclick={() => store.setMode("miniapps")}
        >
          <Grid size={15} aria-hidden="true" />
        </button>
      {/if}
      {#if scope === "project"}
        <button
          type="button"
          class="project-panel-refresh"
          class:active={store.searchOpen}
          aria-label={copy.projectSearch}
          title={`${copy.projectSearch} (⌘P)`}
          onclick={() => (store.searchOpen ? store.closeSearch() : (store.searchOpen = true))}
        >
          <Magnifier size={16} aria-hidden="true" />
        </button>
      {/if}
      {#if !singleFlowPreview && (!readOnly || scope === "project" || wideSplitActive)}
        <OverflowMenu label={copy.filePanelMoreActions}>
          {#if !readOnly}
            <button role="menuitemcheckbox" aria-checked={followAgentWrites} type="button" onclick={toggleFollow}>
              <span>{copy.filePanelAutoPreview}</span>
              {#if followAgentWrites}<Check class="artifact-mode-tick" size={12} aria-hidden="true" />{/if}
            </button>
          {/if}
          {#if scope === "project"}
            <button role="menuitem" type="button" disabled={!hasExpandedDirs} onclick={() => store.collapseAllDirs()}>
              <Compress size={14} aria-hidden="true" />
              <span>{copy.projectCollapseAll}</span>
            </button>
            <button role="menuitem" type="button" onclick={() => void store.loadGit()}>
              <Refresh size={14} aria-hidden="true" />
              <span>{copy.artifactRefresh}</span>
            </button>
          {/if}
          {#if wideSplitActive}
            <button role="menuitem" type="button" onclick={() => (wideSidebarCollapsed = !wideSidebarCollapsed)}>
              <Folder size={14} aria-hidden="true" />
              <span>{wideSidebarCollapsed ? copy.projectExpandBrowser : copy.projectCollapseBrowser}</span>
            </button>
          {/if}
        </OverflowMenu>
      {/if}
    {/if}
    <button
      type="button"
      class="file-panel-close file-panel-maximize"
      class:active={isMaximized}
      aria-label={isMaximized ? (copy.projectExitFullscreen ?? "退出全屏") : (copy.projectFullscreen ?? "全屏")}
      title={isMaximized ? (copy.projectExitFullscreen ?? "退出全屏") : (copy.projectFullscreen ?? "全屏")}
      onclick={() => onToggleMaximize?.()}
    >
      {#if isMaximized}
        <ExitFullscreen size={14} aria-hidden="true" />
      {:else}
        <Expand size={14} aria-hidden="true" />
      {/if}
    </button>
    <button type="button" class="file-panel-close" aria-label={copy.closePanel} title={copy.closePanel} onclick={onClose}>
      <X size={14} aria-hidden="true" />
    </button>
  </div>

  <div
    id="project-file-panel"
    class="project-panel-body"
    class:is-wide-split={wideSplitActive}
    class:is-single-preview={singleFlowPreview}
  >
    {#if actionError}
      <div class="project-panel-error" role="alert">{actionError}</div>
    {/if}

    {#if miniAppTabs.length}
      <section
        class="project-viewer artifact-miniapp-viewer"
        class:is-hidden={!miniAppActive}
        aria-hidden={!miniAppActive}
        aria-label={miniAppEntry?.name ?? store.activeMiniAppTab?.appId ?? ""}
      >
        {#if !isMaximized}
          {@render miniAppTabStrip(false)}
        {/if}
        <div id="miniapp-viewer-panel" class="project-viewer-body miniapp-viewer-body" role="tabpanel" aria-labelledby={store.activeMiniAppTabId ? `miniapp-tab-${store.activeMiniAppTabId}` : undefined}>
          {#each miniAppTabs as appTab (appTab.id)}
            <div class="artifact-miniapp-slot" class:is-hidden={appTab.id !== store.activeMiniAppTabId}>
              <MiniAppPanel
                appId={appTab.appId}
                {locale}
                {theme}
                {copy}
                deepLinkPath={appTab.deepLinkPath}
                onComposerInsert={(text, mode) => requestMiniAppComposerInsertion(text, mode, scope)}
                onComposerAttach={(path, name) => requestMiniAppComposerAttachment(appTab.appId, path, name, scope)}
                onOpenSession={(sessionId, target) => requestMiniAppSessionOpen(sessionId, scope, target)}
              />
            </div>
          {/each}
        </div>
      </section>
    {/if}

    <div class="artifact-file-surface" class:is-hidden={miniAppActive} class:is-wide-split={wideSplitActive}>
        <div class="artifact-browser-column" class:is-hidden={!browserVisible} class:is-wide-sidebar={wideSplitActive}>
          {#if scope === "project" && !projectSearchActive}
            <div class="project-file-tabs" role="tablist" aria-label={copy.projectFilesPanel} use:tablist>
              <button
                type="button"
                role="tab"
                id="project-file-tab-files"
                aria-selected={tab === "files"}
                aria-controls="project-file-panel"
                class:active={tab === "files"}
                onclick={() => (tab = "files")}
              >{copy.filePanelAllTab}</button>
              <button
                type="button"
                role="tab"
                id="project-file-tab-changes"
                aria-selected={tab === "changes"}
                aria-controls="project-file-panel"
                class:active={tab === "changes"}
                onclick={() => (tab = "changes")}
              >
                {copy.filePanelChangesTab}
                {#if sessionEntries.length}
                  <span class="project-tab-badge is-session tnum">{sessionEntries.length}</span>
                {:else if dirtyPaths.size}
                  <span class="project-tab-badge tnum">{dirtyPaths.size}</span>
                {/if}
              </button>
              {#if attachments.length > 0}
                <button
                  type="button"
                  role="tab"
                  id="project-file-tab-attachments"
                  aria-selected={tab === "attachments"}
                  aria-controls="project-file-panel"
                  class:active={tab === "attachments"}
                  onclick={() => (tab = "attachments")}
                >
                  {copy.projectAttachmentsTab}
                  <span class="project-tab-badge tnum">{attachments.length}</span>
                </button>
              {/if}
            </div>
          {/if}

          {#if projectSearchActive}
            <div class="project-browser" bind:this={browserElement} onscroll={rememberBrowserScroll}>
              <FileSearchPanel {store} {copy} />
            </div>
          {:else if scope === "project"}
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <div
              class="project-browser"
              bind:this={browserElement}
              onscroll={rememberBrowserScroll}
              aria-busy={store.dirs[""]?.loading || store.gitLoading}
              onkeydown={(event) => { if (tab === "files") onTreeKeydown(event); }}
              role={tab === "files" ? "tree" : "group"}
              aria-label={copy.projectFilesTab}
              tabindex="-1"
            >
              {#if tab === "files"}
                {#if effectiveTurnFiles.length > 0}
                  <button
                    type="button"
                    class="artifact-latest-banner"
                    onclick={() => {
                      if (effectiveTurnFiles.length === 1) {
                        selectTurnFile(effectiveTurnFiles[0]);
                      } else {
                        tab = "changes";
                      }
                    }}
                  >
                    <span class="artifact-latest-dot" aria-hidden="true"></span>
                    <span class="artifact-latest-banner-text">
                      {copy.filePanelLatestChanged} · <span class="tnum">{effectiveTurnFiles.length}</span>
                    </span>
                    <AngleRight size={14} aria-hidden="true" />
                  </button>
                {/if}
                {#if isProjectDirectoryAccessError(store.dirs[""]?.error)}
                  <div class="project-panel-error project-directory-access-error" role="alert">
                    <span>{copy.projectDirectoryAccessDenied}</span>
                    <button class="secondary-button" type="button" disabled={reauthorizingProject} onclick={() => void reauthorizeProjectDirectory()}>
                      {reauthorizingProject ? copy.loading : copy.projectReauthorizeDirectory}
                    </button>
                  </div>
                {:else if store.dirs[""]?.error}
                  <div class="project-panel-error" role="alert">{store.dirs[""].error}</div>
                {/if}
                <FileTreeNode
                  {store}
                  dirPath=""
                  {copy}
                  {dirtyPaths}
                  touchedPaths={touches.written}
                  onCopyPath={(path) => void copyPath(path)}
                  onMention={(path) => mentionInChat(path)}
                  onContextMenu={openContextMenu}
                  {copiedPath}
                />
              {:else if tab === "changes"}
                {#if store.gitError}
                  <div class="project-panel-error" role="alert">{store.gitError}</div>
                {:else if store.git?.status === "unavailable"}
                  <p class="file-empty"><BranchUp size={20} aria-hidden="true" /><span>{copy.projectGitUnavailable}</span><small>{store.git.reason}</small></p>
                {:else if gitEntries.length}
                  {#if store.git?.status === "ok" && store.git.truncated}
                    <p class="project-truncated-note">{copy.projectInspectionTruncated}</p>
                  {/if}

                  {#if sessionEntries.length > 0}
                    <div class="artifact-section-head">
                      <span>{copy.filePanelLatestChanged}</span>
                      <span class="artifact-section-count tnum">{sessionEntries.length}</span>
                    </div>
                    <ul class="project-entry-list project-change-list">
                      {#each sessionEntries as entry (entry.path)}
                        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
                        <li class="project-entry" oncontextmenu={(event) => openContextMenu(event, entry.path, "file")} onkeydown={(event) => openContextMenuForKeyboard(event, entry.path, "file")}>
                          <button
                            type="button"
                            class="project-entry-button"
                            class:selected={activeTab?.path === entry.path}
                            onclick={() => void store.openDiff(entry.path)}
                          >
                            <span class={`project-change-status status-${statusType(entry)}`}>{statusLabel(entry)}</span>
                            <span title={entry.path}>{entry.path}</span>
                            <small class="project-change-stats tnum" title={changeStatsLabel(entry)}>
                              {#if entry.binary}
                                {copy.projectDiffBinary}
                              {:else}
                                <span class="project-change-additions">+{entry.additions === null ? "—" : entry.additions}</span>
                                <span class="project-change-deletions">−{entry.deletions === null ? "—" : entry.deletions}</span>
                              {/if}
                            </small>
                          </button>
                          <button
                            type="button"
                            class="project-entry-action"
                            aria-label={copy.projectMentionInChat}
                            title={copy.projectMentionInChat}
                            onclick={() => mentionInChat(entry.path)}
                          ><At size={16} aria-hidden="true" /></button>
                        </li>
                      {/each}
                    </ul>
                  {:else}
                    <p class="file-empty artifact-empty-compact"><CodeFile size={20} aria-hidden="true" /><span>{copy.projectChangesSessionEmpty}</span><small>{copy.projectChangesSessionHint}</small></p>
                  {/if}

                  {#if otherEntries.length > 0}
                    <button
                      type="button"
                      class="artifact-disclosure-toggle"
                      aria-expanded={otherChangesExpanded || sessionEntries.length === 0}
                      onclick={() => (otherChangesExpanded = !otherChangesExpanded)}
                    >
                      <CaretRight
                        class={`artifact-disclosure-caret ${(otherChangesExpanded || sessionEntries.length === 0) ? "is-open" : ""}`}
                        size={12}
                        aria-hidden="true"
                      />
                      <span>{copy.filePanelOtherRepoChanges}</span>
                      <span class="artifact-section-count tnum">{otherEntries.length}</span>
                    </button>
                    {#if otherChangesExpanded || sessionEntries.length === 0}
                      <ul class="project-entry-list project-change-list">
                        {#each otherEntries as entry (entry.path)}
                          <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
                          <li class="project-entry" oncontextmenu={(event) => openContextMenu(event, entry.path, "file")} onkeydown={(event) => openContextMenuForKeyboard(event, entry.path, "file")}>
                            <button
                              type="button"
                              class="project-entry-button"
                              class:selected={activeTab?.path === entry.path}
                              onclick={() => void store.openDiff(entry.path)}
                            >
                              <span class={`project-change-status status-${statusType(entry)}`}>{statusLabel(entry)}</span>
                              <span title={entry.path}>{entry.path}</span>
                              <small class="project-change-stats tnum" title={changeStatsLabel(entry)}>
                                {#if entry.binary}
                                  {copy.projectDiffBinary}
                                {:else}
                                  <span class="project-change-additions">+{entry.additions === null ? "—" : entry.additions}</span>
                                  <span class="project-change-deletions">−{entry.deletions === null ? "—" : entry.deletions}</span>
                                {/if}
                              </small>
                            </button>
                            <button
                              type="button"
                              class="project-entry-action"
                              aria-label={copy.projectMentionInChat}
                              title={copy.projectMentionInChat}
                              onclick={() => mentionInChat(entry.path)}
                            ><At size={16} aria-hidden="true" /></button>
                          </li>
                        {/each}
                      </ul>
                    {/if}
                  {/if}
                {:else if !store.gitLoading}
                  <p class="file-empty"><CodeFile size={20} aria-hidden="true" /><span>{copy.projectChangesEmpty}</span><small>{copy.projectChangesHint}</small></p>
                {/if}
              {:else}
                {#if attachmentsError}<div class="project-panel-error" role="alert">{attachmentsError}</div>{/if}
                {#if attachments.length}
                  <ul class="project-entry-list artifact-session-list">
                    {#each attachments as file (file.id)}
                      {@const FileIcon = FILE_KIND_ICONS[fileIconKind(file.original, "file")]}
                      {@const showThumb = isImageThumbnailCandidate(file) && !brokenThumbIds[file.id]}
                      {@const cat = classifySessionFileCategory(file)}
                      {@const origin = originLabel(file.origin)}
                      <li class="project-entry">
                        <button
                          type="button"
                          class="artifact-file-row"
                          class:selected={activeTab?.fileId === file.id}
                          title={file.original}
                          onclick={() => void store.openSessionFile(file)}
                        >
                          <span class="artifact-file-leading" class:is-thumb={showThumb}>
                            {#if showThumb}
                              <img
                                src={sessionThumbSrc(file)}
                                alt=""
                                loading="lazy"
                                onerror={() => (brokenThumbIds = { ...brokenThumbIds, [file.id]: true })}
                              />
                            {:else}
                              <FileIcon size={16} style={fileIconStyle(file.original, "file")} aria-hidden="true" />
                            {/if}
                          </span>
                          <span class="artifact-file-meta">
                            <span class="artifact-file-name">{file.original}</span>
                            <small class="artifact-file-sub tnum">
                              {categoryLabel(cat)} · {formatSize(file.size)}{#if origin} · {origin}{/if}
                            </small>
                          </span>
                        </button>
                        <button
                          type="button"
                          class="project-entry-action"
                          aria-label={copy.download}
                          title={copy.download}
                          onclick={() => void downloadAttachment(file)}
                        ><Download size={14} aria-hidden="true" /></button>
                      </li>
                    {/each}
                  </ul>
                {:else if !attachmentsLoading}
                  <p class="file-empty"><Paperclip size={20} aria-hidden="true" /><span>{copy.projectAttachmentsEmpty}</span><small>{copy.projectAttachmentsHint}</small></p>
                {/if}
              {/if}
            </div>

          {:else}
            <!-- Unified Session File List: zero fake tabs, zero empty filter pills -->
            <div class="project-browser artifact-session-browser" bind:this={browserElement} onscroll={rememberBrowserScroll} aria-busy={attachmentsLoading}>
              {#if showSessionControls}
                <div class="artifact-session-controls">
                  <div class="artifact-session-search">
                    <Magnifier size={14} aria-hidden="true" />
                    <input
                      type="search"
                      bind:value={sessionQuery}
                      placeholder={copy.filePanelSearchPlaceholder}
                      aria-label={copy.filePanelSearchPlaceholder}
                    />
                  </div>
                  {#if sessionCategories.length > 0}
                    <div class="file-filters">
                      {#each sessionCategories as cat (cat)}
                        <button
                          type="button"
                          class:active={sessionCategory === cat}
                          aria-pressed={sessionCategory === cat}
                          onclick={() => (sessionCategory = cat)}
                        >{categoryLabel(cat)}</button>
                      {/each}
                    </div>
                  {/if}
                </div>
              {/if}

              {#if attachmentsError}
                <div class="project-panel-error" role="alert">{attachmentsError}</div>
              {/if}

              {#if effectiveTurnFiles.length > 0 && !sessionQuery.trim() && sessionCategory === "all"}
                <div class="artifact-section-head is-latest">
                  <span>{copy.filePanelLatestGenerated}</span>
                  <span class="artifact-section-count tnum">{effectiveTurnFiles.length}</span>
                </div>
                <ul class="project-entry-list artifact-session-list is-latest">
                  {#each effectiveTurnFiles as file (file.key)}
                    {@const matched = attachments.find((candidate) => (file.fileId && candidate.id === file.fileId) || matchesSessionOutputPath(candidate.local, file.path))}
                    {@const FileIcon = FILE_KIND_ICONS[fileIconKind(file.name, "file")]}
                    {@const showThumb = Boolean(matched && isImageThumbnailCandidate(matched) && !brokenThumbIds[matched.id])}
                    <li class="project-entry">
                      <button
                        type="button"
                        class="artifact-file-row is-featured"
                        class:is-single-featured={effectiveTurnFiles.length === 1}
                        class:selected={Boolean(matched && activeTab?.fileId === matched.id)}
                        title={file.name}
                        onclick={() => selectTurnFile(file)}
                      >
                        <span class="artifact-file-leading" class:is-thumb={showThumb}>
                          {#if showThumb && matched}
                            <img
                              src={sessionThumbSrc(matched)}
                              alt=""
                              loading="lazy"
                              onerror={() => (brokenThumbIds = { ...brokenThumbIds, [matched.id]: true })}
                            />
                          {:else}
                            <FileIcon size={16} style={fileIconStyle(file.name, "file")} aria-hidden="true" />
                          {/if}
                        </span>
                        <span class="artifact-file-meta">
                          <span class="artifact-file-name">{file.name}</span>
                          <small class="artifact-file-sub tnum">
                            {file.action === "created" ? copy.turnFileCreated : copy.turnFileModified}{#if matched} · {categoryLabel(classifySessionFileCategory(matched))} · {formatSize(matched.size)}{/if}
                          </small>
                        </span>
                        <AngleRight class="artifact-file-chevron" size={14} aria-hidden="true" />
                      </button>
                    </li>
                  {/each}
                </ul>
              {/if}

              {#if attachmentsLoading && attachments.length === 0 && effectiveTurnFiles.length === 0}
                <p class="file-empty"><span>{copy.filesLoading}</span></p>
              {:else if filteredAttachments.length === 0 && effectiveTurnFiles.length === 0}
                <p class="file-empty"><Paperclip size={20} aria-hidden="true" /><span>{copy.noFiles}</span><small>{copy.filePanelEmptyHint}</small></p>
              {:else if restSessionAttachments.length > 0}
                {#if effectiveTurnFiles.length > 0 || showSessionControls}
                  <div class="artifact-section-head">
                    <span>{copy.filePanelSessionFiles}</span>
                    <span class="artifact-section-count tnum">{restSessionAttachments.length}</span>
                  </div>
                {/if}
                <ul class="project-entry-list artifact-session-list">
                  {#each restSessionAttachments as file (file.id)}
                    {@const FileIcon = FILE_KIND_ICONS[fileIconKind(file.original, "file")]}
                    {@const showThumb = isImageThumbnailCandidate(file) && !brokenThumbIds[file.id]}
                    {@const cat = classifySessionFileCategory(file)}
                    {@const origin = originLabel(file.origin)}
                    <li class="project-entry">
                      <button
                        type="button"
                        class="artifact-file-row"
                        class:selected={activeTab?.fileId === file.id}
                        title={file.original}
                        onclick={() => void store.openSessionFile(file)}
                      >
                        <span class="artifact-file-leading" class:is-thumb={showThumb}>
                          {#if showThumb}
                            <img
                              src={sessionThumbSrc(file)}
                              alt=""
                              loading="lazy"
                              onerror={() => (brokenThumbIds = { ...brokenThumbIds, [file.id]: true })}
                            />
                          {:else}
                            <FileIcon size={16} style={fileIconStyle(file.original, "file")} aria-hidden="true" />
                          {/if}
                        </span>
                        <span class="artifact-file-meta">
                          <span class="artifact-file-name">{file.original}</span>
                          <small class="artifact-file-sub tnum">
                            {categoryLabel(cat)} · {formatSize(file.size)}{#if origin} · {origin}{/if}
                          </small>
                        </span>
                      </button>
                      <button
                        type="button"
                        class="project-entry-action"
                        aria-label={copy.download}
                        title={copy.download}
                        onclick={() => void downloadAttachment(file)}
                      ><Download size={14} aria-hidden="true" /></button>
                    </li>
                  {/each}
                </ul>
              {/if}
            </div>
          {/if}
        </div>

      {#if viewerVisible && activeTab}
        <section
          class="project-viewer artifact-unified-viewer"
          class:artifact-session-viewer={activeTab.scope === "session"}
          aria-label={copy.projectViewer}
          tabindex="-1"
          bind:this={viewerElement}
        >
          <div
            class="project-viewer-path artifact-preview-bar"
            role="toolbar"
            tabindex={activeTab.scope === "project" ? -1 : undefined}
            aria-label={copy.projectViewer}
            oncontextmenu={activeTab.scope === "project" ? (event) => openContextMenu(event, activeTab.path, "file") : undefined}
          >
            {#if wideSplitActive}
              <div class="artifact-preview-identity">
                {#if activeTab.scope === "project"}
                  <nav class="project-breadcrumb" aria-label={copy.projectPath}>
                    <button
                      type="button"
                      class="project-breadcrumb-crumb"
                      title={copy.projectBreadcrumbRoot}
                      aria-label={copy.projectBreadcrumbRoot}
                      onclick={() => {
                        tab = "files";
                        wideSidebarCollapsed = false;
                        store.collapseAllDirs();
                      }}
                    >
                      <Home size={14} aria-hidden="true" />
                    </button>
                    {#each breadcrumb as crumb (crumb.path)}
                      <CaretRight class="project-breadcrumb-sep" size={12} aria-hidden="true" />
                      <button
                        type="button"
                        class="project-breadcrumb-crumb"
                        class:is-last={crumb.isLast}
                        title={crumb.path}
                        onclick={async () => {
                          tab = "files";
                          wideSidebarCollapsed = false;
                          if (!crumb.isLast) await store.expandDir(crumb.path);
                          focusTreeRow(crumb.path);
                        }}
                      >{crumb.name}</button>
                    {/each}
                  </nav>
                {:else}
                  <strong
                    class="artifact-preview-title artifact-preview-path-text"
                    title={activeTab.path || activeTab.name}
                  >{activeTab.path || activeTab.name}</strong>
                  {#if activeTab.size > 0}
                    <span class="artifact-preview-meta tnum">{formatSize(activeTab.size)}</span>
                  {/if}
                {/if}
              </div>
            {/if}

            {#if activeCanPreviewRendered && activeTabHasDiff}
              <div class="artifact-view-switch" role="tablist" aria-label={copy.projectViewer}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab.kind === "file" && !showSource}
                  class:active={activeTab.kind === "file" && !showSource}
                  onclick={() => switchActiveToFile(false)}
                >{copy.filePanelViewPreview}</button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab.kind === "diff"}
                  class:active={activeTab.kind === "diff"}
                  onclick={switchActiveToDiff}
                >{copy.filePanelViewDiff}</button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab.kind === "file" && showSource}
                  class:active={activeTab.kind === "file" && showSource}
                  onclick={() => switchActiveToFile(true)}
                >{copy.filePanelViewSource}</button>
              </div>
            {:else if activeTabHasDiff}
              <div class="artifact-view-switch" role="tablist" aria-label={copy.projectViewer}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab.kind === "diff"}
                  class:active={activeTab.kind === "diff"}
                  onclick={switchActiveToDiff}
                >{copy.filePanelViewDiff}</button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab.kind === "file"}
                  class:active={activeTab.kind === "file"}
                  onclick={() => switchActiveToFile(false)}
                >{copy.filePanelViewFull}</button>
              </div>
            {:else if sourceToggleAvailable && activeTab.kind === "file"}
              <div class="artifact-view-switch" role="tablist" aria-label={copy.projectViewer}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={!showSource}
                  class:active={!showSource}
                  onclick={() => (sourceOverride = false)}
                >{copy.filePanelViewPreview}</button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={showSource}
                  class:active={showSource}
                  onclick={() => (sourceOverride = true)}
                >{copy.filePanelViewSource}</button>
              </div>
            {:else if !wideSplitActive}
              <span class="artifact-preview-meta tnum">
                {formatSize(activeTab.size)}
              </span>
            {/if}

            <div class="artifact-preview-actions">
              {#if navigableItems.length > 1 && activeNavIndex >= 0}
                <div class="artifact-preview-pager" role="navigation" aria-label={copy.files}>
                  <button
                    type="button"
                    class="artifact-pager-btn"
                    aria-label={copy.filePanelPrevFile}
                    title={`${copy.filePanelPrevFile} (←)`}
                    onclick={() => stepPreview(-1)}
                  >
                    <AngleLeft size={14} aria-hidden="true" />
                  </button>
                  <span class="artifact-pager-index tnum">{activeNavIndex + 1} / {navigableItems.length}</span>
                  <button
                    type="button"
                    class="artifact-pager-btn"
                    aria-label={copy.filePanelNextFile}
                    title={`${copy.filePanelNextFile} (→)`}
                    onclick={() => stepPreview(1)}
                  >
                    <AngleRight size={14} aria-hidden="true" />
                  </button>
                </div>
              {/if}
              {#if activeTab.kind === "diff"}
                <button
                  type="button"
                  class="code-viewer-toggle"
                  class:active={diffLayout === "side-by-side"}
                  aria-pressed={diffLayout === "side-by-side"}
                  title={copy.projectDiffSideBySide}
                  aria-label={copy.projectDiffSideBySide}
                  onclick={() => (diffLayout = diffLayout === "side-by-side" ? "line-by-line" : "side-by-side")}
                ><RowVertical size={15} aria-hidden="true" /></button>
              {/if}

              {#if activeTab.kind === "file" && activeText}
                <button
                  type="button"
                  class="code-viewer-toggle"
                  class:motion-success={copiedContentId === activeTab.id}
                  aria-label={copy.filePanelCopyContent}
                  title={copy.filePanelCopyContent}
                  onclick={() => void copyActiveContent()}
                >
                  {#if copiedContentId === activeTab.id}
                    <Check size={14} aria-hidden="true" />
                  {:else}
                    <Copy size={14} aria-hidden="true" />
                  {/if}
                </button>
              {/if}

              {#if activeTab.scope === "project"}
                <button
                  type="button"
                  class="code-viewer-toggle"
                  aria-label={copy.projectMentionInChat}
                  title={copy.projectMentionInChat}
                  onclick={() => mentionInChat(activeTab.path)}
                ><At size={15} aria-hidden="true" /></button>
                <button
                  type="button"
                  class="code-viewer-toggle"
                  aria-label={copy.projectOpenExternally}
                  title={copy.projectOpenExternally}
                  onclick={() => void revealInFinder(activeTab.path, "open")}
                ><SquareArrowUp size={14} aria-hidden="true" /></button>
                <OverflowMenu label={copy.filePanelMoreActions}>
                  {#if viewer === "html"}
                    <button role="menuitem" type="button" onclick={() => (htmlRefreshKey += 1)}>
                      <Refresh size={14} aria-hidden="true" />
                      <span>{copy.artifactRefresh}</span>
                    </button>
                  {/if}
                  <button role="menuitem" type="button" class:motion-success={copiedPath === activeTab.path} onclick={() => void copyPath(activeTab.path)}>
                    {#if copiedPath === activeTab.path}<Check size={14} aria-hidden="true" />{:else}<Copy size={14} aria-hidden="true" />{/if}
                    <span>{copy.projectCopyPath}</span>
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    disabled={!projectRootPath}
                    class:motion-success={copiedPath === absoluteProjectPath(activeTab.path)}
                    onclick={() => void copyPath(absoluteProjectPath(activeTab.path))}
                  >
                    {#if copiedPath === absoluteProjectPath(activeTab.path)}<Check size={14} aria-hidden="true" />{:else}<Copy size={14} aria-hidden="true" />{/if}
                    <span>{copy.projectCopyAbsolutePath}</span>
                  </button>
                  <button role="menuitem" type="button" onclick={() => void downloadProjectFile(activeTab.path)}>
                    <Download size={14} aria-hidden="true" />
                    <span>{copy.artifactDownload}</span>
                  </button>
                  <button role="menuitem" type="button" onclick={() => void revealInFinder(activeTab.path, "reveal")}>
                    <FolderOpen size={14} aria-hidden="true" />
                    <span>{copy.projectRevealInFinder}</span>
                  </button>
                </OverflowMenu>
              {:else}
                <button
                  type="button"
                  class="code-viewer-toggle"
                  aria-label={copy.artifactDownload}
                  title={copy.artifactDownload}
                  onclick={() => void downloadSessionFile(activeTab)}
                ><Download size={14} aria-hidden="true" /></button>
                {#if activeTab.path}
                  <button
                    type="button"
                    class="code-viewer-toggle"
                    aria-label={copy.projectOpenExternally}
                    title={copy.projectOpenExternally}
                    onclick={() => void revealSessionFile(activeTab.path, "open")}
                  ><SquareArrowUp size={14} aria-hidden="true" /></button>
                  <OverflowMenu label={copy.filePanelMoreActions}>
                    {#if viewer === "html"}
                      <button role="menuitem" type="button" onclick={() => (htmlRefreshKey += 1)}>
                        <Refresh size={14} aria-hidden="true" />
                        <span>{copy.artifactRefresh}</span>
                      </button>
                    {/if}
                    <button role="menuitem" type="button" class:motion-success={copiedPath === activeTab.path} onclick={() => void copyPath(activeTab.path)}>
                      {#if copiedPath === activeTab.path}<Check size={14} aria-hidden="true" />{:else}<Copy size={14} aria-hidden="true" />{/if}
                      <span>{copy.projectCopyPath}</span>
                    </button>
                    <button role="menuitem" type="button" onclick={() => void revealSessionFile(activeTab.path, "reveal")}>
                      <FolderOpen size={14} aria-hidden="true" />
                      <span>{copy.projectRevealInFinder}</span>
                    </button>
                  </OverflowMenu>
                {/if}
              {/if}
            </div>
          </div>

          <div id={`project-viewer-panel-${activeTab.id}`} class="project-viewer-body" role="tabpanel">
            {#if activeTab.loading}
              <div class="project-panel-loading"><Loader size={18} aria-hidden="true" />{copy.loading}</div>
            {:else if activeTab.error}
              <div class="project-panel-error" role="alert">{activeTab.error}</div>
            {:else if activeTab.kind === "diff" && activeTab.diff}
              {#if activeTab.diff.status === "diff"}
                {#if activeTab.diff.truncated}<p class="project-truncated-note">{copy.projectInspectionTruncated}</p>{/if}
                <div class="project-diff-preview">{@html diffHtml}</div>
              {:else if activeTab.diff.status === "untracked" && activeTab.diff.preview.status === "text"}
                <p class="project-preview-label">{copy.projectFileUntracked}</p>
                <CodeViewer content={activeTab.diff.preview.content} filePath={activeTab.path} {copy} />
              {:else if activeTab.diff.status !== "unavailable" && rawKind !== "file"}
                <p class="project-preview-label">{copy.projectFileUntracked}</p>
                <MediaViewer kind={rawKind} src={rawKind === "pdf" ? (pdfPreviewSrc || rawUrl) : rawUrl} name={activeTab.name} {copy} />
              {:else}
                <p class="project-viewer-note">{activeTab.diff.status === "unavailable" ? activeTab.diff.reason : copy.projectBinaryFile}</p>
              {/if}
            {:else if activeTab.kind === "file"}
              {#if viewer === "html" && showSource && hasActiveText}
                <CodeViewer content={activeText} filePath={activeTab.path || activeTab.name} {copy} />
              {:else if viewer === "html" && (htmlPreviewSrc || activeTab.blobUrl)}
                <HtmlPreview src={htmlPreviewSrc || activeTab.blobUrl} refreshKey={htmlRefreshKey} />
              {:else if viewer === "spreadsheet"}
                <SpreadsheetTable
                  name={activeTab.name}
                  {copy}
                  sourceKey={activeTab.id}
                  version={activeTab.version}
                  loadBytes={loadActiveBinaryBytes}
                />
              {:else if viewer === "docx"}
                <DocxPreview
                  name={activeTab.name}
                  {copy}
                  {theme}
                  sourceKey={activeTab.id}
                  version={activeTab.version}
                  loadBytes={loadActiveBinaryBytes}
                />
              {:else if viewer === "pptx"}
                <PptxPreview
                  name={activeTab.name}
                  {copy}
                  {theme}
                  sourceKey={activeTab.id}
                  version={activeTab.version}
                  loadBytes={loadActiveBinaryBytes}
                />
              {:else if viewer === "svg" && activeMediaSrc}
                <SvgViewer src={activeMediaSrc} source={activeText} name={activeTab.name} {showSource} {copy} />
              {:else if viewer === "csv" && hasActiveText}
                <CsvTable content={activeText} name={activeTab.name} {copy} />
              {:else if viewer === "markdown" && hasActiveText}
                <MarkdownPreview content={activeText} name={activeTab.name} {copy} {theme} {showSource} {endpoint} resolveImage={markdownImageResolver} />
              {:else if viewer === "json" && hasActiveText}
                {#if activeTab.scope === "project" && activeTab.preview?.status === "text"}
                  <JsonTree
                    content={activeTab.preview.content}
                    name={activeTab.name}
                    {copy}
                    hasMoreBytes={activeTab.preview.truncated}
                    loadingMore={activeTab.loadingMore}
                    loadedBytes={activeTab.loadedBytes}
                    sizeBytes={activeTab.preview.sizeBytes}
                    onLoadMoreBytes={() => void store.loadMoreBytes(activeTab.id)}
                  />
                {:else if activeTab.scope === "session"}
                  <JsonTree content={activeTab.textContent} name={activeTab.name} sizeBytes={activeTab.size} {copy} />
                {/if}
              {:else if viewer === "media" && (rawKind === "pdf" ? (pdfPreviewSrc || activeMediaSrc) : activeMediaSrc)}
                <MediaViewer
                  kind={rawKind}
                  src={rawKind === "pdf" ? (pdfPreviewSrc || activeMediaSrc) : activeMediaSrc}
                  name={activeTab.name}
                  sizeBytes={activeTab.scope === "project" ? (activeTab.preview?.sizeBytes ?? 0) : activeTab.size}
                  {copy}
                />
              {:else if viewer === "code" && hasActiveText}
                {#if activeTab.scope === "project" && activeTab.preview?.status === "text"}
                  <CodeViewer
                    content={activeTab.preview.content}
                    filePath={activeTab.path}
                    {copy}
                    revealLine={activeTab.revealLine}
                    onRevealed={() => store.clearReveal(activeTab.id)}
                    hasMoreBytes={activeTab.preview.truncated}
                    loadingMore={activeTab.loadingMore}
                    loadedBytes={activeTab.loadedBytes}
                    sizeBytes={activeTab.preview.sizeBytes}
                    onLoadMoreBytes={() => void store.loadMoreBytes(activeTab.id)}
                  />
                {:else if activeTab.scope === "session"}
                  <CodeViewer content={activeTab.textContent} filePath={activeTab.name} {copy} />
                {/if}
              {:else if activeTab.scope === "project" && activeTab.preview}
                <SystemOpenCard
                  name={activeTab.name}
                  sizeBytes={activeTab.preview.sizeBytes}
                  reason={activeTab.preview.status === "oversized"
                    ? copy.projectOversizedFile
                    : (viewer === "system" ? copy.artifactUnsupportedFormat : copy.projectBinaryFile)}
                  {copy}
                  onDownload={() => void downloadProjectFile(activeTab.path)}
                  onReveal={() => void revealInFinder(activeTab.path, "reveal")}
                  onOpenExternally={() => void revealInFinder(activeTab.path, "open")}
                />
              {:else if activeTab.scope === "session"}
                <SystemOpenCard
                  name={activeTab.name}
                  sizeBytes={activeTab.size}
                  reason={viewer === "system" ? copy.artifactUnsupportedFormat : copy.projectBinaryFile}
                  {copy}
                  onDownload={() => void downloadSessionFile(activeTab)}
                  onReveal={activeTab.path ? () => void revealSessionFile(activeTab.path, "reveal") : undefined}
                  onOpenExternally={activeTab.path ? () => void revealSessionFile(activeTab.path, "open") : undefined}
                />
              {/if}
            {/if}
          </div>

        </section>
      {/if}
    </div>
  </div>

  {#if menu}
    <FileContextMenu
      x={menu.x}
      y={menu.y}
      items={menu.items}
      onSelect={runMenuAction}
      onClose={() => (menu = null)}
    />
  {/if}
</aside>
