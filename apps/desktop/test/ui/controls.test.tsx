import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { createToaster } from "@ui-sdk/react/toast";
import { Toggle } from "@ui-sdk/react/toggle";
import axe from "axe-core";
import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  ActionButton,
  ChoiceField,
  disabledWith,
  MenuButton,
  ReasonSlot,
  SegmentedField,
  SplitButton,
  SwitchField,
  TextField,
  ValueSlider,
} from "../../src/renderer/ui/controls.js";
import { sessionFixture } from "./session-fixture.js";
import { character } from "./core-fixture.js";
import { DraftBar, Pin, PresenceChip, WorkshopToasts } from "../../src/renderer/ui/feedback.js";
import { OperationStrip } from "../../src/renderer/ui/action-progress.js";
import "../../src/renderer/ui/workshop.css";

const agent = createAgent();

afterEach(cleanup);

test("agent reaches named workshop controls", { timeout: 10_000 }, async () => {
  const rename = vi.fn();
  const changeSpan = vi.fn();
  const move = vi.fn();
  const adjust = vi.fn();
  const discard = vi.fn();
  const inspectPin = vi.fn();
  const accept = vi.fn();
  const toaster = createToaster();

  const { container } = render(
    <main data-workshop-theme>
      <ActionButton tier={1} tone="primary" size="compact" onClick={move}>
        Shuffle body
      </ActionButton>
      <TextField label="Character name" defaultValue="Mosswing" onValueChange={rename} />
      <ValueSlider
        label="Wingspan"
        min={0}
        max={100}
        defaultValue={32}
        onValueChange={changeSpan}
      />
      <SwitchField label="Show grid" />
      <Toggle>Wireframe</Toggle>
      <Tabs defaultValue="body">
        <TabsList aria-label="Inspector views">
          <TabsTab value="body">Body</TabsTab>
          <TabsTab value="surface">Surface</TabsTab>
        </TabsList>
        <TabsPanel value="body">Body plan</TabsPanel>
        <TabsPanel value="surface">Surface finish</TabsPanel>
      </Tabs>
      <DraftBar
        title="Draft ready"
        author="Atlas"
        summary="Wider wings"
        conflict="One locked part"
        onAccept={accept}
        onAdjust={adjust}
        onDiscard={discard}
        menu={<ActionButton tier={3}>More draft options</ActionButton>}
      />
      <PresenceChip name="You" author="person" />
      <PresenceChip name="Atlas" author="agent" state="waiting" />
      <Pin number={1} label="Wing tip" onClick={inspectPin} />
      <WorkshopToasts toaster={toaster} />
    </main>,
  );

  const entries = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more");
  for (const entry of entries) expect(entry.label, entry.component).toBeTruthy();
  const labels = entries.map((entry) => entry.label);
  expect(labels).toEqual(
    expect.arrayContaining([
      "Shuffle body",
      "Character name",
      "Wingspan",
      "Show grid",
      "Wireframe",
      "Inspector views",
      "Adjust draft",
      "Discard draft",
      "More draft options",
      "Pin 1: Wing tip",
    ]),
  );
  expect(labels).not.toContain("Accept draft");

  await act(async () => {
    const result = await agent.act({
      steps: [
        { ref: "Shuffle body", action: "press" },
        { ref: "Character name", action: "setValue", args: ["Fernwing"] },
        { ref: "Wingspan", action: "setValue", args: [54] },
        { ref: "Show grid", action: "setChecked", args: [true] },
        { ref: "Wireframe", action: "setPressed", args: [true] },
        { ref: "Inspector views", action: "setValue", args: ["Surface"] },
        { ref: "Adjust draft", action: "press" },
        { ref: "Discard draft", action: "press" },
        { ref: "Pin 1: Wing tip", action: "press" },
      ],
    });
    expect(result.ok, result.error?.message).toBe(true);
    const denied = await agent.act({ steps: [{ ref: "Accept draft", action: "press" }] });
    expect(denied.ok).toBe(false);
  });
  expect(accept).not.toHaveBeenCalled();
  expect(move).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ source: "agent" }),
  );
  expect(rename).toHaveBeenCalledWith("Fernwing", expect.objectContaining({ source: "agent" }));
  expect(changeSpan).toHaveBeenCalledWith(54, expect.objectContaining({ source: "agent" }));
  expect(adjust).toHaveBeenCalledOnce();
  expect(discard).toHaveBeenCalledOnce();
  expect(inspectPin).toHaveBeenCalledOnce();
  expect(screen.getByRole("textbox", { name: "Character name" })).toHaveProperty(
    "value",
    "Fernwing",
  );
  expect(screen.getByRole("slider", { name: "Wingspan" })).toHaveProperty("value", "54");
  expect(screen.getByRole("switch", { name: "Show grid" }).getAttribute("aria-checked")).toBe(
    "true",
  );
  expect(screen.getByRole("button", { name: "Wireframe" }).getAttribute("aria-pressed")).toBe(
    "true",
  );
  expect(screen.getByRole("tabpanel", { name: "Surface" }).textContent).toBe("Surface finish");
  const draft = screen.getByRole("region", { name: "Draft ready from Atlas" });
  expect(draft.dataset["state"]).toBe("draft");
  expect(screen.getByText("waiting for you")).toBeTruthy();

  const acceptButton = within(draft).getByRole("button", { name: "Accept draft" });
  expect(acceptButton.hasAttribute("data-agent-hidden")).toBe(true);
  expect(acceptButton.getAttribute("aria-description")).toBe("Only you");
  expect(acceptButton.getAttribute("aria-description")).toContain("Only you");
  fireEvent.click(acceptButton);
  expect(accept).toHaveBeenCalledOnce();

  act(() => {
    toaster.success("Draft applied", { description: "Wider wings", duration: Infinity });
    toaster(<strong>View restored</strong>, { data: { author: "person" }, duration: Infinity });
  });
  expect(
    screen.getByText("Draft applied").closest("[data-slot='toast']")?.getAttribute("data-type"),
  ).toBe("success");
  expect(screen.getByRole("button", { name: "Dismiss Draft applied" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Dismiss View restored" })).toBeTruthy();
  const accessibility = await axe.run(container, {
    rules: { "color-contrast": { enabled: false } },
  });
  expect(accessibility.violations.map((violation) => violation.id)).toEqual([]);
  act(() => {
    toaster.dismiss();
  });
});

test("cancelled agent edits leave each control unchanged", { timeout: 10_000 }, async () => {
  const prevented = vi.fn();
  function refuse(
    label: string,
    value: string | number | boolean,
    details: { source: string; cancel: () => void },
  ) {
    prevented(label, value, details.source);
    if (details.source === "agent") details.cancel();
  }

  render(
    <main data-workshop-theme>
      <TextField
        label="Alternate name"
        defaultValue="Mosswing"
        onValueChange={(value, details) => refuse("name", value, details)}
      />
      <ValueSlider
        label="Alternate length"
        defaultValue={32}
        onValueChange={(value, details) => refuse("length", value, details)}
      />
      <SwitchField
        label="Show landmarks"
        onCheckedChange={(value, details) => refuse("landmarks", value, details)}
      />
    </main>,
  );

  await act(async () => {
    await agent.act({ steps: [{ ref: "Alternate name", action: "setValue", args: ["Fernwing"] }] });
    await agent.act({ steps: [{ ref: "Alternate length", action: "setValue", args: [54] }] });
    await agent.act({ steps: [{ ref: "Show landmarks", action: "setChecked", args: [true] }] });
  });

  expect(prevented).toHaveBeenCalledWith("name", "Fernwing", "agent");
  expect(prevented).toHaveBeenCalledWith("length", 54, "agent");
  expect(prevented).toHaveBeenCalledWith("landmarks", true, "agent");
  expect(screen.getByRole("textbox", { name: "Alternate name" })).toHaveProperty(
    "value",
    "Mosswing",
  );
  expect(screen.getByRole("slider", { name: "Alternate length" })).toHaveProperty("value", "32");
  expect(screen.getByRole("switch", { name: "Show landmarks" }).getAttribute("aria-checked")).toBe(
    "false",
  );
});

test("the toast close button dismisses a persistent toast", () => {
  const toaster = createToaster();
  render(<WorkshopToasts toaster={toaster} />);
  act(() => {
    toaster.info("Camera ready", { duration: Infinity });
  });
  fireEvent.click(screen.getByRole("button", { name: "Dismiss Camera ready" }));
  expect(screen.queryByText("Camera ready")).toBeNull();
});

test.each([
  "Default label",
  "Exporting",
  "Generating",
  "Shuffling",
  "Preparing fit",
  "Preparing brief",
  "Inspecting",
])("%s shows busy feedback through slow work and clears it on finish", async (label) => {
  const { session, store, personEvent } = await sessionFixture(character("feline-worker"));
  vi.useFakeTimers();
  try {
    let finish: (() => void) | undefined;
    const work = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finish = () => resolve(true);
        }),
    );
    const customBusyLabel = label === "Default label" ? undefined : label + "\u2026";
    const busyLabel = customBusyLabel ?? "Applying\u2026";
    render(
      <ActionButton
        {...(customBusyLabel ? { busyLabel: customBusyLabel } : {})}
        onClick={(event) => {
          void session.runEdit(work, { event: event.nativeEvent, busyLabel }, false);
        }}
      >
        Run action
      </ActionButton>,
    );
    const button = screen.getByRole("button", { name: "Run action" });
    const reserve = button.querySelector("[data-workshop-action-copy]");
    const icon = button.querySelector("[data-workshop-action-icon]");
    expect(reserve?.getAttribute("data-workshop-action-reserve")).toBe(busyLabel);
    expect(icon).not.toBeNull();
    fireEvent(button, personEvent(createEvent.click(button)));
    const pending = screen.getByRole("button", { name: "Run action" });
    expect(pending.textContent).not.toContain(busyLabel);
    expect(pending.hasAttribute("data-pending")).toBe(true);
    fireEvent.click(pending);
    expect(work).toHaveBeenCalledOnce();
    await act(async () => vi.advanceTimersByTimeAsync(999));
    expect(store.read().operations).toEqual([]);
    expect(pending.textContent).not.toContain(busyLabel);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(store.read().operations[0]?.label).toBe(busyLabel);
    expect(pending.textContent).toContain(busyLabel);
    expect(pending.querySelector("[data-workshop-action-copy]")).toBe(reserve);
    expect(pending.querySelector("[data-workshop-action-icon]")).toBe(icon);
    expect(icon?.querySelector("[data-workshop-spinner]")).not.toBeNull();
    await act(async () => finish?.());
    expect(store.read().operations).toEqual([]);
    expect(pending.hasAttribute("data-pending")).toBe(true);
    expect(pending.textContent).toContain(busyLabel);
    await act(async () => vi.advanceTimersByTimeAsync(400));
    expect(pending.textContent).not.toContain(busyLabel);
    expect(
      screen.getByRole("button", { name: "Run action" }).querySelector("[data-workshop-done]"),
    ).not.toBeNull();
  } finally {
    session.dispose();
    vi.useRealTimers();
  }
});

