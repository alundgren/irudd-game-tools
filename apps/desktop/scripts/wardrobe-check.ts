import {
  currentCharacter,
  camera,
  choose,
  createHuman,
  press,
  section,
  tab,
  tint,
} from "./core-controls.js";
import { contactSheet } from "./contact-sheet.js";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import {
  changedPixels,
  hardwareRenderer,
  viewportScreenshot,
  workshopScreenshot,
} from "./display-check.js";
import type { Running } from "./editor-session.js";

export async function verifyWardrobe(page: Page, directory: string, capture?: Running["capture"]) {
  mkdirSync(directory, { recursive: true });
  console.log("Wardrobe GPU", await hardwareRenderer(page));
  const previous = await currentCharacter(page);
  await createHuman(page, 8973);
  assert.notEqual(await currentCharacter(page), previous);
  await tab(page, "Refine");
  await tab(page, "Wear");
  await camera(page, "Three-quarter");
  await press(page, "Focus view");
  const get = (name: string) => page.getByLabel(name, { exact: true });
  const select = (name: string, item: string) => choose(page, name, item);
  const setColour = (name: string, value: string) => tint(page, name, value);
  const click = (name: string) => press(page, name);
  const rows: { name: string; image: string }[] = [];
  let rev = 1;
  async function edit(action: Promise<unknown>) {
    await action;
    await page.waitForFunction(
      (r) =>
        new RegExp("revision " + r + "\\b").test(
          document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
        ),
      ++rev,
      { timeout: 60000 },
    );
    assert.equal(await page.locator("[data-workshop-banner=error]:not([hidden])").count(), 0);
  }
  async function shot(name: string) {
    const png = await viewportScreenshot(page, capture);
    writeFileSync(join(directory, name + ".png"), png);
    rows.push({ name, image: png.toString("base64") });
    return png;
  }
  async function after(name: string, before: Buffer) {
    const diff = await changedPixels(page, before, await shot(name));
    assert.ok(diff > 100, name + " changed " + diff + " pixels");
  }
  await section(page, "Tailored pieces");
  const initial = await shot("17-before-tailoring");
  await edit(click("Tailor this outfit"));
  await select("Piece to add", "Boots");
  await edit(click("Add piece"));
  await edit(click("Wear earlier"));
  assert.match(await page.getByRole("combobox", { name: "Tailored layer" }).innerText(), /Boots/);
  await section(page, "Layer details");
  await edit(setColour("Colour", "#972738"));
  await after("17-after-tailoring", initial);
  const tailored = await shot("41-before-base");
  await edit(select("Base outfit", "Pressure suit"));
  await after("41-after-pressure-suit", tailored);
  await edit(select("Base outfit", "Base layer"));
  await edit(select("Base outfit", "Work clothes"));
  await section(page, "Garments");
  const beforeCut = await shot("42-before-cut");
  const cut = page.getByRole("button", { name: "Cut garment", exact: true });
  for (const kind of ["Cape", "Poncho", "Tabard", "Skirt"]) {
    await section(page, "Garments");
    await select("Garment cut", kind);
    await expect(cut).toBeEnabled();
    await edit(cut.click());
    await section(page, "Layers");
    assert.match(
      await page.getByRole("combobox", { name: "Garment layer", exact: true }).innerText(),
      new RegExp(kind),
    );
  }
  await after("42-after-four-cuts", beforeCut);
  const beforeAdjust = await shot("44-before-fit");
  await section(page, "Garment shape");
  const drop = Number(await get("Drop (m)").inputValue());
  assert.ok(drop > 0.2 && drop < 0.65, "the adult skirt falls from waist to knee");
  await section(page, "Waist-to-hem tracing");
  const canvas = get("Pattern reference image");
  for (const [x, y] of [
    [30, 18],
    [58, 18],
    [60, 50],
    [77, 96],
  ] as const)
    await canvas.click({ position: { x, y } });
  await edit(click("Apply outline"));
  await get("Drop (m)").fill("0.42");
  await get("Pleats").fill("12");
  await setColour("Fabric colour", "#ab5972");
  await edit(click("Adjust cut"));
  assert.equal(await get("Pleats").inputValue(), "12");
  await after("44-after-skirt-fit", beforeAdjust);
  await select("Garment layer", "Cape");
  await section(page, "Garment shape");
  await select("Arm access", "Open sides");
  await get("Front opening (degrees)").fill("48");
  await edit(click("Adjust cut"));
  const beforeLayer = await shot("43-before-layer");
  await select("Garment layer", "Skirt");
  await select("Visibility", "Hide");
  await edit(click("Apply layer"));
  await after("43-after-hide", beforeLayer);
  await select("Visibility", "Show");
  await setColour("Overdye", "#317a85");
  await get("Layer order").fill("4");
  await edit(click("Apply layer"));
  assert.equal(await get("Layer order").inputValue(), "4");
  await section(page, "Saved outfits");
  await get("New outfit name").fill("Travel clothes");
  await edit(click("Save outfit"));
  await section(page, "Layers");
  await setColour("Overdye", "#cd9c55");
  await edit(click("Apply layer"));
  await section(page, "Saved outfits");
  await edit(click("Update outfit"));
  await edit(select("Base outfit", "Anatomy"));
  const bare = await shot("45-before-wear");
  await section(page, "Saved outfits");
  await edit(click("Wear outfit"));
  assert.match(
    await page.getByRole("combobox", { name: "Base outfit" }).innerText(),
    /Work clothes/,
  );
  await section(page, "Layers");
  assert.match(await page.getByRole("button", { name: "Choose overdye" }).innerText(), /#cd9c55/);
  assert.equal(await get("Layer order").inputValue(), "4");
  await after("45-after-wear", bare);
  writeFileSync(join(directory, "wardrobe.png"), await workshopScreenshot(page, capture));
  await contactSheet(page, directory, rows);
}
