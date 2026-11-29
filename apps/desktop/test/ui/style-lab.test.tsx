import { cleanup, render, screen } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, expect, test } from "vite-plus/test";
import { parseVariants } from "../../style-lab/registry.js";
import { ScreenFixture } from "../../style-lab/screens.js";

afterEach(cleanup);
const agent = createAgent();

test("the style lab exposes named controls and an editable character name", async () => {
  render(<ScreenFixture screen="A" capture={false} onNavigate={() => {}} />);
  const entries = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more");
  expect(entries.every((entry) => entry.label)).toBe(true);
  expect(entries.map((entry) => entry.label)).toEqual(
    expect.arrayContaining(["Character name", "Show grid", "Mirror edits", "Wingspan", "Shading"]),
  );

  const result = await agent.act({
    steps: [{ ref: "Character name", action: "setValue", args: ["New wings"] }],
  });
  expect(result.ok).toBe(true);
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Character name" }).value).toBe(
    "New wings",
  );
  expect(
    screen
      .getByRole("button", { name: "Export GLB", description: "Create a character first." })
      .hasAttribute("disabled"),
  ).toBe(true);
});

test("Face stays visible with an explanation when body is selected", () => {
  render(<ScreenFixture screen="C" capture={false} onNavigate={() => {}} />);
  const face = screen.getByRole("button", {
    name: "Face",
    description: "Select a figure head or traced face",
  });
  expect(face.hasAttribute("data-unavailable")).toBe(true);
  expect(face.hasAttribute("disabled")).toBe(true);
});

test("variant lists ignore unknown values and use a stable overlay order", () => {
  expect(parseVariants("")).toEqual([]);
  for (const level of ["painted-1", "painted-2", "painted-3"]) {
    expect(parseVariants(level)).toEqual([level]);
  }
  expect(parseVariants("painted-3, invalid,painted-2,painted-1,painted-3")).toEqual([
    "painted-1",
    "painted-2",
    "painted-3",
  ]);
});
