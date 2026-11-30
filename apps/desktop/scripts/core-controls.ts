import { CharacterDocument, decodeWith } from "@irudd/document";
import assert from "node:assert/strict";
import type { Page } from "@playwright/test";
import { callEditor } from "./editor-session.js";

export const tab = (page: Page, name: string) =>
  page.getByRole("tab", { name, exact: true }).last().click();
export const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();

export async function pinInspectorWidth(page: Page) {
  const workspace = page.locator(".shell-workspace");
  const grip = page.getByRole("separator", { name: "Inspector width" });
  if (!(await grip.isVisible())) await page.locator("#viewport").press("i");
  if ((await grip.getAttribute("aria-valuenow")) === "448") return;
  const bounds = await grip.boundingBox();
  const stage = await workspace.boundingBox();
  assert.ok(bounds && stage);
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(bounds.x + bounds.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width - 448, y);
  await page.mouse.up();
  await page.locator('.shell-workspace[data-inspector-width="448"]').waitFor();
}

export async function choose(page: Page, name: string, label: string | RegExp) {
  if (name === "Export preset" || name === "Shuffle scope and strength") {
    await page.getByRole("button", { name, exact: true }).click();
    await page
      .getByRole(name === "Export preset" ? "menuitem" : "menuitemradio", {
        name: label,
        exact: typeof label === "string",
      })
      .click();
    return;
  }
  await page.getByRole("combobox", { name, exact: true }).click();
  const option =
    name === "Creature family" && typeof label === "string"
      ? label.toLowerCase() === "glider"
        ? "Glider (winged)"
        : label.charAt(0).toUpperCase() + label.slice(1)
      : label;
  await page.getByRole("option", { name: option, exact: typeof option === "string" }).click();
}

export async function section(page: Page, title: string) {
  const inspector = page.locator(".shell-inspector");
  if (
    (await inspector.count()) &&
    !(await inspector.isVisible()) &&
    !(await page.locator('.workshop-shell[data-stage="start"]').count())
  )
    await page.locator("#viewport").press("i");
  const summary = page
    .locator("summary")
    .and(page.getByText(title, { exact: true }))
    .first();
  if (await summary.count()) {
    if ((await summary.locator("..").getAttribute("open")) === null) await summary.click();
  } else {
    const trigger = page.getByRole("button", { name: title, exact: true }).first();
    if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
  }
}

export async function openExample(page: Page, starter: string | RegExp) {
  const closeChat = page.getByRole("button", { name: "Close chat", exact: true });
  if (await closeChat.isVisible()) await closeChat.click();
  if (!(await page.getByRole("heading", { name: "What are you making?" }).isVisible()))
    await tab(page, "Start");
  await section(page, "Starters and studies");
  await choose(page, "Example forms", starter);
  await press(page, "Open example form");
  await waitForCreatedCharacter(page);
}

async function waitForCreatedCharacter(page: Page) {
  await page
    .locator('[data-stage="draft"] [data-current-character]:not([data-current-character=""])')
    .waitFor({ state: "attached" });
}

export async function createCreature(page: Page, seed: number, family?: string) {
  if (!(await page.getByRole("heading", { name: "What are you making?" }).isVisible()))
    await tab(page, "Start");
  const creature = page.getByRole("button", { name: "Choose Creature", pressed: false });
  if (await creature.count()) await creature.click();
  if (family) await choose(page, "Creature family", new RegExp(family, "i"));
  await page.locator('input[aria-label="Starting seed"]').fill(String(seed));
  await press(page, "Create creature");
  await waitForCreatedCharacter(page);
}

export async function selectPart(page: Page, id: string) {
  if (!(await page.locator("#outliner").isVisible())) await page.locator("#viewport").press("o");
  const item = partItem(page, id);
  const ancestors: string[] = [];
  if (!(await item.isVisible())) {
    const document = await currentDocument(page);
    const parts = new Map(document.parts.map((part) => [part.id, part]));
    const part = document.parts.find((entry) => entry.id === id);
    assert.ok(part, `No part ${id} in ${document.label}`);
    for (let parent = part.parent; parent; parent = parts.get(parent)?.parent ?? null)
      ancestors.unshift(parent);
  }
  for (const id of ancestors) {
    const branch = partItem(page, id);
    if ((await branch.getAttribute("aria-expanded")) === "false") await branch.press("ArrowRight");
  }
  await item.locator(":scope > [data-slot=tree-label] > .core-tree-name").click();
}

export const partsTree = (page: Page) => page.locator('#outliner [role="tree"]');
export const partItems = (page: Page) =>
  partsTree(page).getByRole("treeitem", { includeHidden: true });
export const selectedPartItem = (page: Page) =>
  partsTree(page).locator('[role="treeitem"][aria-selected="true"]');
export const partItem = (page: Page, id: string) =>
  partItems(page).and(page.locator(`[data-part-id=${JSON.stringify(id)}]`));

export async function currentCharacter(page: Page) {
  return (
    (await page.locator("[data-current-character]").getAttribute("data-current-character")) ?? ""
  );
}

export async function pickCharacter(page: Page, id: string) {
  await tab(page, "Start");
  await page
    .locator("[data-recent-character=" + JSON.stringify(id) + "]")
    .getByRole("button")
    .click();
  await page
    .locator(
      `.workshop-shell:not([data-stage="start"]) [data-current-character=${JSON.stringify(id)}]`,
    )
    .waitFor({ state: "attached" });
}

export async function characterChoices(page: Page) {
  return page.locator("[data-recent-character]").evaluateAll((options) =>
    options.map((option) => ({
      id: option.getAttribute("data-recent-character") ?? "",
      label: option.textContent?.trim() ?? "",
    })),
  );
}

async function currentDocument(page: Page) {
  const current = await callEditor(page, "current", {
    documentId: await currentCharacter(page),
  });
  const doc = decodeWith(CharacterDocument, Reflect.get(Object(current), "document"));
  assert.ok(doc.ok, JSON.stringify(doc));
  return doc.value;
}

export async function namedPart(page: Page, name: RegExp) {
  const document = await currentDocument(page);
  const part = document.parts.find(({ label }) => name.test(label));
  assert.ok(part, `${name} among ${document.parts.map(({ label }) => label).join(", ")}`);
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
  const shading = page.getByRole("radiogroup", { name: "Shading", exact: true });
  await shading.getByRole("radio", { name, exact: true }).click();
  await shading.getByRole("radio", { name, exact: true, checked: true }).waitFor();
}

export async function camera(page: Page, name: string) {
  await press(page, "Camera angles");
  await page.getByRole("menuitemradio", { name: `${name} camera`, exact: true }).click();
  await page.locator('[data-workshop-motion="camera-crossfade"]').waitFor({ state: "hidden" });
}

export function undo(page: Page) {
  return page.keyboard.press("Control+z");
}

export function redo(page: Page) {
  return page.keyboard.press("Control+Shift+z");
}

export async function createHuman(page: Page, seed: number) {
  if (!(await page.getByRole("heading", { name: "What are you making?" }).isVisible()))
    await tab(page, "Start");
  const human = page.getByRole("button", { name: "Choose Human", pressed: false });
  if (await human.count()) await human.click();
  await page.locator('input[aria-label="Starting seed"]').fill(String(seed));
  await press(page, "Create human");
  await waitForCreatedCharacter(page);
}

export const saveCharacter = (page: Page) => page.keyboard.press("Control+s");
export const openCharacter = (page: Page) => page.keyboard.press("Control+o");
