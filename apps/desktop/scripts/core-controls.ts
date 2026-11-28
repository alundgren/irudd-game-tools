import { CharacterDocument, decodeWith } from "@irudd/document";
import assert from "node:assert/strict";
import type { Page } from "@playwright/test";
import { callEditor } from "./editor-session.js";

export const tab = (page: Page, name: string) =>
  page.getByRole("tab", { name, exact: true }).last().click();
export const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();

export async function choose(page: Page, name: string, label: string | RegExp) {
  if (name === "Pose or clip") await section(page, "Clips and playback");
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
  const closeChat = page.getByRole("button", { name: "Close chat", exact: true });
  if (await closeChat.isVisible()) await closeChat.click();
  if (!(await page.getByRole("heading", { name: "Start a character" }).isVisible()))
    await tab(page, "Start");
  await section(page, "Starters and studies");
  await choose(page, "Example forms", starter);
  await press(page, "Open example form");
}

export async function createCreature(page: Page, seed: number, family?: string) {
  if (!(await page.getByRole("heading", { name: "Start a character" }).isVisible()))
    await tab(page, "Start");
  await press(page, "Choose Creature");
  if (family) await choose(page, "Creature family", new RegExp(family, "i"));
  await page.locator('input[aria-label="Starting seed"]').fill(String(seed));
  await press(page, "Create creature");
}

export async function selectPart(page: Page, id: string) {
  const item = partItem(page, id);
  const ancestors = await item.evaluate((row) => {
    const ids: string[] = [];
    for (
      let parent = row.parentElement?.closest<HTMLElement>("[role=treeitem]");
      parent;
      parent = parent.parentElement?.closest<HTMLElement>("[role=treeitem]")
    ) {
      const id = parent.dataset["partId"];
      if (id) ids.unshift(id);
    }
    return ids;
  });
  for (const id of ancestors) {
    const branch = partItem(page, id);
    if ((await branch.getAttribute("aria-expanded")) === "false") await branch.press("ArrowRight");
  }
  await item.locator(":scope > [data-slot=tree-label] > .core-tree-name").click();
}

export const partsTree = (page: Page) => page.getByRole("tree", { name: "Parts", exact: true });
export const partItems = (page: Page) =>
  partsTree(page).getByRole("treeitem", { includeHidden: true });
export const selectedPartItem = (page: Page) =>
  partsTree(page).getByRole("treeitem", { selected: true });
export const partItem = (page: Page, id: string) =>
  partItems(page).and(page.locator(`[data-part-id=${JSON.stringify(id)}]`));
export const characterPicker = (page: Page) =>
  page.getByRole("combobox", { name: "Character", exact: true });

export async function currentCharacter(page: Page) {
  return (
    (await page.locator("[data-current-character]").getAttribute("data-current-character")) ?? ""
  );
}

export async function pickCharacter(page: Page, id: string) {
  await characterPicker(page).click();
  await page
    .getByRole("option")
    .and(page.locator(`[data-choice=${JSON.stringify(id)}]`))
    .click();
}

export async function characterChoices(page: Page) {
  await characterPicker(page).click();
  const choices = await page.getByRole("option").evaluateAll((options) =>
    options.map((option) => ({
      id: option.getAttribute("data-choice") ?? "",
      label: option.textContent?.trim() ?? "",
    })),
  );
  await page.keyboard.press("Escape");
  return choices;
}

export async function namedPart(page: Page, name: RegExp) {
  const current = await callEditor(page, "current", {
    documentId: await currentCharacter(page),
  });
  const doc = decodeWith(CharacterDocument, Reflect.get(Object(current), "document"));
  assert.ok(doc.ok, JSON.stringify(doc));
  const part = doc.value.parts.find(({ label }) => name.test(label));
  assert.ok(part, `${name} among ${doc.value.parts.map(({ label }) => label).join(", ")}`);
  return part.id;
}

export async function tint(page: Page, name: string, value: string) {
  const trigger = page.getByRole("button", { name: `Choose ${name.toLowerCase()}`, exact: true });
  await trigger.click();
  const hex = page.getByRole("textbox", { name: `${name} hex`, exact: true });
  await hex.fill(value);
  await hex.press("Enter");
  if (await hex.isVisible()) await trigger.click();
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
