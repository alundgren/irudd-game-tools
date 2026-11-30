import {
  partItem,
  selectedPartItem,
  camera,
  choose,
  namedPart,
  openExample,
  pinInspectorWidth,
  press,
  redo,
  section,
  selectPart,
  tab,
  tint,
  undo,
} from "./core-controls.js";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { hardwareRenderer, changedPixels, viewportScreenshot } from "./display-check.js";
import { contactSheet } from "./contact-sheet.js";

export async function verifySurface(
  page: Page,
  directory: string,
  saveFace: (revision: number) => Promise<void>,
) {
  mkdirSync(directory, { recursive: true });
  console.log("Surface GPU", await hardwareRenderer(page));
  const rows: { name: string; image: string }[] = [];
  const get = (name: string) => page.getByLabel(name, { exact: true });
  const click = (name: string) => press(page, name);
  async function expand(title: string) {
    const lens =
      title === "Face marks"
        ? "Face"
        : ["Shared skin", "Material and roles", "Surface markings"].includes(title)
          ? "Surface"
          : "Part";
    await tab(page, lens);
    if (
      [
        "Rigid accessories",
        "Parent attachment",
        "Hand",
        "Movable eyes",
        "Hair groom",
        "Guide strands",
      ].includes(title)
    )
      await section(page, "Fitted details");
    await section(page, title);
  }
  async function shot(name: string) {
    const png = await viewportScreenshot(page);
    writeFileSync(join(directory, name + ".png"), png);
    rows.push({ name, image: png.toString("base64") });
    return png;
  }
  let revision = 1;
  async function edit(action: () => Promise<unknown>) {
    await action();
    await page.waitForFunction(
      (r) =>
        new RegExp("revision " + r + "\\b").test(
          document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
        ),
      ++revision,
      { timeout: 45000 },
    );
    await page.locator("#viewport:not([inert])").waitFor();
    assert.equal(
      await page.locator("[data-workshop-banner=error]:not([hidden])").count(),
      0,
      await page.locator("[data-workshop-banner]").innerText(),
    );
  }
  async function compare(id: string, action: () => Promise<void>, visual = true) {
    console.log("Exercise", id);
    const before = await shot(id + "-before");
    await action();
    const after = await shot(id + "-after");
    if (visual)
      assert.ok(
        (await changedPixels(page, before, after)) > 20,
        id + " should change the visible surface",
      );
  }
  const focus = () => press(page, "Focus view");
  async function openNudge() {
    if (!(await get("Nudge amount").isVisible())) await click("Open nudge controls");
  }
  async function moveAside(centimetres: number) {
    await openNudge();
    await choose(page, "Nudge operation", "Move (cm)");
    await choose(page, "Nudge axis", "X");
    await get("Nudge amount").fill(String(centimetres));
    await edit(() => click("Apply nudge"));
  }
  async function add(shape: string) {
    await tab(page, "Part");
    const construction = page.getByRole("button", { name: "Part construction", exact: true });
    const hasSelection = await construction.isVisible();
    if (hasSelection) await section(page, "Part construction");
    else await click("Add part");
    await choose(page, "New part shape", shape);
    await edit(() =>
      page
        .getByRole("button", { name: hasSelection ? "Add part" : "Create part", exact: true })
        .press("Enter"),
    );
    return selected();
  }
  async function selected() {
    const id = await selectedPartItem(page).getAttribute("data-part-id");
    assert.ok(id);
    return id;
  }
  const select = (id: string) => selectPart(page, id);
  await tab(page, "Refine");
  await pinInspectorWidth(page);
  await select(await namedPart(page, /^head$/i));
  await focus();
  await expand("Face marks");
  await choose(page, "New face mark", "Paint band");
  await compare("18-face-mark", async () => {
    await edit(() => click("Add face mark"));
    await get("Strength").fill("1");
    await edit(() => click("Apply face mark"));
  });
  await saveFace(revision);
  await openExample(page, /Frame creature.*Marsh walker/);
  await page.waitForFunction(
    () =>
      document
        .querySelector("[data-current-character]")
        ?.getAttribute("data-current-character")
        ?.startsWith("doc-frame-creature-") &&
      /revision 1\b/.test(
        document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
      ),
  );
  revision = 1;
  await tab(page, "Refine");
  const head = await add("head");
  await openNudge();
  await choose(page, "Nudge operation", "Move (cm)");
  await get("Nudge amount").fill("70");
  await edit(() => click("Apply nudge"));
  await focus();
  await compare("01-nudge", async () => {
    for (const [operation, axis, amount] of [
      ["Size (%)", "Y", "22"],
      ["Move (cm)", "X", "2"],
      ["Turn (degrees)", "Y", "20"],
    ] as const) {
      await openNudge();
      await choose(page, "Nudge operation", operation);
      await choose(page, "Nudge axis", axis);
      await get("Nudge amount").fill(amount);
      await edit(() => click("Apply nudge"));
    }
  });
  await expand("Movable eyes");
  await compare("28-eyes", async () => {
    await edit(() => click("Fit from face paint"));
    await tint(page, "Iris colour", "#31b6e6");
    await edit(() => click("Fit eyes"));
  });
  await expand("Hair groom");
  await choose(page, "Hair pattern", "Coils");
  await compare("29-groom", () => edit(() => click("Apply groom")));
  const accessory = await add("ellipsoid");
  await select(head);
  await expand("Rigid accessories");
  const accessoryLabel = await partItem(page, accessory).getAttribute("aria-label");
  assert.ok(accessoryLabel);
  const attachment = page.getByRole("switch", { name: "Attach " + accessoryLabel, exact: true });
  if ((await attachment.getAttribute("aria-checked")) !== "true") await attachment.click();
  await get("Face clearance (mm)").fill("6");
  await compare("25-accessory", () => edit(() => click("Fit accessory")));
  await select(accessory);
  await focus();
  await expand("Material and roles");
  await compare("40-material", async () => {
    await choose(page, "Surface finish", "fur");
    await choose(page, "Clothing region", "accessory");
    await choose(page, "Movement role", "rigid");
    await tint(page, "Part colour", "#4d963c");
    await edit(() => click("Apply material"));
  });
  await expand("Surface markings");
  await choose(page, "Marking pattern", "Rosettes");
  await tint(page, "Marking colour", "#eec8ac");
  await compare("32-markings", () => edit(() => click("Apply markings")));
  await expand("Part construction");
  await compare("33-build", async () => {
    await edit(() => click("Duplicate branch"));
    await expand("Part construction");
    await edit(() => click("Mirror branch"));
    await expand("Part construction");
    await edit(() => click("Remove branch"));
  });
  await select(accessory);
  const lobe = await add("ellipsoid");
  await openNudge();
  await choose(page, "Nudge operation", "Move (cm)");
  await choose(page, "Nudge axis", "Y");
  await get("Nudge amount").fill("-9");
  await edit(() => click("Apply nudge"));
  await expand("Shared skin");
  await edit(() => click("Join shared skin"));
  await select(accessory);
  await focus();
  await expand("Shared skin");
  await compare("31-joined-skin", async () => {
    await choose(page, "Skin texture", "scales");
    await tint(page, "Skin tint", "#317f79");
    await edit(() => click("Join shared skin"));
  });
  await select(lobe);
  const guide = await add("sweep");
  await focus();
  await expand("Guide strands");
  await get("Strand count").fill("52");
  await compare("30-guide-strands", () => edit(() => click("Grow strands")));
  await moveAside(-90);
  await select(accessory);
  const seat = await add("sweep");
  await focus();
  await expand("Parent attachment");
  await get("Seat depth (mm)").fill("24");
  await compare(
    "37-seat",
    async () => {
      await edit(() => click("Seat surface"));
      await edit(() => click("Release surface"));
      await edit(() => click("Seat surface"));
    },
    false,
  );
  await select(head);
  const hand = await add("sweep");
  await moveAside(90);
  await expand("Material and roles");
  await choose(page, "Clothing region", "hand");
  await edit(() => click("Apply material"));
  await expand("Hand");
  await edit(() => click("Fit palm and fingers"));
  await camera(page, "Three-quarter");
  await focus();
  await expand("Hand");
  await get("Fingers").fill("3");
  await get("Finger curl").fill("0.72");
  await compare("36-hand", () => edit(() => click("Shape hand")));
  await edit(() => undo(page));
  await expand("Hand");
  assert.equal(await get("Fingers").inputValue(), "4");
  await edit(() => redo(page));
  await expand("Hand");
  assert.equal(await get("Fingers").inputValue(), "3");
  await contactSheet(page, directory, rows);
  return { revision, head, accessory, guide, seat, hand };
}
