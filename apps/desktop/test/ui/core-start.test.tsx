import { createAgent } from "@ui-sdk/react/agent";
import { CharacterLoading } from "../../src/renderer/panels/character-loading.js";
import { Launchpad, StartExamples } from "../../src/renderer/panels/core-start.js";
import { StartFiles } from "../../src/renderer/panels/start-files.js";
import { ShellHeader } from "../../src/renderer/shell-header.js";
import { useWorkshopUpdates } from "../../src/renderer/workshop-updates.js";
import { mountEditor } from "../../src/renderer/editor.js";
import type { EditorViewport } from "../../src/renderer/viewport.js";
import { WorkshopPanelContext } from "../../src/renderer/workshop-context.js";
import { WorkshopBanner } from "../../src/renderer/ui/feedback.js";
import type { CallOutcome, CommitNotice, DesktopApi } from "../../src/shared/api.js";
import type { CharacterDocument } from "@irudd/document";
import { useSyncExternalStore } from "react";
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { character, adultBody, coreFixture } from "./core-fixture.js";

vi.mock("../../src/renderer/viewport.js", async (load) => {
  const actual = await load<typeof import("../../src/renderer/viewport.js")>();
  return {
    ...actual,
    EditorViewport: class {
      renderer = { domElement: document.createElement("canvas") };
      resolution = { width: 640, height: 480 };
      selection: string | null = null;
      character: CharacterDocument | undefined;
      prepareCharacter = vi.fn<EditorViewport["prepareCharacter"]>();
      select = (part: string | null) => {
        this.selection = part;
      };
      show = (doc: CharacterDocument | undefined) => {
        this.character = doc;
      };
      shows = (doc: CharacterDocument) => this.character === doc;
      clearCharacter() {
        this.select(null);
        this.show(undefined);
      }
      async afterFrame() {}
      setDraftGhost() {}
      showDraftGhost() {}
      setLocations() {}
      height() {
        return 1;
      }
      closeMotion() {}
      request() {}
      frame() {}
      sessionCamera() {
        return null;
      }
      dispose() {}
    },
  };
});

vi.mock("../../src/renderer/viewport-paint.js", () => ({
  ViewportPaint: class {
    reset() {}
    async prepare() {
      return undefined;
    }
  },
}));

function mountStartEditor(
  core: Awaited<ReturnType<typeof coreFixture>>,
  overrides: Partial<DesktopApi>,
) {
  const stop = () => () => {};
  return mountEditor(
    {
      ...core.api,
      app: async () => ({
        build: "test",
        versions: { electron: "", chrome: "", node: "" },
        hidden: true,
      }),
      projectState: async () => ({ project: core.store.read().project, recent: [] }),
      humanPack: async () => {
        throw new Error("No adult pack in this fixture.");
      },
      onSteer: stop,
      onArt: stop,
      onTorsoStudy: stop,
      ...overrides,
    },
    document.createElement("div"),
    core.store,
    core.session,
  );
}

