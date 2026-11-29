import { observeEditorErrors } from "./editor-session.js";
import {
  currentCharacter,
  choose,
  partItem,
  partItems,
  selectedPartItem,
  namedPart,
  openExample,
  selectPart,
  section,
  press,
  tab,
} from "./core-controls.js";
import assert from "node:assert/strict";
import { hardwareRenderer } from "./display-check.js";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { spawn } from "node:child_process";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { connect, type WorkshopClient } from "@irudd/workshop/client";
import { verifyVariation } from "./variation-check.js";
import { appDir, appEnvironment, electronExecutable } from "./electron.js";

const { values } = parseArgs({
  options: {
    keep: { type: "boolean" },
    executable: { type: "string" },
    scale: { type: "string" },
    hidden: { type: "boolean" },
    "start-only": { type: "boolean" },
  },
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
});
const keep = values.keep === true;
const scale = values.scale === undefined ? undefined : Number(values.scale);
if (scale !== undefined && (!Number.isFinite(scale) || scale <= 0))
  throw new Error("--scale requires a positive display scale factor.");
const installed = values.executable ? resolve(values.executable) : undefined;
const scratch = mkdtempSync(join(tmpdir(), "irudd-desktop-qa-"));
const projectDir = join(scratch, "project");
const userData = join(scratch, "user-data");
const stateDir = join(scratch, "state");
const repository = resolve(appDir, "..", "..");
const distribution = join(scratch, "Workshop App");
if (!installed) {
  mkdirSync(distribution);
  copyFileSync(join(appDir, "package.json"), join(distribution, "package.json"));
  cpSync(join(appDir, "dist"), join(distribution, "dist"), { recursive: true });
}
const results: { step: string; ms: number; detail?: string }[] = [];
const problems: string[] = [];

async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    const value = await run();
    results.push({ step: name, ms: Math.round(performance.now() - started) });
    console.log(`ok   ${name} (${Math.round(performance.now() - started)} ms)`);
    return value;
  } catch (error) {
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    const page = app?.page;
    if (page)
      for (const id of ["status", "banner", "agents", "proposals", "history", "sheet-status"])
        console.log(
          `  #${id}: ${((await page.textContent(`#${id}`).catch(() => "")) ?? "").slice(0, 400)}`,
        );
    throw error;
  }
}

interface Running {
  readonly page: Page;
  readonly browser: Browser;
  close(): Promise<void>;
}

async function editorPage(context: BrowserContext): Promise<Page> {
  const found = Promise.withResolvers<Page>();
  const watched = new Set<Page>();
  const inspect = (): void => {
    const editor = context
      .pages()
      .find((page) => /^file:.*\/dist\/renderer\/index\.html$/.test(page.url()));
    if (editor) found.resolve(editor);
  };
  const watch = (page: Page): void => {
    if (watched.has(page)) return;
    watched.add(page);
    page.on("framenavigated", inspect);
    inspect();
  };
  context.on("page", watch);
  const timeout = setTimeout(
    () => found.reject(new Error("The desktop editor page did not open.")),
    60_000,
  );
  try {
    context.pages().forEach(watch);
    return await found.promise;
  } finally {
    clearTimeout(timeout);
    context.off("page", watch);
    for (const page of watched) page.off("framenavigated", inspect);
  }
}

