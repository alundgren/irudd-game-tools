import { poseClipName, type ElbowDirection, type PoseTool, type PoseScope } from "@irudd/character";
import { currentCreature } from "@irudd/character/creature";
import { motionPoses, type CharacterDocument } from "@irudd/document";
import type { EditorViewport } from "../viewport.js";

export function createMotionControls(viewport: EditorViewport) {
  let docId: string | undefined;
  let clip = "";
  let bones = false;
  let joint = "";
  let tool: PoseTool = "rotate";
  let scope: PoseScope = "one";
  let plant: boolean | undefined;
  let version = 0;
  let document: CharacterDocument | undefined;
  let choice: ReturnType<ReturnType<NonNullable<EditorViewport["motion"]>["posing"]>["choose"]>;
  const listeners = new Set<() => void>();
  const update = () => {
    version++;
    listeners.forEach((listener) => listener());
  };
  const saved = () => (document ? (motionPoses.read(document.features)?.poses ?? []) : []);
  const moving = () =>
    !!viewport.motion?.clips.some(({ name }) => name === clip) &&
    !saved().some(({ name }) => poseClipName(name) === clip);
  const posing = () => viewport.motion?.posing(!!document && !!currentCreature(document));
  const attach = () => {
    const session = joint ? posing() : undefined;
    const current = session?.choose(joint, tool, scope, plant);
    choice = current;
    if (!current) {
      viewport.poseJoint("", "rotate");
      return;
    }
    tool = current.tool;
    scope = current.scope;
    plant = current.plant;
    if (tool !== "reach") viewport.pickingSurface = false;
    viewport.poseJoint(joint, tool === "rotate" ? "rotate" : "translate", session);
  };
  const selectJoint = (value: string) => {
    const preview = viewport.motion;
    if (!preview?.rig.bindings.has(value) || preview.playing) return;
    joint = value;
    bones = true;
    viewport.showJoints(true);
    attach();
    update();
  };
  const adjacentJoint = (direction: "parent" | "child") => {
    const bindings = viewport.motion?.rig.bindings;
    const bone = bindings?.get(joint)?.bone;
    if (!bone || !bindings) return;
    let parent = bone.parent;
    if (direction === "parent") {
      while (parent) {
        const match = [...bindings].find(([, binding]) => binding.bone === parent);
        if (match) return match[0];
        parent = parent.parent;
      }
      return;
    }
    return [...bindings].find(([, binding]) => binding.bone.parent === bone)?.[0];
  };
  return {
    sync(doc: CharacterDocument | undefined, test: boolean) {
      document = doc;
      if (doc?.id !== docId) {
        docId = doc?.id;
        clip = "";
        joint = "";
        bones = false;
        tool = "rotate";
        scope = "one";
        plant = undefined;
      }
      if (!test || !doc || !viewport.shows(doc)) {
        viewport.closeMotion();
        viewport.request();
        update();
        return;
      }
      const preview = viewport.preview();
      if (!preview) return;
      if (!["Rest", "Fitting pose", ...preview.clips.map(({ name }) => name)].includes(clip))
        clip =
          preview.clips.find(
            ({ name }) => !saved().some((pose) => poseClipName(pose.name) === name),
          )?.name ?? "Rest";
      if (!preview.rig.bindings.has(joint)) joint = "";
      preview.select(clip);
      viewport.showJoints(bones);
      viewport.onMotionFrame = update;
      viewport.onPoseChange = update;
      viewport.onJointPick = selectJoint;
      attach();
      viewport.request();
      update();
    },
    read: () => version,
    guidesRead: () =>
      JSON.stringify([bones, joint, tool, viewport.motion?.playing, !!viewport.motion]),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get: () => ({
      preview: viewport.motion,
      clip,
      bones,
      joint,
      tool,
      scope,
      plant,
      choice,
      moving: moving(),
      session: posing(),
      saved: saved(),
      picking: viewport.pickingSurface,
    }),
    changeClip(value: string) {
      clip = value;
      viewport.motion?.select(value);
      attach();
      viewport.request();
      update();
    },
    play() {
      const preview = viewport.motion;
      if (!preview || !moving()) return;
      if (!preview.playing && preview.time >= 1) preview.seek(0);
      preview.playing = !preview.playing;
      viewport.showJoints(bones);
      if (preview.playing) viewport.frameMotion();
      viewport.request();
      update();
    },
    setLoop(loop: boolean) {
      if (!viewport.motion) return;
      viewport.motion.loop = loop;
      update();
    },
    setSpeed(speed: number) {
      if (!viewport.motion) return;
      viewport.motion.speed = speed;
      update();
    },
    seek(value: number) {
      const preview = viewport.motion;
      if (!preview || !moving()) return;
      preview.playing = false;
      preview.seek(value);
      viewport.showJoints(bones);
      viewport.request();
      update();
    },
    showJoints(value: boolean) {
      bones = value;
      viewport.showJoints(value);
      update();
    },
    selectJoint,
    adjacentJoint,
    stepJoint(direction: "parent" | "child") {
      if (!viewport.jointsVisible()) return;
      const next = adjacentJoint(direction);
      if (next) selectJoint(next);
    },
    previewJoint(key?: string) {
      viewport.previewJoint(key);
    },
    tool(value: PoseTool) {
      tool = value;
      attach();
      update();
    },
    scope(value: PoseScope) {
      scope = value;
      attach();
      update();
    },
    plant(value: boolean) {
      plant = value;
      attach();
      update();
    },
    pick() {
      viewport.pickingSurface = !viewport.pickingSurface;
      viewport.showJoints(bones);
      update();
    },
    face(expression: string, strength: number, x: number, y: number) {
      viewport.motion?.setFace(expression, strength, x, y);
      viewport.request();
      update();
    },
    elbow(direction: ElbowDirection, roll: number) {
      const session = posing();
      if (!session) return;
      session.elbow = direction;
      session.roll = roll;
      session.reguide();
      viewport.request();
      update();
    },
    adjust(axis: "x" | "y" | "z", amount: number) {
      const session = posing(),
        preview = viewport.motion;
      if (!session || !preview || preview.playing) return;
      if (amount) session.nudge(axis, amount);
      else session.relax();
      viewport.request();
      update();
    },
    undo() {
      posing()?.undo();
      attach();
      update();
    },
  };
}
