import { decodeWith, isJsonArray, isJsonObject, PartId } from "@irudd/document";
import assert from "node:assert/strict";
import { useState, useSyncExternalStore } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { sessionCaptureLongEdge } from "@irudd/workshop/wire";
import { bridge as desktopBridge } from "../../src/renderer/bridge.js";
import { ActionButton, ChoiceField, TextField } from "../../src/renderer/ui/controls.js";
import { ColorField, NumberField } from "../../src/renderer/panels/core-fields.js";
import { Inspector } from "../../src/renderer/inspector.js";
import { WorkshopPanelContext } from "../../src/renderer/workshop-context.js";
import { NameEdit } from "../../src/renderer/name-edit.js";
import {
  createCommandRegistry,
  runCommand,
  type WindowCommand,
} from "../../src/renderer/commands.js";
import { collaborationCommands } from "../../src/renderer/panels/collaboration-commands.js";
import { personHistory } from "../../src/renderer/panels/person-history.js";
import { createPanelRegistry } from "../../src/renderer/panel-registry.js";
import { captureViewportFrame } from "../../src/renderer/viewport-capture.js";
import { viewportPrimitive } from "../../src/renderer/viewport-primitive.js";
import { createParts } from "@ui-sdk/react/primitive";
import { sessionFixture } from "./session-fixture.js";

test("only the person can turn on Hands off, which publishes it and refuses agent changes", async () => {
  const { session, store, start, responses, personEvent, request, windowId, actor } =
    await sessionFixture();
  const pressed = vi.fn();
  const published: unknown[] = [];
  try {
    render(<ActionButton onClick={pressed}>Shuffle body</ActionButton>);
    session.setHandsOff(true, new Event("click"));
    expect(store.read().handsOff).toBe(false);
    session.setHandsOff(true, personEvent("click"));
    expect(store.read().handsOff).toBe(true);
    const read = {
      kind: "read",
      windowId,
      requestId: crypto.randomUUID(),
      actor,
      deadline: Date.now() + 8000,
      captureLongEdge: sessionCaptureLongEdge,
      capture: false,
    } as const;
    request(read);
    await waitFor(() => {
      const reply = responses.find(
        (item) => "requestId" in item && item.requestId === read.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "read",
      );
      published.push(reply.outcome.value.view.handsOff);
    });
    expect(published).toEqual([true]);
    const job = start([{ ref: "Shuffle body", action: "press" }]);
    await waitFor(() =>
      expect(responses).toContainEqual(
        expect.objectContaining({
          requestId: job.requestId,
          outcome: { ok: false, message: "The person turned on Hands off." },
        }),
      ),
    );
    expect(pressed).not.toHaveBeenCalled();
    session.setHandsOff(false, new Event("click"));
    expect(store.read().handsOff).toBe(true);
    session.setHandsOff(false, personEvent("click"));
    expect(store.read().handsOff).toBe(false);
  } finally {
    session.dispose();
    cleanup();
  }
});

test("an open job opens the character through the window and replies with the new view", async () => {
  const { session, store, responses, request, windowId, actor } = await sessionFixture();
  const job = {
    kind: "open",
    windowId,
    requestId: crypto.randomUUID(),
    actor,
    deadline: Date.now() + 8000,
    documentId: "doc-other",
  } as const;
  const reply = () =>
    responses.find((item) => "requestId" in item && item.requestId === job.requestId);
  try {
    request(job);
    await waitFor(() =>
      expect(reply()).toMatchObject({
        outcome: { ok: false, message: "The workshop cannot open characters yet." },
      }),
    );
    responses.length = 0;
    const opener = vi.fn(async (documentId: string) => {
      const inspect = store.read().inspect;
      assert.ok(inspect);
      store.set({ documentId, inspect: { ...inspect, documentId } });
    });
    session.setOpener(opener);
    request(job);
    await waitFor(() => {
      const opened = reply();
      assert.ok(
        opened && "outcome" in opened && opened.outcome.ok && opened.outcome.value.kind === "open",
        JSON.stringify(responses),
      );
      expect(opened.outcome.value.view.stamp?.documentId).toBe("doc-other");
    });
    expect(opener).toHaveBeenCalledWith("doc-other", expect.any(AbortSignal));
  } finally {
    session.dispose();
  }
});

