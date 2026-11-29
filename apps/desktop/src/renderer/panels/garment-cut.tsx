import {
  armAccess,
  armAccessOptions,
  finishes,
  type Finish,
  type MantleCut,
} from "@irudd/document";
import { traceSkirt } from "@irudd/character";
import { ActionButton } from "../ui/controls.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { useCoreForm } from "./core-form.js";
import { CoreSection } from "./core-form-model.js";
import { MarkingPicture, useMarkingPicture } from "./marking-picture.js";
import { useCoreEdit } from "./core-edit.js";

export function GarmentCutFields({
  cut,
  color,
  surface,
  apply,
}: {
  cut: MantleCut;
  color: string;
  surface: Finish;
  apply: (next: MantleCut, color: string, finish: Finish) => readonly object[];
}) {
  const { state } = useWorkshopWindow();
  const { section, edit } = useCoreForm(() => {}, String(state.inspect?.revision));
  const f = section("Cut");
  const fabric = f.color("Fabric colour", color);
  const finish = f.choose("Finish", finishes, surface);
  const amount = f.numeric;
  const drop = amount("Drop (m)", cut.drop, 0.025, 8, 0.005),
    flare = amount("Flare", cut.flare, 0.65, 2.2, 0.01),
    folds = amount("Folds", cut.folds, 0, 24, 1);
  let shape: () => MantleCut;
  if (cut.kind === "Skirt") {
    const pleats = amount("Pleats", cut.pleats ?? 0, 0, 24, 1),
      depth = amount("Pleat depth", cut.pleatDepth ?? 0.14, 0, 0.35, 0.01);
    const clearance = amount(
      "Waist clearance (mm)",
      (cut.waistClearance ?? 0.007) * 1000,
      0,
      60,
      0.1,
    );
    const bias = amount("Bias", cut.bias, -1, 1, 0.01),
      gather = amount("Gather", cut.gather, 0, 0.3, 0.01);
    const tiers = amount("Tiers", cut.tiers, 0, 6, 1),
      train = amount("Train (m)", cut.train, 0, 2, 0.01);
    shape = () => ({
      ...cut,
      pleats: pleats(),
      pleatDepth: depth(),
      waistClearance: clearance() / 1000,
      bias: bias(),
      gather: gather(),
      tiers: tiers(),
      train: train(),
    });
  } else {
    const opening = amount("Front opening (degrees)", cut.opening, 2, 150, 1);
    const access = f.choose("Arm access", armAccessOptions, armAccess(cut));
    shape = () => ({ ...cut, opening: opening(), armAccess: access() });
  }

  f.action("Adjust cut", () =>
    edit("Adjust garment cut", () =>
      apply({ ...shape(), drop: drop(), flare: flare(), folds: folds() }, fabric(), finish()),
    ),
  );
  return (
    <div className="core-fields">
      {f.rows}
      {cut.kind === "Skirt" && (
        <CoreSection title="Waist-to-hem tracing">
          <SkirtOutline apply={(outline) => apply({ ...cut, outline }, color, surface)} />
        </CoreSection>
      )}
    </div>
  );
}

function SkirtOutline({
  apply,
}: {
  apply: (outline: ReturnType<typeof traceSkirt>) => readonly object[];
}) {
  const photo = useMarkingPicture(96, true);
  const { ops } = useCoreEdit();
  return (
    <>
      <p>Mark the waist centre, waist edge and points down one side to the hem.</p>
      <MarkingPicture label="Pattern reference" picture={photo} blank />
      <ActionButton
        disabled={photo.marks.length < 3}
        reason="Place at least three marks first."
        title={photo.marks.length < 3 ? "Mark at least three points to apply" : undefined}
        onClick={(event) =>
          void ops(event.nativeEvent, "Apply skirt outline", () =>
            apply(traceSkirt(photo.marks.map(([u, v]) => [u * photo.width, v * photo.height]))),
          )
        }
      >
        Apply outline
      </ActionButton>
    </>
  );
}