test("a newer revision aborts a character build waiting between slices", async () => {
  const previous = character("figure-42");
  const creature = { ...character("six-legged-crawler"), id: previous.id };
  const core = await coreFixture(previous);
  const inspect = core.store.read().inspect;
  const listeners = new Set<(notice: CommitNotice) => void>();
  let resume = () => {};
  const paused = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const yieldSlice = vi.fn(() => paused);
  let stopped: unknown;
  let revision = 1;
  let current = previous;
  vi.stubGlobal("fetch", async () => ({ json: async () => [] }));
  vi.stubGlobal("scheduler", { yield: yieldSlice });
  const editor = mountStartEditor(core, {
    onCommit: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    call: async (method) => {
      if (method === "documents")
        return { ok: true, value: [{ documentId: current.id, label: current.label, revision }] };
      if (method === "inspect")
        return {
          ok: true,
          value: { ...inspect, revision, document: current, documentDigest: null },
        };
      return { ok: true, value: method === "recipient.list" ? [] : { starters: [] } };
    },
  });
  const revise = (next: CharacterDocument) => {
    revision++;
    current = next;
    for (const listener of listeners)
      listener({
        documentId: next.id,
        revision,
        sequence: revision,
        command: "document.generate",
        actor: { kind: "human", id: "other-editor" },
      });
  };
  try {
    await editor.ready;
    expect(core.store.read().document?.id).toBe(previous.id);
    const banner = core.store.read().banner;
    vi.spyOn(editor.viewport, "prepareCharacter").mockImplementationOnce(
      async (_doc, _studio, _paint, yieldFrame) => {
        try {
          await yieldFrame();
        } catch (error) {
          stopped = error;
          throw error;
        }
        throw new Error("The superseded build resumed.");
      },
    );
    revise(creature);
    await waitFor(() =>
      expect(yieldSlice, core.store.read().banner?.message).toHaveBeenCalledOnce(),
    );
    const latest = { ...previous, label: "Newer Figure" };
    revise(latest);
    await waitFor(() => expect(core.store.read().document?.label).toBe(latest.label));
    await act(async () => {
      resume();
    });
    expect(stopped).toMatchObject({ name: "AbortError" });
    expect(core.store.read().banner).toBe(banner);
    const shown = core.store.read().document;
    expect(shown?.label).toBe(latest.label);
    expect(shown && editor.viewport.shows(shown)).toBe(true);
  } finally {
    resume();
    editor.dispose();
    core.session.dispose();
    vi.unstubAllGlobals();
    cleanup();
  }
});