test("the trusted Ctrl+Z command commits the person's undo while an agent step is in flight", async () => {
  const { session, store, start, responses, personEvent, humanCommit } = await sessionFixture();
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = vi.fn();
  const person = { id: "you", kind: "human" } as const;
  const undo = personHistory({
    commit: async (command, label, _base, event) =>
      Boolean(await session.runEdit((commit) => commit(command, label), { event })),
    say: vi.fn(),
  });
  const history = [
    {
      revision: 1,
      kind: "edit",
      actor: person,
      author: person,
      summary: "Your edit",
      undone: false,
      digest: "",
      requestId: "prior",
      changeCount: 1,
    },
  ] as const;
  const inspect = store.read().inspect;
  assert.ok(inspect);
  store.set({ inspect: { ...inspect, history } });
  const applyUndo = (event?: Event) => undo(false, store.read().inspect?.history, event);
  const command = collaborationCommands.find(({ id }) => id === "undo");
  assert.ok(command);
  try {
    render(
      <ActionButton
        onClick={(event) => {
          void session.runEdit(
            async () => {
              started();
              await held;
            },
            { event: event.nativeEvent },
            false,
          );
        }}
      >
        Slow view action
      </ActionButton>,
    );
    const job = start([{ ref: "Slow view action", action: "press" }]);
    await waitFor(() => expect(started).toHaveBeenCalledOnce());
    expect(
      responses.some((reply) => "requestId" in reply && reply.requestId === job.requestId),
    ).toBe(false);
    const key = personEvent("keydown");
    await runCommand(
      { ...command, run: ({ event }) => applyUndo(event) },
      {
        state: { ...store.read(), document: store.read().inspect?.document ?? undefined },
        store,
        editor: null,
      },
      session,
      { event: key },
    );
    expect(humanCommit).toHaveBeenCalledWith(
      { type: "undo", target: 1 },
      "Undo Your edit",
      expect.anything(),
      expect.anything(),
    );
  } finally {
    release();
    cleanup();
    session.dispose();
  }
});

test("capture reads report a scene fallback and stop on cancellation", async () => {
  const { session, store, request, responses, windowId, actor } = await sessionFixture();
  const read = (capture: true | "scene" = true) => {
    const job = {
      kind: "read",
      requestId: crypto.randomUUID(),
      windowId,
      actor,
      capture,
      deadline: Date.now() + 8_000,
      captureLongEdge: sessionCaptureLongEdge,
    } as const;
    request(job);
    return job;
  };
  const compose = vi.fn(async () => null);
  const scene = vi.fn(async () => new Uint8Array([1, 2, 3]));
  try {
    store.set({
      banner: { kind: "error", message: "Move cancelled.", details: ["The revision changed."] },
    });
    read();
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        outcome: {
          ok: true,
          value: {
            imageError: "No viewport: Start stage",
            view: { error: "Move cancelled.\nThe revision changed." },
          },
        },
      }),
    );
    store.set({ stage: "export", checkFileOpen: true, banner: null });
    read();
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        outcome: { ok: true, value: { imageError: "No character viewport: file check open" } },
      }),
    );
    store.set({ stage: "refine", checkFileOpen: false });
    session.setCapture((_cap, signal, _id, sceneOnly) =>
      captureViewportFrame(signal, scene, compose, () => false, sceneOnly),
    );
    read();
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        outcome: {
          ok: true,
          value: {
            imagePng: "AQID",
            imageDetails: { overlays: "scene-only", reason: "window not composited" },
          },
        },
      }),
    );
    read("scene");
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        outcome: { ok: true, value: { imageDetails: { reason: "scene requested" } } },
      }),
    );
    expect(compose).toHaveBeenCalledTimes(1);
    const retry = vi.fn(async (): Promise<Uint8Array | "resize"> => new Uint8Array([4, 5, 6]));
    retry.mockResolvedValueOnce("resize");
    session.setCapture((_cap, signal) => captureViewportFrame(signal, scene, retry, () => false));
    read();
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        outcome: { ok: true, value: { imagePng: "BAUG", imageDetails: { overlays: "included" } } },
      }),
    );
    expect(retry).toHaveBeenCalledTimes(2);
    let complete = () => {};
    const waiting = () =>
      new Promise<null>((resolve) => {
        complete = () => resolve(null);
      });
    session.setCapture((_cap, signal) => captureViewportFrame(signal, scene, waiting, () => false));
    const job = read();
    request({ kind: "cancel", windowId, requestId: job.requestId });
    complete();
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        requestId: job.requestId,
        outcome: { ok: false, message: "The host canceled the workshop action." },
      }),
    );
    expect(scene).toHaveBeenCalledTimes(2);
  } finally {
    session.dispose();
  }
});

