import {
  armChains,
  buildCharacter,
  clayMaterials,
  MotionPreview,
  PoseSession,
  type PoseChoice,
} from "@irudd/character";
import { humanAdultGenerator, postureStyleNames, seededHumanAdult } from "@irudd/character/human";
import { Bone, PerspectiveCamera, SkeletonHelper } from "three";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { jointNavigation } from "../../src/renderer/joint-navigation.js";
import { cameraPresets, type CameraAngle, type DisplayMode } from "../../src/renderer/viewport.js";
import { PartCommandButton } from "../../src/renderer/panels/core-parts.js";
import {
  MotionClips,
  MotionFace,
  MotionTransport,
  PoseArms,
  PoseJoints,
  SavePose,
} from "../../src/renderer/panels/motion.js";
import { PostureFields } from "../../src/renderer/panels/posture.js";
import { WorkshopViewport } from "../../src/renderer/workshop-viewport.js";
import * as desktopEditor from "../../src/renderer/editor.js";
import assert from "node:assert/strict";
import { cleanup, screen } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import {
  character,
  adultBody,
  generatedCharacter,
  viewportFixture,
  coreFixture,
} from "./core-fixture.js";

test("joint navigation traverses unbound bones and remembers every limb branch", () => {
  const root = new Bone();
  const binding = (bone: Bone) => ({
    bone,
    address: { part: null, station: 0 },
    position: bone.position.clone(),
    rotation: bone.quaternion.clone(),
  });
  const keys = ["Left leg", "Right leg", "Left wing", "Right wing", "Tail", "Head"];
  const rig = new Map([["Body", binding(root)]]);
  for (const key of keys) {
    const spacer = new Bone(),
      start = new Bone(),
      tip = new Bone();
    root.add(spacer);
    spacer.add(start);
    start.add(tip);
    rig.set(key, binding(start));
    rig.set(key + " tip", binding(tip));
  }
  const walk = jointNavigation(rig);
  let joint = walk.adjacent("Body", "child");
  const reached = [];
  for (const key of keys) {
    expect(joint).toBe(key);
    if (!joint) throw new Error("Missing limb.");
    const tip = walk.adjacent(joint, "child");
    expect(tip).toBe(key + " tip");
    expect(walk.adjacent(tip ?? "", "child")).toBeUndefined();
    walk.select(tip ?? "");
    expect(walk.adjacent(joint, "parent")).toBe("Body");
    expect(walk.adjacent("Body", "child")).toBe(joint);
    reached.push(tip);
    joint = walk.adjacent(joint, "next sibling");
  }
  expect(reached).toEqual(keys.map((key) => key + " tip"));
  expect(joint).toBe(keys[0]);
});

test("visibility detaches the gizmo and only an explicit joint choice can restore it", () => {
  const viewport = viewportFixture();
  const root = new Bone();
  const child = new Bone();
  root.add(child);
  const gizmo = new TransformControls(new PerspectiveCamera(), document.createElement("canvas"));
  const guides = new SkeletonHelper(root);
  Object.assign(viewport, {
    joints: guides,
    gizmo,
    request: vi.fn(),
    motion: { playing: false, rig: { bindings: new Map([["child", { bone: child }]]) } },
  });
  try {
    viewport.showJoints(true);
    expect(gizmo.object).toBeUndefined();
    viewport.poseJoint("child", "rotate");
    expect(gizmo.object).toBe(child);
    viewport.showJoints(false);
    expect(guides.visible).toBe(false);
    expect(gizmo.object).toBeUndefined();
    viewport.showJoints(true);
    expect(gizmo.object).toBe(child);
    assert.ok(viewport.motion);
    viewport.motion.playing = true;
    viewport.showJoints(true);
    expect(guides.visible).toBe(false);
    expect(gizmo.object).toBeUndefined();
    viewport.motion.playing = false;
    viewport.showJoints(true);
    expect(gizmo.object).toBe(child);
  } finally {
    gizmo.dispose();
    guides.dispose();
  }
});

test("segmented arms commit carry and sleeve changes through named controls", async () => {
  const doc = character("jointed-conductor");
  const built = buildCharacter(doc, { materials: clayMaterials() });
  const arms = armChains(built);
  assert.ok(arms.length > 1);
  const viewport = viewportFixture();
  Object.assign(viewport, { arms: () => arms });
  const core = await coreFixture(doc, viewport);
  try {
    core.render(<PoseArms />);
    const arm = arms[1];
    assert.ok(arm);
    await core.driveAct(
      [
        { ref: "Segmented arm", action: "setValue", args: [arm.upper.part.id] },
        { ref: "Bend elbow", action: "press" },
        { ref: "Open elbow", action: "press" },
        { ref: "Hold carry pose", action: "setChecked", args: [!arm.upper.part.hold] },
        { ref: "Sleeve colour", action: "setValue", args: ["#617081"] },
        { ref: "Recut sleeves", action: "press" },
      ],
      4,
    );
  } finally {
    built.dispose();
    core.session.dispose();
    cleanup();
  }
}, 8_000);

