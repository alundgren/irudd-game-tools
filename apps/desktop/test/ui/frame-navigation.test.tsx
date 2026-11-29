import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { existsSync, readFileSync } from "node:fs";
import { CharacterDocument, decodeWith } from "@irudd/document";
import type { DesktopApi } from "../../src/shared/api.js";
import { CommandPalette } from "../../src/renderer/command-palette.js";
import { createWindowStore } from "../../src/renderer/window-state.js";
import { ProjectConfirmation } from "../../src/renderer/project-confirmation.js";
import { workshopCommands } from "../../src/renderer/workshop-commands.js";
import { collaborationCommands } from "../../src/renderer/panels/collaboration-commands.js";
import type { WindowCommand } from "../../src/renderer/commands.js";
import { createAgent } from "@ui-sdk/core/agent";
import { sessionFixture } from "./session-fixture.js";

afterEach(cleanup);

function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("the leave prompt focuses Save, keeps editing on Escape and forwards individual choices", async () => {
  let fileAction: (kind: "save-character") => void = () => {};
  let open: (id: string | null) => void = () => {};
  const respondToLeave = vi.fn<DesktopApi["respondToLeave"]>(async () => {});
  const fileActionsReady = vi.fn<DesktopApi["fileActionsReady"]>(async () => {});
  const api = {
    fileActionsReady,
    respondToLeave,
    onLeaveProject(listener: (id: string | null) => void) {
      open = listener;
      return () => {};
    },
    onUnsavedCharacters: () => () => {},
    onFileProblem: () => () => {},
    onFileAction(listener: (kind: "save-character") => void) {
      fileAction = listener;
      return () => {};
    },
  };
  const store = createWindowStore();
  const saveCharacter = vi.fn(async () => {});
  const editor = {
    saveCharacter,
    openCharacter: vi.fn(async () => {}),
    changeProject: vi.fn(async () => {}),
  };
  const mounted = render(
    <>
      <ProjectConfirmation api={api} editor={editor} store={store} />
      <dialog open>Another dialog</dialog>
    </>,
  );
  act(() => fileAction("save-character"));
  expect(saveCharacter).not.toHaveBeenCalled();
  mounted.rerender(<ProjectConfirmation api={api} editor={editor} store={store} />);
  act(() => fileAction("save-character"));
  expect(saveCharacter).toHaveBeenCalledOnce();
  expect(fileActionsReady).toHaveBeenCalledWith(true);
  act(() => open("first"));
  const alert = screen.getByRole("alertdialog", { name: "Save changes before leaving?" });
  const save = screen.getByRole("button", { name: "Save character…" });
  await waitFor(() => expect(document.activeElement).toBe(save));
  act(() => fileAction("save-character"));
  expect(saveCharacter).toHaveBeenCalledOnce();
  fireEvent.keyDown(alert, { key: "Escape" });
  expect(respondToLeave).toHaveBeenLastCalledWith("first", "keep");
  act(() => open("second"));
  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  expect(respondToLeave).toHaveBeenLastCalledWith("second", "discard");
  act(() => open("third"));
  fireEvent.click(screen.getByRole("button", { name: "Save character…" }));
  expect(respondToLeave).toHaveBeenLastCalledWith("third", "save");
});