test("workshop acts preserve the origin of asynchronous field and button edits", async () => {
  const { session, start, responses, humanCommit, personEvent, confirm } = await sessionFixture();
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
        { ...edit("Field name"), summary: "Field rename" },
        { ...edit("Button name"), summary: "Button rename" },
      ]);
    });
    await waitFor(() => expect(session.isAgentExecuting()).toBe(false));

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
    session.decide(true, personEvent("click"));
    expect(
      responses.some((response) => "kind" in response && response.kind === "act-settled"),
    ).toBe(false);
    confirm(confirmation.actId, "Allow this rename?");
    session.decide(true, new Event("click"));
    expect(
      responses.some((response) => "kind" in response && response.kind === "act-settled"),
    ).toBe(false);
    await expect(
      session.runEdit((commit) => commit(edit("Ambiguous"), "Ambiguous")),
    ).rejects.toThrow("trusted person event");
    await expect(
      session.runEdit((commit) => commit(edit("Programmatic"), "Programmatic"), {
        source: "programmatic",
      }),
    ).rejects.toThrow("trusted person event");
    await session.runEdit((commit) => commit(edit("Human name"), "Human rename"), {
      event: personEvent("click"),
    });
    expect(humanCommit).toHaveBeenCalledOnce();
    humanCommit.mockClear();
    session.decide(true, personEvent("click"));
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
      expect(settled.requests?.map(({ command }) => command)).toEqual([
        { ...edit("Confirmed name"), summary: "Confirmed rename" },
      ]);
    });
    await waitFor(() => expect(session.isAgentExecuting()).toBe(false));

    const canceled = start([{ ref: "Late rename", action: "press" }]);
    await waitFor(() => expect(lateStarted).toHaveBeenCalledOnce());
    const second = start([{ ref: "Rename from button", action: "press" }]);
    await waitFor(() => {
      const reply = responses.find(
        (item) => "requestId" in item && item.requestId === second.requestId,
      );
      assert.ok(reply && "outcome" in reply && !reply.outcome.ok);
      expect(reply.outcome.message).toContain("Another workshop action");
    });
    expect(session.isAgentExecuting()).toBe(true);
    session.setHandsOff(true, personEvent("click"));
    await waitFor(() => {
      const reply = responses.find(
        (item) => "requestId" in item && item.requestId === canceled.requestId,
      );
      assert.ok(reply && "outcome" in reply && !reply.outcome.ok);
      expect(reply.outcome.message).toContain("The person turned on Hands off.");
    });
    expect(session.isAgentExecuting()).toBe(false);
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

test("an accepted confirmation reply survives the request deadline and SDK timeout", async () => {
  vi.useFakeTimers();
  const { session, start, responses, personEvent, confirm } = await sessionFixture();
  const picked = vi.fn();
  try {
    render(
      <ActionButton data-agent-confirm="Proceed?" onClick={picked}>
        Review action
      </ActionButton>,
    );
    const job = start([{ ref: "Review action", action: "press" }]);
    await vi.advanceTimersByTimeAsync(2_000);
    const reply = responses.find((item) => "requestId" in item && item.requestId === job.requestId);
    assert.ok(
      reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
    );
    expect(reply.outcome.value.status).toBe("waiting-for-person");
    confirm(job.actId, "Proceed?");
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(responses.some((item) => "kind" in item && item.kind === "act-settled")).toBe(false);
    expect(picked).not.toHaveBeenCalled();
    session.decide(true, personEvent("click"));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(picked).toHaveBeenCalledOnce();
    const settled = responses.find((item) => "kind" in item && item.kind === "act-settled");
    assert.ok(
      settled && "kind" in settled && settled.kind === "act-settled",
      JSON.stringify(responses),
    );
    expect(settled.decision).toBe("confirmed");
  } finally {
    session.dispose();
    cleanup();
    vi.useRealTimers();
  }
});