test("Display HUD changes shading, camera presets and focus through the session", async () => {
  const { StageContext } = await import("../../src/renderer/shell-header.js");
  const viewport = viewportFixture();
  let shading: DisplayMode = "studio";
  let angle: CameraAngle | null = null;
  let update = () => {};
  const setAngle = vi.fn((next: CameraAngle) => {
    angle = next;
    update();
  });
  const setDisplay = vi.fn((next: DisplayMode) => {
    shading = next;
    update();
  });
  const focus = vi.fn();
  Object.assign(viewport, {
    setAngle,
    setDisplay,
    focusSelection: focus,
    highlightPart: vi.fn(),
    setSelectionAuthor: vi.fn(),
    request: vi.fn(),
    subscribeFrame: () => () => {},
    cameraChoice: () => angle,
    sessionCamera: () => ({ shading }),
    subscribeHud: (sync: () => void) => {
      update = sync;
      return () => {};
    },
  });
  const core = await coreFixture(character("figure-42"), viewport);
  core.store.switchStage("refine");
  core.store.set({ selection: null });
  const mounted = vi.spyOn(desktopEditor, "mountEditor").mockReturnValue(core.editor);
  vi.spyOn(core.editor, "refreshDraftGhost").mockResolvedValue(undefined);
  try {
    const runtime = {
      editor: core.editor,
      registry: core.registry,
      session: core.session,
      state: core.store.read(),
      store: core.store,
    };
    core.render(
      <>
        <WorkshopViewport
          api={core.api}
          onEditor={() => {}}
          stageName="Refine"
          runtime={runtime}
          toolbar={null}
          overlay={null}
          commandButton={(id) => {
            const command = core.registry.read().find((entry) => entry.id === id);
            return command && <PartCommandButton command={command} key={id} />;
          }}
        />
        <StageContext
          runtime={runtime}
          commands={core.registry.read()}
          commandButton={() => null}
        />
      </>,
    );
    for (const mode of ["clay", "silhouette", "studio"] as const) {
      await core.drive("Shading", "setValue", [mode]);
      expect(setDisplay).toHaveBeenLastCalledWith(mode);
    }
    for (const preset of cameraPresets) {
      await core.drive("Camera angles", "press");
      await core.drive(`${preset.label} camera`, "press");
      expect(setAngle.mock.lastCall?.[0]).toBe(preset.angle);
    }
    await core.drive("Focus view", "press");
    expect(focus).toHaveBeenCalledOnce();
  } finally {
    mounted.mockRestore();
    core.session.dispose();
    cleanup();
  }
}, 30_000);

