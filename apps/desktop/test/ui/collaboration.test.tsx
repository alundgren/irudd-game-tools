import { useSyncExternalStore } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import {
  createRegistry,
  decodeWith,
  DocumentId,
  isJsonObject,
  readDocument,
  type Json,
  type Proposal,
} from "@irudd/document";
import {
  ArtBrief,
  sessionCaptureLongEdge,
  type SessionRequest,
  type SessionResponse,
  type SessionState,
} from "@irudd/workshop/wire";
import { Schema } from "effect";
import { createWindowStore } from "../../src/renderer/window-state.js";
import { createCommandRegistry } from "../../src/renderer/commands.js";
import { createPanelRegistry } from "../../src/renderer/panel-registry.js";
import { createWindowSession } from "../../src/renderer/window-session.js";
import { DraftControls, RefinementComposer } from "../../src/renderer/panels/draft-controls.js";
import { RevisionHistory, Timeline } from "../../src/renderer/panels/timeline.js";
import { Artwork } from "../../src/renderer/panels/artwork.js";
import { newestMessage, SteeringChat } from "../../src/renderer/panels/steering-chat.js";
import { createArtwork } from "../../src/renderer/art.js";
import { createProposalReview } from "../../src/renderer/panels/proposals.js";
import { workshop } from "../../src/renderer/bridge.js";
import type { DesktopApi } from "../../src/shared/api.js";
import type { SteeringMessage } from "@irudd/workshop/wire";
import { Agents } from "../../src/renderer/panels/agent-controls.js";
import { ExportPreset, ExportSettings } from "../../src/renderer/panels/export-settings.js";
import { RecentGlbs } from "../../src/renderer/panels/glb-library.js";
import { personHistory } from "../../src/renderer/panels/person-history.js";
import type { HistoryItem } from "@irudd/workshop/contract";

const context = vi.hoisted(() => ({ read: (): unknown => undefined }));
vi.mock("../../src/renderer/workshop-context.js", () => ({
  useWorkshopWindow: () => context.read(),
}));

const person = { kind: "human", id: "person", name: "You" } as const;
const agent = { kind: "agent", id: "atlas", name: "Atlas" } as const;
const proposal: Proposal = {
  id: "prop-coat",
  version: 2,
  baseRevision: 3,
  summary: "Teal coat",
  status: "draft",
  author: agent,
  lastEditor: agent,
  changes: [],
};

