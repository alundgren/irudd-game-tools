import { useActInput } from "../act-field.js";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { useCoreEdit } from "./core-edit.js";
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  colourRanges,
  creatureGenerator,
  creatureBiomes,
  formArchetypes,
  formGenerator,
  formParams,
  otherForms,
  randomCreature,
} from "@irudd/character/creature";
import {
  adultColourRanges,
  humanAdultId,
  humanAdultVersion,
  randomDressedAdult,
} from "@irudd/character/human";
import { creatureFamilies, isJson } from "@irudd/document";
import { ActionButton } from "../ui/controls.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { useWorkshopCommands, type WindowCommand } from "../commands.js";
import type { DocumentCommit } from "../window-session.js";
import { ChoiceField, NumberField, randomSeed } from "./core-fields.js";
import { TraceTools } from "./trace-workbench.js";
import type { StarterShelf as StarterShelfService } from "./starters.js";

const forms = [
  {
    id: "creature",
    shortcut: "C",
    label: "Creature",
    art: "◇",
    description: "Start with a body plan, then shape its limbs and coat.",
  },
  {
    id: "human",
    shortcut: "H",
    label: "Human",
    art: "○",
    description: "Start with an adult body, outfit and hairstyle.",
  },
  {
    id: "figure",
    shortcut: "F",
    label: "Figure",
    art: "△",
    description: "Build a geometric figure, humanoid or hybrid.",
  },
] as const;

const firstNames = [
  "Alder",
  "Bracken",
  "Cinder",
  "Dapple",
  "Ember",
  "Fable",
  "Gorse",
  "Hollow",
  "Juniper",
  "Lumen",
  "Moss",
  "Sable",
  "Thistle",
  "Umber",
  "Vesper",
  "Willow",
];
const lastNames = [
  "Brook",
  "Crest",
  "Dell",
  "Dune",
  "Fen",
  "Glen",
  "Hearth",
  "Lark",
  "Marsh",
  "Mere",
  "Reed",
  "Ridge",
  "Shoal",
  "Vale",
  "Wisp",
  "Wold",
];

function characterName(seed: number) {
  const key = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0;
  return firstNames[key % firstNames.length] + " " + lastNames[(key >>> 8) % lastNames.length];
}

const descriptions = {
  Any: "Choose a family to start with a specific body plan.",
  envoy: "An upright figure with a humanlike stance.",
  hopper: "Long hind legs for springing off the ground.",
  grazer: "A four-legged body with a long reach.",
  stalker: "A low, balanced four-legged body.",
  glider: "A winged body built to glide and fly.",
  brute: "A heavy, broad-shouldered body.",
  tank: "A wide, sturdy body close to the ground.",
  wader: "Long legs for walking through water.",
  skitter: "A low body with many quick legs.",
  mantis: "An insectlike body with grasping forelimbs.",
  strider: "Tall limbs and a long stride.",
  drifter: "A soft body with trailing limbs.",
  swimmer: "A streamlined body with fins.",
  wild: "A mixed body plan with varied features.",
};

const familyChoices = (["Any", ...creatureFamilies] as const).map((value) => ({
  value,
  label: value === "glider" ? "Glider (winged)" : value.charAt(0).toUpperCase() + value.slice(1),
}));