test("an approved confirmation does not let a synthetic edit impersonate the person", async () => {
  vi.useFakeTimers();
  const { session, start, responses, personEvent, confirm, humanCommit } = await sessionFixture();
  const attempted = vi.fn();
  try {
    render(
      <ActionButton
        data-agent-confirm="Proceed?"
        onClick={() => {
          attempted();
          void session.runEdit((commit) => commit({ type: "edit", ops: [] }, "Synthetic edit"), {
            event: new Event("click"),
          });
          void session.runEdit((commit) => commit({ type: "edit", ops: [] }, "Trusted edit"), {
            event: personEvent("click"),
          });
        }}
      >
        Review panel edit
      </ActionButton>,
    );
    const job = start([{ ref: "Review panel edit", action: "press" }]);
    await vi.advanceTimersByTimeAsync(200);
    expect(responses.some((item) => "requestId" in item && item.requestId === job.requestId)).toBe(
      true,
    );
    confirm(job.actId, "Proceed?");
    session.decide(true, personEvent("click"));
    await vi.advanceTimersByTimeAsync(200);
    expect(attempted).toHaveBeenCalledOnce();
    expect(humanCommit).toHaveBeenCalledOnce();
    expect(humanCommit).toHaveBeenCalledWith(
      { type: "edit", ops: [] },
      "Trusted edit",
      expect.anything(),
      expect.anything(),
    );
    expect(
      responses.some(
        (item) => "kind" in item && item.kind === "act-settled" && item.decision === "confirmed",
      ),
    ).toBe(true);
  } finally {
    session.dispose();
    cleanup();
    vi.useRealTimers();
  }
});

test("Hands off refuses viewport actions and steps", async () => {
  const { session, start, responses, personEvent } = await sessionFixture();
  try {
    render(<div aria-label="Viewport" role="application" />);
    session.setHandsOff(true, personEvent("click"));
    const action = vi.fn(() => "Moved");
    await expect(session.runViewportAction(action)).rejects.toThrow("No agent step is running.");
    const job = start([{ ref: "Viewport", action: "focus" }]);
    await waitFor(() =>
      expect(responses).toContainEqual(
        expect.objectContaining({
          requestId: job.requestId,
          outcome: { ok: false, message: "The person turned on Hands off." },
        }),
      ),
    );
    expect(action).not.toHaveBeenCalled();
  } finally {
    session.dispose();
    cleanup();
  }
});

test("the act waits for the viewport work before reporting step progress", async () => {
  const { session, start, responses } = await sessionFixture();
  let finish = (label: string) => {
    void label;
  };
  const motion = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const entered = vi.fn();
  try {
    render(
      <ActionButton
        onClick={() => {
          void session.runViewportAction(() => {
            entered();
            return motion;
          });
        }}
      >
        Turn camera
      </ActionButton>,
    );
    const job = start([{ ref: "Turn camera", action: "press" }]);
    await waitFor(() => expect(entered).toHaveBeenCalledOnce());
    expect(responses.some((item) => "kind" in item && item.kind === "act-progress")).toBe(false);
    finish("Turned camera to Side");
    await waitFor(() => {
      const progress = responses.find((item) => "kind" in item && item.kind === "act-progress");
      assert.ok(progress && "kind" in progress && progress.kind === "act-progress");
      expect(progress.actId).toBe(job.actId);
      expect(progress.activity?.label).toBe("Turned camera to Side");
    });
  } finally {
    session.dispose();
    cleanup();
  }
});

test("a pin step returns its viewport result text", async () => {
  const { Root: Viewport } = createParts(viewportPrimitive, { root: "div" });
  const { session, start, responses } = await sessionFixture();
  try {
    render(
      <Viewport
        aria-label="Viewport"
        available
        perform={() => session.runViewportAction(() => "Pinned a note on Left upper arm")}
      />,
    );
    const job = start([{ ref: "Viewport", action: "pin", args: ["p-arm", [0, 0, 0], "Gap"] }]);
    await waitFor(() => {
      const reply = responses.find(
        (entry) => "requestId" in entry && entry.requestId === job.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
      );
      expect(reply.outcome.value.result).toMatchObject({
        steps: [{ result: "Pinned a note on Left upper arm" }],
      });
    });
  } finally {
    session.dispose();
    cleanup();
  }
});

test("Hands off settles the viewport callback without an unhandled rejection", async () => {
  const { session, start, personEvent } = await sessionFixture();
  let pending: Promise<void> | undefined;
  try {
    render(
      <ActionButton
        onClick={() => {
          pending = session.runViewportAction(
            ({ signal }) =>
              new Promise<string>((_resolve, reject) => {
                signal.addEventListener("abort", () => reject(signal.reason), { once: true });
              }),
          );
        }}
      >
        Orbit
      </ActionButton>,
    );
    start([{ ref: "Orbit", action: "press" }]);
    await waitFor(() => expect(pending).toBeInstanceOf(Promise));
    session.setHandsOff(true, personEvent("click"));
    await pending;
  } finally {
    session.dispose();
    cleanup();
  }
});

