import type { Page } from "@playwright/test";

export const tab = (page: Page, name: string) =>
  page.getByRole("tab", { name, exact: true }).last().click();
export const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();

export async function choose(page: Page, name: string, label: string | RegExp) {
  await page.getByRole("combobox", { name, exact: true }).click();
  await page.getByRole("option", { name: label, exact: typeof label === "string" }).click();
}

export async function section(page: Page, title: string) {
  const details = page
    .locator("details")
    .filter({ has: page.locator("summary").getByText(title, { exact: true }) });
  if (await details.count()) {
    if ((await details.first().getAttribute("open")) === null)
      await details.first().locator(":scope > summary").click();
  } else {
    const trigger = page.getByRole("button", { name: title, exact: true }).first();
    if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
  }
}

export async function openExample(page: Page, starter: string | RegExp) {
  if (!(await page.getByRole("heading", { name: "Start a character" }).isVisible()))
    await tab(page, "Start");
  await choose(page, "Example forms", starter);
  await press(page, "Open example form");
}

export async function createCreature(page: Page, seed: number) {
  if (!(await page.getByRole("heading", { name: "Start a character" }).isVisible()))
    await tab(page, "Start");
  await press(page, "Choose Creature");
  await page.locator('input[aria-label="Starting seed"]').fill(String(seed));
  await press(page, "Create creature");
}

export async function selectPart(page: Page, id: string) {
  await page
    .locator(`#outliner [data-part="${id}"]`)
    .getByRole("button", { name: /^Select / })
    .click();
}

export async function setShading(page: Page, name: string) {
  await press(page, "Shading");
  await press(page, name);
}

export async function camera(page: Page, name: string) {
  await press(page, "Camera angles");
  await press(page, `${name} camera`);
  await page.locator('[data-workshop-motion="camera-crossfade"]').waitFor({ state: "hidden" });
}

export function undo(page: Page) {
  return page.keyboard.press("Control+z");
}

export function redo(page: Page) {
  return page.keyboard.press("Control+Shift+z");
}

export async function createHuman(page: Page, seed: number) {
  if (!(await page.getByRole("heading", { name: "Start a character" }).isVisible()))
    await tab(page, "Start");
  await press(page, "Choose Human");
  await page.locator('input[aria-label="Starting seed"]').fill(String(seed));
  await press(page, "Create human");
  await page.locator('[data-stage="draft"]').waitFor();
}

export async function filesMenu(page: Page) {
  const trigger = page.getByRole("button", { name: "Character and file actions", exact: true });
  if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
}
