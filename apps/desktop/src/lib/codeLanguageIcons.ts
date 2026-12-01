/**
 * Inline SVG language icons for Markdown fenced code blocks.
 *
 * `renderMarkdown` emits HTML strings sanitized by DOMPurify (`svg` profile),
 * which strips inline `style` outside `.katex` but allows native SVG `fill`,
 * `stroke`, `viewBox` and geometry attributes. Keeping these 24×24 paths self-
 * contained avoids adding a multi-megabyte icon package while giving every
 * highlighted language a crisp, recognizable emblem in both light and dark
 * themes.
 */

interface LanguageIconDef {
  /** Native SVG path/shape markup inside a 24×24 viewBox. */
  markup: string;
}

const ICONS: Record<string, LanguageIconDef> = {
  python: {
    markup:
      '<path fill="#3776AB" d="M11.9 2C7.4 2 7.7 4 7.7 4v2.1h4.4v.6H5.9S3 6.4 3 11.1s2.6 4.5 2.6 4.5h1.5v-2.2s-.1-2.6 2.5-2.6h4.4s2.4 0 2.4-2.4V4.5S16.8 2 11.9 2Zm-2.3 1.4a.8.8 0 1 1 0 1.6.8.8 0 0 1 0-1.6Z"/>' +
      '<path fill="#E5B800" d="M12.1 22c4.5 0 4.2-2 4.2-2v-2.1h-4.4v-.6h6.2s2.9.3 2.9-4.4-2.6-4.5-2.6-4.5h-1.5v2.2s.1 2.6-2.5 2.6H10s-2.4 0-2.4 2.4v3.9S7.2 22 12.1 22Zm2.3-1.4a.8.8 0 1 1 0-1.6.8.8 0 0 1 0 1.6Z"/>'
  },
  go: {
    markup:
      '<path fill="#00ADD8" d="M3.2 9.4h3.1c.2 0 .3.1.2.3l-.3.8c-.1.1-.2.2-.4.2H2.7c-.2 0-.3-.1-.2-.3l.3-.8c.1-.1.2-.2.4-.2Zm-.9 2.3h3.6c.2 0 .3.1.2.3l-.3.8c-.1.1-.2.2-.4.2H1.8c-.2 0-.3-.1-.2-.3l.3-.8c.1-.1.2-.2.4-.2Zm1.4 2.3h2.4c.2 0 .3.1.2.3l-.2.8c-.1.1-.2.2-.4.2H3.3c-.2 0-.3-.1-.2-.3l.2-.8c.1-.1.2-.2.4-.2Z"/>' +
      '<path fill="#00ADD8" d="M12.6 8.2c-2.5 0-4.4 1.8-4.4 4.1 0 2.2 1.7 3.8 4.1 3.8 1.5 0 2.7-.5 3.4-1.5v-2.9h-3.4v1.5h1.7v.8c-.4.4-1 .6-1.7.6-1.4 0-2.3-.9-2.3-2.3s1-2.4 2.4-2.4c.8 0 1.5.3 2 .9l1.2-1.2c-.8-.9-1.8-1.4-3-1.4Zm6.5 0c-2.2 0-3.8 1.7-3.8 4s1.6 4 3.8 4 3.8-1.7 3.8-4-1.6-4-3.8-4Zm0 6.3c-1.2 0-2-1-2-2.3s.8-2.3 2-2.3 2 1 2 2.3-.8 2.3-2 2.3Z"/>'
  },
  css: {
    markup:
      '<path fill="#2965F1" d="M4 3h16l-1.5 16.5L12 21.5l-6.5-2L4 3Z"/>' +
      '<path fill="#FFFFFF" d="M7.5 7h9l-.3 2.1h-6.4l.2 2h6l-.5 5.2L12 17.4l-3.5-1.1-.2-2.5h2.1l.1 1 1.5.5 1.5-.5.2-1.8H7.9L7.5 7Z"/>'
  },
  scss: {
    markup:
      '<circle cx="12" cy="12" r="9.5" fill="#CC6699"/>' +
      '<path fill="#FFFFFF" d="M15.4 8.2c-.8-.7-2.2-.9-3.6-.5-1.9.5-3.4 1.9-3.4 3.3 0 1.2.9 1.7 2 2.1-.6.4-1.3.9-1.5 1.6-.2.7.2 1.5 1.1 1.7 1.2.3 2.5-.4 3-1.5.3-.7.2-1.4-.1-1.9.9-.2 1.9-.6 2.6-1.4.8-.9.8-2.5-.1-3.4Zm-4 6.6c-.4.2-.8.1-.9-.2-.1-.4.2-.8.8-1.1.3.5.3 1 .1 1.3Zm2.8-3.5c-.6.5-1.3.8-2 .9-.9-.3-1.6-.7-1.6-1.3 0-.8 1-1.7 2.2-2 .9-.2 1.8-.1 2.2.3.4.5.1 1.5-.8 2.1Z"/>'
  },
  typescript: {
    markup:
      '<rect x="3" y="3" width="18" height="18" rx="3" fill="#3178C6"/>' +
      '<path fill="#FFFFFF" d="M6.8 11.4h4.8v1.4h-1.6v5.2H8.4v-5.2H6.8v-1.4Zm9.6 1.5c-.5-.3-1-.4-1.5-.4-.6 0-1 .2-1 .6s.3.6 1.2.9c1.4.5 2.1 1.1 2.1 2.2 0 1.3-1.1 2.1-2.7 2.1-.9 0-1.8-.2-2.4-.7l.6-1.3c.6.4 1.2.6 1.8.6.7 0 1.1-.2 1.1-.6s-.3-.6-1.2-.9c-1.3-.5-2-1.1-2-2.2 0-1.2 1-2.1 2.6-2.1.8 0 1.5.2 2.1.5l-.7 1.3Z"/>'
  },
  javascript: {
    markup:
      '<rect x="3" y="3" width="18" height="18" rx="3" fill="#E5B800"/>' +
      '<path fill="#1E1E1E" d="M11.6 11.2v4.6c0 1.7-.9 2.5-2.4 2.5-.9 0-1.6-.3-2.1-.9l1-1.1c.3.4.6.6 1.1.6.5 0 .8-.3.8-1v-4.7h1.6Zm5.5 1.7c-.4-.3-.9-.4-1.4-.4-.6 0-.9.2-.9.5 0 .4.3.5 1.1.8 1.3.5 2 1.1 2 2.2 0 1.3-1 2.2-2.6 2.2-.9 0-1.8-.3-2.4-.8l.7-1.3c.5.4 1.1.6 1.7.6.6 0 1-.2 1-.6s-.3-.6-1.1-.9c-1.3-.5-2-1.1-2-2.2 0-1.2 1-2 2.5-2 .8 0 1.5.2 2 .5l-.6 1.4Z"/>'
  },
  html: {
    markup:
      '<path fill="#E34F26" d="M4 3h16l-1.5 16.5L12 21.5l-6.5-2L4 3Z"/>' +
      '<path fill="#FFFFFF" d="M7.5 7h9l-.2 2.1H9.7l.2 2h6.2l-.6 5.2L12 17.4l-3.5-1.1-.2-2.5h2.1l.1 1 1.5.5 1.5-.5.2-1.8H8L7.5 7Z"/>'
  },
  rust: {
    markup:
      '<circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="2.4 1.8"/>' +
      '<circle cx="12" cy="12" r="5.6" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
      '<path fill="currentColor" d="M9.6 15.2V8.8h3c1.3 0 2.1.7 2.1 1.8 0 .8-.4 1.4-1.2 1.7l1.4 2.9h-1.6l-1.2-2.6h-1v2.6H9.6Zm1.5-3.8h1.3c.5 0 .8-.3.8-.7s-.3-.7-.8-.7h-1.3v1.4Z"/>'
  },
  bash: {
    markup:
      '<rect x="2.5" y="4" width="19" height="16" rx="3" fill="none" stroke="#4EAA25" stroke-width="1.8"/>' +
      '<path fill="none" stroke="#4EAA25" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="m7 9.5 3.2 2.5L7 14.5m5.2 0h4.3"/>'
  },
  json: {
    markup:
      '<path fill="none" stroke="#E5A00D" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M8.5 5C6.8 5 6.5 6 6.5 7.5v2.2c0 1.2-.5 1.8-1.5 2.3 1 .5 1.5 1.1 1.5 2.3v2.2c0 1.5.3 2.5 2 2.5m7-14c1.7 0 2 1 2 2.5v2.2c0 1.2.5 1.8 1.5 2.3-1 .5-1.5 1.1-1.5 2.3v2.2c0 1.5-.3 2.5-2 2.5"/>' +
      '<circle cx="12" cy="12" r="1.4" fill="#E5A00D"/>'
  },
  docker: {
    markup:
      '<path fill="#2496ED" d="M10.5 7.5h2.2v2h-2.2v-2Zm-2.7 0H10v2H7.8v-2Zm5.4 0h2.2v2h-2.2v-2Zm-2.7-2.5h2.2v2h-2.2V5ZM5.1 10h2.2v2H5.1v-2Zm2.7 0H10v2H7.8v-2Zm2.7 0h2.2v2h-2.2v-2Zm2.7 0h2.2v2h-2.2v-2Zm7.4 1.6c-.5-.4-1.6-.5-2.4-.3-.1-.9-.6-1.7-1.4-2.3l-.3-.2-.2.3c-.4.7-.5 1.8-.1 2.7-.5.3-1.4.4-2 .4H3.2l-.1.4c-.1 1.4.1 2.8.8 4 1 1.7 2.8 2.6 5.2 2.6 4.7 0 8.2-2.2 9.8-6.2.7 0 2 0 2.7-1.2l.1-.2-.3-.2Z"/>'
  },
  markdown: {
    markup:
      '<rect x="2.5" y="5" width="19" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/>' +
      '<path fill="currentColor" d="M5.6 15.5v-7h1.8l2 2.7 2-2.7h1.8v7h-1.8v-4l-2 2.6-2-2.6v4H5.6Zm10.8 0-2.6-3.1h1.7V8.5h1.8v3.9H19l-2.6 3.1Z"/>'
  },
  swift: {
    markup:
      '<rect x="3" y="3" width="18" height="18" rx="4" fill="#F05138"/>' +
      '<path fill="#FFFFFF" d="M17.2 14.3c.7-1.8.2-4.2-1.5-5.8-.3-.3-.6-.5-.9-.7.6 1.3.7 2.8.2 4-1.5-.9-3.1-2.2-4.6-3.7.7 1.3 1.7 2.5 2.8 3.6-1.4-.7-2.9-1.7-4.2-2.9.9 1.6 2.3 3.1 4 4.1-1.5.5-3.4.3-5.1-.8 1.5 2.1 4.1 3.1 6.7 2.5.9-.2 1.7-.6 2.3-1.1.4.4.8.9 1 1.5.5-.9.5-2.1-.7-2.7Z"/>'
  },
  kotlin: {
    markup:
      '<path fill="#7F52FF" d="M4 4h16l-8 8 8 8H4V4Z"/>'
  },
  ruby: {
    markup:
      '<path fill="#CC342D" d="M7.5 4h9l4 4.5L12 20 3.5 8.5 7.5 4Z"/>' +
      '<path fill="#FFFFFF" fill-opacity="0.28" d="M7.5 4h9l-4.5 5L7.5 4Zm-4 4.5h17L12 20 3.5 8.5Z"/>'
  },
  c: {
    markup:
      '<path fill="#5C6BC0" d="M12 2.5 20 7.1v9.8L12 21.5 4 16.9V7.1L12 2.5Z"/>' +
      '<path fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" d="M15.4 9.6a4.2 4.2 0 1 0 0 4.8"/>'
  },
  cpp: {
    markup:
      '<path fill="#00599C" d="M12 2.5 20 7.1v9.8L12 21.5 4 16.9V7.1L12 2.5Z"/>' +
      '<path fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" d="M13 9.7a3.6 3.6 0 1 0 0 4.6"/>' +
      '<path fill="none" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round" d="M14.6 12h2.4m-1.2-1.2v2.4m2.2-1.2h1.6m-.8-.8v1.6"/>'
  },
  java: {
    markup:
      '<path fill="none" stroke="#EA2D2E" stroke-width="1.6" stroke-linecap="round" d="M10.5 4.2c1.2 1.2-1.2 2.2 0 3.4m3.3-3.4c1.2 1.2-1.2 2.2 0 3.4"/>' +
      '<path fill="none" stroke="#5382A1" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" d="M6.5 10.5h9.5v4.2a4.3 4.3 0 0 1-4.3 4.3h-.9a4.3 4.3 0 0 1-4.3-4.3v-4.2Zm9.5 1h1.5a2 2 0 0 1 0 4H16"/>'
  },
  sql: {
    markup:
      '<ellipse cx="12" cy="6.5" rx="7" ry="3" fill="none" stroke="#336791" stroke-width="1.7"/>' +
      '<path fill="none" stroke="#336791" stroke-width="1.7" d="M5 6.5v11c0 1.7 3.1 3 7 3s7-1.3 7-3v-11M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>'
  },
  yaml: {
    markup:
      '<path fill="none" stroke="#CB171E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M5 6h14M8 12h11M8 18h8"/>' +
      '<circle cx="5" cy="12" r="1.2" fill="#CB171E"/><circle cx="5" cy="18" r="1.2" fill="#CB171E"/>'
  },
  toml: {
    markup:
      '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M7.5 5H5v14h2.5M16.5 5H19v14h-2.5M9.5 9h5M12 9v7"/>'
  },
  diff: {
    markup:
      '<path fill="none" stroke="#2EA043" stroke-width="1.8" stroke-linecap="round" d="M12 5.5v6M9 8.5h6"/>' +
      '<path fill="none" stroke="#F85149" stroke-width="1.8" stroke-linecap="round" d="M9 17h6"/>'
  },
  code: {
    markup:
      '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="m8.5 8-4 4 4 4m7-8 4 4-4 4m-2.5-10-2 12"/>'
  }
};

