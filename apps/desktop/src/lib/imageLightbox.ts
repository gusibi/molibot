/**
 * Full-bleed image viewer with zoom, pan and left/right navigation.
 *
 * One viewer for every surface that shows images: chat attachments and images
 * inside rendered Markdown both open it, so navigation, zoom, keyboard handling
 * and dismissal cannot drift apart (pitfall #7).
 *
 * Built imperatively and attached to `document.body` rather than mounted as a
 * component, because it must escape the transcript's `overflow` and any panel's
 * stacking context — the two places a component rendered in-flow would be
 * clipped or trapped.
 */

import { reiconSvg, type RawReiconName } from "./reiconSvg";

export interface LightboxItem {
  src: string;
  alt?: string;
  /** Offered as a download from the viewer when present. */
  onDownload?: () => void;
}

export interface LightboxCopy {
  closeImage?: string;
  prevImage?: string;
  nextImage?: string;
  download?: string;
  /** `{index}` / `{total}` template for the position readout. */
  imageCounter?: string;
  mediaViewerZoomIn?: string;
  mediaViewerZoomOut?: string;
  mediaViewerFit?: string;
  mediaViewerActualSize?: string;
}

const OVERLAY_CLASS = "image-lightbox";
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;

function icon(name: RawReiconName, size: number): string {
  return reiconSvg(name, size);
}

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

/** Closes any open viewer. Safe to call when none is open. */
export function closeImageLightbox(): void {
  document.querySelector(`.${OVERLAY_CLASS}`)?.dispatchEvent(new CustomEvent("molibot:lightbox-dismiss"));
}

