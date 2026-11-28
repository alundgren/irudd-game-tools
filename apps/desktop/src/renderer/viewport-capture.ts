import type { SessionImageDetails } from "@irudd/workshop/wire";
import type { ViewportCaptureResult } from "../shared/api.js";

export type ViewportFrame = SessionImageDetails & { bytes: Uint8Array };
export type SessionViewportFrame = ViewportFrame & {
  draftParts?: readonly string[];
  cameraPreset?: string;
};

const blockingOverlays =
  'dialog[open], [aria-modal="true"], [role="menu"], .shell-backdrop, .shell-history, .shell-menu';

export function visibleViewportElement(element: Element | null | undefined) {
  return element?.checkVisibility({ visibilityProperty: true }) ?? false;
}

function viewportObstructed(viewport: HTMLElement) {
  const bounds = viewport.getBoundingClientRect();
  return Array.from(document.querySelectorAll(blockingOverlays)).some((element) => {
    if (!visibleViewportElement(element)) return false;
    const other = element.getBoundingClientRect();
    return (
      other.left < bounds.right &&
      other.right > bounds.left &&
      other.top < bounds.bottom &&
      other.bottom > bounds.top
    );
  });
}

export function watchViewportObstructions(viewport: HTMLElement) {
  let covered = false;
  const check = () => (covered ||= viewportObstructed(viewport));
  const observer = new MutationObserver(check);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      "open",
      "hidden",
      "aria-modal",
      "data-open",
      "data-closed",
      "data-state",
      "class",
    ],
  });
  document.addEventListener("toggle", check, true);
  return {
    check,
    close() {
      observer.disconnect();
      document.removeEventListener("toggle", check, true);
    },
  };
}

export async function captureViewportFrame(
  signal: AbortSignal,
  scene: () => Promise<Uint8Array>,
  compose: () => Promise<ViewportCaptureResult>,
  obstructed: () => boolean,
  sceneOnly = false,
): Promise<ViewportFrame> {
  async function fallback(reason: string): Promise<ViewportFrame> {
    signal.throwIfAborted();
    const bytes = await scene();
    signal.throwIfAborted();
    return { bytes, overlays: "scene-only", reason };
  }
  signal.throwIfAborted();
  if (sceneOnly) return fallback("scene requested");
  if (obstructed()) return fallback("dialog open");
  let composed = await compose();
  signal.throwIfAborted();
  if (composed === "resize" && !obstructed()) composed = await compose();
  signal.throwIfAborted();
  if (obstructed()) return fallback("dialog open");
  if (composed instanceof Uint8Array) return { bytes: composed, overlays: "included" };
  return fallback(
    composed === null
      ? "window not composited"
      : composed === "resize"
        ? "window resizing"
        : composed,
  );
}
