/**
 * Directory names the Project file tree hides by default: VCS metadata,
 * dependency trees and build/tool caches common across ecosystems. Projects can
 * override this list in Project settings; an explicit empty list hides none.
 */
export const DEFAULT_HIDDEN_DIRECTORIES = [
  ".git", ".hg", ".svn",
  "node_modules", ".pnpm-store", ".yarn",
  ".svelte-kit", ".next", ".nuxt", ".turbo", ".parcel-cache", ".vite",
  "__pycache__", ".venv", ".mypy_cache", ".pytest_cache", ".ruff_cache",
  ".gradle", ".idea", "DerivedData", "Pods",
  ".cache", ".terraform"
] as const;

/**
 * Normalizes a configured hidden-directory list: trims each entry, tolerates a
 * trailing slash (people copy directory paths from Finder), keeps single-segment
 * names only (the tree matches by entry name at any depth), drops empties and
 * de-duplicates while preserving order. Returns a fresh array; `[]` is a valid
 * explicit "hide nothing" value, so callers distinguish it from `undefined`.
 */
export function sanitizeHiddenDirectories(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== "string") continue;
    const name = raw.trim().replace(/\\+$/, "/").replace(/\/+$/, "");
    if (!name || name === "." || name === ".." || /[\\/]/.test(name)) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}