async function fixture() {
  const id = decodeWith(DocumentId, "doc-example");
  if (!id.ok) throw new Error("Invalid fixture document");
  const stamp = { documentId: id.value, revision: 3 };
  const documentRegistry = createRegistry();
  const checked = readDocument(
    {
      format: "irudd.character",
      version: 1,
      id: id.value,
      label: "Marsh Runner",
      parts: [
        {
          id: "p-crest",
          label: "Crest",
          shape: "ellipsoid",
          parent: null,
          position: [0, 1, 0],
          rotation: [0, 0, 0, 1],
          size: [1, 1, 1],
          color: "#66887c",
          sculpt: [],
          features: {},
        },
      ],
      assets: [],
      catalog: [],
      extensions: {},
      features: {},
      poses: [],
      requires: [{ feature: "core.parts", version: 1 }],
    },
    { registry: documentRegistry },
  );
  if (!checked.ok) throw new Error(JSON.stringify(checked));
  const document = checked.value;
  const entries = [
    { revision: 1, kind: "create", actor: person, author: person, summary: "Create" },
    { revision: 2, kind: "edit", actor: person, author: person, summary: "Shape crest" },
    { revision: 3, kind: "edit", actor: person, author: agent, summary: "Paint crest" },
  ] as const;
  const history: HistoryItem[] = entries.map((item) => ({
    ...item,
    requestId: "qa-" + item.revision,
    digest: "",
    undone: false,
    changeCount: 1,
  }));
  const windowId = crypto.randomUUID();
  const sessionState: SessionState = {
    windowId,
    stamp,
    stage: "export",
    selection: null,
    camera: null,
    tool: null,
    tab: "export",
    control: "idle",
    pendingConfirm: null,
    preview: null,
    pins: [],
    highlight: null,
    activity: [
      {
        actor: agent,
        label: "turned the camera",
        kind: "look",
        proposalId: null,
        targetPartId: null,
        revision: 3,
        at: 1,
        camera: { position: [2, 1, 3], target: [0, 0.5, 0] },
      },
    ],
    participants: [],
    cursor: "00000000000000000000000000000000:1",
    driver: null,
    controlSince: null,
    quietUntil: null,
  };
  const store = createWindowStore();
  store.set({
    stage: "export",
    documentId: id.value,
    document,
    inspect: {
      ...stamp,
      document,
      access: { mode: "writable", diagnostics: [] },
      documentDigest: null,
      journal: null,
      policy: { agentDirectEdit: false },
      proposals: [proposal],
      history,
    },
    session: sessionState,
    chatOpen: true,
    artworkOpen: true,
    project: { directory: "fixture", label: "Fixture", mode: "host", untitled: true },
  });
  let receive: (job: SessionRequest) => void = () => {};
  const responses: SessionResponse[] = [];
  const session = createWindowSession(
    {
      sessionReady: async () => sessionState,
      sessionPublish: async () => sessionState,
      sessionRespond: async (reply) => {
        responses.push(reply);
        return true;
      },
      onSessionRequest: (listener) => {
        receive = listener;
        return () => {};
      },
      onSessionEvent: () => () => {},
    },
    store,
  );
  const commit = vi.fn(async () => true);
  session.setPersonCommit(commit);
  await session.connect();

  async function call(
    job:
      | { kind: "read"; capture: false }
      | { kind: "act"; act: Extract<SessionRequest, { kind: "act" }>["act"] },
  ) {
    const requestId = crypto.randomUUID();
    await act(async () => {
      const request = {
        requestId,
        windowId,
        actor: agent,
        deadline: Date.now() + 8_000,
        captureLongEdge: sessionCaptureLongEdge,
      } as const;
      receive(
        job.kind === "act" ? { ...job, ...request, actId: requestId } : { ...job, ...request },
      );
    });
    const response = await waitFor(() => {
      const found = responses.find((item) => "requestId" in item && item.requestId === requestId);
      if (!found || !("outcome" in found) || !found.outcome.ok)
        throw new Error(JSON.stringify(found ?? responses));
      return found.outcome.value;
    });
    return response;
  }

  const press = async (
    ref: string,
    action = "press",
    args?: Json[],
    expected = 1,
    requestCount = 0,
  ) => {
    const result = await call({
      kind: "act",
      act: {
        stamp,
        steps: [{ ref, action, ...(args ? { args } : {}) }],
      },
    });
    expect(result, JSON.stringify(result)).toMatchObject({
      kind: "act",
      status: "completed",
      completedSteps: expected,
    });
    if (result.kind !== "act") throw new Error("Missing action result.");
    expect(result.requests).toHaveLength(requestCount);
    await waitFor(() => expect(store.read().control).toBe("idle"));
    return result.requests;
  };

  const labels = async () => {
    const result = await call({ kind: "read", capture: false });
    if (result.kind !== "read" || !Array.isArray(result.snapshot))
      throw new Error("Missing snapshot");
    return result.snapshot.filter(isJsonObject).map((item) => item["label"]);
  };

  const showDraftGhost = vi.fn(async (proposalId: string, version: number) => {
    store.set({ draftGhost: { proposalId, version } });
  });
  const compareDraft = vi.fn(async () => undefined);
  const setCameraPose = vi.fn();
  const hostCall = vi.fn(async (method: string, parameters: unknown) => {
    switch (method) {
      case "review.inspect":
        return {
          source: { revision: 3 },
          metrics: {
            geometry: { triangles: 128 },
            textures: { images: 0 },
            rig: { joints: 0, clips: 0 },
          },
          notes: [],
          images: [],
        };
      case "draft":
        return { ok: true, preview: document, proposal, stale: false };
      case "art.capabilities":
        return { kinds: [] };
      case "recipient.list":
        return art.paired;
      case "art.list":
        return { requests: art.requests };
      case "art.put":
        return { stored: { width: 1, height: 1, byteLength: 8 } };
      case "art.request":
        return parameters;
      default:
        return { messages: [] };
    }
  });
  const desktopCall: DesktopApi["call"] = async (method, params) => ({
    ok: true,
    value: await hostCall(method, params),
  });
  const host = workshop({ call: desktopCall });
  const art = {
    capabilities: undefined,
    paired: [
      {
        agent: agent.id,
        name: agent.name,
        pairingId: "pair-atlas",
        pairedAt: 1,
        recipient: null,
        availability: { state: "unbound", summary: "Choose a route" },
        channels: [],
      },
      {
        agent: "ember",
        name: "Ember",
        pairingId: "pair-ember",
        pairedAt: 2,
        recipient: null,
        availability: { state: "unbound", summary: "Choose Ember's route" },
        channels: [],
      },
    ],
    requests: [
      {
        artId: "art-test",
        agent: agent.id,
        state: "open",
        head: 3,
        brief: {
          kind: "variation",
          documentId: id.value,
          revision: 2,
          direction: "Paint the crest teal",
        },
        apply: { available: true },
        attachments: [],
        submissions: [],
      },
    ],
    error: "",
  };
  const entry = {
    id: "test-glb",
    name: "Crest.glb",
    origin: "export",
    byteLength: 8,
    modifiedAt: 1,
  } as const;
  const api: Pick<DesktopApi, "call" | "library" | "readLibrary" | "onSteer"> = {
    call: desktopCall,
    library: async () => [entry],
    readLibrary: async () => ({ entry, bytes: new Uint8Array(8) }),
    onSteer: () => () => {},
  };
  const panelContext: Parameters<typeof createProposalReview>[0] = {
    host,
    project: store.read().project,
    doc: document,
    documentId: id.value,
    view: store.read().inspect,
    humanBody: undefined,
    part: () => undefined,
    commit,
    say: vi.fn(),
    showBanner: vi.fn(),
  };
  const picture = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const artwork = createArtwork({
    host,
    api,
    current: () => ({ ...stamp, doc: document }),
    locks: () => new Set(),
    enrich: (brief) => brief,
    onRequests: vi.fn(),
    capture: async () => picture,
    measured: async () => ({ bytes: picture, height: 1 }),
    picture: async () => ({ bytes: picture, mediaType: "image/png" }),
  });
  await artwork.refresh();
  const proposals = createProposalReview(panelContext, {
    guide: () => ({
      spatialGuide: {
        units: "metres",
        regions: [
          {
            id: "p-crest",
            pivot: [0, 1, 0],
            bounds: [
              [0, 0, 0],
              [1, 1, 1],
            ],
          },
        ],
      },
      surfaceMarks: [{ name: "Tip", region: "p-crest", world: [0, 1, 0] }],
    }),
    reference: async () => ({ bytes: picture, height: 1 }),
    thumbnail: () => "",
    createCopy: vi.fn(),
    protectedParts: () => [],
    inspect: async () => ({
      views: [],
      coverageData: null,
      detail: {
        source: "Reimported game GLB",
        triangles: 64,
        restHeightMetres: 1,
        clip: null,
        timeSeconds: 0,
        cameraFrame: { center: [0, 1, 0], span: 2 },
        matchedPreviousFrame: false,
        attachments: [],
        coverage: {
          resolution: 64,
          changes: [{ view: "Front", garment: "Cape", body: "Crest", pixels: 42 }],
        },
      },
    }),
    enrich: (brief) => brief,
    selectedAgent: artwork.selectedAgent,
    originalBrief: artwork.originalBrief,
    registry: () => documentRegistry,
    displayDocument: async () => true,
    showHead: async () => {},
  });
  const editor = {
    viewport: { setCameraPose },
    proposals,
    showDraftGhost,
    compareDraft,
    host,
    artwork,
  };
  const panels = createPanelRegistry();
  const registry = createCommandRegistry();

  context.read = function useFixtureContext() {
    const state = useSyncExternalStore(store.subscribe, store.read);
    return { state, store, session, api, editor, panels, registry };
  };
  return {
    store,
    session,
    labels,
    press,
    commit,
    history,
    showDraftGhost,
    compareDraft,
    setCameraPose,
    artwork,
    proposals,
    hostCall,
  };
}

