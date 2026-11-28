import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import type { DesktopApi } from "../../src/shared/api.js";
import { CommandPalette } from "../../src/renderer/command-palette.js";
import { createWindowStore } from "../../src/renderer/window-state.js";
import { ProjectConfirmation } from "../../src/renderer/project-confirmation.js";
import { workshopCommands } from "../../src/renderer/workshop-commands.js";
import { collaborationCommands } from "../../src/renderer/panels/collaboration-commands.js";
import { createAgent } from "@ui-sdk/core/agent";
import { sessionFixture } from "./session-fixture.js";

afterEach(cleanup);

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

test("drawer filters file cards and hides person-only commands from the agent snapshot", async () => {
  const { store, session } = await sessionFixture();
  const current = store.read().session;
  if (!current) throw new Error("The test needs a workshop session.");
  store.set({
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
  render(
    <CommandPalette
      open
      onClose={() => {}}
      context={{ state: store.read(), store, editor: null }}
      commands={[...collaborationCommands, ...workshopCommands]}
      session={session}
    />,
  );
  const search = screen.getByRole("combobox", { name: "Search workshop commands" });
  expect(screen.queryByRole("option", { name: /Grow a field of plates/ })).toBeNull();
  for (const [query, first] of [
    ["save", "Save character"],
    ["glb export", "Export GLB"],
  ]) {
    fireEvent.change(search, { target: { value: query } });
    expect(screen.getAllByRole("option")[0]?.textContent).toContain(first);
  }
  fireEvent.change(search, { target: { value: "check file" } });
  const results = screen.getAllByRole("option");
  expect(results[0]?.textContent).toContain("Check file");
  expect(results.at(-1)?.textContent).toContain("Ask Atlas");
  fireEvent.change(search, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Files" }));
  expect(screen.getByRole("option", { name: /Check file/ }).hasAttribute("data-navigation")).toBe(
    true,
  );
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
