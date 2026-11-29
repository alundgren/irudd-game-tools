import {
  armourLooks,
  armourSet,
  defaultTailor,
  readTailor,
  tailorAdult,
  tailorLayer,
  tailorLimit,
  tailorPieces,
  type HumanAdultParams,
  type TailorLayer,
} from "@irudd/character/human";
import { useActField, useActInput } from "../act-field.js";
import { useWorkshopWindow } from "../workshop-context.js";
import type { ActionSource } from "../window-session.js";
import { ColorField, NumberField, randomSeed } from "./core-fields.js";
import { ChoiceField } from "../ui/controls.js";
import { useCoreEdit } from "./core-edit.js";
import { useCoreForm } from "./core-form.js";
import { CoreSection } from "./core-form-model.js";

type FieldSpec = (typeof tailorPieces)[string]["fields"][string];

function TailorField({
  spec,
  value,
  onChange,
}: {
  spec: FieldSpec;
  value: string | number;
  onChange: (value: string | number, source: ActionSource) => void;
}) {
  const { session } = useWorkshopWindow();
  const field = useActField(session, value);
  const draft = field.drafting ? "draft" : undefined;
  const change = (next: string | number, source: ActionSource) => {
    if (field.preview(next, source) || session.isTrusted(source.event)) onChange(next, source);
  };
  switch (spec.type) {
    case "choice":
      return (
        <ChoiceField
          label={spec.label}
          items={spec.options}
          value={String(field.value)}
          draft={draft}
          onChange={change}
        />
      );
    case "colour":
      return (
        <ColorField
          label={spec.label}
          value={String(field.value)}
          draft={draft}
          onChange={(next, source) => {
            if (/^#[0-9a-f]{6}$/i.test(next)) change(next, source);
          }}
        />
      );
    case "range":
      return (
        <NumberField
          label={spec.label}
          value={Number(field.value)}
          min={spec.min}
          max={spec.max}
          step={spec.step}
          draft={draft}
          onValueChange={(next, source) => {
            if (next !== null) change(next, source);
          }}
        />
      );
  }
}

export function TailoredPieces({ params }: { params: HumanAdultParams }) {
  const { state, session } = useWorkshopWindow();
  const { report } = useCoreEdit();
  const [index, select, selectionDraft] = useActInput(session, "0");
  const [armourSeed, setArmourSeed] = useActInput(session, 0);
  const { section, edit } = useCoreForm(() => {}, state.document?.id ?? "");
  if (params.style.cast) return <p>Choose Individual styling to tailor pieces.</p>;
  const layers = readTailor(params.style.tailor)?.layers ?? [];
  const selected = Math.min(Number(index), layers.length - 1);
  const layer = layers[selected];
  const operations = (next: readonly TailorLayer[]) => [
    { op: "generation.steer", params: tailorAdult(params, next) },
  ];
  const set = (next: readonly TailorLayer[], summary: string) =>
    edit(summary, () => operations(next));
  const f = section("Tailor");
  const look = f.choose("Armour set", armourLooks, "Light fantasy");
  const wear = (seed: number) => {
    setArmourSeed(seed);
    select("0");
    set(armourSet(seed, look()).layers, "Wear " + look() + " armour, variation " + seed);
  };
  f.action("Wear armour set", () => wear(armourSeed));
  f.action("Redraw armour set", () => wear(randomSeed() % 1000));
  if (!layer) {
    f.action("Tailor this outfit", () => {
      select("0");
      set(defaultTailor(params.style.clothColor).layers, "Tailor outfit");
    });
    return <div className="core-fields">{f.rows}</div>;
  }
  const piece = tailorPieces[layer.piece];
  if (!piece) return null;
  const items = layers.map(({ piece: name }, i) => ({
    value: String(i),
    label: i + 1 + ". " + (tailorPieces[name]?.label ?? name),
  }));
  const changes = section("Layers");
  function move(offset: number) {
    const next = [...layers];
    const to = selected + offset;
    next.splice(to, 0, ...next.splice(selected, 1));
    select(String(to));
    set(next, "Reorder tailored layers");
  }
  changes.action("Wear earlier", () => move(-1), {
    enabled: selected > 0,
    reason: "Select a later piece to wear it earlier.",
  });
  changes.action("Wear later", () => move(1), {
    enabled: selected < layers.length - 1,
    reason: "Select an earlier piece to wear it later.",
  });
  changes.action("Remove piece", () =>
    set(
      layers.filter((_, i) => i !== selected),
      "Remove " + piece.label,
    ),
  );
  const kind = changes.choose(
    "Piece to add",
    Object.entries(tailorPieces).map(([value, { label }]) => ({ value, label })),
    "top",
  );
  changes.action(
    "Add piece",
    () => {
      select(String(layers.length));
      set([...layers, tailorLayer(kind())], "Add " + kind());
    },
    { enabled: layers.length < tailorLimit, reason: "Remove a piece to add another." },
  );
  changes.action("Remove tailored pieces", () => set([], "Remove tailored pieces"));
  return (
    <div className="core-fields">
      {f.rows}
      <ChoiceField
        label="Tailored layer"
        value={String(selected)}
        items={items}
        draft={selectionDraft}
        onChange={select}
      />
      <CoreSection title="Layer details">
        {Object.entries(piece.fields).map(([key, spec]) => (
          <TailorField
            key={selected + ":" + key}
            spec={spec}
            value={layer[key] ?? spec.value}
            onChange={(next, source) => {
              const summary = "Change " + piece.label + " " + spec.label;
              void session
                .runEdit(
                  (commit) =>
                    commit(
                      {
                        type: "edit",
                        ops: operations(
                          layers.map((item, i) =>
                            i === selected ? { ...item, [key]: next } : item,
                          ),
                        ),
                      },
                      summary,
                    ),
                  source,
                )
                .catch(report);
            }}
          />
        ))}
      </CoreSection>
      {changes.rows}
    </div>
  );
}
