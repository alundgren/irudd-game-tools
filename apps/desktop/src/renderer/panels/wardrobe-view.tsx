import {
  adultWardrobeParams,
  chooseWardrobe,
  fittedGarments,
  saveLook,
  savedLooks,
  styleGarment,
  wearLook,
  wornOutfit,
} from "@irudd/character";
import {
  characterAppearance,
  figureFinish,
  figureMantle,
  mantleCuts,
  outfitLayers,
  outfitLooks,
  outfitWardrobe,
  outfitWear,
  outfits,
  type CharacterDocument,
  type Json,
  type MantleCut,
  type Part,
} from "@irudd/document";
import { useActField, useActInput } from "../act-field.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { activeDraft } from "../window-state.js";
import { ChoiceField } from "../ui/controls.js";
import { useCoreEdit } from "./core-edit.js";
import { useCoreForm } from "./core-form.js";
import { CoreSection } from "./core-form-model.js";
import { GarmentCutFields } from "./garment-cut.js";
import { TailoredPieces } from "./tailored-pieces.js";

const feature = (id: string, value: Json, part?: string) => ({
  op: "feature.set",
  feature: id,
  value,
  ...(part ? { part } : {}),
});

function outfitOps(doc: CharacterDocument, next: CharacterDocument) {
  const ops: object[] = [];
  if (next.generation && doc.generation?.params !== next.generation.params)
    ops.push({ op: "generation.steer", params: next.generation.params });
  for (const id of [outfitWardrobe.id, outfitLayers.id, characterAppearance.id]) {
    const value = next.features[id];
    if (value !== undefined && value !== doc.features[id]) ops.push(feature(id, value));
  }
  return ops;
}

export function BaseOutfit() {
  const { state, session } = useWorkshopWindow();
  const { report } = useCoreEdit();
  const doc = state.document;
  const value = doc ? wornOutfit(doc) : outfits[0];
  const field = useActField(session, value);
  if (!doc) return null;
  const change = activeDraft(state)?.changes.find(
    ({ path }) => path[0] === "features" && path[1] === outfitWardrobe.id,
  );
  const pending =
    change?.after === undefined
      ? undefined
      : outfitWardrobe.read({ [outfitWardrobe.id]: change.after })?.outfit;
  return (
    <ChoiceField
      label="Base outfit"
      items={outfits}
      value={field.drafting ? field.value : (pending ?? field.value)}
      draft={field.drafting || pending ? "draft" : undefined}
      onChange={(next, source) => {
        const summary = "Wear " + next;
        if (field.preview(next, source) || session.isTrusted(source.event)) {
          void session
            .runEdit(
              (commit) =>
                commit(
                  {
                    type: "edit",
                    summary,
                    ops: outfitOps(doc, chooseWardrobe(doc, next)),
                  },
                  summary,
                ),
              source,
            )
            .catch(report);
        } else source.cancel();
      }}
    />
  );
}

export function Tailoring() {
  const { state } = useWorkshopWindow();
  const params = state.document && adultWardrobeParams(state.document);
  return params && <TailoredPieces key={state.document?.id} params={params} />;
}

export function garmentHost(
  doc: CharacterDocument,
  selection: string | null,
  kind: MantleCut["kind"],
) {
  const garments = fittedGarments(doc);
  return (
    doc.parts.find((part) => part.id === selection && !garments.includes(part)) ??
    doc.parts.find((part) => part.slot === (kind === "Skirt" ? "pelvis" : "spine-03")) ??
    doc.parts.find((part) => outfitWear.read(part.features)?.role === "torso") ??
    doc.parts.find((part) => part.parent === null)
  );
}

export function Garments() {
  const { state, editor, store } = useWorkshopWindow();
  const doc = state.document;
  const { section, edit } = useCoreForm((part) => {
    editor?.selectPart(part);
    store.set({ tab: state.tab });
  }, doc?.id ?? "");
  if (!doc || !editor) return null;
  const f = section("Cut");
  const kind = f.choose("Garment cut", mantleCuts, "Cape");
  const fabric = f.color("New fabric colour", "#405d59");
  const host = garmentHost(doc, state.selection, kind());
  f.action(
    "Cut garment",
    () => {
      if (!host) return;
      let part: Part | undefined;
      edit(
        "Cut " + kind() + " to fit " + host.label,
        () => {
          part = editor.viewport.cut(host.id, kind(), fabric());
          return [{ op: "part.add", part }];
        },
        () => part?.id ?? null,
      );
    },
    { enabled: !!host, reason: `Select a body part that can wear a ${kind().toLowerCase()}.` },
  );
  return (
    <div className="core-fields">
      {f.rows}
      <p>Fit to {host?.label ?? "a body region"}</p>
    </div>
  );
}

