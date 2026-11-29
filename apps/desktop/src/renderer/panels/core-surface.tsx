import {
  adultWardrobeParams,
  blendable,
  blendParts,
  bodyCoatPart,
  finishPart,
  paintParts,
  viewPart,
} from "@irudd/character";
import {
  creatureSkin,
  finishes,
  markingKinds,
  motionRoles,
  outfitRoles,
  type Part,
} from "@irudd/document";
import { fittedDetails } from "./detail-fit.js";
import { markControls } from "./face-marks.js";
import { CoreSection, seed } from "./core-form-model.js";
import { useCoreForm } from "./core-form.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { useState } from "react";

const groups = {
  surface: ["Body markings", "Shared skin"],
  partSurface: ["Material and roles", "Surface markings"],
  fit: [
    "Hand",
    "Rigid accessories",
    "Parent attachment",
    "Movable eyes",
    "Hair groom",
    "Guide strands",
  ],
  faceMarks: ["Face marks"],
} as const;

export function SurfacePanel({ group }: { group: keyof typeof groups }) {
  const { state } = useWorkshopWindow();
  return <SurfaceFields key={state.documentId} group={group} />;
}

function SurfaceFields({ group }: { group: keyof typeof groups }) {
  const { editor, state } = useWorkshopWindow();
  const { section, sections, edit } = useCoreForm(
    (part) => editor?.selectPart(part),
    `${state.inspect?.revision}:${state.selection}`,
  );
  const [markIndex, chooseMark] = useState(0);
  const doc = state.document;
  if (!doc) return null;
  const p = doc.parts.find(({ id }) => id === state.selection);
  const adult = adultWardrobeParams(doc);
  if (adult && group === "faceMarks")
    markControls(section("Face marks"), adult, markIndex, chooseMark, edit);
  const native = (part: Part) => !!adult && !!part.slot;
  const eligible = doc.parts.filter((part) => !native(part));
  const b = p && !native(p) ? viewPart(p) : undefined;
  const bodyParts = eligible.filter((part) => bodyCoatPart(viewPart(part)));
  const joined = eligible.filter((part) => viewPart(part).blend);
  if (p && b && group === "partSurface") {
    const f = section("Material and roles"),
      colour = f.color("Part colour", p.color),
      finish = f.choose("Surface finish", finishes, b.finish),
      region = f.choose("Clothing region", ["", ...outfitRoles], b.wear.role ?? ""),
      movement = f.choose("Movement role", ["", ...motionRoles], b.motion ?? "");
    f.commit("Apply material", () =>
      edit("Set material and roles", () => finishPart(p, colour(), finish(), region(), movement())),
    );
  }
  if (p && b && group === "fit") {
    if (editor && b.sweep && b.wear.role === "hand" && !b.hand)
      section("Hand").action("Fit palm and fingers", () =>
        edit("Fit hand", () => editor.viewport.fitHand(p)),
      );
    if (editor)
      fittedDetails(
        section,
        p,
        b,
        doc.parts,
        (face, pivot) => editor.viewport.accessoryAnchor(face, pivot),
        (id) => editor.viewport.fitEyes(id),
        edit,
      );
  }
  const partMarkings = group === "partSurface" && p && b && !b.piece && !b.mantle && !b.wing;
  if ((group === "surface" && eligible.length) || partMarkings) {
    const f = section(partMarkings ? "Surface markings" : "Body markings"),
      m = partMarkings ? b.markings : undefined;
    const kind = f.choose("Marking pattern", markingKinds, m?.kind ?? "Bands"),
      color = f.color("Marking colour", m?.color ?? "#573c38"),
      spacing = f.numeric("Mark spacing", m?.spacing ?? 0.2, 0.06, 0.8),
      coverage = f.numeric("Coverage", m?.coverage ?? 0.5, 0.1, 0.9),
      angle = f.numeric("Mark angle", m?.angle ?? 0, -180, 180, 1);
    const targets = () => (partMarkings ? [p] : bodyParts);
    function paint(roll: boolean) {
      return paintParts(targets(), {
        kind: kind(),
        color: color(),
        spacing: spacing(),
        coverage: coverage(),
        angle: angle(),
        seed: roll ? seed() : (m?.seed ?? seed()),
      });
    }
    f.commit("Apply markings", () => edit("Paint surface markings", () => paint(false)));
    f.action("Redraw markings", () => edit("Redraw markings", () => paint(true)));
    f.action("Clear markings", () =>
      edit("Clear surface markings", () => paintParts(targets(), null)),
    );
  }
  if (group === "surface" && eligible.length) {
    const f = section("Shared skin"),
      skin = creatureSkin.read(doc.features);
    const tint = f.color("Skin tint", skin?.tint ?? p?.color ?? "#b08566"),
      soft = f.numeric("Blend softness (mm)", (skin?.softness ?? 0.015) * 1000, 5, 45, 1),
      surface = f.choose("Skin texture", ["plain", "scales"] as const, skin?.surface ?? "plain");
    function appearance() {
      return {
        op: "feature.set",
        feature: creatureSkin.id,
        value: creatureSkin.json({ tint: tint(), softness: soft() / 1000, surface: surface() }),
      };
    }
    f.action(
      "Join body surfaces",
      () =>
        edit("Join organic body surfaces", () => [
          ...blendParts(bodyParts, true, joined),
          appearance(),
        ]),
      { enabled: bodyParts.length >= 2, reason: "Add at least two joinable body surfaces first." },
    );
    if (p && b && blendable(b))
      f.action(b.blend ? "Leave shared skin" : "Join shared skin", () =>
        edit("Change shared skin membership", () => [
          ...blendParts([p], !b.blend, joined),
          appearance(),
        ]),
      );
    f.commit("Apply skin appearance", () => edit("Adjust shared skin", () => [appearance()]), {
      enabled: joined.length > 0,
      reason: "Join body surfaces first.",
    });
    f.action(
      "Separate surfaces",
      () => edit("Separate organic surfaces", () => blendParts(joined, false)),
      { enabled: joined.length > 0, reason: "Join body surfaces first." },
    );
  }

  const labels: readonly string[] = groups[group];
  return sections
    .filter(({ title }) => labels.includes(title))
    .map(({ title, fields }) => (
      <CoreSection key={title} title={title} defaultOpen={state.inspectorSection?.item === title}>
        {fields.rows}
      </CoreSection>
    ));
}