test("opening a panel or drawing direction does not show completion", async () => {
  const { session, personEvent } = await sessionFixture(character("feline-worker"));
  try {
    render(
      <ActionButton
        onClick={(event) => session.runEdit(() => {}, { event: event.nativeEvent }, false)}
      >
        Limbs
      </ActionButton>,
    );
    const button = screen.getByRole("button", { name: "Limbs" });
    await act(async () => {
      fireEvent(button, personEvent(createEvent.click(button)));
    });
    expect(button.querySelector("[data-workshop-done]")).toBeNull();
  } finally {
    session.dispose();
  }
});

test("unavailable controls describe visible reasons including an external toolbar slot", () => {
  render(
    <>
      <ChoiceField
        label="Colour"
        items={["Blue"]}
        value="Blue"
        onChange={() => {}}
        disabled
        reason="Create a character."
      />
      <SwitchField label="Mirror" disabled reason="Select a part." />
      <TextField label="Name" disabled reason="Open a file." />
      <ValueSlider label="Width" disabled reason="Choose a body plan." />
      <SegmentedField
        label="Shading"
        items={["Studio", "Clay"]}
        disabled
        reason="Load a character."
      />
      <MenuButton label="Camera" disabled reason="Open the viewport.">
        <ActionButton>Front</ActionButton>
      </MenuButton>
      <ActionButton disabled reasonTarget="export-reason" reason="Save the project.">
        Export GLB
      </ActionButton>
      <ReasonSlot id="export-reason">Save the project.</ReasonSlot>
    </>,
  );
  for (const [role, label, reason] of [
    ["combobox", "Colour", "Create a character."],
    ["switch", "Mirror", "Select a part."],
    ["textbox", "Name", "Open a file."],
    ["slider", "Width", "Choose a body plan."],
    ["radiogroup", "Shading", "Load a character."],
    ["button", "Camera", "Open the viewport."],
    ["button", "Export GLB", "Save the project."],
  ] as const) {
    const control = screen.getByRole(role, { name: label, description: reason });
    expect(control.hasAttribute("data-unavailable"), label).toBe(true);
    expect(screen.getByText(reason).hidden).toBe(false);
  }
});

