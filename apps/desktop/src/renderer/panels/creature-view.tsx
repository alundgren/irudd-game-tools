import {
  colourRanges,
  creatureBiomes,
  currentCreature,
  generatedCreature,
  creatureEdits,
  drawCoat,
  limbGroup,
  mountWings,
  randomCreature,
  shuffleCreature,
} from "@irudd/character/creature";
import { humanAdultId } from "@irudd/character/human";
import {
  dressKinds,
  dressDevices,
  equipmentKinds,
  backKinds,
  backGrowths,
  eyePlaces,
  earShapes,
  muzzleProfiles,
  billProfiles,
  coatFamilies,
  faceMarkings,
  flankMarkings,
  creatureFamilies,
  creatureDetails,
  creatureProfiles,
  headShapes,
  wingSurfaceStructures,
  tailKinds,
  crests,
  snouts,
  markingKinds,
  type CreaturePlan,
} from "@irudd/document";
import { useWorkshopWindow } from "../workshop-context.js";
import { useActInput } from "../act-field.js";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ActionButton } from "../ui/controls.js";
import { useCoreForm } from "./core-form.js";
import { CoreSection, seed } from "./core-form-model.js";
import { limbFields, wingFields } from "./creature-limbs.js";

export type CreatureSection =
  | "plan"
  | "head"
  | "back"
  | "equipment"
  | "clothes"
  | "limbs"
  | "wings"
  | "coat";

const groupLabel = (kind: string, number: number) =>
  kind.charAt(0).toUpperCase() + kind.slice(1) + " group " + number;

