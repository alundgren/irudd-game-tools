import assert from "node:assert/strict";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { decodeWith, DocumentId } from "@irudd/document";
import { expect, test, vi } from "vite-plus/test";
import type {
  SessionEvent,
  SessionRequest,
  SessionResponse,
  SessionState,
} from "@irudd/workshop/wire";
import { ActionButton, TextField } from "../../src/renderer/ui/controls.js";
import { createWindowSession } from "../../src/renderer/window-session.js";
import { createWindowStore } from "../../src/renderer/window-state.js";

test("workshop acts preserve the origin of asynchronous field and button edits", async () => {
  const windowId = crypto.randomUUID();
  const id = decodeWith(DocumentId, "doc-test");
  if (!id.ok) throw new Error("The fixture needs a valid document ID.");
  const stamp = { documentId: id.value, revision: 1 };
  const actor = { kind: "agent", id: "atlas", name: "Atlas" } as const;
  const store = createWindowStore();
  store.set({
    documentId: stamp.documentId,
    inspect: {
      ...stamp,
      document: {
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
  );
  const humanCommit = vi.fn(async () => true);
  session.setPersonCommit(humanCommit);
  await session.connect();
  function deferred() {
    let resolve = () => {};
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const queued = { field: deferred(), button: deferred(), late: deferred() };
  const buttonStarted = vi.fn();
  const lateStarted = vi.fn();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const edit = (label: string) => ({ type: "edit", ops: [{ op: "document.label", label }] });
  const start = (steps: Extract<SessionRequest, { kind: "act" }>["act"]["steps"]) => {
    const job = {
      kind: "act",
      requestId: crypto.randomUUID(),
      actId: crypto.randomUUID(),
      windowId,
      actor,
      deadline: Date.now() + 3_000,
      act: { stamp, steps },
    } as const;
    request(job);
    return job;
  };

  try {
    render(
      <main>
        <TextField
          label="Character name"
          defaultValue="Mosswing"
          onValueChange={(value, details) => {
            void session.runEdit(async (commit) => {
              await queued.field.promise;
              await commit(edit(value), "Field rename");
            }, details);
          }}
        />
        <ActionButton
          onClick={(e) => {
            void session.runEdit(
              async (commit) => {
                buttonStarted();
                await queued.button.promise;
                await commit(edit("Button name"), "Button rename");
              },
              { event: e.nativeEvent },
            );
          }}
        >
          Rename from button
        </ActionButton>
        <ActionButton
          data-agent-confirm="Allow this rename?"
          onClick={(e) => {
            void session.runEdit((commit) => commit(edit("Confirmed name"), "Confirmed rename"), {
              event: e.nativeEvent,
            });
          }}
        >
          Rename after approval
        </ActionButton>
        <ActionButton
          onClick={(e) => {
            void session.runEdit(
              async (commit) => {
                lateStarted();
                await queued.late.promise;
                await commit(edit("Late name"), "Late rename");
              },
              { event: e.nativeEvent },
            );
          }}
        >
          Late rename
        </ActionButton>
      </main>,
    );
    const first = start([
      { ref: "Character name", action: "setValue", args: ["Field name"] },
      { ref: "Rename from button", action: "press" },
    ]);
    await act(async () => queued.field.resolve());
    await waitFor(() => expect(buttonStarted).toHaveBeenCalledOnce());
    expect(
      responses.some(
        (response) => "requestId" in response && response.requestId === first.requestId,
      ),
    ).toBe(false);
    expect(humanCommit).not.toHaveBeenCalled();
    queued.button.resolve();
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === first.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
      );
      expect(reply.outcome.value.status).toBe("completed");
      expect(reply.outcome.value.completedSteps).toBe(2);
      expect(reply.outcome.value.requests.map(({ command }) => command)).toEqual([
        edit("Field name"),
        edit("Button name"),
      ]);
    });
    await waitFor(() => expect(store.read().control).toBe("idle"));

    const confirmation = start([{ ref: "Rename after approval", action: "press" }]);
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === confirmation.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
      );
      expect(reply.outcome.value.status).toBe("waiting-for-person");
      expect(reply.outcome.value.confirmLabel).toBe("Allow this rename?");
      expect(reply.outcome.value.requests).toEqual([]);
    });
    session.decide(true);
    expect(
      responses.some((response) => "kind" in response && response.kind === "act-settled"),
    ).toBe(false);
    event({
      t: "event",
      event: "session",
      cursor: state.cursor,
      change: {
        kind: "state",
        state: {
          ...state,
          pendingConfirm: { id: confirmation.actId, actor, label: "Allow this rename?" },
        },
      },
    });
    session.decide(true);
    await waitFor(() => {
      const settled = responses.find(
        (response) =>
          "kind" in response &&
          response.kind === "act-settled" &&
          response.actId === confirmation.actId,
      );
      assert.ok(settled && "kind" in settled && settled.kind === "act-settled");
      expect(settled.decision).toBe("confirmed");
      expect(settled.completedSteps).toBe(1);
      expect(settled.requests?.map(({ command }) => command)).toEqual([edit("Confirmed name")]);
    });
    await waitFor(() => expect(store.read().control).toBe("idle"));

    const canceled = start([{ ref: "Late rename", action: "press" }]);
    await waitFor(() => expect(lateStarted).toHaveBeenCalledOnce());
    request({ kind: "cancel", requestId: canceled.requestId, windowId });
    await waitFor(() => expect(store.read().control).toBe("idle"));
    queued.late.resolve();
    await waitFor(() =>
      expect(warn).toHaveBeenCalledWith("Dropped a late workshop edit: Late rename"),
    );
    expect(humanCommit).not.toHaveBeenCalled();
  } finally {
    warn.mockRestore();
    session.dispose();
    cleanup();
  }
});
