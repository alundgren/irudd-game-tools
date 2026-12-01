import type { WorkshopClient } from "@irudd/workshop/client";
import type { SessionJob, SessionView, SessionWindowResult } from "@irudd/workshop/wire";

export interface TestWindow {
  readonly windowId: string;
  readonly opened: ReadonlyArray<string>;
  view(): SessionView;
  show(documentId: string | null): Promise<void>;
  handsOff(on: boolean): Promise<void>;
  close(): Promise<void>;
}

const blank: SessionView = {
  stamp: null,
  stage: null,
  selection: null,
  highlight: null,
  camera: null,
  tool: null,
  tab: null,
  pendingConfirm: null,
  pins: [],
};

export async function openWindow(
  person: WorkshopClient,
  documentId: string | null = null,
): Promise<TestWindow> {
  let view = blank;
  let windowId = "";
  const opened: string[] = [];
  const stampOf = async (id: string | null) =>
    id === null
      ? null
      : { documentId: id, revision: (await person.call("current", { documentId: id })).revision };
  const publish = async () => {
    await person.call("session.publish", { windowId, view });
  };
  const answer = async (job: SessionJob): Promise<SessionWindowResult> => {
    switch (job.kind) {
      case "read":
        return { kind: "read", view, snapshot: null };
      case "query":
        return { kind: "query", result: null };
      case "open":
        view = { ...view, stamp: await stampOf(job.documentId) };
        opened.push(job.documentId);
        return { kind: "open", view };
      case "act":
        return { kind: "act", status: "completed", result: null, requests: [] };
    }
  };
  person.onEvent((event) => {
    if (event.event !== "session-request" || event.job.kind === "cancel") return;
    const job = event.job;
    void answer(job).then((value) =>
      person.call("session.respond", {
        requestId: job.requestId,
        windowId: job.windowId,
        outcome: { ok: true, value },
      }),
    );
  });
  ({ windowId } = await person.call("session.serve", {}));
  const window: TestWindow = {
    windowId,
    opened,
    view: () => view,
    async show(id) {
      view = { ...view, stamp: await stampOf(id) };
      await publish();
    },
    async handsOff(on) {
      view = { ...view, handsOff: on };
      await publish();
    },
    async close() {
      await person.call("session.unserve", { windowId });
    },
  };
  if (documentId !== null) await window.show(documentId);
  return window;
}
