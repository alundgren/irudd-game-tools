export function themeColor(token: `--${string}`, element: Element = document.documentElement) {
  return getComputedStyle(element).getPropertyValue(token).trim();
}
