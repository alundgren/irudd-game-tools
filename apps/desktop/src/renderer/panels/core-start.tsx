import { useCoreEdit } from "./core-edit.js";
import { useState, useSyncExternalStore } from "react";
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
import { ChoiceField, NumberField, randomSeed } from "./core-fields.js";
import { TraceTools } from "./trace-workbench.js";
import type { StartService } from "./start.js";

const forms = [
  {
    id: "creature",
    label: "Creature",
    art: "◇",
    description: "Start with a body plan, then shape its limbs and coat.",
  },
  {
    id: "human",
    label: "Human",
    art: "○",
    description: "Start with an adult body, outfit and hairstyle.",
  },
  {
    id: "figure",
    label: "Figure",
    art: "△",
    description: "Build a geometric figure, humanoid or hybrid.",
  },
] as const;

export function Launchpad() {
  const { editor, state, session } = useWorkshopWindow();
  const { edit } = useCoreEdit();
  const [card, setCard] = useState<(typeof forms)[number]["id"]>("creature");
  const [family, setFamily] = useState<(typeof creatureFamilies)[number] | "Any">("Any");
  const [biome, setBiome] = useState("Any");
  const [colour, setColour] = useState<(typeof colourRanges)[number]>("Mixed");
  const [adultColour, setAdultColour] = useState<(typeof adultColourRanges)[number]>("Mixed");
  const [frame, setFrame] = useState<"any" | "male" | "female" | "neutral">("any");
  const [form, setForm] = useState<(typeof otherForms)[number]>("Figure");
  const [archetype, setArchetype] = useState<(typeof formArchetypes)[number]>("any");
  const [seed, setSeed] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = forms.find(({ id }) => id === card);
  const humanBody = editor?.humanBody();

  function create(event: Event) {
    return edit(event, async (commit, agent) => {
      if (!editor) return;
      const key = seed ?? randomSeed();
      const [starter, generator, version, params, label] =
        card === "human" && humanBody
          ? ([
              "human-adult",
              humanAdultId,
              humanAdultVersion,
              randomDressedAdult(humanBody, key, frame, adultColour),
              `Adult human ${key}`,
            ] as const)
          : card === "figure"
            ? ([
                "workshop-form",
                formGenerator.id,
                formGenerator.version,
                formParams(form, key, archetype, colour, family === "Any" ? undefined : family),
                `${form} ${key}`,
              ] as const)
            : ([
                "creature-plan",
                creatureGenerator.id,
                creatureGenerator.version,
                randomCreature(key, family, colour, biome),
                `${family === "Any" ? "Creature" : family} ${key}`,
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
    });
  }

  return (
    <div className="core-launch-layout">
      <div>
        <h1>Start a character</h1>
        <div className="core-launch-cards">
          {forms.map(({ id, label, art, description }) => (
            <ActionButton
              key={id}
              aria-label={`Choose ${label}`}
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
                onChange={setFrame}
              />
              <ChoiceField
                label="Adult colour range"
                items={adultColourRanges}
                value={adultColour}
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
                    onChange={setForm}
                  />
                  <ChoiceField
                    label="Figure archetype"
                    items={formArchetypes}
                    value={archetype}
                    onChange={setArchetype}
                  />
                </>
              )}
              {(card === "creature" || form === "Hybrid") && (
                <ChoiceField
                  label="Creature family"
                  items={["Any", ...creatureFamilies]}
                  value={family}
                  onChange={setFamily}
                />
              )}
              {card === "creature" && (
                <ChoiceField
                  label="Biome"
                  items={["Any", ...creatureBiomes]}
                  value={biome}
                  onChange={setBiome}
                />
              )}
              <ChoiceField
                label="Colour range"
                items={colourRanges}
                value={colour}
                onChange={setColour}
              />
            </>
          )}
          <NumberField
            label="Starting seed"
            value={seed}
            min={0}
            max={4294967295}
            step={1}
            onValueChange={setSeed}
          />
        </div>
        <ActionButton
          tier={1}
          tone="primary"
          disabled={busy || !state.project || !editor || (card === "human" && !humanBody)}
          onClick={(event) => void create(event.nativeEvent)}
        >
          Create {selected?.label.toLowerCase()}
        </ActionButton>
      </div>
      <div>
        {editor && <StarterShelf service={editor.start} />}
        <TraceTools launch />
      </div>
    </div>
  );
}

function StarterShelf({ service }: { service: StartService }) {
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
    <aside className="core-launch-shelf" aria-label="Starters and studies" data-agent-hidden>
      <h2>Starters and studies</h2>
      {choices.length > 0 && (
        <>
          <ChoiceField
            label="Example forms"
            items={choices}
            value={example || choices[0]?.value || ""}
            onChange={setExample}
          />
          <ActionButton
            yoursOnly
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
            yoursOnly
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
    </aside>
  );
}
