import { useCoreEdit } from "./core-edit.js";
import { useActField, useActInput } from "../act-field.js";
import { useMemo, useState, useSyncExternalStore } from "react";
import { bendElbow, poseClipName, recutSleeves, type ElbowDirection } from "@irudd/character";
import { humanAdultId } from "@irudd/character/human";
import { motionHold, motionPoses } from "@irudd/document";
import { runCommand } from "../commands.js";
import {
  ActionButton,
  MenuButton,
  SwitchField,
  TextField,
  ValueSlider,
  ChoiceField,
} from "../ui/controls.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { ColorField, NumberField } from "./core-fields.js";
import { jointNames } from "../joint-names.js";

const poseTools = [
  { value: "rotate", label: "Rotate" },
  { value: "translate", label: "Move" },
  { value: "reach", label: "Guide wrist" },
  { value: "tip", label: "Guide limb tip" },
] as const;
const elbowDirections = [
  { value: "original", label: "Along existing bend" },
  { value: "clear", label: "Give other arms room" },
  { value: "down", label: "Toward floor" },
  { value: "left", label: "Character left" },
  { value: "right", label: "Character right" },
  { value: "back", label: "Toward back" },
] as const;

const subscribeNone = () => () => {};
const zero = () => 0;
function useMotion() {
  const context = useWorkshopWindow();
  const motion = context.editor?.motion;
  useSyncExternalStore(motion?.subscribe ?? subscribeNone, motion?.read ?? zero);
  return { ...context, motion, playback: motion?.get() };
}

export function MotionTransport() {
  const context = useMotion();
  const { state, registry, session, playback, motion } = context;
  const command = registry.read().find(({ id }) => id === "play");
  const preview = playback?.preview;
  const adult = state.document?.generation?.generator === humanAdultId;
  const reason = preview?.clips.length
    ? "Choose a moving clip first."
    : "Open a character with motion clips.";
  const items = [
    { value: "Rest", label: adult ? "Standing" : "Rest" },
    ...(preview?.clips.map(({ name }) => ({ value: name, label: name })) ?? []),
  ];
  return (
    <div className="shell-moves core-transport" role="toolbar" aria-label="Transport">
      {motion && playback && (
        <ChoiceField
          label="Pose or clip"
          items={items}
          value={playback.clip}
          onChange={(value) => motion.changeClip(value)}
        />
      )}
      <ActionButton
        tier={1}
        tone="primary"
        disabled={!playback?.moving}
        reason={reason}
        onClick={(event) => {
          if (command) void runCommand(command, context, session, { event: event.nativeEvent });
        }}
      >
        {playback?.preview?.playing ? "Pause motion" : "Play motion"}
      </ActionButton>
      <ValueSlider
        label="Clip time"
        value={playback?.preview?.time ?? 0}
        min={0}
        max={1}
        step={0.001}
        format={(fraction) => `${(fraction * (preview?.duration ?? 0)).toFixed(2)} s`}
        disabled={!playback?.moving}
        reason={reason}
        onValueChange={(value) => motion?.seek(value)}
      />
    </div>
  );
}

export function MotionClips() {
  const context = useMotion();
  const { motion, playback, registry, session } = context;
  const player = registry.read().find(({ id }) => id === "check-file");
  const playerReason = player?.unavailable?.(context);
  const preview = playback?.preview;
  if (!motion || !playback?.preview) return null;
  return (
    <div className="core-fields">
      <MenuButton label="Playback settings" text="Playback">
        <div className="core-playback-options">
          <SwitchField
            label="Loop"
            aria-label="Loop"
            checked={preview?.loop ?? true}
            onCheckedChange={(next) => motion?.setLoop(next)}
          />
          <ChoiceField
            label="Playback speed"
            items={["0.25", "0.5", "1", "1.5", "2"].map((value) => ({ value, label: `${value}×` }))}
            value={String(preview?.speed ?? 1)}
            onChange={(speed) => motion?.setSpeed(Number(speed))}
          />
        </div>
        {player && (
          <ActionButton
            size="hud"
            yoursOnly={player.exposure === "person"}
            disabled={!!playerReason}
            reason={playerReason}
            onClick={(event) =>
              void runCommand(player, context, session, { event: event.nativeEvent })
            }
          >
            Player
          </ActionButton>
        )}
      </MenuButton>
    </div>
  );
}