async function launch(extra: string[]): Promise<Running> {
  const child = spawn(
    installed ?? electronExecutable(),
    [
      ...(installed ? [] : [distribution]),
      ...(values.hidden ? ["--hidden"] : []),
      "--remote-debugging-port=0",
      ...(scale !== undefined ? [`--force-device-scale-factor=${scale}`] : []),
      "--user-data",
      userData,
      ...extra,
    ],
    {
      cwd: installed ? dirname(installed) : distribution,
      env: appEnvironment({
        IRUDD_STATE_DIR: stateDir,
        ...(installed && process.platform === "win32"
          ? { PATH: join(process.env["SystemRoot"] ?? "C:\\Windows", "System32") }
          : {}),
      }),
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  const exited = new Promise<void>((done) => child.once("exit", () => done()));
  try {
    const endpoint = await new Promise<string>((done, fail) => {
      let text = "";
      const timer = setTimeout(
        () => fail(new Error(`No DevTools endpoint: ${text.slice(-800)}`)),
        60_000,
      );
      child.stderr.on("data", (chunk: Buffer) => {
        text += chunk.toString();
        const match = /DevTools listening on (ws:\/\/\S+)/.exec(text);
        if (match?.[1]) {
          clearTimeout(timer);
          done(match[1]);
        }
      });
      child.once("exit", (code) =>
        fail(new Error(`The app exited with ${code}: ${text.slice(-800)}`)),
      );
    });
    const browser = await chromium.connectOverCDP(endpoint);
    const context = browser.contexts()[0];
    if (!context) throw new Error("The app has no browser context.");
    const page = await editorPage(context);
    await observeEditorErrors(page, problems);
    await page.waitForSelector("body[data-ready=true]", { timeout: 60_000 });
    return {
      page,
      browser,
      async close() {
        await page.evaluate(() => window.close()).catch(() => undefined);
        const timeout = setTimeout(() => child.kill(), 20_000);
        await exited;
        clearTimeout(timeout);
        assert.equal(child.exitCode, 0, "the app quit cleanly");
      },
    };
  } catch (error) {
    if (child.exitCode === null) child.kill();
    await exited;
    throw error;
  }
}

async function revisions(page: Page) {
  await press(page, "Workshop menu");
  await press(page, "Revision history");
  const history = page
    .getByRole("list")
    .filter({ has: page.getByRole("button", { name: /^Revision \d/ }) })
    .first();
  const rows = await history.getByRole("listitem").allTextContents();
  await press(page, "Close history");
  return rows;
}

const messageRow = (page: Page, message: string) =>
  page
    .getByRole("region", { name: "Steering messages" })
    .getByRole("listitem")
    .filter({ hasText: message });

const openChat = (page: Page) =>
  page.getByRole("button", { name: /^(Ask qa-agent|Open agent chat)/ }).click();
async function revision(page: Page): Promise<number> {
  const text = (await page.getByLabel("Character revision").textContent()) ?? "";
  const match = /revision (\d+)/.exec(text);
  return match ? Number(match[1]) : 0;
}

async function waitRevision(page: Page, at: number): Promise<void> {
  await page.waitForFunction(
    (n) =>
      new RegExp(`revision ${n}\\b`).test(
        document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
      ),
    at,
    { timeout: 20_000 },
  );
}

async function decodeInPage(
  page: Page,
  file: string,
): Promise<{ width: number; height: number; corners: number[][] }> {
  const base64 = readFileSync(file).toString("base64");
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D context.");
    ctx.drawImage(bitmap, 0, 0);
    const px = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data];
    const w = bitmap.width - 1;
    const h = bitmap.height - 1;
    return {
      width: bitmap.width,
      height: bitmap.height,
      corners: [px(0, 0), px(w, 0), px(0, h), px(w, h)],
    };
  }, base64);
}

interface CharacterChangeSample {
  elapsed: number;
  spinner: number | null;
  spinnerFirstShown: number | null;
  spinnerFirstPaint: number | null;
  longestTaskMs?: number;
  triangles: number | null;
  title: string;
  documentId: string;
}

declare global {
  interface Window {
    qaCharacterChange?: Promise<CharacterChangeSample>;
  }
}

async function observeCharacterChange(
  page: Page,
  action: () => Promise<void>,
  sampleDraft = false,
): Promise<CharacterChangeSample> {
  const measurement = { sample: sampleDraft, measureTasks: values["start-only"] === true };
  const previous = await page.evaluate(({ sample, measureTasks }) => {
    const viewport = document.querySelector<HTMLCanvasElement>("#viewport canvas");
    const title = document.querySelector<HTMLElement>("[data-current-character]");
    const shell = document.querySelector<HTMLElement>(".workshop-shell");
    const gl = viewport?.getContext("webgl2");
    if (!title || !shell || !gl) throw new Error("Start QA needs the editor and its WebGL canvas.");
    const before = title.dataset["currentCharacter"];
    const result = Promise.withResolvers<CharacterChangeSample>();
    let begun: number | undefined;
    let spinner: number | undefined;
    let shown: number | undefined;
    let triangles: number | null = null;
    const tasks: PerformanceEntry[] = [];
    const taskObserver = measureTasks
      ? new PerformanceObserver((list) => tasks.push(...list.getEntries()))
      : undefined;
    taskObserver?.observe({ type: "longtask" });
    const drawElements = gl.drawElements.bind(gl);
    const drawArrays = gl.drawArrays.bind(gl);
    function sampleDraw(mode: GLenum, count: number) {
      if (
        shell?.dataset["stage"] !== "draft" ||
        gl?.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) !== null
      )
        return;
      if (triangles === null) {
        triangles = 0;
        queueMicrotask(restore);
      }
      if (mode === gl?.TRIANGLES) triangles += count / 3;
    }
    function restore() {
      if (!sample || !gl) return;
      gl.drawElements = drawElements;
      gl.drawArrays = drawArrays;
    }
    if (sample) {
      gl.drawElements = (mode, count, type, offset) => {
        sampleDraw(mode, count);
        drawElements(mode, count, type, offset);
      };
      gl.drawArrays = (mode, first, count) => {
        sampleDraw(mode, count);
        drawArrays(mode, first, count);
      };
    }
    const observer = new MutationObserver(() => {
      const id = title.dataset["currentCharacter"];
      const now = performance.now();
      if (!id) begun ??= now;
      const indicator = document.querySelector("[data-character-loading]");
      if (indicator) shown ??= now;
      const painted = indicator?.getAttribute("data-character-loading-painted");
      if (painted) spinner ??= Number(painted);
      if (begun === undefined || !id || id === before) return;
      observer.disconnect();
      restore();
      const start = begun;
      const observation = {
        elapsed: Math.round(now - begun),
        spinner: spinner === undefined ? null : Math.round(now - spinner),
        spinnerFirstShown: shown === undefined ? null : Math.round(shown - begun),
        spinnerFirstPaint: spinner === undefined ? null : Math.round(spinner - begun),
        triangles,
        title: title.textContent ?? "",
        documentId: id,
      };
      if (!taskObserver) result.resolve(observation);
      else {
        const collectTasks = () =>
          setTimeout(() => {
            tasks.push(...taskObserver.takeRecords());
            taskObserver.disconnect();
            const longestTaskMs = Math.max(
              0,
              ...tasks
                .filter((task) => task.startTime <= now && task.startTime + task.duration >= start)
                .map((task) => task.duration),
            );
            result.resolve({ ...observation, longestTaskMs: Math.round(longestTaskMs) });
          }, 50);
        if (document.hidden) collectTasks();
        else requestAnimationFrame(collectTasks);
      }
    });
    observer.observe(shell, { attributes: true, childList: true, subtree: true });
    window.qaCharacterChange = result.promise;
    return before;
  }, measurement);
  await action();
  await page.waitForFunction(
    (before) => {
      const id = document
        .querySelector("[data-current-character]")
        ?.getAttribute("data-current-character");
      return !!id && id !== before;
    },
    previous,
    { timeout: 15_000, polling: 50 },
  );
  const result = await page.evaluate(() => window.qaCharacterChange);
  assert.ok(result?.title);
  if (values.hidden) {
    result.spinner =
      result.spinnerFirstShown === null ? null : result.elapsed - result.spinnerFirstShown;
    result.spinnerFirstPaint = null;
  } else if (typeof result.spinner === "number")
    assert.ok(result.spinner >= 399, JSON.stringify(result));
  if (result.elapsed < 1000) assert.equal(result.spinner, null);
  return result;
}

