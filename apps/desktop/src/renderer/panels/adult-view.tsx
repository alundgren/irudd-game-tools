import { outfitPalette, toneFields } from "@irudd/character/human/dress";
import { adultWardrobeParams } from "@irudd/character";
import {
  adultStyleOptions,
  familyHolds,
  studioRainPerson,
  castDonor,
  castFigureNames,
  castOutfits,
  castSkin,
  changeMeasurement,
  chooseAdultStyle,
  drawnComplexions,
  eyeColors,
  type HumanAdultParams,
  humanRange,
  humanWornCast,
  isHumanAxis,
  lookDirections,
  measurementGroups,
  newHumanLook,
  rerollRegion,
  restoreSkin,
  showOutfit,
  skinTone,
  tintSkin,
  type MeasurementRegion,
  seededHumanAdult,
} from "@irudd/character/human";
import { useState } from "react";
import { useActField, useActInput } from "../act-field.js";
import { ActionButton, ValueSlider } from "../ui/controls.js";
import { useWorkshopWindow } from "../workshop-context.js";
import type { ActionSource, DocumentCommit } from "../window-session.js";
import { ChoiceField, ColorField, randomSeed, type Choice } from "./core-fields.js";
import { useCoreEdit } from "./core-edit.js";
const styleLabels = {
  faceFamily: "Face family",
  faceFamilyHair: "Family hairstyle",
  facePlanes: "Face planes",
  facialHair: "Facial hair",
  earrings: "Earrings",
  waistBag: "Waist bag",
  handProp: "Hand prop",
  hat: "Hat",

  hair: "Hairstyle",
  fringe: "Fringe",
  browStyle: "Eyebrows",
  makeup: "Makeup",
  armInk: "Arm ink",
  eyewear: "Eyewear",
  necklace: "Necklace",
  outfit: "Clothing",
  clothDesign: "Cloth design",
  secondDesign: "Second piece design",
};
const tones = {
  hatColor: "Hat colour",
  hairColor: "Hair colour",
  clothColor: "Cloth tint",
  clothSecond: "Second cloth",
  clothLight: "Pale cloth",
  accentColor: "Accent piece",
  clothAccent: "Print colour",
  leatherColor: "Leather",
  soleColor: "Soles",
  metalColor: "Metal",
} as const;

function keys<T extends object>(record: T) {
  const values = [];
  for (const key in record) if (Object.hasOwn(record, key)) values.push(key);
  return values;
}
const options = (values: readonly string[], fallback?: string) =>
  fallback ? [{ value: "", label: fallback }, ...values] : values;
type Save = (next: HumanAdultParams, summary: string, source: ActionSource) => void;

function useAdult() {
  const { state, editor, session } = useWorkshopWindow();
  const { report } = useCoreEdit();
  const params = state.document && adultWardrobeParams(state.document);
  const body = editor?.humanBody();
  const save: Save = (next, summary, source) => {
    const apply = (commit: DocumentCommit) =>
      commit({ type: "edit", summary, ops: [{ op: "generation.steer", params: next }] }, summary);
    void (
      source.source === "agent"
        ? session.runDraftValue(apply, source)
        : session.runEdit(apply, source)
    ).catch(report);
  };
  return { params, body, state, editor, session, save };
}

function AdultChoice({
  label,
  value,
  items,
  disabled,
  change,
}: {
  label: string;
  value: string;
  items: readonly Choice[];
  disabled?: boolean;
  change: (value: string, source: ActionSource) => void;
}) {
  const { session } = useWorkshopWindow();
  const field = useActField(session, value);
  return (
    <ChoiceField
      label={label}
      value={field.value}
      items={items}
      disabled={disabled}
      draft={field.drafting ? "draft" : undefined}
      onChange={(next, source) => {
        if (field.preview(next, source) || session.isTrusted(source.event)) change(next, source);
        else source.cancel();
      }}
    />
  );
}

function AdultColour({
  label,
  value,
  change,
}: {
  label: string;
  value: string;
  change: (value: string, source: ActionSource) => void;
}) {
  const { session } = useWorkshopWindow();
  const field = useActField(session, value);
  return (
    <ColorField
      label={label}
      value={field.value}
      draft={field.drafting ? "draft" : undefined}
      onChange={(next, source) => {
        if (
          /^#[0-9a-f]{6}$/i.test(next) &&
          (field.preview(next, source) || session.isTrusted(source.event))
        )
          change(next, source);
      }}
    />
  );
}

function AdultSlider({
  label,
  value,
  min = 0,
  max = 1,
  change,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  change: (value: number, source: ActionSource) => void;
}) {
  const { session } = useWorkshopWindow();
  const [personValue, setPersonValue] = useState<number>();
  const field = useActField(session, personValue ?? value);
  return (
    <ValueSlider
      label={label}
      value={field.value}
      min={min}
      max={max}
      step={0.01}
      data-state={field.drafting ? "draft" : undefined}
      onValueChange={(next, source) => {
        if (field.preview(next, source)) change(next, source);
        else if (session.isTrusted(source.event)) setPersonValue(next);
        else source.cancel();
      }}
      onValueCommit={(next, source) => {
        if (session.isTrusted(source.event)) {
          setPersonValue(undefined);
          if (next !== value) change(next, source);
        }
      }}
    />
  );
}