test("collaboration acts use real artwork and proposal controllers with WebGL preview, capture and camera stubbed", async () => {
  const f = await fixture();
  try {
    render(
      <main>
        <Timeline />
        <RevisionHistory />
        <DraftControls />
        <RefinementComposer />
        <SteeringChat />
        <Artwork />
        <Agents />
        <ExportPreset />
        <ExportSettings />
        <RecentGlbs />
      </main>,
    );
    const first = await f.labels();
    expect(first).toEqual(
      expect.arrayContaining([
        "Revision 2 · Shape crest",
        "Replay camera: turned the camera",
        "Adjust draft",
        "Compose artwork brief",
        "Prepare updated brief",
        "Inspect game export",
        "Open library",
      ]),
    );
    expect(first).not.toContain("Accept draft");
    expect(
      screen.getByRole("button", { name: "Accept draft" }).hasAttribute("data-agent-hidden"),
    ).toBe(true);
    expect(first).not.toContain("Pair an agent");
    await f.press("Pair an agent", "press", undefined, 0);
    expect(first).not.toContain("Save brief");
    await f.press("Show edit 2 for Shape crest");
    expect(f.store.read().historyFocus).toEqual({ revision: 2 });
    await f.press("Revision 2 · Shape crest");
    expect(
      screen.getByRole("button", { name: "Restore revision 2" }).hasAttribute("data-agent-hidden"),
    ).toBe(true);
    expect(await f.labels()).not.toContain("Restore revision 2");
    expect(await f.labels()).not.toContain("Undo revision 2");
    await f.press("Show revisions by", "setValue", ["agent"]);
    expect(screen.queryByRole("button", { name: "Revision 2 · Shape crest" })).toBeNull();
    await f.press("Show revisions by", "setValue", ["all"]);
    await f.press("Replay camera: turned the camera");
    expect(f.setCameraPose).toHaveBeenCalledOnce();
    await f.press("Draft options", "setOpen", [true]);
    const menu = await f.labels();
    expect(menu).toEqual(
      expect.arrayContaining([
        "Keep as alternate",
        "Compare side by side",
        "Show previous proposal",
      ]),
    );
    for (const label of [
      "Preview draft",
      "Export refinement",
      "Import refinement",
      "Discard draft",
    ])
      expect(menu).not.toContain(label);
    await f.press("Keep as alternate");
    expect(f.store.read().status).toMatch(/save this draft/);
    await f.press("Draft options", "setOpen", [true]);
    await f.press("Compare side by side");
    expect(f.compareDraft).toHaveBeenCalledWith(
      proposal.id,
      2,
      expect.objectContaining({ kind: "agent" }),
    );
    await f.press("Draft options", "setOpen", [true]);
    await f.press("Show previous proposal");
    expect(f.store.read().draftGhost?.version).toBe(1);
    await f.press("Draft options", "setOpen", [true]);
    const [restored] = await f.press("Restore this proposal", "press", undefined, 1, 1);
    expect(restored?.command).toMatchObject({
      type: "proposal.refine",
      content: { kind: "replace" },
    });
    await f.press("Draft options", "setOpen", [true]);
    await f.press("Show latest proposal");
    expect(f.store.read().draftGhost?.version).toBe(2);
    await f.press("Adjust draft");
    expect(f.store.read().refinement).toMatchObject({ id: proposal.id, version: proposal.version });
    expect(await f.labels()).not.toContain("Request refinement");
    await f.press("Agent to steer", "setValue", ["ember"], 0);
    expect(await f.labels()).not.toContain("Steering message");
    await f.press("Compose artwork brief");
    await f.press("Prepare updated brief");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Direction").value).toBe(
      "Paint the crest teal",
    );
    expect(await f.labels()).not.toContain("Add editor view");
    await f.press("Kind of artwork", "setValue", ["turnaround"]);
    await f.press("Paired agent", "setValue", ["ember"], 0);
    expect(f.artwork.selectedAgent()).toBe("atlas");
    await f.press("Attachment role", "setValue", ["back"]);
    await f.press("Export preset", "setValue", ["game"]);
    expect(f.store.read().exportOptions.preset).toBe("game");
    await f.press("Inspect game export");
    await screen.findByText(/128 triangles/);
    await f.press("Open library");
    expect(f.store.read().libraryOpen).toBe(true);
    await f.press("Crest.glb");
    expect(f.store.read().libraryFile?.entry.name).toBe("Crest.glb");
    expect(f.commit).not.toHaveBeenCalled();
    const { inspect, refinement } = f.store.read();
    if (!inspect || !refinement) throw new Error("Missing draft review state");
    const pictures = [new Uint8Array([1]), new Uint8Array([2])] as const;
    act(() => {
      f.store.set({
        draftComparison: pictures,
        draftComparisonOwner: { kind: "human", id: "you" },
        refinementJob: { pending: true },
      });
      f.store.set({ inspect: { ...inspect, proposals: [{ ...proposal, version: 3 }] } });
    });
    expect(f.store.read().draftGhost?.version).toBe(2);
    expect(f.store.read().waitingDraft).toEqual({ proposalId: proposal.id, version: 3 });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Accept draft" }).disabled).toBe(
      true,
    );
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Discard draft" }).disabled).toBe(
      true,
    );
    act(() => f.store.set({ comparingCurrent: true }));
    expect(screen.getByText(/Release B to see .* new version/)).toBeTruthy();
    act(() => f.store.set({ comparingCurrent: false }));
    expect(f.store.read().draftComparison).toBe(pictures);
    expect(f.store.read().refinement).toBe(refinement);
    expect(f.store.read().refinementJob?.pending).toBe(true);
    act(() =>
      f.store.set({ draftComparison: null, draftComparisonOwner: null, proposalReviewOwner: null }),
    );
    expect(f.store.read().draftGhost?.version).toBe(3);
    expect(f.store.read().waitingDraft).toBeNull();
  } finally {
    cleanup();
    f.session.dispose();
  }
}, 15_000);

