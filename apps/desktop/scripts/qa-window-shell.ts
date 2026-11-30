import {
  pickCharacter,
  characterChoices,
  choose,
  createCreature,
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
import { countControls } from "./window-controls.js";
import { auditDesign } from "./design-audit.js";
import { measureLayout } from "./layout-audit.js";
import { generatedCreature } from "@irudd/character/creature";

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
const fixedControlCounts = [7, 14, 15, 15, 14];
const fixedSlots = [
  ".shell-header",
  ".shell-stage-context",
  ".shell-brand",
  ".shell-character-title",
  ".shell-stage-rail",
  ".shell-history-actions > button:first-child",
] as const;

function headerBoxes(page: Page) {
  return page.evaluate(
    (selectors) =>
      selectors.map((selector) => {
        const box = document.querySelector(selector)?.getBoundingClientRect();
        if (!box) throw new Error(`Missing ${selector}`);
        return [box.x, box.y, box.width, box.height];
      }),
    fixedSlots,
  );
}

function nextPaint(page: Page) {
  return page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      }),
  );
}

async function picture(running: Running, name: string, width: number, height: number) {
  const clip = { x: 0, y: 0, width, height };
  if (!visible) {
    await running.capture({ x: 0, y: 0, width: 1, height: 1 });
    await nextPaint(running.page);
  }
  const bytes = await running.capture(clip);
  assert.equal(bytes.subarray(1, 4).toString(), "PNG");
  writeFileSync(join(shots, `${name}.png`), bytes);
}

function viewportPixels(page: Page, bytes: Buffer) {
  return page.evaluate(async (png) => {
    const img = new Image();
    img.src = "data:image/png;base64," + png;
    await img.decode();
    const context = new OffscreenCanvas(img.width, img.height).getContext("2d");
    if (!context) throw new Error("The viewport capture needs a 2D sampler.");
    context.drawImage(img, 0, 0);
    const { data } = context.getImageData(0, 0, img.width, img.height);
    let nonBlack = 0;
    let darkest = 255;
    let brightest = 0;
    for (let at = 0; at < data.length; at += 4) {
      const lightness = ((data[at] ?? 0) + (data[at + 1] ?? 0) + (data[at + 2] ?? 0)) / 3;
      if (lightness > 18) nonBlack++;
      darkest = Math.min(darkest, lightness);
      brightest = Math.max(brightest, lightness);
    }
    return { lit: nonBlack / (data.length / 4), contrast: brightest - darkest };
  }, bytes.toString("base64"));
}

