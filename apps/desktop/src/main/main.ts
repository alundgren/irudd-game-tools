import {
  app,
  BrowserWindow,
  Menu,
  clipboard,
  dialog,
  ipcMain,
  nativeImage,
  session,
  shell,
  type IpcMainInvokeEvent,
} from "electron";
import { referenceModels } from "../shared/reference-models.js";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { createConnection } from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { Schema } from "effect";
import { bundledAssets } from "@irudd/character/assets";
import { WorkshopError } from "@irudd/workshop/client";
import { packageExtension } from "@irudd/workshop/contract";
import { sessionCaptureLongEdge, SessionResponse, SessionUpdate } from "@irudd/workshop/wire";
import {
  channels,
  type AppInfo,
  type CharacterFileOutcome,
  type CharacterProblem,
  type ExportRequest,
  type FileAction,
  type LeaveChoice,
  type InspectionSave,
  type LibraryEntry,
  type ProjectState,
  type UpdateAction,
  type UpdateStatus,
  type ViewportCaptureResult,
  updateActions,
} from "../shared/api.js";
import { agentRegistration } from "./agent-registration.js";
import { humanHosting, humanPackPaths, type HumanHosting } from "./human.js";
import { bitmapSize, captureRect, fitLongEdge } from "./capture-geometry.js";
import { isGlb, Library, maxGlbBytes, safeName } from "./library.js";
import {
  isWindowMethod,
  openWorkshop,
  type DesktopSession,
  type WorkshopLink,
} from "./workshop.js";
import { registerReviewScheme, ReviewWorker } from "./review.js";
import { readInstallation } from "./update/installation.js";
import { Updater } from "./update/updates.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, "..");
const rendererPage = path.join(dist, "renderer", "index.html");
const preload = path.join(dist, "preload", "preload.cjs");
const formsDir = path.join(dist, "forms");

registerReviewScheme();

const { values: args } = parseArgs({
  args: process.argv.slice(app.isPackaged ? 1 : 2),
  options: {
    project: { type: "string" },
    study: { type: "string" },
    compare: { type: "string" },
    create: { type: "boolean", default: false },
    hidden: { type: "boolean", default: false },
    "user-data": { type: "string" },
    "dev-server": { type: "string" },
    open: { type: "string", multiple: true },
  },
  strict: false,
  allowPositionals: true,
});
const hidden = args.hidden === true;
if (typeof args["user-data"] === "string") app.setPath("userData", path.resolve(args["user-data"]));

const devPage =
  !app.isPackaged &&
  app.getAppPath() === dist &&
  path.basename(dist) === "dist-dev" &&
  typeof args["dev-server"] === "string"
    ? new URL(args["dev-server"])
    : undefined;
if (devPage && !/^http:\/\/127\.0\.0\.1(?::\d+)?\/index\.html$/.test(devPage.href))
  throw new Error("The workshop development renderer must use a local Vite URL.");
const rendererUrl = devPage?.href ?? pathToFileURL(rendererPage).href;
if (devPage) {
  const address = { host: devPage.hostname, port: Number(devPage.port || 80) };
  const watchdog = setInterval(() => {
    const probe = createConnection(address).unref();
    probe.once("connect", () => probe.destroy());
    probe.once("error", () => {
      clearInterval(watchdog);
      setTimeout(() => process.exit(0), 250).unref();
      app.exit(0);
    });
    probe.setTimeout(750, () => probe.destroy());
  }, 500).unref();
}

function readBuild(): string {
  try {
    const value: unknown = JSON.parse(fs.readFileSync(path.join(dist, "build.json"), "utf8"));
    if (typeof value === "object" && value !== null && "build" in value)
      return typeof value.build === "string" ? value.build : "unknown";
  } catch {}
  return "unknown";
}

let window: BrowserWindow | undefined;
let link: WorkshopLink | undefined;
let windowSession: Promise<DesktopSession> | undefined;
const captureJobs = new Map<string, { deadline: number; longEdge: number }>();
const qaSession: { progress?: (step: number) => void | Promise<void> } | undefined =
  process.env["IRUDD_QA_SESSION"] === "1" && process.argv.includes("--inspect=0") ? {} : undefined;
if (qaSession) Object.defineProperty(globalThis, "iruddQaSession", { value: qaSession });
let unsubscribe: (() => void) | undefined;
let lastError: string | undefined;
let untitled = false;
const unsaved = new Map<string, number>();
let generation = 0;

let fileActionsReady = false;
let leaveRequest: { id: string; answer: (choice: LeaveChoice | null) => void } | undefined;
let leaving: Promise<boolean> | undefined;
let opening = false;
let quitPending = false;