test("person undo passes over a revision accepted from an agent", async () => {
  const f = await fixture();
  try {
    const undo = personHistory({ commit: f.commit, say: vi.fn() });
    await undo(false, f.history);
    expect(f.commit).toHaveBeenCalledWith(
      { type: "undo", target: 2 },
      "Undo Shape crest",
      undefined,
      undefined,
    );
  } finally {
    f.session.dispose();
  }
});

test("refine builds an ArtBrief with typed guide and marks and keeps the person's direction intact", async () => {
  const f = await fixture();
  try {
    await f.proposals.inspect(proposal.id, proposal.version);
    await f.proposals.refine(proposal.id, proposal.version, "Keep the silver crest.", true, false);
    const params = f.hostCall.mock.calls.find(([method]) => method === "art.request")?.[1];
    const decoded = Schema.decodeUnknownSync(ArtBrief)(Reflect.get(Object(params), "brief"));
    expect(decoded.direction).toBe("Keep the silver crest.");
    expect(decoded.refinement).toMatchObject({
      proposal: proposal.id,
      version: 2,
      spatialGuide: { regions: [{ id: "p-crest" }] },
      surfaceMarks: [{ name: "Tip" }],
      exportReview: { triangles: 64, coverage: { changes: [{ garment: "Cape", pixels: 42 }] } },
    });
    expect(decoded.attachments).toHaveLength(2);
  } finally {
    f.session.dispose();
  }
});

