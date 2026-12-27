import DOMPurify from "dompurify";
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import markdown from "highlight.js/lib/languages/markdown";
import python from "highlight.js/lib/languages/python";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import scss from "highlight.js/lib/languages/scss";
import sql from "highlight.js/lib/languages/sql";
import swift from "highlight.js/lib/languages/swift";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { marked } from "marked";
import type { Token } from "marked";
import markedCjkFriendly from "marked-cjk-friendly";
import markedKatex from "marked-katex-extension";
import { codeLanguageIconSvg } from "./codeLanguageIcons";
import { reiconSvg } from "./reiconSvg";
import type { ComposerInvocation } from "./chat/composerSuggestionCatalog";

hljs.registerLanguage("bash", bash);
hljs.registerLanguage("sh", bash);
hljs.registerLanguage("zsh", bash);
hljs.registerLanguage("shell", bash);
hljs.registerLanguage("c", c);
hljs.registerLanguage("cpp", cpp);
hljs.registerLanguage("c++", cpp);
hljs.registerLanguage("css", css);
hljs.registerLanguage("diff", diff);
hljs.registerLanguage("patch", diff);
hljs.registerLanguage("dockerfile", dockerfile);
hljs.registerLanguage("docker", dockerfile);
hljs.registerLanguage("go", go);
hljs.registerLanguage("golang", go);
hljs.registerLanguage("ini", ini);
hljs.registerLanguage("toml", ini);
hljs.registerLanguage("java", java);
hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("js", javascript);
hljs.registerLanguage("jsx", javascript);
hljs.registerLanguage("json", json);
hljs.registerLanguage("kotlin", kotlin);
hljs.registerLanguage("kt", kotlin);
hljs.registerLanguage("markdown", markdown);
hljs.registerLanguage("md", markdown);
hljs.registerLanguage("python", python);
hljs.registerLanguage("py", python);
hljs.registerLanguage("ruby", ruby);
hljs.registerLanguage("rb", ruby);
hljs.registerLanguage("rust", rust);
hljs.registerLanguage("rs", rust);
hljs.registerLanguage("scss", scss);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("swift", swift);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("ts", typescript);
hljs.registerLanguage("tsx", typescript);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("html", xml);
hljs.registerLanguage("svg", xml);
hljs.registerLanguage("yaml", yaml);
hljs.registerLanguage("yml", yaml);

marked.use({ gfm: true, breaks: false });
// CommonMark's flanking rules drop bold when a closing `**` sits right after
// CJK punctuation and is followed directly by a CJK character — the "**标签：**
// 正文" shape LLM replies are full of (see commonmark-spec#650). This extension
// implements the proposed spec fix and only touches emphasis adjacent to CJK
// characters, so Latin-language documents parse exactly as before.
marked.use(markedCjkFriendly());
// `nonStandard: false` is the library default and is load-bearing: with it on,
// any two `$` on one line turn the text between them into math ("每月 $10，一年
// $120" rendered as a formula, table cells included). The standard rule still
// renders real math ($x$, $$x$$) but requires the closing `$` to sit against
// whitespace/punctuation — so the common price shape (closing `$` followed by
// a digit) stays literal, as does an opening `$` right after punctuation.
// Residual edge: a bare `$` before whitespace ("涨幅在 $10 到 $ 之间") is still
// ambiguous math; that is the library rule's own boundary.
marked.use(markedKatex({ throwOnError: false, nonStandard: false }));
// GFM autolinks stop only at ASCII whitespace/punctuation, so Chinese prose
// ("见 https://example.com/a）。下一句") makes marked swallow the trailing
// punctuation AND the following sentence into the href. Cut bare URLs at the
// first CJK / full-width character, then reuse marked's own backpedal rule for
// trailing ASCII punctuation (".", ")", …). The remainder is tokenized as
// ordinary text, so punctuation and following prose stay outside the anchor.
const AUTOLINK_CJK_BOUNDARY = /[\u2014\u2026\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;
marked.use({
  tokenizer: {
    url(src: string) {
      const match = this.rules.inline.url.exec(src);
      if (!match) return undefined;
      let raw = match[0];
      const boundary = raw.search(AUTOLINK_CJK_BOUNDARY);
      if (boundary > 0) raw = raw.slice(0, boundary);
      let previous: string;
      do {
        previous = raw;
        const backpedal = this.rules.inline._backpedal as unknown as RegExp;
        raw = backpedal.exec(raw)?.[0] ?? "";
      } while (previous !== raw);
      if (!raw) return undefined;
      const href = match[2] === "@"
        ? `mailto:${raw}`
        : match[1] === "www."
          ? `http://${raw}`
          : raw;
      return { type: "link", raw, href, text: raw, tokens: [{ type: "text", raw, text: raw }] };
    }
  }
});

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character] ?? character);
}