test("Start offers create choices before files and reveals one matching Create", async () => {
  const core = await coreFixture(character("figure-42"));
  try {
    const { container } = core.render(
      <>
        <Launchpad />
        <StartFiles>{null}</StartFiles>
      </>,
    );
    expect(screen.getByRole("heading", { name: "What are you making?" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Open existing work" })).toBeTruthy();
    expect(screen.getByText("Open a character file.")).toBeTruthy();
    expect(screen.getByText("Open a project folder that holds characters.")).toBeTruthy();
    expect(
      screen
        .getByText("Open a character file.")
        .compareDocumentPosition(screen.getByText("Starters and studies")),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const cards = screen.getAllByRole("button", { name: /^Choose / });
    expect(cards.map((card) => card.getAttribute("aria-pressed"))).toEqual([
      "false",
      "false",
      "false",
    ]);
    for (const card of cards) {
      expect(card.querySelector("strong")?.textContent).toBe(
        card.getAttribute("aria-label")?.slice(7),
      );
      expect(card.querySelector("small")?.textContent).toBeTruthy();
    }
    const command = core.registry.read().find(({ id }) => id === "start-create");
    const context = () => ({ editor: core.editor, store: core.store, state: core.store.read() });
    expect(command?.unavailable?.(context())).toBe("Choose what you are making first.");
    expect(container.querySelector("[data-tone=primary]")).toBeNull();
    expect(screen.queryByLabelText("Starting seed")).toBeNull();
    for (const [form, field] of [
      ["Creature", "Creature family"],
      ["Figure", "Figure form"],
    ] as const) {
      const button = screen.getByRole("button", { name: `Choose ${form}` });
      act(() => {
        button.dispatchEvent(
          core.personEvent(new MouseEvent("click", { bubbles: true, cancelable: true })),
        );
      });
      expect(button.getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByRole("combobox", { name: field })).toBeTruthy();
      const create = screen.getByRole("button", { name: `Create ${form.toLowerCase()}` });
      expect(create.querySelector("[data-workshop-action-idle]")?.textContent).toBe("Create");
      expect(container.querySelectorAll("[data-tone=primary]")).toHaveLength(1);
      const reason = command?.unavailable?.(context());
      expect(reason).toBeUndefined();
    }
    expect(screen.queryByRole("combobox", { name: "Creature family" })).toBeNull();
    act(() => {
      screen
        .getByRole("button", { name: "Choose Figure" })
        .dispatchEvent(
          core.personEvent(new MouseEvent("click", { bubbles: true, cancelable: true })),
        );
    });
    expect(container.querySelector("[data-tone=primary]")).toBeNull();
    expect(screen.queryByLabelText("Starting seed")).toBeNull();
    for (const [key, label] of [
      ["c", "Creature"],
      ["h", "Human"],
      ["f", "Figure"],
    ] as const) {
      const shortcut = core.personEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
      act(() => {
        screen.getByRole("region", { name: "Open existing work" }).dispatchEvent(shortcut);
      });
      expect(shortcut.defaultPrevented).toBe(true);
      expect(
        screen.getByRole("button", { name: `Choose ${label}` }).getAttribute("aria-pressed"),
      ).toBe("true");
    }
    act(() => {
      core.store.set({ project: null });
    });
    const open = screen.getByRole("button", { name: "Open character…" });
    expect(open.hasAttribute("disabled")).toBe(true);
    expect(document.getElementById(open.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Open or create a project first.",
    );
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test.each([
  [100, true],
  [1100, true],
  [3100, true],
  [1100, false],
] as const)(
  "Create clears the current character during a %d ms host wait (animation frames: %s)",
  async (delay, animationFrames) => {
    const previous = { ...character("figure-42"), label: "Juniper Fen" };
    delete previous.generation;
    const core = await coreFixture(previous);
    let finishStart: (outcome: CallOutcome) => void = () => {};
    const started = new Promise<CallOutcome>((resolve) => {
      finishStart = resolve;
    });
    const initialInspect = core.store.read().inspect;
    if (!initialInspect) throw new Error("The fixture needs an inspected character.");
    const author = { kind: "agent", id: "agent" } as const;
    const draft = { proposalId: "prop-longer-crest", version: 2 };
    const inspect = {
      ...initialInspect,
      proposals: [
        {
          id: draft.proposalId,
          version: draft.version,
          baseRevision: initialInspect.revision,
          summary: "Lengthen the crest",
          status: "draft",
          author,
          lastEditor: author,
          changes: [],
        },
      ],
    };
    const pickCharacterFile = vi.fn(async () => null);
    const importCharacterFile = vi.fn<DesktopApi["importCharacterFile"]>();
    const commitListeners = new Set<(notice: CommitNotice) => void>();
    const added = { documentId: "doc-agent-new-form", label: "Agent Form", revision: 1 };
    let hasNewCharacter = false;
    vi.stubGlobal("fetch", async () => ({ json: async () => [] }));
    const call = vi.fn<DesktopApi["call"]>(async (method) => {
      if (method === "documents")
        return {
          ok: true,
          value: [
            { documentId: previous.id, label: previous.label, revision: 1 },
            ...(hasNewCharacter ? [added] : []),
          ],
        };
      if (method === "inspect") return { ok: true, value: inspect };
      if (method === "start") return started;
      return { ok: true, value: method === "recipient.list" ? [] : { starters: [] } };
    });
    const editor = mountStartEditor(core, {
      onCommit: (listener) => {
        commitListeners.add(listener);
        return () => {
          commitListeners.delete(listener);
        };
      },
      pickCharacterFile,
      importCharacterFile,
      call,
    });
    function View() {
      const state = useSyncExternalStore(core.store.subscribe, core.store.read);
      return (
        <WorkshopPanelContext.Provider value={{ ...core, editor, state }}>
          <div hidden={state.stage !== "start"}>
            <Launchpad />
          </div>
          <CharacterLoading />
          <WorkshopBanner banner={state.banner} dismiss={() => {}} />
        </WorkshopPanelContext.Provider>
      );
    }
    try {
      await editor.ready;
      const old = core.store.read().document;
      if (!old) throw new Error("The previous character did not load.");
      expect(editor.viewport.shows(old)).toBe(true);
      editor.selectPart(previous.parts[0]?.id ?? null);
      core.store.switchStage("start");
      core.store.set({ tab: "surface", inspectorSection: { id: "part-surface" } });
      core.store.showDraft(draft, { kind: "human", id: "tester" });
      core.render(<View />);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
        animationFrames ? setTimeout(() => callback(performance.now()), 16) : 0,
      );
      vi.stubGlobal("cancelAnimationFrame", clearTimeout);
      if (delay === 100) {
        const before = core.store.read();
        await act(async () => editor.openCharacter());
        expect(pickCharacterFile).toHaveBeenCalledOnce();
        expect(importCharacterFile).not.toHaveBeenCalled();
        expect(core.store.read()).toMatchObject({
          stage: before.stage,
          document: before.document,
          selection: before.selection,
          characterLoading: null,
        });
        expect(editor.viewport.shows(old)).toBe(true);
      }
      const choose = screen.getByRole("button", { name: "Choose Creature" });
      act(() => {
        choose.dispatchEvent(
          core.personEvent(new MouseEvent("click", { bubbles: true, cancelable: true })),
        );
      });
      const create = screen.getByRole("button", { name: "Create creature" });
      await act(async () => {
        create.dispatchEvent(
          core.personEvent(new MouseEvent("click", { bubbles: true, cancelable: true })),
        );
      });
      expect(
        call.mock.calls.some(([method]) => method === "start"),
        core.store.read().status,
      ).toBe(true);
      expect(core.store.read()).toMatchObject({
        stage: "draft",
        documentId: undefined,
        document: undefined,
        selection: null,
        draftGhost: null,
        revisionStatus: "",
        characterLoading: { verb: "Creating" },
      });
      expect(core.store.read().characterLoading?.label).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
      expect(editor.viewport.shows(old)).toBe(false);
      expect(screen.queryByText(/^Creating /)).toBeNull();
      const status = screen.getByRole("status");
      expect(status.textContent).toBe("");
      await act(async () => vi.advanceTimersByTimeAsync(Math.min(999, delay)));
      expect(screen.queryByText(/^Creating /)).toBeNull();
      if (delay > 1000) {
        await act(async () => vi.advanceTimersByTimeAsync(1));
        await act(async () => vi.advanceTimersByTimeAsync(Math.min(delay, 2999) - 1000));
        expect(screen.getByText(/^Creating /)).toBeTruthy();
        expect(screen.getByRole("status")).toBe(status);
        expect(screen.queryByText("Creating character")).toBeNull();
        expect(
          document.querySelector("[data-character-loading] [data-workshop-spinner]"),
        ).toBeTruthy();
        if (delay > 3000) {
          await act(async () => vi.advanceTimersByTimeAsync(delay - 2999));
          expect(screen.getByText("Creating character")).toBeTruthy();
        }
      }
      const shownAt = core.store.read().characterLoading?.shownAt;
      if (delay > 1000) {
        if (animationFrames) expect(typeof shownAt).toBe("number");
        else expect(shownAt).toBeNull();
      }
      hasNewCharacter = true;
      for (const notify of commitListeners)
        notify({
          documentId: added.documentId,
          revision: 1,
          sequence: 1,
          command: "document.create",
          actor: { kind: "agent", id: "agent" },
        });
      await act(async () => {
        finishStart({
          ok: false,
          error: { _tag: "ProtocolError", message: "Example host error" },
        });
        await vi.advanceTimersByTimeAsync(0);
      });
      if (typeof shownAt === "number" && shownAt + 400 > performance.now()) {
        await act(async () => vi.advanceTimersByTimeAsync(shownAt + 399 - performance.now()));
        expect(screen.getByText(/^Creating /)).toBeTruthy();
        await act(async () => vi.advanceTimersByTimeAsync(1));
      }
      expect(screen.queryByText(/^Creating /)).toBeNull();
      expect(core.store.read()).toMatchObject({
        stage: "start",
        documentId: previous.id,
        characterLoading: null,
        selection: previous.parts[0]?.id ?? null,
        tab: "surface",
        draftGhost: draft,
        draftPreviewOwner: { kind: "human", id: "tester" },
        inspectorSection: { id: "part-surface" },
      });
      const restored = core.store.read().document;
      expect(restored).toEqual(old);
      if (!restored) throw new Error("The previous character was not restored.");
      expect(editor.viewport.shows(restored)).toBe(true);
      expect(core.store.read().characters).toContainEqual(added);
      expect(screen.getByRole("alert").textContent).toContain("Example host error");
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      editor.dispose();
      core.session.dispose();
      cleanup();
    }
  },
);

test("a failed first Create selects and announces the character created by the agent", async () => {
  const agentCharacter = { ...character("figure-42"), label: "Agent Form" };
  const core = await coreFixture(agentCharacter);
  const inspect = core.store.read().inspect;
  let finishStart: (outcome: CallOutcome) => void = () => {};
  const started = new Promise<CallOutcome>((resolve) => {
    finishStart = resolve;
  });
  let added = false;
  let announce: ((notice: CommitNotice) => void) | undefined;
  vi.stubGlobal("fetch", async () => ({ json: async () => [] }));
  const editor = mountStartEditor(core, {
    onCommit: (listener) => {
      const previous = announce;
      announce = (notice) => {
        previous?.(notice);
        listener(notice);
      };
      return () => {};
    },
    call: async (method) => {
      if (method === "documents")
        return {
          ok: true,
          value: added
            ? [{ documentId: agentCharacter.id, label: agentCharacter.label, revision: 1 }]
            : [],
        };
      if (method === "inspect") return { ok: true, value: inspect };
      if (method === "start") return started;
      return { ok: true, value: method === "recipient.list" ? [] : { starters: [] } };
    },
  });
  try {
    await editor.ready;
    expect(core.store.read().documentId).toBeUndefined();
    const creating = editor.start.start("workshop-form", {}, "Juniper Fen");
    await waitFor(() => expect(core.store.read().characterLoading).toBeTruthy());
    added = true;
    announce?.({
      documentId: agentCharacter.id,
      revision: 1,
      sequence: 1,
      command: "document.create",
      actor: { kind: "agent", id: "quill", name: "Quill" },
    });
    finishStart({ ok: false, error: { _tag: "ProtocolError", message: "Example host error" } });
    expect(await creating).toBeUndefined();
    expect(core.store.read()).toMatchObject({
      stage: "draft",
      documentId: agentCharacter.id,
      status: "Quill created the character",
      characterLoading: null,
      banner: { kind: "error" },
    });
  } finally {
    vi.unstubAllGlobals();
    editor.dispose();
    core.session.dispose();
  }
});

test("every commit refreshes the project's character list, whatever its command", async () => {
  const shown = character("figure-42");
  const core = await coreFixture(shown);
  const inspect = core.store.read().inspect;
  const listeners = new Set<(notice: CommitNotice) => void>();
  let index: { documentId: string; label: string; revision: number }[] = [
    { documentId: shown.id, label: shown.label, revision: 1 },
  ];
  vi.stubGlobal("fetch", async () => ({ json: async () => [] }));
  const editor = mountStartEditor(core, {
    onCommit: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    call: async (method) => {
      if (method === "documents") return { ok: true, value: index };
      if (method === "inspect") return { ok: true, value: inspect };
      return { ok: true, value: method === "recipient.list" ? [] : { starters: [] } };
    },
  });
  const commit = (notice: CommitNotice) => {
    for (const listener of listeners) listener(notice);
  };
  try {
    await editor.ready;
    index = [...index, { documentId: "doc-generated", label: "Generated", revision: 1 }];
    commit({
      documentId: "doc-generated",
      revision: 1,
      sequence: 1,
      command: "document.generate",
      actor: { kind: "agent", id: "quill", name: "Quill" },
    });
    await waitFor(() => expect(core.store.read().characters).toEqual(index));
    expect(core.store.read()).toMatchObject({
      documentId: shown.id,
      status: "Quill created a character",
    });
    index = index.map((entry) =>
      entry.documentId === "doc-generated" ? { ...entry, label: "Renamed", revision: 2 } : entry,
    );
    commit({
      documentId: "doc-generated",
      revision: 2,
      sequence: 2,
      command: "edit",
      actor: { kind: "agent", id: "quill" },
    });
    await waitFor(() => expect(core.store.read().characters).toEqual(index));
  } finally {
    vi.unstubAllGlobals();
    editor.dispose();
    core.session.dispose();
  }
});

test("the agent opens a recent character and changes stage like the person", async () => {
  const core = await coreFixture(character("figure-42"));
  const choose = vi.spyOn(core.editor, "chooseCharacter").mockResolvedValue(undefined);
  const updates = {
    onUpdate: () => () => {},
    update: async () => ({ phase: "idle", message: "No update is pending." }) as const,
  };
  function Header() {
    const state = useSyncExternalStore(core.store.subscribe, core.store.read);
    const update = useWorkshopUpdates(updates);
    return (
      <ShellHeader
        state={state}
        store={core.store}
        session={core.session}
        editor={core.editor}
        name="Figure"
        update={update}
        setPaletteOpen={() => {}}
        setHistoryOpen={() => {}}
        commandButton={() => null}
      />
    );
  }
  try {
    core.store.set({
      characters: [{ documentId: "doc-other", label: "Other figure", revision: 3 }],
    });
    core.store.switchStage("start");
    core.render(
      <>
        <Header />
        <StartFiles>{null}</StartFiles>
      </>,
    );
    await core.drive("Other figure", "press");
    expect(choose).toHaveBeenCalledWith("doc-other");
    await core.drive("Workshop stages", "setValue", ["refine"]);
    expect(core.store.read().stage).toBe("refine");
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("Escape returns from Start to the character's saved stage", async () => {
  const doc = character("figure-42");
  const core = await coreFixture(doc);
  try {
    core.store.switchStage("refine");
    core.store.switchStage("start");
    core.render(<Launchpad />);
    act(() => {
      screen
        .getByRole("button", { name: "Choose Creature" })
        .dispatchEvent(
          core.personEvent(new MouseEvent("click", { bubbles: true, cancelable: true })),
        );
    });
    const escape = core.personEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    act(() => {
      screen.getByLabelText("Starting seed").dispatchEvent(escape);
    });
    expect(escape.defaultPrevented).toBe(true);
    expect(core.store.read().stage).toBe("refine");
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("Start form choices and Create return draft requests", async () => {
  const doc = character("arched-glider");
  const core = await coreFixture(doc);
  try {
    const body = await adultBody();
    vi.spyOn(core.editor, "humanBody").mockReturnValue(body);
    const launch = core.render(<Launchpad />);
    await core.driveAct(
      [
        { ref: "New character", action: "setValue", args: [["figure"]] },
        { ref: "Choose Figure", action: "toggle" },
        { ref: "Figure form", action: "setValue", args: ["Humanoid"] },
        { ref: "Figure archetype", action: "setValue", args: ["female"] },
        { ref: "Starting seed", action: "setValue", args: [27] },
        { ref: "Create figure", action: "press" },
      ],
      1,
    );
    await core.driveAct(
      [
        { ref: "New character", action: "setValue", args: [["human"]] },
        { ref: "Adult archetype", action: "setValue", args: ["neutral"] },
        { ref: "Adult colour range", action: "setValue", args: ["Natural"] },
        { ref: "Create human", action: "press" },
      ],
      1,
    );
    await core.driveAct(
      [
        { ref: "New character", action: "setValue", args: [["creature"]] },
        { ref: "Creature family", action: "setValue", args: ["glider"] },
        { ref: "Biome", action: "setValue", args: ["reef"] },
        { ref: "Colour range", action: "setValue", args: ["Natural"] },
        { ref: "Create creature", action: "press" },
      ],
      1,
    );
    launch.unmount();
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 30_000);

test("the Start shelf opens examples and studies for the person and the agent, not a stray script click", async () => {
  const core = await coreFixture(character("figure-42"));
  const start = vi.spyOn(core.editor.start, "start").mockResolvedValue("doc-started");
  vi.spyOn(core.editor.start, "getShelf").mockReturnValue({
    starters: [
      {
        id: "shore-figure",
        label: "Shore Figure",
        kind: "form",
        generator: null,
        description: "A geometric figure for editing.",
        reference: false,
        seeded: false,
        features: [],
        presets: [],
      },
    ],
    studies: [{ id: "marsh-study", starter: "marsh-study", title: "Marsh Study", angle: "Front" }],
    rig: false,
  });
  try {
    core.render(<StartExamples />);
    act(() => screen.getByRole("button", { name: "Starters and studies" }).click());
    expect(
      createAgent()
        .snapshot()
        .map(({ label }) => label),
    ).toEqual(expect.arrayContaining(["Open example form", "Open study"]));
    for (const label of ["Open example form", "Open study"]) {
      const button = screen.getByRole("button", { name: label });
      expect(button.querySelector("[data-workshop-lock]")).toBeNull();
      button.click();
      act(() => {
        button.dispatchEvent(
          core.personEvent(new MouseEvent("click", { bubbles: true, cancelable: true })),
        );
      });
    }
    expect(start.mock.calls).toEqual([
      ["shore-figure", undefined, undefined, undefined],
      ["marsh-study"],
    ]);
    await core.drive("Open study", "press");
    expect(start.mock.calls.at(-1)).toEqual(["marsh-study"]);
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("a create notice arriving during a starter load still selects the starter", async () => {
  const previous = { ...character("figure-42"), label: "Current Form" };
  delete previous.generation;
  const core = await coreFixture(previous);
  const inspect = core.store.read().inspect;
  const existing = { documentId: previous.id, label: previous.label, revision: 1 };
  const added = { documentId: "doc-agent-form", label: "Agent Form", revision: 1 };
  let finishListing: (outcome: CallOutcome) => void = () => {};
  const listing = new Promise<CallOutcome>((resolve) => {
    finishListing = resolve;
  });
  const listeners = new Set<(notice: CommitNotice) => void>();
  const starter = {
    id: "jointed-conductor",
    label: "Jointed Conductor",
    kind: "form",
    generator: null,
    description: "An articulated example form.",
    reference: false,
    seeded: false,
    features: [],
    presets: [],
  };
  let starterId: string | undefined;
  let starterListRequested = false;
  vi.stubGlobal("fetch", async () => ({ json: async () => [] }));
  const editor = mountStartEditor(core, {
    onCommit: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    call: async (method, params) => {
      if (method === "start") {
        const id: unknown = Reflect.get(Object(params), "documentId");
        if (typeof id !== "string") throw new Error("The start request has no document id.");
        starterId = id;
        return { ok: true, value: { result: { kind: "applied" } } };
      }
      if (method === "documents") {
        if (!starterId) return { ok: true, value: [existing] };
        if (!starterListRequested) {
          starterListRequested = true;
          return listing;
        }
        return {
          ok: true,
          value: [
            existing,
            added,
            { documentId: starterId, label: "Jointed Conductor", revision: 1 },
          ],
        };
      }
      if (method === "inspect") {
        const id: unknown = Reflect.get(Object(params), "documentId");
        return {
          ok: true,
          value:
            starterId && id === starterId
              ? {
                  ...inspect,
                  documentId: id,
                  documentDigest: null,
                  document: { ...previous, id, label: "Jointed Conductor" },
                }
              : inspect,
        };
      }
      return { ok: true, value: method === "recipient.list" ? [] : { starters: [starter] } };
    },
  });
  try {
    await editor.ready;
    expect(core.store.read().documentId).toBe(previous.id);
    core.store.switchStage("start");
    core.render(
      <WorkshopPanelContext.Provider value={{ ...core, editor, state: core.store.read() }}>
        <StartExamples />
      </WorkshopPanelContext.Provider>,
    );
    act(() => screen.getByRole("button", { name: "Starters and studies" }).click());
    act(() => {
      screen
        .getByRole("button", { name: "Open example form" })
        .dispatchEvent(
          core.personEvent(new MouseEvent("click", { bubbles: true, cancelable: true })),
        );
    });
    await waitFor(() => expect(starterListRequested).toBe(true));
    if (!starterId) throw new Error("The starter was not created.");
    for (const notify of listeners)
      notify({
        documentId: added.documentId,
        revision: 1,
        sequence: 1,
        command: "document.create",
        actor: { kind: "agent", id: "agent" },
      });
    finishListing({
      ok: true,
      value: [existing, { documentId: starterId, label: "Jointed Conductor", revision: 1 }],
    });
    await waitFor(() => {
      expect(core.store.read()).toMatchObject({
        stage: "draft",
        documentId: starterId,
        document: { id: starterId, label: "Jointed Conductor" },
        characterLoading: null,
        status: "Started jointed-conductor",
      });
      expect(core.store.read().characters).toContainEqual(added);
    });
  } finally {
    vi.unstubAllGlobals();
    editor.dispose();
    core.session.dispose();
    cleanup();
  }
});