export function MotionFace() {
  const { motion, playback } = useMotion();
  const preview = playback?.preview;
  if (!motion || !preview) return null;
  const expressions = [
    { value: "Rest", label: "Neutral" },
    ...["Blink", "Smile", "BrowLift"]
      .filter((name) => preview.morphs.has(name))
      .map((value) => ({
        value,
        label: value === "BrowLift" ? "Raise brows" : value,
      })),
  ];
  return (
    <div className="core-fields">
      {expressions.length > 1 && (
        <>
          <ChoiceField
            label="Expression"
            items={expressions}
            value={preview.expression}
            onChange={(value) => motion.face(value, preview.strength, ...preview.gaze)}
          />
          <ValueSlider
            label="Expression strength"
            min={0}
            max={1}
            step={0.001}
            value={preview.strength}
            onValueChange={(value) => motion.face(preview.expression, value, ...preview.gaze)}
          />
        </>
      )}
      {preview.morphs.has("LookLeft") && playback.clip !== "Gaze" && (
        <>
          <ValueSlider
            label="Horizontal gaze"
            min={-1}
            max={1}
            step={0.001}
            value={preview.gaze[0]}
            onValueChange={(value) =>
              motion.face(preview.expression, preview.strength, value, preview.gaze[1])
            }
          />
          <ValueSlider
            label="Vertical gaze"
            min={-1}
            max={1}
            step={0.001}
            value={preview.gaze[1]}
            onValueChange={(value) =>
              motion.face(preview.expression, preview.strength, preview.gaze[0], value)
            }
          />
          <ActionButton onClick={() => motion.face(preview.expression, preview.strength, 0, 0)}>
            Centre gaze
          </ActionButton>
        </>
      )}
    </div>
  );
}

export function PoseJoints() {
  const { editor, motion, playback } = useMotion();
  const [axis, setAxis] = useState<"x" | "y" | "z">("x");
  const [amount, setAmount] = useState(15);
  const preview = playback?.preview;
  const rig = preview?.rig;
  const joints = useMemo(
    () => (rig ? [...jointNames(rig)].map(([value, { label }]) => ({ value, label })) : []),
    [rig],
  );
  const joint = playback?.session;
  if (!editor || !motion || !playback || !preview || !joint) return null;
  const direction: ElbowDirection = joint.elbow;
  const roll = joint.roll;
  return (
    <div className="core-fields">
      <ChoiceField
        label="Joint"
        items={joints}
        value={playback.joint}
        placeholder="Pick a joint"
        disabled={preview.playing}
        reason="Pause motion to choose a joint."
        onChange={(value) => motion.selectJoint(value)}
      />
      {playback.choice && !preview.playing && (
        <>
          <ChoiceField
            label="Joint adjustment"
            items={poseTools.map((item) => {
              if (item.value === "reach" && !playback.choice?.canReach)
                return {
                  ...item,
                  disabled: true,
                  reason: "Select a joint that can guide a wrist.",
                };
              if (item.value === "tip" && !playback.choice?.canTip)
                return { ...item, disabled: true, reason: "Select a joint in a limb chain." };
              return item;
            })}
            value={playback.tool}
            onChange={(value) => {
              motion.tool(value);
              setAmount(value === "rotate" ? 15 : 0.025);
            }}
          />
          <ActionButton onClick={() => editor.viewport.setAngle("front")}>Front view</ActionButton>
          <ChoiceField
            label="Pose together"
            items={
              playback.choice?.scopes.map((value) => ({ value, label: joint.scopeLabel(value) })) ??
              []
            }
            value={playback.scope}
            disabled={(playback.choice?.scopes.length ?? 0) < 2}
            reason="Select a joint with matching joints to pose together."
            onChange={(value) => motion.scope(value)}
          />
          <SwitchField
            label="Keep the other feet planted"
            aria-label="Keep the other feet planted"
            checked={playback.plant ?? false}
            disabled={!playback.choice?.canPlant}
            reason="Select a leg joint that can keep the other feet planted."
            onCheckedChange={(value) => motion.plant(value)}
          />
          {playback.tool === "reach" && (
            <>
              <ActionButton aria-pressed={playback.picking} onClick={() => motion.pick()}>
                Choose a point on the model
              </ActionButton>
              <ChoiceField
                label="Point elbow"
                items={elbowDirections}
                value={direction}
                onChange={(value) => motion.elbow(value, roll)}
              />
              <NumberField
                label="Elbow turn in degrees"
                min={-180}
                max={180}
                step={1}
                value={roll}
                onValueChange={(value) => {
                  if (value !== null) motion.elbow(direction, value);
                }}
              />
            </>
          )}
          <ChoiceField
            label="Joint axis"
            items={[
              { value: "x", label: "X" },
              { value: "y", label: "Y" },
              { value: "z", label: "Z" },
            ]}
            value={axis}
            onChange={setAxis}
          />
          <NumberField
            label="Joint step (degrees or metres)"
            min={0.001}
            max={180}
            step={0.001}
            value={amount}
            onValueChange={(value) => value !== null && setAmount(value)}
          />
          <ActionButton onClick={() => motion.adjust(axis, -amount)}>Decrease joint</ActionButton>
          <ActionButton onClick={() => motion.adjust(axis, amount)}>Increase joint</ActionButton>
          <ActionButton onClick={() => motion.adjust(axis, 0)}>Relax joint</ActionButton>
          <ActionButton
            onClick={() => motion.undo()}
            disabled={!joint.undoable}
            reason="Make a pose edit first."
          >
            Undo pose edit
          </ActionButton>
          {joint.note && <output>{joint.note}</output>}
        </>
      )}
    </div>
  );
}

