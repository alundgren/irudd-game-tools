import type { Page } from "@playwright/test";

export function countControls(page: Page, audit = false) {
  return page.evaluate((audit) => {
    const interactive =
      'button,input,select,a[href],summary,[role="slider"],[role="tab"],[role="treeitem"],[role="menuitem"],[role="switch"],[role="checkbox"],[role="radio"],[role="button"],[role="combobox"]';
    const composites = '[role="tablist"],[role="tree"],[role="toolbar"],#history';
    const controls = new Map<Element, string>();
    const targets: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>(`${interactive},[tabindex]`)) {
      if (!element.matches(interactive) && element.tabIndex < 0) continue;
      if (element.closest(':disabled,[disabled],[aria-disabled="true"],[inert]')) continue;
      if (!element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const bounds = element.getBoundingClientRect();
      const left = Math.max(0, bounds.left);
      const right = Math.min(innerWidth, bounds.right);
      const top = Math.max(0, bounds.top);
      const bottom = Math.min(innerHeight, bounds.bottom);
      if (right <= left || bottom <= top) continue;
      const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      if (!hit || !(element.contains(hit) || element.closest("label")?.contains(hit))) continue;
      if (audit && element.matches(interactive)) {
        const segments: string[] = [];
        for (let node: Element | null = element; node?.parentElement; node = node.parentElement)
          segments.unshift(
            `${node.localName}:nth-child(${[...node.parentElement.children].indexOf(node) + 1})`,
          );
        targets.push("html > " + segments.join(" > "));
      }
      const group =
        element.closest(composites) ??
        (element.matches(".creature-handle") ? element.closest("#viewport") : null) ??
        element;
      if (!controls.has(group))
        controls.set(
          group,
          (
            group.getAttribute("aria-label") ??
            group.getAttribute("title") ??
            (group === element ? element.textContent : group.getAttribute("role")) ??
            group.nodeName
          ).trim(),
        );
    }
    return {
      total: controls.size,
      controls: [...controls.values()],
      ...(audit ? { targets } : {}),
    };
  }, audit);
}
