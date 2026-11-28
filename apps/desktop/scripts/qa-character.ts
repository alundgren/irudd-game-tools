import {
  currentCharacter,
  partItems,
  choose,
  createHuman,
  openCharacter,
  saveCharacter,
  openExample,
  press,
  redo,
  section,
  selectPart,
  tab,
  undo,
} from "./core-controls.js";
import { poseClipName } from "@irudd/character";
import { isJson, jsonEqual } from "@irudd/document";
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import { launchEditor, callEditor as call, type Running } from "./editor-session.js";
import { type Page } from "@playwright/test";
import {
  readZipDirectory,
  readZipEntry,
  writeZip,
} from "../../../packages/workshop/src/service/zip.js";
import { verifyShapes } from "./shape-check.js";
import { verifyMotion } from "./motion-check.js";
import { verifyCreatures } from "./creature-check.js";
import { verifySurface } from "./surface-check.js";
import { verifyDisplay } from "./display-check.js";
import { appEnvironment } from "./electron.js";

const { values } = parseArgs({
  options: {
    keep: { type: "boolean" },
    executable: { type: "string" },
    only: { type: "string" },
    out: { type: "string" },
  },
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
});
if (!values.executable)
  throw new Error("Give the packaged app with --executable <Irudd Workshop.exe>.");
const executable = resolve(values.executable);
const only = values.only ? new Set(values.only.split(",")) : undefined;
if (
  only &&
  [...only].some((name) => !["shape", "surface", "display", "motion", "creature"].includes(name))
)
  throw new Error(
    "--only takes a comma-separated list of shape, surface, display, motion and creature.",
  );
const clients = join(dirname(executable), "resources", "app", "dist", "clients");
for (const file of [executable, join(clients, "irudd.mjs")])
  if (!existsSync(file)) throw new Error(`No ${file}.`);
const scratch = mkdtempSync(join(tmpdir(), "irudd-character-qa-"));
const out = values.out
  ? resolve(values.out)
  : mkdtempSync(join(tmpdir(), "irudd-character-output-"));
const stateDir = join(scratch, "state");
const files = join(scratch, "files");
mkdirSync(files);
const env = appEnvironment({
  IRUDD_STATE_DIR: stateDir,
  IRUDD_LAUNCHER_QUIET: "1",
  PATH: join(process.env["SystemRoot"] ?? "C:\\Windows", "System32"),
});
let documentId = "";
const results: { step: string; ms: number; detail?: string }[] = [];
const problems: string[] = [];

async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    const value = await run();
    const ms = Math.round(performance.now() - started);
    const detail = typeof value === "string" ? value : undefined;
    results.push({ step: name, ms, ...(detail ? { detail } : {}) });
    console.log(`ok   ${name} (${ms} ms)${detail ? `: ${detail}` : ""}`);
    return value;
  } catch (error) {
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    const page = app?.page;
    if (page)
      for (const id of ["status", "banner", "status-right"])
        console.log(
          `  #${id}: ${((await page.textContent(`#${id}`).catch(() => "")) ?? "").slice(0, 600)}`,
        );
    throw error;
  }
}

function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

function picture(index: number): Uint8Array {
  const size = 16;
  const rows: number[] = [];
  for (let y = 0; y < size; y++) {
    rows.push(0);
    for (let x = 0; x < size; x++) {
      const on = (x + y + index) % 4 < 2;
      rows.push(on ? 40 + index * 23 : 230, on ? 200 - index * 17 : 90, on ? 120 : index * 25, 255);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", header),
      chunk("IDAT", zlib.deflateSync(Buffer.from(rows))),
      chunk("IEND", new Uint8Array()),
    ]),
  );
}

const sha = (bytes: Uint8Array) => "sha256:" + createHash("sha256").update(bytes).digest("hex");

const launch = (extra: string[]) =>
  launchEditor(executable, extra, join(scratch, "user-data"), env, problems, undefined, true);