export function CreatureFields({
  region,
  partRegion,
  groupIndex,
}: {
  region: CreatureSection;
  partRegion?: "plan" | "head" | "tail" | "back" | "limbs" | "wings";
  groupIndex?: number;
}) {
  const { state, editor, session } = useWorkshopWindow();
  const doc = state.document;
  const p = doc && currentCreature(doc);
  const landing =
    state.inspectorSection?.id === `family-${region}` ? state.inspectorSection.item : undefined;
  const [group, selectGroup] = useActInput(session, landing ?? "0");
  const [detail, setDetail] = useState("Colours");
  const ordinals = new Map<string, number>();
  const groups = (p?.limbs ?? []).flatMap((limb, index) => {
    const number = (ordinals.get(limb.kind) ?? 0) + 1;
    ordinals.set(limb.kind, number);
    return region !== "wings" || limb.kind === "wing" ? [{ limb, index, number }] : [];
  });
  const selected = groups.find(({ index }) => index === (groupIndex ?? Number(group))) ?? groups[0];
  const { section, edit, refresh } = useCoreForm(
    (part) => editor?.selectPart(part),
    [doc?.id, state.inspect?.revision, region, partRegion, selected?.index ?? ""].join(":"),
    true,
  );
  const wingPreview = useWingPreview(
    p,
    region === "limbs" || region === "wings" ? selected?.index : undefined,
  );
  if (!doc || !p || (region !== "coat" && !generatedCreature(doc))) return null;
  const direction = () => editor?.variationDirection();
  const apply = (next: CreaturePlan, summary: string) =>
    edit(summary, () => creatureEdits(doc, p, next));
  const fields = section(region);
  switch (region) {
    case "plan": {
      const form = fields;
      if (!partRegion) {
        const family = form.choose("Family", creatureFamilies, p.family ?? "wild"),
          colours = form.choose("Colour range", colourRanges, "Mixed"),
          biome = form.choose("Biome", ["Any", ...creatureBiomes], "Any");
        form.action("Draw family", () =>
          apply(
            randomCreature(seed(), family(), colours(), biome() === "Any" ? undefined : biome()),
            "Draw " + family(),
          ),
        );
      }
      const profile = form.choose("Spine outline", creatureProfiles, p.spine.profile),
        len = form.numeric("Body length", p.spine.length, 0.2, 3),
        girth = form.numeric("Thickness", p.spine.girth, 0.04, 0.8),
        stance = form.numeric("Ride height", p.spine.stance, 0.05, 3),
        flat = form.numeric("Width to depth", p.spine.flat, 0.5, 2.2),
        rear = form.numeric("Hip tilt", p.spine.rear, -30, 90),
        arch = form.numeric("Back arch", p.spine.arch, -40, 40),
        tilt = form.numeric("Chest tilt", p.spine.front, -45, 100);
      form.commit("Apply spine", () =>
        apply(
          {
            ...p,
            spine: {
              ...p.spine,
              profile: profile(),
              length: len(),
              girth: girth(),
              flat: flat(),
              rear: rear(),
              arch: arch(),
              stance: stance(),
              front: tilt(),
            },
          },
          "Edit creature spine",
        ),
      );
      form.action(editor?.handlesVisible() ? "Hide drag handles" : "Show drag handles", () => {
        editor?.toggleHandles();
        refresh();
      });
      break;
    }
    case "head": {
      const tailFields = section("Tail"),
        face = fields,
        shape = face.choose("Skull", headShapes, p.head.shape),
        snout = face.choose("Mouth parts", snouts, p.head.snout),
        crest = face.choose("Crest", crests, p.head.crest),
        heads = face.numeric("Heads", p.head.count, 0, 3, 1),
        hsize = face.numeric("Head size", p.head.size, 0.4, 3),
        neck = face.numeric("Neck length", p.head.neck, 0.02, 2),
        pitch = face.numeric("Neck tilt", p.head.neckPitch, -40, 100),
        mouth = face.numeric("Mouth length", p.head.snoutLength, 0.3, 4),
        crestSize = face.numeric("Crest size", p.head.crestSize, 0.3, 3),
        eyes = face.numeric("Eyes", p.head.eyes, 0, 8, 1),
        neckGirth = face.numeric("Neck thickness", p.head.neckGirth, 0.3, 2),
        eyeSize = face.numeric("Eye size", p.head.eyeSize, 0.4, 3),
        eyePlace = face.choose("Eye position", eyePlaces, p.head.eyePlace),
        stalks = face.numeric("Eye stalks", p.head.stalks, 0, 0.6),
        lids = face.numeric("Eyelids", p.head.lids, 0, 1),
        brow = face.numeric("Brow ridge", p.head.brow, 0, 1),
        jaw = face.numeric("Jaw gape", p.head.jaw, 0, 1),
        teeth = face.numeric("Teeth each side", p.head.teeth, 0, 6, 1),
        nostrils = face.check("Nostrils", p.head.nostrils),
        whiskers = face.check("Whiskers", p.head.whiskers),
        ear = face.choose("Ear shape", earShapes, p.head.ear ?? "lance"),
        bill = face.choose("Bill profile", billProfiles, p.head.billProfile ?? "spear"),
        muzzle = face.choose("Muzzle profile", muzzleProfiles, p.head.muzzleProfile ?? "canine"),
        turn = face.numeric("Head turn", p.head.turn ?? 0, -50, 50, 1),
        girthTail = tailFields.numeric("Tail thickness", p.tail.girth, 0.3, 2.5),
        lift = tailFields.numeric("Tail lift", p.tail.lift, -60, 120),
        sway = tailFields.numeric("Tail sway", p.tail.sway ?? 0, -90, 90),
        tail = tailFields.choose("Tail", tailKinds, p.tail.kind),
        length = tailFields.numeric("Tail length", p.tail.length, 0.05, 3);
      const title =
        partRegion === "head" ? "head" : partRegion === "tail" ? "tail" : "head and tail";
      const actions = section("Head and tail actions");
      actions.commit(
        "Apply " + title,
        () => {
          const angle = turn(),
            swing = sway(),
            mouthKind = snout();
          apply(
            {
              ...p,
              head:
                partRegion === "tail"
                  ? p.head
                  : {
                      mouth: p.head.mouth,
                      neckGirth: neckGirth(),
                      eyeSize: eyeSize(),
                      eyePlace: eyePlace(),
                      stalks: stalks(),
                      lids: lids(),
                      brow: brow(),
                      jaw: jaw(),
                      teeth: teeth(),
                      nostrils: nostrils(),
                      whiskers: whiskers(),
                      ...(angle ? { turn: angle } : {}),
                      ...(crest() === "ears" ? { ear: ear() } : {}),
                      ...(mouthKind === "bill" || mouthKind === "beak"
                        ? { billProfile: bill() }
                        : {}),
                      ...(mouthKind === "muzzle" ? { muzzleProfile: muzzle() } : {}),
                      count: heads(),
                      neck: neck(),
                      neckPitch: pitch(),
                      snoutLength: mouth(),
                      crestSize: crestSize(),
                      shape: shape(),
                      size: hsize(),
                      snout: snout(),
                      crest: crest(),
                      eyes: eyes(),
                    },
              tail:
                partRegion === "head"
                  ? p.tail
                  : {
                      kind: tail(),
                      length: length(),
                      girth: girthTail(),
                      lift: lift(),
                      ...(swing ? { sway: swing } : {}),
                    },
            },
            "Edit creature " + title,
          );
        },
        {
          related: [
            ...(partRegion !== "tail" ? [face] : []),
            ...(partRegion !== "head" ? [tailFields] : []),
          ],
        },
      );
      return (
        <div className="core-fields" data-creature-section={region}>
          {partRegion !== "tail" && face.rows}
          {partRegion !== "head" && tailFields.rows}
          {actions.rows}
        </div>
      );
    }
    case "back": {
      const dorsal = fields,
        backKind = dorsal.choose("Back growth", backKinds, p.back.kind),
        spread = dorsal.numeric("Growth spread", p.back.spread ?? 0.6, 0, 1),
        backCount = dorsal.numeric("Growth count", p.back.count, 1, 12, 1),
        backHeight = dorsal.numeric("Growth height", p.back.height, 0.02, 1);
      const detailFields = (partRegion ? [] : creatureDetails).map((name) => ({
        name,
        read: dorsal.check(name, p.details.includes(name)),
      }));
      dorsal.commit("Apply back", () =>
        apply(
          {
            ...p,
            details: partRegion
              ? p.details
              : detailFields.filter((f) => f.read()).map((f) => f.name),
            back: {
              kind: backKind(),
              count: Math.max(backKind() === "shingles" ? 2 : 1, backCount()),
              height: backHeight(),
              ...(backGrowths.some((k) => k === backKind())
                ? { spread: spread(), seed: p.back.seed ?? seed() }
                : {}),
            },
          },
          "Edit creature back",
        ),
      );
      break;
    }
    case "equipment": {
      const equipment = fields,
        kit = p.equipment;
      const bag = equipment.choose("Carried equipment", equipmentKinds, kit?.kind ?? "none"),
        station = equipment.numeric("Pack station", kit?.station ?? 0.54, 0.14, 0.85),
        hang = equipment.numeric("Pack hang", kit?.hang ?? -0.35, -1.42, 0.85),
        load = equipment.numeric("Load size", kit?.size ?? 1, 0.55, 1.45),
        side = equipment.choose("Bag side", ["left", "right"] as const, kit?.side ?? "left"),
        mount = equipment.choose("Pack mount", ["flank", "back"] as const, kit?.mount ?? "flank"),
        leather = equipment.color("Bag colour", kit?.color ?? p.skin.accent);
      equipment.commit("Apply equipment", () => {
        const { equipment: old, ...plan } = p;
        const kind = bag();
        apply(
          kind === "none"
            ? plan
            : {
                ...p,
                equipment: {
                  kind,
                  station: station(),
                  hang: hang(),
                  size: load(),
                  side: side(),
                  mount: mount(),
                  color: leather(),
                  seed: old?.seed ?? seed(),
                },
              },
          "Fit creature equipment",
        );
      });
      break;
    }
    case "clothes": {
      const clothes = fields,
        dress = p.dress;
      const outfit = clothes.choose(
          "Outfit",
          ["none", ...dressKinds] as const,
          dress?.kind ?? "none",
        ),
        device = clothes.choose(
          "Badge",
          ["none", ...dressDevices] as const,
          dress?.device ?? "none",
        ),
        fabric = clothes.color("Cloth", dress?.color ?? p.skin.accent),
        trim = clothes.color("Trim", dress?.trim ?? p.skin.pale),
        layers = clothes.numeric("Layer count", dress?.layers ?? 1, 1, 3, 1),
        cut = clothes.numeric("Cut size", dress?.size ?? 1, 0.7, 1.4);
      clothes.commit("Apply worn layers", () => {
        const { dress: old, ...plan } = p;
        const kind = outfit(),
          badge = device();
        apply(
          kind === "none"
            ? plan
            : {
                ...p,
                dress: {
                  kind,
                  ...(badge === "none" ? {} : { device: badge }),
                  layers: layers(),
                  color: fabric(),
                  trim: trim(),
                  size: cut(),
                  seed: old?.seed ?? seed(),
                },
              },
          "Fit creature clothing",
        );
      });
      break;
    }
    case "coat": {
      const coat = fields,
        skin = p.skin,
        old = skin.coat ?? drawCoat(p, 1);
      const colours = section("Colours"),
        patterns = section("Pattern"),
        markings = section("Markings");
      const baseColour = colours.color("Hide colour", skin.base),
        accent = colours.color("Accent", skin.accent),
        pale = colours.color("Claws and teeth", skin.pale),
        eye = colours.color("Iris", skin.eye);
      const belly = colours.numeric("Pale underside", skin.belly, 0, 1),
        socks = colours.numeric("Dark limb ends", skin.socks, 0, 1),
        fade = colours.check("Blend limb tips", Boolean(skin.limbFade)),
        surface = patterns.choose("Hide texture", ["plain", "scales"] as const, skin.surface);
      const family = patterns.choose(
          "Coat family",
          ["none", ...coatFamilies] as const,
          skin.coat?.family ?? "none",
        ),
        density = patterns.numeric("Coat density", old.density, 0.55, 1.8),
        contrast = patterns.numeric("Coat contrast", old.contrast, 0, 1);
      const mark = skin.markings,
        pattern = markings.choose(
          "Marking pattern",
          ["none", ...markingKinds] as const,
          mark?.kind ?? "none",
        ),
        ink = markings.color("Marking colour", mark?.color ?? skin.accent),
        coverage = markings.numeric("Coverage", mark?.coverage ?? 0.4, 0.1, 0.9),
        spacing = markings.numeric("Spacing", mark?.spacing ?? 0.18, 0.06, 0.8);
      const faceMark = markings.choose(
          "Face marking",
          ["none", ...faceMarkings] as const,
          skin.faceMarking ?? "none",
        ),
        flankMark = markings.choose(
          "Flank marking",
          ["none", ...flankMarkings] as const,
          skin.flankMarking ?? "none",
        ),
        angle = markings.numeric("Marking angle", mark?.angle ?? 0, -180, 180);
      const applyCoat = () => {
        const { coat: previous, faceMarking, flankMarking, limbFade, ...rest } = skin;
        const face = faceMark(),
          flank = flankMark();
        const f = family(),
          kind = pattern();
        apply(
          {
            ...p,
            skin: {
              ...rest,
              ...(face === "none"
                ? {}
                : { faceMarking: face === faceMarking ? faceMarking : face }),
              ...(flank === "none"
                ? {}
                : { flankMarking: flank === flankMarking ? flankMarking : flank }),
              belly: belly(),
              socks: socks(),
              ...(fade() ? { limbFade: limbFade ?? true } : {}),
              surface: surface(),
              base: baseColour(),
              accent: accent(),
              pale: pale(),
              eye: eye(),
              ...(f === "none"
                ? {}
                : {
                    coat: {
                      ...(previous ?? old),
                      family: f,
                      density: density(),
                      contrast: contrast(),
                    },
                  }),
              markings:
                kind === "none"
                  ? null
                  : {
                      kind,
                      color: ink(),
                      coverage: coverage(),
                      spacing: spacing(),
                      angle: angle(),
                      seed: mark?.seed ?? seed(),
                    },
            },
          },
          "Edit creature coat and colours",
        );
      };
      coat.commit("Apply coat and colours", applyCoat, { related: [colours, patterns, markings] });
      coat.action("Redraw creature coat", () =>
        apply(shuffleCreature(p, "Coat", seed(), direction()), "Generate creature coat"),
      );
      return (
        <div className="core-fields" data-creature-section={region}>
          {(
            [
              ["Colours", colours],
              ["Pattern", patterns],
              ["Markings", markings],
            ] as const
          ).map(([title, group]) => (
            <CoreSection
              key={title}
              title={title}
              open={detail === title}
              onOpenChange={(open) => setDetail(open ? title : "")}
            >
              {group.rows}
            </CoreSection>
          ))}
          {coat.rows}
        </div>
      );
    }

    case "limbs":
    case "wings": {
      const kinds = ["leg", "arm", "wing", "fin", "tentacle"] as const;
      if (!partRegion && selected) {
        fields.choose(
          region === "wings" ? "Wing group" : "Limb group",
          groups.map(({ limb, index, number }) => ({
            value: String(index),
            label: groupLabel(limb.kind, number),
          })),
          String(selected.index),
          selectGroup,
        );
      }
      const groupActions = section("Group actions");
      if (!partRegion) {
        const newKind =
          region === "wings"
            ? () => "wing" as const
            : groupActions.choose("New limb kind", kinds, "leg");
        groupActions.action(
          region === "wings" ? "Add wing group" : "Add limb group",
          () => {
            const kind = newKind();
            selectGroup(String(p.limbs.length));
            apply({ ...p, limbs: [...p.limbs, limbGroup(kind, seed())] }, "Add " + kind + " group");
          },
          {
            enabled: p.limbs.length < 8,
            reason: "Remove a limb group to add another (eight at most).",
          },
        );
      }
      if (!selected) return <div className="core-fields">{groupActions.rows}</div>;
      const { limb, index, number } = selected;
      const groupFields = section("Group shape");
      const attachment = section("Attachment");
      const layout =
        state.stage === "refine" && partRegion === "wings" ? undefined : section("Layout");
      const read =
        limb.kind === "wing"
          ? wingFields(groupFields, attachment, layout, limb, wingPreview)
          : limbFields(groupFields, limb);
      const base =
        !partRegion &&
        limb.kind === "wing" &&
        groupFields.color("Wing base colour (shared)", p.skin.base);
      const accent =
        !partRegion &&
        limb.kind === "wing" &&
        groupFields.color("Wing accent colour (shared)", p.skin.accent);
      const pale =
        !partRegion &&
        limb.kind === "wing" &&
        groupFields.color("Wing pale colour (shared)", p.skin.pale);
      const applyGroup = section("Group changes");
      applyGroup.commit(
        region === "wings" ? "Apply wing details" : "Apply limbs",
        () =>
          apply(
            {
              ...p,
              limbs: p.limbs.map((item, i) => (i === index ? read() : item)),
              skin:
                base && accent && pale
                  ? { ...p.skin, base: base(), accent: accent(), pale: pale() }
                  : p.skin,
            },
            "Edit " + limb.kind + " group",
          ),
        { related: [groupFields, attachment, ...(layout ? [layout] : [])] },
      );
      if (!partRegion)
        groupActions.action(region === "wings" ? "Remove wing group" : "Remove limb group", () =>
          apply(
            { ...p, limbs: p.limbs.filter((_, i) => i !== index) },
            "Remove " + limb.kind + " group",
          ),
        );
      return (
        <div className="core-fields" data-creature-section={region}>
          {fields.rows}
          {partRegion ? (
            <p className="core-group-scope">
              {limb.kind === "wing" ? (
                <>
                  <strong>Applies to</strong>
                  {": "}
                  {limb.pairs > 1
                    ? `all ${limb.pairs * (limb.side === "both" ? 2 : 1)} wings`
                    : limb.side === "both"
                      ? "both wings"
                      : `${limb.side} wing`}
                  {" ("}
                  {groupLabel(limb.kind, number).toLowerCase()}
                  {")"}
                </>
              ) : (
                groupLabel(limb.kind, number)
              )}
            </p>
          ) : (
            <h4>{limb.kind === "wing" ? "Wing shape" : "Limb shape"}</h4>
          )}
          {groupFields.rows}
          {limb.kind === "wing" && (
            <>
              <h4>Attachment</h4>
              {attachment.rows}
            </>
          )}
          {limb.kind === "wing" && layout && (
            <>
              <h4>Layout</h4>
              {layout.rows}
            </>
          )}
          {applyGroup.rows}
          {groupActions.rows}
        </div>
      );
    }
  }
  return (
    <div className="core-fields" data-creature-section={region}>
      {fields.rows}
    </div>
  );
}