async function createFromStart(page: Page, form: "Creature" | "Human" | "Figure") {
  await tab(page, "Start");
  await press(page, `Choose ${form}`);
  const seed = page.getByLabel("Starting seed", { exact: true });
  await seed.fill("4242");
  await seed.blur();
  return observeCharacterChange(page, () => page.keyboard.press("Enter"));
}

async function verifyFirstDraftFrame(page: Page) {
  return step("draw an empty first Draft frame when replacing a character", async () => {
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press("Alt+1");
    await page.keyboard.press("f");
    const created = await observeCharacterChange(page, () => page.keyboard.press("Enter"), true);
    assert.equal(created.triangles, 4, "the first frame draws only the backdrop and floor");
    assert.match(created.documentId, /^doc-workshop-form-/);
    assert.match(created.title, /^[A-Z][a-z]+ [A-Z][a-z]+/);
    results.push({
      step: "first Draft frame",
      ms: created.elapsed,
      detail: JSON.stringify(created),
    });
  });
}

async function measureStart(page: Page) {
  const original = await currentCharacter(page);
  await tab(page, "Refine");
  const gpu = await page.locator("#viewport canvas").evaluate((canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    return gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "unavailable";
  });
  results.push({ step: "Start renderer", ms: 0, detail: gpu });
  for (const phase of ["first use", "repeat"]) {
    const forms = ["Human", "Figure", "Creature"] as const;
    for (const form of forms) {
      await step(`${form} Create, ${phase}`, async () => {
        const created = await createFromStart(page, form);
        results.push({
          step: `${form} rendered, ${phase}`,
          ms: created.elapsed,
          detail: JSON.stringify(created),
        });
      });
    }
    await step(`open a recent character, ${phase}`, async () => {
      await tab(page, "Start");
      const opened = await observeCharacterChange(page, () =>
        page
          .locator(`[data-recent-character=${JSON.stringify(original)}]`)
          .getByRole("button")
          .click(),
      );
      assert.equal(opened.documentId, original);
      assert.equal(await page.locator(".workshop-shell").getAttribute("data-stage"), "refine");
      results.push({
        step: `recent character rendered, ${phase}`,
        ms: opened.elapsed,
        detail: JSON.stringify(opened),
      });
    });
  }
  await verifyFirstDraftFrame(page);
}

