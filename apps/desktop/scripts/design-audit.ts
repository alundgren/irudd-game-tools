import { expect, type Page } from "@playwright/test";
import { measureLayout } from "./layout-audit.js";

const surfaces = [
  ".shell-header",
  ".shell-stage-context",
  ".shell-tool-rail",
  ".shell-deck",
  ".shell-inspector",
  ".shell-chat",
  ".shell-console",
  ".shell-start-files",
  ".shell-palette",
  ".shell-menu",
  ".shell-confirm",
  ".core-launch-card",
  ".viewport-pin-note",
  ".story-sample",
  "[data-workshop-choice-card]",
  "[data-inspector-section]",
  "[data-workshop-draft-bar]",
  "[data-workshop-message-bar]",
  "[data-slot=toast]",
  "[data-slot=popover-content]",
  "[data-slot=select-content]",
  "[data-slot=menu-content]",
  "[data-slot=dialog-content]",
  "[data-slot=alert-dialog-content]",
].join(",");

export async function auditDesign(
  page: Page,
  context: string,
  hitTested?: readonly string[],
  layout = measureLayout(page),
) {
  const { failures, primary, buttons } = await page.evaluate(
    ({ surfaces, hitTested }) => {
      const failures: string[] = [];
      const visible = (element: Element) =>
        !element.closest("[inert], [aria-hidden=true]") &&
        element.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) &&
        element.getClientRects().length > 0;
      const description = (element: Element) =>
        element.getAttribute("aria-label") ??
        element.getAttribute("data-slot") ??
        (element.id || element.classList[0] || element.tagName);
      const path = (element: Element) => {
        const segments: string[] = [];
        for (let node: Element | null = element; node?.parentElement; node = node.parentElement)
          segments.unshift(
            `${node.localName}:nth-child(${[...node.parentElement.children].indexOf(node) + 1})`,
          );
        return "html > " + segments.join(" > ");
      };
      const story = hitTested === undefined;
      const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
      if (!canvas) throw new Error("A canvas is required to check neutral surfaces.");
      const colors = new Map<string, boolean>();
      function neutral(color: string) {
        const cached = colors.get(color);
        if (cached !== undefined) return cached;
        if (!canvas) throw new Error("Missing colour context.");
        canvas.clearRect(0, 0, 1, 1);
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        const [r = 0, g = 0, b = 0] = canvas.getImageData(0, 0, 1, 1).data;
        const neutral = Math.max(r, g, b) - Math.min(r, g, b) <= 1;
        colors.set(color, neutral);
        return neutral;
      }
      for (const surface of document.querySelectorAll(surfaces)) {
        if (!visible(surface)) continue;
        const style = getComputedStyle(surface);
        const background = style.backgroundImage.match(/(?:rgba?|color)\([^()]+\)/g) ?? [];
        const colored = [style.backgroundColor, ...background].filter((color) => !neutral(color));
        if (colored.length) failures.push(`${description(surface)} surface: ${colored.join(", ")}`);
        if (surface.matches("[data-workshop-choice-card]")) {
          const face = surface.getBoundingClientRect();
          const title = surface.querySelector("strong")?.getBoundingClientRect();
          const copy = surface.querySelector("small")?.getBoundingClientRect();
          if (
            !title ||
            !copy ||
            title.top < face.top ||
            title.bottom > copy.top ||
            copy.bottom > face.bottom
          )
            failures.push(
              `${description(surface)} title and description need separate lines inside the card`,
            );
        }
      }

      const text = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const theme = getComputedStyle(document.documentElement);
      const fonts = ["--font-ui", "--font-label", "--font-mono"].map((token) =>
        theme.getPropertyValue(token).split(",")[0]?.trim().replaceAll(/['"]/g, ""),
      );
      if (story) {
        while (text.nextNode()) {
          const node = text.currentNode;
          const element = node.parentElement;
          const value = node.textContent?.trim();
          if (!element || !value || !visible(element) || element.closest("[data-workshop-sr-only]"))
            continue;
          const style = getComputedStyle(element);
          const font = style.fontFamily.split(",")[0]?.trim().replaceAll(/['"]/g, "");
          const index = fonts.indexOf(font);
          const size = Number.parseFloat(style.fontSize);
          if (index >= 0 && size < (index === 0 ? 13 : 11))
            failures.push(`${description(element)} "${value}": ${size}px ${font}`);
        }
        for (const control of document.querySelectorAll<HTMLElement>(
          'button, input:not([type=hidden]), select, textarea, a[href], [role=option], [role=menuitem], [role=menuitemradio], [tabindex]:not([tabindex="-1"])',
        )) {
          if (!visible(control) || control.matches(":disabled")) continue;
          const surface = control.closest('[data-slot="slider-thumb"]') ?? control;
          const { width, height } = surface.getBoundingClientRect();
          if (width < 24 || height < 24)
            failures.push(
              `${description(control)} hit box: ${width.toFixed(1)} × ${height.toFixed(1)}`,
            );
        }
      }

      for (const control of document.querySelectorAll<HTMLElement>(
        ":is(button, input:not([type=hidden]), textarea, select, [role=option], [role=menuitem], [role=menuitemradio], [role=radio], [role=slider]):is(:disabled, [aria-disabled=true], [data-disabled])",
      )) {
        if (!visible(control) || control.closest("[data-pending]")) continue;
        const bounds = control.getBoundingClientRect();
        if (
          !story &&
          (bounds.bottom <= 0 ||
            bounds.top >= innerHeight ||
            bounds.right <= 0 ||
            bounds.left >= innerWidth)
        )
          continue;
        const fieldset = control.closest("fieldset:disabled");
        const reason = [control, fieldset].some((source) =>
          source
            ?.getAttribute("aria-describedby")
            ?.split(/\s+/)
            .some((id) => {
              const node = document.getElementById(id);
              return node?.textContent?.trim() && node.hasAttribute("data-workshop-reason");
            }),
        );
        const tooltip =
          control.title ||
          control.closest('[data-slot="slider-thumb"]')?.getAttribute("title") ||
          fieldset?.getAttribute("title");
        if (!reason || !tooltip)
          failures.push(`${description(control)} disabled reason and tooltip`);
      }

      const targets = hitTested
        ? hitTested.flatMap((selector) => {
            const control = document.querySelector(selector);
            return control ? [control] : [];
          })
        : [...document.querySelectorAll("button, [role=button]")].filter(visible);
      const buttons = targets.map((control) => {
        if (!story) {
          const surface = control.closest('[data-slot="slider-thumb"]') ?? control;
          const { width, height } = surface.getBoundingClientRect();
          if (width < 24 || height < 24)
            failures.push(
              `${description(control)} hit box: ${width.toFixed(1)} × ${height.toFixed(1)}`,
            );
        }
        if (!control.matches("button:not([role]), [role=button]"))
          return { path: path(control), label: description(control) };
        const copy = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
        let hasText = false;
        while (copy.nextNode()) {
          const parent = copy.currentNode.parentElement;
          if (
            parent &&
            visible(parent) &&
            !parent.closest("[data-workshop-sr-only], svg") &&
            /[\p{L}\p{N}]/u.test(copy.currentNode.textContent ?? "")
          )
            hasText = true;
        }
        if (
          !hasText &&
          !control.getAttribute("title")?.trim() &&
          !control
            .getAttribute("aria-describedby")
            ?.split(/\s+/)
            .some((id) => document.getElementById(id)?.matches("[role=tooltip]"))
        )
          failures.push(`${description(control)} icon tooltip`);
        return { path: path(control), label: description(control) };
      });
      const primary = [...document.querySelectorAll('[data-tone="primary"]')].filter(
        visible,
      ).length;
      return { failures, primary, buttons };
    },
    { surfaces, hitTested },
  );

  await Promise.all(
    buttons.map(async ({ path, label }) => {
      try {
        await expect(page.locator(path)).toHaveAccessibleName(/\S/, { timeout: 500 });
      } catch {
        failures.push(`${label} accessible name`);
      }
    }),
  );
  if (hitTested && primary > 1) console.warn(`WARN ${context}: ${primary} visible primary actions`);
  return [...failures, ...(await layout).failures].map((failure) => `${context}: ${failure}`);
}