export function AdultAnatomy() {
  const { params, body, state, editor, session, save } = useAdult();
  const [region, setRegion, regionDraft] = useActInput<MeasurementRegion>(session, "Body");
  const [axis, setAxis, axisDraft] = useActInput<string>(session, "height");
  if (!params || !body) return null;
  const group = Object.entries(measurementGroups[region]).map(([value, label]) => ({
    value,
    label,
  }));
  const selected = group.find(({ value }) => value === axis) ?? group[0];
  if (!selected || !isHumanAxis(selected.value)) return null;
  const measurement = selected.value;
  const [min, max, initial] = humanRange(measurement);
  return (
    <div className="core-fields">
      <ChoiceField
        label="Region"
        items={keys(measurementGroups)}
        value={region}
        draft={regionDraft}
        onChange={setRegion}
      />
      <ChoiceField
        label="Measurement"
        items={group}
        value={measurement}
        draft={axisDraft}
        onChange={setAxis}
      />
      <AdultSlider
        key={measurement + ":" + state.inspect?.revision}
        label={selected.label}
        min={min}
        max={max}
        value={params.human[measurement] ?? initial}
        change={(next, source) =>
          save(changeMeasurement(params, measurement, next), "Adjust " + selected.label, source)
        }
      />
      <ActionButton
        onClick={(event) =>
          save(
            rerollRegion(
              body,
              params,
              region,
              randomSeed(),
              editor?.variationDirection()?.strength,
            ),
            "Reroll " + region,
            { event: event.nativeEvent },
          )
        }
      >
        Reroll {region}
      </ActionButton>
    </div>
  );
}

export function AdultArchetype() {
  const { params, body, session, save } = useAdult();
  const [archetype, setArchetype, draft] = useActInput(session, "any");
  const choices = ["any", "male", "female", "neutral"] as const;
  if (!params || !body) return null;
  return (
    <div className="core-fields">
      <ChoiceField
        label="Archetype"
        items={choices}
        value={archetype}
        draft={draft}
        onChange={setArchetype}
      />
      <ActionButton
        onClick={(event) => {
          const next = seededHumanAdult(
            body,
            randomSeed(),
            choices.find((choice) => choice === archetype),
          );
          save({ ...params, human: next.human }, "Draw adult archetype", {
            event: event.nativeEvent,
          });
        }}
      >
        Draw archetype
      </ActionButton>
    </div>
  );
}

export function AdultAppearance() {
  const { params, save } = useAdult();
  if (!params) return null;
  const cast = humanWornCast(params);
  return (
    <div className="core-fields">
      <AdultColour
        label="Skin tone"
        value={skinTone(params)}
        change={(next, source) => save(tintSkin(params, next), "Change skin tone", source)}
      />
      <ActionButton
        disabled={cast ? skinTone(params) === castSkin(cast) : !params.sourceSkin}
        onClick={(event) =>
          save(restoreSkin(params), "Restore source skin tone", { event: event.nativeEvent })
        }
      >
        Restore source skin tone
      </ActionButton>
      <AdultChoice
        label="Eye colour"
        value={params.eyeColor ?? ""}
        items={options(eyeColors, "Source eye colour")}
        change={(next, source) => {
          const { eyeColor: _previous, ...rest } = params;
          const eyeColor = eyeColors.find((color) => color === next);
          save(eyeColor ? { ...rest, eyeColor } : rest, "Change eye colour", source);
        }}
      />
      <AdultChoice
        label="Facial detail"
        value={params.complexion ?? ""}
        items={options(drawnComplexions, "Follow age")}
        disabled={!!cast}
        change={(next, source) => {
          const { complexion: _previous, ...rest } = params;
          save(next ? { ...rest, complexion: next } : rest, "Change facial detail", source);
        }}
      />
    </div>
  );
}

const faceFields = ["faceFamily", "facePlanes", "makeup"] as const;
const hairFields = ["faceFamilyHair", "hair", "fringe", "browStyle", "facialHair"] as const;
const wearFields = [
  "earrings",
  "waistBag",
  "handProp",
  "hat",
  "armInk",
  "eyewear",
  "necklace",
  "outfit",
  "clothDesign",
  "secondDesign",
] as const;

