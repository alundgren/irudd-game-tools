import assert from "node:assert/strict";
import { auditDesign } from "./design-audit.js";
import { measureLayout } from "./layout-audit.js";
import { expect, type CDPSession, type Page } from "@playwright/test";
import {
  bounds,
  cssSession,
  focusable,
  forcePseudo,
  logGpu,
  matchingNodes,
  openStory,
  renderedFrame,
  sample,
  visitStories,
  withStorybook,
} from "./storybook-session.js";

const started = performance.now();
const defaultPart = (page: Page) => page.locator(sample("default"));

async function checkFonts(page: Page) {
  const fonts = await page.evaluate(async () => {
    const faces = [
      "400 18px Bungee",
      "400 16px Barlow",
      "500 16px Barlow",
      "600 16px Barlow",
      "700 16px Barlow",
      '600 14px "Barlow Condensed"',
      '700 14px "Barlow Condensed"',
      '500 12px "JetBrains Mono"',
    ];
    return (await Promise.all(faces.map((face) => document.fonts.load(face, "Workshop")))).map(
      ([face]) => face?.status,
    );
  });
  assert.deepEqual(fonts, Array<string>(8).fill("loaded"));
}

async function checkKeyboard(page: Page) {
  await openStory(page, "switch");
  const grid = defaultPart(page).getByRole("switch", { name: "Show grid" });
  const thumb = grid.locator('[data-slot="switch-thumb"]');
  const resting = await thumb.boundingBox();
  await grid.press("Space");
  await expect(grid).toHaveAttribute("aria-checked", "true");
  const checked = await thumb.boundingBox();
  assert.ok(resting && checked && checked.x > resting.x, "checked switch moves its thumb");

  await openStory(page, "chip");
  const wing = defaultPart(page).getByRole("button", { name: "Wing tip" });
  await wing.press("Space");
  await expect(wing).toHaveAttribute("aria-pressed", "true");

  await openStory(page, "slider");
  const slider = defaultPart(page).getByRole("slider", { name: "Wingspan" });
  await slider.press("ArrowRight");
  await expect(slider).toHaveValue("33");

  await openStory(page, "tabs");
  await defaultPart(page).getByRole("tab", { name: "Body" }).press("ArrowRight");
  await expect(defaultPart(page).getByRole("tab", { name: "Surface" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  await openStory(page, "presence");
  const presence = page.getByRole("button", { name: "Atlas drafting" });
  await presence.press("Enter");
  await expect(page.getByText("Agent connection")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Agent connection")).toBeHidden();

  await openStory(page, "menu-button");
  const playback = page.getByRole("button", { name: "Playback", exact: true });
  const controls = page.getByRole("dialog", { name: "Playback", exact: true });
  const finish = controls.getByRole("combobox", { name: "Surface finish" });
  await finish.press("ArrowDown");
  await expect(finish).toHaveAttribute("aria-expanded", "true");
  await expect(playback).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(finish).toHaveText("Chalk", { useInnerText: true });
  await expect(playback).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(playback).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Open playback settings" }).click();
  await expect(playback).toHaveAttribute("aria-expanded", "true");
  await page.mouse.click(4, 4);
  await expect(playback).toHaveAttribute("aria-expanded", "false");
  const camera = defaultPart(page).getByRole("button", { name: "Camera" });
  await camera.press("Enter");
  await expect(camera).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Frame character" }).press("Tab");
  await expect(page.locator(sample("hover")).getByRole("button", { name: "Camera" })).toBeFocused();
  await expect(camera).toHaveAttribute("aria-expanded", "false");

  await openStory(page, "dropdown");
  const choice = defaultPart(page).getByRole("combobox", { name: "Surface finish" });
  const label = defaultPart(page).locator('[data-slot="select-label"]');
  const [triggerBounds, labelBounds] = await Promise.all([
    choice.boundingBox(),
    label.boundingBox(),
  ]);
  assert.ok(
    triggerBounds && labelBounds && triggerBounds.y - (labelBounds.y + labelBounds.height) > 5,
    "the 2 px focus outline at a 3 px offset clears the choice label",
  );

  await openStory(page, "pin");
  const disabledPin = page.locator(sample("disabled"));
  const [pin, note] = await Promise.all([
    disabledPin.locator("[data-workshop-pin]").boundingBox(),
    disabledPin.locator("[data-workshop-reason]").boundingBox(),
  ]);
  assert.ok(
    pin && note && Math.abs(note.x - pin.x) < 1 && note.y > pin.y + pin.height,
    "the disabled reason is anchored below the pin",
  );

  await openStory(page, "toast");
  const dismiss = page.getByRole("button", { name: "Dismiss View restored" });
  await dismiss.press("Enter");
  await expect(dismiss).toBeHidden();

  await openStory(page, "button");
  const button = defaultPart(page).getByRole("button", { name: "Draw variation" });
  await button.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(button).toBeFocused();
  assert.equal(await button.evaluate((node) => node.matches(":focus-visible")), true);
}

async function checkFaces(page: Page, cdp: CDPSession, id: string) {
  const selector = `:is(${focusable}, [role=option], [role=menuitem])`;
  const nodeIds = await matchingNodes(cdp, selector);
  const faces = async (measureBoxes = false) =>
    page.locator(selector).evaluateAll((elements, measureBoxes) => {
      let boxMs = 0;
      const controls = elements.map((element) => {
        const style = getComputedStyle(element);
        const part =
          element.getAttribute("data-slot") ?? element.getAttribute("role") ?? element.tagName;
        if (
          !element.getClientRects().length ||
          style.visibility !== "visible" ||
          element.closest('[inert], [aria-hidden="true"]') ||
          element.matches(":disabled")
        )
          return null;
        const surface = element.closest('[data-slot="slider-thumb"]') ?? element;
        const read = (style: CSSStyleDeclaration) => [
          style.backgroundColor,
          style.backgroundImage,
          style.borderColor,
          style.boxShadow,
          style.color,
          style.translate,
          style.transform,
          style.textDecoration,
        ];
        const canFocus = element.matches("button, input, a[href], [tabindex]");
        const canPress = element.matches(
          "button, input, a[href], [role=radio], [role=menuitem], [role=option], [role=tab], [role=combobox]",
        );
        let box: number[] | undefined;
        if (measureBoxes) {
          const started = performance.now();
          const { x, y, width, height } = element.getBoundingClientRect();
          box = [x, y, width, height];
          boxMs += performance.now() - started;
        }
        return {
          part,
          canFocus,
          canPress: canPress && !element.matches('[aria-disabled="true"], [data-disabled]'),
          box,
          face: JSON.stringify([
            read(getComputedStyle(surface)),
            read(getComputedStyle(surface, "::before")),
          ]),
          outline: [
            style.outlineWidth,
            style.outlineStyle,
            style.outlineColor,
            style.outlineOffset,
          ],
        };
      });
      return { controls, boxMs };
    }, measureBoxes);
  const { controls: resting, boxMs: restingBoxMs } = await faces(true);
  assert.equal(resting.length, nodeIds.length, `${id} CDP and DOM targets`);
  const targets = nodeIds.filter((_, index) => resting[index]);
  await Promise.all(targets.map((nodeId) => forcePseudo(cdp, nodeId, "hover")));
  const { controls: hover, boxMs: hoverBoxMs } = await faces(true);
  await Promise.all(targets.map((nodeId) => forcePseudo(cdp, nodeId, "hover", "active")));
  const { controls: pressed } = await faces();
  await Promise.all(targets.map((nodeId) => forcePseudo(cdp, nodeId, "focus", "focus-visible")));
  const { controls: focused } = await faces();
  await Promise.all(targets.map((nodeId) => forcePseudo(cdp, nodeId)));

  const accent = await page.evaluate(() => {
    const probe = document.createElement("span");
    document.body.append(probe);
    probe.style.color = "var(--accent)";
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  const geometryStarted = performance.now();
  const geometryFailures = resting.flatMap((control, index) => {
    if (!control?.box) return [];
    const hoveredBox = hover[index]?.box;
    if (hoveredBox && control.box.every((value, axis) => value === hoveredBox[axis])) return [];
    return [
      `${id}/${control.part} #${index + 1} hover box: ${control.box.join(", ")} → ${hoveredBox?.join(", ") ?? "missing"}`,
    ];
  });
  const boxMs = restingBoxMs + hoverBoxMs + performance.now() - geometryStarted;
  const failures = resting.flatMap((control, index) => {
    if (!control) return [];
    const name = `${id}/${control.part} #${index + 1}`;
    const failures: string[] = [];
    if (
      control.canFocus &&
      JSON.stringify(focused[index]?.outline) !== JSON.stringify(["2px", "solid", accent, "3px"])
    )
      failures.push(`${name} focus: ${focused[index]?.outline.join(" ")}`);
    if (control.canPress && hover[index]?.face === control.face) failures.push(`${name} hover`);
    if (control.canPress && pressed[index]?.face === hover[index]?.face)
      failures.push(`${name} pressed`);
    return failures;
  });
  return {
    failures: [...failures, ...geometryFailures],
    sampled: targets.length,
    boxMs,
  };
}

async function checkReasons(page: Page, id: string) {
  const failures = await page
    .locator(
      ":is([data-disabled], [data-unavailable]):is(button, input:not([type=hidden]), [role=option], [role=menuitem], [role=tab], [data-slot=slider], [data-slot=segmented-control])",
    )
    .evaluateAll((controls) =>
      controls.flatMap((control) => {
        if (!control.getClientRects().length) return [];
        const reason = control
          .getAttribute("aria-describedby")
          ?.split(/\s+/)
          .map((id) => document.getElementById(id))
          .find(
            (node) =>
              node?.hasAttribute("data-workshop-reason") &&
              node.textContent?.trim() &&
              node.getClientRects().length &&
              getComputedStyle(node).visibility === "visible",
          );
        const name = control.getAttribute("data-slot") ?? control.tagName;
        const part = control.matches("input[type=range]")
          ? control.closest('[data-slot="slider-thumb"]')
          : control;
        const decorative = control.matches('[data-slot="slider"], [data-slot="segmented-control"]');
        if (!reason) return [`${name}: missing visible reason`];
        if (!decorative && part) {
          const style = getComputedStyle(
            part,
            part.matches('[data-slot="slider-thumb"]') ? "::before" : null,
          );
          if (
            style.borderTopStyle !== "dashed" ||
            !style.backgroundImage.includes("repeating-linear-gradient")
          )
            return [`${name}: missing dashed, hatched disabled face`];
          if (part.matches("[data-workshop-pin]") && style.color !== getComputedStyle(reason).color)
            return [`${name}: the disabled pin number must use the reason text color`];
        }
        return [];
      }),
    );
  return failures.map((failure) => `${id}/${failure}`);
}

async function checkPairedSignals(page: Page) {
  await openStory(page, "button");
  const danger = page.locator(sample("danger")).getByRole("button", { name: /^Remove / });
  await expect(danger).toHaveAttribute("data-tone", "danger");
  await page.getByRole("button", { name: "Prepare export" }).click();
  await expect(page.locator("[data-workshop-spinner]")).toBeVisible();
  await expect(page.locator("[data-workshop-action-busy]")).toHaveText("Preparing export…");
  await page.getByRole("button", { name: "Save variation" }).click();
  await expect(page.locator("[data-workshop-done]")).toBeVisible();

  await openStory(page, "draft-bar");
  await expect(page.locator('[data-workshop-draft-bar][data-state="draft"]')).toContainText(
    "Draft ready",
  );
  for (const [entry, part] of [
    ["dropdown", "select-trigger"],
    ["text-field", "input"],
    ["slider", "slider-track"],
  ] as const) {
    await openStory(page, entry);
    await expect(page.locator(sample("draft")).locator(`[data-slot="${part}"]`)).toHaveCSS(
      "background-image",
      /repeating-linear-gradient/,
    );
  }

  await openStory(page, "presence");
  const person = page.locator('[data-workshop-presence][data-author="person"]');
  await expect(person).toContainText("You");
  await expect(person.locator("[data-workshop-avatar]")).toHaveCSS("border-radius", "50%");
  const agent = page
    .locator(sample("agent-working"))
    .locator('[data-workshop-presence][data-author="agent"]');
  await expect(agent).toContainText("Atlas");
  await expect(agent.locator("[data-workshop-avatar]")).toHaveCSS("rotate", "45deg");
  await expect(agent.locator("[data-workshop-pulse]")).toBeVisible();

  await openStory(page, "selection-identity");
  await expect(page.locator("[data-workshop-selection-count]")).toHaveText(/^\d+ selected$/);
  const brackets = page.locator("[data-workshop-selection-mark] path");
  await expect(brackets).toHaveAttribute("d", /^[mM][^mM]+m[^mM]+m[^mM]+m[^mM]+$/);
  assert.equal(
    await brackets.evaluate((path) => {
      const probe = document.createElement("span");
      document.body.append(probe);
      probe.style.color = "var(--person)";
      const color = getComputedStyle(probe).color;
      probe.remove();
      return getComputedStyle(path).stroke === color;
    }),
    true,
    "selection brackets use the person token",
  );

  await openStory(page, "message-bar");
  const update = page.locator(sample("update"));
  await expect(update.getByRole("button", { name: "Review update" })).toBeVisible();
  await expect(update.locator("[data-workshop-message-icon]")).toHaveText("↓");
  await expect(page.locator(sample("info")).locator("[data-workshop-message-icon]")).toHaveText(
    "i",
  );
  const warning = page.locator('[data-workshop-message-bar][data-tone="warning"]');
  await expect(warning.locator("[data-workshop-message-icon]")).toHaveText("!");
  const error = page.locator('[data-workshop-message-bar][data-tone="error"]');
  await expect(error.locator("[data-workshop-message-icon]")).toHaveText("×");
  await expect(error.getByRole("alert")).toBeVisible();

  await openStory(page, "toggle");
  const off = page.locator(sample("off")).getByRole("button", { pressed: false });
  const on = page.locator(sample("on")).getByRole("button", { pressed: true });
  await expect(off).toBeVisible();
  await expect(on).toBeVisible();
  await expect(on).toHaveCSS("box-shadow", /inset/);
}

async function checkBusyTime(page: Page) {
  await openStory(page, "operation-strip");
  await expect(page.getByRole("progressbar", { name: /Step 2 of 3/ })).toHaveAttribute(
    "aria-valuenow",
    "67",
  );
  const duration = await page.locator(sample("timing")).evaluate(
    (sample) =>
      new Promise<number>((resolve, reject) => {
        const button = sample.querySelector("button");
        let shown: number | undefined;
        const timeout = setTimeout(() => {
          observer.disconnect();
          reject(new Error("The operation did not show and clear its progress indicator"));
        }, 3000);
        const observer = new MutationObserver(() => {
          if (sample.querySelector('[role="progressbar"]')) shown ??= performance.now();
          else if (shown !== undefined) {
            clearTimeout(timeout);
            observer.disconnect();
            resolve(performance.now() - shown);
          }
        });
        observer.observe(sample, { childList: true, subtree: true });
        button?.click();
      }),
  );
  assert.ok(duration >= 400, `The 50 ms task's indicator stayed for ${duration.toFixed(1)} ms`);
  return duration;
}

async function checkReducedMotion(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openStory(page, "presence", false);
  await expect(page.locator("[data-workshop-pulse]")).toBeVisible();
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);

  const crossfade = await page.evaluate(() => {
    const camera = document.createElement("div");
    camera.dataset["workshopMotion"] = "camera-crossfade";
    document.body.append(camera);
    const style = getComputedStyle(camera);
    const duration = getComputedStyle(document.documentElement)
      .getPropertyValue("--motion-camera")
      .trim();
    return {
      duration,
      animationDuration: style.animationDuration,
      running: document.getAnimations().length,
    };
  });
  assert.equal(crossfade.running, 1);
  const milliseconds = (time: string) => Number.parseFloat(time) * (time.endsWith("ms") ? 1 : 1000);
  assert.equal(milliseconds(crossfade.animationDuration), milliseconds(crossfade.duration));
  await page.waitForFunction(() => document.getAnimations().length === 0);
}

await withStorybook(
  async (running, problems) => {
    const { page, browser } = running;
    await logGpu(browser);
    await page.addInitScript(() => {
      const record = () => {
        document.documentElement.dataset["injectedStyle"] = "true";
      };
      new MutationObserver((mutations) => {
        if (
          mutations.some(({ addedNodes }) =>
            [...addedNodes].some(
              (node) =>
                node instanceof Element && (node.matches("style") || node.querySelector("style")),
            ),
          )
        )
          record();
      }).observe(document, { childList: true, subtree: true });
    });
    const security = await running.observeReload();
    await checkFonts(page);
    const cdp = await cssSession(page);
    const failures: string[] = [];
    let sampled = 0;
    let boxMs = 0;
    let layoutMs = 0;
    let layoutButtons = 0;
    let layoutPanels = 0;
    let layoutRows = 0;
    await visitStories(page, async (id) => {
      const faces = await checkFaces(page, cdp, id);
      sampled += faces.sampled;
      boxMs += faces.boxMs;
      const layout = measureLayout(page);
      const measured = await layout;
      layoutMs += measured.milliseconds;
      layoutButtons += measured.buttons;
      layoutPanels += measured.panels;
      layoutRows += measured.startRows;
      failures.push(
        ...faces.failures,
        ...(await checkReasons(page, id)),
        ...(await auditDesign(page, id, undefined, layout)),
      );
    });
    console.log(
      `Measured ${layoutButtons} button faces, ${layoutRows} rows and ${layoutPanels} surfaces in ${layoutMs.toFixed(2)} ms.`,
    );
    assert.deepEqual(failures, []);
    console.log(
      `Hover kept all ${sampled} sampled control boxes in place (${boxMs.toFixed(2)} ms to measure and compare).`,
    );
    await cdp.detach();
    await checkKeyboard(page);
    await checkPairedSignals(page);
    const busy = await checkBusyTime(page);
    await checkReducedMotion(page);
    await renderedFrame(page);
    const png = await running.capture(bounds);
    assert.equal(png.subarray(1, 4).toString(), "PNG");
    assert.deepEqual(await security(), { requests: [], violations: [] });
    assert.deepEqual(
      await page.evaluate(() => ({
        styles: document.querySelectorAll("style").length,
        injected: document.documentElement.dataset["injectedStyle"] ?? null,
        external: performance
          .getEntriesByType("resource")
          .filter(({ name }) => /^(https?|wss?):/.test(name)).length,
      })),
      { styles: 0, injected: null, external: 0 },
    );
    assert.deepEqual(problems, []);
    console.log(
      `Design-system gate passed. Eight local fonts, named control states, keyboard paths, reduced motion and a rendered frame. The 50 ms task showed progress for ${Math.round(busy)} ms. Zero injected styles, CSP violations or external requests.`,
    );
  },
  { visible: process.env["IRUDD_QA_VISIBLE"] === "1" },
);

console.log(`Design-system gate took ${Math.round(performance.now() - started)} ms.`);
