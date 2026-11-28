import { useSyncExternalStore } from "react";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { decodeWith, DocumentId, isJsonObject, type Json, type Proposal } from "@irudd/document";
import {
  sessionCaptureLongEdge,
  type SessionRequest,
  type SessionResponse,
  type SessionState,
} from "@irudd/workshop/wire";
import { createWindowStore } from "../../src/renderer/window-state.js";
import { createCommandRegistry } from "../../src/renderer/commands.js";
import { createPanelRegistry } from "../../src/renderer/panel-registry.js";
import { createWindowSession } from "../../src/renderer/window-session.js";
import { DraftControls, RefinementComposer } from "../../src/renderer/panels/draft-controls.js";
import { RevisionHistory, Timeline } from "../../src/renderer/panels/timeline.js";
import { Artwork } from "../../src/renderer/panels/artwork.js";
import { SteeringChat } from "../../src/renderer/panels/steering-chat.js";
import { Agents } from "../../src/renderer/panels/agent-controls.js";
import { ExportSettings } from "../../src/renderer/panels/export-settings.js";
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
  const document = {
    format: "irudd.character",
    version: 1,
    id: id.value,
    label: "Marsh Runner",
    parts: [],
    assets: [],
    catalog: [],
    extensions: {},
    features: {},
    poses: [],
    requires: [],
  } as const;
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

  const press = async (ref: string, action = "press", args?: Json[]) => {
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
      completedSteps: 1,
      requests: [],
    });
    await waitFor(() => expect(store.read().control).toBe("idle"));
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
  const selectAgent = vi.fn();
  const host = {
    call: vi.fn(async (method: string) =>
      method === "review.inspect"
        ? {
            source: { revision: 3 },
            metrics: {
              geometry: { triangles: 128 },
              textures: { images: 0 },
              rig: { joints: 0, clips: 0 },
            },
            notes: [],
            images: [],
          }
        : { messages: [] },
    ),
  };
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
  const editor = {
    viewport: { setCameraPose },
    proposals: {
      previewDetails: async () => ({ hidden: [], protected: [] }),
      showError: (error: unknown) => {
        throw error;
      },
    },
    showDraftGhost,
    compareDraft,
    host,
    artwork: {
      subscribe: () => () => {},
      read: () => art,
      options: { host, current: () => ({ ...stamp, doc: document }), locks: () => new Set() },
      selectedAgent: () => "atlas",
      selectAgent,
    },
  };
  const api = { library: async () => [], onSteer: () => () => {} };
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
    selectAgent,
  };
}

test("the collaboration views expose look actions and reserve the person's controls", async () => {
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
    expect(first).not.toContain("Save brief");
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
      expect.arrayContaining(["Preview draft", "Compare side by side", "Show previous proposal"]),
    );
    for (const label of [
      "Keep as alternate",
      "Export refinement",
      "Import refinement",
      "Discard draft",
    ])
      expect(menu).not.toContain(label);
    await f.press("Preview draft");
    expect(f.showDraftGhost).toHaveBeenCalledWith(proposal.id, 2);
    await f.press("Draft options", "setOpen", [true]);
    await f.press("Compare side by side");
    expect(f.compareDraft).toHaveBeenCalledWith(proposal.id, 2);
    await f.press("Draft options", "setOpen", [true]);
    await f.press("Show previous proposal");
    expect(f.store.read().draftGhost?.version).toBe(1);
    await f.press("Draft options", "setOpen", [true]);
    await f.press("Show latest proposal");
    expect(f.store.read().draftGhost?.version).toBe(2);
    await f.press("Adjust draft");
    expect(f.store.read().refinement).toMatchObject({ id: proposal.id, version: proposal.version });
    expect(await f.labels()).not.toContain("Request refinement");
    await f.press("Agent to steer", "setValue", ["ember"]);
    expect(
      within(screen.getByRole("region", { name: "Steering messages" })).getByText(
        "Choose Ember's route",
      ),
    ).toBeTruthy();
    expect(await f.labels()).not.toContain("Steering message");
    await f.press("Compose artwork brief");
    await f.press("Prepare updated brief");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Direction").value).toBe(
      "Paint the crest teal",
    );
    expect(await f.labels()).not.toContain("Add editor view");
    await f.press("Kind of artwork", "setValue", ["turnaround"]);
    await f.press("Paired agent", "setValue", ["ember"]);
    expect(f.selectAgent).toHaveBeenCalledWith("ember");
    await f.press("Attachment role", "setValue", ["back"]);
    await f.press("Export preset", "setValue", ["game"]);
    expect(f.store.read().exportOptions.preset).toBe("game");
    await f.press("Inspect game export");
    await screen.findByText(/128 triangles/);
    await f.press("Open library");
    expect(f.store.read().libraryOpen).toBe(true);
    expect(f.commit).not.toHaveBeenCalled();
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
    expect(f.commit).toHaveBeenCalledWith({ type: "undo", target: 2 }, "Undo Shape crest");
  } finally {
    f.session.dispose();
  }
});
