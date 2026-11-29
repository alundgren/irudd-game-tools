import { corePanelCommands } from "../../src/renderer/panels/core-registration.js";
import { resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { Blob as NodeBlob } from "node:buffer";
import { useSyncExternalStore, type ReactNode } from "react";
import { createAgent } from "@ui-sdk/react/agent";
import {
  CharacterDocument,
  Command,
  createRegistry,
  emptyState,
  familyFeatures,
  memoryEnvironment,
  reduce,
  type GeneratorDefinition,
  type Json,
} from "@irudd/document";
import { loadHumanPacks } from "@irudd/character/human";
import { EditorViewport } from "../../src/renderer/viewport.js";
import { createCoreChoices } from "../../src/renderer/panels/core-choices.js";
import { WorkshopPanelContext } from "../../src/renderer/workshop-context.js";
import type { Editor } from "../../src/renderer/editor.js";
import { partCommands } from "../../src/renderer/panels/core-parts.js";
import { createMotionControls } from "../../src/renderer/panels/motion-controls.js";
import { bridge as desktopBridge } from "../../src/renderer/bridge.js";
import { createArtwork } from "../../src/renderer/art.js";
import { createProposalReview } from "../../src/renderer/panels/proposals.js";
import { createVariation } from "../../src/renderer/panels/variation.js";
import type { PanelContext } from "../../src/renderer/panels/context.js";
import { workshopCommands } from "../../src/renderer/workshop-commands.js";
import assert from "node:assert/strict";
import { render, waitFor } from "@testing-library/react";
import { decodeWith } from "@irudd/document";
import { expect, vi } from "vite-plus/test";
import { createCommandRegistry } from "../../src/renderer/commands.js";
import { createPanelRegistry } from "../../src/renderer/panel-registry.js";
import { sessionFixture } from "./session-fixture.js";

export function character(name: string): CharacterDocument {
  const relative = `verification/families/fixtures/${name}.json`;
  const directory = existsSync(resolve(relative)) ? "." : "../..";
  const parsed: unknown = JSON.parse(readFileSync(resolve(directory, relative), "utf8"));
  const result = decodeWith(CharacterDocument, parsed);
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

let loadedBody: Awaited<ReturnType<typeof loadHumanPacks>> | undefined;
export async function adultBody() {
  if (loadedBody) return loadedBody;
  const relative = "packages/character/assets/human";
  const directory = resolve(existsSync(relative) ? "." : "../..", relative);
  vi.stubGlobal("Blob", NodeBlob);
  try {
    loadedBody = await loadHumanPacks((file) => readFileSync(resolve(directory, file)));
    return loadedBody;
  } finally {
    vi.unstubAllGlobals();
  }
}

export function generatedCharacter(
  documentId: CharacterDocument["id"],
  generator: GeneratorDefinition,
  params: Json,
) {
  const { state, outcome } = reduce(
    emptyState(documentId),
    {
      format: "irudd.command",
      version: 1,
      requestId: "req-core-starter",
      documentId,
      actor: { kind: "human", id: "tester" },
      expectedRevision: 0,
      command: {
        type: "document.generate",
        label: "Seeded fixture",
        generator: generator.id,
        version: generator.version,
        params,
      },
    },
    memoryEnvironment(createRegistry({ features: familyFeatures, generators: [generator] })),
  );
  assert.ok(state.document, JSON.stringify(outcome));
  return state.document;
}

export function viewportFixture() {
  const fixture: unknown = Object.create(EditorViewport.prototype);
  assert.ok(fixture instanceof EditorViewport);
  return fixture;
}

export async function coreFixture(doc: CharacterDocument, viewport = viewportFixture()) {
  const harness = await sessionFixture(doc);
  const { store, session, start, responses } = harness;
  const registry = createCommandRegistry();
  registry.register(workshopCommands);
  registry.register(partCommands);
  registry.register(corePanelCommands);
  const panels = createPanelRegistry();
  const locks = new Set<string>();
  const defaultShelf = { starters: [], studies: [], rig: false };
  const unused = () => {
    throw new Error("The fixture does not provide that editor action.");
  };
  vi.stubGlobal("workshop", {
    app: unused,
    agentRegistration: async () => ({ clients: [] }),
    fileActionsReady: unused,
    respondToLeave: unused,
    onUnsavedCharacters: () => () => {},
    onLeaveProject: unused,
    onFileAction: unused,
    onFileProblem: unused,
    projectState: unused,
    call: unused,
    onCommit: unused,
    onSteer: unused,
    onArt: unused,
    library: unused,
    saveExport: unused,
    revealExport: unused,
    sessionReady: unused,
    sessionPublish: unused,
    sessionRespond: unused,
    captureViewport: unused,
    onSessionEvent: unused,
    onSessionRequest: unused,
  });
  const api = desktopBridge();
  vi.unstubAllGlobals();
  const host = { call: unused };
  const context: PanelContext = {
    api,
    host,
    doc,
    documentId: doc.id,
    project: store.read().project,
    view: store.read().inspect,
    humanBody: undefined,
    selection: null,
    part: (id) => doc.parts.find((entry) => entry.id === id),
    selectPart: unused,
    commit: unused,
    say: unused,
    showBanner: unused,
  };
  const documentRegistry = () => createRegistry({ features: familyFeatures });
  const editor: Editor = {
    ready: Promise.resolve(),
    dispose: () => {},
    proposals: createProposalReview(context, {
      guide: unused,
      reference: unused,
      thumbnail: unused,
      createCopy: unused,
      protectedParts: () => [],
      inspect: unused,
      enrich: (brief) => brief,
      selectedAgent: () => "",
      originalBrief: () => undefined,
      registry: documentRegistry,
      displayDocument: unused,
      showHead: unused,
    }),
    artwork: createArtwork({
      enrich: (brief) => brief,
      onRequests: () => {},
      api,
      host,
      current: () => undefined,
      locks: () => locks,
      measured: unused,
      capture: unused,
      picture: unused,
    }),
    variation: createVariation(context, () => {}),
    variationBrief: unused,
    host,
    peekDraft: unused,
    predictEdit: () => undefined,
    exportGlb: unused,
    saveCharacter: unused,
    openCharacter: unused,
    upgrade: unused,
    changeProject: unused,
    documentRegistry,
    undoRevision: unused,
    restoreRevision: unused,
    compareDraft: unused,
    setAgentPolicy: unused,
    disconnectAgent: unused,
    undo: unused,
    redo: unused,
    viewport,
    toggleHandles: unused,
    handlesVisible: () => store.read().stage === "draft",
    showDraftGhost: unused,
    refreshDraftGhost: unused,
    setTool: unused,
    setShapeMode: unused,
    shape: {
      render: unused,
      setMode: unused,
      getSections: () => [],
      subscribe: () => () => {},
      place: unused,
    },
    motion: createMotionControls(viewport),
    coreChoices: createCoreChoices(),
    traceContext: () => undefined,
    createTracedCharacter: unused,
    variationDirection: () => undefined,
    closePreview: unused,
    chooseCharacter: unused,
    say: () => {},
    session,
    isProtected: (id: string) => locks.has(id),
    protectPart(id: string, locked: boolean) {
      if (locked) locks.add(id);
      else locks.delete(id);
      store.set({ status: id + ":" + locked });
    },
    selectPart: (selection: string | null) => store.set({ selection }),
    humanBody: () => undefined,
    start: {
      getShelf: () => defaultShelf,
      subscribe: () => () => {},
      loadStarters: unused,
      start: unused,
      stop: () => {},
      fromPlan: unused,
    },
  };
  store.set({
    project: { directory: "fixture", label: "Fixture", mode: "host" },
    selection: doc.parts[0]?.id ?? null,
  });
  const bridge = createAgent();
  function Provider({ children }: { children: ReactNode }) {
    const state = useSyncExternalStore(store.subscribe, store.read);
    return (
      <WorkshopPanelContext.Provider
        value={{ state, store, registry, panels, session, editor, api }}
      >
        {children}
      </WorkshopPanelContext.Provider>
    );
  }
  function liveControls() {
    const live = bridge.snapshot().filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of live) expect(entry.label, `${entry.component} ${entry.ref}`).toBeTruthy();
    return live;
  }
  async function driveAct(
    steps: NonNullable<Parameters<typeof start>[0]>,
    requests: number,
    timeout = Math.max(5000, steps.length * 500),
  ) {
    liveControls();
    const job = start(steps, Math.max(8000, timeout + 1500));
    let captured: readonly { command: unknown }[] = [];
    await waitFor(
      () => {
        const response = responses.find(
          (entry) => "requestId" in entry && entry.requestId === job.requestId,
        );
        assert.ok(
          response &&
            "outcome" in response &&
            response.outcome.ok &&
            response.outcome.value.kind === "act",
          `Act ${JSON.stringify(steps)}: ${JSON.stringify(response)}`,
        );
        expect(
          response.outcome.value.completedSteps,
          JSON.stringify(response.outcome.value.result),
        ).toBe(steps.length);
        expect(response.outcome.value.requests).toHaveLength(requests);
        captured = response.outcome.value.requests;
        for (const request of captured) expect(decodeWith(Command, request.command).ok).toBe(true);
      },
      { interval: 10, timeout },
    );
    await waitFor(() => expect(store.read().control).toBe("idle"), { interval: 10 });
    expect(harness.humanCommit).not.toHaveBeenCalled();
    return captured;
  }
  async function drive(
    label: string,
    action: string,
    args?: (string | number | boolean)[],
    requests = 0,
  ) {
    const live = liveControls();
    const target = live.find((entry) => entry.label === label);
    expect(target, live.map((entry) => entry.label).join(", ")).toBeDefined();
    assert.ok(target);
    return driveAct([{ ref: target.ref, action, ...(args ? { args } : {}) }], requests);
  }
  return {
    ...harness,
    editor,
    api,
    context,
    registry,
    panels,
    render: (child: ReactNode) => render(<Provider>{child}</Provider>),
    drive,
    driveAct,
  };
}
