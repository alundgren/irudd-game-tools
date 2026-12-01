import {
  currentCharacter,
  pickCharacter,
  characterChoices,
  camera,
  partItem,
  partItems,
  selectedPartItem,
  choose,
  createHuman,
  openExample,
  pinInspectorWidth,
  press,
  redo,
  section,
  selectPart as selectRow,
  tab,
  tint,
  undo,
} from "./core-controls.js";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { contactSheet } from "./contact-sheet.js";
import { hardwareRenderer, changedPixels, viewportScreenshot } from "./display-check.js";

export async function verifyShapes(
  page: Page,
  directory: string,
  save: (name: string, revision: number) => Promise<void>,
) {
  mkdirSync(directory, { recursive: true });
  console.log("Shape GPU", await hardwareRenderer(page));
  const original = await currentCharacter(page),
    shape = page.getByRole("complementary", { name: "Inspector" }),
    stage = page.locator("#viewport");
  const shots: { name: string; image: string }[] = [];
  async function shot(name: string) {
    const png = await viewportScreenshot(page);
    writeFileSync(join(directory, name + ".png"), png);
    shots.push({ name, image: png.toString("base64") });
    return png;
  }
  async function pair(name: string, run: () => Promise<void>) {
    console.log("Exercise", name);
    const before = await shot(name + "-before");
    await run();
    const after = await shot(name + "-after");
    assert.ok((await changedPixels(page, before, after)) > 4, name + " should change the viewport");
  }
  let revision = 1;
  async function ready() {
    await page.waitForFunction(
      (n) =>
        new RegExp("revision " + n + "\\b").test(
          document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
        ) && !document.querySelector("#viewport")?.hasAttribute("inert"),
      revision,
      { timeout: 45000 },
    );
  }
  async function edit(run: () => Promise<unknown>) {
    await run();
    revision++;
    await ready();
    assert.equal(
      await page.locator("[data-workshop-banner=error]:not([hidden])").count(),
      0,
      await page.locator("[data-workshop-banner]").innerText(),
    );
  }
  async function fresh(value: string) {
    const old = await currentCharacter(page);
    if (value === "human-adult/preset/seed-491") await createHuman(page, 491);
    else await openExample(page, value);
    await page.waitForFunction(
      (id) =>
        document
          .querySelector("[data-current-character]")
          ?.getAttribute("data-current-character") !== id,
      old,
    );
    revision = 1;
    await ready();
    await pinInspectorWidth(page);
    await tab(page, "Refine");
    await camera(page, "Front");
    await press(page, "Focus view");
  }
  const selectPart = (id: string) => selectRow(page, id);
  const mode = async (name: string) => {
    if (["Cage", "Pull", "Mark", "Draw"].includes(name)) {
      await press(page, "Sculpt tools");
      await page.getByRole("menuitemradio", { name, exact: true }).click();
    } else if (name === "Select") {
      await press(page, "Transform tools");
      await page.getByRole("menuitemradio", { name, exact: true }).click();
    } else {
      await section(page, "Sculpt");
      await shape.getByRole("radio", { name, exact: true }).click();
    }
  };
  const action = (name: string) => shape.getByRole("button", { name, exact: true }).click();
  async function drag(x: number, y: number, dx: number, dy: number) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
  }
  async function handle(kind: string) {
    const controls = page.getByRole("button", { name: new RegExp(`^${kind} point \\d+$`) });
    await controls.first().waitFor();
    const point = await controls.evaluateAll((nodes) => {
      for (const node of nodes) {
        const box = node.getBoundingClientRect();
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        if (box.width && box.height && document.elementFromPoint(x, y) === node) return { x, y };
      }
      return null;
    });
    assert.ok(point, `${kind} must have an unobstructed point`);
    await edit(() => drag(point.x, point.y, 17, -12));
  }
  await fresh("human-adult/preset/seed-491");
  await tab(page, "Wear");
  await section(page, "Styling");
  await edit(() => choose(page, "Clothing", "Shirt and chinos"));
  await pair("14-styling", async () => {
    for (const [lens, fold, label, value] of [
      ["Face", "Face family", "Face family", "Soft"],
      ["Hair", "", "Family hairstyle", "Chosen"],
      ["Face", "Face family", "Face planes", "Sculpted"],
      ["Hair", "", "Facial hair", "Moustache"],
      ["Wear", "Styling", "Earrings", "Hoops"],
      ["Wear", "Styling", "Waist bag", "Dispatch folio"],
      ["Wear", "Styling", "Hand prop", "Painted folding fan"],
      ["Wear", "Styling", "Hat", "Beret"],
    ] as const) {
      await tab(page, lens);
      if (fold) await section(page, fold);
      await edit(() => choose(page, label, value));
    }
    await edit(() => tint(page, "Hat colour", "#bc753b"));
  });
  await section(page, "Tailored pieces");
  await pair("17-armour-and-mail", async () => {
    await edit(() => press(page, "Tailor this outfit"));
    await choose(page, "Tailored layer", /^2\./);
    await section(page, "Layer details");
    await edit(() => choose(page, "Material", "mail"));
    for (const piece of [
      /cuirass/i,
      /armour: arms/i,
      /armour: legs/i,
      /armour: hips/i,
      /armour: shoulders/i,
      /travelling mantle/i,
    ]) {
      await choose(page, "Piece to add", piece);
      await edit(() => press(page, "Add piece"));
    }
  });
  await save("Armoured traveller", revision);
  await fresh("jointed-conductor");
  await selectPart("p-head-and-neck");
  await section(page, "Sculpt");
  await press(page, "Focus view");
  await mode("Face");
  await pair("02-face", async () => {
    await shape.getByLabel("Face multiplier").fill("1.6");
    await edit(() => action("Shape face"));
  });
  await mode("Build");
  await pair("02-build", async () => {
    await shape.getByLabel("Build multiplier").fill("1.2");
    await edit(() => action("Shape build"));
  });
  await selectPart("p-skirt");
  await press(page, "Focus view");
  await mode("Cloth");
  await pair("02-cloth", async () => {
    await shape.getByLabel("Hem flare").fill("1.8");
    await edit(() => action("Shape cloth"));
  });
  await selectPart("p-festival-shoulder-cape");
  await press(page, "Focus view");
  await mode("Cage");
  await pair("34-cage", () => handle("Cage"));
  await selectPart("p-head-and-neck");
  await press(page, "Focus view");
  const b = await stage.boundingBox();
  assert.ok(b);
  const x = b.x + b.width / 2,
    y = b.y + b.height / 2;
  await mode("Pull");
  await pair("07-pull", () => edit(() => drag(x, y, 26, 9)));
  await mode("Mark");
  await shape.getByLabel("Location name").fill("Brow");
  await pair("55-location", () => edit(() => page.mouse.click(x, y)));
  await mode("Draw");
  await shape.getByLabel("Radius (m)").fill("0.025");
  await pair("08-appendage", () =>
    edit(() => drag(x + b.width * 0.09, y - b.height * 0.2, b.width * 0.24, -b.height * 0.18)),
  );
  await press(page, "Focus view");
  await mode("Spine");
  await pair("02-spine", () => handle("Spine"));
  await mode("Select");
  await section(page, "Spine plates");
  await shape.getByLabel("Field rows").fill("3");
  await choose(page, "Field columns", "1");
  await pair("38-field", () => edit(() => action("Grow plate field")));
  await choose(page, "Plate face", "Left");
  await shape.getByLabel("Plate rows", { exact: true }).fill("4");
  await shape.getByLabel("Plate columns", { exact: true }).fill("3");
  const carrierId = await selectedPartItem(page).getAttribute("data-part-id");
  assert.ok(carrierId);
  await pair("39-repeated-plates", () => edit(() => action("Repeat plates")));
  const platedCount = await partItems(page).count();
  await edit(() => undo(page));
  assert.equal(await partItems(page).count(), platedCount - 12);
  await edit(() => redo(page));
  assert.equal(await partItems(page).count(), platedCount);
  await selectPart(carrierId);
  const source = await currentCharacter(page),
    part = await selectedPartItem(page).getAttribute("data-part-id");
  assert.ok(part);
  const donorPart = await partItem(page, part).getAttribute("aria-label");
  assert.ok(donorPart);
  await page.mouse.click(b.x + 6, b.y + 6);
  await press(page, "Focus view");
  await tab(page, "Draft");
  await tab(page, "Scale");
  await action("Pin height for comparison");
  await pair("50-world-scale", async () => {
    const input = shape.getByLabel("Target height (m)");
    await input.fill(String(Number(await input.inputValue()) * 1.16));
    await edit(() => action("Set height"));
    assert.match(await shape.locator(".size-comparison").innerText(), /as tall/);
    const heights = await shape
      .locator(".size-comparison img")
      .evaluateAll((images) => images.map((image) => image.getBoundingClientRect().height));
    assert.equal(heights.length, 2);
    assert.ok(Math.abs((heights[1] ?? 0) / (heights[0] ?? 1) - 1.16) < 0.02);
  });
  await save("Conductor shape tools", revision);
  await fresh("figure-42");
  await selectPart("p-head");
  await press(page, "Focus view");
  await section(page, "Part construction");
  await section(page, "Graft");
  const sourceName = (await characterChoices(page)).find(({ id }) => id === source)?.label;
  assert.ok(sourceName);
  const donorLabel = sourceName.replace(/\s+·\s+r\d+$/, "").trim();
  await press(page, "Show graft sources");
  await page.getByRole("option", { name: donorLabel, exact: true }).click();
  await choose(page, "Source part", donorPart.trim());
  await pair("64-graft", () => edit(() => action("Graft branch")));
  await save("Grafted figure", revision);
  await contactSheet(page, directory, shots);
  await pickCharacter(page, original);
  await page.waitForFunction(
    () =>
      !document.querySelector("#viewport")?.hasAttribute("inert") &&
      document.querySelectorAll('[role="tree"][aria-label="Parts"] [role="treeitem"]').length ===
        52,
  );
}
