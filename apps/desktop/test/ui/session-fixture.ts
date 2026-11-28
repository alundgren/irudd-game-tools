import { CharacterDocument } from "@irudd/document";
import { decodeWith, DocumentId } from "@irudd/document";
import { vi } from "vite-plus/test";
import {
  sessionCaptureLongEdge,
  type SessionEvent,
  type SessionRequest,
  type SessionResponse,
  type SessionState,
} from "@irudd/workshop/wire";
import { createWindowSession, type DocumentCommit } from "../../src/renderer/window-session.js";
import { createWindowStore } from "../../src/renderer/window-state.js";

export async function sessionFixture(document?: CharacterDocument) {
  const windowId = crypto.randomUUID();
  const id = decodeWith(DocumentId, "doc-test");
  if (!id.ok) throw new Error("The fixture needs a valid document ID.");
  const stamp = { documentId: document?.id ?? id.value, revision: 1 };
  const actor = { kind: "agent", id: "atlas", name: "Atlas" } as const;
  const store = createWindowStore();
  store.set({
    document,
    documentId: stamp.documentId,
    inspect: {
      ...stamp,
      document: document ?? {
        format: "irudd.character",
        version: 1,
        id: stamp.documentId,
        label: "Mosswing",
        parts: [],
        assets: [],
        catalog: [],
        extensions: {},
        features: {},
        poses: [],
        requires: [],
      },
      documentDigest: null,
      journal: null,
      proposals: [],
      history: [],
      access: { mode: "writable", diagnostics: [] },
      policy: { agentDirectEdit: false },
    },
  });
  const state: SessionState = {
    windowId,
    stamp,
    stage: "refine",
    selection: null,
    camera: null,
    tool: null,
    tab: "part",
    control: "idle",
    pendingConfirm: null,
    preview: null,
    pins: [],
    highlight: null,
    activity: [],
    participants: [],
    cursor: "00000000000000000000000000000000:1",
    driver: null,
    controlSince: null,
    quietUntil: null,
  };
  let request: (job: SessionRequest) => void = () => {};
  let event: (update: SessionEvent) => void = () => {};
  const responses: SessionResponse[] = [];
  const personEvents = new WeakSet<Event>();
  const session = createWindowSession(
    {
      sessionReady: async () => state,
      sessionPublish: async () => state,
      sessionRespond: async (response) => {
        responses.push(response);
        return true;
      },
      onSessionRequest: (handler) => {
        request = handler;
        return () => {};
      },
      onSessionEvent: (handler) => {
        event = handler;
        return () => {};
      },
    },
    store,
    (event) => personEvents.has(event),
  );
  const humanCommit = vi.fn<DocumentCommit>(async () => true);
  session.setPersonCommit(humanCommit);
  await session.connect();
  const start = (
    steps: Extract<SessionRequest, { kind: "act" }>["act"]["steps"],
    budget = 8000,
  ) => {
    const job = {
      kind: "act",
      requestId: crypto.randomUUID(),
      actId: crypto.randomUUID(),
      windowId,
      actor,
      deadline: Date.now() + budget,
      captureLongEdge: sessionCaptureLongEdge,
      act: { stamp, steps },
    } as const;
    request(job);
    return job;
  };

  const personEvent = (event: string | Event) => {
    const input = typeof event === "string" ? new Event(event, { bubbles: true }) : event;
    personEvents.add(input);
    return input;
  };
  const confirm = (actId: string, label: string) =>
    event({
      t: "event",
      event: "session",
      cursor: state.cursor,
      change: { kind: "state", state: { ...state, pendingConfirm: { id: actId, actor, label } } },
    });
  return {
    session,
    store,
    start,
    responses,
    humanCommit,
    personEvent,
    confirm,
    request,
    windowId,
    actor,
  };
}
