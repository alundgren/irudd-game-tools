import type { ViewportArea } from "./viewport.js";

export function observeViewportArea(
  host: HTMLElement,
  update: (area: ViewportArea) => void,
  jointRow = false,
) {
  const viewport = host.closest(".shell-viewport");
  if (!viewport) return;
  const workspace = viewport.parentElement;
  const group = [
    viewport.querySelector(".shell-hud"),
    viewport.querySelector(".shell-outliner"),
    viewport.querySelector(".shell-deck"),
    workspace?.querySelector(".shell-inspector"),
  ];
  let previous: ViewportArea | undefined;
  function measure() {
    const rect = host.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const area = { left: 0, top: 0, right: rect.width, bottom: rect.height };
    for (const [index, panel] of group.entries()) {
      const box = panel?.getBoundingClientRect();
      if (!box?.width || !box.height || box.right <= rect.left || box.left >= rect.right) continue;
      if (index === 0) area.top = Math.max(area.top, box.bottom - rect.top + (jointRow ? 56 : 0));
      if (index === 1) area.left = Math.max(area.left, box.right - rect.left);
      if (index === 2) area.bottom = Math.min(area.bottom, box.top - rect.top);
      if (index === 3) area.right = Math.min(area.right, box.left - rect.left);
    }
    if (area.right - area.left < 100) {
      area.left = 0;
      area.right = rect.width;
    }
    if (area.bottom - area.top < 100) {
      area.top = 0;
      area.bottom = rect.height;
    }
    if (
      previous &&
      area.left === previous.left &&
      area.right === previous.right &&
      area.top === previous.top &&
      area.bottom === previous.bottom
    )
      return;
    previous = area;
    update(area);
  }
  const observer = new ResizeObserver(measure);
  observer.observe(host);
  for (const panel of group) if (panel) observer.observe(panel);
  measure();
  return () => observer.disconnect();
}