test("an agent rename becomes an act request and never becomes editable person text", async () => {
  const { session, store, start, responses, humanCommit, personEvent } = await sessionFixture();
  try {
    render(
      <main>
        <NameEdit
          label="Mosswing"
          partId={undefined}
          disabled={false}
          session={session}
          store={store}
        />
      </main>,
    );
    const job = start([{ ref: "Character name", action: "setValue", args: ["Marsh Strider"] }]);
    await waitFor(
      () => {
        const reply = responses.find(
          (item) => "requestId" in item && item.requestId === job.requestId,
        );
        assert.ok(
          reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
          JSON.stringify(responses),
        );
        expect(reply.outcome.value.requests.map(({ command }) => command)).toEqual([
          {
            type: "edit",
            summary: "Rename character",
            ops: [{ op: "document.label", label: "Marsh Strider" }],
          },
        ]);
      },
      { timeout: 5_000 },
    );
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "Character name" });
    const apply = screen.getByRole<HTMLButtonElement>("button", { name: "Apply name" });
    await waitFor(() => expect(input.value).toBe("Mosswing"));
    expect(apply.disabled).toBe(true);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        input,
        "My own name",
      );
      input.dispatchEvent(personEvent("input"));
    });
    expect(input.value).toBe("My own name");
    expect(apply.disabled).toBe(false);
    expect(humanCommit).not.toHaveBeenCalled();
  } finally {
    session.dispose();
    cleanup();
  }
});

test.each(["visible", "hidden"])("two agent steps settle promptly in a %s window", async (mode) => {
  const { session, store, start, responses, humanCommit } = await sessionFixture();
  let frameId = 0;
  const frame =
    mode === "hidden"
      ? vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(() => ++frameId)
      : undefined;
  const visibility = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const pressed = vi.fn();
  try {
    render(
      <>
        <NameEdit
          label="Mosswing"
          partId={undefined}
          disabled={false}
          session={session}
          store={store}
        />
        <ActionButton onClick={pressed}>Inspect next</ActionButton>
      </>,
    );
    const started = performance.now();
    const job = start([
      { ref: "Character name", action: "setValue", args: ["Nightwing"] },
      { ref: "Inspect next", action: "press" },
    ]);
    await waitFor(
      () => {
        const response = responses.find(
          (item) => "requestId" in item && item.requestId === job.requestId,
        );
        assert.ok(
          response &&
            "outcome" in response &&
            response.outcome.ok &&
            response.outcome.value.kind === "act",
          JSON.stringify({ responses, frameId, pressed: pressed.mock.calls.length }),
        );
        expect(response.outcome.value.completedSteps).toBe(2);
        const { result } = response.outcome.value;
        assert.ok(isJsonObject(result) && isJsonObject(result["values"]));
        expect(Object.values(result["values"])).toContain("Nightwing");
        expect(response.outcome.value.requests.map(({ command }) => command)).toEqual([
          {
            type: "edit",
            summary: "Rename character",
            ops: [{ op: "document.label", label: "Nightwing" }],
          },
        ]);
      },
      { timeout: 500 },
    );
    expect(performance.now() - started).toBeLessThan(500);
    expect(pressed).toHaveBeenCalledOnce();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Character name" }).value).toBe(
      "Mosswing",
    );
    expect(humanCommit).not.toHaveBeenCalled();
  } finally {
    visibility.mockRestore();
    frame?.mockRestore();
    session.dispose();
    cleanup();
  }
});

test("registration replies to a buffered job for another window", async () => {
  const { session, request, responses } = await sessionFixture();
  try {
    const connecting = session.connect();
    const job = {
      kind: "read",
      windowId: crypto.randomUUID(),
      requestId: crypto.randomUUID(),
      actor: { kind: "agent", id: "atlas" },
      deadline: Date.now() + 45_000,
      captureLongEdge: sessionCaptureLongEdge,
      capture: false,
    } as const;
    request(job);
    await connecting;
    expect(responses).toContainEqual({
      windowId: job.windowId,
      requestId: job.requestId,
      outcome: { ok: false, message: "The workshop window changed before this request could run." },
    });
  } finally {
    session.dispose();
  }
});

