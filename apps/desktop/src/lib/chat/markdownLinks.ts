export function normalizeExternalHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function externalHttpUrlFromClick(event: MouseEvent): string | null {
  // Modified clicks (Cmd/Ctrl+click, Shift+click) are still the same intent:
  // open the link. Inside the WebView the browser's own "open in new tab"
  // fallback has nowhere to go, so every primary-button click goes through
  // the external opener instead of falling through to a dead default action.
  if (event.defaultPrevented || event.button !== 0) return null;
  const target = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
  const url = target ? normalizeExternalHttpUrl(target.href) : null;
  if (url) event.preventDefault();
  return url;
}

/** External HTTP(S) URL of the anchor under an arbitrary event target (context menus). */
export function externalHttpUrlFromTarget(target: EventTarget | null): string | null {
  const anchor = target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;
  return anchor ? normalizeExternalHttpUrl(anchor.href) : null;
}
