import {
  currentCharacter,
  pickCharacter,
  camera,
  choose,
  createHuman,
  openExample,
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
import { changedPixels, hardwareRenderer, viewportScreenshot } from "./display-check.js";
import { contactSheet } from "./contact-sheet.js";

export async function verifyMotion(
  page: Page,
  directory: string,
  save: (name: string, revision: number) => Promise<void>,
) {
  mkdirSync(directory, { recursive: true });
  const gpu = await hardwareRenderer(page);
  const originalDocument = await currentCharacter(page);
  const originalRevision = /revision (\d+)\b/.exec(
    (await page.getByLabel("Character revision").textContent()) ?? "",
  )?.[1];
  const originalStage = await page.locator(".shell-stage-rail [aria-selected=true]").textContent();
  assert.ok(originalRevision);
  const control = (name: string) => page.getByLabel(name, { exact: true });
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const rows: { name: string; image: string }[] = [];
  let revision = 1;
  const clip = (value: string) => choose(page, "Pose or clip", value);
  const play = () => click("Play motion");
  const pause = () => click("Pause motion");
  async function slider(name: string, value: number) {
    const input = page.getByRole("slider", { name, exact: true });
    const rect = await input.boundingBox();
    assert.ok(rect);
    await input.focus();
    await input.press("Home");
    const min = Number(await input.getAttribute("min"));
    const max = Number(await input.getAttribute("max"));
    if (value === max) return input.press("End");
    const track = page.locator('[data-slot="slider-track"]').filter({ has: input });
    const box = await track.boundingBox();
    assert.ok(box);
    await page.mouse.click(
      box.x + (box.width * (value - min)) / (max - min),
      box.y + box.height / 2,
    );
  }
  async function shot(name: string) {
    const png = await viewportScreenshot(page);
    rows.push({ name, image: png.toString("base64") });
    writeFileSync(join(directory, name + ".png"), png);
    return png;
  }
  async function edit(action: () => Promise<unknown>) {
    await action();
    await page.waitForFunction(
      (n) =>
        !!document.querySelector("[data-workshop-banner=error]:not([hidden])") ||
        (new RegExp("revision " + n + "\\b").test(
          document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
        ) &&
          !document.querySelector("#viewport")?.hasAttribute("inert")),
      ++revision,
      { timeout: 90000 },
    );
    assert.equal(
      await page.locator("[data-workshop-banner=error]:not([hidden])").count(),
      0,
      await page.locator("[data-workshop-banner]").innerText(),
    );
  }
  async function start(match: string) {
    const id = await currentCharacter(page);
    if (match === "human-adult/preset/seed-491") await createHuman(page, 491);
    else await openExample(page, match);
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
    await tab(page, "Test");
    await camera(page, "Three-quarter");
    await press(page, "Focus view");
  }
  async function frames(who: string, motion: string) {
    await clip(motion);
    let last: Buffer | undefined;
    for (const target of [0.12, 0.4, 0.73]) {
      await play();
      await page.getByRole("button", { name: "Pause motion", exact: true }).waitFor();
      await page
        .waitForFunction(
          (time) => {
            const slider = document.querySelector(
              '.core-transport [data-slot="slider-thumb-input"]',
            );
            const current =
              slider instanceof HTMLInputElement
                ? slider.valueAsNumber
                : Number(slider?.getAttribute("aria-valuenow"));
            return current >= time;
          },
          target,
          { timeout: 8_000 },
        )
        .catch((error: unknown) => {
          throw new Error(`${motion} never reached ${target}.`, { cause: error });
        });
      await pause();
      const png = await shot(who + "-" + motion + "-" + Math.round(target * 100));
      if (last)
        assert.ok((await changedPixels(page, last, png)) > 30, motion + " changes the pose");
      last = png;
    }
    await slider("Clip time", 0.25);
    const time = Number(await page.getByRole("slider", { name: "Clip time" }).inputValue());
    assert.ok(Math.abs(time - 0.25) < 0.03);
    assert.equal(await page.getByRole("button", { name: "Play motion", exact: true }).count(), 1);
  }
  async function namedPose(title: string, match: RegExp) {
    await tab(page, "Motion");
    await choose(page, "Pose or clip", /^(Standing|Rest)$/);
    await tab(page, "Pose");
    await page.getByRole("combobox", { name: "Joint", exact: true }).click();
    await page.getByRole("option", { name: match }).first().click();
    await control("Joint step (degrees or metres)").fill("35");
    const before = await viewportScreenshot(page);
    await click("Increase joint");
    const after = await shot(title);
    assert.ok(
      (await changedPixels(page, before, after)) > 20,
      "Joint adjustment moves the surface",
    );
    await section(page, "Save named pose");
    await control("Pose name").fill(title);
    await edit(() => click("Save pose"));
    await tab(page, "Motion");
    await section(page, "Clips and playback");
    assert.match(
      await page.getByRole("combobox", { name: "Pose or clip" }).innerText(),
      new RegExp(title),
    );
  }
  await start("human-adult/preset/seed-491");
  await tab(page, "Pose");
  await section(page, "Posture");
  await edit(() => choose(page, "Standing posture", "Guarded"));
  await tab(page, "Motion");
  await shot("16-guarded-posture");
  await frames("human", "Walk");
  await clip("Idle");
  await play();
  await pause();
  await section(page, "Clips and playback");
  await page.getByRole("switch", { name: "Show joints" }).click();
  await page.getByRole("switch", { name: "Show joints" }).click();
  await shot("46-joints");
  await page.getByRole("switch", { name: "Show joints" }).click();
  await namedPose("Raised shoulder", /^left shoulder$/i);
  await edit(() => undo(page));
  await page.getByRole("combobox", { name: "Pose or clip" }).click();
  assert.equal(await page.getByRole("option", { name: /Raised shoulder/ }).count(), 0);
  await page.keyboard.press("Escape");
  await edit(() => redo(page));
  await save("Human motion", revision);
  await start("four-hand-courier");
  await tab(page, "Pose");
  await section(page, "Arms");
  await edit(() => click("Bend elbow"));
  await edit(() => click("Open elbow"));
  await tint(page, "Sleeve colour", "#804456");
  await edit(() => click("Recut sleeves"));
  await edit(() => page.getByRole("switch", { name: "Hold carry pose" }).click());
  await shot("35-cut-sleeves-and-carry");
  await save("Arm motion", revision);
  await start("portrait-gaze");
  await tab(page, "Refine");
  await selectPart(page, "p-head-and-neck");
  await tab(page, "Test");
  await press(page, "Focus view");
  await camera(page, "Front");
  await clip("Gaze");
  await play();
  await pause();
  await clip("Rest");
  await tab(page, "Face");
  const original = await viewportScreenshot(page);
  await slider("Horizontal gaze", 1);
  await slider("Vertical gaze", 0.6);
  const looking = await shot("47-gaze");
  assert.ok((await changedPixels(page, original, looking)) > 10, "The fitted eyes turn");
  await choose(page, "Expression", "Smile");
  await slider("Expression strength", 0.8);
  assert.ok((await changedPixels(page, looking, await shot("47-gaze-and-smile"))) > 10);
  await start("arched-glider");
  await frames("creature", "Fly");
  await clip("Walk");
  await play();
  await pause();
  await namedPose("Folded wing", /^left (?:arm )?shoulder$/i);
  await save("Creature motion", revision);
  await contactSheet(page, directory, rows);
  await pickCharacter(page, originalDocument);
  await page.waitForFunction(
    ({ id, revision }) =>
      document.querySelector("[data-current-character]")?.getAttribute("data-current-character") ===
        id &&
      new RegExp(`revision ${revision}\\b`).test(
        document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
      ) &&
      !document.querySelector("#viewport")?.hasAttribute("inert"),
    { id: originalDocument, revision: originalRevision },
  );
  const stage = originalStage?.replace(/^\s*0[1-5]\s*/, "").trim();
  if (stage) await tab(page, stage);
  return gpu;
}