test("registries preserve the first ID and reject a fourth deck move or a second primary", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const commands = createCommandRegistry();
  const panels = createPanelRegistry();
  const move = (id: string, primary = false): WindowCommand => ({
    id,
    label: id,
    category: "Shape",
    description: "Perform a test edit.",
    home: "Draft",
    exposure: "look",
    tier: 1,
    stage: "draft",
    deck: { order: 1, primary },
    run: () => {},
  });
  const component = () => null;
  try {
    const cleanMoves = commands.register([move("one", true), move("two"), move("three")]);
    const cleanPanel = panels.register([{ id: "foot", slot: "tool", component }]);
    const cleanRejected = commands.register([move("one"), move("four")]);
    const cleanDuplicate = panels.register([{ id: "foot", slot: "outliner", component }]);
    cleanRejected();
    cleanDuplicate();
    expect(commands.read().map(({ id }) => id)).toEqual(["one", "two", "three"]);
    expect(panels.read()).toEqual([{ id: "foot", slot: "tool", component }]);
    cleanMoves();
    commands.register([move("one", true), move("second-primary", true)]);
    expect(commands.read().map(({ id }) => id)).toEqual(["one"]);
    cleanPanel();
    expect(panels.read()).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(4);
  } finally {
    warn.mockRestore();
  }
});

test("an agent's undo button becomes an act request like any edit", async () => {
  const { session, start, responses, humanCommit } = await sessionFixture();
  const decisions = [{ type: "undo", target: 2 }] as const;
  try {
    render(
      <main>
        {decisions.map((command) => (
          <ActionButton
            key={command.type}
            onClick={(e) => {
              void session.runEdit((commit) => commit({ ...command }, command.type), {
                event: e.nativeEvent,
              });
            }}
          >
            {`Run ${command.type}`}
          </ActionButton>
        ))}
      </main>,
    );
    const job = start(decisions.map(({ type }) => ({ ref: `Run ${type}`, action: "press" })));
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === job.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
        JSON.stringify(reply),
      );
      expect(reply.outcome.value.status).toBe("completed");
      expect(reply.outcome.value.requests.map(({ command }) => command)).toEqual(
        decisions.map((command) => ({ ...command })),
      );
    });
    expect(humanCommit).not.toHaveBeenCalled();
  } finally {
    cleanup();
    session.dispose();
  }
});

test("a failed agent step keeps the inspector tab and open section in place", async () => {
  const { session, store, start, responses } = await sessionFixture();
  store.set({
    stage: "refine",
    tab: "wear",
    inspectorFold: { area: "refine:wear", request: null, id: "wear-styling" },
  });
  const panels = createPanelRegistry();
  panels.register([
    {
      id: "part-main",
      tab: "part",
      title: "Part details",
      tier: 3,
      component: () => <ActionButton>Part action</ActionButton>,
    },
    {
      id: "wear-styling",
      tab: "wear",
      title: "Styling",
      tier: 3,
      component: () => (
        <ChoiceField label="Clothing" items={["Tunic", "Vest"]} value="Tunic" onChange={() => {}} />
      ),
    },
    {
      id: "wear-tailor",
      tab: "wear",
      title: "Tailor",
      tier: 3,
      component: () => <ActionButton>Add piece</ActionButton>,
    },
  ]);
  const commands = createCommandRegistry();
  const unused = () => {
    throw new Error("Unused API in inspector test.");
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
  function Harness() {
    const state = useSyncExternalStore(store.subscribe, store.read);
    return (
      <WorkshopPanelContext.Provider
        value={{
          api,
          editor: null,
          state,
          store,
          session,
          panels,
          registry: commands,
        }}
      >
        <Inspector
          state={state}
          store={store}
          session={session}
          panels={panels.read()}
          hidden={false}
        />
      </WorkshopPanelContext.Provider>
    );
  }
  try {
    render(<Harness />);
    expect(screen.getByRole("combobox", { name: "Clothing" })).toBeTruthy();
    const job = start([{ ref: "Clothing", action: "setValue", args: ["No such outfit"] }]);
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === job.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
      );
      expect(isJsonObject(reply.outcome.value.result) && reply.outcome.value.result["ok"]).toBe(
        false,
      );
    });
    expect(store.read().stage).toBe("refine");
    expect(store.read().tab).toBe("wear");
    expect(store.read().inspectorFold?.id).toBe("wear-styling");
    expect(screen.getByRole("combobox", { name: "Clothing" })).toBeTruthy();
  } finally {
    cleanup();
    session.dispose();
  }
});