function useWingPreview(plan: CreaturePlan | undefined, index: number | undefined) {
  const { state, editor, session, store } = useWorkshopWindow();
  const { document: doc, selection, inspectorOpen } = state;
  const active = useRef(false);
  const keyboard = useRef<number | undefined>(undefined);
  useLayoutEffect(
    () => () => {
      window.clearTimeout(keyboard.current);
      if (!active.current) return;
      active.current = false;
      editor?.viewport.previewPlan();
    },
    [doc, editor, index, selection, inspectorOpen],
  );

  const change = useCallback(
    (length: number) => {
      const current = store.read();
      if (
        !doc ||
        !plan ||
        current.document !== doc ||
        current.selection !== selection ||
        index === undefined
      )
        return undefined;
      const limb = plan.limbs[index];
      if (limb?.kind !== "wing") return undefined;
      return {
        doc,
        plan,
        limb,
        next: {
          ...plan,
          limbs: plan.limbs.map((part, i) => (i === index ? { ...limb, length } : part)),
        },
      };
    },
    [doc, index, plan, selection, store],
  );

  const preview = useCallback(
    (length: number) => {
      const edit = change(length);
      if (!edit || !editor) return;
      window.clearTimeout(keyboard.current);
      active.current = true;
      editor.viewport.previewPlan(edit.next);
    },
    [change, editor],
  );

  const commit = useCallback(
    (length: number, event: Event) => {
      const finish = () => {
        const edit = change(length);
        if (!active.current || !edit || !editor) return;
        active.current = false;
        editor.viewport.previewPlan();
        if (length === edit.limb.length) return;
        const summary = "Change wing length";
        void session
          .runEdit(
            (save) =>
              save({ type: "edit", ops: creatureEdits(edit.doc, edit.plan, edit.next) }, summary),
            { event },
          )
          .catch((error: unknown) =>
            store.set({ banner: { kind: "error", message: String(error), details: [] } }),
          );
      };
      window.clearTimeout(keyboard.current);
      if (event instanceof KeyboardEvent) keyboard.current = window.setTimeout(finish, 300);
      else finish();
    },
    [change, editor, session, store],
  );

  return editor && doc && index !== undefined
    ? { key: [doc.id, index, selection].join(":"), preview, commit }
    : undefined;
}

