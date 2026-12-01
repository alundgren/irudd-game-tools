import { paintNudge } from "@irudd/character/paint-nudge";
import {
  formGenerator,
  creatureGenerator,
  creatureEdits,
  currentCreature,
} from "@irudd/character/creature";
import "@irudd/player/player.css";
import {
  affectedPartIds,
  applyOperations,
  decodeOperations,
  derivePartId,
  digestJson,
  isJson,
  isJsonObject,
  jsonEqual,
  commandFormat,
  commandVersion,
  createRegistry,
  familyFeatures,
  frameCreature,
  readDocument,
  type CharacterDocument,
  type Actor,
  type Part,
} from "@irudd/document";
import { domRaster } from "@irudd/character";
import { humanAdultGenerator, humanAdultId, loadHumanPacks } from "@irudd/character/human";
import {
  loadHumanPaint,
  prepareHumanPaint,
  type HumanPaintSources,
} from "@irudd/character/human/paint";
import type { ApplyResult, InspectView } from "@irudd/workshop/contract";
import type { AppInfo, CommitNotice, DesktopApi, ProjectState } from "../shared/api.js";
import { workshop } from "./bridge.js";
import { createArtwork } from "./art.js";
import { readImageChunks, type BriefDraft } from "./art-files.js";
import { ViewportPaint } from "./viewport-paint.js";
import { createMotionControls } from "./panels/motion-controls.js";
import { createCoreChoices } from "./panels/core-choices.js";
import { creatureSelection } from "./panels/creature-selection.js";
import { EditorViewport, type Tool, type Transform } from "./viewport.js";

import { saveAlternate } from "./panels/alternate-shelf.js";
import { personHistory } from "./panels/person-history.js";
import { createVariation } from "./panels/variation.js";
import { mountShape } from "./panels/shape.js";
import { planHandles } from "./panels/creature-handles.js";
import { createStarterShelf } from "./panels/starters.js";
import {
  actionObserver,
  paintFrame,
  revealProgressAfter,
  type Operation,
} from "./action-feedback.js";
import { exportGlb } from "./panels/export-files.js";
import { describe, failure, type PanelContext } from "./panels/context.js";
import type { WindowSession } from "./window-session.js";
import { type CharacterLoadingState, type WindowStore } from "./window-state.js";
import { minimumBusyTime } from "./ui/controls.js";