export function Launchpad() {
  const { editor, state, session, registry } = useWorkshopWindow();
  const { edit } = useCoreEdit();
  const [card, setCard] = useState<(typeof forms)[number]["id"]>("creature");
  const [family, setFamily, familyDraft] = useActInput<(typeof creatureFamilies)[number] | "Any">(
    session,
    "Any",
  );
  const [biome, setBiome, biomeDraft] = useActInput(session, "Any");
  const [colour, setColour, colourDraft] = useActInput<(typeof colourRanges)[number]>(
    session,
    "Mixed",
  );
  const [adultColour, setAdultColour, adultColourDraft] = useActInput<
    (typeof adultColourRanges)[number]
  >(session, "Mixed");
  const [frame, setFrame, frameDraft] = useActInput<"any" | "male" | "female" | "neutral">(
    session,
    "any",
  );
  const [form, setForm, formDraft] = useActInput<(typeof otherForms)[number]>(session, "Figure");
  const [archetype, setArchetype, archetypeDraft] = useActInput<(typeof formArchetypes)[number]>(
    session,
    "any",
  );
  const [seed, setSeed, seedDraft] = useActInput<number | null>(session, null);
  const [busy, setBusy] = useState(false);
  const selected = forms.find(({ id }) => id === card);
  const humanBody = editor?.humanBody();
  const disabled = busy || !state.project || !editor || (card === "human" && !humanBody);

  async function create(commit: DocumentCommit, agent: boolean) {
    if (!editor) return;
    const key = seed ?? randomSeed();
    const [starter, generator, version, params, label] =
      card === "human" && humanBody
        ? ([
            "human-adult",
            humanAdultId,
            humanAdultVersion,
            randomDressedAdult(humanBody, key, frame, adultColour),
            characterName(key),
          ] as const)
        : card === "figure"
          ? ([
              "workshop-form",
              formGenerator.id,
              formGenerator.version,
              formParams(form, key, archetype, colour, family === "Any" ? undefined : family),
              characterName(key),
            ] as const)
          : ([
              "creature-plan",
              creatureGenerator.id,
              creatureGenerator.version,
              randomCreature(key, family, colour, biome),
              characterName(key),
            ] as const);
    if (!isJson(params)) throw new Error("The starter parameters are invalid.");
    if (agent) {
      if (!state.document)
        throw new Error("Create the first character before drafting a new form.");
      await commit(
        {
          type: "edit",
          summary: "Draft a new form",
          ops: [
            { op: "generation.rebuild", generator, version, params, discardEdits: true },
            { op: "document.label", label },
          ],
        },
        "Draft a new form",
      );
    } else {
      setBusy(true);
      try {
        await editor.start.start(starter, params, label);
      } finally {
        setBusy(false);
      }
    }
  }
  const current = useRef({ create, disabled });
  useLayoutEffect(() => {
    current.current = { create, disabled };
  });
  const shortcuts = useMemo(
    (): WindowCommand[] => [
      ...forms.map(({ id, shortcut, label }): WindowCommand => ({
        id: `start-${id}`,
        label: `Choose ${label}`,
        category: "Character",
        description: "Use this family as a starting form.",
        shortcut,
        shortcutStage: "start",
        home: "Start › Launchpad",
        tier: 2,
        exposure: "look",
        run: () => setCard(id),
      })),
      {
        id: "start-create",
        label: "Create selected form",
        category: "Character",
        description: "Build a character with the settings on Start.",
        shortcut: "Enter",
        shortcutStage: "start",
        home: "Start › Launchpad",
        tier: 1,
        exposure: "draft",
        unavailable: () =>
          current.current.disabled ? "The selected form is unavailable." : undefined,
        run: ({ commit, editor }) =>
          current.current.create(commit, editor?.session.isAgentExecuting() ?? false),
      },
    ],
    [],
  );
  useWorkshopCommands(registry, shortcuts);

  return (
    <div className="core-launch-layout">
      <div>
        <h1>Start a character</h1>
        <div className="core-launch-cards">
          {forms.map(({ id, label, art, description, shortcut }) => (
            <ActionButton
              key={id}
              aria-label={`Choose ${label}`}
              aria-keyshortcuts={shortcut}
              title={`${label} (${shortcut})`}
              aria-pressed={id === card}
              onClick={(event) => {
                if (session.isTrusted(event.nativeEvent) || session.isAgentExecuting()) setCard(id);
              }}
            >
              <span aria-hidden="true" className="core-launch-art">
                {art}
              </span>
              <strong>{label}</strong>
              <span>{description}</span>
            </ActionButton>
          ))}
        </div>
        <div className="core-launch-options">
          {card === "human" ? (
            <>
              <ChoiceField
                label="Adult archetype"
                items={[
                  { value: "any", label: "Any adult" },
                  { value: "male", label: "Masculine" },
                  { value: "female", label: "Feminine" },
                  { value: "neutral", label: "Androgynous" },
                ]}
                value={frame}
                draft={frameDraft}
                onChange={setFrame}
              />
              <ChoiceField
                label="Adult colour range"
                items={adultColourRanges}
                value={adultColour}
                draft={adultColourDraft}
                onChange={setAdultColour}
              />
            </>
          ) : (
            <>
              {card === "figure" && (
                <>
                  <ChoiceField
                    label="Figure form"
                    items={otherForms}
                    value={form}
                    draft={formDraft}
                    onChange={setForm}
                  />
                  <ChoiceField
                    label="Figure archetype"
                    items={formArchetypes}
                    value={archetype}
                    draft={archetypeDraft}
                    onChange={setArchetype}
                  />
                </>
              )}
              {(card === "creature" || form === "Hybrid") && (
                <>
                  <ChoiceField
                    label="Creature family"
                    items={familyChoices}
                    value={family}
                    draft={familyDraft}
                    onChange={setFamily}
                  />
                  <small>{descriptions[family]}</small>
                </>
              )}
              {card === "creature" && (
                <ChoiceField
                  label="Biome"
                  items={["Any", ...creatureBiomes]}
                  value={biome}
                  draft={biomeDraft}
                  onChange={setBiome}
                />
              )}
              <ChoiceField
                label="Colour range"
                items={colourRanges}
                value={colour}
                draft={colourDraft}
                onChange={setColour}
              />
            </>
          )}
          <NumberField
            label="Starting seed"
            value={seed}
            draft={seedDraft}
            min={0}
            max={4294967295}
            step={1}
            format={{ useGrouping: false }}
            onValueChange={setSeed}
          />
        </div>
        <ActionButton
          tier={1}
          tone="primary"
          busyLabel={"Creating\u2026"}
          disabled={disabled}
          aria-keyshortcuts="Enter"
          onClick={(event) => void edit(event.nativeEvent, create)}
        >
          Create {selected?.label.toLowerCase()}
        </ActionButton>
      </div>
      <aside className="core-launch-shelf" aria-label="Starters and studies">
        <Collapsible className="core-section">
          <CollapsibleTrigger id="start-studies">Starters and studies</CollapsibleTrigger>
          <CollapsiblePanel>{editor && <StarterShelf service={editor.start} />}</CollapsiblePanel>
        </Collapsible>
        <TraceTools launch />
      </aside>
    </div>
  );
}