function sendUnsavedCharacters() {
  if (fileActionsReady && window && !window.isDestroyed())
    window.webContents.send(channels.unsavedCharacters, [...unsaved.keys()]);
}

function enableFileItems(enabled: boolean) {
  const file = Menu.getApplicationMenu()?.getMenuItemById("workshop-file");
  for (const item of file?.submenu?.items ?? [])
    if (item.type !== "separator") item.enabled = enabled;
}

async function askToLeave(): Promise<LeaveChoice | null> {
  const active = window;
  if (!fileActionsReady || !active || active.isDestroyed() || active.webContents.isCrashed())
    return null;
  const contents = active.webContents;
  const id = randomUUID();
  let resolve = (_choice: LeaveChoice | null): void => {};
  const promise = new Promise<LeaveChoice | null>((answer) => {
    resolve = answer;
  });
  const unavailable = () => resolve(null);
  leaveRequest = { id, answer: resolve };
  contents.once("render-process-gone", unavailable);
  active.once("unresponsive", unavailable);
  active.once("closed", unavailable);
  try {
    contents.send(channels.leaveProject, id);
    const answer = await promise;
    if (answer === null && !contents.isDestroyed() && !contents.isCrashed())
      contents.send(channels.leaveProject, null);
    return answer;
  } finally {
    leaveRequest = undefined;
    contents.off("render-process-gone", unavailable);
    active.off("unresponsive", unavailable);
    active.off("closed", unavailable);
  }
}

async function confirmLeave(closing: boolean): Promise<boolean> {
  const active = window;
  let answer = await askToLeave();
  if (answer === null && closing) {
    const hasWindow = Boolean(active && !active.isDestroyed());
    const options = {
      type: "none" as const,
      title: "Irudd Workshop",
      message: "Save changes before leaving?",
      detail: "Save your work to character files before leaving this untitled project.",
      buttons: hasWindow
        ? ["Save character…", "Discard", "Keep editing"]
        : ["Save character…", "Discard"],
      defaultId: 0,
      ...(hasWindow ? { cancelId: 2 } : { noLink: true }),
    };
    const { response } =
      active && !active.isDestroyed()
        ? await dialog.showMessageBox(active, options)
        : await dialog.showMessageBox(options);
    answer = response === 0 ? "save" : response === 1 ? "discard" : "keep";
  }
  if (answer === "discard") return true;
  if (answer !== "save") return false;
  const documents = Array.from(unsaved.keys());
  for (const documentId of documents) {
    const result = await saveCharacter(documentId);
    if (!result.ok) {
      if (!result.canceled) window?.webContents.send(channels.fileProblem, result.error.message);
      return false;
    }
  }
  return unsaved.size === 0;
}

function canLeaveProject(closing = false): Promise<boolean> {
  if (!untitled || unsaved.size === 0) return Promise.resolve(true);
  if (!leaving) {
    enableFileItems(false);
    leaving = confirmLeave(closing)
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        if (window && !window.isDestroyed()) window.webContents.send(channels.fileProblem, message);
        return false;
      })
      .finally(() => {
        leaving = undefined;
        enableFileItems(true);
      });
  }
  return leaving;
}

let storybookWindow: BrowserWindow | undefined;

function openStorybook(page: URL) {
  if (storybookWindow) {
    storybookWindow.show();
    storybookWindow.focus();
    return;
  }
  const url = new URL("storybook/index.html", page);
  const win = new BrowserWindow({
    width: 1120,
    height: 760,
    title: "Component storybook",
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  storybookWindow = win;
  win.on("closed", () => {
    storybookWindow = undefined;
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => {
    if (event.url.split("#")[0] !== url.href) event.preventDefault();
  });
  void win.loadURL(url.href);
}

function installMenu() {
  const file = (
    label: string,
    action: FileAction,
    accelerator?: string,
  ): Electron.MenuItemConstructorOptions => ({
    label,
    ...(accelerator ? { accelerator, registerAccelerator: false } : {}),
    click: () => {
      if (fileActionsReady && !leaving) window?.webContents.send(channels.fileAction, action);
    },
  });
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
      {
        id: "workshop-file",
        label: "File",
        submenu: [
          file("New character", "new-character", "CommandOrControl+N"),
          file("New untitled project", "untitled"),
          file("New folder project…", "folder"),
          file("Open project…", "open-project"),
          file("Open character…", "open-character", "CommandOrControl+O"),
          file("Save character…", "save-character", "CommandOrControl+S"),
          { type: "separator" },
          { role: process.platform === "darwin" ? "close" : "quit" },
        ],
      },
      {
        label: "Edit",
        submenu: [
          { role: "undo", registerAccelerator: false },
          { role: "redo", registerAccelerator: false },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "delete" },
          { role: "selectAll" },
        ],
      },
      {
        label: "View",
        submenu: [
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
          ...(!app.isPackaged ? [{ role: "toggleDevTools" as const }] : []),
          ...(devPage
            ? [
                {
                  label: "Component storybook",
                  id: "component-storybook",
                  click: () => openStorybook(devPage),
                },
              ]
            : []),
        ],
      },
      { role: "windowMenu" },
    ]),
  );
}