// KaTeX output needs two things the blanket rules used to strip: the MathML
// tags of its hidden semantic layer, and inline styles (strut heights, kerning)
// on the visible .katex-html spans — without them real formulas render
// misaligned. Style therefore stays forbidden everywhere except inside a
// .katex subtree, so raw HTML in model output still cannot carry styling. This
// module owns the app's only DOMPurify call. The hook is installed lazily
// because a DOM-less import (Node unit suites) gets a DOMPurify that has
// neither sanitize nor addHook.
let katexSanitizeHooked = false;
function sanitizeChatHtml(html: string): string {
  if (!katexSanitizeHooked) {
    katexSanitizeHooked = true;
    DOMPurify.addHook("uponSanitizeAttribute", (node, data) => {
      const element = node as Element | null;
      if (element?.tagName === "IMG" && data.attrName === "src" && data.attrValue.startsWith("blob:")) {
        data.forceKeepAttr = true;
        return;
      }
      if (data.attrName !== "style") return;
      if (!element || typeof element.closest !== "function" || !element.closest(".katex")) {
        data.keepAttr = false;
      }
    });
  }
  return DOMPurify.sanitize(html, {
    // `svg` is load-bearing: the renderer's own controls (copy, soft wrap,
    // artifact preview, table viewer) are inline `<svg>` icons. Without the
    // profile DOMPurify strips the element and every one of those buttons is an
    // invisible blank square — present, clickable, and impossible to identify.
    // DOMPurify's SVG profile is an allowlist of known-safe elements and
    // attributes, so a model that emits its own inline SVG gets the same
    // scrubbing as any other tag rather than a bypass.
    USE_PROFILES: { html: true, svg: true, mathMl: true },
    // The image renderer emits a real figure/caption pair and lazy-load hints.
    // Declaring them keeps the contract explicit even if a DOMPurify bump
    // changes the html profile defaults.
    ADD_TAGS: ["figure", "figcaption"],
    ADD_ATTR: ["loading", "decoding"],
    FORBID_TAGS: ["style"]
  });
}

export interface RenderMarkdownOptions {
  /**
   * Rendering an in-flight streamed reply: skip syntax highlighting (its cost
   * is paid again on every streamed frame and `highlightAuto` tries every
   * registered language) and skip the cache (the source grows each frame, so
   * entries would never be hit again). The final render after completion does
   * full highlighting.
   */
  streaming?: boolean;
  /** Labels for the controls the renderer emits into code blocks. */
  labels?: { copyCode?: string; wrapLines?: string; previewArtifact?: string; openTable?: string };
  headingPrefix?: string;
  userMessage?: boolean;
  leadingInvocation?: ComposerInvocation | null;
  openMiniAppLabel?: string;
  /**
   * Rewrites a markdown image's href into a loadable URL. The file preview
   * panel resolves sibling images against the open file's own directory and
   * streams them through the file routes; returning null keeps the original
   * href (absolute URLs, data URIs). An empty string renders the image's
   * alternative text while a local image is unavailable. Chat resolves recorded
   * attachments through their shared Blob loader.
   */
  resolveImage?: (href: string) => string | null | undefined;
  /**
   * Test seam: Node suites have no DOM for DOMPurify, so they inject an
   * identity pass to exercise the marked pipeline itself. Production leaves
   * this unset and gets the DOMPurify path.
   */
  sanitize?: (html: string) => string;
}

/**
 * A GFM table is the one block whose intrinsic width comes from its content, so
 * it is the one block that must be allowed to overflow its column and scroll
 * rather than be squeezed into it (`table-layout: fixed` on a narrow column
 * turns an 8-column table into eight stacks of one character). `marked` emits
 * no wrapper of its own and GFM tables cannot nest, so wrapping the emitted
 * markup is exact — and it keeps a renderer override, which in marked 16 means
 * re-implementing header, row and cell parsing, out of the picture entirely.
 *
 * The viewer affordance rides in the table's own header row (last cell, icon
 * only): a separate button above the first row reads as an unrelated control.
 * The button must sit inside a cell — a `<button>` between cells is foster-
 * parented out of the table by the HTML parser — and the header row's end is
 * the one seam every GFM table emits (`</th> </tr> </thead>`).
 */
