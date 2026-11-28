import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { createToaster } from "@ui-sdk/react/toast";
import { Toggle } from "@ui-sdk/react/toggle";
import axe from "axe-core";
import { afterEach, expect, test, vi } from "vite-plus/test";
import {
  ActionButton,
  SwitchField,
  TextField,
  ValueSlider,
} from "../../src/renderer/ui/controls.js";
import { DraftBar, Pin, PresenceChip, WorkshopToasts } from "../../src/renderer/ui/feedback.js";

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
        actions={
          <>
            <ActionButton data-agent-hidden tier={1} tone="primary" onClick={accept}>
              Accept draft
            </ActionButton>
            <ActionButton onClick={adjust}>Adjust draft</ActionButton>
            <ActionButton tier={3} tone="danger" onClick={discard}>
              Discard draft
            </ActionButton>
          </>
        }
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
  expect(screen.getByRole("region", { name: "Draft ready Atlas" }).dataset["state"]).toBe("draft");
  expect(screen.getByText("waiting for you")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Accept draft" }));
  expect(accept).toHaveBeenCalledOnce();

  act(() => {
    toaster.success("Draft applied", { description: "Wider wings", duration: Infinity });
  });
  expect(
    screen.getByText("Draft applied").closest("[data-slot='toast']")?.getAttribute("data-type"),
  ).toBe("success");
  const accessibility = await axe.run(container, {
    rules: { "color-contrast": { enabled: false } },
  });
  expect(accessibility.violations.map((violation) => violation.id)).toEqual([]);
  act(() => {
    toaster.dismiss();
  });
});
