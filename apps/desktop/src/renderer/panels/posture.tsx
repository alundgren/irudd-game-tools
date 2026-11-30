import { useCoreEdit } from "./core-edit.js";
import { useActField } from "../act-field.js";
import { useState } from "react";
import { adultWardrobeParams } from "@irudd/character";
import {
  drawPosture,
  mirrorPosture,
  postureAxes,
  postureRanges,
  postureStyleNames,
  postureStyles,
  type Posture,
} from "@irudd/character/human";
import { useWorkshopWindow } from "../workshop-context.js";
import { ActionButton, ValueSlider, ChoiceField } from "../ui/controls.js";
import { randomSeed } from "./core-fields.js";
import type { ActionSource, DocumentCommit } from "../window-session.js";

const labels = {
  weight: "Weight on right or left leg",
  hip: "Hip drop",
  lean: "Forward lean",
  slouch: "Slouch",
  twist: "Shoulder turn",
  shoulders: "Shoulder tilt",
  shrug: "Shrug",
  arms: "Arms hanging",
  elbows: "Elbow bend",
  hands: "Relaxed fingers",
  headTilt: "Head tilt",
  headTurn: "Head turn",
  chin: "Chin lift",
  feet: "Stance width",
  toes: "Toe angle",
  step: "Free foot placement",
  stride: "Walking stride",
  swing: "Walking arm swing",
  handAtWaist: "Hand on hip",
};

export function PostureFields() {
  const { editor, state, session } = useWorkshopWindow();
  const { report } = useCoreEdit();
  const [axis, setAxis] = useState<keyof typeof postureRanges>("weight");
  const doc = state.document;
  const params = doc && adultWardrobeParams(doc);
  const current = params?.posture;
  const [min, max, initial] = postureRanges[axis];
  const style = useActField(session, current ? (current.style ?? "Custom") : "Fitting pose");
  const setting = useActField(session, current?.[axis] ?? initial);
  if (!params) return null;
  const { posture: _posture, ...rest } = params;
  function apply(posture: Posture | undefined, details: ActionSource) {
    const action = async (commit: DocumentCommit, agent: boolean) => {
      const summary = "Adjust standing posture";
      if (
        (await commit(
          {
            type: "edit",
            summary,
            ops: [{ op: "generation.steer", params: posture ? { ...rest, posture } : rest }],
          },
          summary,
        )) &&
        !agent
      )
        editor?.motion.changeClip("Rest");
    };
    if (details.source === "agent") void session.runDraftValue(action, details).catch(report);
    else void session.runEdit(action, details).catch(report);
  }
  return (
    <div className="core-fields">
      <ChoiceField
        label="Standing posture"
        items={[
          "Fitting pose",
          ...postureStyleNames,
          ...(current && !current.style ? ["Custom"] : []),
        ]}
        value={style.value}
        draft={style.drafting ? "draft" : undefined}
        onChange={(value, details) => {
          style.preview(value, details);
          const name = postureStyleNames.find((style) => style === value);
          const preset = name && { style: name, ...postureStyles[name] };
          apply(preset && (current?.weight ?? 0) < 0 ? mirrorPosture(preset) : preset, details);
        }}
      />
      <ChoiceField
        label="Posture control"
        items={postureAxes.map((value) => ({ value, label: labels[value] }))}
        value={axis}
        onChange={setAxis}
      />
      <ValueSlider
        label={labels[axis]}
        min={min}
        max={max}
        step={0.01}
        value={setting.value}
        data-state={setting.drafting ? "draft" : undefined}
        onValueChange={(value, details) => {
          if (setting.preview(value, details)) apply({ ...current, [axis]: value }, details);
        }}
        onValueCommit={(value, details) => {
          if (details.source !== "agent") apply({ ...current, [axis]: value }, details);
        }}
      />
      <ActionButton
        onClick={(event) =>
          apply(drawPosture(randomSeed(), params.human), { event: event.nativeEvent })
        }
      >
        New posture
      </ActionButton>
      <ActionButton
        disabled={!current}
        reason="Change the posture first."
        onClick={(event) => current && apply(mirrorPosture(current), { event: event.nativeEvent })}
      >
        Mirror posture
      </ActionButton>
      <ActionButton
        disabled={current?.[axis] === undefined}
        reason="Change this posture value first."
        onClick={(event) => {
          const next = { ...current };
          delete next[axis];
          apply(next, { event: event.nativeEvent });
        }}
      >
        Reset posture control
      </ActionButton>
    </div>
  );
}
