import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { CDPSession, Page } from "@playwright/test";
import { createCreature, openExample } from "./core-controls.js";
import { launchEditor, type Running } from "./editor-session.js";
import { appEnvironment } from "./electron.js";

const { values } = parseArgs({
  options: {
    executable: { type: "string" },
    repeats: { type: "string" },
    hidden: { type: "boolean" },
    profile: { type: "string" },
    json: { type: "string" },
  },
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
});
if (!values.executable) throw new Error("Give the packaged app with --executable.");
const executable = resolve(values.executable);
const repeats = Number(values.repeats ?? 5);
const profiles = values.profile ? resolve(values.profile) : undefined;
if (profiles) mkdirSync(profiles, { recursive: true });
const scratch = mkdtempSync(join(tmpdir(), "irudd-tab-switch-"));
const problems: string[] = [];
const started = performance.now();

type Sample = { settled: number; shown: number; busy: number; longest: number };
const results = new Map<string, Sample[]>();
const stageNames = ["start", "draft", "refine", "test", "export"] as const;
type StageName = (typeof stageNames)[number];
type Condition = { stage?: StageName; tab?: string; character?: boolean };
type Recorder = {
  frames: number[];
  tasks: [number, number][];
  input: number;
  shown: number;
  condition: Condition | undefined;
};
declare global {
  interface Window {
    tabSwitchRecorder?: Recorder;
  }
}

async function installRecorder(page: Page) {
  await page.evaluate(() => {
    if (window.tabSwitchRecorder) return;
    const recorder: Recorder = { frames: [], tasks: [], input: 0, shown: 0, condition: undefined };
    const met = (condition: Condition) => {
      const stage = document.querySelector(".workshop-shell")?.getAttribute("data-stage");
      if (condition.stage && stage !== condition.stage) return false;
      if (condition.character && (!stage || stage === "start")) return false;
      if (stage === "start") return !!document.querySelector(".shell-launchpad:not([hidden])");
      if (
        !document.querySelector(
          '.shell-inspector:not([hidden]) [role="tabpanel"] [data-inspector-section]',
        )
      )
        return false;
      if (!condition.tab) return true;
      const selected = document.querySelector(
        '[aria-label="Inspector tabs"] [role="tab"][aria-selected="true"]',
      );
      return selected?.textContent?.trim() === condition.tab;
    };
    const loop = (time: number) => {
      recorder.frames.push(time);
      if (recorder.frames.length > 6000) recorder.frames.splice(0, 3000);
      if (recorder.condition && recorder.input && !recorder.shown && met(recorder.condition))
        recorder.shown = time;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        recorder.tasks.push([entry.startTime, entry.startTime + entry.duration]);
    }).observe({ type: "longtask" });
    for (const type of ["keydown", "pointerdown"])
      addEventListener(
        type,
        (event) => {
          if (recorder.condition && !recorder.shown) recorder.input = event.timeStamp;
        },
        { capture: true },
      );
    window.tabSwitchRecorder = recorder;
  });
}

function measure(page: Page) {
  return page.evaluate(() => {
    const recorder = window.tabSwitchRecorder;
    if (!recorder?.shown) return undefined;
    const { frames, tasks, input, shown } = recorder;
    const now = performance.now();
    let busyEnd = shown;
    let busy = 0;
    let longest = 0;
    for (const [from, to] of tasks) {
      if (to < input) continue;
      busy += to - Math.max(from, input);
      longest = Math.max(longest, to - Math.max(from, input));
      busyEnd = Math.max(busyEnd, to);
    }
    const after = frames.filter((time) => time >= input);
    let slowFrames = 0;
    for (let index = 1; index < after.length; index++) {
      if ((after[index] ?? 0) - (after[index - 1] ?? 0) <= 50) continue;
      slowFrames++;
      busyEnd = Math.max(busyEnd, after[index] ?? 0);
    }
    return {
      settled: (after.find((time) => time >= busyEnd) ?? now) - input,
      shown: shown - input,
      busy,
      longest,
      slowFrames,
      quietFor: now - busyEnd,
    };
  });
}

async function timed(page: Page, condition: Condition, input: () => Promise<void>, label: string) {
  const occurrence = results.get(label)?.length ?? 0;
  const cdp: CDPSession | undefined =
    profiles && occurrence < 2 ? await page.context().newCDPSession(page) : undefined;
  if (cdp) {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 250 });
    await cdp.send("Profiler.start");
  }
  await page.evaluate((next) => {
    if (!window.tabSwitchRecorder) throw new Error("The switch recorder is not installed.");
    Object.assign(window.tabSwitchRecorder, { condition: next, input: 0, shown: 0 });
  }, condition);
  await input();
  await page.waitForFunction(() => !!window.tabSwitchRecorder?.shown, undefined, {
    timeout: 30_000,
  });
  let sample = await measure(page);
  for (let attempt = 0; attempt < 40 && (!sample || sample.quietFor < 600); attempt++) {
    await page.waitForTimeout(150);
    sample = await measure(page);
  }
  if (cdp && profiles) {
    const { profile } = await cdp.send("Profiler.stop");
    const name = `${label.replace(/[^a-z0-9]+/gi, "-")}-${occurrence ? "warm" : "cold"}`;
    writeFileSync(join(profiles, `${name}.cpuprofile`), JSON.stringify(profile));
    await cdp.detach();
  }
  if (!sample) throw new Error(`${label} never showed.`);
  const list = results.get(label) ?? [];
  list.push({
    settled: Math.round(sample.settled),
    shown: Math.round(sample.shown),
    busy: Math.round(sample.busy),
    longest: Math.round(sample.longest),
  });
  results.set(label, list);
  console.log(
    `${label.padEnd(40)} settled ${String(Math.round(sample.settled)).padStart(5)} ms  shown ${String(Math.round(sample.shown)).padStart(5)} ms  long tasks ${Math.round(sample.busy)} ms (max ${Math.round(sample.longest)})  slow frames ${sample.slowFrames}`,
  );
}