export function mountEditor(
  sourceApi: DesktopApi,
  viewportElement: HTMLDivElement,
  store: WindowStore,
  session: WindowSession,
) {
  const listeners = new Set<() => void>();
  let disposed = false;
  function listen<T>(
    start: (listener: (value: T) => void) => () => void,
    callback: (value: T) => void,
  ) {
    const stop = start((value) => {
      if (!disposed) callback(value);
    });
    listeners.add(stop);
    return () => {
      listeners.delete(stop);
      stop();
    };
  }
  const api: DesktopApi = {
    ...sourceApi,
    onCommit: (listener) => listen((notify) => sourceApi.onCommit(notify), listener),
    onArt: (listener) => listen((notify) => sourceApi.onArt(notify), listener),
    onSteer: (listener) => listen((notify) => sourceApi.onSteer(notify), listener),
    onUpdate: (listener) => listen((notify) => sourceApi.onUpdate(notify), listener),
    onTorsoStudy: (listener) =>
      listen<void>((notify) => sourceApi.onTorsoStudy(() => notify(undefined)), listener),
  };
  const host = workshop(api);
  const viewportPaint = new ViewportPaint((digest) => api.bundledImage(digest));
  let displaySequence = 0;
  let headRequest = 0;
  let listRequest = 0;
  let pendingSelection: string | null | undefined;
  let registry = createRegistry({ features: familyFeatures, generators: [frameCreature] });

  let app: AppInfo | undefined;
  let project: ProjectState["project"] = null;
  let documentId: string | undefined;
  let view: InspectView | undefined;
  let doc: CharacterDocument | undefined;
  let dragBase: { documentId: string; revision: number; part: string } | undefined;
  let busy = false;

  function say(text: string): void {
    store.set({ status: text });
  }

  function showBanner(kind: "info" | "error", message: string, ...details: string[]): void {
    store.set({ banner: { kind, message, details } });
  }

  function hideBanner(): void {
    store.set({ banner: null });
  }

  const viewport = new EditorViewport(viewportElement, {
    onStatus: say,
    onPick: (part) => selectPart(part),
    onDragStart: (part) => {
      dragBase = view && documentId ? { documentId, revision: view.revision, part } : undefined;
    },
    onDragEnd: (part, transform, event) => {
      const base = dragBase;
      dragBase = undefined;
      if (transform && base && base.part === part && session.isTrusted(event))
        void gesture(part, transform, base, event);
    },
  });

  function setTool(tool: Tool): void {
    if (store.read().shapeMode !== "Select") shape.setMode("Select");
    viewport.setTool(tool);
    store.set({ tool });
  }

  function selectPart(part: string | null, author: Actor | null = null): void {
    viewport.select(part);
    const state = store.read();
    const selection = viewport.selection;
    const planRegion =
      state.stage === "draft" && creatureSelection({ document: state.document, selection });
    const editPart = selection && (state.stage === "refine" || planRegion);
    store.set({
      selection,
      selectionAuthor: part ? author : null,
      ...(author ? {} : { viewportHighlight: null }),
      ...(!author && editPart && (selection !== state.selection || state.tab !== "part")
        ? {
            tab: "part" as const,
            inspectorSection: null,
          }
        : {}),
    });
    shape.render();
  }

  function requestId(): string {
    return `desk-${crypto.randomUUID()}`;
  }

  async function commit(
    command: Record<string, unknown>,
    what: string,
    base?: { readonly documentId: string; readonly revision: number },
    event?: Event,
  ): Promise<boolean> {
    if (!event || !session.allows(event)) return false;
    const controlled = actionObserver(event);
    try {
      return (await session.runEdit((apply) => apply(command, what, base), { event })) === true;
    } catch (error) {
      if (!controlled) showBanner("error", failure(error));
      return false;
    }
  }

  const predictions = new Map<string, NonNullable<ReturnType<typeof calculatePrediction>>>();
  let predictionHead: CharacterDocument | undefined;

  function predictionKey(command: Record<string, unknown>) {
    const ops = command["ops"];
    if (doc !== predictionHead) {
      predictions.clear();
      predictionHead = doc;
    }
    return command["type"] === "edit" && isJson(ops)
      ? `${view?.revision ?? 0}:${digestJson(ops)}`
      : undefined;
  }

  function unchanged(command: Record<string, unknown>, id: string, agent = false) {
    if (!doc || command["type"] !== "edit") return false;
    const ops = command["ops"];
    if (doc.generation && Array.isArray(ops) && ops.length === 1) {
      const operation: unknown = ops[0];
      if (
        isJson(operation) &&
        isJsonObject(operation) &&
        operation["op"] === "generation.steer" &&
        operation["discardEdits"] !== true
      )
        return jsonEqual(doc.generation.params, operation["params"]);
    }
    const key = predictionKey(command);
    const cached = key ? predictions.get(key) : undefined;
    if (cached) return cached.unchanged;
    if (
      agent &&
      Array.isArray(ops) &&
      ops.some(
        (op: unknown) =>
          isJson(op) &&
          isJsonObject(op) &&
          typeof op["op"] === "string" &&
          op["op"].startsWith("generation."),
      )
    )
      return false;
    const prediction = candidate(command, id);
    return !!prediction?.ok && jsonEqual(doc, prediction.value);
  }

  function candidate(command: Record<string, unknown>, id: string) {
    const original = doc;
    if (command["type"] !== "edit" || !original) return;
    const operations = decodeOperations(command["ops"]);
    if (!operations.ok) return operations;
    return applyOperations(original, operations.value, {
      registry,
      retired: new Set(),
      idFor: (slot) => derivePartId(original.id, id, slot),
    });
  }

  function predictEdit(command: Record<string, unknown>) {
    const key = predictionKey(command);
    if (!key) return;
    const cached = predictions.get(key);
    if (cached) return cached;
    const result = calculatePrediction(command);
    if (result) {
      if (predictions.size >= 24) predictions.clear();
      predictions.set(key, result);
    }
    return result;
  }

  function calculatePrediction(command: Record<string, unknown>) {
    const next = candidate(command, "action-preview");
    if (!doc || !next?.ok) return;
    return {
      unchanged: jsonEqual(doc, next.value),
      parts: affectedPartIds(doc, next.value),
    };
  }

  function editFeedback(revision: number, affectedParts: readonly string[]) {
    if (!documentId) return;
    store.set({ lastEdit: { documentId, revision, affectedParts } });
    viewport.flashParts(affectedParts);
  }

  async function commitPerson(
    command: Record<string, unknown>,
    what: string,
    base?: { readonly documentId: string; readonly revision: number },
    operation?: Operation,
  ): Promise<boolean> {
    if (disposed || !view || !documentId || busy) return false;
    if (base && (base.documentId !== documentId || base.revision !== view.revision)) {
      await loadDocument();
      throw new Error(`${what} was not applied: the character changed while you worked.`);
    }
    const previous = doc;
    const id = requestId();
    busy = true;
    store.set({ characterEditPending: true });
    try {
      const request = {
        format: commandFormat,
        version: commandVersion,
        requestId: id,
        documentId: base?.documentId ?? documentId,
        expectedRevision: base?.revision ?? view.revision,
        command,
      };
      if (operation && previous && currentCreature(previous) && command["type"] === "edit")
        await operation.paint(what + "\u2026");
      if (unchanged(command, id)) {
        say("No changes to apply.");
        return false;
      }
      let result: ApplyResult;
      try {
        result = await host.call("apply", { request });
      } catch (error) {
        throw new Error(`${what} failed: ${failure(error)}`);
      }
      if (result.kind === "rejected") {
        if (result.diagnostics.length && result.diagnostics.every((d) => d.code === "no-change")) {
          say(describe(result.diagnostics));
          return false;
        }
        const stale = result.diagnostics.some((d) => d.code === "stale-revision");
        if (stale) await loadDocument();
        throw new Error(
          stale
            ? `${what} was not applied: the document changed while you worked. It now shows the latest revision.`
            : `${what} was refused: ${describe(result.diagnostics)}`,
        );
      }
      say(what);
      const compare = previous && /^(Generate creature coat|Try new look)$/.test(what);
      viewport.rememberComparison(compare ? previous : undefined);
      store.set({ editComparison: !!compare });
      await loadDocument(command["type"] === "edit");
      if (
        result.receipt.appended &&
        result.receipt.affectedParts &&
        documentId === result.receipt.documentId &&
        view?.revision === result.receipt.revision
      )
        editFeedback(result.receipt.revision, result.receipt.affectedParts);
      if (what === "Shuffle whole creature") viewport.reframeUnmoved();
      return true;
    } finally {
      busy = false;
      store.set({ characterEditPending: false });
    }
  }

  session.setPersonCommit(commitPerson, (command) => unchanged(command, "agent-preview", true));
  session.setProtectedCheck((part) => variation.current()?.protected.has(part) ?? false);
  session.setCapture((longEdge, signal, requestId, sceneOnly) =>
    viewport.captureWindow(longEdge, signal, {
      captureViewport: (cap, bounds) => api.captureViewport(requestId, cap, bounds),
      sceneOnly,
    }),
  );
  session.setCamera(() => viewport.sessionCamera());

  function part(id: string): Part | undefined {
    return doc?.parts.find((p) => p.id === id);
  }

  async function gesture(
    id: string,
    transform: Transform,
    base: { readonly documentId: string; readonly revision: number },
    event: Event | undefined,
  ): Promise<void> {
    const label = part(id)?.label ?? id;
    const verb =
      transform.kind === "translate" ? "Move" : transform.kind === "rotate" ? "Rotate" : "Resize";
    const op =
      transform.kind === "translate"
        ? { op: "part.transform", part: id, translate: transform.translate }
        : transform.kind === "rotate"
          ? { op: "part.transform", part: id, rotate: transform.rotate }
          : { op: "part.transform", part: id, scale: transform.scale };
    await commit(
      { type: "edit", ops: [op], summary: `${verb} ${label}` },
      `${verb} ${label}`,
      base,
      event,
    );
  }

  const panels: PanelContext = {
    api,
    host,
    get doc() {
      return doc;
    },
    get humanBody() {
      return viewport.human;
    },
    get project() {
      return project;
    },
    get view() {
      return view;
    },
    get documentId() {
      return documentId;
    },
    get selection() {
      return viewport.selection;
    },
    part,
    selectPart,
    commit,
    say,
    showBanner,
  };

  const motion = createMotionControls(viewport);
  const coreChoices = createCoreChoices();
  const syncMotion = (character = doc) => motion.sync(character, store.read().stage === "test");
  const variation = createVariation(panels, () =>
    store.set({ artVersion: store.read().artVersion + 1 }),
  );
  async function createCopy(source: CharacterDocument, label: string, resumeOriginal = false) {
    const original = documentId;
    const id = "doc-" + crypto.randomUUID().slice(0, 12),
      projectAtStart = project;
    const result = await host.call("apply", {
      request: {
        format: commandFormat,
        version: commandVersion,
        requestId: requestId(),
        documentId: id,
        expectedRevision: 0,
        command: {
          type: "document.create",
          document: { ...source, id, label: label.trim().slice(0, 120) },
        },
      },
    });
    if (result.kind === "rejected") throw new Error(describe(result.diagnostics));
    if (project !== projectAtStart) return undefined;
    hideBanner();
    viewport.select(null);
    await loadDocuments(resumeOriginal ? original : id);
    viewport.frame();
    return id;
  }
  let savingAlternate = false;
  async function keepAlternate(name: string) {
    const source = doc;
    const directory = project?.directory;
    if (!source || !directory || savingAlternate) return false;
    savingAlternate = true;
    try {
      const title = (name.trim() || `${source.label} variation`).slice(0, 120);
      const thumbnail = viewport.comparisonImage();
      const id = await createCopy(source, title, true);
      if (!id) return false;
      await saveAlternate({
        id,
        project: directory,
        title,
        thumbnail,
        savedAt: Date.now(),
        document: source,
      });
      return true;
    } finally {
      savingAlternate = false;
    }
  }
  const editHistory = personHistory(panels);
  const shape = mountShape(
    panels,
    viewportElement,
    viewport,
    async (id) => {
      const view = await host.call("inspect", { documentId: id });
      const result = readDocument(view.document, { registry });
      if (!result.ok) throw new Error(describe(result.diagnostics));
      return result.value;
    },
    () => registry,
    (shapeMode) => store.set({ shapeMode }),
    session,
    () => store.read().characters,
    () => store.read().stage === "refine",
  );
  const handles = planHandles(
    viewportElement,
    (point) => viewport.project(point),
    () => viewport.handleAxes(),
    (plan) => {
      try {
        viewport.previewPlan(plan);
      } catch (error) {
        showBanner("error", failure(error));
      }
    },
    say,
    session.isTrusted,
  );
  let showHandles = false;
  let hoveringBody = false;
  let handleStage = store.read().stage;
  let handleDocument: CharacterDocument | undefined;
  let handleRevision: number | undefined;
  function refreshHandles() {
    const { stage, shapeMode, tool, bodyPlanOpen } = store.read();
    if (stage !== handleStage) {
      handleStage = stage;
      showHandles = false;
      hoveringBody = false;
    }
    const current =
      (showHandles || (stage === "draft" && (hoveringBody || bodyPlanOpen))) &&
      stage !== "start" &&
      shapeMode === "Select" &&
      tool === "select" &&
      doc &&
      viewport.shows(doc)
        ? doc
        : undefined;
    const revision = current ? view?.revision : undefined;
    if (current === handleDocument && revision === handleRevision) return;
    handleDocument = current;
    handleRevision = revision;
    const plan = current && currentCreature(current);
    const base =
      current && revision !== undefined ? { documentId: current.id, revision } : undefined;
    handles.show(
      plan,
      current && plan && base
        ? (next, label, event) => {
            void session
              .runEdit(
                (commit) =>
                  commit(
                    {
                      type: "edit",
                      ops: creatureEdits(current, plan, next),
                      summary: label,
                    },
                    label,
                    base,
                  ),
                { event },
              )
              .catch((error: unknown) => showBanner("error", failure(error)));
          }
        : undefined,
    );
  }
  const hoverHandles = (event: PointerEvent) => {
    if (store.read().stage !== "draft" || event.buttons || !doc || !currentCreature(doc)) return;
    const over =
      event.type !== "pointerleave" &&
      ((event.target instanceof Element && event.target.matches(".creature-handle")) ||
        !!viewport.surfaceHit(event.clientX, event.clientY));
    if (over === hoveringBody) return;
    hoveringBody = over;
    refreshHandles();
  };
  viewportElement.addEventListener("pointermove", hoverHandles);
  viewportElement.addEventListener("pointerleave", hoverHandles);
  listeners.add(() => {
    viewportElement.removeEventListener("pointermove", hoverHandles);
    viewportElement.removeEventListener("pointerleave", hoverHandles);
  });
  function toggleHandles() {
    showHandles = !showHandles;
    refreshHandles();
    viewport.request();
  }
  viewport.onFrame = () => {
    handles.place();
    shape.place();
    session.notifyCamera();
  };
  const stopHandles = store.subscribe(() => {
    const stageChanged = handleStage !== store.read().stage;
    refreshHandles();
    if (stageChanged) {
      syncMotion();
    }
  });
  const start = createStarterShelf(
    panels,
    (id, label, create, setView) =>
      replaceCharacter("Creating", label, async () => {
        loadingStep("Creating character");
        await create();
        refreshAfterLoad = true;
        try {
          await loadDocuments(id, true);
          viewport.frame();
          setView();
          return true;
        } catch (error) {
          return {
            message: `${label} was created and is in Recent characters. The viewport could not show it.`,
            details: [failure(error)],
          };
        }
      }),
    (mode, angle) => {
      viewport.setDisplay(mode);
      viewport.setAngle(angle);
    },
    (id) => {
      store.switchStage("refine");
      store.set({
        studyComparison: id,
        tab: "refs",
        inspectorOpen: true,
        inspectorSection: { id: "family-reference-fit" },
      });
    },
  );

  function variationBrief(text: string): BriefDraft | undefined {
    const settings = variation.current();
    if (
      !documentId ||
      !view ||
      !settings ||
      !(settings.direction || settings.protected.size || settings.references.length)
    )
      return undefined;
    return variation.enrich({
      format: "irudd.art-brief",
      version: 1,
      kind: "variation",
      fromSteer: true,
      documentId,
      revision: view.revision,
      direction: text,
      attachments: [],
    });
  }

  const art = createArtwork({
    host,
    api,
    current: () =>
      documentId && view?.documentId === documentId && doc
        ? { documentId, revision: view.revision, doc }
        : undefined,
    enrich: variation.enrich,
    locks: () => variation.current()?.protected ?? new Set(),
    onRequests: () => store.set({ artVersion: store.read().artVersion + 1 }),
    measured: async (target, rear, nudge) => {
      if (busy || viewport.dragging || !doc || !viewport.shows(doc))
        throw new Error("Finish the edit before capturing the character.");
      if (!nudge) return viewport.measuredView(target, rear);
      const original = doc;
      const nudged = paintNudge(original, nudge.target, nudge.amounts).document;
      if (!(await displayDocument(nudged)))
        throw new Error("The character changed during capture.");
      try {
        return await viewport.measuredView(target, rear);
      } finally {
        if (doc === original && viewport.shows(nudged)) await displayDocument(original);
      }
    },
    capture: async (side, frameHead) => {
      if (busy || viewport.dragging || !doc || !viewport.shows(doc))
        throw new Error("Finish the edit before capturing the character.");
      return side === "current" && !frameHead
        ? viewport.captureLive(Number.MAX_SAFE_INTEGER)
        : viewport.capture(side, frameHead);
    },
    picture: (digest) =>
      readImageChunks(digest, (offset) => host.call("project.image", { digest, offset })),
  });
  api.onArt((notice) => {
    if (!documentId || notice.documentId === documentId) void art.refresh();
  });
  api.onSteer((notice) => {
    store.set({ steer: notice });
    art.notice(notice);
  });
  let connectedAgents = "";
  const stopAgentList = store.subscribe(() => {
    const connected = store
      .read()
      .session?.participants.filter(
        ({ actor, status }) => actor.kind === "agent" && status !== "offline",
      )
      .map(({ actor }) => actor.id)
      .sort()
      .join(",");
    if (!project || (connected ?? "") === connectedAgents) return;
    connectedAgents = connected ?? "";
    void art.refresh();
  });

  const onFocus = () => {
    if (!project) return;
    void art.refresh();
  };
  window.addEventListener("focus", onFocus);
  api.onCommit((notice) => {
    if (notice.documentId === documentId) void art.refresh();
  });

  function renderAll(replacement = false): void {
    if (!replacement && store.read().characterLoading) return;
    store.set({
      documentId,
      document: doc,
      inspect: view,
      selection: viewport.selection,
      ...(replacement ? { characterLoading: null } : {}),
    });
    shape.render();
    const res = viewport.resolution;
    const revisionStatus = [
      view ? `revision ${view.revision}` : "",
      view ? `access ${view.access.mode}` : "",
      project
        ? project.mode === "host"
          ? "this window hosts the project"
          : "attached to the project's host"
        : "",
      `viewport ${res.width}×${res.height} px`,
      app ? `Electron ${app.versions.electron}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    store.set({ revisionStatus });
  }

  let adultPaint: Promise<HumanPaintSources> | undefined;

  function needsHumanPaint(character: CharacterDocument) {
    return (
      character.generation?.generator === humanAdultId ||
      character.parts.some((part) => part.features["human.region-copy"])
    );
  }

  async function prepareView(character: CharacterDocument) {
    loadingStep("Preparing paint");
    const finish = viewportPaint.prepare(host, character);
    const body = viewport.human;
    const paint =
      body && needsHumanPaint(character)
        ? (adultPaint ??= loadHumanPaint((file) => api.humanPack(file))
            .then(async (pack) => {
              await letLoadingPaint();
              return prepareHumanPaint(domRaster(), pack, body);
            })
            .catch((error: unknown) => {
              adultPaint = undefined;
              throw error;
            }))
        : undefined;
    const [studio, humanPaint] = await Promise.all([finish, paint]);
    return { document: character, studio, humanPaint };
  }

  let displayInFlight:
    | {
        readonly character: CharacterDocument | undefined;
        readonly sequence: number;
        readonly promise: Promise<boolean>;
      }
    | undefined;

  function displayDocument(character: CharacterDocument | undefined): Promise<boolean> {
    if (displayInFlight?.character === character && displayInFlight?.sequence === displaySequence)
      return displayInFlight.promise;
    const sequence = ++displaySequence;
    const promise = renderDocument(character, sequence).finally(() => {
      if (displayInFlight?.sequence === sequence) displayInFlight = undefined;
    });
    displayInFlight = { character, sequence, promise };
    return promise;
  }

  async function renderDocument(
    character: CharacterDocument | undefined,
    seq: number,
  ): Promise<boolean> {
    const element = viewportElement;
    const checkCurrent = () => {
      if (seq !== displaySequence || disposed)
        throw new DOMException("Character build superseded.", "AbortError");
    };
    element.inert = true;
    try {
      const prepared = character && (await prepareView(character));
      checkCurrent();
      loadingStep("Building the character");
      await letLoadingPaint();
      checkCurrent();
      const built =
        character &&
        prepared &&
        (currentCreature(character) ||
          (store.read().characterLoading && needsHumanPaint(character)))
          ? await viewport.prepareCharacter(
              character,
              prepared.studio,
              prepared.humanPaint,
              async () => {
                await scheduler.yield();
                checkCurrent();
                await letLoadingPaint();
                checkCurrent();
              },
              checkCurrent,
            )
          : undefined;
      if (seq !== displaySequence || disposed) {
        built?.dispose();
        return false;
      }
      viewport.show(character, registry, prepared?.studio, prepared?.humanPaint, built);
      refreshHandles();
      syncMotion(character);
      return true;
    } catch (error) {
      if (seq !== displaySequence || disposed) return false;
      throw error;
    } finally {
      if (seq === displaySequence) element.inert = false;
    }
  }

  async function showHead(): Promise<void> {
    try {
      await displayDocument(doc);
    } catch (error) {
      viewport.show(undefined, registry);
      syncMotion(undefined);
      showBanner("error", `Cannot render this character: ${failure(error)}`);
    }
  }

  let restoreStageOnLoad = false;

  async function readHead(
    id: string,
    previous: InspectView | undefined,
    incremental: boolean,
  ): Promise<InspectView> {
    if (incremental && previous?.documentId === id && previous.journal) {
      const [current, changes] = await Promise.all([
        host.call("current", { documentId: id }),
        host.call("changes", { documentId: id, since: previous.revision }),
      ]);
      if (
        current.journal &&
        current.revision === changes.revision &&
        current.journal.sequence - previous.journal.sequence === changes.deltas.length &&
        current.revision - previous.revision === changes.deltas.length &&
        changes.deltas.every(({ kind }) => kind === "edit")
      ) {
        const history = changes.deltas.map(({ changes: _changes, ...item }) => item);
        return { ...current, history: [...previous.history, ...history] };
      }
    }
    return host.call("inspect", { documentId: id });
  }

  async function loadDocument(incremental = false, replacement = false): Promise<void> {
    if (store.read().characterLoading && !replacement) return;
    const seq = ++headRequest;
    if (!replacement && (store.read().documentId !== documentId || restoreStageOnLoad)) {
      store.restoreStage(documentId);
      store.set({ documentId, inspect: undefined, document: undefined, selection: null });
      restoreStageOnLoad = false;
    }
    if (disposed) return;
    if (!documentId) {
      view = undefined;
      doc = undefined;
      await displayDocument(undefined);
      renderAll();
      return;
    }
    const previous = view;
    const previousDoc = doc;
    try {
      loadingStep("Reading the character");
      const inspected = await readHead(documentId, previous, incremental);
      if (seq !== headRequest || inspected.documentId !== documentId) return;
      view = inspected;
    } catch (error) {
      if (replacement) throw error;
      showBanner("error", `Cannot read the document: ${failure(error)}`);
      return;
    }
    doc =
      previous?.documentId === view.documentId &&
      view.documentDigest !== null &&
      previous.documentDigest === view.documentDigest
        ? previousDoc
        : undefined;
    if (view.document && !doc) {
      const read = readDocument(view.document, { registry });
      if (read.ok) doc = read.value;
      else if (replacement) throw new Error(describe(read.diagnostics));
      else
        showBanner("error", `This build cannot show the document: ${describe(read.diagnostics)}`);
    }
    if (replacement) {
      if (!doc || !(await displayDocument(doc)))
        throw new Error("The character could not be rendered.");
      return;
    }
    if (!doc || !viewport.shows(doc)) await showHead();
    renderAll();
  }

  async function loadDocuments(select?: string | null, replacement = false): Promise<void> {
    if (store.read().characterLoading && !replacement) return;
    if (select !== undefined) pendingSelection = select;
    const seq = ++listRequest;
    try {
      if (!project) {
        store.set({ characters: [] });
        documentId = undefined;
        await loadDocument();
        return;
      }
      const list = await host.call("documents", {});
      if (seq !== listRequest) return;
      store.set({ characters: list });
      if (pendingSelection === null) return;
      const keep = pendingSelection ?? documentId;
      const found = list.some((entry) => entry.documentId === keep);
      if (replacement && !found)
        throw new Error("The character could not be found in the project.");
      documentId = found ? keep : list[0]?.documentId;
      await loadDocument(false, replacement);
    } finally {
      if (seq === listRequest) pendingSelection = undefined;
    }
  }

  let refreshAfterLoad = false;
  const commitsDuringLoad: CommitNotice[] = [];
  let loadingTimer: ReturnType<typeof setTimeout> | undefined;

  function loadingStep(step: string) {
    const current = store.read().characterLoading;
    if (current && current.step !== step) store.set({ characterLoading: { ...current, step } });
  }

  function revealLoading() {
    const current = store.read().characterLoading;
    if (!disposed && current && current.shownAt === undefined)
      store.set({ characterLoading: { ...current, shownAt: null } });
  }

  async function letLoadingPaint() {
    const current = store.read().characterLoading;
    if (
      loadingTimer === undefined ||
      !current ||
      current.shownAt != null ||
      performance.now() - current.startedAt < revealProgressAfter
    )
      return;
    revealLoading();
    await paintFrame();
    await paintFrame();
  }

  async function replaceCharacter(
    verb: CharacterLoadingState["verb"],
    label: string,
    load: () => Promise<boolean | { message: string; details: string[] }>,
    options: { savedId?: string; importing?: boolean } = {},
  ): Promise<boolean> {
    if (
      disposed ||
      !project ||
      changingProject ||
      busy ||
      (characterFileBusy && !options.importing) ||
      store.read().characterLoading
    )
      return false;
    const previous = { documentId, doc, view, state: store.read() };
    const loading: CharacterLoadingState = { verb, label, startedAt: performance.now() };
    const signal = new AbortController().signal;
    headRequest++;
    listRequest++;
    pendingSelection = undefined;
    displaySequence++;
    restoreStageOnLoad = false;
    documentId = undefined;
    doc = undefined;
    view = undefined;
    dragBase = undefined;
    viewport.clearCharacter(registry);
    store.set({
      documentId: undefined,
      document: undefined,
      inspect: undefined,
      selection: null,
      revisionStatus: "",
      characterLoading: loading,
      banner: null,
    });
    if (options.savedId) store.restoreStage(options.savedId, "draft");
    else store.switchStage("draft", false);
    loadingTimer = setTimeout(
      revealLoading,
      Math.max(0, revealProgressAfter - (performance.now() - loading.startedAt)),
    );

    let outcome: Awaited<ReturnType<typeof load>>;
    try {
      await viewport.afterFrame(signal);
      outcome = await load();
      if (outcome === true) {
        loadingStep("Drawing the first frame");
        await viewport.afterFrame(signal);
      }
    } catch (error) {
      outcome = {
        message: `${verb === "Creating" ? "Create" : "Open"} failed: ${failure(error)}`,
        details: [],
      };
    } finally {
      clearTimeout(loadingTimer);
      loadingTimer = undefined;
    }
    const shownAt = store.read().characterLoading?.shownAt;
    if (shownAt === null) store.set({ characterLoading: loading });
    if (typeof shownAt === "number") {
      const remaining = minimumBusyTime - (performance.now() - shownAt);
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, Math.ceil(remaining)));
    }
    if (disposed) return false;

    if (outcome !== true) {
      viewport.clearCharacter(registry);
      store.switchStage(outcome ? "start" : previous.state.stage, false);
      documentId = previous.documentId;
      doc = previous.doc;
      view = previous.view;
      try {
        if (documentId) await loadDocument(false, true);
      } catch {
        doc = previous.doc;
        view = previous.view;
        await showHead();
      }
      const part = previous.state.selection;
      viewport.select(doc?.parts.some(({ id }) => id === part) ? part : null);
    }
    renderAll(true);
    if (outcome !== true) {
      const state = previous.state;
      store.set({
        tab: state.tab,
        inspectorSection: state.inspectorSection,
        inspectorOpen: state.inspectorOpen,
        outlinerOpen: state.outlinerOpen,
        selectionAuthor: viewport.selection ? state.selectionAuthor : null,
      });
      if (outcome) showBanner("error", outcome.message, ...outcome.details);
    }
    if (refreshAfterLoad) {
      refreshAfterLoad = false;
      const notices = commitsDuringLoad.splice(0);
      await loadDocuments().catch((error: unknown) => say(failure(error)));
      for (const notice of notices.filter((entry) => entry.documentId === documentId)) {
        announceCreation(notice);
        showAgentEditFeedback(notice);
      }
    }
    return outcome === true;
  }

  async function chooseCharacter(id: string) {
    const character = store.read().characters.find(({ documentId }) => documentId === id);
    if (!character || characterFileBusy || store.read().characterLoading) return;
    if (id === documentId) {
      store.restoreStage(id);
      return;
    }
    const opened = await replaceCharacter(
      "Opening",
      character.label ?? "character",
      async () => {
        documentId = id;
        await loadDocument(false, true);
        return true;
      },
      { savedId: id },
    );
    if (opened && project) await art.refresh();
  }

  async function openForAgent(id: string, signal: AbortSignal) {
    if (id === documentId && doc) {
      if (store.read().stage === "start") store.restoreStage(id);
      return;
    }
    const list = await host.call("documents", {});
    signal.throwIfAborted();
    store.set({ characters: list });
    const entry = list.find(({ documentId }) => documentId === id);
    if (!entry) throw new Error(`${id} is not in this project.`);
    const opened = await replaceCharacter(
      "Opening",
      entry.label ?? "character",
      async () => {
        documentId = id;
        await loadDocument(false, true);
        return true;
      },
      { savedId: id },
    );
    if (!opened || documentId !== id)
      throw new Error(`The workshop window could not open ${entry.label ?? id}.`);
    if (project) await art.refresh();
  }
  session.setOpener(openForAgent);

  async function adopt(state: ProjectState): Promise<void> {
    if (disposed) return;
    store.set({ recentProjects: state.recent });
    headRequest++;
    listRequest++;
    pendingSelection = undefined;
    displaySequence++;
    viewportPaint.reset();
    variation.reset();
    if (project?.directory !== state.project?.directory) {
      session.disconnect();
      restoreStageOnLoad = true;
      store.set({
        documentId: undefined,
        document: undefined,
        inspect: undefined,
        selection: null,
      });
    }
    project = state.project;
    try {
      store.set({ project, steer: null });
    } finally {
      await session
        .connect()
        .catch((error: unknown) => say(`Shared session unavailable: ${failure(error)}`));
    }
    if (disposed) return;
    if (state.error) showBanner("error", state.error);
    await start.loadStarters();
    await loadDocuments();
    art.reset();
    if (project) await art.refresh();
  }

  function where(path: ReadonlyArray<string | number>): string {
    return path.map((p, i) => (typeof p === "number" ? `[${p}]` : i === 0 ? p : `.${p}`)).join("");
  }

  let characterFileBusy = false;
  function setCharacterFileBusy(pending: boolean) {
    characterFileBusy = pending;
    store.set({ characterFilePending: pending || changingProject });
  }

  async function saveCharacter() {
    if (!documentId || !project || characterFileBusy || store.read().characterLoading) return;
    setCharacterFileBusy(true);
    try {
      const saved = await api.saveCharacter(documentId);
      if (saved.ok)
        say(
          `Saved ${saved.label} as ${saved.name}: ${saved.entries} history entries, ${saved.assets} picture(s).`,
        );
      else if (!saved.canceled) showBanner("error", `Save failed: ${saved.error.message}`);
    } catch (error) {
      showBanner("error", `Save failed: ${failure(error)}`);
    } finally {
      setCharacterFileBusy(false);
    }
  }

  async function openCharacter() {
    if (!project || characterFileBusy || changingProject || busy || store.read().characterLoading)
      return;
    setCharacterFileBusy(true);
    try {
      const picked = await api.pickCharacterFile();
      if (!picked || disposed) return;
      let report: string | undefined;
      const loaded = await replaceCharacter(
        "Opening",
        picked.name,
        async () => {
          loadingStep("Importing the file");
          const opened = await api.importCharacterFile(picked.ticket);
          if (!opened.ok) {
            if (opened.canceled) return false;
            const details = opened.problems
              .slice(0, 8)
              .map(
                (problem) =>
                  `${problem.path.length ? `${where(problem.path)}: ` : ""}${problem.message} (${problem.code})`,
              );
            if (opened.problems.length > 8) details.push(`${opened.problems.length - 8} more.`);
            return {
              message:
                opened.error._tag === "ArchiveRejected"
                  ? "The character was not opened and nothing was written:"
                  : `The character was not opened: ${opened.error.message}`,
              details,
            };
          }
          store.restoreStage(opened.documentId, "draft");
          const loading = store.read().characterLoading;
          if (loading) store.set({ characterLoading: { ...loading, label: opened.label } });
          await loadDocuments(opened.documentId, true);
          report = `Opened ${opened.label} from ${opened.name} with ${opened.entries} history entries and ${opened.assets} picture(s).`;
          return true;
        },
        { importing: true },
      );
      if (loaded && report) {
        say(report);
        await art.refresh();
      }
    } catch (error) {
      showBanner("error", `Open failed: ${failure(error)}`);
    } finally {
      setCharacterFileBusy(false);
    }
  }

  let changingProject = false;
  async function changeProject(kind: "untitled" | "folder" | "open", directory?: string) {
    if (changingProject || characterFileBusy || store.read().characterLoading) return;
    changingProject = true;
    store.set({ characterFilePending: true });
    try {
      const next = await (kind === "open"
        ? api.openProject(directory)
        : api.createProject(kind === "untitled" ? "untitled" : undefined));
      if (next.project?.directory !== project?.directory || next.error) await adopt(next);
    } catch (error) {
      showBanner("error", failure(error));
    } finally {
      changingProject = false;
      store.set({ characterFilePending: characterFileBusy });
    }
  }

  function announceCreation(notice: CommitNotice) {
    if (
      notice.actor.kind !== "agent" ||
      !notice.command.startsWith("document.") ||
      notice.revision !== 1
    )
      return;
    const who = notice.actor.name ?? notice.actor.id;
    say(`${who} created ${notice.documentId === documentId ? "the" : "a"} character`);
  }

  function showAgentEditFeedback(notice: CommitNotice) {
    if (
      notice.actor.kind !== "agent" ||
      !notice.affectedParts ||
      documentId !== notice.documentId ||
      view?.revision !== notice.revision
    )
      return;
    viewport.rememberComparison();
    store.set({ editComparison: false });
    editFeedback(notice.revision, notice.affectedParts);
  }

  api.onCommit((notice) => {
    if (store.read().characterLoading) {
      refreshAfterLoad = true;
      if (notice.actor.kind === "agent") commitsDuringLoad.push(notice);
      return;
    }
    announceCreation(notice);
    if (dragBase && notice.documentId === dragBase.documentId && viewport.cancelDrag()) {
      dragBase = undefined;
      const who =
        notice.actor.kind === "human" ? "Another edit" : (notice.actor.name ?? notice.actor.id);
      showBanner(
        "error",
        `Move cancelled: ${who} changed this character (revision ${notice.revision}) while you were dragging. It now shows that revision.`,
      );
    }
    if (notice.documentId === documentId) {
      if (!busy)
        void loadDocument(notice.command === "edit").then(() => showAgentEditFeedback(notice));
    }
    refreshIndex();
  });

  let indexRefresh: Promise<void> | undefined;
  let indexStale = false;
  function refreshIndex() {
    indexStale = true;
    indexRefresh ??= (async () => {
      try {
        while (indexStale) {
          indexStale = false;
          const seq = listRequest;
          const shown = project;
          if (!shown) return;
          const list = await host.call("documents", {});
          if (seq !== listRequest || shown !== project || disposed) continue;
          store.set({ characters: list });
          if (!documentId && list.length && !store.read().characterLoading) await loadDocuments();
        }
      } catch (error) {
        say(failure(error));
      } finally {
        indexRefresh = undefined;
      }
    })();
  }

  async function initialize() {
    app = await api.app();
    try {
      const body = await loadHumanPacks((file) => api.humanPack(file));
      registry = createRegistry({
        features: familyFeatures,
        generators: [frameCreature, formGenerator, creatureGenerator, humanAdultGenerator(body)],
      });
      viewport.human = body;
    } catch (error) {
      showBanner("error", `The adult cannot be shown in this build: ${failure(error)}`);
    }
    const opened = await api.projectState();
    await adopt(opened);
    if (disposed) return;
    say(opened.project ? `Opened ${opened.project.label}` : "Open or create a project to begin.");
    document.body.dataset["ready"] = "true";
  }

  function peekBefore(held: boolean) {
    viewport.peekBeforeEdit(held && store.read().editComparison);
  }

  const editor = {
    dispose() {
      disposed = true;
      headRequest++;
      listRequest++;
      pendingSelection = undefined;
      displaySequence++;
      window.removeEventListener("focus", onFocus);
      listeners.forEach((stop) => stop());
      listeners.clear();
      session.disconnect();
      session.setPersonCommit(undefined);
      session.setProtectedCheck(undefined);
      session.setCapture(undefined);
      session.setCamera(undefined);
      session.setOpener(undefined);
      stopHandles();
      start.stop();
      stopAgentList();
      variation.reset();
      handles.show();
      viewport.dispose();
      viewportElement.replaceChildren();
    },
    ready: initialize(),
    artwork: art,
    variationBrief,
    host,
    peekBefore,
    keepAlternate,
    variation,
    predictEdit,
    exportGlb: (operation?: Operation) => exportGlb({ api, store, host, operation }),
    saveCharacter,
    openCharacter,
    upgrade: (event: Event) => commit({ type: "document.upgrade" }, "Upgrade", undefined, event),
    documentRegistry: () => registry,
    async disconnectAgent(id: string) {
      try {
        await host.call("pair.revoke", { agent: id });
        await art.refresh();
      } catch (error) {
        say(failure(error));
      }
    },
    undo: (event?: Event) => editHistory(false, view?.history, event),
    redo: (event?: Event) => editHistory(true, view?.history, event),
    undoRevision: (target: number, event: Event) =>
      commit({ type: "undo", target }, "Undid edit", undefined, event),
    restoreRevision: (revision: number, event: Event) =>
      commit({ type: "restore", revision }, "Restored edit", undefined, event),
    viewport,
    toggleHandles,
    handlesVisible: () => showHandles,
    setTool,
    setShapeMode: shape.setMode,
    session,
    shape,
    start,
    motion,
    coreChoices,
    humanBody: () => panels.humanBody,
    traceContext: () => (project ? panels : undefined),
    createTracedCharacter: createCopy,
    variationDirection: () => variation.current()?.direction,
    isProtected: (part: string) => variation.current()?.protected.has(part) ?? false,
    protectPart(part: string, locked: boolean) {
      if (!locked && session.isAgentExecuting()) return;
      const protectedParts = variation.current()?.protected;
      if (!protectedParts || protectedParts.has(part) === locked) return;
      if (locked && protectedParts.size >= 32) {
        say("Choose up to 32 protected parts.");
        return;
      }
      variation.protect(part, locked);
      const label = doc?.parts.find(({ id }) => id === part)?.label ?? "this part";
      say(locked ? `Protecting ${label} during AI edits` : `Released protection for ${label}`);
    },
    selectPart,
    closePreview: () => {
      if (viewport.cancelDrag()) say("Drag cancelled.");
      else {
        selectPart(null);
        viewport.focusSelection();
      }
    },
    chooseCharacter,
    changeProject,
    say,
  };
  return editor;
}

export type Editor = ReturnType<typeof mountEditor>;
