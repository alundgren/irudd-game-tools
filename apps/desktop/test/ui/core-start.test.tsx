import { createAgent } from "@ui-sdk/react/agent";
import { Launchpad } from "../../src/renderer/panels/core-start.js";
import { act, cleanup, screen } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { character, adultBody, coreFixture } from "./core-fixture.js";

test("Start form choices and Create return draft requests", async () => {
  const doc = character("arched-glider");
  const core = await coreFixture(doc);
  try {
    const body = await adultBody();
    vi.spyOn(core.editor, "humanBody").mockReturnValue(body);
    const launch = core.render(<Launchpad />);
    await core.driveAct(
      [
        { ref: "Choose Figure", action: "press" },
        { ref: "Figure form", action: "setValue", args: ["Humanoid"] },
        { ref: "Figure archetype", action: "setValue", args: ["female"] },
        { ref: "Starting seed", action: "setValue", args: [27] },
        { ref: "Create figure", action: "press" },
      ],
      1,
    );
    await core.driveAct(
      [
        { ref: "Choose Human", action: "press" },
        { ref: "Adult archetype", action: "setValue", args: ["neutral"] },
        { ref: "Adult colour range", action: "setValue", args: ["Natural"] },
        { ref: "Create human", action: "press" },
      ],
      1,
    );
    await core.driveAct(
      [
        { ref: "Choose Creature", action: "press" },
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

test("the Start shelf opens examples and studies only from person input", async () => {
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
    core.render(<Launchpad />);
    act(() => screen.getByRole("button", { name: "Starters and studies" }).click());
    expect(
      createAgent()
        .snapshot()
        .some(({ label }) => label === "Open example form" || label === "Open study"),
    ).toBe(false);
    for (const label of ["Open example form", "Open study"]) {
      const button = screen.getByRole("button", { name: label });
      expect(button.querySelector("[data-workshop-lock]")).toBeNull();
      button.click();
      act(() => {
        button.dispatchEvent(core.personEvent("click"));
      });
    }
    expect(start.mock.calls).toEqual([
      ["shore-figure", undefined, undefined, undefined],
      ["marsh-study"],
    ]);
  } finally {
    core.session.dispose();
    cleanup();
  }
});