test("late steering snapshots cannot reverse reported, applied or closed states", () => {
  const row: SteeringMessage = {
    messageId: "stm-fixture",
    requestId: "steer-fixture",
    agent: "atlas",
    pairingId: "pair-fixture",
    documentId: "doc-example",
    text: "Adjust the crest.",
    seq: 1,
    cursor: null,
    createdAt: 0,
    createdBy: person,
    route: { transport: "inbox", host: "agent", environment: "local" },
    status: "inbox-only",
    delivery: {
      state: "inbox-only",
      attempts: 1,
      lastAttemptAt: 0,
      nextAttemptAt: null,
      receipt: null,
      detail: null,
    },
    acknowledged: null,
    report: null,
    review: null,
    applied: null,
    closed: null,
  };
  const acknowledged: SteeringMessage = {
    ...row,
    status: "acknowledged",
    acknowledged: { at: 100, agent: "atlas", pairingId: "pair-fixture" },
  };
  const reported: SteeringMessage = {
    ...row,
    status: "proposed",
    report: {
      at: 10,
      documentId: "doc-example",
      requestId: "prop-fixture",
      command: "proposal.create",
      kind: "proposal",
      revision: 1,
      proposal: { id: "prop-coat", version: 1 },
    },
  };
  const applied: SteeringMessage = {
    ...reported,
    status: "applied",
    applied: {
      at: 20,
      documentId: "doc-example",
      requestId: "accept-fixture",
      revision: 2,
      via: "proposal-accepted",
      proposal: { id: "prop-coat", version: 1 },
      acceptedBy: person,
    },
  };
  const closed: SteeringMessage = {
    ...applied,
    status: "cancelled",
    closed: { at: 30, reason: "cancelled", detail: "Closed." },
  };
  expect(newestMessage(reported, acknowledged)).toBe(reported);
  expect(newestMessage(reported, applied)).toBe(applied);
  expect(newestMessage(closed, applied)).toBe(closed);
});

test("redo clears after a new person edit and undo forwards the keyboard event", async () => {
  const f = await fixture();
  try {
    const [created, edited] = f.history;
    if (!created || !edited) throw new Error("Missing fixture history");
    const commit = f.commit;
    const say = vi.fn();
    const undo = personHistory({ commit, say });
    const undone = { ...edited, undone: true };
    const entry = { ...edited, kind: "undo", undoes: 2, revision: 3 } as const;
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true });
    await undo(true, [created, undone, entry], event);
    expect(commit).toHaveBeenCalledWith(
      { type: "undo", target: 3 },
      "Redo revision 2",
      undefined,
      event,
    );
    commit.mockClear();
    await undo(true, [created, undone, entry, { ...edited, revision: 4 }], event);
    expect(commit).not.toHaveBeenCalled();
    expect(say).toHaveBeenCalledWith("Nothing of yours to redo.");
  } finally {
    f.session.dispose();
  }
});
