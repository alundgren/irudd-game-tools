import {
  currentCharacter,
  pickCharacter,
  camera,
  choose,
  createHuman,
  press,
  section,
  tab,
  tint,
} from "./core-controls.js";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { hardwareRenderer, changedPixels, viewportScreenshot } from "./display-check.js";
import { contactSheet } from "./contact-sheet.js";

export async function verifyCreatures(
  page: Page,
  directory: string,
  save: (name: string, revision: number) => Promise<void>,
) {
  mkdirSync(directory, { recursive: true });
  console.log("Creature GPU", await hardwareRenderer(page));
  const rows: { name: string; image: string }[] = [];
  const click = (name: string) => press(page, name);
  const original = await currentCharacter(page);
  let revision = 1;
  async function ready() {
    await page.waitForFunction(() => !document.querySelector("#viewport")?.hasAttribute("inert"));
    assert.equal(
      await page.locator("#banner.error:not([hidden])").count(),
      0,
      await page.locator("#banner").innerText(),
    );
  }
  async function fresh(action: () => Promise<unknown>) {
    const id = await currentCharacter(page);
    await action();
    await page.waitForFunction(
      (old) =>
        document
          .querySelector("[data-current-character]")
          ?.getAttribute("data-current-character") !== old &&
        /revision 1\b/.test(
          document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
        ),
      id,
      { timeout: 90000 },
    );
    revision = 1;
    await ready();
    await camera(page, "Three-quarter");
    await press(page, "Focus view");
  }
  async function edit(action: () => Promise<unknown>) {
    await action();
    await page.waitForFunction(
      (n) =>
        new RegExp("revision " + n + "\\b").test(
          document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
        ),
      ++revision,
      { timeout: 90000 },
    );
    await ready();
  }
  async function shot(name: string) {
    const png = await viewportScreenshot(page);
    writeFileSync(join(directory, name + ".png"), png);
    rows.push({ name, image: png.toString("base64") });
    return png;
  }
  async function compare(name: string, action: () => Promise<void>) {
    console.log("Exercise", name);
    const before = await shot(name + "-before");
    await action();
    const after = await shot(name + "-after");
    assert.ok(
      (await changedPixels(page, before, after)) > 35,
      name + " should change the visible creature",
    );
  }
  await fresh(() => createHuman(page, 491));
  await tab(page, "Refine");
  await tab(page, "Wear");
  await section(page, "Adult wings");
  await compare("20-paired-wings", async () => {
    await edit(() => click("Mount paired wings"));
    await press(page, "Focus view");
  });
  await save("Wing study", revision);
  async function startCreature(seed: number, family = "Any", range = "Mixed") {
    await tab(page, "Start");
    await click("Choose Creature");
    await choose(page, "Creature family", family);
    await choose(page, "Colour range", range);
    await page.getByLabel("Starting seed", { exact: true }).fill(String(seed));
    await fresh(() => click("Create creature"));
  }
  for (let seed = 0; seed < 8; seed++) {
    await startCreature(seed);
    await shot("random-seed-" + seed);
  }
  for (const type of ["Figure", "Humanoid", "Hybrid"]) {
    await tab(page, "Start");
    await click("Choose Figure");
    await choose(page, "Figure form", type);
    await choose(page, "Figure archetype", "female");
    await choose(page, "Colour range", "Natural");
    await page.getByLabel("Starting seed", { exact: true }).fill("18");
    await fresh(() => click("Create figure"));
    await shot("60-" + type.toLowerCase());
  }
  await compare("60-family-colouring", () => startCreature(8, "glider", "Fantasy"));
  await tab(page, "Body plan");
  await section(page, "Body plan");
  await compare("21-spine-handle", async () => {
    if (await page.getByRole("button", { name: "Show drag handles", exact: true }).count())
      await click("Show drag handles");
    const box = await page
      .getByRole("button", { name: "Belly thickness", exact: true })
      .boundingBox();
    assert.ok(box);
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 35, { steps: 8 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    assert.match(await page.locator("#status").innerText(), /Drag cancelled/);
    assert.match(
      (await page.getByLabel("Character revision").textContent()) ?? "",
      new RegExp(`revision ${revision}\\b`),
    );
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 35, { steps: 8 });
    await edit(() => page.mouse.up());
    await edit(() =>
      page.getByRole("button", { name: "Belly thickness", exact: true }).press("ArrowRight"),
    );
    await click("Hide drag handles");
  });
  await section(page, "Limb groups");
  await choose(page, "New limb kind", "Tentacle");
  await compare("21-limb-group", () => edit(() => click("Add limb group")));
  await section(page, "Back growth");
  await choose(page, "Back growth", "Shingles");
  await page.getByRole("switch", { name: "shoulder spikes", exact: true }).click();
  await compare("21-back-growth", () => edit(() => click("Apply back")));
  await tab(page, "Variation");
  await section(page, "Variation decks");
  await page
    .getByRole("textbox", { name: "Random choices" })
    .fill("family = swimmer | mantis\ncoat = scutes | wet skin\nskin = #347999 | #ab785d");
  await choose(page, "Variation range", "Subtle");
  await page
    .getByRole("complementary", { name: "Inspector" })
    .getByRole("button", { name: "Draw variation", exact: true })
    .click();
  await tab(page, "Body plan");
  await section(page, "Shuffle");
  await choose(page, "Shuffle scope", "Head");
  await compare("22-shuffle-head", () => edit(() => click("Shuffle region")));
  for (const scope of ["Equipment", "Worn layers"]) {
    await choose(page, "Shuffle scope", scope);
    await edit(() => click("Shuffle region"));
  }
  await tab(page, "Refine");
  await tab(page, "Surface");
  await section(page, "Coat");
  await compare("23-coat-generation", () => edit(() => click("Redraw creature coat")));
  await section(page, "Pattern");
  await choose(page, "Coat family", "Pelt");
  await section(page, "Markings");
  await choose(page, "Marking pattern", "Bands");
  await section(page, "Colours");
  await tint(page, "Hide colour", "#ae5132");
  await compare("23-markings", () => edit(() => click("Apply coat and colours")));
  await page.screenshot({ path: join(directory, "creature-refine.png") });
  await save("Creature study", revision);
  await contactSheet(page, directory, rows);
  await pickCharacter(page, original);
  await page.waitForFunction(() =>
    /revision 1\b/.test(
      document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
    ),
  );
  await ready();
}
