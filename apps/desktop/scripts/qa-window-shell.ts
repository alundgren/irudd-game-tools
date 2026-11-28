import {
  characterPicker,
  choose,
  namedPart,
  openExample,
  partItems,
  press,
  section,
  selectPart,
  selectedPartItem,
  tab,
} from "./core-controls.js";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { connect, readSessionImage, type WorkshopClient } from "@irudd/workshop/client";
import { sessionCaptureLongEdge } from "@irudd/workshop/wire";
import { isJsonArray, isJsonObject } from "@irudd/document";
import { openWorkshop } from "../src/main/workshop.js";
import { callEditor, launchEditor, type Running } from "./editor-session.js";
import { appEnvironment } from "./electron.js";
import { expect, type Page } from "@playwright/test";

const args = process.argv.slice(2);
const visible = !args.includes("--hidden");
const [executable, captureDirectory] = args.filter((arg) => arg !== "--" && arg !== "--hidden");
if (!executable) throw new Error("Pass the packaged workshop executable.");
const root = mkdtempSync(join(tmpdir(), "irudd-window-shell-"));
const stateDir = join(root, "state");
const directory = join(root, "project");
const userData = join(root, "profile");
process.env["IRUDD_STATE_DIR"] = stateDir;
const env = appEnvironment();
const shots = captureDirectory ? resolve(captureDirectory) : join(root, "screenshots");
mkdirSync(shots, { recursive: true });
const stages = ["Start", "Draft", "Refine", "Test", "Export"];

function countControls(page: Page) {
  return page.evaluate(() => {
    const selector =
      "button,input,select,textarea,[role=tab],[role=button],[role=switch],[role=slider],[role=combobox],[role=menuitem],[role=checkbox],[role=radio],[data-slot=tree-label],a[href],summary";
    const visible = [...document.querySelectorAll<HTMLElement>(selector)].filter((element) => {
      const bounds = element.getBoundingClientRect();
      if (bounds.width < 2 || bounds.height < 2) return false;
      if (
        !element.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
          contentVisibilityAuto: true,
        })
      )
        return false;
      const x = bounds.x + bounds.width / 2;
      const y = bounds.y + bounds.height / 2;
      const hit = document.elementFromPoint(x, y);
      return (
        !!hit &&
        (element.contains(hit) ||
          hit.contains(element) ||
          !!element.closest("label")?.contains(hit))
      );
    });
    const frame = visible.filter(
      (element) =>
        !element.closest("[data-panel-interior], [data-workshop-toasts], .creature-handle"),
    );
    return {
      total: visible.length,
      frame: frame.length,
      controls: frame.map((element) =>
        (element.getAttribute("aria-label") ?? element.textContent ?? "").trim(),
      ),
    };
  });
}

async function picture(running: Running, name: string, width: number, height: number) {
  const bytes = await running.capture({ x: 0, y: 0, width, height });
  assert.equal(bytes.subarray(1, 4).toString(), "PNG");
  writeFileSync(join(shots, `${name}.png`), bytes);
}

function litPixels(page: Page, bytes: Buffer) {
  return page.evaluate(async (png) => {
    const img = new Image();
    img.src = "data:image/png;base64," + png;
    await img.decode();
    const context = new OffscreenCanvas(img.width, img.height).getContext("2d");
    if (!context) throw new Error("The viewport capture needs a 2D sampler.");
    context.drawImage(img, 0, 0);
    const { data } = context.getImageData(0, 0, img.width, img.height);
    let nonBlack = 0;
    for (let at = 0; at < data.length; at += 4) {
      if ((data[at] ?? 0) + (data[at + 1] ?? 0) + (data[at + 2] ?? 0) > 53) nonBlack++;
    }
    return nonBlack / (data.length / 4);
  }, bytes.toString("base64"));
}

async function sampleViewport(running: Running, label: string) {
  const canvas = running.page.locator("#viewport canvas");
  const result = await canvas.evaluate((node) => {
    const first: unknown = Reflect.get(window, "qaWorkshopCanvas");
    const bounds = node.getBoundingClientRect();
    return { same: node === first, width: bounds.width, height: bounds.height };
  });
  assert.ok(result.same && result.width > 0 && result.height > 0, JSON.stringify(result));
  const bounds = await canvas.boundingBox();
  assert.ok(bounds);
  const bytes = await running.capture({
    x: Math.floor(bounds.x + bounds.width * 0.4),
    y: Math.floor(bounds.y + bounds.height * 0.35),
    width: Math.floor(bounds.width * 0.2),
    height: Math.floor(bounds.height * 0.3),
  });
  const lit = await litPixels(running.page, bytes);
  assert.ok(lit > 0.1, `${label} had a blank viewport (${lit.toFixed(3)} lit pixels)`);
  console.log(
    `${label}: same canvas, ${Math.round(result.width)}×${Math.round(result.height)}, ${Math.round(lit * 100)}% lit pixels`,
  );
}

