import { useSyncExternalStore } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import {
  createRegistry,
  decodeWith,
  DocumentId,
  isJsonObject,
  readDocument,
  sha256Digest,
  type Json,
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
import { RevisionHistory, Timeline } from "../../src/renderer/panels/timeline.js";
import { Artwork } from "../../src/renderer/panels/artwork.js";
import { newestMessage, SteeringChat } from "../../src/renderer/panels/steering-chat.js";
import { createArtwork } from "../../src/renderer/art.js";
import { workshop } from "../../src/renderer/bridge.js";
import type { DesktopApi } from "../../src/shared/api.js";
import type { SteeringMessage } from "@irudd/workshop/wire";
import { Agents } from "../../src/renderer/panels/agent-controls.js";
import {
  ExportPreset,
  ExportSettings,
  GameExportInspection,
} from "../../src/renderer/panels/export-settings.js";
import { ExportResult } from "../../src/renderer/panels/check-file.js";
import { personHistory } from "../../src/renderer/panels/person-history.js";
import type { HistoryItem } from "@irudd/workshop/contract";

const context = vi.hoisted(() => ({ read: (): unknown => undefined }));
vi.mock("../../src/renderer/workshop-context.js", () => ({
  useWorkshopWindow: () => context.read(),
}));

const person = { kind: "human", id: "person", name: "You" } as const;
const agent = { kind: "agent", id: "atlas", name: "Atlas" } as const;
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
    { revision: 3, kind: "edit", actor: agent, author: agent, summary: "Paint crest" },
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
    handsOff: false,
    pendingConfirm: null,
    pins: [],
    highlight: null,
    activity: [
      {
        actor: agent,
        label: "turned the camera",
        kind: "look",
        targetPartId: null,
        revision: 3,
        at: 1,
        camera: { position: [2, 1, 3], target: [0, 0.5, 0] },
      },
    ],
    participants: [],
    cursor: "00000000000000000000000000000000:1",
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
    await waitFor(() => expect(session.isAgentExecuting()).toBe(false));
    return result.requests;
  };

  const labels = async () => {
    const result = await call({ kind: "read", capture: false });
    if (result.kind !== "read" || !Array.isArray(result.snapshot))
      throw new Error("Missing snapshot");
    return result.snapshot.filter(isJsonObject).map((item) => item["label"]);
  };

  const setCameraPose = vi.fn();
  const picture = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const offlineRequests: unknown[] = [];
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
      case "art.capabilities":
        return { kinds: [] };
      case "recipient.list":
        return art.paired;
      case "art.list":
        return { requests: [...art.requests, ...offlineRequests] };
      case "art.put":
        return { stored: { width: 1, height: 1, byteLength: 8 } };
      case "art.read":
        return {
          digest: sha256Digest(picture),
          offset: 0,
          mediaType: "image/png",
          base64: Buffer.from(picture).toString("base64"),
          done: true,
        };
      case "art.request": {
        const offline = Reflect.get(Object(parameters), "offline") === true;
        if (offline) {
          const brief = Schema.decodeUnknownSync(ArtBrief)(
            Reflect.get(Object(parameters), "brief"),
          );
          const request = {
            artId: `art-offline-${offlineRequests.length + 1}`,
            agent: "offline",
            pairingId: "file:offline",
            state: "open",
            head: brief.revision,
            brief,
            apply: { available: true },
            attachments: brief.attachments.map((item) => ({ ...item, width: 1, height: 1 })),
            submissions: [],
          };
          offlineRequests.push(request);
          return request;
        }
        return parameters;
      }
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
  const editor = {
    viewport: { setCameraPose },
    host,
    artwork,
    say: vi.fn(),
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
    setCameraPose,
    artwork,
    hostCall,
    picture,
  };
}

