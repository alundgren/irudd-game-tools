import { cleanup, fireEvent, getRoles, render, screen, within } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, expect, test } from "vite-plus/test";
import { storyIds, type StoryId } from "../../src/renderer/storybook/catalog.js";
import { StoryEntry } from "../../src/renderer/storybook/entries.js";

const control = ["default", "hover", "pressed", "focus-visible", "disabled"];
const required: Record<StoryId, readonly string[]> = {
  button: [
    ...control,
    "tier-1",
    "tier-2",
    "tier-3",
    "primary",
    "danger",
    "compact",
    "toolbar",
    "pending",
    "done",
  ],
  "split-button": [...control, "open"],
  dropdown: [...control, "open", "highlighted-item", "selected-item", "disabled-item", "draft"],
  "menu-button": [...control, "open", "controlled", "nested-controls"],
  toggle: [...control, "on", "off", "toolbar"],
  switch: [...control, "on", "off"],
  checkbox: [...control, "checked", "indeterminate"],
  segmented: [...control, "checked"],
  tabs: [...control, "selected", "joined-to-panel"],
  slider: [...control, "dragging", "draft"],
  "text-field": [...control, "placeholder", "invalid", "draft"],
  chip: [...control, "toggled"],
  "static-tag": ["default"],
  disclosure: [...control, "open"],
  "message-bar": ["update", "info", "warning", "error"],
  toast: ["success", "info", "warning", "error", "loading", "default", "close"],
  "reason-slot": ["visible"],
  presence: ["person", "agent-working", "offline"],
  "draft-bar": ["draft"],
  pin: control,
  "selection-identity": ["selected"],
  "selection-mark": ["default"],
  "operation-strip": ["determinate", "indeterminate", "timing"],
  chevron: ["default"],
  banner: ["error"],
  status: ["default"],
};

const interactive = new Set([
  "button",
  "checkbox",
  "combobox",
  "link",
  "listbox",
  "menuitem",
  "option",
  "radio",
  "slider",
  "switch",
  "tab",
  "textbox",
]);

const agent = createAgent();
afterEach(cleanup);

test.each(storyIds)("%s renders its required states and names its controls", (id) => {
  const { container } = render(<StoryEntry id={id} />);
  const states = [...container.querySelectorAll("[data-story-state]")].map((element) =>
    element.getAttribute("data-story-state"),
  );
  expect(states).toHaveLength(required[id].length);
  expect(new Set(states)).toEqual(new Set(required[id]));
  const snapshot = agent.snapshot().filter((item) => !item.offPage && item.component !== "more");
  for (const item of snapshot) expect(item.label?.trim()).toMatch(/\S/);
  for (const [role, elements] of Object.entries(getRoles(container))) {
    if (!interactive.has(role)) continue;
    expect(within(container).getAllByRole(role, { name: /\S/ })).toEqual(elements);
  }
});

test("controlled menu keeps nested controls open and reports item activation", async () => {
  render(<StoryEntry id="menu-button" />);
  const trigger = screen.getByRole("button", { name: "Playback" });
  const menu = screen.getByRole("dialog", { name: "Playback" });
  fireEvent.click(within(menu).getByRole("combobox", { name: "Surface finish" }));
  fireEvent.click(await within(menu).findByRole("option", { name: "Chalk" }));
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(within(menu).getByRole("button", { name: "Loop preview" }));
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(within(menu).getByRole("button", { name: "Play clip" }));
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Open playback settings" }));
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
});