function exportDirectory(): string | undefined {
  if (!untitled) return link?.directory;
  const isolated = process.env["IRUDD_STATE_DIR"];
  return isolated ? path.resolve(isolated) : path.join(app.getPath("documents"), "Irudd Workshop");
}
let library: Library;
let reviewWorker: ReviewWorker | undefined;
let updater: Updater | undefined;
let hosting: Promise<HumanHosting> | undefined;
const assetsDir = path.join(dist, "assets");
const settingsFile = (): string => path.join(app.getPath("userData"), "settings.json");

function readRecent(): string[] {
  try {
    const value: unknown = JSON.parse(fs.readFileSync(settingsFile(), "utf8"));
    if (
      typeof value === "object" &&
      value !== null &&
      "recent" in value &&
      Array.isArray(value.recent)
    )
      return value.recent.filter((v): v is string => typeof v === "string").slice(0, 10);
  } catch {}
  return [];
}

function remember(directory: string): void {
  const recent = [directory, ...readRecent().filter((d) => d !== directory)].slice(0, 10);
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify({ recent }, null, 2) + "\n");
}

function state(): ProjectState {
  return {
    project: link
      ? { directory: link.directory, label: link.label, mode: link.mode, untitled }
      : null,
    recent: readRecent(),
    ...(lastError === undefined ? {} : { error: lastError }),
  };
}

async function closeWindowSession(): Promise<void> {
  captureJobs.clear();
  const registration = windowSession;
  windowSession = undefined;
  if (!registration) return;
  try {
    await (await registration).close();
  } catch (error) {
    console.warn(`Workshop session could not close: ${String(error)}`);
  }
}

async function closeProject(): Promise<void> {
  unsubscribe?.();
  unsubscribe = undefined;
  const current = link;
  link = undefined;
  untitled = false;
  unsaved.clear();
  sendUnsavedCharacters();
  library.setProject(undefined);
  await closeWindowSession();
  await current?.close();
}

async function openDirectory(
  directory: string,
  create: boolean,
  inMemory = false,
): Promise<ProjectState> {
  const resolved = path.resolve(directory);
  if (link?.directory === resolved || opening || closingProject) return state();
  opening = true;
  try {
    if (!(await canLeaveProject())) return state();
    const confirmedGeneration = generation;
    hosting ??= humanHosting(assetsDir).catch((error: unknown) => {
      hosting = undefined;
      throw error;
    });
    const { registry, starters } = await hosting;
    const next = await openWorkshop({
      directory: resolved,
      forms: formsDir,
      registry,
      starters,
      ...(reviewWorker ? { review: reviewWorker } : {}),
      ...(create
        ? {
            create: {
              label: inMemory ? "Untitled project" : path.basename(resolved) || "Workshop",
              inMemory,
            },
          }
        : {}),
    });
    if (untitled && generation !== confirmedGeneration && !(await canLeaveProject())) {
      await next.close();
      return state();
    }
    await closeProject();
    link = next;
    untitled = inMemory;
    lastError = undefined;
    library.setProject(exportDirectory());
    if (!inMemory) remember(resolved);
    const offCommit = link.onCommit((notice) => {
      if (inMemory && notice.command !== "document.open") {
        unsaved.set(notice.documentId, ++generation);
        sendUnsavedCharacters();
      }
      window?.webContents.send(channels.commit, notice);
    });
    const offArt = link.onArt((notice) => window?.webContents.send(channels.art, notice));
    const offSteer = link.onSteer((notice) => window?.webContents.send(channels.steer, notice));
    unsubscribe = () => {
      offCommit();
      offArt();
      offSteer();
    };
    window?.setTitle(`${link.label} — Irudd Workshop`);
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
  } finally {
    opening = false;
    if (quitPending) requestQuit();
  }
  return state();
}

