import { paintNudge } from "@irudd/character/paint-nudge";
import {
  formGenerator,
  creatureGenerator,
  creatureEdits,
  currentCreature,
} from "@irudd/character/creature";
import "@irudd/player/player.css";
import {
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
import { inspectProposalExport } from "@irudd/character/proposal-export";
import { domRaster } from "@irudd/character";
import { humanAdultGenerator, humanAdultId, loadHumanPacks } from "@irudd/character/human";
import {
  loadHumanPaint,
  prepareHumanPaint,
  type HumanPaintSources,
} from "@irudd/character/human/paint";
import type { ApplyResult, InspectView } from "@irudd/workshop/contract";
import type { AppInfo, DesktopApi, ProjectState } from "../shared/api.js";
import { workshop } from "./bridge.js";
import { byId, button } from "./dom.js";
import { createArtwork } from "./art.js";
import { readImageChunks, type BriefDraft } from "./art-files.js";
import { ViewportPaint } from "./viewport-paint.js";
import { createMotionControls } from "./panels/motion-controls.js";
import { createCoreChoices } from "./panels/core-choices.js";
import { EditorViewport, type Tool, type Transform } from "./viewport.js";

import { createProposalReview } from "./panels/proposals.js";
import { personHistory } from "./panels/person-history.js";
import { createVariation } from "./panels/variation.js";
import { mountPortrait } from "./panels/portrait.js";
import { mountShape } from "./panels/shape.js";
import { mountWardrobe } from "./panels/wardrobe.js";
import { mountCreature } from "./panels/creature.js";
import { planHandles } from "./panels/creature-handles.js";
import { mountHuman } from "./panels/human.js";
import { mountStart } from "./panels/start.js";
import { exportGlb } from "./panels/export-files.js";
import { describe, failure, type PanelContext } from "./panels/context.js";
import type { WindowSession } from "./window-session.js";
import { draftPreviewVersion, latestDraft, personActor, type WindowStore } from "./window-state.js";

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
  let ghostSequence = 0;
  let renderedGhost: { key: string; promise: Promise<void> } | undefined;
  let headRequest = 0;
  let listRequest = 0;
  let registry = createRegistry({ features: familyFeatures, generators: [frameCreature] });

  let app: AppInfo | undefined;
  let project: ProjectState["project"] = null;
  let documentId: string | undefined;
  let view: InspectView | undefined;
  let doc: CharacterDocument | undefined;
  let dragBase: { documentId: string; revision: number; part: string } | undefined;
  let busy = false;

  const statusRight = byId("status-right", HTMLSpanElement);
  const banner = byId("banner", HTMLDivElement);

  function say(text: string): void {
    store.set({ status: text });
  }

  function showBanner(kind: "info" | "error", ...content: (Node | string)[]): void {
    banner.className = kind === "error" ? "banner error" : "banner";
    banner.replaceChildren(...content, button("Dismiss", hideBanner));
    banner.hidden = false;
  }

  function hideBanner(): void {
    banner.hidden = true;
    banner.replaceChildren();
  }

  const viewport = new EditorViewport(viewportElement, {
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
    store.set({
      selection: viewport.selection,
      selectionAuthor: part ? author : null,
      ...(author ? {} : { viewportHighlight: null }),
      ...(part && store.read().stage === "refine" && store.read().tab !== "all"
        ? { tab: "part" }
        : {}),
    });
    wardrobe.render();
    shape.render();
    portrait.render();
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
    if (!event) return session.commitLegacy(command, what, base);
    if (!session.isTrusted(event)) return false;
    return (await session.runEdit((apply) => apply(command, what, base), { event })) === true;
  }

  async function commitPerson(
    command: Record<string, unknown>,
    what: string,
    base?: { readonly documentId: string; readonly revision: number },
  ): Promise<boolean> {
    if (disposed || !view || !documentId || busy) return false;
    if (base && (base.documentId !== documentId || base.revision !== view.revision)) {
      showBanner("error", `${what} was not applied: the character changed while you worked.`);
      await loadDocument();
      return false;
    }
    if (
      proposals.active &&
      command["type"] !== "proposal.accept" &&
      command["type"] !== "proposal.refine" &&
      command["type"] !== "proposal.discard"
    ) {
      showBanner("error", "Leave the proposal preview before editing.");
      void showHead();
      return false;
    }
    busy = true;
    const request = {
      format: commandFormat,
      version: commandVersion,
      requestId: requestId(),
      documentId: base?.documentId ?? documentId,
      expectedRevision:
        command["type"] === "proposal.refine"
          ? (view.proposals.find((p) => p.id === command["proposal"])?.baseRevision ??
            view.revision)
          : (base?.revision ?? view.revision),
      command,
    };
    let result: ApplyResult;
    try {
      result = await host.call("apply", { request });
    } catch (error) {
      busy = false;
      showBanner("error", `${what} failed: ${failure(error)}`);
      void showHead();
      return false;
    }
    busy = false;
    if (result.kind === "rejected") {
      const stale = result.diagnostics.some((d) => d.code === "stale-revision");
      showBanner(
        "error",
        stale
          ? `${what} was not applied: the document changed while you worked. It now shows the latest revision.`
          : `${what} was refused: ${describe(result.diagnostics)}`,
      );
      await loadDocument();
      return false;
    }
    const proposal =
      result.receipt.proposal &&
      view?.proposals.find(({ id }) => id === result.receipt.proposal?.id);
    const decision =
      command["type"] === "proposal.accept"
        ? "accepted"
        : command["type"] === "proposal.discard"
          ? "discarded"
          : null;
    say(
      decision && proposal
        ? `You ${decision} ${proposal.author.kind === "human" ? "your" : `${proposal.author.name ?? proposal.author.id}’s`} draft · r${result.receipt.revision}`
        : `${what} · revision ${result.receipt.revision}`,
    );
    await loadDocument(command["type"] === "edit");
    if (what === "Shuffle whole creature") viewport.reframeUnmoved();
    return true;
  }

  session.setPersonCommit(commitPerson);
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

  async function rename(id: string, label: string): Promise<void> {
    const trimmed = label.trim();
    if (!trimmed || trimmed === part(id)?.label) return;
    await commit(
      {
        type: "edit",
        ops: [{ op: "part.rename", part: id, label: trimmed }],
        summary: `Rename to ${trimmed}`,
      },
      `Rename to ${trimmed}`,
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
    rename,
    commit,
    say,
    showBanner,
  };

  const motion = createMotionControls(viewport);
  const coreChoices = createCoreChoices();
  const syncMotion = (character = doc) =>
    motion.sync(character, store.read().stage === "test" && !store.read().libraryOpen);
  const variation = createVariation(panels, () =>
    store.set({ artVersion: store.read().artVersion + 1 }),
  );
  const proposals = createProposalReview(panels, {
    protectedParts: (id: string): readonly string[] => [
      ...(variation.current()?.protected ?? []),
      ...art.protectedParts(id),
    ],
    thumbnail: () => viewport.comparisonImage(),
    guide: () => viewport.proposalGuide(),
    reference: (rear) => viewport.measuredView(null, rear),
    createCopy: (source, label) => createCopy(source, label, true),
    enrich: variation.enrich,
    originalBrief: (id) => art.originalBrief(id),
    selectedAgent: () => art.selectedAgent(),
    async inspect(doc, revision, previous) {
      const { textures } = await viewportPaint.prepare(host, doc);
      const human = viewport.human;
      const humanPaint = await adultPaint;
      return inspectProposalExport(
        doc,
        {
          preset: "game",
          revision,
          build: "desktop",
          textures,
          ...(human ? { human } : {}),
          ...(humanPaint ? { humanPaint } : {}),
        },
        previous,
      );
    },
    registry: () => registry,
    displayDocument,
    showHead,
    onPreview: (draftBuildOwner: Actor | null) => store.set({ draftBuildOwner }),
  });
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
    proposals.reset();
    hideBanner();
    viewport.select(null);
    await loadDocuments(resumeOriginal ? original : id);
    viewport.frame();
    return id;
  }
  const portrait = mountPortrait(panels, viewport);
  const editHistory = personHistory(panels);
  const shape = mountShape(
    panels,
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
    () => store.read().stage === "refine" && !store.read().libraryOpen,
  );
  const wardrobe = mountWardrobe(panels, (host, kind, color) => viewport.cut(host, kind, color));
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
  let showHandles = store.read().stage === "draft";
  let handleStage = store.read().stage;
  let handleDocument: CharacterDocument | undefined;
  let handleRevision: number | undefined;
  function refreshHandles() {
    const { stage, libraryOpen, shapeMode, tool } = store.read();
    if (stage !== handleStage) {
      handleStage = stage;
      showHandles = stage === "draft";
    }
    const current =
      showHandles &&
      stage !== "start" &&
      !libraryOpen &&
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
  function toggleHandles() {
    showHandles = !showHandles;
    refreshHandles();
  }
  const creature = mountCreature(
    panels,
    () => variation.current()?.direction,
    { visible: () => showHandles, toggle: toggleHandles },
    (p, label) => start.fromPlan(p, label),
  );
  viewport.onFrame = () => {
    handles.place();
    shape.place();
    session.notifyCamera();
  };
  const stopHandles = store.subscribe(() => {
    const stageChanged = handleStage !== store.read().stage;
    refreshHandles();
    if (stageChanged) {
      creature.render();
      syncMotion();
    }
  });
  const human = mountHuman(panels, () => variation.current()?.direction);
  const start = mountStart(
    panels,
    async (id) => {
      viewport.select(null);
      await loadDocuments(id);
      if (store.read().stage === "start") store.switchStage("draft");
      viewport.frame();
    },
    (mode, angle) => {
      viewport.setDisplay(mode);
      viewport.setAngle(angle);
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
      if (busy || proposals.active || viewport.dragging || !doc || !viewport.shows(doc))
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
      if (
        busy ||
        proposals.active ||
        store.read().draftGhost ||
        viewport.dragging ||
        !doc ||
        !viewport.shows(doc)
      )
        throw new Error(
          "Finish the edit or leave the proposal preview before capturing the committed character.",
        );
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

  const projectLabel = byId("project-label", HTMLSpanElement);
  const documentSelect = byId("document", HTMLSelectElement);

  function renderAll(): void {
    store.set({ documentId, document: doc, inspect: view, selection: viewport.selection });
    human.render();
    creature.render();
    wardrobe.render();
    shape.render();
    portrait.render();
    const res = viewport.resolution;
    statusRight.textContent = [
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
    renderUpgrade();
  }

  function renderUpgrade(): void {
    if (!view || !documentId || view.access.mode !== "upgrade-required" || proposals.active) return;
    const base = { documentId, revision: view.revision };
    statusRight.prepend(
      button(
        "Upgrade to edit",
        () => void commit({ type: "document.upgrade" }, "Upgrade", base),
        "Save the updated character as one new revision. Earlier revisions stay in history.",
      ),
      " ",
    );
  }

  let adultPaint: Promise<HumanPaintSources> | undefined;

  async function prepareView(character: CharacterDocument) {
    const finish = viewportPaint.prepare(host, character);
    const body = viewport.human;
    const paint =
      body &&
      (character.generation?.generator === humanAdultId ||
        character.parts.some((p) => p.features["human.region-copy"]))
        ? (adultPaint ??= loadHumanPaint((file) => api.humanPack(file))
            .then((pack) => prepareHumanPaint(domRaster(), pack, body))
            .catch((error: unknown) => {
              adultPaint = undefined;
              throw error;
            }))
        : undefined;
    const [studio, humanPaint] = await Promise.all([finish, paint]);
    return { document: character, studio, humanPaint };
  }

  async function showDraftGhost(
    proposalId?: string | null,
    version?: number,
    signal?: AbortSignal,
    owner = personActor(store.read()),
  ) {
    signal?.throwIfAborted();
    if (signal && proposalId !== null) {
      let request: number;
      do {
        request = headRequest + 1;
        await loadDocument();
        signal.throwIfAborted();
      } while (request !== headRequest);
    }
    const id = signal && proposalId === undefined ? latestDraft(store.read())?.id : proposalId;
    const proposal = view?.proposals.find((item) => item.id === id && item.status === "draft");
    if ((id || (signal && proposalId !== null)) && !proposal)
      throw new Error("There is no matching draft to show.");
    const shown = store.showDraft(
      proposal
        ? { proposalId: proposal.id, version: draftPreviewVersion(proposal.version, version) }
        : null,
      owner,
    );
    if (shown) await refreshDraftGhost();
    signal?.throwIfAborted();
    return shown;
  }

  function refreshDraftGhost(): Promise<void> {
    const choice = store.read().draftGhost;
    const id = documentId;
    const original = doc;
    const key = JSON.stringify([id, view?.revision, choice]);
    if (key === renderedGhost?.key) return renderedGhost.promise;
    const sequence = ++ghostSequence;
    const promise = (async () => {
      if (!choice || !id || !original) {
        viewport.setDraftGhost();
        return;
      }
      const result = await host.call("draft", { documentId: id, ...choice });
      if (!result.ok) throw new Error(describe(result.diagnostics));
      const next = readDocument(result.preview, { registry });
      if (!next.ok) throw new Error(describe(next.diagnostics));
      const prepared = await prepareView(next.value);
      if (disposed || sequence !== ghostSequence || documentId !== id || doc !== original) return;
      viewport.setDraftGhost({ ...prepared, original });
    })().catch((error: unknown) => {
      if (sequence === ghostSequence) renderedGhost = undefined;
      throw error;
    });
    renderedGhost = { key, promise };
    return promise;
  }

  async function displayDocument(character: CharacterDocument | undefined): Promise<boolean> {
    const seq = ++displaySequence;
    const element = viewportElement;
    element.inert = true;
    try {
      const prepared = character && (await prepareView(character));
      if (seq !== displaySequence) return false;
      viewport.show(character, registry, prepared?.studio, prepared?.humanPaint);
      viewport.showDraftGhost(character === doc);
      refreshHandles();
      syncMotion(character);
      return true;
    } catch (error) {
      if (seq !== displaySequence) return false;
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
        return {
          ...current,
          history: [...previous.history, ...history],
          proposals: previous.proposals,
        };
      }
    }
    return host.call("inspect", { documentId: id });
  }

  async function loadDocument(incremental = false): Promise<void> {
    const seq = ++headRequest;
    if (store.read().documentId !== documentId || restoreStageOnLoad) {
      ghostSequence++;
      renderedGhost = undefined;
      viewport.setDraftGhost();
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
      const inspected = await readHead(documentId, previous, incremental);
      if (seq !== headRequest || inspected.documentId !== documentId) return;
      view = inspected;
    } catch (error) {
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
      if (read.ok) {
        doc = read.value;
        const option = documentSelect.selectedOptions[0];
        if (option?.value === documentId) option.text = `${doc.label} · r${view.revision}`;
      } else
        showBanner("error", `This build cannot show the document: ${describe(read.diagnostics)}`);
    }
    if (!proposals.active && (!doc || !viewport.shows(doc))) await showHead();
    renderAll();
  }

  async function loadDocuments(select?: string): Promise<void> {
    const seq = ++listRequest;
    if (!project) {
      store.set({ characters: [] });
      documentSelect.replaceChildren(new Option("No project", ""));
      documentId = undefined;
      await loadDocument();
      return;
    }
    const list = await host.call("documents", {});
    if (seq !== listRequest) return;
    store.set({ characters: list });
    documentSelect.replaceChildren(
      ...(list.length ? [] : [new Option("No characters yet", "")]),
      ...list.map((d) => new Option(`${d.label ?? d.documentId} · r${d.revision}`, d.documentId)),
    );
    const keep = select ?? documentId;
    documentId = list.some((d) => d.documentId === keep) ? keep : list[0]?.documentId;
    documentSelect.value = documentId ?? "";
    await loadDocument();
  }

  documentSelect.onchange = () => {
    documentId = documentSelect.value || undefined;
    proposals.reset();
    hideBanner();
    viewport.select(null);
    void loadDocument().then(() => (project ? art.refresh() : undefined));
  };

  async function adopt(state: ProjectState): Promise<void> {
    if (disposed) return;
    headRequest++;
    listRequest++;
    displaySequence++;
    proposals.reset();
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
    projectLabel.textContent = project?.label ?? "No project";
    projectLabel.title = project?.untitled
      ? "Characters stay in memory until you save them."
      : (project?.directory ?? "");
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
  async function saveCharacter() {
    if (!documentId || !project || characterFileBusy) return;
    characterFileBusy = true;
    try {
      const saved = await api.saveCharacter(documentId);
      if (saved.ok)
        say(
          `Saved ${saved.label} (revision ${saved.revision}) as ${saved.name}: ${saved.entries} history entries, ${saved.assets} picture(s).`,
        );
      else if (!saved.canceled) showBanner("error", `Save failed: ${saved.error.message}`);
    } catch (error) {
      showBanner("error", `Save failed: ${failure(error)}`);
    } finally {
      characterFileBusy = false;
    }
  }

  async function openCharacter() {
    if (!project || characterFileBusy) return;
    characterFileBusy = true;
    try {
      const opened = await api.openCharacter();
      if (opened.ok) {
        hideBanner();
        await loadDocuments(opened.documentId);
        say(
          `Opened ${opened.label} from ${opened.name} at revision ${opened.revision}, with ${opened.entries} history entries and ${opened.assets} picture(s).`,
        );
      } else if (!opened.canceled) {
        const list = document.createElement("ul");
        list.className = "problems";
        for (const problem of opened.problems.slice(0, 8)) {
          const item = document.createElement("li");
          item.textContent = `${problem.path.length ? `${where(problem.path)}: ` : ""}${problem.message} (${problem.code})`;
          list.append(item);
        }
        if (opened.problems.length > 8) {
          const item = document.createElement("li");
          item.textContent = `${opened.problems.length - 8} more.`;
          list.append(item);
        }
        showBanner(
          "error",
          opened.error._tag === "ArchiveRejected"
            ? "The character was not opened and nothing was written:"
            : `The character was not opened: ${opened.error.message}`,
          ...(opened.problems.length ? [list] : []),
        );
      }
    } catch (error) {
      showBanner("error", `Open failed: ${failure(error)}`);
    } finally {
      characterFileBusy = false;
    }
  }

  byId("project-open", HTMLButtonElement).onclick = async () => adopt(await api.openProject());
  byId("project-new", HTMLButtonElement).onclick = async () => adopt(await api.createProject());
  byId("project-untitled", HTMLButtonElement).onclick = async () =>
    adopt(await api.createProject("untitled"));

  api.onCommit((notice) => {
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
      if (notice.actor.kind === "agent") {
        const action =
          notice.command === "proposal.create"
            ? "drafted a change"
            : notice.command === "proposal.refine"
              ? "revised its draft"
              : notice.command === "proposal.discard"
                ? "withdrew its draft"
                : "edited the character";
        say(`${notice.actor.name ?? notice.actor.id} ${action} · r${notice.revision}`);
      }
      if (!busy) void loadDocument(notice.command === "edit");
    }
    if (notice.command === "document.create" || notice.command === "document.open")
      void loadDocuments();
  });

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

  async function compareDraft(
    id: string,
    version: number,
    owner = personActor(store.read()),
  ): Promise<readonly [Uint8Array, Uint8Array] | undefined> {
    const original = doc;
    if (!original || !documentId || busy) return;
    try {
      if (!viewport.shows(original)) return;
      peekDraft("comparison", true);
      let before: Uint8Array;
      try {
        before = await viewport.capture("current", false);
      } finally {
        peekDraft("comparison", false);
      }
      const draft = await proposals.read(id, version);
      if (doc !== original) return;
      return await proposals.withPreview(
        draft.preview,
        async () => [before, await viewport.capture("current", false)] as const,
        owner,
      );
    } catch (error) {
      proposals.showError(error);
      return undefined;
    }
  }

  const draftHolders = new Set<"keyboard" | "comparison">();
  function peekDraft(holder: "keyboard" | "comparison", held: boolean) {
    if (held) draftHolders.add(holder);
    else draftHolders.delete(holder);
    viewport.peekBeforeDraft(draftHolders.size > 0);
  }

  const editor = {
    dispose() {
      disposed = true;
      headRequest++;
      listRequest++;
      displaySequence++;
      window.removeEventListener("focus", onFocus);
      listeners.forEach((stop) => stop());
      listeners.clear();
      session.disconnect();
      session.setPersonCommit(undefined);
      session.setCapture(undefined);
      session.setCamera(undefined);
      stopHandles();
      start.stop();
      stopAgentList();
      handles.show();
      viewport.dispose();
      viewportElement.replaceChildren();
    },
    ready: initialize(),
    proposals,
    artwork: art,
    variationBrief,
    host,
    compareDraft,
    peekDraft,
    variation,
    exportGlb: (): Promise<void> => exportGlb({ api, store, host }),
    saveCharacter,
    openCharacter,
    documentRegistry: () => registry,
    setAgentPolicy: (agentDirectEdit: boolean, event: Event) =>
      commit({ type: "policy.set", agentDirectEdit }, "Agent policy", undefined, event),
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
      commit({ type: "undo", target }, `Undo revision ${target}`, undefined, event),
    restoreRevision: (revision: number, event: Event) =>
      commit({ type: "restore", revision }, `Restore revision ${revision}`, undefined, event),
    viewport,
    toggleHandles() {
      toggleHandles();
      creature.render();
    },
    showDraftGhost,
    refreshDraftGhost,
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
      else if (proposals.active) proposals.endPreview();
      else {
        selectPart(null);
        viewport.focusSelection();
      }
    },
    chooseCharacter: (id: string) => {
      documentSelect.value = id;
      documentSelect.dispatchEvent(new Event("change"));
    },
    say,
  };
  return editor;
}

export type Editor = ReturnType<typeof mountEditor>;
