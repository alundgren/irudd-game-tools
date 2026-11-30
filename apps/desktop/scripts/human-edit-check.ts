import {
  currentCharacter,
  camera,
  choose,
  namedPart,
  pinInspectorWidth,
  press,
  section,
  selectPart,
  tab,
  tint,
  undo,
} from "./core-controls.js";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { decodeWith } from "@irudd/document";
import { HumanAdultParams, measurementGroups } from "@irudd/character/human";
import type { WorkshopClient } from "@irudd/workshop/client";
import {
  changedPixels,
  hardwareRenderer,
  viewportScreenshot,
  workshopScreenshot,
} from "./display-check.js";
import type { Running } from "./editor-session.js";

export async function verifyHumanEditing(
  page: Page,
  agent: WorkshopClient,
  directory: string,
  capture?: Running["capture"],
) {
  mkdirSync(directory, { recursive: true });
  console.log("Human editing GPU", await hardwareRenderer(page));
  await tab(page, "Start");
  await press(page, "Choose Human");
  await choose(page, "Adult archetype", "Androgynous");
  await choose(page, "Adult colour range", "Natural");
  const seed = page.getByLabel("Starting seed", { exact: true });
  await page.getByRole("option", { name: "Natural", exact: true }).waitFor({ state: "hidden" });
  await seed.focus();
  await seed.press("Control+a");
  await seed.pressSequentially("491");
  await seed.press("Tab");
  await expect(seed).toHaveValue("491");
  const previous = await currentCharacter(page);
  await press(page, "Create human");
  await page.waitForFunction((old) => {
    const current = document
      .querySelector("[data-current-character]")
      ?.getAttribute("data-current-character");
    return (
      !!current &&
      current !== old &&
      /revision 1\b/.test(
        document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
      )
    );
  }, previous);
  const id = await currentCharacter(page);
  await page.evaluate(() => {
    const original = crypto.getRandomValues.bind(crypto);
    const seeds = [8950, 42];
    crypto.getRandomValues = (buffer) => {
      if (buffer instanceof Uint32Array && buffer.length === 1 && seeds.length) {
        buffer[0] = seeds.shift() ?? 0;
        if (!seeds.length) crypto.getRandomValues = original;
        return buffer;
      }
      return original(buffer);
    };
  });
  let rev = 1;
  const current = async () => {
    const view = await agent.call("inspect", { documentId: id });
    assert.equal(view.revision, rev);
    assert.equal(view.history.length, rev);
    const generation: unknown = Reflect.get(Object(view.document), "generation");
    const read = decodeWith(HumanAdultParams, Reflect.get(Object(generation), "params"));
    assert.ok(read.ok);
    return read.value;
  };
  const shot = async (name: string) => {
    const png = await viewportScreenshot(page, capture);
    writeFileSync(join(directory, name + ".png"), png);
    return png;
  };
  const change = async (action: Promise<unknown>, name: string) => {
    await action;
    rev++;
    await page.waitForFunction(
      (n) =>
        new RegExp(`revision ${n}\\b`).test(
          document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
        ),
      rev,
      { timeout: 60_000 },
    );
    assert.equal(await page.locator("[data-workshop-banner=error]:not([hidden])").count(), 0);
    return shot(name);
  };
  const click = (name: string) => press(page, name);
  const start = await current();
  assert.equal(start.seed, 491);
  assert.equal(start.human["frame"], 0);
  assert.equal(start.outfit, "Work clothes");
  assert.ok(start.style.outfit);
  await pinInspectorWidth(page);
  await camera(page, "Front");
  await shot("01-start");
  await tab(page, "Refine");
  await selectPart(page, await namedPart(page, /^head$/i));
  await press(page, "Focus view");
  await tab(page, "Draft");
  const originalFace = await shot("02-original-face");
  await section(page, "Anatomy");
  await choose(page, "Region", "Face");
  const faceShot = await change(click("Reroll Face"), "03-face-reroll");
  assert.ok((await changedPixels(page, originalFace, faceShot)) > 200);
  const face = await current();
  const other = (p: HumanAdultParams) =>
    Object.fromEntries(
      Object.entries(p.human).filter(([axis]) => !Object.hasOwn(measurementGroups.Face, axis)),
    );
  assert.deepEqual(other(face), other(start));
  assert.notDeepEqual(face.human, start.human);
  await tab(page, "Refine");
  await tab(page, "Face");
  const skinShot = await change(tint(page, "Skin tone", "#754d3d"), "04-skin");
  assert.equal((await current()).skin, "#754d3d");
  assert.ok((await changedPixels(page, faceShot, skinShot)) > 200);
  const eyeShot = await change(choose(page, "Eye colour", "blue"), "05-eyes");
  assert.equal((await current()).eyeColor, "blue");
  assert.ok((await changedPixels(page, skinShot, eyeShot)) > 10, "iris colour visibly changed");
  await change(choose(page, "Facial detail", "Portrait Sunworn"), "06-complexion");
  assert.equal((await current()).complexion, "Portrait Sunworn");
  await change(click("Restore source skin tone"), "07-source-skin");
  assert.equal((await current()).skin, start.skin);
  writeFileSync(join(directory, "adult-appearance.png"), await workshopScreenshot(page, capture));
  await tab(page, "Wear");
  const newLook = page
    .locator('[data-slot="popover-content"]')
    .getByRole("button", { name: "Generate look", exact: true });
  await click("Try new look");
  await choose(page, "New looks lean", "Workwear");
  await change(newLook.click(), "08-new-look");
  await page.keyboard.press("Escape");
  const look = await current();
  assert.notEqual(look.style.outfit, start.style.outfit);
  assert.notEqual(look.style.hair, start.style.hair);
  assert.deepEqual(look.human, face.human);
  await tab(page, "Draft");
  await section(page, "Anatomy");
  await choose(page, "Region", "Body");
  await choose(page, "Measurement", "Stature");
  const before = await shot("09-before-measurement");
  const measure = page.getByRole("slider", { name: "Stature", exact: true });
  await measure.focus();
  const resized = await change(measure.press("End"), "10-stature");
  assert.ok(Number((await current()).human["height"]) > Number(look.human["height"]));
  assert.ok((await changedPixels(page, before, resized)) > 200);
  await change(undo(page), "11-undo");
  assert.deepEqual(await current(), look);
  await tab(page, "Refine");
  await tab(page, "Wear");
  const baseShape = page.getByRole("switch", { name: "Show base shape", exact: true });
  await change(baseShape.click(), "12-base");
  assert.equal((await current()).outfit, "Anatomy");
  await change(baseShape.click(), "13-outfit");
  assert.deepEqual(await current(), look);
  await tab(page, "Hair");
  await change(choose(page, "Hairstyle", "Side-swept pixie"), "14-hairstyle");
  assert.equal((await current()).style.hair, "Side-swept pixie");
  const clothing = look.style.outfit === "Chore jacket" ? "Coveralls" : "Chore jacket";
  await tab(page, "Wear");
  await section(page, "Styling");
  await change(choose(page, "Clothing", clothing), "15-clothing");
  assert.equal((await current()).style.outfit, clothing);
  await change(tint(page, "Cloth tint", "#435e82"), "16-cloth-colour");
  assert.equal((await current()).style.clothColor, "#435e82");
  for (const [key, lens, label, value] of [
    ["fringe", "Hair", "Fringe", "Off the face"],
    ["browStyle", "Hair", "Eyebrows", "Lifted arch"],
    ["makeup", "Face", "Makeup", "Berry satin"],
    ["armInk", "Wear", "Arm ink", "Fern frond"],
    ["eyewear", "Wear", "Eyewear", "Round wire"],
    ["necklace", "Wear", "Necklace", "Pearl strand"],
    ["clothDesign", "Wear", "Cloth design", "Windowpane"],
    ["secondDesign", "Wear", "Second piece design", "Herringbone"],
  ] as const) {
    await tab(page, lens);
    if (lens === "Wear") await section(page, "Styling");
    if (lens === "Face") await section(page, "Face family");
    await change(choose(page, label, value), "16-" + key);
    assert.equal((await current()).style[key], value);
  }
  for (const [key, lens, label, value] of [
    ["hairColor", "Hair", "Hair colour", "#413027"],
    ["clothSecond", "Wear", "Second cloth", "#2e3548"],
    ["clothLight", "Wear", "Pale cloth", "#d9c8b3"],
    ["accentColor", "Wear", "Accent piece", "#a0643e"],
    ["clothAccent", "Wear", "Print colour", "#958866"],
    ["leatherColor", "Wear", "Leather", "#593e30"],
    ["soleColor", "Wear", "Soles", "#312822"],
    ["metalColor", "Wear", "Metal", "#a89a70"],
  ] as const) {
    await tab(page, lens);
    if (lens === "Wear") await section(page, "Styling");
    await change(tint(page, label, value), "16-" + key);
    assert.equal((await current()).style[key], value);
  }
  await section(page, "Character artwork");
  await change(choose(page, "Character artwork", "Gardener"), "17-cast");
  await change(
    page.getByRole("slider", { name: "Authored face shape" }).press("End"),
    "18-cast-shape",
  );
  await change(
    page.getByRole("slider", { name: "Authored face colour" }).press("End"),
    "19-cast-pigment",
  );
  assert.equal((await current()).style.castPigment, 1);
  await change(choose(page, "Authored top", "Striped polo"), "20-cast-top");
  await change(choose(page, "Authored bottom", "Shorts and shoes"), "21-cast-bottom");
  assert.equal((await current()).style.castBottom, "Shorts and shoes");
  await tab(page, "Draft");
  await tab(page, "Variation");
  await section(page, "Variation decks");
  await page
    .getByRole("textbox", { name: "Random choices" })
    .fill("skin = #9d735b | #745241\noutfit = Smart | Festive");
  await choose(page, "Variation range", "Subtle");
  await page.getByRole("button", { name: "Draw variation", exact: true }).click();
  const skinChoice = page
    .getByRole("region", { name: "Drawn direction" })
    .getByRole("switch", { name: /^Pin skin = / });
  await expect(skinChoice).toBeVisible();
  const chosenSkin = (await skinChoice.getAttribute("aria-label"))?.split(" = ")[1];
  assert.ok(chosenSkin);
  await tab(page, "Refine");
  await tab(page, "Wear");
  await click("Try new look");
  await change(newLook.click(), "22-deck-look");
  assert.equal((await current()).skin, chosenSkin);
}