test("drawer orders and filters cards, distinguishes their verbs and explains unavailable commands", async () => {
  const relative = "verification/families/fixtures/six-legged-crawler.json";
  const path = existsSync(relative) ? relative : `../../${relative}`;
  const parsed = decodeWith(CharacterDocument, JSON.parse(readFileSync(path, "utf8")));
  if (!parsed.ok) throw new Error("The drawer test needs a character fixture.");
  const fixture = parsed.value;
  const { store, session, personEvent } = await sessionFixture(fixture);
  const current = store.read().session;
  if (!current) throw new Error("The test needs a workshop session.");
  store.set({
    stage: "draft",
    characters: [{ documentId: fixture.id, label: "Mosswing", revision: 1 }],
    session: {
      ...current,
      participants: [
        {
          actor: { kind: "agent", id: "atlas", name: "Atlas" },
          status: "ready",
          lastActiveAt: 0,
          focusPartId: null,
        },
      ],
    },
  });
  const onClose = vi.fn();
  render(
    <CommandPalette
      open
      onClose={onClose}
      context={{ state: store.read(), store, editor: null }}
      commands={[...collaborationCommands, ...workshopCommands]}
      session={session}
    />,
  );
  const search = screen.getByRole("combobox", { name: "Search workshop commands" });
  const enter = () =>
    fireEvent(search, personEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  const type = (value: string) => fireEvent.change(search, { target: { value } });
  await waitFor(() => expect(search).toBe(document.activeElement));
  expect(screen.getAllByRole("option")[0]?.textContent).toContain("Draw variation");
  expect(
    screen.getAllByRole("button", { pressed: false }).map((button) => button.textContent),
  ).toEqual(["Character", "Shape", "Surface", "Motion", "Files", "Agent"]);
  expect(screen.getByRole("button", { name: "All", pressed: true })).toBeTruthy();
  expect(screen.queryByRole("option", { name: /Grow a field of plates/ })).toBeNull();
  for (const [query, first] of [
    ["save", "Save character"],
    ["glb export", "Export GLB"],
  ] as const) {
    type(query);
    expect(screen.getAllByRole("option")[0]?.textContent).toContain(first);
  }
  const exportCard = screen.getByRole("option", { name: /^Export GLB/ });
  expect(within(exportCard).getByText("Run")).toBeTruthy();
  expect(exportCard.querySelector("kbd")?.textContent).toMatch(/^(?:Ctrl\+|⌘)E$/);

  type("@");
  expect(screen.getAllByRole("option")).toHaveLength(fixture.parts.length);
  expect(screen.getAllByText("Select")).toHaveLength(fixture.parts.length);
  type("#mosswing");
  expect(
    within(screen.getByRole("option", { name: /Open Mosswing/ })).getByText("Open"),
  ).toBeTruthy();
  type("?history");
  expect(screen.getByRole("option", { name: /Edit history/ })).toBeTruthy();
  type(">export glb");
  expect(screen.getAllByRole("option")[0]?.textContent).toContain("Export GLB");
  expect(screen.queryByRole("option", { name: /Ask Atlas/ })).toBeNull();
  type("make a longer tail");
  expect(screen.getByRole("option", { name: /Ask Atlas/ })).toBeTruthy();
  type("open character");
  const reason = "Open a project first.";
  const unavailable = screen.getByRole("option", { name: "Open character", description: reason });
  expect(unavailable.hasAttribute("data-unavailable")).toBe(true);
  expect(
    within(unavailable).getByText("UNAVAILABLE").hasAttribute("data-workshop-static-tag"),
  ).toBe(true);
  expect(within(unavailable).getByText(reason)).toBeTruthy();
  enter();
  expect(store.read().status).toBe(reason);
  expect(screen.getAllByRole("status").map((item) => item.textContent)).toContain(reason);
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog", { name: "Everything drawer" })).toBeTruthy();

  type("check file");
  const results = screen.getAllByRole("option");
  expect(results[0]?.textContent).toContain("Check file");
  expect(results.at(-1)?.textContent).toContain("Ask Atlas");
  fireEvent.keyDown(search, { key: "ArrowDown" });
  expect(search.getAttribute("aria-activedescendant")).toBe(results.at(-1)?.id);
  expect(search).toBe(document.activeElement);
  type("");
  fireEvent.click(screen.getByRole("button", { name: "Files" }));
  const navigation = screen.getByRole("option", { name: /Check file/ });
  expect(navigation.hasAttribute("data-navigation")).toBe(true);
  expect(within(navigation).getByText("Go to Export →")).toBeTruthy();
  expect(screen.queryByRole("option", { name: /Open agent chat/ })).toBeNull();
  fireEvent.change(screen.getByRole("combobox", { name: "Search workshop commands" }), {
    target: { value: "check file" },
  });
  expect(
    screen.getAllByRole("option").some((item) => item.textContent?.includes("Ask Atlas")),
  ).toBe(false);
  const agent = createAgent();
  try {
    expect(agent.snapshot().some((control) => control.label?.includes("Check file"))).toBe(false);
  } finally {
    session.disconnect();
  }
});

test.each(["Polishing…", undefined])(
  "drawer times busy feedback for the %s verb",
  async (label) => {
    const { store, session, personEvent } = await sessionFixture();
    const run = vi.fn<NonNullable<WindowCommand["run"]>>();
    const command: WindowCommand = {
      id: "polish",
      label: "Polish coat",
      description: "Polish the character's coat.",
      home: "Refine",
      category: "Surface",
      tier: 2,
      exposure: "look",
      ...(label ? { busyLabel: label } : {}),
      run,
    };
    const quick = deferred();
    const slow = deferred();
    run.mockReturnValueOnce(quick.promise).mockReturnValueOnce(slow.promise);
    const onClose = vi.fn();
    render(
      <CommandPalette
        open
        onClose={onClose}
        context={{ state: store.read(), store, editor: null }}
        commands={[command]}
        session={session}
      />,
    );
    const search = screen.getByRole("combobox");
    await waitFor(() => expect(search).toBe(document.activeElement));
    const pressEnter = () =>
      fireEvent(search, personEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    const busyVerb = label ?? "Working…";
    vi.useFakeTimers();
    try {
      pressEnter();
      const card = screen.getByRole("option", { name: /Polish coat/ });
      expect(card.hasAttribute("data-command-busy")).toBe(false);
      expect(card.getAttribute("aria-busy")).toBe("true");
      await act(async () => vi.advanceTimersByTimeAsync(999));
      expect(screen.queryByText(busyVerb)).toBeNull();
      await act(async () => quick.resolve());
      await act(async () => vi.advanceTimersByTimeAsync(1));
      expect(screen.queryByText(busyVerb)).toBeNull();
      expect(onClose).toHaveBeenCalledOnce();

      pressEnter();
      pressEnter();
      expect(run).toHaveBeenCalledTimes(2);
      await act(async () => vi.advanceTimersByTimeAsync(999));
      expect(screen.queryByText(busyVerb)).toBeNull();
      await act(async () => vi.advanceTimersByTimeAsync(1));
      expect(within(card).getByText(busyVerb)).toBeTruthy();
      expect(card.querySelector("[data-workshop-spinner]")).toBeTruthy();

      fireEvent.change(search, { target: { value: "unmatched" } });
      expect(screen.getByText("No matching commands.")).toBeTruthy();
      fireEvent.change(search, { target: { value: "polish" } });
      expect(
        screen.getByRole("option", { name: /Polish coat/ }).hasAttribute("data-command-busy"),
      ).toBe(true);
      await act(async () => slow.resolve());
      await act(async () => vi.advanceTimersByTimeAsync(399));
      expect(screen.getByText(busyVerb)).toBeTruthy();
      await act(async () => vi.advanceTimersByTimeAsync(1));
      expect(screen.queryByText(busyVerb)).toBeNull();
      expect(
        within(screen.getByRole("option", { name: /Polish coat/ })).getByText("Run"),
      ).toBeTruthy();
      expect(onClose).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
      session.disconnect();
    }
  },
);