test("a split button shares its action reason and can derive one from disabled variants", () => {
  const onSelect = vi.fn();
  const variant = { value: "selection", label: "Selected part", onSelect };
  const { rerender } = render(
    <SplitButton
      action={{ children: "Shuffle", disabled: true, reason: "Create a character." }}
      label="Shuffle scope"
      variants={[variant]}
    />,
  );
  const action = screen.getByRole("button", {
    name: "Shuffle",
    description: "Create a character.",
  });
  const trigger = screen.getByRole("button", {
    name: "Shuffle scope",
    description: "Create a character.",
  });
  expect(trigger).toHaveProperty("disabled", true);
  expect(trigger.hasAttribute("data-unavailable")).toBe(true);
  expect(trigger.getAttribute("aria-describedby")).toBe(action.getAttribute("aria-describedby"));
  expect(screen.getByText("Create a character.").hidden).toBe(false);

  rerender(
    <SplitButton
      action={{ children: "Shuffle" }}
      label="Shuffle scope"
      variants={[{ ...variant, disabled: true, reason: "Select a part." }]}
    />,
  );
  expect(screen.getByRole("button", { name: "Shuffle" })).toHaveProperty("disabled", false);
  expect(
    screen.getByRole("button", { name: "Shuffle scope", description: "Select a part." }),
  ).toHaveProperty("disabled", true);
  expect(screen.getByText("Select a part.").hidden).toBe(false);
});