function switchStage(page: Page, family: string, from: StageName, to: StageName) {
  return timed(
    page,
    { stage: to },
    () =>
      page
        .getByRole("tablist", { name: "Workshop stages" })
        .getByRole("tab", { name: to.charAt(0).toUpperCase() + to.slice(1), exact: true })
        .click(),
    `${family} stage ${from} → ${to}`,
  );
}

function switchInspectorTab(page: Page, family: string, stage: string, name: string) {
  return timed(
    page,
    { tab: name },
    () =>
      page
        .getByRole("tablist", { name: "Inspector tabs" })
        .getByRole("tab", { name, exact: true })
        .click(),
    `${family} ${stage} tab → ${name}`,
  );
}

function inspectorTabs(page: Page) {
  return page
    .getByRole("tablist", { name: "Inspector tabs" })
    .getByRole("tab")
    .evaluateAll((tabs) => tabs.map((tab) => tab.textContent?.trim() ?? ""));
}

async function currentStage(page: Page) {
  const stage = await page.locator(".workshop-shell").getAttribute("data-stage");
  const known = stageNames.find((name) => name === stage);
  if (!known) throw new Error(`Unknown stage ${stage}`);
  return known;
}

async function measureCharacter(page: Page, family: string) {
  if (!(await page.locator(".shell-inspector:not([hidden])").count()))
    await page.locator("#viewport").press("i");
  await page.locator(".shell-inspector:not([hidden]) [data-inspector-section]").first().waitFor();
  let at = await currentStage(page);
  for (let round = 0; round < repeats; round++)
    for (const next of ["refine", "test", "export", "draft"] as const) {
      if (next === at) continue;
      await switchStage(page, family, at, next);
      at = next;
    }
  for (const stage of ["draft", "refine", "test"] as const) {
    if (stage !== at) await switchStage(page, family, at, stage);
    at = stage;
    const names = await inspectorTabs(page);
    for (let round = 0; round < repeats; round++)
      for (const name of [...names.slice(1), names[0] ?? ""])
        await switchInspectorTab(page, family, stage, name);
  }
  for (let round = 0; round < repeats; round++) {
    await switchStage(page, family, at, "start");
    await switchStage(page, family, "start", "draft");
    at = "draft";
  }
  for (let round = 0; round < repeats; round++) {
    await switchStage(page, family, at, "start");
    const cards = page.locator("[data-recent-character]");
    const card = cards.nth(round % (await cards.count()));
    const same =
      (await card.getAttribute("data-recent-character")) ===
      (await page
        .locator("[data-current-character]")
        .first()
        .getAttribute("data-current-character"));
    await timed(
      page,
      { character: true },
      () => card.getByRole("button").first().click(),
      `${family} start → ${same ? "same" : "other"} recent character`,
    );
    at = await currentStage(page);
  }
}

function summary() {
  const median = (list: number[]) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];
  return [...results].map(([label, samples]) => {
    const warm = samples.slice(1);
    return {
      label,
      cold: samples[0]?.settled,
      warmMedian: warm.length ? median(warm.map(({ settled }) => settled)) : undefined,
      warmMax: warm.length ? Math.max(...warm.map(({ settled }) => settled)) : undefined,
      warmLongTasks: warm.length ? median(warm.map(({ busy }) => busy)) : undefined,
      count: samples.length,
    };
  });
}

let running: Running | undefined;
try {
  running = await launchEditor(
    executable,
    ["--project", join(scratch, "project"), "--create", "--force-device-scale-factor=1"],
    join(scratch, "profile"),
    appEnvironment({ IRUDD_STATE_DIR: join(scratch, "state") }),
    problems,
    undefined,
    !values.hidden,
  );
  await running.sizeWindow(1440, 900);
  const { page } = running;
  await installRecorder(page);
  await openExample(page, "Adult human · Chore jacket, braid");
  await measureCharacter(page, "human");
  await createCreature(page, 4242);
  await measureCharacter(page, "creature");
  const rows = summary();
  console.table(rows);
  if (values.json) writeFileSync(resolve(values.json), JSON.stringify(rows, null, 2));
  if (problems.length) console.log(`Page problems:\n${problems.join("\n")}`);
} finally {
  await running?.close({ discardUntitled: true }).catch(() => undefined);
  rmSync(scratch, { recursive: true, force: true });
  console.log(`Run time ${Math.round((performance.now() - started) / 1000)} s`);
}