const ALIASES: Record<string, keyof typeof ICONS> = {
  py: "python",
  python: "python",
  python3: "python",
  go: "go",
  golang: "go",
  css: "css",
  scss: "scss",
  sass: "scss",
  ts: "typescript",
  tsx: "typescript",
  typescript: "typescript",
  js: "javascript",
  jsx: "javascript",
  javascript: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  html: "html",
  htm: "html",
  xml: "html",
  svg: "html",
  rs: "rust",
  rust: "rust",
  sh: "bash",
  zsh: "bash",
  bash: "bash",
  shell: "bash",
  shellsession: "bash",
  console: "bash",
  json: "json",
  jsonc: "json",
  json5: "json",
  docker: "docker",
  dockerfile: "docker",
  md: "markdown",
  markdown: "markdown",
  mdx: "markdown",
  swift: "swift",
  kt: "kotlin",
  kts: "kotlin",
  kotlin: "kotlin",
  rb: "ruby",
  ruby: "ruby",
  c: "c",
  h: "c",
  cpp: "cpp",
  "c++": "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  java: "java",
  sql: "sql",
  sqlite: "sql",
  postgres: "sql",
  postgresql: "sql",
  mysql: "sql",
  yml: "yaml",
  yaml: "yaml",
  ini: "toml",
  toml: "toml",
  conf: "toml",
  diff: "diff",
  patch: "diff"
};

export function resolveCodeLanguageIconKey(language: string): string {
  const normalized = String(language ?? "").trim().toLowerCase();
  return ALIASES[normalized] ?? "code";
}

export function codeLanguageIconSvg(language: string, size = 14): string {
  const key = resolveCodeLanguageIconKey(language);
  const def = ICONS[key] ?? ICONS.code;
  return `<svg class="code-block-lang-icon" data-lang-icon="${key}" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${def.markup}</svg>`;
}