function openUntitled(): Promise<ProjectState> {
  return openDirectory(
    path.join(app.getPath("temp"), "irudd-untitled-" + randomUUID()),
    true,
    true,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exportRequest(value: unknown): ExportRequest {
  if (!isRecord(value)) throw new Error("Invalid export.");
  const { documentId, label, revision, preset, wardrobe, staticMesh, bytes } = value;
  if (
    typeof documentId !== "string" ||
    typeof label !== "string" ||
    typeof revision !== "number" ||
    !Number.isInteger(revision) ||
    revision < 1 ||
    typeof preset !== "string" ||
    !/^[a-z]{1,16}$/.test(preset) ||
    (staticMesh !== undefined && typeof staticMesh !== "boolean") ||
    (wardrobe !== undefined && typeof wardrobe !== "boolean") ||
    !(bytes instanceof Uint8Array) ||
    bytes.byteLength > maxGlbBytes ||
    !isGlb(bytes)
  )
    throw new Error("Invalid export.");
  return {
    documentId,
    label,
    revision,
    preset,
    ...(wardrobe ? { wardrobe } : {}),
    ...(staticMesh ? { staticMesh } : {}),
    bytes,
  };
}

function inspectionSave(value: unknown): InspectionSave {
  if (!isRecord(value) || typeof value["model"] !== "string" || !Array.isArray(value["images"]))
    throw new Error("Invalid inspection.");
  const images = value["images"].map((image: unknown) => {
    if (
      !isRecord(image) ||
      typeof image["view"] !== "string" ||
      !/^[a-z-]{1,32}$/.test(image["view"]) ||
      !(image["png"] instanceof Uint8Array) ||
      image["png"].byteLength > 64 * 1024 * 1024
    )
      throw new Error("Invalid inspection image.");
    return { view: image["view"], png: image["png"] };
  });
  return { model: value["model"], metadata: value["metadata"], images };
}

function isUpdateAction(value: unknown): value is UpdateAction {
  return updateActions.some((action) => action === value);
}

function relaunchArgs(): string[] {
  const kept: string[] = [];
  const given = process.argv.slice(app.isPackaged ? 1 : 2);
  for (let index = 0; index < given.length; index++) {
    const arg = given[index] ?? "";
    if (arg === "--create" || arg.startsWith("--project=") || arg.startsWith("--open=")) continue;
    if (arg === "--project" || arg === "--open") {
      index++;
      continue;
    }
    kept.push(arg);
  }
  return link && !untitled ? [...kept, "--project", link.directory] : kept;
}

let sources: ReadonlySet<string> | undefined;
function studySources(): ReadonlySet<string> {
  if (sources) return sources;
  const found = new Set<string>();
  try {
    const studies: unknown = JSON.parse(
      fs.readFileSync(path.join(dist, "renderer", "studies.json"), "utf8"),
    );
    if (Array.isArray(studies))
      for (const study of studies) {
        const source: unknown = study && typeof study === "object" && Reflect.get(study, "source");
        if (typeof source === "string" && source.startsWith("https://")) found.add(source);
      }
  } catch {
    found.clear();
  }
  sources = found;
  return found;
}

function trusted(event: IpcMainInvokeEvent): boolean {
  return (
    event.senderFrame?.url.split("#")[0] === rendererUrl && event.sender === window?.webContents
  );
}

function handle(channel: string, run: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, async (event, ...params: unknown[]) => {
    if (!trusted(event)) throw new Error("This page may not use the workshop bridge.");
    return run(...params);
  });
}

async function captureViewport(
  requestId: unknown,
  cap: unknown,
  bounds: unknown,
): Promise<ViewportCaptureResult> {
  const active = window;
  if (!active || active.isDestroyed()) throw new Error("The workshop window closed.");
  if (typeof requestId !== "string") throw new Error("No session capture job is active.");
  const job = captureJobs.get(requestId);
  if (!job || job.deadline <= Date.now()) throw new Error("No session capture job is active.");
  if (
    typeof cap !== "number" ||
    !Number.isSafeInteger(cap) ||
    cap < 1 ||
    cap > job.longEdge ||
    cap > sessionCaptureLongEdge
  )
    throw new Error("Invalid viewport capture limit.");
  const unavailable = () => {
    if (active.isDestroyed()) return "window hidden";
    if (active.isMinimized()) return "window minimized";
    if (!active.isVisible()) return "window hidden";
    return undefined;
  };
  const unavailableBefore = unavailable();
  if (unavailableBefore) return unavailableBefore;
  if (!isRecord(bounds)) throw new Error("Invalid viewport bounds.");
  const { left, top, right, bottom, innerWidth, innerHeight } = bounds;
  if (
    typeof left !== "number" ||
    typeof top !== "number" ||
    typeof right !== "number" ||
    typeof bottom !== "number" ||
    typeof innerWidth !== "number" ||
    typeof innerHeight !== "number" ||
    ![innerWidth, innerHeight].every(Number.isFinite) ||
    Math.min(innerWidth, innerHeight) <= 0
  )
    throw new Error("Invalid viewport bounds.");
  const [contentWidth = 0, contentHeight = 0] = active.getContentSize();
  const zoom = active.webContents.getZoomFactor();
  if (
    Math.abs(contentWidth / zoom - innerWidth) > 1 ||
    Math.abs(contentHeight / zoom - innerHeight) > 1
  )
    return "resize";
  const rect = captureRect({ left, top, right, bottom }, zoom, {
    width: contentWidth,
    height: contentHeight,
  });
  if (!rect) return null;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const image = await Promise.race([
      active.webContents.capturePage(rect, { stayHidden: true }).catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(resolve, 1_000, null);
      }),
    ]);
    const unavailableAfter = unavailable();
    if (unavailableAfter) return unavailableAfter;
    if (
      !image ||
      image.isEmpty() ||
      captureJobs.get(requestId) !== job ||
      job.deadline <= Date.now()
    )
      return null;
    const [width, height] = active.getContentSize();
    if (
      width !== contentWidth ||
      height !== contentHeight ||
      zoom !== active.webContents.getZoomFactor()
    )
      return "resize";
    const scaleFactor = Math.max(...image.getScaleFactors());
    const size = bitmapSize(rect.width, rect.height, scaleFactor);
    const fit = fitLongEdge(size.width, size.height, cap);
    if (!fit) return null;
    const png =
      Math.max(size.width, size.height) <= cap
        ? image.toPNG({ scaleFactor })
        : nativeImage.createFromBitmap(image.toBitmap({ scaleFactor }), size).resize(fit).toPNG();
    return png.length ? new Uint8Array(png) : null;
  } finally {
    clearTimeout(timer);
  }
}