export function AdultStyling({ group }: { group: "face" | "hair" | "wear" }) {
  const { params, save } = useAdult();
  if (!params || humanWornCast(params)) return null;
  const style = params.style;
  const fields = group === "face" ? faceFields : group === "hair" ? hairFields : wearFields;
  const palette = outfitPalette(style);
  const defaults = {
    hatColor: style.clothSecond ?? "#5a4a3c",
    hairColor: "#45352e",
    clothColor: "#ffffff",
    clothAccent: "#dfd0ae",
  };
  return (
    <div className="core-fields">
      {group === "face" && (
        <ActionButton
          onClick={(event) =>
            save(studioRainPerson(params), "Start a Studio Rain person", {
              event: event.nativeEvent,
            })
          }
        >
          Start a Studio Rain person
        </ActionButton>
      )}
      {fields.map((key) => {
        const label = styleLabels[key];
        const tailored = key === "outfit" && !!style.tailor;
        const fallback = tailored
          ? "Tailored outfit"
          : key === "armInk"
            ? "None"
            : key === "browStyle"
              ? undefined
              : "As drawn";
        return (
          <AdultChoice
            key={key}
            label={label}
            value={tailored ? "" : (style[key] ?? (key === "browStyle" ? "As drawn" : ""))}
            items={options(adultStyleOptions[key], fallback)}
            disabled={
              familyHolds(style, key) ||
              (key === "faceFamilyHair" && (!style.faceFamily || style.faceFamily === "None"))
            }
            change={(next, source) =>
              save(
                chooseAdultStyle(params, next ? { [key]: next } : {}, next ? undefined : key),
                "Change " + label,
                source,
              )
            }
          />
        );
      })}
      {keys(tones)
        .filter((key) =>
          group === "hair" ? key === "hairColor" : group === "wear" && key !== "hairColor",
        )
        .filter((key) => !familyHolds(style, key))
        .map((key) => {
          const fallback =
            key === "hatColor" ||
            key === "hairColor" ||
            key === "clothColor" ||
            key === "clothAccent"
              ? defaults[key]
              : palette[toneFields[key]];
          const label = tones[key];
          return (
            <AdultColour
              key={key}
              label={label}
              value={style[key] ?? fallback ?? "#6f7f86"}
              change={(next, source) =>
                save(chooseAdultStyle(params, { [key]: next }), "Change " + label, source)
              }
            />
          );
        })}
    </div>
  );
}

export function AdultCast() {
  const { params, save, state } = useAdult();
  if (!params) return null;
  const style = params.style;
  const cast = humanWornCast(params);
  const outfits = cast ? castOutfits(cast) : [];
  const top = style.castTop ?? outfits[0]?.castTop;
  const bottoms = outfits
    .filter((outfit) => outfit.castTop === top)
    .map((outfit) => outfit.castBottom);
  return (
    <div className="core-fields">
      <AdultChoice
        label="Character artwork"
        value={style.cast ?? ""}
        items={options(castFigureNames, "Individual styling")}
        change={(next, source) =>
          save(
            chooseAdultStyle(params, next ? { cast: next } : {}, next ? undefined : "cast"),
            "Change character artwork",
            source,
          )
        }
      />
      {cast && top && (
        <>
          <AdultChoice
            label="Authored top"
            value={top}
            items={[...new Set(outfits.map((outfit) => outfit.castTop))]}
            change={(next, source) =>
              save(chooseAdultStyle(params, { castTop: next }), "Change authored top", source)
            }
          />
          <AdultChoice
            label="Authored bottom"
            value={style.castBottom ?? bottoms[0] ?? ""}
            items={bottoms}
            change={(next, source) =>
              save(chooseAdultStyle(params, { castBottom: next }), "Change authored bottom", source)
            }
          />
        </>
      )}
      {cast &&
        castDonor(cast) &&
        (
          [
            ["castShape", "Authored face shape"],
            ["castPigment", "Authored face colour"],
          ] as const
        ).map(([key, label]) => (
          <AdultSlider
            key={key + ":" + state.inspect?.revision}
            label={label}
            value={style[key] ?? 0}
            change={(next, source) =>
              save(chooseAdultStyle(params, { [key]: next }), "Adjust " + label, source)
            }
          />
        ))}
    </div>
  );
}

export function AdultOutfit() {
  const { params, editor, save } = useAdult();
  if (!params) return null;
  const dressed = params.outfit !== undefined && params.outfit !== "Anatomy";
  const label = dressed ? "Show base shape" : "Show current outfit";
  return (
    <div className="core-fields">
      <ActionButton
        onClick={(event) => save(showOutfit(params, !dressed), label, { event: event.nativeEvent })}
      >
        {label}
      </ActionButton>
      <ActionButton
        onClick={(event) => {
          const decks = editor?.variationDirection()?.decks;
          const pick = (name: string) =>
            decks?.find(({ label }) => label.toLowerCase() === name)?.value;
          const family = lookDirections.find(
            (value) => value.toLowerCase() === pick("outfit")?.toLowerCase(),
          );
          const look = newHumanLook(
            params,
            randomSeed(),
            family ?? editor?.coreChoices.get().lean ?? "Any",
          );
          const skin = pick("skin");
          save(
            skin && /^#[0-9a-f]{6}$/i.test(skin) ? tintSkin(look, skin) : look,
            "Try a new outfit and hairstyle",
            { event: event.nativeEvent },
          );
        }}
      >
        Try a new outfit and hairstyle
      </ActionButton>
    </div>
  );
}