test("an empty disabled reason is a programming error", () => {
  expect(() => disabledWith("")).toThrow("A disabled reason cannot be empty.");
  expect(() => disabledWith(" ")).toThrow("A disabled reason cannot be empty.");
});

test("a split button announces checked choices in each group and marks draft values", () => {
  const scopeChanged = vi.fn();
  const strengthChanged = vi.fn();
  render(
    <SplitButton
      defaultOpen
      action={{ children: "Shuffle body", "aria-description": "Head · Subtle strength · Draft" }}
      label="Shuffle scope and strength"
      groups={[
        {
          label: "Scope",
          value: "head",
          draft: true,
          items: [
            { value: "body", label: "Whole creature" },
            { value: "head", label: "Head" },
          ],
          onChange: scopeChanged,
        },
        {
          label: "Strength",
          value: "subtle",
          items: [
            { value: "subtle", label: "Subtle" },
            { value: "radical", label: "Radical" },
          ],
          onChange: strengthChanged,
        },
      ]}
    />,
  );
  const head = screen.getByRole("menuitemradio", { name: "Head", checked: true });
  expect(head.dataset["state"]).toBe("draft");
  expect(screen.getByText("Draft").hidden).toBe(false);
  expect(screen.getByRole("menuitemradio", { name: "Subtle", checked: true })).toBeTruthy();
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Radical", checked: false }));
  expect(strengthChanged).toHaveBeenCalledWith("radical", expect.any(Object));
  expect(scopeChanged).not.toHaveBeenCalled();
});

test("the draft bar reports a failed accept and keeps its alert visible during a retry", async () => {
  const message = "This draft no longer matches the current character.";
  const accept = vi.fn().mockRejectedValueOnce(new Error(message)).mockResolvedValueOnce(false);
  const reportError = vi.fn();
  const bar = (error?: string) => (
    <DraftBar
      title="Draft"
      author="Atlas"
      summary="Rename head"
      acceptError={error}
      onAccept={accept}
      onAcceptError={reportError}
      onAdjust={() => {}}
    />
  );
  const { rerender } = render(bar());
  const draft = () => within(screen.getByRole("region", { name: "Draft from Atlas" }));
  const button = screen.getByRole("button", { name: "Accept draft" });
  await act(async () => {
    fireEvent.click(button);
  });
  expect(reportError).toHaveBeenCalledWith(message);
  rerender(bar(message));
  const alert = draft().getByRole("alert");
  expect(alert.textContent).toContain(message);
  await act(async () => {
    fireEvent.click(button);
  });
  expect(accept).toHaveBeenCalledTimes(2);
  expect(draft().getByRole("alert")).toBe(alert);

  rerender(bar());
  expect(draft().queryByRole("alert")).toBeNull();
});

test("shown operation progress stays readable after a quick finish", async () => {
  vi.useFakeTimers();
  try {
    const { rerender } = render(
      <OperationStrip
        operations={[
          {
            id: "test-operation",
            label: "Preparing fit",
            startedAt: performance.now(),
            shownAt: performance.now(),
            cancel: vi.fn(),
          },
        ]}
      />,
    );
    expect(screen.getByRole("progressbar", { name: "Preparing fit" })).toBeTruthy();
    await act(() => vi.advanceTimersToNextFrame());
    rerender(<OperationStrip operations={[]} />);
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(399));
    expect(screen.getByRole("progressbar", { name: "Preparing fit" })).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(screen.queryByRole("progressbar")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test("a restarted operation gets its own minimum visible time", async () => {
  vi.useFakeTimers();
  try {
    const progress = { id: "preview", label: "Preparing preview", startedAt: 0, shownAt: 0 };
    const { rerender } = render(<OperationStrip operations={[progress]} />);
    await act(() => vi.advanceTimersToNextFrame());
    await act(async () => vi.advanceTimersByTimeAsync(256));
    rerender(<OperationStrip operations={[{ ...progress, startedAt: performance.now() }]} />);
    await act(() => vi.advanceTimersToNextFrame());
    rerender(<OperationStrip operations={[]} />);
    await act(async () => vi.advanceTimersByTimeAsync(399));
    expect(screen.getByRole("progressbar", { name: "Preparing preview" })).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(screen.queryByRole("progressbar")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