test("Test transport operates through the session without committing a person edit", async () => {
  const body = await adultBody();
  const doc = generatedCharacter(
    character("human-42").id,
    humanAdultGenerator(body),
    seededHumanAdult(body, 42),
  );
  const preview: unknown = Object.create(MotionPreview.prototype);
  assert.ok(preview instanceof MotionPreview);
  const pose: unknown = Object.create(PoseSession.prototype);
  assert.ok(pose instanceof PoseSession);
  const nudge = vi.fn();
  const relax = vi.fn();
  const poseUndo = vi.fn();
  const reguide = vi.fn();
  const frameMotion = vi.fn();
  const root = new Bone();
  const child = new Bone();
  root.add(child);
  Object.defineProperty(pose, "undoable", { value: true });
  Object.assign(pose, {
    elbow: "original",
    roll: 0,
    scopeLabel: (scope: PoseChoice["scope"]) =>
      scope === "pair"
        ? "Left and right"
        : scope === "kind"
          ? "All limbs of this kind"
          : "One joint",
    choose: (
      key: string,
      tool: PoseChoice["tool"],
      scope: PoseChoice["scope"],
      plant = false,
    ): PoseChoice => ({
      key,
      tool,
      scope,
      scopes: ["one", "pair", "kind"],
      canReach: true,
      canTip: true,
      canPlant: true,
      plant,
      guided: tool === "reach" || tool === "tip",
    }),
    nudge,
    relax,
    undo: poseUndo,
    reguide,
  });
  const seek = vi.fn((time: number) => {
    preview.time = time;
  });
  const setFace = vi.fn((expression: string, strength: number, x: number, y: number) => {
    Object.assign(preview, { expression, strength, gaze: [x, y] });
    viewport.onMotionFrame?.(preview.time);
  });
  Object.assign(preview, {
    clips: [{ name: "Walk" }],
    select: vi.fn(),
    playing: false,
    time: 0,
    loop: true,
    speed: 1,
    clip: { duration: 2 },
    expression: "Rest",
    strength: 1,
    gaze: [0, 0],
    morphs: new Map([
      ["Blink", 0],
      ["Smile", 1],
      ["BrowLift", 2],
      ["LookLeft", 3],
    ]),
    setFace,
    rig: {
      bindings: new Map([
        ["root", { bone: root, address: { part: null, station: 0 } }],
        ["child", { bone: child, address: { part: doc.parts[0]?.id, station: 0 } }],
      ]),
    },
    posing: () => pose,
    capture: (name: string) => ({ name, joints: [] }),
    seek,
  });
  const viewport = viewportFixture();
  Object.assign(viewport, {
    motion: preview,
    preview: () => preview,
    frameMotion,
    shows: () => true,
    showJoints: vi.fn(),
    request: vi.fn(),
    poseJoint: vi.fn(),
    setAngle: vi.fn(),
  });
  const core = await coreFixture(doc, viewport);
  core.editor.motion.sync(doc, true);
  try {
    core.render(
      <>
        <MotionClips />
        <MotionTransport />
        <MotionFace />
        <SavePose />
        <PoseJoints />
        <PostureFields />
        {core.registry
          .read()
          .flatMap((command) =>
            command.id === "generate-coat"
              ? [<PartCommandButton key={command.id} command={command} label="Try new look" />]
              : [],
          )}
      </>,
    );
    await core.drive("Pose or clip", "setValue", ["Walk"]);
    expect(core.editor.motion.get().joint).toBe("");
    expect(core.editor.motion.get().bones).toBe(false);
    expect(
      screen
        .getByRole("button", { name: "Playback settings" })
        .querySelector("[data-workshop-chevron]"),
    ).toBeTruthy();
    await core.drive("Play motion", "press");
    expect(preview.playing).toBe(true);
    expect(frameMotion).toHaveBeenCalledOnce();
    await core.drive("Pause motion", "press");
    expect(preview.playing).toBe(false);
    await core.drive("Clip time", "setValue", [0.25]);
    expect(seek).toHaveBeenCalledWith(0.25);
    expect(screen.getByText("0.50 s")).toBeTruthy();
    await core.driveAct(
      [
        { ref: "Playback settings", action: "setOpen", args: [true] },
        { ref: "Loop", action: "setChecked", args: [false] },
        { ref: "Playback speed", action: "setValue", args: ["1.5×"] },
        { ref: "Playback settings", action: "setOpen", args: [false] },
      ],
      0,
    );
    expect(preview.loop).toBe(false);
    expect(preview.speed).toBe(1.5);
    await core.drive("Pose name", "setValue", ["Lifted pose"]);
    await core.drive("Save pose", "press", undefined, 1);
    await core.drive("Expression", "setValue", ["Smile"]);
    await core.drive("Expression strength", "setValue", [0.6]);
    await core.drive("Horizontal gaze", "setValue", [-0.4]);
    await core.drive("Vertical gaze", "setValue", [0.2]);
    await core.drive("Centre gaze", "press");
    expect(setFace).toHaveBeenLastCalledWith("Smile", 0.6, 0, 0);
    const posture = postureStyleNames[0];
    assert.ok(posture);
    await core.drive("Standing posture", "setValue", [posture], 1);
    await core.drive("Posture control", "setValue", ["Forward lean"]);
    await core.drive("Forward lean", "setValue", [0.12], 1);
    await core.drive("New posture", "press", undefined, 1);
    await core.drive("Try new look", "press", undefined, 1);
    await core.drive("Joint", "setValue", ["child"]);
    await core.drive("Joint adjustment", "setValue", ["Guide limb tip"]);
    await core.drive("Joint adjustment", "setValue", ["Guide wrist"]);
    await core.drive("Front view", "press");
    await core.drive("Pose together", "setValue", ["Left and right"]);
    await core.drive("Pose together", "setValue", ["All limbs of this kind"]);
    await core.drive("Keep the other feet planted", "setChecked", [true]);
    await core.drive("Choose a point on the model", "press");
    for (const direction of [
      "Toward floor",
      "Character left",
      "Character right",
      "Toward back",
      "Along existing bend",
      "Give other arms room",
    ])
      await core.drive("Point elbow", "setValue", [direction]);
    await core.drive("Elbow turn in degrees", "setValue", [25]);
    await core.drive("Joint axis", "setValue", ["Y"]);
    await core.drive("Joint step (degrees or metres)", "setValue", [0.05]);
    await core.drive("Increase joint", "press");
    await core.drive("Decrease joint", "press");
    expect(nudge.mock.calls).toEqual([
      ["y", 0.05],
      ["y", -0.05],
    ]);
    await core.drive("Relax joint", "press");
    await core.drive("Undo pose edit", "press");
    expect(pose.roll).toBe(25);
    expect(reguide).toHaveBeenCalledTimes(7);
    expect(relax).toHaveBeenCalledOnce();
    expect(poseUndo).toHaveBeenCalledOnce();
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 30_000);