async function pickDirectory(title: string): Promise<string | undefined> {
  const options = { title, properties: ["openDirectory" as const, "createDirectory" as const] };
  const result = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  return result.canceled ? undefined : result.filePaths[0];
}

function characterFailure(error: unknown): CharacterFileOutcome {
  const detail = error instanceof WorkshopError ? error.detail : undefined;
  const listed = detail?.["diagnostics"];
  const problems: CharacterProblem[] = Array.isArray(listed)
    ? listed.flatMap((d: unknown) =>
        isRecord(d) && typeof d["code"] === "string" && typeof d["message"] === "string"
          ? [
              {
                code: d["code"],
                message: d["message"],
                path: Array.isArray(d["path"])
                  ? d["path"].filter(
                      (p: unknown): p is string | number =>
                        typeof p === "string" || typeof p === "number",
                    )
                  : [],
              },
            ]
          : [],
      )
    : [];
  return {
    ok: false,
    canceled: false,
    error: {
      _tag: error instanceof WorkshopError ? error._tag : "HostFailed",
      message: error instanceof Error ? error.message : String(error),
    },
    problems,
  };
}

async function saveCharacter(documentId: string): Promise<CharacterFileOutcome> {
  const current = link;
  if (!current) throw new Error("Open a project first.");
  const head = await current.call("current", { documentId });
  const label =
    head.ok && isRecord(head.value) && isRecord(head.value["document"])
      ? String(head.value["document"]["label"])
      : documentId;
  const options = {
    title: "Save character",
    defaultPath: path.join(app.getPath("documents"), safeName(label) + packageExtension),
    filters: [{ name: "Irudd character", extensions: [packageExtension.slice(1)] }],
  };
  const picked = window
    ? await dialog.showSaveDialog(window, options)
    : await dialog.showSaveDialog(options);
  if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
  let target = path.resolve(picked.filePath);
  if (!target.toLowerCase().endsWith(packageExtension)) target += packageExtension;
  const replace = fs.existsSync(target);
  const written = replace ? `${target}.${randomUUID()}.new` : target;
  try {
    const savedGeneration = unsaved.get(documentId);
    const report = await current.characterFile("document.save", { documentId, path: written });
    if (replace) fs.renameSync(written, target);
    if (
      current === link &&
      savedGeneration === unsaved.get(documentId) &&
      unsaved.delete(documentId)
    )
      sendUnsavedCharacters();
    return {
      ok: true,
      action: "saved",
      name: path.basename(target),
      documentId: report.documentId,
      label: report.label,
      revision: report.revision,
      entries: report.entries,
      assets: report.assets,
      bytes: report.bytes,
    };
  } catch (error) {
    if (replace) fs.rmSync(written, { force: true });
    return characterFailure(error);
  }
}

async function pickCharacterPath(): Promise<string | undefined> {
  const options = {
    title: "Open character",
    properties: ["openFile" as const],
    filters: [
      { name: "Irudd character", extensions: [packageExtension.slice(1)] },
      { name: "Document archive (JSON)", extensions: ["json"] },
    ],
  };
  const picked = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  return picked.canceled ? undefined : picked.filePaths[0];
}

let characterPick: { ticket: string; file: string; project: NonNullable<typeof link> } | undefined;