test("step-snapped numeric edits succeed and let later steps run while out-of-range values fail", async () => {
  const { session, start, responses } = await sessionFixture();
  const committed: number[] = [];
  const nextPressed = vi.fn();
  function Harness() {
    const [sleeve, setSleeve] = useState(0.5);
    return (
      <main>
        <NumberField
          label="Sleeve end"
          value={sleeve}
          min={0.05}
          max={1.97}
          step={(1.97 - 0.05) / 100}
          onValueChange={(next, source) => {
            if (next === null) return;
            setSleeve(next);
            void session.runEdit((commit) => {
              committed.push(next);
              return commit(
                { type: "edit", ops: [{ op: "document.label", label: String(next) }] },
                "Change sleeve",
              );
            }, source);
          }}
        />
        <ActionButton onClick={nextPressed}>Apply finish</ActionButton>
      </main>
    );
  }
  try {
    render(<Harness />);
    const job = start([
      { ref: "Sleeve end", action: "setValue", args: [1.6] },
      { ref: "Apply finish", action: "press" },
    ]);
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === job.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
        JSON.stringify(reply),
      );
      expect(reply.outcome.value.completedSteps).toBe(2);
      expect(isJsonObject(reply.outcome.value.result) && reply.outcome.value.result["ok"]).toBe(
        true,
      );
      expect(reply.outcome.value.requests).toHaveLength(1);
    });
    expect(committed).toEqual([1.6052]);
    expect(nextPressed).toHaveBeenCalledOnce();

    const invalid = start([{ ref: "Sleeve end", action: "setValue", args: [5] }]);
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === invalid.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
      );
      expect(isJsonObject(reply.outcome.value.result) && reply.outcome.value.result["ok"]).toBe(
        false,
      );
    });
  } finally {
    cleanup();
    session.dispose();
  }
});

test("exact labels beat substring collisions from timeline chips and sibling fields", async () => {
  const { session, start, responses } = await sessionFixture();
  const added = vi.fn();
  const soleChanged = vi.fn();
  function Harness() {
    const [sole, setSole] = useState("#2c2a28");
    const [thick, setThick] = useState(15);
    return (
      <main>
        <ActionButton onClick={added}>Add piece</ActionButton>
        <ActionButton aria-label="Show edit 5 for Add piece" onClick={() => {}} />
        <ActionButton
          data-session-activity-actor="agent-1"
          data-agent-hidden
          aria-label="Claude Code edited: Add piece"
          onClick={() => {}}
        />
        <ColorField
          label="Sole"
          value={sole}
          onChange={(next) => {
            setSole(next);
            soleChanged(next);
          }}
        />
        <NumberField
          label="Sole, mm"
          value={thick}
          min={4}
          max={40}
          step={1}
          onValueChange={(next) => {
            if (next !== null) setThick(next);
          }}
        />
      </main>
    );
  }
  try {
    render(<Harness />);
    const job = start([
      { ref: "Add piece", action: "press" },
      { ref: "Sole", action: "setValue", args: ["#112233"] },
    ]);
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === job.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
        JSON.stringify(reply),
      );
      expect(reply.outcome.value.completedSteps).toBe(2);
      expect(isJsonObject(reply.outcome.value.result) && reply.outcome.value.result["ok"]).toBe(
        true,
      );
    });
    expect(added).toHaveBeenCalledOnce();
    expect(soleChanged).toHaveBeenCalledWith("#112233");
  } finally {
    cleanup();
    session.dispose();
  }
});

test("act results omit controls that left the page during the act", async () => {
  const { session, start, responses } = await sessionFixture();
  function Harness() {
    const [showOld, setShowOld] = useState(true);
    const [oldName, setOldName] = useState("Initial");
    const [keptName, setKeptName] = useState("Still here");
    return (
      <main>
        {showOld && (
          <TextField label="Temporary field" value={oldName} onValueChange={setOldName} />
        )}
        <TextField label="Kept field" value={keptName} onValueChange={setKeptName} />
        <ActionButton onClick={() => setShowOld(false)}>Switch panel</ActionButton>
      </main>
    );
  }
  try {
    render(<Harness />);
    const job = start([
      { ref: "Temporary field", action: "setValue", args: ["Gone soon"] },
      { ref: "Switch panel", action: "press" },
    ]);
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === job.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
        JSON.stringify(reply),
      );
      const result = reply.outcome.value.result;
      assert.ok(isJsonObject(result) && isJsonObject(result["values"]));
      expect(Object.keys(result["values"]).some((key) => key.includes("Temporary field"))).toBe(
        false,
      );
      expect(Object.keys(result["values"]).some((key) => key.includes("Kept field"))).toBe(true);
    });
  } finally {
    cleanup();
    session.dispose();
  }
});