export function SavePose() {
  const { playback, motion, session } = useMotion();
  const { ops } = useCoreEdit();
  const [name, setName, draft] = useActInput(session, "");
  if (!playback?.preview) return null;
  const { preview, saved, clip } = playback;
  const pose = saved.find(({ name }) => poseClipName(name) === clip);
  let number = 1;
  while (saved.some(({ name }) => name.toLowerCase() === `pose ${number}`)) number++;
  const title = name || pose?.name || `Pose ${number}`;
  return (
    <div className="core-fields">
      <TextField
        label="Pose name"
        maxLength={60}
        value={title}
        data-state={draft}
        onValueChange={setName}
      />
      <ActionButton
        onClick={(event) =>
          void ops(
            event.nativeEvent,
            `Save pose ${title}`,
            () => {
              const label = title.trim();
              if (
                !label ||
                saved.some(
                  (item) => item !== pose && item.name.toLowerCase() === label.toLowerCase(),
                )
              )
                throw new Error("Choose a unique pose name.");
              const next = preview.capture(label, saved);
              return [
                {
                  op: "feature.set",
                  feature: motionPoses.id,
                  value: motionPoses.json({
                    poses: [...saved.filter(({ name }) => name !== pose?.name), next],
                  }),
                },
              ];
            },
            () => motion?.changeClip(poseClipName(title.trim())),
          )
        }
      >
        Save pose
      </ActionButton>
    </div>
  );
}

export function PoseArms() {
  const { editor, state, session } = useWorkshopWindow();
  const { ops, report } = useCoreEdit();
  const [armId, selectArm] = useState("");
  const [color, setColor, draft] = useActInput(session, "");
  const arms = editor?.viewport.arms() ?? [];
  const arm = arms.find(({ upper }) => upper.part.id === armId) ?? arms[0];
  const doc = state.document;
  const hold = useActField(session, arm?.upper.part.hold ?? false);
  if (!arm || !doc) return null;
  const part = arm.upper.part;
  function carry(checked: boolean) {
    return [
      {
        op: "feature.set",
        part: part.id,
        feature: motionHold.id,
        value: checked ? motionHold.json({}) : null,
      },
    ];
  }
  return (
    <div className="core-fields">
      <ChoiceField
        label="Segmented arm"
        items={arms.map(({ upper }) => ({ value: upper.part.id, label: upper.part.label }))}
        value={part.id}
        onChange={(value) => {
          selectArm(value);
          setColor("");
        }}
      />
      <ActionButton
        onClick={(event) => void ops(event.nativeEvent, "Bend elbow", () => [bendElbow(arm, 15)])}
      >
        Bend elbow
      </ActionButton>
      <ActionButton
        onClick={(event) => void ops(event.nativeEvent, "Open elbow", () => [bendElbow(arm, -15)])}
      >
        Open elbow
      </ActionButton>
      <SwitchField
        label="Hold carry pose"
        aria-label="Hold carry pose"
        checked={hold.value}
        data-state={hold.drafting ? "draft" : undefined}
        onCheckedChange={(value, details) => {
          if (hold.preview(value, details))
            void session
              .runDraftValue(
                (commit) => commit({ type: "edit", ops: carry(value) }, "Set arm carry pose"),
                details,
              )
              .catch(report);
          else if (details.event) void ops(details.event, "Set arm carry pose", () => carry(value));
        }}
      />
      <ColorField
        label="Sleeve colour"
        draft={draft}
        value={color || part.color}
        onChange={setColor}
      />
      <ActionButton
        disabled={!arm.upper.part.sweep || !arm.lower.part.sweep}
        reason="Select an arm with swept upper and lower pieces."
        onClick={(event) =>
          void ops(event.nativeEvent, "Recut arm sleeves", () =>
            recutSleeves(doc, arm, color || part.color),
          )
        }
      >
        Recut sleeves
      </ActionButton>
    </div>
  );
}