async function pickCharacterFile() {
  characterPick = undefined;
  const project = link;
  if (!project) throw new Error("Open a project first.");
  const file = await pickCharacterPath();
  if (!file || project !== link) return null;
  const ticket = randomUUID();
  characterPick = { ticket, file, project };
  return { ticket, name: path.basename(file) };
}

async function importCharacterFile(ticket: unknown): Promise<CharacterFileOutcome> {
  const pick = characterPick;
  if (!pick || pick.ticket !== ticket || pick.project !== link)
    throw new Error("Choose a character file in the current project.");
  characterPick = undefined;
  return readCharacterFile(pick.project, pick.file, false);
}

async function openCharacter(donor = false): Promise<CharacterFileOutcome> {
  const current = link;
  if (!current) throw new Error("Open a project first.");
  const file = await pickCharacterPath();
  if (!file || current !== link) return { ok: false, canceled: true };
  return readCharacterFile(current, file, donor);
}

async function readCharacterFile(
  current: NonNullable<typeof link>,
  file: string,
  donor: boolean,
): Promise<CharacterFileOutcome> {
  try {
    if (donor) {
      const { document, revision } = await current.characterFile("document.donor", {
        path: path.resolve(file),
      });
      return {
        ok: true,
        action: "opened",
        name: path.basename(file),
        documentId: document.id,
        label: document.label,
        revision,
        entries: 0,
        assets: document.assets.length,
        document,
      };
    }
    const report = await current.characterFile("document.open", { path: path.resolve(file) });
    return {
      ok: true,
      action: "opened",
      name: path.basename(file),
      documentId: report.documentId,
      label: report.label,
      revision: report.revision,
      entries: report.journal.sequence,
      assets: report.blobs.added + report.blobs.existing,
    };
  } catch (error) {
    return characterFailure(error);
  }
}