async function sampleViewport(running: Running, label: string, frames = 1) {
  const canvas = running.page.locator("#viewport canvas");
  const result = await canvas.evaluate((node) => {
    const first: unknown = Reflect.get(window, "qaWorkshopCanvas");
    const bounds = node.getBoundingClientRect();
    return {
      same: node === first,
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
    };
  });
  assert.ok(result.same && result.width > 0 && result.height > 0, JSON.stringify(result));
  const bounds = result;
  const clip = {
    x: Math.floor(bounds.x + bounds.width * 0.4),
    y: Math.floor(bounds.y + bounds.height * 0.35),
    width: Math.floor(bounds.width * 0.2),
    height: Math.floor(bounds.height * 0.3),
  };
  const samples: Buffer[] = [];
  for (let index = 0; index < frames; index++) {
    if (index || !visible) await nextPaint(running.page);
    samples.push(await running.capture(clip));
  }
  const lit = [];
  for (const [index, bytes] of samples.entries()) {
    const pixels = await viewportPixels(running.page, bytes);
    assert.ok(
      pixels.lit > 0.1 && pixels.contrast >= 12,
      `${label} frame ${index + 1} was blank (${pixels.lit.toFixed(3)} lit pixels, ${pixels.contrast.toFixed(1)} range)`,
    );
    lit.push(`${Math.round(pixels.lit * 100)}%`);
  }
  console.log(
    `${label}: same canvas, ${Math.round(result.width)}×${Math.round(result.height)}, ${lit.join(", ")} lit pixels`,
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
  assert.ok(
    (await viewportPixels(page, (await readSessionImage(agent, image.id)).bytes)).lit > 0.1,
  );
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
  const [initialWidth, initialHeight] =
    mode === "host" ? ([1440, 900] as const) : ([1024, 700] as const);
  await running.sizeWindow(initialWidth, initialHeight);
  page.setDefaultTimeout(20_000);
  await page.addInitScript((selectors) => {
    const observer = new MutationObserver(() => {
      const boxes = selectors.map((selector) =>
        document.querySelector(selector)?.getBoundingClientRect(),
      );
      if (boxes.some((box) => !box)) return;
      if (!document.body.matches("[data-ready=true]")) {
        Reflect.set(
          window,
          "qaLoadingHeader",
          boxes.map((box) => box && [box.x, box.y, box.width, box.height]),
        );
      }
      observer.disconnect();
    });
    observer.observe(document, { subtree: true, childList: true });
  }, fixedSlots);
  const observed = await running.observeReload();
  const loadedHeader = await headerBoxes(page);
  assert.deepEqual(
    await page.evaluate((): unknown => Reflect.get(window, "qaLoadingHeader")),
    loadedHeader,
    "Fixed header slots during editor startup",
  );
  assert.match(
    (await page.locator("[data-workshop-revision]").textContent()) ?? "",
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
    await page.evaluate(() => {
      for (const [key, selector] of [
        ["qaWorkshopCanvas", "#viewport canvas"],
        ["qaWorkshopHeader", ".shell-header"],
        ["qaWorkshopTools", ".shell-tool-rail"],
      ] as const) {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`Missing ${selector}`);
        Reflect.set(window, key, element);
      }
    });
    const versionReady = page.getByRole("region", { name: "Version ready" });
    const readyMessage = "A new version of Irudd Workshop is ready. Restart to use it.";
    let readyAt = 0;
    if (mode === "host") {
      const cardLayout = await page
        .getByRole("group", { name: "New character" })
        .getByRole("button")
        .evaluateAll((cards) =>
          cards.map((card) => {
            const box = card.getBoundingClientRect();
            const title = card.querySelector("strong")?.getBoundingClientRect();
            const description = card.querySelector("small")?.getBoundingClientRect();
            return (
              !!title &&
              !!description &&
              title.top >= box.top &&
              title.bottom <= description.top &&
              description.bottom <= box.bottom
            );
          }),
        );
      assert.deepEqual(cardLayout, [true, true, true], "Start cards contain both lines of copy");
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
      await expect(page.locator("[data-current-character]")).toContainText("marsh-draw-3");
      await sampleViewport(running, "Start to Draft");
      assert.deepEqual(await headerBoxes(page), loadedHeader);
      const undo = page.getByRole("button", { name: "Undo", exact: true });
      await expect(undo).toBeDisabled();
      await expect(undo).toHaveAccessibleDescription("No edits to undo.");
      await expect(undo).toHaveAttribute("title", "No edits to undo.");
      await expect(page.locator(".shell-stage-subject")).toHaveText("SubjectWhole character");
      await expect(page.getByRole("button", { name: "Handles", exact: true })).toHaveCount(0);
      await running.notifyUpdate({
        phase: "ready",
        message: readyMessage,
        next: "8123ac4de3b1",
      });
      await expect(versionReady.getByText(readyMessage, { exact: true })).toBeVisible();
      const restart = versionReady.getByRole("button", { name: "Restart", exact: true });
      await expect(restart).toBeEnabled();
      await expect(restart).toHaveAttribute("data-tier", "2");
      await expect(
        page
          .getByRole("region", { name: "Notifications" })
          .getByText(readyMessage, { exact: true }),
      ).toHaveCount(0);
      readyAt = performance.now();
      await picture(running, "update-ready-1440", 1440, 900);
    }
    const active = (await agent.call("session.read", {})).state.stamp;
    assert.ok(active);
    const { document: character } = await agent.call("current", { documentId: active.documentId });
    assert.ok(character);
    const hasHandles = generatedCreature(character);
    for (const [width, height] of [
      [1440, 900],
      [1024, 700],
    ] as const) {
      await running.sizeWindow(width, height);
      const boxes = await headerBoxes(page);
      assert.equal(boxes[0]?.[3], 56);
      assert.equal(boxes[1]?.[3], 30);
      const counts: Record<string, number> = {};
      for (const [index, stage] of stages.entries()) {
        const tab = page.getByRole("tab", { name: stage, exact: true }).first();
        await tab.click();
        if (stage !== "Start")
          await sampleViewport(running, `${mode} to ${stage} at ${width}×${height}`, 3);
        assert.deepEqual(await headerBoxes(page), boxes, `${stage} at ${width}×${height}`);
        assert.ok(
          await page.evaluate(
            () =>
              Reflect.get(window, "qaWorkshopHeader") === document.querySelector(".shell-header") &&
              Reflect.get(window, "qaWorkshopTools") ===
                document.querySelector(".shell-tool-rail") &&
              Reflect.get(window, "qaWorkshopCanvas") ===
                document.querySelector("#viewport canvas"),
          ),
          `${stage} must keep the same header, tool rail and canvas`,
        );
        const chrome = page.locator(".shell-header, .shell-stage-context, .shell-tool-rail");
        const fixedControls = chrome
          .getByRole("button")
          .or(chrome.getByRole("tab"))
          .or(chrome.getByRole("radio"));
        const handles = hasHandles && (stage === "Draft" || stage === "Refine");
        await expect(fixedControls).toHaveCount((fixedControlCounts[index] ?? 0) + Number(handles));
        const joints = page
          .getByRole("group", { name: "Stage context" })
          .getByRole("button", { name: "Joints", exact: true });
        if (stage === "Test") {
          const pressed = await joints.getAttribute("aria-pressed");
          await joints.click();
          await expect(joints).toHaveAttribute(
            "aria-pressed",
            pressed === "true" ? "false" : "true",
          );
          await joints.click();
          if (pressed) await expect(joints).toHaveAttribute("aria-pressed", pressed);
        } else {
          await expect(joints).toBeHidden();
        }
        assert.equal(await tab.getAttribute("aria-selected"), "true");
        assert.equal(
          await page.locator(".workshop-shell").getAttribute("data-stage"),
          stage.toLowerCase(),
        );
        assert.equal((await agent.call("session.read", {})).state.stage, stage.toLowerCase());
        const stageLabel = page
          .getByRole("tab", { name: stage, exact: true, selected: true })
          .locator(":scope > span");
        assert.ok(
          await stageLabel.evaluate((label) => label.scrollWidth <= label.clientWidth + 1),
          `${stage} label at ${width} px should fit`,
        );
        if (stage === "Draft" || stage === "Export") {
          const overlapping = await page
            .getByRole("toolbar", { name: "Action deck" })
            .getByRole("button")
            .evaluateAll((buttons) => {
              const viewport = document.querySelector(".shell-viewport")?.getBoundingClientRect();
              const inspector = document.querySelector(".shell-inspector")?.getBoundingClientRect();
              if (!viewport) throw new Error("Missing action deck viewport");
              const right = inspector?.width
                ? Math.min(viewport.right, inspector.left)
                : viewport.right;
              return buttons
                .filter((button) => {
                  const box = button.getBoundingClientRect();
                  return box.width && (box.left < viewport.left || box.right > right);
                })
                .map((button) => button.textContent?.trim());
            });
          assert.deepEqual(overlapping, [], `${stage} action deck at ${width}×${height}`);
        }
        const controls = await countControls(page, true);
        counts[stage] = controls.total;
        conformance.push(
          ...(await auditDesign(
            page,
            `${mode} ${width}×${height} ${stage}`,
            controls.targets ?? [],
          )),
        );
        if (mode === "host")
          await picture(running, `${stage.toLowerCase()}-${width}`, width, height);
        if (mode === "host" && stage === "Draft") {
          for (const name of ["Camera angles", "Transform tools", "Workshop panels"]) {
            await press(page, name);
            await page.getByRole("menu", { name, exact: true }).waitFor();
            const measured = await measureLayout(page);
            assert.ok(measured.startRows > 0);
            conformance.push(
              ...measured.failures.map((failure) => `${name} at ${width}px: ${failure}`),
            );
            await page.keyboard.press("Escape");
          }
        }
        if (mode === "host" && stage === "Export") {
          await page.keyboard.press("Control+k");
          await page.getByRole("dialog", { name: "Everything drawer" }).waitFor();
          await picture(running, `everything-drawer-${width}`, width, height);
          await page.keyboard.press("Escape");
          const presence = page.getByRole("button", { name: /Workshop presence and access/ });
          await presence.click();
          await page.getByRole("button", { name: "Connect Claude Code / Codex" }).waitFor();
          const access = page.getByRole("dialog", { name: "Workshop access", exact: true });
          const bounds = await access.evaluate((panel) => {
            const rect = panel.getBoundingClientRect();
            const title = panel.querySelector("[data-slot=popover-title]");
            const body = panel.querySelector<HTMLElement>("[data-workshop-popover-body]");
            if (!title || !body) throw new Error("Workshop access needs a title and scroll body.");
            const top = title.getBoundingClientRect().top;
            body.scrollTop = body.scrollHeight;
            const fixedTitle = top === title.getBoundingClientRect().top;
            body.scrollTop = 0;
            return { fixedTitle, fits: rect.top >= 0 && rect.bottom <= innerHeight };
          });
          assert.deepEqual(bounds, { fixedTitle: true, fits: true });
          await picture(running, `agent-presence-${width}`, width, height);
          await page.keyboard.press("Escape");
        }
        if (mode === "host" && stage === "Refine") {
          await page.getByText("Click a part to shape it", { exact: true }).waitFor();
          const addPart = page.getByRole("button", { name: "Add part", exact: true });
          await addPart.click();
          const shape = page.getByRole("combobox", { name: "New part shape", exact: true });
          await shape.waitFor();
          await addPart.click();
          await shape.waitFor({ state: "hidden" });
          assert.equal(
            (await countControls(page)).controls.includes("Selected part controls"),
            false,
          );
          const partId = await partItems(page).first().getAttribute("data-part-id");
          assert.ok(partId);
          await selectPart(page, partId);
          const name = await selectedPartItem(page)
            .locator(":scope > [data-slot=tree-label] > .core-tree-name")
            .innerText();
          await expect(
            page.locator(".shell-stage-subject [data-workshop-static-tag]"),
          ).toContainText("· Part");
          await expect(
            page.locator(".shell-stage-subject [data-workshop-static-tag]"),
          ).toContainText(name.trim());
          assert.equal(await page.locator("#outliner").isVisible(), false);
          await picture(running, `refine-selected-${width}`, width, height);
          if (visible) {
            await page.locator("#viewport").press("o");
            await page.locator("#outliner").waitFor();
            await page.locator(".shell-inspector").waitFor();
            await picture(running, `outliner-tree-${width}`, width, height);
            await page.locator("#viewport").press("o");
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
              const probe = document.createElement("span");
              row.append(probe);
              probe.style.color = "var(--person)";
              const person = getComputedStyle(probe).color;
              probe.style.color = "var(--surface-hover)";
              const hover = getComputedStyle(probe).color;
              probe.remove();
              return { outlineColor, backgroundColor, person, hover };
            });
          assert.equal(highlight.outlineColor, highlight.person);
          assert.equal(highlight.backgroundColor, highlight.hover);
          await page.getByRole("button", { name: "Sculpt tools" }).click();
          await page.getByRole("menuitemradio", { name: "Pull", exact: true }).click();
          await page
            .getByRole("menuitemradio", { name: "Pull", exact: true })
            .waitFor({ state: "hidden" });
          assert.equal((await agent.call("session.read", {})).state.tool, "Pull");
          const selected = await countControls(page);
          counts["Refine with Pull"] = selected.total;
          await picture(running, `refine-pull-${width}`, width, height);
          await page.getByRole("button", { name: "Transform tools" }).click();
          await page.getByRole("menuitemradio", { name: "Select", exact: true }).click();
          await page
            .getByRole("menuitemradio", { name: "Select", exact: true })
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
    assert.deepEqual(
      clipping.filter((selector) => selector !== ".shell-inspector"),
      [],
    );
    if (!(await page.locator(".shell-inspector").isVisible())) {
      await page.locator("#viewport").press("i");
      await page.locator(".shell-inspector").waitFor();
    }
    const workshopMenu = page.getByRole("button", { name: "Workshop menu", exact: true });
    if (mode === "host") {
      await new Promise((done) =>
        setTimeout(done, Math.max(0, 30_000 - (performance.now() - readyAt))),
      );
      await expect(versionReady).toBeVisible();
      await expect(page.locator(".shell-brand")).toHaveAttribute("data-update", "ready");
      await expect(
        page
          .getByRole("region", { name: "Notifications" })
          .getByText(readyMessage, { exact: true }),
      ).toHaveCount(0);
      await versionReady.getByRole("button", { name: "Restart", exact: true }).click();
      const failed = page.getByRole("region", { name: "Update failed" });
      await expect(failed.getByRole("alert")).toContainText("No update is ready.");
      const failure = "The update could not be installed.";
      await running.notifyUpdate({ phase: "error", message: failure });
      await expect(failed.getByRole("alert")).toContainText(failure);
      await expect(failed.locator("[data-tone=error] [data-workshop-message-icon]")).toHaveText(
        "×",
      );
      await expect(failed.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();
      await expect(workshopMenu.locator(".shell-brand-update")).toHaveText("×");
      await picture(running, "update-failed-1024", 1024, 700);
      await workshopMenu.click();
      const brandMenu = page.getByRole("dialog", { name: "Irudd Workshop" });
      await expect(workshopMenu).toHaveAttribute("aria-haspopup", "dialog");
      await expect(workshopMenu.locator("[data-workshop-chevron]")).toBeVisible();
      await expect(workshopMenu).toHaveCSS("border-top-width", "1px");
      await expect(workshopMenu).toHaveCSS("box-shadow", /3px 4px 0px/);
      await expect(brandMenu.getByRole("button", { name: "Retry update" })).toBeVisible();
      await expect(brandMenu.getByText(/^Graphics device/)).toBeVisible();
      await expect(brandMenu.getByRole("button", { name: "Everything drawer" })).toBeVisible();
      await expect(brandMenu.getByRole("button", { name: "Revision history" })).toBeVisible();
      await expect(brandMenu).toHaveCSS("flex-direction", "column");
      await expect(brandMenu).toHaveCSS("flex-wrap", "nowrap");
      await picture(running, "brand-menu-1024", 1024, 700);
      await page.keyboard.press("Escape");
      await running.notifyUpdate({ phase: "unmanaged", message: "Local build" });
    }
    const redo = page.getByRole("button", { name: "Redo", exact: true });
    await redo.waitFor();
    assert.equal(await redo.getAttribute("data-agent-hidden"), "");
    await workshopMenu.click();
    await page.getByRole("button", { name: "Revision history", exact: true }).click();
    await page.getByRole("button", { name: "Close history", exact: true }).waitFor();
    await page.getByRole("button", { name: "Close history", exact: true }).click();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /Workshop presence and access/ }).click();
    await page.getByRole("button", { name: "Disconnect Shell QA", exact: true }).waitFor();
    await page.getByRole("switch", { name: "Agent edits need your approval" }).waitFor();
    const accessView = (await agent.call("session.read", {})).snapshot;
    assert.ok(Array.isArray(accessView));
    assert.ok(
      accessView
        .filter(isJsonObject)
        .every(
          ({ label }) =>
            label !== "Agent edits need your approval" && label !== "Other agents (advanced)",
        ),
    );
    await page.keyboard.press("Escape");
    await tab(page, "Start");
    const open = page.getByRole("button", { name: "Open character…", exact: true });
    await open.waitFor();
    const fileView = (await agent.call("session.read", {})).snapshot;
    assert.ok(Array.isArray(fileView));
    assert.ok(
      fileView
        .filter(isJsonObject)
        .every(({ label }) => label !== "Save character" && label !== "Open character…"),
    );
    await tab(page, "Refine");
    await open.waitFor({ state: "hidden" });
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: "Search workshop commands" }).fill("export");
    await page.getByRole("button", { name: "Files", exact: true }).click();
    const exportGlb = page.getByRole("option", { name: /Export GLB/ }).first();
    assert.match(await exportGlb.innerText(), /Ctrl\+E/);
    assert.equal(await exportGlb.getAttribute("aria-description"), "Only you");
    assert.equal(await exportGlb.locator("[data-workshop-lock]").count(), 0);
    assert.equal(
      await page.getByRole("option", { name: /Check file/ }).getAttribute("data-navigation"),
      "",
    );
    await page
      .getByRole("combobox", { name: "Search workshop commands" })
      .fill(">garment coverage");
    await page.getByRole("option", { name: /Compare a proposal's game export/ }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Everything drawer" }).waitFor({ state: "hidden" });
    const beforeShading = (await agent.call("session.read", {})).state.camera;
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: "Search workshop commands" }).fill("Cycle shading");
    await page.keyboard.press("Enter");
    await page.getByRole("dialog", { name: "Everything drawer" }).waitFor({ state: "hidden" });
    let afterShading = beforeShading;
    for (let attempt = 0; attempt < 10; attempt++) {
      afterShading = (await agent.call("session.read", {})).state.camera;
      if (JSON.stringify(afterShading) !== JSON.stringify(beforeShading)) break;
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 50));
    }
    assert.ok(isJsonObject(beforeShading) && isJsonObject(afterShading));
    const nextShading = { studio: "clay", clay: "silhouette", silhouette: "studio" };
    const originalShading = beforeShading["shading"];
    assert.ok(
      originalShading === "studio" ||
        originalShading === "clay" ||
        originalShading === "silhouette",
    );
    assert.equal(afterShading["shading"], nextShading[originalShading]);
    await quiet(agent);

    const snapshotPart = await partItems(page).first().getAttribute("data-part-id");
    assert.ok(snapshotPart);
    await selectPart(page, snapshotPart);
    await page.getByRole("button", { name: "Rename selected part", exact: true }).click();
    await quiet(agent);
    const session = await agent.call("session.read", { capture: true });
    assert.equal(session.state.stage, "refine");
    assert.ok(session.state.stamp && session.image);
    assert.equal(session.image.mediaType, "image/png");
    assert.ok(session.image.byteLength > 100);
    assert.ok(Array.isArray(session.snapshot));
    const snapshot = session.snapshot.filter(isJsonObject);
    assert.ok(snapshot.some((item) => item["label"] === "Selected part name"));
    const { result } = await agent.call("session.query", { query: { text: "Selected part name" } });
    assert.ok(
      Array.isArray(result) &&
        result.filter(isJsonObject).some((item) => item["label"] === "Selected part name"),
    );
    await page.keyboard.press("Escape");
    await quiet(agent);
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
        { ref: "Camera angles", action: "press", args: ["Side"] },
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
      await selectPart(page, "p-body");
      await page.getByRole("button", { name: "Rename selected part", exact: true }).click();
      await quiet(agent);
      const title = "Shell draft name";
      const act = await agent.call("session.act", {
        stamp: session.state.stamp,
        intent: "draft",
        steps: [
          { ref: "Selected part name", action: "setValue", args: [title] },
          { ref: "Refine workspace > Camera angles", action: "press" },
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
        await page
          .locator(
            ".shell-viewport :is([data-workshop-selection-identity] strong, [data-part-name])",
          )
          .innerText(),
        current.document?.parts.find(({ id }) => id === "p-body")?.label,
      );
      await page
        .locator(".shell-draft-changes dl")
        .first()
        .locator("output")
        .getByText(title)
        .waitFor();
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
        const measured = await measureLayout(page);
        conformance.push(
          ...measured.failures.map((failure) => `Draft chat at ${width}px: ${failure}`),
        );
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
        .getByRole("button", { name: /drafted: Rename part/i });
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
      const probe = document.createElement("span");
      probe.style.color = "var(--accent)";
      document.body.append(probe);
      const accent = getComputedStyle(probe).color;
      probe.remove();
      return {
        accent,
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
    assert.equal(fonts.selected, fonts.accent);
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
      await running.sizeWindow(1024, 700);
      await createCreature(page, 4242, "glider");
      await tab(page, "Body plan");
      const handles = page.getByRole("button", { name: "Handles", exact: true });
      const handleView = page.locator("#viewport");
      await expect(handles).toHaveAttribute("aria-pressed", "false");
      await expect(handles).toHaveText("Handles off");
      await handleView.press("g");
      await expect(handles).toBeDisabled();
      await expect(handles).toHaveAccessibleDescription("Choose Select to show handles.");
      await expect(handles).toHaveAttribute("title", "Choose Select to show handles.");
      await handleView.press("q");
      await handles.click();
      await expect(handles).toHaveAttribute("aria-pressed", "true");
      await expect(handles).toHaveText("Handles on");
      await handleView.press("h");
      await expect(handles).toHaveAttribute("aria-pressed", "false");
      await quiet(agent);
      const { state: handleState } = await agent.call("session.read", {});
      assert.ok(handleState.stamp);
      const toggled = await agent.call("session.act", {
        stamp: handleState.stamp,
        steps: [{ ref: "Handles", action: "press" }],
      });
      assert.equal(toggled.completedSteps, 1, JSON.stringify(toggled));
      await expect(handles).toHaveAttribute("aria-pressed", "true");
      await handles.click();
      await expect(handles).toHaveAttribute("aria-pressed", "false");

      const grip = page.getByRole("separator", { name: "Inspector width" });
      await expect(grip).toHaveAttribute("aria-valuenow", "448");
      const workspace = await page.locator(".shell-workspace").boundingBox();
      assert.ok(workspace);
      const inspectorLeft = workspace.x + workspace.width - 320;
      async function narrowInspector() {
        const bounds = await grip.boundingBox();
        assert.ok(bounds);
        const y = bounds.y + bounds.height / 2;
        await page.mouse.move(bounds.x + bounds.width / 2, y);
        await page.mouse.down();
        await page.mouse.move(inspectorLeft, y);
        await page.mouse.up();
        await expect(grip).toHaveAttribute("aria-valuenow", "320");
      }
      const camera = async () => {
        await quiet(agent);
        return (await agent.call("session.read", {})).state.camera;
      };
      const heightLimited = await camera();
      assert.ok(heightLimited);
      await narrowInspector();
      await expect.poll(camera).toEqual(heightLimited);
      await grip.dblclick();
      await expect(grip).toHaveAttribute("aria-valuenow", "448");
      await expect.poll(camera).toEqual(heightLimited);

      await running.sizeWindow(1024, 900);
      await expect.poll(camera).not.toEqual(heightLimited);
      const widthLimited = await camera();
      await narrowInspector();
      await expect.poll(camera).not.toEqual(widthLimited);
      const narrow = await camera();
      await grip.dblclick();
      await expect(grip).toHaveAttribute("aria-valuenow", "448");
      await expect.poll(camera).not.toEqual(narrow);
      await expect.poll(camera).toEqual(widthLimited);
      await running.sizeWindow(1024, 700);
      await expect.poll(camera).toEqual(heightLimited);
      await section(page, "Wings");
      await tab(page, "Scale");
      await expect(grip).toHaveAttribute("aria-valuenow", "448");
      assert.deepEqual(await camera(), heightLimited);
      const canvas = await page.locator("#viewport").boundingBox();
      const inspector = await page.locator(".shell-inspector").boundingBox();
      assert.ok(canvas && inspector && canvas.x + canvas.width <= inspector.x + 1);

      const leftWing = await namedPart(page, /^left wing 1$/i);
      await page.locator("#viewport").press("i");
      await quiet(agent);
      const draftState = await agent.call("session.read", {});
      const selected = await agent.call("session.act", {
        stamp: draftState.state.stamp,
        steps: [{ ref: "Viewport", action: "selectPart", args: [leftWing] }],
      });
      assert.equal(selected.completedSteps, 1, JSON.stringify(selected));
      await expect(page.locator(".shell-inspector")).toBeHidden();
      await page.locator("#viewport").press("i");
      await expect(page.getByRole("tab", { name: "Scale", exact: true })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await selectPart(page, await namedPart(page, /^right wing 1$/i));
      await expect(page.getByRole("tab", { name: "Part", exact: true })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(page.locator(".core-group-scope")).toContainText("both wings (wing group 1)");

      await running.sizeWindow(1440, 900);
      await tab(page, "Start");
      await press(page, "Choose Creature");
      await choose(page, "Creature family", "grazer");
      await page.getByLabel("Starting seed", { exact: true }).fill("42");
      await press(page, "Create creature");
      await page.locator('[data-stage="draft"]').waitFor();
      await expect(page.locator('[data-current-character^="doc-creature-plan-"]')).not.toBeEmpty();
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
      await page.locator('[data-inspector-section="part-creature-limbs"] :focus').waitFor();
      await expect(page.locator(".core-group-scope")).toContainText(/Leg group [2-9]/);
      const limbs = await countControls(page);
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
      await expect(page.locator('[data-current-character^="doc-human-adult-"]')).not.toBeEmpty();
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
      console.log("Family Refine Wear", wear);
      await picture(running, "family-wear-layers", 1440, 900);
      const characters = await characterChoices(page);
      for (const { id: character } of characters) {
        await pickCharacter(page, character);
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

const conformance: string[] = [];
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
      assert.deepEqual(conformance, []);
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