export function openImageLightbox(items: LightboxItem[], startIndex: number, copy: LightboxCopy = {}): void {
  const gallery = items.filter((item) => item.src);
  if (gallery.length === 0) return;
  closeImageLightbox();

  let index = Math.min(Math.max(startIndex, 0), gallery.length - 1);
  /** 0 means "fit to the viewport"; any positive value is an explicit zoom factor. */
  let zoom = 0;
  let offsetX = 0;
  let offsetY = 0;
  let panning = false;
  let suppressNextBackdropClick = false;
  let panOrigin = { x: 0, y: 0, offsetX: 0, offsetY: 0, moved: false };

  const overlay = document.createElement("div");
  overlay.className = OVERLAY_CLASS;
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", copy.closeImage || "Image");

  const stage = document.createElement("div");
  stage.className = "image-lightbox-stage";

  const image = document.createElement("img");
  image.draggable = false;
  stage.appendChild(image);

  const close = document.createElement("button");
  close.type = "button";
  close.className = "image-lightbox-close";
  close.setAttribute("aria-label", copy.closeImage || "Close");
  close.innerHTML = icon("close-circle", 16);

  const prev = document.createElement("button");
  prev.type = "button";
  prev.className = "image-lightbox-nav is-prev";
  prev.setAttribute("aria-label", copy.prevImage || "Previous");
  prev.innerHTML = icon("caret-left", 20);

  const next = document.createElement("button");
  next.type = "button";
  next.className = "image-lightbox-nav is-next";
  next.setAttribute("aria-label", copy.nextImage || "Next");
  next.innerHTML = icon("caret-right", 20);

  const bar = document.createElement("div");
  bar.className = "image-lightbox-bar";
  const counter = document.createElement("span");
  counter.className = "image-lightbox-counter";

  const zoomOut = document.createElement("button");
  zoomOut.type = "button";
  zoomOut.className = "image-lightbox-action";
  zoomOut.setAttribute("aria-label", copy.mediaViewerZoomOut || "Zoom out");
  zoomOut.title = copy.mediaViewerZoomOut || "Zoom out";
  zoomOut.innerHTML = icon("zoom-out", 15);

  const zoomReadout = document.createElement("span");
  zoomReadout.className = "image-lightbox-zoom-readout";

  const zoomIn = document.createElement("button");
  zoomIn.type = "button";
  zoomIn.className = "image-lightbox-action";
  zoomIn.setAttribute("aria-label", copy.mediaViewerZoomIn || "Zoom in");
  zoomIn.title = copy.mediaViewerZoomIn || "Zoom in";
  zoomIn.innerHTML = icon("zoom-in", 15);

  const fitBtn = document.createElement("button");
  fitBtn.type = "button";
  fitBtn.className = "image-lightbox-action";
  fitBtn.setAttribute("aria-label", copy.mediaViewerFit || "Fit");
  fitBtn.title = copy.mediaViewerFit || "Fit";
  fitBtn.innerHTML = icon("compress", 15);

  const actualBtn = document.createElement("button");
  actualBtn.type = "button";
  actualBtn.className = "image-lightbox-action is-text";
  actualBtn.setAttribute("aria-label", copy.mediaViewerActualSize || "Actual size");
  actualBtn.title = copy.mediaViewerActualSize || "Actual size";
  actualBtn.textContent = "1:1";

  const download = document.createElement("button");
  download.type = "button";
  download.className = "image-lightbox-download";
  download.setAttribute("aria-label", copy.download || "Download");
  download.title = copy.download || "Download";
  download.innerHTML = icon("download", 16);

  bar.append(counter, zoomOut, zoomReadout, zoomIn, fitBtn, actualBtn, download);

  // A single image is not a gallery: the arrows and the "1 / 1" readout would
  // be controls that do nothing, which is worse than no controls.
  const multiple = gallery.length > 1;
  prev.hidden = !multiple;
  next.hidden = !multiple;
  counter.hidden = !multiple;

  function getFitScale(): number {
    const natW = image.naturalWidth;
    const natH = image.naturalHeight;
    const stageW = stage.clientWidth;
    const stageH = stage.clientHeight;
    if (!natW || !natH || !stageW || !stageH) return 1;
    return Math.min(stageW / natW, stageH / natH, 1);
  }

  function topAlignedOffsetY(scale: number): number {
    const natH = image.naturalHeight;
    const stageH = stage.clientHeight;
    if (!natH || !stageH) return 0;
    const overflowY = (natH * scale - stageH) / 2;
    return overflowY > 0 ? Math.max(0, overflowY - 24) : 0;
  }

  function applyTransform(): void {
    const fitted = zoom === 0;
    image.classList.toggle("is-fitted", fitted);
    stage.classList.toggle("is-zoomed", !fitted);
    stage.classList.toggle("is-panning", panning);
    if (fitted) {
      image.style.transform = "";
      zoomReadout.textContent = copy.mediaViewerFit || "Fit";
    } else {
      image.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${zoom})`;
      zoomReadout.textContent = `${Math.round(zoom * 100)}%`;
    }
    fitBtn.classList.toggle("is-active", fitted);
    actualBtn.classList.toggle("is-active", !fitted && Math.abs(zoom - 1) < 0.01);
  }

  function fit(): void {
    zoom = 0;
    offsetX = 0;
    offsetY = 0;
    applyTransform();
  }

  function actualSize(): void {
    zoom = 1;
    offsetX = 0;
    offsetY = topAlignedOffsetY(1);
    applyTransform();
  }

  function zoomTo(targetZoom: number, anchor?: { clientX: number; clientY: number }): void {
    const prevScale = zoom === 0 ? getFitScale() : zoom;
    const nextZoom = clampZoom(targetZoom);
    if (anchor && prevScale > 0) {
      const rect = stage.getBoundingClientRect();
      const cx = anchor.clientX - (rect.left + rect.width / 2);
      const cy = anchor.clientY - (rect.top + rect.height / 2);
      const ratio = nextZoom / prevScale;
      offsetX = cx - (cx - offsetX) * ratio;
      offsetY = cy - (cy - offsetY) * ratio;
    } else if (zoom === 0) {
      offsetX = 0;
      offsetY = topAlignedOffsetY(nextZoom);
    }
    zoom = nextZoom;
    applyTransform();
  }

  function stepZoom(direction: 1 | -1): void {
    if (zoom === 0) {
      const fitScale = getFitScale();
      if (direction > 0 && fitScale < 0.5 && image.naturalWidth > 0 && stage.clientWidth > 0) {
        // Long vertical images shrink to a thin strip in fit mode; jump straight
        // to a readable width on the first zoom-in instead of tiny increments.
        const fitWidthScale = Math.min(1, (stage.clientWidth * 0.88) / image.naturalWidth);
        zoomTo(Math.max(fitScale * 2, fitWidthScale));
        return;
      }
      zoomTo(fitScale * (direction > 0 ? 1.25 : 1 / 1.25));
      return;
    }
    zoomTo(zoom * (direction > 0 ? 1.25 : 1 / 1.25));
  }

  function render(): void {
    const item = gallery[index];
    zoom = 0;
    offsetX = 0;
    offsetY = 0;
    image.src = item.src;
    image.alt = item.alt ?? "";
    counter.textContent = (copy.imageCounter || "{index} / {total}")
      .replace("{index}", String(index + 1))
      .replace("{total}", String(gallery.length));
    download.hidden = !item.onDownload;
    applyTransform();
  }

  // Wraps around: at the last image the next arrow returns to the first, which
  // is what a viewer with a visible position readout leads people to expect.
  function step(delta: number): void {
    if (!multiple) return;
    index = (index + delta + gallery.length) % gallery.length;
    render();
  }

  function dismiss(): void {
    document.removeEventListener("keydown", onKeydown, true);
    overlay.remove();
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      step(event.key === "ArrowLeft" ? -1 : 1);
      return;
    }
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      event.stopPropagation();
      stepZoom(1);
      return;
    }
    if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      event.stopPropagation();
      stepZoom(-1);
      return;
    }
    if (event.key === "0") {
      event.preventDefault();
      event.stopPropagation();
      fit();
      return;
    }
    if (event.key === "1") {
      event.preventDefault();
      event.stopPropagation();
      actualSize();
    }
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    const base = zoom === 0 ? getFitScale() : zoom;
    const factor = Math.exp(-event.deltaY / 260);
    zoomTo(base * factor, { clientX: event.clientX, clientY: event.clientY });
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || zoom === 0) return;
    event.preventDefault();
    panning = true;
    panOrigin = { x: event.clientX, y: event.clientY, offsetX, offsetY, moved: false };
    stage.setPointerCapture?.(event.pointerId);
    applyTransform();
  }

  function onPointerMove(event: PointerEvent): void {
    if (!panning) return;
    const dx = event.clientX - panOrigin.x;
    const dy = event.clientY - panOrigin.y;
    if (!panOrigin.moved && Math.hypot(dx, dy) > 4) {
      panOrigin.moved = true;
    }
    offsetX = panOrigin.offsetX + dx;
    offsetY = panOrigin.offsetY + dy;
    applyTransform();
  }

  function onPointerUp(event: PointerEvent): void {
    if (!panning) return;
    panning = false;
    if (panOrigin.moved) {
      suppressNextBackdropClick = true;
    }
    stage.releasePointerCapture?.(event.pointerId);
    applyTransform();
  }

  function onDoubleClick(event: MouseEvent): void {
    event.stopPropagation();
    if (zoom === 0) {
      const fitScale = getFitScale();
      const fitWidthScale = image.naturalWidth > 0 && stage.clientWidth > 0
        ? Math.min(1, (stage.clientWidth * 0.88) / image.naturalWidth)
        : 1;
      const target = fitScale < 0.5 ? Math.max(fitScale * 2, fitWidthScale) : Math.max(1, fitScale * 2);
      zoomTo(target, { clientX: event.clientX, clientY: event.clientY });
    } else {
      fit();
    }
  }

  prev.addEventListener("click", (event) => { event.stopPropagation(); step(-1); });
  next.addEventListener("click", (event) => { event.stopPropagation(); step(1); });
  close.addEventListener("click", (event) => { event.stopPropagation(); dismiss(); });
  zoomOut.addEventListener("click", (event) => { event.stopPropagation(); stepZoom(-1); });
  zoomIn.addEventListener("click", (event) => { event.stopPropagation(); stepZoom(1); });
  fitBtn.addEventListener("click", (event) => { event.stopPropagation(); fit(); });
  actualBtn.addEventListener("click", (event) => { event.stopPropagation(); actualSize(); });
  download.addEventListener("click", (event) => {
    event.stopPropagation();
    gallery[index].onDownload?.();
  });

  // The image itself is what the reader opened the viewer to look at, so a
  // click on it must not close; only the backdrop dismisses.
  image.addEventListener("click", (event) => event.stopPropagation());
  image.addEventListener("dblclick", onDoubleClick);
  stage.addEventListener("pointerdown", onPointerDown);
  stage.addEventListener("pointermove", onPointerMove);
  stage.addEventListener("pointerup", onPointerUp);
  stage.addEventListener("pointercancel", onPointerUp);
  bar.addEventListener("click", (event) => event.stopPropagation());
  overlay.addEventListener("wheel", onWheel, { passive: false });
  overlay.addEventListener("click", () => {
    if (suppressNextBackdropClick) {
      suppressNextBackdropClick = false;
      return;
    }
    dismiss();
  });
  overlay.addEventListener("molibot:lightbox-dismiss", dismiss);
  document.addEventListener("keydown", onKeydown, true);

  overlay.append(stage, prev, next, close, bar);
  render();
  document.body.appendChild(overlay);
  close.focus();
}