function registerBridge(build: string): void {
  const info: AppInfo = {
    build,
    versions: {
      electron: process.versions.electron ?? "",
      chrome: process.versions.chrome ?? "",
      node: process.versions.node,
    },
    hidden,
  };
  handle(channels.copyDirection, (code) => {
    if (typeof code !== "string" || code.length > 20100) throw new Error("Invalid direction code.");
    return clipboard.writeText(code);
  });
  handle(channels.app, () => info);
  handle(channels.agentRegistration, (action) => {
    if (
      action !== "status" &&
      action !== "connect" &&
      action !== "disconnect" &&
      action !== "restore"
    )
      throw new Error("Unknown agent registration action.");
    return agentRegistration(
      dist,
      action,
      qaSession ? process.env["IRUDD_AGENT_COMMAND"] : undefined,
    );
  });
  handle(channels.fileActionsReady, (ready) => {
    fileActionsReady = ready === true;
    if (fileActionsReady) sendUnsavedCharacters();
    else leaveRequest?.answer(null);
  });
  handle(channels.respondToLeave, (id, choice) => {
    if (
      leaveRequest &&
      id === leaveRequest.id &&
      (choice === "save" || choice === "discard" || choice === "keep")
    )
      leaveRequest.answer(choice);
  });
  handle(channels.projectState, () => state());
  handle(channels.openProject, async (directory) => {
    if (typeof directory === "string" && readRecent().includes(directory))
      return openDirectory(directory, false);
    const picked = await pickDirectory("Open a workshop project");
    return picked ? openDirectory(picked, false) : state();
  });
  handle(channels.createProject, async (kind) => {
    if (kind === "untitled") return openUntitled();
    const picked = await pickDirectory("Choose an empty folder for the new project");
    if (!picked) return state();
    if (fs.existsSync(picked) && fs.readdirSync(picked).length > 0) {
      lastError = "Choose an empty folder for a new project.";
      return state();
    }
    return openDirectory(picked, true);
  });
  handle(channels.call, (method, params) => {
    if (!link)
      return { ok: false, error: { _tag: "ProjectClosed", message: "Open a project first." } };
    if (!isWindowMethod(method))
      return { ok: false, error: { _tag: "Forbidden", message: "This method is not available." } };
    return link.call(method, params);
  });
  handle(channels.sessionReady, async () => {
    const contents = window?.webContents;
    if (!link || !contents) return null;
    const registration = (windowSession ??= link.registerWindow({
      request: (job) => {
        if (contents.isDestroyed()) return false;
        for (const [id, pending] of captureJobs)
          if (pending.deadline <= Date.now()) captureJobs.delete(id);
        if (job.kind === "cancel") captureJobs.delete(job.requestId);
        else if (
          (job.kind === "read" && job.capture === true) ||
          (job.kind === "act" &&
            job.act.steps.some((step) => isRecord(step) && step["action"] === "capture"))
        )
          captureJobs.set(job.requestId, { deadline: job.deadline, longEdge: job.captureLongEdge });
        contents.send(channels.sessionRequest, job);
        return true;
      },
      event: (event) => {
        if (!contents.isDestroyed()) contents.send(channels.sessionEvent, event);
      },
    }));
    try {
      return (await registration).state;
    } catch (error) {
      if (windowSession === registration) windowSession = undefined;
      throw error;
    }
  });
  handle(channels.sessionPublish, async (update) => {
    if (!windowSession || !Schema.is(SessionUpdate)(update))
      throw new Error("A registered workshop window must publish session state.");
    return (await windowSession).publish(update);
  });
  handle(channels.sessionRespond, async (response) => {
    if (!windowSession || !Schema.is(SessionResponse)(response)) return false;
    if ("requestId" in response) captureJobs.delete(response.requestId);
    const accepted = await (await windowSession).respond(response);
    if (accepted && "kind" in response && response.kind === "act-progress")
      await qaSession?.progress?.(response.completedSteps);
    return accepted;
  });
  handle(channels.captureViewport, captureViewport);
  handle(channels.library, (): LibraryEntry[] => library.list());
  handle(channels.bundledImage, async (digest) => {
    const asset = bundledAssets.find((item) => item.digest === digest);
    if (!asset) throw new Error("Unknown bundled artwork.");
    return new Uint8Array(await fs.promises.readFile(path.join(assetsDir, asset.file)));
  });
  const referenceRoot = app.isPackaged ? app.getPath("userData") : path.resolve(dist, "../../..");
  const referenceFile = (id: unknown) => {
    const model = referenceModels.find((entry) => entry.id === id);
    if (!model || process.env["WORKSHOP_REFERENCES"] === "none")
      throw new Error("Unknown reference model.");
    return path.join(referenceRoot, model.file);
  };
  handle(channels.referenceModels, () =>
    process.env["WORKSHOP_REFERENCES"] === "none"
      ? []
      : referenceModels
          .filter((entry) => fs.existsSync(referenceFile(entry.id)))
          .map((entry) => entry.id),
  );
  handle(
    channels.referenceModel,
    async (id) => new Uint8Array(await fs.promises.readFile(referenceFile(id))),
  );
  handle(channels.humanPack, (file) => {
    const pack = humanPackPaths.find(
      (p) => typeof file === "string" && p === path.join("human", file),
    );
    if (!pack) throw new Error("Not an adult pack.");
    return new Uint8Array(fs.readFileSync(path.join(assetsDir, pack)));
  });
  handle(channels.readLibrary, (id) => (typeof id === "string" ? library.read(id) : null));
  handle(channels.openGlb, async () => {
    const options = {
      title: "Open a GLB file",
      properties: ["openFile" as const],
      filters: [{ name: "Binary glTF", extensions: ["glb"] }],
    };
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    const file = result.canceled ? undefined : result.filePaths[0];
    return file ? library.open(file) : null;
  });
  handle(channels.saveExport, (value) => {
    const request = exportRequest(value);
    return library.saveExport(
      `${safeName(request.label)}-r${request.revision}-${request.preset}${request.staticMesh ? "-static" : ""}${request.wardrobe ? "-outfits" : ""}`,
      request.bytes,
    );
  });
  handle(channels.revealExport, (id) => {
    if (typeof id !== "string") throw new Error("Invalid export.");
    const file = library.exportedPath(id);
    if (!file) throw new Error("Export is unavailable.");
    shell.showItemInFolder(file);
  });
  handle(channels.saveCharacter, (documentId) => {
    if (typeof documentId !== "string" || !/^doc-[a-z0-9-]{1,64}$/.test(documentId))
      throw new Error("Invalid document.");
    return saveCharacter(documentId);
  });
  handle(channels.openCharacter, (donor) => openCharacter(donor === true));
  handle(channels.pickCharacterFile, pickCharacterFile);
  handle(channels.importCharacterFile, importCharacterFile);
  handle(channels.update, (action) => {
    if (!updater || !isUpdateAction(action)) throw new Error("Invalid update action.");
    return updater.act(action);
  });
  handle(channels.saveInspection, (value) => {
    const request = inspectionSave(value);
    const project = exportDirectory();
    if (!project) throw new Error("Open a project first.");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const dir = path.join(project, "inspections", `${safeName(request.model)}-${stamp}`);
    fs.mkdirSync(dir, { recursive: true });
    for (const image of request.images)
      fs.writeFileSync(path.join(dir, `${image.view}.png`), image.png);
    fs.writeFileSync(
      path.join(dir, "sheet.json"),
      JSON.stringify(request.metadata, null, 2) + "\n",
    );
    return dir;
  });
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 960,
    minHeight: 600,
    show: false,
    paintWhenInitiallyHidden: true,
    backgroundColor: "#0b0b0b",
    title: "Irudd Workshop",
    webPreferences: {
      preload,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      backgroundThrottling: !hidden,
    },
  });
  const icon = path.join(path.dirname(dist), "icon.ico");
  if (fs.existsSync(icon)) win.setIcon(icon);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (win.webContents.getURL().split("#")[0] === rendererUrl) {
      if (studySources().has(url)) void shell.openExternal(url);
      const rig = path.join(dist, "renderer", "rig-study.html");
      if (url === pathToFileURL(rig).href && fs.existsSync(rig)) {
        const compare = new BrowserWindow({
          width: 1280,
          height: 900,
          parent: win,
          show: !hidden,
          paintWhenInitiallyHidden: true,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            webSecurity: true,
          },
        });
        compare.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        compare.webContents.on("will-navigate", (e) => {
          e.preventDefault();
          if (e.url === new URL("character-view.html#study=mhr-torso", pathToFileURL(rig)).href) {
            win.webContents.send(channels.torsoStudy);
            compare.close();
            if (!hidden) win.focus();
          } else if (e.url === "https://github.com/facebookresearch/MHR")
            void shell.openExternal(e.url);
        });
        void compare.loadFile(rig);
      }
    }
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event) => {
    if (!devPage || event.url.split("#")[0] !== rendererUrl) event.preventDefault();
  });
  win.once("ready-to-show", () => {
    if (!hidden) win.show();
  });
  const hash = new URLSearchParams();
  if (typeof args.study === "string") hash.set("study", args.study);
  if (args.compare === "3d") hash.set("compare", "3d");
  if (devPage) {
    const location = new URL(devPage);
    location.hash = hash.toString();
    void win.loadURL(location.href);
  } else {
    void win.loadFile(rendererPage, hash.size ? { hash: hash.toString() } : {});
  }
  win.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    requestQuit();
  });
  return win;
}

