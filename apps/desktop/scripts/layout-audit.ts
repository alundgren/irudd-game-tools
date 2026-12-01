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

const menus = "[role=menu], [role=listbox], .shell-palette";
const rows = [
  "[data-workshop-disclosure-chevron]",
  "[data-slot=tree-label]",
  "[role=menuitem]",
  "[role=menuitemradio]",
  "[role=menuitemcheckbox]",
  "[role=option]",
].join(",");

export function measureLayout(page: Page) {
  return page.evaluate(
    ({ insetSurfaces, menus, rows }) => {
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
      for (const button of document.querySelectorAll("button:not([role]), [role=button]")) {
        if (!visible(button) || button.matches(rows + ", [data-slot=tree-indicator]")) continue;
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

      let startRows = 0;
      for (const row of document.querySelectorAll(rows)) {
        if (!visible(row)) continue;
        const boxes = content(row).filter(({ width }) => width > 0);
        if (!boxes.length) continue;
        startRows++;
        const style = getComputedStyle(row);
        const frame = row.getBoundingClientRect();
        const rtl = style.direction === "rtl";
        const start = rtl ? frame.right : frame.left;
        const end = rtl ? frame.left : frame.right;
        const inset = (edge: "Start" | "End") =>
          parseFloat(style[`borderInline${edge}Width`]) + parseFloat(style[`paddingInline${edge}`]);
        const first = rtl
          ? Math.max(...boxes.map(({ right }) => right))
          : Math.min(...boxes.map(({ left }) => left));
        const startOffset = rtl ? start - first : first - start;
        const startAligned = ["start", rtl ? "right" : "left"].includes(style.textAlign);
        if (!startAligned || Math.abs(startOffset - inset("Start")) > 1)
          failures.push(`Align ${label(row)} at the start of its row`);
        const shortcut = row.querySelector("kbd");
        if (shortcut && visible(shortcut) && row.closest("[role=menu]")) {
          const key = shortcut.getBoundingClientRect();
          const endOffset = rtl ? key.left - end : end - key.right;
          if (Math.abs(endOffset - inset("End")) > 1)
            failures.push(`Align the shortcut at the end of ${label(row)}`);
        }
      }

      const chat = document.querySelector(".shell-chat:not([hidden])");
      if (chat && visible(chat)) {
        const frame = chat.getBoundingClientRect();
        for (const overlay of document.querySelectorAll(
          ".viewport-part-chip[data-positioned], .shell-outliner, .shell-hud, .shell-deck",
        )) {
          if (!visible(overlay)) continue;
          const box = overlay.getBoundingClientRect();
          if (
            Math.min(frame.right, box.right) - Math.max(frame.left, box.left) > 1 &&
            Math.min(frame.bottom, box.bottom) - Math.max(frame.top, box.top) > 1
          )
            failures.push(`Keep chat clear of ${overlay.className}`);
        }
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
      return { failures, buttons, panels, startRows, milliseconds: performance.now() - started };
    },
    { insetSurfaces, menus, rows },
  );
}
