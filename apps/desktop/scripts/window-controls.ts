import type { Page } from "@playwright/test";

export function countControls(page: Page) {
  return page.evaluate(() => {
    const selector =
      "button,input,select,textarea,[role=tab],[role=button],[role=switch],[role=slider],[role=combobox],[role=menuitem],[role=checkbox],[role=radio],[data-slot=tree-label],a[href],summary";
    const visible = [...document.querySelectorAll<HTMLElement>(selector)].filter((element) => {
      const bounds = element.getBoundingClientRect();
      if (bounds.width < 2 || bounds.height < 2) return false;
      if (
        !element.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
          contentVisibilityAuto: true,
        })
      )
        return false;
      const x = bounds.x + bounds.width / 2;
      const y = bounds.y + bounds.height / 2;
      const hit = document.elementFromPoint(x, y);
      return (
        !!hit &&
        (element.contains(hit) ||
          hit.contains(element) ||
          !!element.closest("label")?.contains(hit))
      );
    });
    const frame = visible.filter(
      (element) =>
        !element.closest("[data-panel-interior], [data-workshop-toasts], .creature-handle"),
    );
    return {
      total: visible.length,
      frame: frame.length,
      controls: frame.map((element) =>
        (element.getAttribute("aria-label") ?? element.textContent ?? "").trim(),
      ),
    };
  });
}