app.enableSandbox();
app.setAppUserModelId("alundgren.irudd-game-tools");

app.on("web-contents-created", (_event, contents) => {
  contents.on("will-attach-webview", (event) => event.preventDefault());
});

let quitting = false;
let closingProject = false;

function requestQuit() {
  if (closingProject) return;
  if (opening) {
    quitPending = true;
    return;
  }
  quitPending = false;
  closingProject = true;
  void canLeaveProject(true)
    .then(async (leave) => {
      if (!leave) return;
      quitting = true;
      await closeProject();
      app.quit();
    })
    .catch((error: unknown) => {
      console.warn(String(error));
      if (quitting) app.quit();
    })
    .finally(() => {
      closingProject = false;
    });
}

app.on("before-quit", (event) => {
  if (quitting || (!link && !opening)) return;
  event.preventDefault();
  requestQuit();
});

app.on("window-all-closed", () => app.quit());

async function start(): Promise<void> {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  library = new Library(app.getPath("userData"));
  const build = readBuild();
  let personWindowLoaded = (): void => undefined;
  const personWindow = new Promise<void>((resolve) => {
    personWindowLoaded = resolve;
  });
  reviewWorker = new ReviewWorker({
    rendererDir: path.join(dist, "renderer"),
    assetsDir,
    build,
    versions: { electron: process.versions.electron ?? "", chrome: process.versions.chrome ?? "" },
    after: personWindow,
  });
  const appDirectory = path.dirname(dist);
  let installation;
  try {
    installation = readInstallation(appDirectory);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
  }
  updater = new Updater({
    appDirectory,
    installation,
    onChange: (status: UpdateStatus) => window?.webContents.send(channels.updateStatus, status),
    relaunchArgs,
    quit: () => app.quit(),
  });
  registerBridge(build);
  installMenu();
  for (const file of Array.isArray(args.open) ? args.open : [])
    if (typeof file === "string") library.open(file);
  const startup = typeof args.project === "string" ? args.project : readRecent()[0];
  if (startup && (args.create === true || fs.existsSync(startup)))
    await openDirectory(startup, args.create === true);
  else if (typeof args.project !== "string") await openUntitled();
  window = createWindow();
  window.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) {
      fileActionsReady = false;
      leaveRequest?.answer(null);
      void closeWindowSession();
    }
  });
  window.webContents.on("render-process-gone", () => void closeWindowSession());
  window.webContents.once("did-finish-load", () => {
    personWindowLoaded();
    void updater?.prune();
    void updater?.check();
  });
  window.on("closed", () => {
    personWindowLoaded();
    void closeWindowSession();
    window = undefined;
    reviewWorker?.close();
  });
}

app.whenReady().then(start, (error: unknown) => {
  console.error(error);
  app.exit(1);
});