let requests = 0;
async function apply(page: Page, expectedRevision: number, command: unknown): Promise<unknown> {
  requests += 1;
  const result = await call(page, "apply", {
    request: {
      format: "irudd.command",
      version: 1,
      requestId: `qa-character-${process.pid}-${requests}`,
      documentId,
      expectedRevision,
      command,
    },
  });
  return result;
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

async function waitStatus(page: Page, pattern: RegExp): Promise<string> {
  await page.waitForFunction(
    (source) => new RegExp(source).test(document.querySelector("#status")?.textContent ?? ""),
    pattern.source,
    { timeout: 30_000 },
  );
  return (await page.textContent("#status")) ?? "";
}

const asNode = { ...env, ELECTRON_RUN_AS_NODE: "1" };
const clientArgs = (entry: string, args: ReadonlyArray<string>) => [
  "--no-warnings=ExperimentalWarning",
  join(clients, entry),
  ...args,
];

function irudd(...args: string[]): { code: number; out: string; err: string } {
  const run = spawnSync(executable, clientArgs("irudd.mjs", args), {
    env: asNode,
    encoding: "utf8",
    windowsHide: true,
    timeout: 60_000,
  });
  return { code: run.status ?? -1, out: run.stdout, err: run.stderr };
}

function entries(file: string): Map<string, Uint8Array> {
  const bytes = new Uint8Array(readFileSync(file));
  return new Map(readZipDirectory(bytes).map((e) => [e.name, readZipEntry(bytes, e)] as const));
}

function repack(
  source: string,
  name: string,
  change: (f: Map<string, Uint8Array>) => void,
): string {
  const f = entries(source);
  change(f);
  const target = join(files, name);
  writeFileSync(
    target,
    writeZip([...f].map(([n, b]) => ({ name: n, bytes: b, deflate: !n.startsWith("assets/") }))),
  );
  return target;
}

let app: Running | undefined;
let host: ChildProcess | undefined;

const projectB = join(scratch, "project-b");
const projectC = join(scratch, "project-c");
const saved = join(files, "Portable walker.irudd-character");
try {
  app = await step("launch without a project file or folder", () => launch([]));
  let page = app.page;
  await page
    .getByRole("button", { name: "Open character…", exact: true })
    .and(page.locator(":enabled"))
    .waitFor();
  await step("create a random human in memory and save it only on request", async () => {
    const info = await call(page, "project.info", {});
    assert.equal(Reflect.get(Object(info), "label"), "Untitled project");
    const directory: unknown = Reflect.get(Object(info), "directory");
    assert.equal(Reflect.get(Object(info), "file"), ":memory:");
    assert.ok(typeof directory === "string");
    assert.equal(existsSync(directory), false);
    await createHuman(page, 491);
    await waitRevision(page, 1);
    await tab(page, "Refine");
    await partItems(page).first().waitFor({ state: "attached" });
    assert.equal(await partItems(page).count(), 52);
    assert.equal(existsSync(directory), false);
    const humanFile = join(files, "First human.irudd-character");
    assert.ok(app);
    await app.answerDialogs({ save: humanFile });
    await saveCharacter(page);
    await waitStatus(page, /Saved /);
    assert.ok(existsSync(humanFile));
  });
  const display = () => verifyDisplay(page, join(out, "display"));
  if (!only) await step("inspect the random human in display modes and camera angles", display);
  const studies: { id: string; file: string; revision: number; document: unknown }[] = [];
  async function saveStudy(name: string, revision: number) {
    const id = await currentCharacter(page),
      file = join(files, name + ".irudd-character");
    const document: unknown = Reflect.get(
      Object(await call(page, "current", { documentId: id })),
      "document",
    );
    await app?.answerDialogs({ save: file });
    await saveCharacter(page);
    await waitStatus(page, new RegExp("as " + name));
    studies.push({ id, file, revision, document });
  }
  if (only) {
    const checks = {
      display,
      creature: () => verifyCreatures(page, join(out, "creature"), saveStudy),
      shape: () => verifyShapes(page, join(out, "shape"), saveStudy),
      surface: () =>
        verifySurface(page, join(out, "surface"), (revision) => saveStudy("Face marks", revision)),
      motion: () => verifyMotion(page, join(out, "motion"), saveStudy),
    };
    let failed = false;
    for (const [name, run] of Object.entries(checks)) {
      if (!only.has(name)) continue;
      try {
        await step<unknown>(name, async () => {
          if (name === "surface") {
            await createHuman(page, 492);
            await waitRevision(page, 1);
          }
          return run();
        });
      } catch {
        failed = true;
      }
    }
    if (failed) throw new Error("A selected character check failed.");
  } else {
    await step("edit surfaces, styling and wardrobe with shape tools", () =>
      verifyShapes(page, join(out, "shape"), saveStudy),
    );
    await step("pose, play and save human and creature motion", () =>
      verifyMotion(page, join(out, "motion"), saveStudy),
    );
    await step("generate, sculpt and coat creatures and mount adult wings", () =>
      verifyCreatures(page, join(out, "creature"), saveStudy),
    );
    const details = await step("paint, fit and shape surfaces in the workshop", () =>
      verifySurface(page, join(out, "surface"), (revision) => saveStudy("Face marks", revision)),
    );
    await saveStudy("Surface study", details.revision);
    const parts = await step(
      "start a character from New character from… (frame creature)",
      async () => {
        await openExample(page, /Frame creature.*Marsh walker/);
        await tab(page, "Refine");
        await waitRevision(page, 1);
        documentId = await currentCharacter(page);
        assert.match(documentId, /^doc-frame-creature-/);
        await apply(page, 1, {
          type: "edit",
          ops: [{ op: "document.label", label: "Portable walker" }],
        });
        await waitRevision(page, 2);
        const current: unknown = await call(page, "current", { documentId });
        const list: unknown = Reflect.get(
          Object(Reflect.get(Object(current), "document")),
          "parts",
        );
        assert.ok(Array.isArray(list) && list.length >= 2);
        return list.map((p: unknown) => String(Reflect.get(Object(p), "id")));
      },
    );
    const [first = "", second = ""] = parts;
    const pictures = Array.from({ length: 9 }, (_, i) => picture(i));
    await step("stage nine small pictures and declare them", async () => {
      for (const bytes of pictures)
        await call(page, "art.put", {
          digest: sha(bytes),
          mediaType: "image/png",
          offset: 0,
          total: bytes.length,
          base64: Buffer.from(bytes).toString("base64"),
        });
      await apply(page, 2, {
        type: "edit",
        ops: pictures.map((bytes, i) => ({
          op: "asset.add",
          asset: {
            digest: sha(bytes),
            mediaType: "image/png",
            byteLength: bytes.length,
            role: i === 0 ? "paint-atlas" : "reference",
          },
        })),
      });
      await waitRevision(page, 3);
      return `${pictures.reduce((n, p) => n + p.length, 0)} bytes in 9 PNGs`;
    });
    await step("recolour a part, rename it, add a pose and namespaced metadata", async () => {
      await apply(page, 3, {
        type: "edit",
        ops: [{ op: "part.set", part: first, set: { color: "#6a8f4e" } }],
      });
      await apply(page, 4, {
        type: "edit",
        ops: [{ op: "part.rename", part: first, label: "Carried trunk" }],
      });
      await apply(page, 5, {
        type: "edit",
        ops: [
          {
            op: "pose.set",
            pose: {
              id: "pose-wave",
              label: "Wave",
              joints: [{ part: second, rotation: [0, 0, 0.6, 0.8] }],
            },
          },
        ],
      });
      await apply(page, 6, {
        type: "edit",
        ops: [{ op: "extension.set", namespace: "com.example.notes", value: { mood: "curious" } }],
      });
      await waitRevision(page, 7);
      await page
        .locator("#outliner .core-tree-name")
        .filter({ hasText: /^Carried trunk$/ })
        .waitFor({ state: "attached" });
    });
    await step(
      "a catalog dependency is refused because this desktop installs no catalog",
      async () => {
        const result: unknown = await apply(page, 7, {
          type: "edit",
          ops: [
            {
              op: "catalog.set",
              dependency: { id: "irudd.parts", digest: `sha256:${"c".repeat(64)}` },
            },
          ],
        });
        assert.equal(Reflect.get(Object(result), "kind"), "rejected");
        const text = JSON.stringify(result);
        assert.match(text, /catalog-missing/);
        return "rejected with catalog-missing; nothing written";
      },
    );
    await step("rename by mistake, then click Undo", async () => {
      await apply(page, 7, {
        type: "edit",
        ops: [{ op: "part.rename", part: second, label: "Oops" }],
      });
      await waitRevision(page, 8);
      await undo(page);
      await waitRevision(page, 9);
      await page
        .locator("#outliner .core-tree-name")
        .filter({ hasText: /^Oops$/ })
        .waitFor({ state: "detached" });
    });
    const savedText = await step("click Save character… and write the file", async () => {
      await app?.answerDialogs({ save: saved });
      await saveCharacter(page);
      const text = await waitStatus(page, /^Saved /);
      assert.ok(existsSync(saved));
      const f = entries(saved);
      const names = [...f.keys()];
      assert.deepEqual(names.slice(0, 3), ["manifest.json", "document.json", "history.jsonl"]);
      assert.equal(names.filter((n) => /^assets\/[0-9a-f]{64}\.png$/.test(n)).length, 9);
      for (const bytes of pictures)
        assert.deepEqual(
          f.get(`assets/${sha(bytes).slice(7)}.png`),
          bytes,
          "picture bytes unchanged",
        );
      const manifest: unknown = JSON.parse(new TextDecoder().decode(f.get("manifest.json")));
      assert.deepEqual(Reflect.get(Object(manifest), "metadata"), ["com.example.notes"]);
      return `${text} (${readFileSync(saved).length} bytes)`;
    });
    void savedText;
    await step("quit project A after discarding its unsaved test characters", async () => {
      assert.ok(app);
      const discard = page
        .getByRole("alertdialog", { name: "Save changes before leaving?" })
        .getByRole("button", { name: "Discard", exact: true });
      await Promise.all([
        app.close(),
        discard.click().catch((error: unknown) => {
          if (!page.isClosed()) throw error;
        }),
      ]);
      app = undefined;
    });

    app = await step("launch again on a fresh project B", () =>
      launch(["--project", projectB, "--create"]),
    );
    page = app.page;
    await page
      .getByRole("button", { name: "Open character…", exact: true })
      .and(page.locator(":enabled"))
      .waitFor();
    const brokenArt = repack(saved, "missing-picture.irudd-character", (f) => {
      const name = [...f.keys()].find((n) => n.startsWith("assets/"));
      if (name) f.delete(name);
    });
    const brokenPose = repack(saved, "bad-pose.irudd-character", (f) => {
      const doc: unknown = JSON.parse(new TextDecoder().decode(f.get("document.json")));
      const poses: unknown = Reflect.get(Object(doc), "poses");
      assert.ok(Array.isArray(poses));
      Reflect.set(Object(poses[0]), "joints", [{ part: "p-missing", rotation: [0, 0, 0, 1] }]);
      f.set("document.json", new TextEncoder().encode(JSON.stringify(doc)));
    });
    for (const [file, expected] of [
      [brokenArt, /lacks/],
      [brokenPose, /Pose pose-wave names a missing part p-missing/],
    ] as const)
      await step(
        `Open character… refuses ${file.split(/[\\/]/).pop() ?? ""} and lists the problem`,
        async () => {
          await app?.answerDialogs({ open: file });
          await openCharacter(page);
          await page.waitForSelector("[data-workshop-banner]:not([hidden]) .problems li", {
            timeout: 20_000,
          });
          const banner = (await page.textContent("[data-workshop-banner]")) ?? "";
          assert.match(banner, /nothing was written/);
          assert.match(banner, expected);
          const docs: unknown = await call(page, "documents", {});
          assert.ok(Array.isArray(docs) && docs.length === 0, "no document written");
          await page.click("[data-workshop-banner] button");
          return banner.replace(/\s+/g, " ").slice(0, 200);
        },
      );
    await step("Open character… opens the saved file with its history and pictures", async () => {
      await app?.answerDialogs({ open: saved });
      await openCharacter(page);
      const text = await waitStatus(page, /^Opened /);
      assert.equal(await currentCharacter(page), documentId);
      await waitRevision(page, 9);
      await page
        .locator("#outliner .core-tree-name")
        .filter({ hasText: /^Carried trunk$/ })
        .waitFor({ state: "attached" });
      const inspect: unknown = await call(page, "inspect", { documentId });
      const doc: unknown = Reflect.get(Object(inspect), "document");
      const poses: unknown = Reflect.get(Object(doc), "poses");
      assert.ok(Array.isArray(poses) && Reflect.get(Object(poses[0]), "id") === "pose-wave");
      assert.deepEqual(Reflect.get(Object(doc), "extensions"), {
        "com.example.notes": { mood: "curious" },
      });
      const assets: unknown = Reflect.get(Object(doc), "assets");
      assert.ok(Array.isArray(assets) && assets.length === 9);
      for (const bytes of pictures) {
        const read: unknown = await call(page, "project.image", { digest: sha(bytes), offset: 0 });
        assert.equal(Reflect.get(Object(read), "base64"), Buffer.from(bytes).toString("base64"));
      }
      const history: unknown = Reflect.get(Object(inspect), "history");
      assert.ok(Array.isArray(history) && history.length === 9);
      assert.equal(
        Reflect.get(Object(history[7]), "undone"),
        true,
        "the mistaken rename stays undone",
      );
      return text;
    });
    await step("Redo brings back the undone rename; Undo removes it again", async () => {
      await redo(page);
      await waitRevision(page, 10);
      await page
        .locator("#outliner .core-tree-name")
        .filter({ hasText: /^Oops$/ })
        .waitFor({ state: "attached" });
      await undo(page);
      await waitRevision(page, 11);
      await page
        .locator("#outliner .core-tree-name")
        .filter({ hasText: /^Oops$/ })
        .waitFor({ state: "detached" });
    });

    const cliSaved = join(files, "from-cli.irudd-character");
    await step("irudd save writes the character from project B's desktop host", async () => {
      const run = irudd("save", documentId, cliSaved, "--project", projectB);
      assert.equal(run.code, 0, run.err);
      assert.ok(existsSync(cliSaved));
      return run.out.split("\n")[0] ?? "";
    });
    await step(
      "reopen the saved character, motion and surface studies and verify every edit",
      async () => {
        for (const study of studies) {
          await app?.answerDialogs({ open: study.file });
          await openCharacter(page);
          await page.waitForFunction(
            (id) =>
              document
                .querySelector("[data-current-character]")
                ?.getAttribute("data-current-character") === id,
            study.id,
          );
          await waitRevision(page, study.revision);
          const humanPose = study.file.endsWith("Human motion.irudd-character");
          if (humanPose || study.file.endsWith("Creature motion.irudd-character")) {
            await tab(page, "Test");
            const name = poseClipName(humanPose ? "Raised shoulder" : "Folded wing");
            await choose(page, "Pose or clip", name);
            await tab(page, "Export");
            await section(page, "Game export");
            await choose(page, "Export preset", "Clay");
            const exports = join(projectB, "exports");
            const previous = new Set(existsSync(exports) ? readdirSync(exports) : []);
            await press(page, "Export GLB");
            await page.waitForFunction(
              () => document.querySelector("#status")?.textContent?.startsWith("Exported "),
              null,
              { timeout: 120000 },
            );
            const filename = readdirSync(exports).find(
              (name) => !previous.has(name) && name.endsWith(".glb"),
            );
            assert.ok(filename, "Export wrote a new GLB");
            const bytes = readFileSync(join(exports, filename));
            assert.equal(bytes.toString("ascii", 0, 4), "glTF");
            const json: unknown = JSON.parse(
              bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
            );
            const animations: unknown = Reflect.get(Object(json), "animations");
            assert.ok(Array.isArray(animations));
            for (const clip of ["Walk", "Idle", name, ...(humanPose ? [] : ["Fly"])])
              assert.ok(
                animations.some((a: unknown) => {
                  const channels: unknown = Reflect.get(Object(a), "channels");
                  return (
                    Reflect.get(Object(a), "name") === clip &&
                    Array.isArray(channels) &&
                    channels.length > 0
                  );
                }),
                clip,
              );
            writeFileSync(join(out, "motion", humanPose ? "human.glb" : "creature.glb"), bytes);
          }
          const restored: unknown = Reflect.get(
            Object(await call(page, "current", { documentId: study.id })),
            "document",
          );
          assert.ok(isJson(restored) && isJson(study.document));
          assert.ok(jsonEqual(restored, study.document), "Every saved edit survived reopening.");
        }
        await tab(page, "Refine");
        await selectPart(page, details.hand);
        await section(page, "Fitted details");
        await section(page, "Hand");
        assert.equal(await page.getByLabel("Fingers", { exact: true }).inputValue(), "3");
      },
    );
    await step("quit project B", async () => {
      await app?.close();
      app = undefined;
    });
    await step("the packaged headless host serves a fresh project C", async () => {
      host = spawn(executable, clientArgs("irudd-host.mjs", [projectC, "--create"]), {
        env: asNode,
        stdio: "ignore",
        windowsHide: true,
      });
      for (let i = 0; i < 200; i++) {
        if (irudd("status", "--project", projectC).code === 0) return;
        await new Promise((done) => setTimeout(done, 150));
      }
      throw new Error("The headless host did not come up.");
    });
    await step("irudd open refuses a damaged file with diagnostics and exit 4", async () => {
      const run = irudd("open", brokenArt, "--project", projectC);
      assert.equal(run.code, 4, run.out + run.err);
      assert.match(run.out, /nothing was written/);
      const list = irudd("list", "--project", projectC, "--json");
      assert.deepEqual(JSON.parse(list.out), []);
      return run.out.split("\n").slice(0, 2).join(" | ");
    });
    await step("irudd open opens the CLI-saved file in project C", async () => {
      const run = irudd("open", cliSaved, "--project", projectC);
      assert.equal(run.code, 0, run.err);
      const history = irudd("history", documentId, "--project", projectC);
      assert.equal(history.code, 0, history.err);
      const show = irudd("show", documentId, "--project", projectC, "--json");
      assert.match(show.out, /Carried trunk/);
      assert.match(show.out, /com\.example\.notes/);
      return run.out.split("\n")[0] ?? "";
    });
  }
} finally {
  if (app) await app.close().catch(() => undefined);
  if (host && host.exitCode === null) {
    const stopped = new Promise((done) => host?.once("exit", done));
    host.kill();
    await stopped;
  }
  console.log(JSON.stringify({ executable, out, scratch, results, problems }, null, 2));
  if (!values.keep) rmSync(scratch, { recursive: true, force: true, maxRetries: 10 });
}
assert.deepEqual(problems, [], "no page errors");
