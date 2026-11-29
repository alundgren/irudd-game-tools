import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import type { DesktopApi, UpdateStatus } from "../../src/shared/api.js";
import { collaborationCommands } from "../../src/renderer/panels/collaboration-commands.js";
import {
  useWorkshopUpdates,
  WorkshopUpdateMessage,
  WorkshopUpdates,
} from "../../src/renderer/workshop-updates.js";
import { sessionFixture } from "./session-fixture.js";

test("history commands explain why they are unavailable on a character without edits", async () => {
  const { store, session } = await sessionFixture();
  store.set({ document: store.read().inspect?.document ?? undefined });
  const context = { state: store.read(), store, editor: null };
  const undo = collaborationCommands.find(({ id }) => id === "undo");
  const redo = collaborationCommands.find(({ id }) => id === "redo");

  expect(undo?.unavailable?.(context)).toBe("No edits to undo.");
  expect(redo?.unavailable?.(context)).toBe("No edits to redo.");
  session.dispose();
});

test("the persistent update actions request restart, cancel and the matching retry", async () => {
  const session = { isTrusted: () => true };
  const idle = { phase: "idle", message: "No update is pending." } as const;
  const ready = {
    phase: "ready",
    message: "A new version of Irudd Workshop is ready. Restart to use it.",
    next: "a1b2c3d4",
  } as const;
  const update = vi.fn<DesktopApi["update"]>(async (action) =>
    action === "restart" ? ready : idle,
  );
  let notify: (status: UpdateStatus) => void = () => {};
  const api: Pick<DesktopApi, "onUpdate" | "update"> = {
    update,
    onUpdate(listener) {
      notify = listener;
      return () => {};
    },
  };
  function Updates() {
    const updates = useWorkshopUpdates(api);
    return (
      <>
        <WorkshopUpdateMessage update={updates} session={session} />
        <WorkshopUpdates update={updates} session={session} />
      </>
    );
  }
  render(<Updates />);
  act(() => notify(ready));
  const message = screen.getByRole("region", { name: "Version ready" });
  expect(within(message).getByText(ready.message)).toBeTruthy();
  const restart = within(message).getByRole("button", { name: "Restart" });
  fireEvent.click(restart);
  expect(update).toHaveBeenLastCalledWith("restart");
  await waitFor(() => expect(restart.hasAttribute("disabled")).toBe(false));

  fireEvent.click(screen.getByRole("button", { name: "Cancel update" }));
  expect(update).toHaveBeenLastCalledWith("cancel");
  await waitFor(() => expect(message.isConnected).toBe(false));

  act(() => notify({ phase: "error", message: "The update could not be installed." }));
  const error = screen.getByRole("region", { name: "Update failed" });
  expect(within(error).getByRole("alert").textContent).toContain(
    "The update could not be installed.",
  );
  fireEvent.click(within(error).getByRole("button", { name: "Retry" }));
  expect(update).toHaveBeenLastCalledWith("check");
  await waitFor(() => expect(error.isConnected).toBe(false));

  act(() =>
    notify({
      phase: "error",
      failedAction: "rollback",
      message: "Workshop could not switch to the previous version.",
      previous: "d4c3b2a1",
    }),
  );
  const rollback = screen.getByRole("region", { name: "Version switch failed" });
  expect(within(rollback).getByRole("alert").textContent).toContain(
    "Workshop could not switch to the previous version.",
  );
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  try {
    fireEvent.click(within(rollback).getByRole("button", { name: "Retry previous version" }));
    expect(update).toHaveBeenLastCalledWith("rollback");
    await waitFor(() => expect(rollback.isConnected).toBe(false));
  } finally {
    confirm.mockRestore();
  }
});