function wrapTables(html: string, label: string): string {
  if (!html.includes("<table")) return html;
  let result = html
    .replaceAll("<table>", `<div class="markdown-table-wrap"><table>`)
    .replaceAll("</table>", "</table></div>");
  if (label) {
    const action = `<button type="button" class="markdown-artifact-action" data-open-table aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">${reiconSvg("grid", 14)}</button>`;
    result = result.replaceAll(/<\/th>(\s*<\/tr>\s*<\/thead>)/g, (_match, tail: string) => `${action}</th>${tail}`);
  }
  return result;
}

// Completed messages re-render whenever the transcript updates; memoize so
// history is parsed and highlighted once, not on every turn. Both this cache
// and the streaming block cache key on their input string alone, so bump this
// whenever a renderer changes its emitted HTML — otherwise a long-lived view
// keeps serving the old markup (plain <img>, text toolbar) for content it has
// already rendered.
export const RENDER_SCHEMA_VERSION = "6";
const RENDER_CACHE_LIMIT = 300;
const renderCache = new Map<string, string>();

export function renderMarkdown(source: string, copyCodeLabel = "Copy code", options: RenderMarkdownOptions = {}): string {
  const streaming = options.streaming === true;
  const wrapLinesLabel = options.labels?.wrapLines ?? "";
  const previewArtifactLabel = options.labels?.previewArtifact ?? "";
  const openTableLabel = options.labels?.openTable ?? "";
  const headingPrefix = options.headingPrefix ?? "";
  const resolveImage = options.resolveImage;
  let text = String(source ?? "");
  const invocation = options.leadingInvocation;
  if (invocation && invocation.kind !== "command") {
    const label = escapeHtml(invocation.token);
    const markup = invocation.kind === "miniapp" && options.openMiniAppLabel
      ? `<button type="button" class="message-invocation" data-open-invoked-app title="${escapeHtml(options.openMiniAppLabel)}">${label}</button>`
      : `<span class="message-invocation">${label}</span>`;
    text = markup + text.slice(invocation.consumedLength);
  }
  // Only bypass the cache when `resolveImage` can actually influence output
  // (i.e. the markdown contains an image reference). Plain text and code-heavy
  // messages with a resolver prop still hit `renderCache`.
  const resolverRelevant = Boolean(resolveImage) && (text.includes("![") || text.includes("<img"));
  const cacheKey = streaming || resolverRelevant ? null : `${RENDER_SCHEMA_VERSION}\u0000${copyCodeLabel}\u0000${wrapLinesLabel}\u0000${previewArtifactLabel}\u0000${openTableLabel}\u0000${headingPrefix}\u0000${Boolean(options.userMessage)}\u0000${text}`;
  if (cacheKey !== null) {
    const cached = renderCache.get(cacheKey);
    if (cached !== undefined) {
      // Re-insert for LRU recency.
      renderCache.delete(cacheKey);
      renderCache.set(cacheKey, cached);
      return cached;
    }
  }
  const renderer = new marked.Renderer();
  if (options.userMessage) {
    const renderLink = renderer.link;
    renderer.link = function (link): string {
      if (link.text.startsWith("$") && /\/SKILL\.md$/i.test(link.href) && !/^[\w+.-]+:\/\//.test(link.href)) {
        return `<span class="message-invocation">${escapeHtml(link.text)}</span>`;
      }
      return renderLink.call(this, link);
    };
  }
  let headingIndex = 0;
  // A <figure> is a block element, so it is only legal when the image owns its
  // entire paragraph. Inside prose, a heading, a list item or a table cell the
  // image must stay a plain inline <img>: otherwise the HTML parser
  // foster-parents the <figure> out of the <p> and splits one sentence into
  // three blocks. parseInline() is synchronous, so a scoped flag is enough.
  let figureContext = false;
  renderer.heading = function ({ tokens, depth }): string {
    const inner = this.parser.parseInline(tokens);
    headingIndex += 1;
    const id = headingPrefix ? `${headingPrefix}-${headingIndex}` : "";
    return `<h${depth}${id ? ` id="${escapeHtml(id)}" data-answer-heading` : ""}>${inner}</h${depth}>`;
  };
  renderer.code = ({ text, lang }: { text: string; lang?: string }): string => {
      const language = String(lang ?? "").trim().split(/\s+/)[0];
      const highlighted = streaming
        ? escapeHtml(text)
        : language && hljs.getLanguage(language)
          ? hljs.highlight(text, { language }).value
          : escapeHtml(text);
      const languageLabel = language || "code";
      // The block scrolls horizontally by default so indentation survives; the
      // toggle is what makes that recoverable for prose-shaped output (a long
      // log line, a URL) without forcing every code block to lose its shape.
      const wrapButton = wrapLinesLabel
        ? `<button type="button" data-wrap-code aria-pressed="false" aria-label="${escapeHtml(wrapLinesLabel)}" title="${escapeHtml(wrapLinesLabel)}">${reiconSvg("wrap", 14)}</button>`
        : "";
      const previewButton = previewArtifactLabel && ["html", "svg", "xml"].includes(language)
        ? `<button type="button" data-preview-artifact aria-label="${escapeHtml(previewArtifactLabel)}" title="${escapeHtml(previewArtifactLabel)}">${reiconSvg("eye", 14)}</button>`
        : "";
      const copyButton = `<button type="button" data-copy-code aria-label="${escapeHtml(copyCodeLabel)}" title="${escapeHtml(copyCodeLabel)}">${reiconSvg("copy", 14)}</button>`;
      // Language left (with emblem), actions right: a reader scans for the language
      // before the code, and the actions are a group that should not drift with the name.
      return `<div class="code-block"><div class="code-block-head"><span class="code-block-lang">${codeLanguageIconSvg(language, 14)}<span class="code-block-lang-label">${escapeHtml(languageLabel)}</span></span><span class="code-block-actions">${previewButton}${wrapButton}${copyButton}</span></div><pre><code class="hljs${language ? ` language-${escapeHtml(language)}` : ""}">${highlighted}</code></pre></div>`;
  };
  // A paragraph made only of images is a figure block, not a <p> holding a
  // block-level element: the HTML parser would foster-parent the <figure> out
  // of the <p> and leave two empty paragraphs around it. Detecting it here (as
  // opposed to post-processing the HTML string) keeps the streamed and settled
  // renderers identical, because both go through this same renderer.
  renderer.paragraph = function ({ tokens }): string {
    const significant = tokens.filter((token) => token.type !== "text" || String((token as { text?: string }).text ?? "").trim() !== "");
    const imagesOnly = significant.length > 0 && significant.every((token) => {
      if (token.type === "image") return true;
      if ("tokens" in token && Array.isArray(token.tokens)) {
        const children = token.tokens as Token[];
        return children.length > 0 && children.every((child) => child.type === "image");
      }
      return false;
    });
    const previousFigureContext = figureContext;
    figureContext = imagesOnly;
    let inner: string;
    try {
      inner = this.parser.parseInline(tokens);
    } finally {
      figureContext = previousFigureContext;
    }
    return imagesOnly ? inner : `<p>${inner}</p>`;
  };
  // Mirrors marked's default image renderer (alt text via the text renderer,
  // optional title) with two differences: the href may be resolved to a
  // loadable URL, and an image that owns its paragraph becomes a figure whose
  // Markdown title is a visible caption. A caption is standard Markdown
  // (`![alt](src "caption")`), so no custom block syntax is introduced.
  renderer.image = function ({ href, title, text, tokens }): string {
    const alt = tokens ? this.parser.parseInline(tokens, this.parser.textRenderer) : text;
    const src = resolveImage ? resolveImage(String(href ?? "")) ?? String(href ?? "") : String(href ?? "");
    if (!src) return `<span role="img" aria-label="${escapeHtml(String(alt ?? ""))}">${escapeHtml(String(alt ?? ""))}</span>`;
    const image = `<img src="${escapeHtml(src)}" alt="${escapeHtml(String(alt ?? ""))}" loading="lazy" decoding="async"${title ? ` title="${escapeHtml(String(title))}"` : ""}>`;
    if (!figureContext) return image;
    const caption = title ? `<figcaption class="md-figcaption">${escapeHtml(String(title))}</figcaption>` : "";
    return `<figure class="md-figure">${image}${caption}</figure>`;
  };
  const html = marked.parse(text, { async: false, renderer }) as string;
  const sanitized = wrapTables(options.sanitize ? options.sanitize(html) : sanitizeChatHtml(html), openTableLabel);
  if (cacheKey !== null) {
    renderCache.set(cacheKey, sanitized);
    if (renderCache.size > RENDER_CACHE_LIMIT) {
      const oldest = renderCache.keys().next().value;
      if (oldest !== undefined) renderCache.delete(oldest);
    }
  }
  return sanitized;
}
