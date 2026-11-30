import type { Page } from "@playwright/test";

const insetSurfaces = [
  ".shell-chat",
  ".shell-history",
  ".shell-start-files",
  ".shell-export-result",
  ".shell-check-file > .panel",
  ".core-outliner",
  ".steer-identity",
  ".core-launch-card",
  ".shell-inspector [data-slot=tabs-panel]",
  "[data-body-card] > .core-section",
  "[data-workshop-choice-card]",
  "[data-story-sample]",
  "[data-slot=popover-content]",
  "[data-slot=menu-content]",
  "[data-slot=select-content]",
].join(",");

const menus = "[role=menu], [role=listbox], .shell-palette, .viewport-camera-menu";

export function measureLayout(page: Page) {
  return page.evaluate(
    ({ insetSurfaces, menus }) => {
      const started = performance.now();
      const failures: string[] = [];
      const visible = (element: Element) =>
        !element.closest("[hidden]") &&
        element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        element.getClientRects().length > 0;
      const label = (element: Element) =>
        element.getAttribute("aria-label") ||
        (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 70) ||
        element.getAttribute("data-slot") ||
        element.tagName;
      const range = document.createRange();
      const content = (element: Element): DOMRect[] =>
        [...element.childNodes].flatMap((child) => {
          if (child instanceof Element) {
            if (
              !visible(child) ||
              child.matches("[data-workshop-sr-only], [data-workshop-action-error]") ||
              getComputedStyle(child).position === "absolute"
            )
              return [];
            return [child.getBoundingClientRect()];
          }
          if (child.nodeType !== Node.TEXT_NODE || !child.textContent?.trim()) return [];
          range.selectNode(child);
          return [...range.getClientRects()];
        });

      let buttons = 0;
      for (const button of document.querySelectorAll(
        "button:not([role=switch], [role=checkbox]), [role=button]",
      )) {
        if (!visible(button) || button.matches("[data-slot=tree-indicator]")) continue;
        const active = button.querySelector(
          "[data-workshop-action-busy], [data-workshop-action-idle]:not([data-busy])",
        );
        const boxes = (active ? [active.getBoundingClientRect()] : content(button)).filter(
          ({ width, height }) => width && height,
        );
        if (!boxes.length) continue;
        buttons++;
        const face = button.getBoundingClientRect();
        const left = Math.min(...boxes.map((box) => box.left));
        const right = Math.max(...boxes.map((box) => box.right));
        const top = Math.min(...boxes.map((box) => box.top));
        const bottom = Math.max(...boxes.map((box) => box.bottom));
        const x = Math.abs((left + right - face.left - face.right) / 2);
        const y = Math.abs((top + bottom - face.top - face.bottom) / 2);
        if (
          left < face.left - 1 ||
          right > face.right + 1 ||
          top < face.top - 1 ||
          bottom > face.bottom + 1
        )
          failures.push(
            `Fit ${label(button)} inside its face (${(right - left).toFixed(1)} × ${(bottom - top).toFixed(1)} in ${face.width.toFixed(1)} × ${face.height.toFixed(1)} px)`,
          );
        if (x > 1 || y > 1)
          failures.push(`Center ${label(button)} (x ${x.toFixed(2)}, y ${y.toFixed(2)} px)`);
      }

      let panels = 0;
      for (const panel of document.querySelectorAll<HTMLElement>(insetSurfaces)) {
        if (!visible(panel)) continue;
        panels++;
        const style = getComputedStyle(panel);
        const minimum = parseFloat(style.getPropertyValue("--panel-padding"));
        const frame = panel.getBoundingClientRect();
        const x = frame.left + panel.clientLeft - panel.scrollLeft;
        const y = frame.top + panel.clientTop - panel.scrollTop;
        const endX = x + panel.clientWidth;
        const endY = y + panel.scrollHeight;
        if (!Number.isFinite(minimum) || minimum <= 0) {
          failures.push(`Set panel padding token for ${panel.className || label(panel)}`);
          continue;
        }
        for (const box of content(panel)) {
          const inset = Math.min(box.left - x, box.top - y, endX - box.right, endY - box.bottom);
          if (inset < minimum - 0.75) {
            failures.push(
              `Inset ${panel.className || label(panel)} (${inset.toFixed(2)} of ${minimum} px)`,
            );
            break;
          }
        }
      }

      const controls = document.querySelectorAll("button, [role=button], [role=combobox], summary");
      for (const control of controls) {
        if (!visible(control) || control.closest(menus)) continue;
        const affordances = [...control.querySelectorAll("[data-workshop-affordance], kbd")].filter(
          (element) => element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
        );
        if (affordances.length > 1) failures.push(`Use one affordance on ${label(control)}`);
      }
      for (const key of document.querySelectorAll("kbd")) {
        if (visible(key) && !key.closest(menus))
          failures.push(`Show ${label(key)} in a menu or tooltip`);
      }
      return { failures, buttons, panels, milliseconds: performance.now() - started };
    },
    { insetSurfaces, menus },
  );
}