function StarterShelf({ service }: { service: StarterShelfService }) {
  const { starters, studies, rig } = useSyncExternalStore(service.subscribe, service.getShelf);
  const { session } = useWorkshopWindow();
  const choices = starters.flatMap((starter) =>
    studies.some(({ starter: id }) => id === starter.id)
      ? []
      : starter.presets.length
        ? starter.presets.map(({ id, label }) => ({
            value: `${starter.id}/${id}`,
            label: label === starter.label ? label : `${starter.label} · ${label}`,
          }))
        : starter.kind === "form"
          ? [{ value: starter.id, label: starter.label }]
          : [],
  );
  const [example, setExample] = useState("");
  const [studyId, setStudyId] = useState("");
  const study = studies.find(({ starter }) => starter === studyId) ?? studies[0];
  return (
    <div className="core-starter-options" data-agent-hidden>
      {choices.length > 0 && (
        <>
          <ChoiceField
            label="Example forms"
            items={choices}
            value={example || choices[0]?.value || ""}
            onChange={setExample}
          />
          <ActionButton
            onClick={(event) => {
              if (!session.isTrusted(event.nativeEvent)) return;
              const [id, preset] = (example || choices[0]?.value || "").split("/");
              if (id) void service.start(id, undefined, undefined, preset);
            }}
          >
            Open example form
          </ActionButton>
        </>
      )}
      {study && (
        <>
          <ChoiceField
            label="Reference study"
            items={studies.map(({ starter, title }) => ({ value: starter, label: title }))}
            value={study.starter}
            onChange={setStudyId}
          />
          <ActionButton
            onClick={(event) => {
              if (session.isTrusted(event.nativeEvent)) void service.start(study.starter);
            }}
          >
            Open study
          </ActionButton>
          {study.source && (
            <a href={study.source} target="_blank" rel="noopener">
              View original scan
            </a>
          )}
          {rig && study.referenceRigs && (
            <a href="./rig-study.html" target="_blank" rel="noopener">
              Compare with a rigged reference
            </a>
          )}
        </>
      )}
    </div>
  );
}