async function quiet(agent: WorkshopClient) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const { state } = await agent.call("session.read", {});
    if (state.control === "idle" && (state.quietUntil ?? 0) < Date.now()) return;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
  }
  throw new Error("The workshop did not release person control.");
}

async function captureAtTwoX(page: Page, agent: WorkshopClient) {
  assert.equal(await page.evaluate(() => devicePixelRatio), 2);
  await page.waitForFunction((limit) => {
    const bounds = document.querySelector("#viewport")?.getBoundingClientRect();
    return bounds && Math.max(bounds.width, bounds.height) * devicePixelRatio > limit;
  }, sessionCaptureLongEdge);
  const [width, height] = await page.locator("#viewport").evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    return [bounds.width * devicePixelRatio, bounds.height * devicePixelRatio] as const;
  });
  const result = await agent.call("session.read", { capture: true });
  const image = result.image;
  assert.ok(image);
  assert.equal(image.overlays, visible ? "included" : "scene-only", JSON.stringify(image));
  const scale = sessionCaptureLongEdge / Math.max(width, height);
  assert.ok(Math.abs(image.width - Math.round(width * scale)) <= 1);
  assert.ok(Math.abs(image.height - Math.round(height * scale)) <= 1);
  assert.ok((await litPixels(page, (await readSessionImage(agent, image.id)).bytes)) > 0.1);
  console.log(
    `2× viewport capture: ${width}×${height} to ${image.width}×${image.height}, ${image.byteLength} bytes`,
  );
}

async function pairAgent(page: Page, mode: "host" | "attached" | "capture") {
  const pairing = await callEditor(page, "pair.agent", {
    agent: `shell-qa-${mode}`,
    name: "Shell QA",
  });
  assert.ok(
    pairing &&
      typeof pairing === "object" &&
      "credentialFile" in pairing &&
      typeof pairing.credentialFile === "string",
  );
  return connect({
    credential: { role: "agent", file: pairing.credentialFile },
    client: { name: "window-shell", version: "1" },
    stateDir,
  });
}