let agent: WorkshopClient | undefined;
let app: Running | undefined;
async function run() {
  app = await step("launch on a new project", () => launch(["--project", projectDir, "--create"]));
  let page = app.page;
  const info = await page.evaluate(() => {
    const canvas = document.querySelector("#viewport canvas");
    return {
      status: document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
      dpr: devicePixelRatio,
      canvas:
        canvas instanceof HTMLCanvasElement
          ? [canvas.width, canvas.height, canvas.clientWidth, canvas.clientHeight]
          : [],
      visible: document.visibilityState,
    };
  });
  if (scale !== undefined)
    assert.equal(info.dpr, scale, "requested device scale in the real window");
  results.push({ step: "viewport", ms: 0, detail: JSON.stringify(info) });
  const [cw = 0, ch = 0, cssW = 0, cssH = 0] = info.canvas;
  assert.ok(Math.abs(cw - cssW * info.dpr) <= info.dpr, "viewport is drawn at device resolution");
  assert.ok(Math.abs(ch - cssH * info.dpr) <= info.dpr, "viewport is drawn at device resolution");
  assert.equal(existsSync(join(projectDir, "workshop.sqlite")), true);

  await step("start the marsh-draw-3 form", async () => {
    await openExample(page, "marsh-draw-3");
    await waitRevision(page, 1);
  });
  if (values["start-only"]) return measureStart(page);
  console.log("Workshop GPU", await hardwareRenderer(page));
  await step("open the marsh-draw-3 form in Refine", async () => {
    await page.getByRole("tab", { name: "Refine", exact: true }).click();
    await partItems(page).first().waitFor({ state: "attached" });
  });

  await step("select a part in the outliner", async () => {
    await selectPart(page, "p-head");
    assert.equal(await selectedPartItem(page).getAttribute("data-part-id"), "p-head");
  });

  await step("rename with one commit", async () => {
    await page.getByRole("button", { name: "Rename selected part" }).click();
    await page.getByRole("textbox", { name: "Selected part name" }).fill("snout");
    await press(page, "Apply name");
    await waitRevision(page, 2);
    await page.keyboard.press("Escape");
    await selectPart(page, "p-head");
    await partItem(page, "p-head")
      .and(page.getByRole("treeitem", { name: "snout", includeHidden: true }))
      .waitFor({ state: "attached" });
  });

  await step("resize with one commit", async () => {
    await section(page, "Transform");
    const size = page.locator('input[aria-label="Size X"]');
    await size.fill("2.1");
    await size.press("Tab");
    await press(page, "Apply transform");
    await waitRevision(page, 3);
    const history = (await revisions(page)).length;
    assert.equal(history, 3, "create, rename and resize are three revisions");
  });

  await step("undo and redo", async () => {
    await page.click("#viewport");
    await page.keyboard.press("Control+z");
    await waitRevision(page, 4);
    assert.equal((await revisions(page)).filter((entry) => entry.includes("undone")).length, 1);
    await page.keyboard.press("Control+Shift+z");
    await waitRevision(page, 5);
  });

  const documentId = await currentCharacter(page);

  await step("pair an agent and connect it", async () => {
    await page.getByRole("button", { name: "Workshop presence and access" }).click();
    await press(page, "Other agents (advanced)");
    await page.getByRole("textbox", { name: "Agent ID" }).fill("qa-agent");
    await press(page, "Pair");
    await page.getByRole("status").filter({ hasText: "Paired qa-agent" }).waitFor();
    const file = join(stateDir, "hosts");
    const credential = readdirSync(file)
      .map((key) => join(file, key, "agents", "qa-agent.json"))
      .find((candidate) => existsSync(candidate));
    assert.ok(credential, "the pairing wrote a credential file");
    agent = await connect({
      credential: { role: "agent", file: credential },
      client: { name: "desktop-qa", version: "1" },
      stateDir,
    });
    await page.keyboard.press("Escape");
  });

  const at = await revision(page);
  const envelope = (command: unknown, expected = at) => ({
    request: {
      format: "irudd.command",
      version: 1,
      requestId: `qa-${crypto.randomUUID()}`,
      documentId,
      expectedRevision: expected,
      command,
    },
  });

  await step("an agent's direct edit needs a proposal", async () => {
    assert.ok(agent);
    const result = await agent.call(
      "apply",
      envelope({ type: "edit", ops: [{ op: "part.rename", part: "p-body", label: "torso" }] }),
    );
    assert.equal(result.kind, "rejected");
    if (result.kind === "rejected")
      assert.ok(result.diagnostics.some((d) => d.code === "proposal-required"));
  });

  await step("preview and accept an agent proposal", async () => {
    assert.ok(agent);
    const created = await agent.call(
      "apply",
      envelope({
        type: "proposal.create",
        proposal: "prop-qa-torso",
        summary: "Call the body torso",
        content: { kind: "ops", ops: [{ op: "part.rename", part: "p-body", label: "torso" }] },
      }),
    );
    assert.equal(created.kind, "committed", JSON.stringify(created));
    await page.getByText("Call the body torso", { exact: true }).waitFor();
    assert.equal(await revision(page), at, "a preview commits nothing");
    await press(page, "Accept draft");
    await waitRevision(page, at + 1);
    await partItem(page, "p-body")
      .and(page.getByRole("treeitem", { name: "torso", includeHidden: true }))
      .waitFor({ state: "attached" });
    const author = (await revisions(page))[0];
    assert.match(author ?? "", /qa-agent/);
  });

  await step("a stale proposal that conflicts with a manual edit", async () => {
    assert.ok(agent);
    const created = await agent.call(
      "apply",
      envelope(
        {
          type: "proposal.create",
          proposal: "prop-qa-stale",
          summary: "Call the head beak",
          content: { kind: "ops", ops: [{ op: "part.rename", part: "p-head", label: "beak" }] },
        },
        1,
      ),
    );
    assert.equal(created.kind, "committed", JSON.stringify(created));
    await page.getByText("Call the head beak", { exact: true }).waitFor();
    const conflict = page
      .getByText(/moved on|conflict/i)
      .filter({ visible: true })
      .first();
    await conflict.waitFor();
    results.push({
      step: "conflict notice",
      ms: 0,
      detail: (await conflict.innerText()).slice(0, 300),
    });
    const before = await revision(page);
    await press(page, "Accept draft");
    await page.mouse.move(0, 0);
    const failure = page.locator("[data-workshop-draft-bar] [data-workshop-draft-accept-error]");
    const message = failure
      .getByRole("alert")
      .getByText(
        "This draft no longer matches the current character. Adjust or discard the draft.",
        { exact: true },
      );
    await message.waitFor();
    const stage = await page.locator(".workshop-shell").getAttribute("data-stage");
    assert.ok(stage && stage !== "start");
    await tab(page, "Start");
    await failure.waitFor({ state: "hidden" });
    await tab(page, stage.charAt(0).toUpperCase() + stage.slice(1));
    await message.waitFor();
    await failure.getByText("×", { exact: true }).waitFor();
    const errorId = await failure.getAttribute("id");
    const accept = page.getByRole("button", { name: "Accept draft" });
    assert.ok(
      errorId && (await accept.getAttribute("aria-describedby"))?.split(/\s+/).includes(errorId),
    );
    assert.equal(await revision(page), before, "a conflicting accept commits nothing");
    await press(page, "Discard draft");
    await accept.waitFor({ state: "hidden" });
    await failure.waitFor({ state: "hidden" });
    assert.equal(await revision(page), before, "a discard appends no revision");
    await partItem(page, "p-head")
      .and(page.getByRole("treeitem", { name: "snout", includeHidden: true }))
      .waitFor({ state: "attached" });
  });

  await step("an agent may edit directly once the person allows it", async () => {
    assert.ok(agent);
    await page.getByRole("button", { name: "Workshop presence and access" }).click();
    await page.getByRole("switch", { name: "Agent edits need your approval" }).click();
    await page
      .getByRole("switch", { name: "Agent edits need your approval", checked: false })
      .waitFor();
    await page.keyboard.press("Escape");
    const now = await revision(page);
    const direct = await agent.call(
      "apply",
      envelope(
        { type: "edit", ops: [{ op: "part.set", part: "p-body", set: { color: "#556b2f" } }] },
        now,
      ),
    );
    assert.equal(direct.kind, "committed", JSON.stringify(direct));
    await waitRevision(page, now + 1);
    const history = (await revisions(page))[0];
    assert.match(history ?? "", /qa-agent/);
  });

  const position = async (part: string): Promise<number[]> => {
    assert.ok(agent);
    const head = await agent.call("inspect", { documentId });
    const parts: unknown = Reflect.get(Object(head.document), "parts");
    const found: unknown = Array.isArray(parts)
      ? parts.find((p: unknown) => Reflect.get(Object(p), "id") === part)
      : undefined;
    const value: unknown = Reflect.get(Object(found), "position");
    assert.ok(Array.isArray(value), `${part} has a position`);
    return value.map(Number);
  };
  const pickTransform = async (name: "Select" | "Move") => {
    await page.getByRole("button", { name: "Transform tools" }).click();
    await page.getByRole("button", { name, exact: true }).click();
  };
  const xArrow = async () => {
    const canvas = () => page.locator("#viewport canvas").screenshot({ scale: "device" });
    await pickTransform("Select");
    const before = await canvas();
    await pickTransform("Move");
    const after = await canvas();
    const handle = await page.evaluate(
      async ([baseline, transform]) => {
        const canvas = document.querySelector("#viewport canvas");
        if (!(canvas instanceof HTMLCanvasElement)) throw new Error("No viewport canvas.");
        async function pixels(data: string) {
          const png = new Blob([Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0))], {
            type: "image/png",
          });
          const bitmap = await createImageBitmap(png);
          const { width, height } = bitmap;
          const offscreen = new OffscreenCanvas(width, height);
          const context = offscreen.getContext("2d");
          if (!context) throw new Error("No 2D context.");
          context.drawImage(bitmap, 0, 0);
          bitmap.close();
          return context.getImageData(0, 0, width, height);
        }
        const [first, moving] = await Promise.all([pixels(baseline), pixels(transform)]);
        const plain = first.data;
        const lit = moving.data;
        const points: [number, number][] = [];
        for (let i = 0; i < lit.length; i += 4) {
          const [r, g, b] = [lit[i] ?? 0, lit[i + 1] ?? 0, lit[i + 2] ?? 0];
          const changed =
            Math.abs(r - (plain[i] ?? 0)) +
            Math.abs(g - (plain[i + 1] ?? 0)) +
            Math.abs(b - (plain[i + 2] ?? 0));
          if (changed > 60 && r > 150 && g < 90 && b < 90)
            points.push([(i / 4) % moving.width, Math.floor(i / 4 / moving.width)]);
        }
        if (points.length < 20) throw new Error(`Only ${points.length} red gizmo pixels.`);
        const mx = points.reduce((s, p) => s + p[0], 0) / points.length;
        const my = points.reduce((s, p) => s + p[1], 0) / points.length;
        let sxx = 0;
        let sxy = 0;
        let syy = 0;
        for (const [x, y] of points) {
          sxx += (x - mx) ** 2;
          sxy += (x - mx) * (y - my);
          syy += (y - my) ** 2;
        }
        const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
        const ux = Math.cos(angle);
        const uy = Math.sin(angle);
        const rect = canvas.getBoundingClientRect();
        const scale = rect.width / moving.width;
        const dpr = moving.width / rect.width;
        const visible = points.filter(
          ([x, y]) =>
            document.elementFromPoint(
              rect.left + (x + 0.5) * scale,
              rect.top + (y + 0.5) * scale,
            ) === canvas,
        );
        const axis = visible
          .map((point) => ({ point, along: (point[0] - mx) * ux + (point[1] - my) * uy }))
          .sort((a, b) => a.along - b.along);
        if (!axis.length) throw new Error("The red move axis is covered by workshop controls.");
        const samples = [0.65, 0.55, 0.75, 0.45, 0.85, 0.35, 0.25, 0.9].flatMap((fraction) => {
          const point = axis[Math.floor(axis.length * fraction)]?.point;
          return point
            ? [{ x: rect.left + (point[0] + 0.5) * scale, y: rect.top + (point[1] + 0.5) * scale }]
            : [];
        });
        return {
          samples,
          redPixels: points,
          ux,
          uy,
          red: points.length,
          dpr,
        };
      },
      [before.toString("base64"), after.toString("base64")] as const,
    );
    for (const sample of handle.samples) {
      await page.mouse.move(sample.x, sample.y);
      const hovered = await canvas();
      const highlighted = await page.evaluate(
        async ({ data, pixels }) => {
          const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context = canvas.getContext("2d");
          if (!context) throw new Error("No 2D context.");
          context.drawImage(image, 0, 0);
          image.close();
          const colors = context.getImageData(0, 0, canvas.width, canvas.height).data;
          return pixels.filter(([x, y]) => {
            const offset = (y * canvas.width + x) * 4;
            return (
              (colors[offset] ?? 0) > 150 &&
              (colors[offset + 1] ?? 0) > 150 &&
              (colors[offset + 2] ?? 0) < 130
            );
          }).length;
        },
        { data: hovered.toString("base64"), pixels: handle.redPixels },
      );
      if (highlighted > 20)
        return { ...sample, ux: handle.ux, uy: handle.uy, red: handle.red, dpr: handle.dpr };
    }
    throw new Error("A pointer could not highlight the projected X handle.");
  };

  await step("move a part along one gizmo axis with one commit, then undo", async () => {
    await selectPart(page, "p-body");
    assert.equal(await selectedPartItem(page).getAttribute("data-part-id"), "p-body");
    const arrow = await xArrow();
    console.log("Move axis", arrow);
    const before = await position("p-body");
    const head = await position("p-head");
    const at = await revision(page);
    await page.mouse.move(arrow.x, arrow.y);
    await page.mouse.down();
    await page.mouse.move(arrow.x + arrow.ux * 60, arrow.y + arrow.uy * 60, { steps: 12 });
    assert.equal(await revision(page), at, "a drag in progress commits nothing");
    assert.deepEqual(await position("p-body"), before, "the stored part stays put during the drag");
    await page.mouse.up();
    await waitRevision(page, at + 1);
    const after = await position("p-body");
    const delta = after.map((v, i) => v - (before[i] ?? 0));
    assert.ok(Math.abs(delta[0] ?? 0) > 0.002, `the move went along X: ${delta.join(", ")}`);
    assert.ok(
      Math.abs(delta[1] ?? 0) < 1e-6 && Math.abs(delta[2] ?? 0) < 1e-6,
      `only X changed: ${delta.join(", ")}`,
    );
    assert.deepEqual(await position("p-head"), head, "the head keeps its own placement");
    const latest = (await revisions(page))[0] ?? "";
    assert.match(
      latest,
      /^Revision \d+.*Move /,
      `the newest revision is the person's move: ${latest}`,
    );
    assert.doesNotMatch(latest, /qa-agent/, "the move is attributed to the person");
    results.push({
      step: "gizmo move",
      ms: 0,
      detail: `${arrow.red} red px at DPR ${arrow.dpr.toFixed(2)}; delta ${delta.map((d) => d.toFixed(4)).join(", ")}; ${latest.slice(0, 120)}`,
    });
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await waitRevision(page, at + 2);
    await page.keyboard.press("Escape");
    assert.deepEqual(await position("p-body"), before, "undo puts the part back");
  });

  await step("orbiting the view commits nothing", async () => {
    await pickTransform("Select");
    const at = await revision(page);
    const box = await page.locator("#viewport canvas").boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 24, box.y + 24);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + 90, { steps: 10 });
    await page.mouse.up();
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    assert.equal(await revision(page), at, "an orbit appends no revision");
    assert.equal((await agent?.call("inspect", { documentId }))?.revision, at);
  });

  await step("another edit during a drag cancels the move visibly", async () => {
    assert.ok(agent);
    await selectPart(page, "p-body");
    const arrow = await xArrow();
    console.log("Move axis", arrow);
    const before = await position("p-body");
    const at = await revision(page);
    await page.mouse.move(arrow.x, arrow.y);
    await page.mouse.down();
    await page.mouse.move(arrow.x + arrow.ux * 50, arrow.y + arrow.uy * 50, { steps: 10 });
    const remote = await agent.call("apply", {
      request: {
        format: "irudd.command",
        version: 1,
        requestId: `qa-${crypto.randomUUID()}`,
        documentId,
        expectedRevision: at,
        command: {
          type: "edit",
          ops: [{ op: "part.set", part: "p-body", set: { color: "#6b4f2f" } }],
        },
      },
    });
    assert.equal(remote.kind, "committed", JSON.stringify(remote));
    await page.waitForSelector(
      "[data-workshop-banner=error]:not([hidden]):has-text('Move cancelled')",
    );
    await page.mouse.move(arrow.x + arrow.ux * 80, arrow.y + arrow.uy * 80, { steps: 4 });
    await page.mouse.up();
    await waitRevision(page, at + 1);
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    const head = await agent.call("inspect", { documentId });
    assert.equal(head.revision, at + 1, "only the agent's edit was appended");
    assert.deepEqual(await position("p-body"), before, "the cancelled move changed nothing");
    results.push({
      step: "drag conflict banner",
      ms: 0,
      detail: ((await page.textContent("[data-workshop-banner]")) ?? "").slice(0, 200),
    });
    await page.click("[data-workshop-banner] button:has-text('Dismiss')");
  });

  await step("steer the paired agent: bind, send, acknowledge, apply, cancel", async () => {
    assert.ok(agent);
    await page.getByRole("button", { name: /Workshop presence and access/ }).click();
    await press(page, "Bind conversation");
    await choose(page, "How to reach the conversation", "Inbox only (no push)");
    await page.getByRole("textbox", { name: "Conversation", exact: true }).fill("qa-session");
    await press(page, "Bind");
    const route = await page.getByText(/^Agent inbox for qa-session/).innerText();
    await page.keyboard.press("Escape");
    await openChat(page);
    await page.getByRole("textbox", { name: "Steering message" }).fill("Make the tail longer");
    await press(page, "Send to qa-agent");
    const item = messageRow(page, "Make the tail longer");
    await item.getByText("In inbox", { exact: true }).waitFor();
    const inbox = await agent.call("inbox.read", {});
    const message = inbox.messages.find((m) => m.text === "Make the tail longer");
    assert.ok(message, "the agent reads the message from its inbox");
    assert.equal(message.documentId, documentId, "the message refers to the character on screen");
    await agent.call("inbox.ack", { messageId: message.messageId });
    await item.getByText("Agent acknowledged", { exact: true }).waitFor();
    const now = await revision(page);
    const requestId = `qa-${crypto.randomUUID()}`;
    const edit = await agent.call("apply", {
      request: {
        format: "irudd.command",
        version: 1,
        requestId,
        documentId,
        expectedRevision: now,
        command: {
          type: "edit",
          ops: [{ op: "part.rename", part: "p-body", label: "long torso" }],
        },
      },
    });
    assert.equal(edit.kind, "committed", JSON.stringify(edit));
    await agent.call("inbox.applied", { messageId: message.messageId, documentId, requestId });
    await item.getByText(`Applied in revision ${now + 1}`, { exact: true }).waitFor();

    await page
      .getByRole("textbox", { name: "Steering message" })
      .fill("Suggest a longer tail as a proposal");
    await press(page, "Send to qa-agent");
    const drafted = messageRow(page, "Suggest a longer tail as a proposal");
    await drafted.getByText("In inbox", { exact: true }).waitFor();
    const draftMessage = (await agent.call("inbox.read", {})).messages.find(
      (m) => m.text === "Suggest a longer tail as a proposal",
    );
    assert.ok(draftMessage);
    await agent.call("inbox.ack", { messageId: draftMessage.messageId });
    const proposed = await revision(page);
    const draftRequest = `qa-${crypto.randomUUID()}`;
    const draft = await agent.call("apply", {
      request: {
        format: "irudd.command",
        version: 1,
        requestId: draftRequest,
        documentId,
        expectedRevision: proposed,
        command: {
          type: "proposal.create",
          proposal: "prop-qa-tail",
          summary: "Longer tail",
          content: {
            kind: "ops",
            ops: [{ op: "part.rename", part: "p-body", label: "tailed torso" }],
          },
        },
      },
    });
    assert.equal(draft.kind, "committed", JSON.stringify(draft));
    await agent.call("inbox.applied", {
      messageId: draftMessage.messageId,
      documentId,
      requestId: draftRequest,
    });
    await drafted.getByText("Awaiting review", { exact: true }).first().waitFor();
    assert.doesNotMatch(await drafted.innerText(), /Applied in revision|Accepted in revision/);
    await press(page, "Close chat");
    await page.getByText("Longer tail", { exact: true }).waitFor();
    const reviewed = await revision(page);
    await press(page, "Accept draft");
    await waitRevision(page, reviewed + 1);
    await openChat(page);
    await drafted.getByText(`Accepted in revision ${reviewed + 1}`, { exact: true }).waitFor();
    await page.getByRole("textbox", { name: "Steering message" }).fill("Never mind the ears");
    await press(page, "Send to qa-agent");
    const second = messageRow(page, "Never mind the ears");
    await second.getByRole("button", { name: "Cancel message", exact: true }).click();
    await second.getByText("Cancelled", { exact: true }).waitFor();
    results.push({ step: "steering identity", ms: 0, detail: route });
  });

  await step(
    "replay personal choices, send visual directions and review protected geometry",
    async () => {
      assert.ok(agent);
      await page.getByRole("button", { name: "Close chat" }).click();
      await verifyVariation(page, agent, documentId);
    },
  );

  await step("export the head as a clay GLB and play it", async () => {
    await page.getByRole("tab", { name: "Export", exact: true }).click();
    await press(page, "Export GLB");
    await page
      .getByRole("region", { name: "Export result" })
      .getByRole("button", { name: "Check file", exact: true })
      .click();
    await page.getByRole("region", { name: "Check file" }).waitFor();
    await page
      .getByRole("status")
      .filter({ hasText: /\d clips/ })
      .waitFor();
    const playerStatus = await page
      .getByRole("status")
      .filter({ hasText: /\d clips/ })
      .innerText();
    const clips = Number(/(\d+) clips/.exec(playerStatus)?.[1]);
    assert.ok(clips > 0, "the export carries clips");
    const exports = readdirSync(join(projectDir, "exports"));
    assert.equal(exports.length, 1);
    results.push({ step: "export file", ms: 0, detail: exports.join(",") });
  });

  await step("save a fixed-size inspection sheet without touching the live view", async () => {
    await press(page, "Save inspection sheet");
    await page.getByRole("status").filter({ hasText: "Saved" }).waitFor();
    const dirs = readdirSync(join(projectDir, "inspections"));
    assert.equal(dirs.length, 1);
    const dir = join(projectDir, "inspections", dirs[0] ?? "");
    const sheet: unknown = JSON.parse(readFileSync(join(dir, "sheet.json"), "utf8"));
    results.push({
      step: "sheet",
      ms: 0,
      detail: JSON.stringify(Reflect.get(Object(sheet), "gpu")),
    });
    for (const view of ["threequarter", "front", "side", "back", "overhead"]) {
      const decoded = await decodeInPage(page, join(dir, `${view}.png`));
      assert.equal(decoded.width, 512);
      assert.equal(decoded.height, 512);
      for (const corner of decoded.corners)
        assert.equal(corner[3], 255, `${view} corner is opaque`);
    }
  });

  const finalRevision = await step("use the selection keyboard commands", async () => {
    await press(page, "Close Check file");
    await tab(page, "Refine");
    const id = await namedPart(page, /\btail\b/i);
    await selectPart(page, id);
    await page.locator("#viewport").focus();
    const protect = page.getByRole("button", { name: "Keep shape", exact: true });
    await page.keyboard.press("L");
    assert.equal(await protect.getAttribute("aria-pressed"), "true");
    await page.keyboard.press("L");
    assert.equal(await protect.getAttribute("aria-pressed"), "false");
    const before = await revision(page);
    for (const [index, key] of ["Shift+D", "Control+M", "Delete"].entries()) {
      await page.keyboard.press(key);
      await waitRevision(page, before + index + 1);
    }
    return revision(page);
  });
  agent?.close();
  agent = undefined;
  await step("quit", () => (app ? app.close() : Promise.resolve()));
  app = undefined;

  await step("reopen the project and find the same head", async () => {
    app = await launch(["--open", join(repository, "examples", "fen-crown.glb")]);
    page = app.page;
    await page.getByRole("tab", { name: "Refine", exact: true }).click();
    await partItems(page).first().waitFor({ state: "attached" });
    assert.equal(await revision(page), finalRevision);
    await partItem(page, "p-head")
      .and(page.getByRole("treeitem", { name: "snout", includeHidden: true }))
      .waitFor({ state: "attached" });
    await partItem(page, "p-body")
      .and(page.getByRole("treeitem", { name: "torso", includeHidden: true }))
      .waitFor({ state: "attached" });
  });
  await step("a GLB opened with --open has no recipe and still plays", async () => {
    await page.keyboard.press("Control+l");
    await page.getByRole("button", { name: /fen-crown\.glb/i }).click();
    await page.waitForSelector(".pl-status:has-text('fen-crown.glb')");
    await page.waitForSelector(".pl-origin:has-text('No workshop recipe')");
  });
  await verifyFirstDraftFrame(page);
  await step("quit again", () => (app ? app.close() : Promise.resolve()));
  app = undefined;
}

try {
  await run();
} finally {
  agent?.close();
  await app?.close().catch(() => undefined);
  console.log(JSON.stringify({ results, problems, scratch: keep ? scratch : undefined }, null, 2));
  if (!keep) rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
if (problems.length) {
  console.error("Page errors were reported.");
  process.exitCode = 1;
}