export function AdultWings() {
  const { state, editor } = useWorkshopWindow();
  const doc = state.document;
  const body = editor?.humanBody();
  const { section, edit } = useCoreForm(() => {}, [doc?.id, state.inspect?.revision].join(":"));
  if (!doc || !body || doc.generation?.generator !== humanAdultId) return null;
  const wing = section("Adult wings");
  const structure = wing.choose("Wing structure", wingSurfaceStructures, "feather");
  const span = wing.numeric("Wing length", 0.86, 0.18, 2);
  const color = wing.color("Wing colour", "#537d81");
  wing.action("Mount paired wings", () =>
    edit("Mount paired wings", () => mountWings(doc, body, structure(), span(), color(), seed())),
  );
  return <div className="core-fields">{wing.rows}</div>;
}

export function EditablePlanCopy() {
  const { state, editor, session } = useWorkshopWindow();
  const doc = state.document;
  const plan = doc && currentCreature(doc);
  if (!doc || !plan || generatedCreature(doc)) return null;
  return (
    <ActionButton
      yoursOnly
      onClick={(event) => {
        if (session.isTrusted(event.nativeEvent))
          void editor?.start.fromPlan(plan, doc.label + " variation");
      }}
    >
      Start editable copy from this plan
    </ActionButton>
  );
}