async function verify(running: Running, mode: "host" | "attached", problems: string[]) {
  const { page } = running;
  await running.sizeWindow(1440, 900);
  page.setDefaultTimeout(8_000);
  const observed = await running.observeReload();
  assert.match(
    (await page.locator("#status-right").textContent()) ?? "",
    mode === "host" ? /this window hosts/ : /attached to/,
  );
  const agent = await pairAgent(page, mode);
  try {
    const initial = await agent.call("session.read", {});
    assert.ok(initial.state.windowId);
    assert.equal(initial.state.stage, mode === "host" ? "start" : "test");
    if (mode === "host") {
      const missing = await agent.call("session.read", { capture: true });
      assert.equal(missing.imageError, "No viewport: Start stage");
    }
    await page
      .locator("#viewport canvas")
      .evaluate((canvas) => Reflect.set(window, "qaWorkshopCanvas", canvas));
    if (mode === "host") {
      await picture(running, "start-empty-1440", 1440, 900);
      if (visible) {
        await page.keyboard.press("H");
        await page.getByRole("button", { name: "Create human" }).waitFor();
        const seed = page.getByLabel("Starting seed");
        await seed.fill("4242");
        await seed.blur();
        assert.equal(await seed.inputValue(), "4242");
        await page.evaluate(
          () =>
            new Promise<void>((done) =>
              requestAnimationFrame(() => requestAnimationFrame(() => done())),
            ),
        );
        await picture(running, "start-form-1440", 1440, 900);
        await page.keyboard.press("F");
        await page.getByRole("button", { name: "Create figure" }).waitFor();
        await page.keyboard.press("C");
        await page.getByRole("button", { name: "Create creature" }).waitFor();
      }
      console.log(`Start empty 1440×900 ${JSON.stringify(await countControls(page))}`);
      await openExample(page, "marsh-draw-3");
      await page.locator('[data-stage="draft"]').waitFor();
      await sampleViewport(running, "Start to Draft");
    }
    for (const [width, height] of [
      [1440, 900],
      [1024, 700],
    ] as const) {
      await running.sizeWindow(width, height);
      const counts: Record<string, { frame: number; total: number }> = {};
      for (const stage of stages) {
        const tab = page.getByRole("tab", { name: stage, exact: true }).first();
        await tab.click();
        assert.equal(await tab.getAttribute("aria-selected"), "true");
        assert.equal(
          await page.locator(".workshop-shell").getAttribute("data-stage"),
          stage.toLowerCase(),
        );
        assert.equal((await agent.call("session.read", {})).state.stage, stage.toLowerCase());
        const { frame, total, controls } = await countControls(page);
        counts[stage] = { frame, total };
        assert.ok(
          frame <= 19,
          `${stage} ${width}px has ${frame} frame controls: ${controls.join(", ")}`,
        );
        if (mode === "host")
          await picture(running, `${stage.toLowerCase()}-${width}`, width, height);
        if (mode === "host" && stage === "Refine") {
          const partId = await partItems(page).first().getAttribute("data-part-id");
          assert.ok(partId);
          await selectPart(page, partId);
          await picture(running, `refine-selected-${width}`, width, height);
          if (visible) {
            await picture(running, `outliner-tree-${width}`, width, height);
            await page.locator("#viewport").press("Shift+F10");
            const menu = page.getByRole("menu", { name: "Part actions" });
            await menu.waitFor();
            await page.keyboard.press("ArrowDown");
            assert.ok(await menu.getByRole("menuitem", { name: "Keep shape in AI edits" }).count());
            await picture(running, `chip-menu-${width}`, width, height);
            await page.keyboard.press("Escape");
            await menu.waitFor({ state: "hidden" });
          }
          const highlight = await selectedPartItem(page)
            .locator(":scope > [data-slot=tree-label]")
            .evaluate((row) => {
              const { outlineColor, backgroundColor } = getComputedStyle(row);
              return { outlineColor, backgroundColor };
            });
          assert.equal(highlight.outlineColor, "rgb(56, 226, 255)");
          assert.notEqual(highlight.backgroundColor, "rgb(75, 58, 29)");
          await page.getByRole("button", { name: "Sculpt tools" }).click();
          await page.getByRole("button", { name: "Pull", exact: true }).click();
          await page
            .getByRole("button", { name: "Pull", exact: true })
            .waitFor({ state: "hidden" });
          assert.equal((await agent.call("session.read", {})).state.tool, "Pull");
          const selected = await countControls(page);
          assert.ok(selected.frame <= 19, JSON.stringify(selected));
          counts["Refine with Pull"] = { frame: selected.frame, total: selected.total };
          await picture(running, `refine-pull-${width}`, width, height);
          await page.getByRole("button", { name: "Transform tools" }).click();
          await page.getByRole("button", { name: "Select", exact: true }).click();
          await page
            .getByRole("button", { name: "Select", exact: true })
            .waitFor({ state: "hidden" });
          await page.locator("#viewport").click({ position: { x: 5, y: 100 } });
          assert.equal((await agent.call("session.read", {})).state.selection, null);
        }
      }
      console.log(`${mode} ${width}×${height} counts ${JSON.stringify(counts)}`);
    }
    if (mode === "host") {
      await page.keyboard.press("Alt+2");
      await page.locator('[data-stage="draft"]').waitFor();
      await quiet(agent);
      const collaboration = await agent.call("session.read", {});
      assert.ok(collaboration.state.stamp);
      const opened = await agent.call("session.act", {
        stamp: collaboration.state.stamp,
        steps: [{ ref: "Open agent chat", action: "press" }],
      });
      assert.equal(opened.completedSteps, 1, JSON.stringify(opened));
      assert.deepEqual(opened.requests, []);
      const closeChat = page.getByRole("button", { name: "Close chat", exact: true });
      await closeChat.click();
      await quiet(agent);
      const variation = await agent.call("session.act", {
        stamp: collaboration.state.stamp,
        steps: [{ ref: "Draw variation", action: "press" }],
      });
      assert.equal(variation.completedSteps, 1, JSON.stringify(variation));
      assert.deepEqual(variation.requests, []);
      const unapplied = await agent.call("inspect", {
        documentId: collaboration.state.stamp.documentId,
      });
      assert.equal(unapplied.revision, collaboration.state.stamp.revision);
      await page.getByRole("region", { name: "Drawn direction" }).waitFor();
    }
    await page.keyboard.press("Alt+3");
    await page.locator('[data-stage="refine"]').waitFor();
    const clipping = await page.evaluate(() => {
      const expected = [
        ".shell-header",
        ".shell-inspector",
        ".shell-view-controls",
        ".shell-presence [data-workshop-presence-state]",
      ];
      return expected.filter((selector) => {
        const element = document.querySelector(selector);
        const box = element?.getBoundingClientRect();
        return (
          !box ||
          box.width < 2 ||
          box.right > innerWidth + 1 ||
          (element?.scrollWidth ?? 0) > (element?.clientWidth ?? 0) + 1
        );
      });
    });
    assert.deepEqual(clipping, []);
    const workshopMenu = page.getByRole("button", { name: "Workshop menu", exact: true });
    if (mode === "host") {
      for (const status of [
        { phase: "ready", message: "Restart to apply the update." },
        { phase: "error", message: "The update could not be installed." },
      ] as const) {
        await running.notifyUpdate(status);
        await page.locator(`.shell-brand[data-update="${status.phase}"]`).waitFor();
        await page.getByText(status.message, { exact: true }).filter({ visible: true }).waitFor();
      }
      await running.notifyUpdate({ phase: "unmanaged", message: "Local build" });
    }
    await workshopMenu.click();
    const redo = page.getByRole("button", { name: "Redo", exact: true });
    await redo.waitFor();
    assert.equal(await redo.getAttribute("data-agent-hidden"), "");
    await page.getByRole("button", { name: "Revision history", exact: true }).click();
    await page.getByRole("button", { name: "Close history", exact: true }).waitFor();
    await page.getByRole("button", { name: "Close history", exact: true }).click();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Draft review", exact: true }).click();
    await page.getByRole("button", { name: "Disconnect Shell QA", exact: true }).waitFor();
    await page.getByText("The lock marks actions reserved for you", { exact: false }).waitFor();
    const accessView = (await agent.call("session.read", {})).snapshot;
    assert.ok(Array.isArray(accessView));
    assert.ok(
      accessView
        .filter(isJsonObject)
        .every(({ label }) => label !== "Allow direct agent edits" && label !== "Pair an agent"),
    );
    await page.keyboard.press("Escape");
    const fileMenu = page.getByRole("button", { name: "Character and file actions", exact: true });
    const saved = page.getByRole("button", { name: "Save character", exact: true });
    const open = page.getByRole("button", { name: "Open character", exact: true });
    await fileMenu.click();
    await saved.waitFor();
    assert.equal(await saved.getAttribute("data-agent-hidden"), "");
    assert.equal(await open.getAttribute("data-agent-hidden"), "");
    const fileView = (await agent.call("session.read", {})).snapshot;
    assert.ok(Array.isArray(fileView));
    assert.ok(
      fileView
        .filter(isJsonObject)
        .every(({ label }) => label !== "Save character" && label !== "Open character"),
    );
    await page.keyboard.press("Escape");
    await saved.waitFor({ state: "hidden" });
    assert.ok(await fileMenu.evaluate((button) => button === document.activeElement));
    await fileMenu.click();
    await saved.waitFor();
    await page.locator("#status").click();
    await saved.waitFor({ state: "hidden" });
    await fileMenu.click();
    await saved.waitFor();
    await page.keyboard.press("Alt+2");
    await saved.waitFor({ state: "hidden" });
    await page.keyboard.press("Alt+3");
    await page.getByRole("button", { name: "Command palette", exact: true }).click();
    await page.getByRole("combobox", { name: "Search workshop commands" }).fill("export");
    assert.match(
      await page.locator('[data-slot="command-item"]').first().innerText(),
      /^Export GLB\b/,
    );
    assert.match(await page.locator('[data-slot="command-item"]').first().innerText(), /Ctrl E/);
    assert.equal(
      await page
        .locator('[data-slot="command-item"]')
        .first()
        .locator("[data-workshop-lock]")
        .count(),
      1,
    );
    await page
      .getByRole("combobox", { name: "Search workshop commands" })
      .fill(">garment coverage");
    await page.getByText("Compare a proposal's game export", { exact: false }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Command palette" }).waitFor({ state: "hidden" });
    const beforeShading = (await agent.call("session.read", {})).state.camera;
    await page.getByRole("button", { name: "Command palette", exact: true }).click();
    await page.getByRole("combobox", { name: "Search workshop commands" }).fill("Cycle shading");
    await page.keyboard.press("Enter");
    await page.getByRole("dialog", { name: "Command palette" }).waitFor({ state: "hidden" });
    let afterShading = beforeShading;
    for (let attempt = 0; attempt < 10; attempt++) {
      afterShading = (await agent.call("session.read", {})).state.camera;
      if (JSON.stringify(afterShading) !== JSON.stringify(beforeShading)) break;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 50));
    }
    assert.ok(isJsonObject(beforeShading) && isJsonObject(afterShading));
    assert.notEqual(afterShading["shading"], beforeShading["shading"]);
    await quiet(agent);

    const session = await agent.call("session.read", { capture: true });
    assert.equal(session.state.stage, "refine");
    assert.ok(session.state.stamp && session.image);
    assert.equal(session.image.mediaType, "image/png");
    assert.ok(session.image.byteLength > 100);
    assert.ok(Array.isArray(session.snapshot));
    const snapshot = session.snapshot.filter(isJsonObject);
    assert.ok(snapshot.some((item) => item["label"] === "Character name"));
    const { result } = await agent.call("session.query", { query: { text: "Character name" } });
    assert.ok(
      Array.isArray(result) &&
        result.filter(isJsonObject).some((item) => item["label"] === "Character name"),
    );
    assert.ok(
      !snapshot.some(
        (item) =>
          typeof item["label"] === "string" &&
          /^(Undo|Redo|Save character|Workshop presence)/.test(item["label"]),
      ),
    );
    const rail = snapshot.find((item) => item["label"] === "Workshop stages");
    assert.ok(rail && typeof rail["ref"] === "string");
    const refused = await agent.call("session.act", {
      stamp: session.state.stamp,
      steps: [{ ref: rail["ref"], action: "setValue", args: ["Test"] }],
    });
    assert.equal(refused.completedSteps, 0);
    assert.equal((await agent.call("session.read", {})).state.stage, "refine");
    const camera = await agent.call("session.act", {
      stamp: session.state.stamp,
      steps: [
        { ref: "Camera angles", action: "press" },
        { ref: "Side camera", action: "press" },
      ],
    });
    assert.equal(camera.completedSteps, 2, JSON.stringify(camera));
    assert.deepEqual(camera.requests, []);

    if (mode === "host") {
      await selectPart(page, "p-body");
      await page.getByRole("button", { name: "Request artwork", exact: true }).click();
      const direction = page.getByRole("textbox", { name: "Direction", exact: true });
      await direction.waitFor();
      assert.ok(await direction.evaluate((element) => element === document.activeElement));
      await page.getByRole("button", { name: "Parts (1)", exact: true }).waitFor();
      await page.getByRole("button", { name: "Add editor view" }).click();
      await page.getByText(/^Whole · \d+×\d+$/).waitFor();
      await picture(running, "review-artwork-1024", 1024, 700);
      await running.sizeWindow(1440, 900);
      await picture(running, "review-artwork-1440", 1440, 900);
      await running.sizeWindow(1024, 700);
      await page.getByRole("button", { name: "Close chat" }).click();
      await page.locator("#viewport").click({ position: { x: 5, y: 100 } });
      await quiet(agent);
      const title = "Shell draft name";
      const act = await agent.call("session.act", {
        stamp: session.state.stamp,
        intent: "draft",
        steps: [
          { ref: "Character name", action: "setValue", args: [title] },
          { ref: "Camera angles", action: "press" },
        ],
      });
      assert.equal(act.status, "completed", JSON.stringify(act));
      assert.equal(act.completedSteps, 2, JSON.stringify(act));
      await page.keyboard.press("Escape");
      assert.equal(act.requests.length, 1, JSON.stringify(act));
      assert.ok(act.draftId, JSON.stringify(act));
      await page.locator("[data-workshop-draft-bar]").waitFor();
      await sampleViewport(running, "Draft arrival");
      const current = await agent.call("current", { documentId: session.state.stamp.documentId });
      assert.notEqual(current.document?.label, title, "the name is only in the draft");
      await page.locator("[data-workshop-draft-bar]").waitFor();
      assert.equal(
        await page.getByRole("textbox", { name: "Character name", exact: true }).inputValue(),
        current.document?.label,
      );
      assert.equal(await page.getByRole("button", { name: "Apply name" }).isDisabled(), true);
      await page
        .locator(".shell-draft-changes dl")
        .first()
        .locator("output")
        .getByText(title)
        .waitFor();
      const withDraft = await countControls(page);
      assert.ok(withDraft.frame <= 19, JSON.stringify(withDraft));
      const compareHint = page.getByText("B compare", { exact: true });
      await compareHint.waitFor();
      await page.getByRole("button", { name: "Discard draft" }).waitFor();
      await picture(running, "review-draft-bar-1024", 1024, 700);
      await page.getByRole("button", { name: "Adjust draft", exact: true }).click();
      const notes = page.getByRole("textbox", { name: "Refinement notes" });
      await notes.fill("Keep the crest.");
      await notes.press("b");
      assert.equal(await page.getByText("Showing current", { exact: true }).count(), 0);
      const beforeTyping = (
        await agent.call("current", { documentId: session.state.stamp.documentId })
      ).revision;
      await notes.press("Control+z");
      assert.equal(
        (await agent.call("current", { documentId: session.state.stamp.documentId })).revision,
        beforeTyping,
      );
      for (const [width, height] of [
        [1024, 700],
        [1440, 900],
      ] as const) {
        await running.sizeWindow(width, height);
        await page.waitForFunction(() => {
          const drawer = document.querySelector(".shell-chat")?.getBoundingClientRect();
          const bar = document.querySelector("[data-workshop-draft-bar]")?.getBoundingClientRect();
          return !!drawer && !!bar && drawer.height > 0 && drawer.bottom <= bar.top;
        });
        for (const label of ["Accept draft", "Draft options"])
          await page.getByRole("button", { name: label, exact: true }).click({ trial: true });
        await picture(running, `review-draft-with-chat-${width}`, width, height);
      }
      await page.getByRole("button", { name: "Close chat" }).click();
      await page.getByRole("button", { name: "Adjust draft", exact: true }).focus();
      await page.keyboard.down("b");
      await page.getByText("Showing current", { exact: true }).waitFor();
      await picture(running, "review-showing-current-1440", 1440, 900);
      await page.keyboard.up("b");
      await compareHint.waitFor();
      await picture(running, "review-draft-bar-1440", 1440, 900);
      await running.sizeWindow(1024, 700);
      await page.getByRole("button", { name: "Draft options" }).click();
      await page.getByRole("button", { name: "Keep as alternate", exact: true }).waitFor();
      await page.getByRole("button", { name: "Export refinement", exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Accept draft" }).evaluate((button) => {
        if (button instanceof HTMLButtonElement) button.click();
      });
      await page.locator("[data-workshop-draft-bar]").waitFor();
      await picture(running, "draft-pending-1024", 1024, 700);
      await running.sizeWindow(1440, 900);
      await picture(running, "draft-pending-1440", 1440, 900);
      await page.getByRole("button", { name: "Draft options" }).click();
      await picture(running, "collaboration-draft-menu", 1440, 900);
      await page.getByRole("button", { name: "Compare side by side", exact: true }).click();
      const compare = page.getByRole("dialog", { name: "Compare draft" });
      await compare.waitFor();
      await compare
        .locator("img")
        .evaluateAll((images) =>
          Promise.all(
            images.filter((img) => img instanceof HTMLImageElement).map((img) => img.decode()),
          ),
        );
      await page.keyboard.press("Escape");
      await compare.waitFor({ state: "hidden" });
      const mark = page
        .locator(".shell-timeline")
        .getByRole("button", { name: /drafted: Rename → Shell draft name/i });
      await mark.focus();
      await picture(running, "review-agent-lane-1440", 1440, 900);
      await mark.press("Enter");
      await page.getByRole("button", { name: "Close history", exact: true }).waitFor();
      await picture(running, "collaboration-timeline", 1440, 900);
      await page.getByRole("button", { name: "Close history", exact: true }).click();
      await page.keyboard.press("Escape");
    }

    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      const pick = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`Missing ${selector}`);
        return getComputedStyle(element);
      };
      const canvas = document.querySelector<HTMLCanvasElement>("#viewport canvas");
      const context = canvas?.getContext("webgl2");
      const debug = context?.getExtension("WEBGL_debug_renderer_info");
      return {
        body: pick("body").fontFamily,
        rail: pick(".shell-stage-rail [aria-selected=true]").fontFamily,
        inspector: pick(".shell-inspector [aria-selected=true]").fontFamily,
        console: pick("#status").fontFamily,
        selected: getComputedStyle(
          document.querySelector(".shell-stage-rail [aria-selected=true]") ?? document.body,
          "::before",
        ).backgroundColor,
        loaded: [...document.fonts]
          .filter((face) => face.status === "loaded")
          .map((face) => face.family),
        canvasCount: document.querySelectorAll("#viewport canvas").length,
        renderer: debug ? String(context?.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : null,
      };
    });
    assert.match(fonts.body, /^Barlow\b/);
    assert.match(fonts.rail, /^Bungee\b/);
    assert.match(fonts.inspector, /Barlow Condensed/);
    assert.match(fonts.console, /JetBrains Mono/);
    assert.equal(fonts.selected, "rgb(77, 255, 154)");
    for (const family of ["Barlow", "Bungee", "Barlow Condensed", "JetBrains Mono"])
      assert.ok(fonts.loaded.includes(family), JSON.stringify(fonts));
    assert.equal(fonts.canvasCount, 1);
    assert.ok(
      fonts.renderer && !/swiftshader|software|llvmpipe/i.test(fonts.renderer),
      JSON.stringify(fonts),
    );
    const gpu = await running.browser.newBrowserCDPSession();
    const info: unknown = await gpu.send("SystemInfo.getInfo");
    assert.ok(JSON.stringify(info).includes('"gpu_compositing":"enabled"'), "hardware compositing");
    assert.deepEqual(await observed(), { requests: [], violations: [] });
    assert.deepEqual(problems, []);
    if (visible && mode === "host") {
      await running.sizeWindow(1440, 900);
      await tab(page, "Start");
      await press(page, "Choose Creature");
      await choose(page, "Creature family", "grazer");
      await page.getByLabel("Starting seed", { exact: true }).fill("42");
      await press(page, "Create creature");
      await page.locator('[data-stage="draft"]').waitFor();
      await tab(page, "Body plan");
      await section(page, "Limb groups");
      await press(page, "Add limb group");
      await expect(page.locator("#status")).toContainText("Add leg group");
      await tab(page, "Refine");
      await selectPart(page, await namedPart(page, /^right leg 3 thigh$/i));
      const viewport = page.locator("#viewport");
      await viewport.press("Shift+F10");
      await page.getByRole("menu", { name: "Part actions" }).waitFor();
      await page.getByRole("menuitem", { name: "Edit limb group", exact: true }).click();
      await page.locator('[data-inspector-section="family-limbs"] :focus').waitFor();
      await expect(page.getByRole("combobox", { name: "Limb group", exact: true })).toContainText(
        /[2-9]\. Leg/,
      );
      const limbs = await countControls(page);
      assert.ok(limbs.frame <= 19, JSON.stringify(limbs));
      console.log("Family Draft limb group", limbs);
      await picture(running, "family-limb-group-landing", 1440, 900);
      await viewport.press("Shift+F10");
      await page.getByRole("menuitem", { name: "Edit creature coat", exact: true }).click();
      await page.getByRole("button", { name: "Colours", exact: true }).waitFor();
      await page.getByRole("button", { name: "Pattern", exact: true }).waitFor();
      await page.getByRole("button", { name: "Markings", exact: true }).waitFor();
      console.log("Family Refine coat", await countControls(page));
      await picture(running, "family-split-coat", 1440, 900);
      await viewport.press("Shift+F10");
      await page.getByRole("menuitem", { name: "Painted edit", exact: true }).click();
      await page.getByRole("group", { name: "Painted edit brief" }).waitFor();
      const paint = page.getByRole("combobox", { name: "Painted edit", exact: true });
      await expect(paint).toContainText("Redesign this part");
      await paint.click();
      await expect(page.getByRole("option", { name: /requires a painted part/ })).toBeDisabled();
      await page.getByRole("option", { name: "Fit an isolated garment to this part" }).click();
      await expect(paint).toContainText("Fit an isolated garment");
      await press(page, "Close chat");
      await page.getByRole("tab", { name: "Start", exact: true }).first().click();
      await page.keyboard.press("H");
      await page.getByRole("button", { name: "Create human" }).waitFor();
      await page.getByLabel("Starting seed").fill("4242");
      await page.getByLabel("Starting seed").blur();
      await page.keyboard.press("Enter");
      await page.locator('[data-stage="draft"]').waitFor();
      await page.getByRole("tab", { name: "Refine", exact: true }).first().click();
      await partItems(page).first().waitFor({ state: "attached" });
      assert.equal(await partItems(page).count(), 52);
      await quiet(agent);
      const { state, snapshot } = await agent.call("session.read", {});
      assert.ok(isJsonArray(snapshot) && snapshot.length < 100);
      const tree = snapshot.find(
        (entry) =>
          isJsonObject(entry) && entry["component"] === "tree" && entry["label"] === "Parts",
      );
      assert.ok(isJsonObject(tree) && isJsonArray(tree["items"]) && tree["items"].length === 52);
      const expanded = await agent.call("session.act", {
        stamp: state.stamp,
        intent: "look",
        steps: [{ ref: "Parts", action: "expandAll" }],
      });
      assert.equal(expanded.completedSteps, 1, JSON.stringify(expanded));
      const open = (await agent.call("session.read", {})).snapshot;
      assert.ok(isJsonArray(open) && open.length < 100);
      console.log(
        `52-part human Refine snapshot ${snapshot.length} entries collapsed, ${open.length} expanded`,
      );
      await tab(page, "Wear");
      await choose(page, "Base outfit", "Work clothes");
      await quiet(agent);
      const outfit = (await agent.call("session.read", {})).state.stamp;
      assert.ok(outfit);
      const wardrobe = await agent.call("session.act", {
        stamp: outfit,
        intent: "draft",
        steps: [{ ref: "Base outfit", action: "setValue", args: ["Pressure suit"] }],
      });
      assert.equal(wardrobe.requests.length, 1, JSON.stringify(wardrobe));
      await page
        .getByRole("heading", { name: "Draft · Wear Pressure suit", exact: true })
        .waitFor();
      await expect(
        page.getByRole("combobox", { name: "Base outfit", exact: true }),
      ).toHaveAttribute("data-state", "draft");
      const outfitChange = page
        .locator(".shell-draft-changes dl")
        .first()
        .getByText("Base outfit", { exact: true });
      assert.match(
        await outfitChange.locator("..").innerText(),
        /Work clothes\s*→\s*Pressure suit/,
      );
      await running.sizeWindow(1024, 700);
      await picture(running, "family-plain-language-draft", 1024, 700);
      await press(page, "Discard draft");
      await section(page, "Garments");
      await press(page, "Cut garment");
      await section(page, "Layers");
      await page
        .getByRole("button", { name: "Cut garment", exact: true })
        .waitFor({ state: "hidden" });
      await page.getByRole("combobox", { name: "Visibility", exact: true }).waitFor();
      await running.sizeWindow(1440, 900);
      await page.getByRole("button", { name: "Apply layer", exact: true }).scrollIntoViewIfNeeded();
      const wear = await countControls(page);
      assert.ok(wear.frame <= 19, JSON.stringify(wear));
      console.log("Family Refine Wear", wear);
      await picture(running, "family-wear-layers", 1440, 900);
      const picker = characterPicker(page);
      const characters = await picker.evaluate((select: HTMLSelectElement) =>
        Array.from(select.options, ({ value }) => value).filter(Boolean),
      );
      for (const character of characters) {
        await picker.selectOption(character);
        await expect
          .poll(async () => (await agent.call("session.read", {})).state.stamp?.documentId)
          .toBe(character);
        await tab(page, "Test");
      }
    }
    await page.getByRole("tab", { name: "Test", exact: true }).first().click();
    console.log(
      `${mode}: five stages, ready gate, local fonts and ui-sdk styles, live session, zero CSP violations or network requests. ${fonts.renderer}`,
    );
  } finally {
    agent.close();
    await agent.closed;
  }
}

try {
  let running: Running | undefined;
  const problems: string[] = [];
  try {
    running = await launchEditor(
      resolve(executable),
      ["--project", directory, "--create", "--force-device-scale-factor=1"],
      userData,
      env,
      problems,
      undefined,
      visible,
    );
    await verify(running, "host", problems);
  } finally {
    await running?.close();
  }
  const host = await openWorkshop({ directory });
  assert.equal(host.mode, "host");
  running = undefined;
  try {
    running = await launchEditor(
      resolve(executable),
      ["--project", directory, "--force-device-scale-factor=1"],
      userData,
      env,
      problems,
      undefined,
      visible,
    );
    await verify(running, "attached", problems);
  } finally {
    try {
      await running?.close();
    } finally {
      await host.close();
    }
  }
  running = await launchEditor(
    resolve(executable),
    ["--project", directory, "--force-device-scale-factor=2"],
    userData,
    env,
    problems,
    undefined,
    visible,
  );
  try {
    const agent = await pairAgent(running.page, "capture");
    try {
      await captureAtTwoX(running.page, agent);
      assert.deepEqual(problems, []);
    } finally {
      agent.close();
      await agent.closed;
    }
  } finally {
    await running.close();
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