test("long option lists reveal their options through query and setQuery", async () => {
  const { session, start, request, responses, windowId, actor } = await sessionFixture();
  const items = Array.from({ length: 45 }, (_, index) =>
    index === 23 ? "Blue vest" : `Style ${index + 1}`,
  );
  function Harness() {
    const [value, setValue] = useState(items[0] ?? "Style 1");
    return <ChoiceField label="Clothing" items={items} value={value} onChange={setValue} />;
  }
  try {
    render(<Harness />);
    const textQuery = {
      kind: "query",
      windowId,
      requestId: crypto.randomUUID(),
      actor,
      deadline: Date.now() + 8_000,
      query: { query: { text: "Clothing" } },
    } as const;
    request(textQuery);
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === textQuery.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "query",
      );
      const found = reply.outcome.value.result;
      assert.ok(isJsonArray(found) && isJsonObject(found[0]) && isJsonArray(found[0]["items"]));
      expect(found[0]["items"]).toHaveLength(45);
      expect(found[0]["items"]).toContainEqual({ value: "Blue vest", label: "Blue vest" });
    });

    const filteredQuery = {
      kind: "query",
      windowId,
      requestId: crypto.randomUUID(),
      actor,
      deadline: Date.now() + 8_000,
      query: { query: { within: "Clothing", text: "vest" } },
    } as const;
    request(filteredQuery);
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === filteredQuery.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "query",
      );
      const found = reply.outcome.value.result;
      assert.ok(isJsonArray(found) && isJsonObject(found[0]) && isJsonArray(found[0]["items"]));
      expect(found[0]["items"]).toEqual([{ value: "Blue vest", label: "Blue vest" }]);
    });

    const searchAct = start([{ ref: "Clothing", action: "setQuery", args: ["vest"] }]);
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === searchAct.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
      );
      const result = reply.outcome.value.result;
      assert.ok(isJsonObject(result) && isJsonArray(result["steps"]));
      const firstStep = result["steps"][0];
      assert.ok(isJsonObject(firstStep) && isJsonObject(firstStep["result"]));
      expect(firstStep["result"]["items"]).toEqual([{ value: "Blue vest", label: "Blue vest" }]);
    });
  } finally {
    cleanup();
    session.dispose();
  }
});

test("protected parts refuse direct and cascading agent edits", async () => {
  const { session, store, start, responses } = await sessionFixture();
  const inspect = store.read().inspect;
  assert.ok(inspect?.document);
  const rootId = decodeWith(PartId, "p-root");
  const childId = decodeWith(PartId, "p-protected-child");
  assert.ok(rootId.ok && childId.ok);
  const root = {
    id: rootId.value,
    label: "Body",
    parent: null,
    shape: "ellipsoid" as const,
    position: [0, 0, 0] as const,
    rotation: [0, 0, 0, 1] as const,
    size: [1, 1, 1] as const,
    color: "#808080",
    sculpt: [] as const,
    features: {},
  };
  const child = {
    ...root,
    id: childId.value,
    label: "Left wing",
    parent: root.id,
  };
  store.set({
    document: { ...inspect.document, parts: [root, child] },
  });
  session.setProtectedCheck((id) => id === child.id);
  try {
    render(
      <main>
        <ActionButton
          onClick={(event) => {
            void session.runEdit(
              (commit) =>
                commit(
                  {
                    type: "edit",
                    ops: [{ op: "part.rename", part: child.id, label: "Changed wing" }],
                  },
                  "Rename wing",
                ),
              { event: event.nativeEvent },
            );
          }}
        >
          Rename wing
        </ActionButton>
        <ActionButton
          onClick={(event) => {
            void session.runEdit(
              (commit) =>
                commit(
                  {
                    type: "edit",
                    ops: [{ op: "part.remove", part: root.id, cascade: true }],
                  },
                  "Remove root",
                ),
              { event: event.nativeEvent },
            );
          }}
        >
          Remove root
        </ActionButton>
      </main>,
    );
    const rename = start([{ ref: "Rename wing", action: "press" }]);
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === rename.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
      );
      expect(reply.outcome.value.requests).toEqual([]);
      expect(isJsonObject(reply.outcome.value.result) && reply.outcome.value.result["ok"]).toBe(
        false,
      );
      expect(JSON.stringify(reply.outcome.value.result)).toContain("Left wing is protected");
    });

    const cascade = start([{ ref: "Remove root", action: "press" }]);
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === cascade.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
      );
      expect(reply.outcome.value.requests).toEqual([]);
      expect(JSON.stringify(reply.outcome.value.result)).toContain("Left wing is protected");
    });
  } finally {
    cleanup();
    session.dispose();
  }
});