test("collaboration acts use real artwork controllers with WebGL preview, capture and camera stubbed", async () => {
  const f = await fixture();
  try {
    render(
      <main>
        <Timeline />
        <RevisionHistory />
        <SteeringChat />
        <Artwork />
        <Agents />
        <ExportPreset />
        <ExportSettings />
        <GameExportInspection />
        <ExportResult />
      </main>,
    );
    const first = await f.labels();
    expect(first).toEqual(
      expect.arrayContaining([
        "Revision 2 · Shape crest",
        "Replay camera: turned the camera",
        "Compose artwork brief",
        "Prepare updated brief",
        "Other agents (advanced)",
      ]),
    );
    await f.press("Other agents (advanced)");
    expect(first).toContain("Save brief");
    await f.press("Show edit 2 for Shape crest");
    expect(f.store.read().historyFocus).toEqual({ revision: 2 });
    await f.press("Revision 2 · Shape crest");
    expect(await f.labels()).toContain("Restore revision 2");
    await f.press("Show revisions by", "setValue", ["agent"]);
    expect(screen.queryByRole("button", { name: "Revision 2 · Shape crest" })).toBeNull();
    await f.press("Show revisions by", "setValue", ["all"]);
    await f.press("Replay camera: turned the camera");
    expect(f.setCameraPose).toHaveBeenCalledOnce();
    await f.press("Agent to steer", "setValue", ["ember"]);
    await f.press("Compose artwork brief");
    await f.press("Prepare updated brief");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Direction").value).toBe(
      "Paint the crest teal",
    );
    expect(await f.labels()).toContain("Add editor view");
    await f.press("Kind of artwork", "setValue", ["turnaround"]);
    await f.press("Paired agent", "setValue", ["ember"]);
    expect(f.artwork.selectedAgent()).toBe("ember");
    await f.press("Attachment role", "setValue", ["back"]);
    await f.press("Export preset", "setValue", ["game"]);
    expect(f.store.read().exportOptions.preset).toBe("game");
    fireEvent.click(screen.getByText("Check the current character"));
    await f.press("Inspect Game preset");
    await screen.findByText(/128 triangles/);
    expect(f.commit).not.toHaveBeenCalled();
  } finally {
    cleanup();
    f.session.dispose();
  }
}, 15_000);
test("person undo passes over an agent's revision", async () => {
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

test("the person can save a whole-character brief and import an illustrated reply with its map", async () => {
  const f = await fixture();
  const urls = vi.fn(() => "blob:artwork");
  vi.stubGlobal(
    "URL",
    class extends URL {
      static override createObjectURL = urls;
      static override revokeObjectURL() {}
    },
  );
  let filename = "";
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    filename = this.download;
  });
  vi.spyOn(f.session, "isTrusted").mockReturnValue(true);
  vi.spyOn(f.session, "allows").mockReturnValue(true);
  let finishSend: (() => void) | undefined;
  const sendReady = new Promise<void>((resolve) => {
    finishSend = resolve;
  });
  const send = f.artwork.send;
  vi.spyOn(f.artwork, "send").mockImplementation(async (...args) => {
    await sendReady;
    return send(...args);
  });
  try {
    render(<Artwork />);
    await f.press("Compose artwork brief");
    await f.press("Kind of artwork", "setValue", ["turnaround"]);
    await f.press("Painted edit", "setValue", ["whole"]);
    fireEvent.input(screen.getByLabelText("Direction"), {
      target: { value: "A salt-marsh worker" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Capture measured views" }));
    await screen.findByRole("img", { name: "back" });
    fireEvent.click(screen.getByRole("button", { name: "Prepare offline brief" }));
    expect(screen.getByLabelText("Direction").matches(":disabled")).toBe(true);
    expect(screen.getByText("Wait for the brief to finish.")).toBeTruthy();
    finishSend?.();
    const marker = await screen.findByText("A salt-marsh worker", { selector: "article p" });
    const card = marker.closest("article");
    if (!card) throw new Error("Missing saved brief card.");
    const request = f.hostCall.mock.calls.find(([method]) => method === "art.request")?.[1];
    expect(request).toMatchObject({
      offline: true,
      brief: {
        paintAction: "whole",
        height: 1,
        attachments: [{ role: "whole" }, { role: "back" }],
      },
    });
    fireEvent.click(within(card).getByRole("button", { name: "Save brief" }));
    await waitFor(() => expect(filename).toBe("art-offline-1-brief.json"));
    expect(urls).toHaveBeenCalledWith(expect.objectContaining({ type: "application/json" }));
    fireEvent.click(within(card).getByRole("button", { name: /Import file/ }));
    const image = card.querySelector('input[type="file"]');
    if (!image) throw new Error("Missing artwork file picker.");
    const buffer = new Uint8Array(f.picture);
    const file = Object.assign(new File([buffer], "worker.png", { type: "image/png" }), {
      arrayBuffer: async () => buffer.buffer,
    });
    fireEvent.change(image, { target: { files: [file] } });
    const dialog = await screen.findByRole("dialog", { name: "Import worker.png" });
    const map = { format: "irudd.trace-map.v1", regions: [{ id: "crest", method: "loft" }] };
    const bytes = new TextEncoder().encode(JSON.stringify(map));
    const mapFile = Object.assign(new File([bytes], "parts.json", { type: "application/json" }), {
      arrayBuffer: async () => bytes.buffer,
    });
    fireEvent.change(within(dialog).getByLabelText("Trace map (optional)"), {
      target: { files: [mapFile] },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Import artwork" }));
    await waitFor(() => {
      const submission = f.hostCall.mock.calls.find(([method]) => method === "art.submit")?.[1];
      expect(submission).toMatchObject({
        artId: "art-offline-1",
        reply: { image: sha256Digest(buffer), traceMap: map },
      });
    });
  } finally {
    finishSend?.();
    cleanup();
    f.session.dispose();
    download.mockRestore();
    vi.unstubAllGlobals();
  }
}, 10_000);

test("painted-edit briefs send the redesign target and both garment coverage options", async () => {
  const f = await fixture();
  vi.stubGlobal(
    "URL",
    class extends URL {
      static override createObjectURL() {
        return "blob:artwork";
      }
      static override revokeObjectURL() {}
    },
  );
  vi.spyOn(f.session, "isTrusted").mockReturnValue(true);
  vi.spyOn(f.session, "allows").mockReturnValue(true);
  try {
    f.store.set({ selection: "p-crest", artworkKind: "painted-part" });
    render(<Artwork />);
    const buffer = new Uint8Array(f.picture);
    const picture = Object.assign(new File([buffer], "garment.png", { type: "image/png" }), {
      arrayBuffer: async () => buffer.buffer,
    });
    for (const [mode, direction, coverage] of [
      ["replace", "Reshape the crest", undefined],
      ["wear", "Fit a hood", "closed"],
      ["wear", "Fit an open mantle", "open"],
    ] as const) {
      await f.press("Painted edit", "setValue", [mode]);
      fireEvent.input(screen.getByLabelText("Direction"), { target: { value: direction } });
      fireEvent.click(screen.getByRole("button", { name: "Capture measured views" }));
      await screen.findByRole("img", { name: "close-up" });
      fireEvent.click(screen.getByRole("button", { name: "Prepare offline brief" }));
      const label = await screen.findByText(direction, { selector: "article p" });
      const card = label.closest("article");
      if (!card) throw new Error("Missing painted-edit brief card.");
      const request = f.hostCall.mock.calls
        .filter(([method]) => method === "art.request")
        .at(-1)?.[1];
      expect(request).toMatchObject({
        brief: { paintAction: mode, direction, parts: ["p-crest"] },
      });
      fireEvent.click(within(card).getByRole("button", { name: /Import file/ }));
      const input = card.querySelector('input[type="file"]');
      if (!input) throw new Error("Missing painted artwork file input.");
      fireEvent.change(input, { target: { files: [picture] } });
      const dialog = await screen.findByRole("dialog", { name: "Import garment.png" });
      if (coverage === "open") {
        fireEvent.click(within(dialog).getByRole("combobox", { name: "Garment coverage" }));
        fireEvent.click(await screen.findByRole("option", { name: "Open garment" }));
      } else if (coverage === "closed") {
        expect(
          within(dialog).getByRole("combobox", { name: "Garment coverage" }).textContent,
        ).toContain("Continuous shell");
      }
      fireEvent.click(within(dialog).getByRole("button", { name: "Import artwork" }));
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "Import garment.png" })).toBeNull(),
      );
      const submission = f.hostCall.mock.calls
        .filter(([method]) => method === "art.submit")
        .at(-1)?.[1];
      expect(submission).toMatchObject({
        reply: { image: sha256Digest(buffer), ...(coverage ? { coverage } : {}) },
      });
    }
  } finally {
    cleanup();
    f.session.dispose();
    vi.unstubAllGlobals();
  }
}, 10_000);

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
    status: "acknowledged",
    report: {
      at: 10,
      documentId: "doc-example",
      requestId: "edit-fixture",
      command: "edit",
      revision: 1,
    },
  };
  const applied: SteeringMessage = {
    ...reported,
    status: "applied",
    applied: {
      at: 20,
      documentId: "doc-example",
      requestId: "edit-fixture",
      revision: 2,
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
      "Redid edit",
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

test("paired agent cards and chat reflect live session connection instead of waiting to connect", async () => {
  const f = await fixture();
  const currentSession = f.store.read().session;
  if (!currentSession) throw new Error("Missing session state");
  f.store.set({
    session: {
      ...currentSession,
      participants: [
        {
          actor: agent,
          status: "idle",
          focusPartId: null,
          lastActiveAt: 1,
        },
      ],
    },
  });
  try {
    render(
      <main>
        <Agents />
        <SteeringChat />
      </main>,
    );
    const agentsSection = document.getElementById("agents");
    if (!agentsSection) throw new Error("Missing agents section");
    const atlasCard = within(agentsSection).getByText("Atlas").closest("article");
    expect(atlasCard?.getAttribute("data-state")).toBe("ready");
    expect(atlasCard?.textContent).toContain("Connected · ready");
    expect(atlasCard?.textContent).not.toContain("Waiting for Atlas to connect.");
    const emberCard = within(agentsSection).getByText("Ember").closest("article");
    expect(emberCard?.getAttribute("data-state")).toBe("unbound");
    expect(emberCard?.textContent).toContain("Waiting for Ember to connect.");
    expect(screen.getByText(/Atlas is connected\./)).toBeTruthy();
  } finally {
    cleanup();
    f.session.dispose();
  }
});