export function GarmentLayers() {
  const { state, session } = useWorkshopWindow();
  const doc = state.document;
  const garments = doc ? fittedGarments(doc) : [];
  const [layerId, setLayer, draft] = useActInput(session, "");
  const garment =
    garments.find(({ id }) => id === layerId) ??
    garments.find(({ id }) => id === state.selection) ??
    garments.at(-1);
  const { section, edit } = useCoreForm(
    () => {},
    [doc?.id, garment?.id, state.inspect?.revision].join(":"),
  );
  if (!doc || !garment) return <p>Cut a garment to control its visibility, overdye and order.</p>;
  const layers = outfitLayers.read(doc.features)?.layers;
  const style = layers?.[garment.id];
  const f = section("Layer");
  const visibility = f.choose(
    "Visibility",
    ["Follow outfit", "Show", "Hide"] as const,
    style?.show === undefined ? "Follow outfit" : style.show ? "Show" : "Hide",
  );
  const dye = f.color("Overdye", style?.dye ?? "#ffffff");
  const order = f.numeric("Layer order", style?.order ?? 0, 0, 15, 1);
  f.commit("Apply layer", () =>
    edit("Restyle " + garment.label, () => [
      feature(
        outfitLayers.id,
        styleGarment(doc, garment.id, {
          ...(visibility() === "Follow outfit" ? {} : { show: visibility() === "Show" }),
          ...(dye() === "#ffffff" ? {} : { dye: dye() }),
          ...(order() === 0 ? {} : { order: order() }),
        }),
      ),
    ]),
  );
  const mantle = figureMantle.read(garment.features);
  return (
    <div className="core-fields">
      <ChoiceField
        label="Garment layer"
        items={garments
          .sort((a, b) => (layers?.[a.id]?.order ?? 0) - (layers?.[b.id]?.order ?? 0))
          .map(({ id, label }) => ({ value: id, label }))}
        value={garment.id}
        draft={draft}
        onChange={setLayer}
      />
      {f.rows}
      {mantle && (
        <CoreSection title="Garment shape">
          <GarmentCutFields
            key={garment.id}
            cut={mantle.cut}
            color={garment.color}
            surface={figureFinish.read(garment.features)?.surface ?? "plain"}
            apply={(next, colour, finish) => [
              feature(figureMantle.id, figureMantle.json({ cut: next }), garment.id),
              feature(figureFinish.id, figureFinish.json({ surface: finish }), garment.id),
              { op: "part.set", part: garment.id, set: { color: colour } },
            ]}
          />
        </CoreSection>
      )}
    </div>
  );
}

export function SavedOutfits() {
  const { state, session } = useWorkshopWindow();
  const doc = state.document;
  const [lookName, chooseLook] = useActInput(session, "");
  const { section, edit } = useCoreForm(() => {}, [doc?.id, state.inspect?.revision].join(":"));
  if (!doc) return null;
  const f = section("Saved outfits");
  const name = f.text("New outfit name", "", 64);
  f.action(
    "Save outfit",
    () => edit("Save outfit", () => [feature(outfitLooks.id, saveLook(doc, name()))]),
    { enabled: !!name().trim(), reason: "Enter an outfit name first." },
  );
  const looks = savedLooks(doc);
  const active = looks.find((look) => look.name === lookName) ?? looks[0];
  if (active) {
    f.choose(
      "Saved outfit",
      looks.map((look) => look.name),
      active.name,
      chooseLook,
    );
    f.action("Wear outfit", () =>
      edit("Wear " + active.name, () => outfitOps(doc, wearLook(doc, active))),
    );
    f.action("Update outfit", () =>
      edit("Update " + active.name, () => [
        feature(outfitLooks.id, saveLook(doc, active.name, true)),
      ]),
    );
  }
  return <div className="core-fields">{f.rows}</div>;
}
