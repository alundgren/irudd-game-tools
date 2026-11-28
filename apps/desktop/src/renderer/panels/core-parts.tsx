import { useCoreEdit } from "./core-edit.js";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  addDetail,
  adultWardrobeParams,
  copyDetailBranch,
  detailShapes,
  removeDetailBranch,
} from "@irudd/character";
import {
  creatureEdits,
  currentCreature,
  generatedCreature,
  shuffleCreature,
  type Scope,
} from "@irudd/character/creature";
import {
  type Actor,
  figureJoin,
  quatFromAxisAngle,
  quatMultiply,
  type Part,
  type Vec3,
} from "@irudd/document";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { useWorkshopWindow } from "../workshop-context.js";
import {
  revealInspector,
  runCommand,
  type WindowCommand,
  useWorkshopCommands,
} from "../commands.js";
import { ActionButton, TextField } from "../ui/controls.js";
import { ChoiceField, NumberField, randomSeed } from "./core-fields.js";

const axes = ["X", "Y", "Z"] as const;
const units: Record<(typeof axes)[number], Vec3> = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
const selection = (state: ReturnType<typeof useWorkshopWindow>["state"]) =>
  state.document?.parts.find(({ id }) => id === state.selection);
const noSelection = ({ state }: Pick<ReturnType<typeof useWorkshopWindow>, "state">) =>
  selection(state) ? undefined : "Select a part first.";
const canCopy = (
  document: NonNullable<ReturnType<typeof useWorkshopWindow>["state"]["document"]>,
  part: Part,
) => !(part.slot && adultWardrobeParams(document));

function openPart(context: Pick<ReturnType<typeof useWorkshopWindow>, "store">, id: string) {
  context.store.switchStage("refine");
  revealInspector(context.store, "part");
  context.store.set({ inspectorSection: { id } });
}

type SelectionCommand = WindowCommand & { chip?: "quick" | "menu" };
const chip = (
  command: Omit<SelectionCommand, "home" | "tier" | "group" | "deck">,
): SelectionCommand => ({ home: "Refine › Part", tier: 2, group: "selection", ...command });

export const partCommands: readonly SelectionCommand[] = [
  chip({
    id: "part-nudge",
    label: "Nudge",
    exposure: "look",
    chip: "quick",
    unavailable: noSelection,
    run: (context) => openPart(context, "part-nudge-fields"),
  }),
  chip({
    id: "part-protect",
    label: "Keep shape in AI edits",
    exposure: "look",
    chip: "quick",
    unavailable: noSelection,
    run: ({ state, editor }) => {
      if (state.selection)
        editor?.protectPart(state.selection, !editor.isProtected(state.selection));
    },
  }),
  chip({
    id: "part-add",
    label: "Add a part",
    exposure: "look",
    chip: "menu",
    run: (context) => openPart(context, "part-build"),
  }),
  ...([false, true] as const).map((mirror) =>
    chip({
      id: mirror ? "part-mirror" : "part-duplicate",
      label: mirror ? "Mirror branch" : "Duplicate branch",
      exposure: "draft",
      chip: "menu",
      unavailable: ({ state }) => {
        const part = selection(state);
        return state.document && part && canCopy(state.document, part)
          ? undefined
          : "Select an editable branch.";
      },
      async run({ state, commit, editor }) {
        const selected = selection(state);
        if (!state.document || !selected) return;
        const copies = copyDetailBranch(state.document, selected, mirror);
        const summary = mirror ? "Mirror branch" : "Duplicate branch";
        const person = !editor?.session.isAgentExecuting();
        if (
          (await commit(
            { type: "edit", summary, ops: copies.map((part) => ({ op: "part.add", part })) },
            summary,
          )) &&
          person &&
          copies[0]
        )
          editor?.selectPart(copies[0].id);
      },
    }),
  ),
  chip({
    id: "part-remove",
    label: "Remove branch",
    exposure: "draft",
    chip: "menu",
    unavailable: ({ state }) => {
      const part = selection(state);
      return state.document &&
        part &&
        canCopy(state.document, part) &&
        (part.parent !== null ||
          state.document.parts.some(({ id, parent }) => id !== part.id && parent === null))
        ? undefined
        : "Select a removable branch.";
    },
    async run({ state, commit, editor }) {
      const part = selection(state);
      if (!part || !state.document) return;
      const person = !editor?.session.isAgentExecuting();
      const summary = `Remove ${part.label}`;
      if (
        (await commit(
          { type: "edit", summary, ops: removeDetailBranch(state.document, part) },
          summary,
        )) &&
        person
      )
        editor?.selectPart(part.parent);
    },
  }),
  chip({
    id: "part-seat",
    label: "Seat or release",
    exposure: "look",
    chip: "menu",
    unavailable: ({ state }) => (selection(state)?.parent ? undefined : "Select a child part."),
    run: (context) => openPart(context, "part-fit"),
  }),
  chip({
    id: "part-release",
    label: "Release seated surface",
    exposure: "draft",
    chip: "menu",
    unavailable: ({ state }) =>
      figureJoin.read(selection(state)?.features ?? {}) ? undefined : "Select a seated surface.",
    run: ({ state, commit }) =>
      commit(
        {
          type: "edit",
          ops: [{ op: "feature.set", part: state.selection, feature: figureJoin.id, value: null }],
        },
        "Release seated surface",
      ),
  }),
  chip({
    id: "part-shuffle-region",
    label: "Shuffle selected region",
    exposure: "draft",
    chip: "menu",
    unavailable: ({ state }) =>
      state.document && generatedCreature(state.document) && selection(state)
        ? undefined
        : "Select a creature region.",
    run({ state, editor, commit }) {
      const part = selection(state);
      const plan = state.document && currentCreature(state.document);
      if (!part || !state.document || !plan) return;
      const region = (part.slot ?? part.label).toLowerCase();
      const scope: Scope = /head|eye|ear|muzzle|jaw|snout/.test(region)
        ? "Head"
        : /tail|back|crest/.test(region)
          ? "Tail, back and details"
          : /wing|leg|foot|limb|arm/.test(region)
            ? "Posture and limbs"
            : "Whole creature";
      const summary = `Shuffle ${scope.toLowerCase()}`;
      return commit(
        {
          type: "edit",
          summary,
          ops: creatureEdits(
            state.document,
            plan,
            shuffleCreature(plan, scope, randomSeed(), editor?.variationDirection()),
          ),
        },
        summary,
      );
    },
  }),
  chip({
    id: "part-graft-open",
    label: "Choose a graft source",
    exposure: "look",
    chip: "menu",
    unavailable: noSelection,
    run: (context) => openPart(context, "part-graft"),
  }),
  chip({
    id: "part-pin",
    label: "Pin selection",
    exposure: "look",
    chip: "menu",
    unavailable: noSelection,
    async run({ state, store, editor }) {
      const part = selection(state);
      if (!part || state.viewportPins.length >= 16) return;
      function add(author: Actor) {
        if (!part) return;
        store.set({
          viewportPins: [
            ...store.read().viewportPins,
            {
              id: crypto.randomUUID(),
              partId: part.id,
              point: [0, 0, 0],
              text: part.label,
              createdAt: Date.now(),
              author,
            },
          ],
        });
      }
      if (editor?.session.isAgentExecuting()) {
        await editor.session.runViewportAction(({ actor }) => {
          add(actor);
          return `Pinned ${part.label}`;
        });
        return;
      }
      add({ kind: "human", id: "desktop", name: "You" });
    },
  }),
];

export type { SelectionCommand };

export function useCorePartCommands() {
  const { registry } = useWorkshopWindow();
  useWorkshopCommands(registry, partCommands);
}

export function PartCommandButton({
  command,
  label,
  pressed,
  small,
  accessibleLabel,
}: {
  command: WindowCommand;
  label?: string | undefined;
  pressed?: boolean | undefined;
  small?: boolean | undefined;
  accessibleLabel?: string | undefined;
}) {
  const context = useWorkshopWindow();
  const reason = command.unavailable?.(context);
  return (
    <ActionButton
      {...(small ? { size: "hud" as const } : {})}
      {...(command.id === "part-remove" ? { tone: "danger" as const } : {})}
      yoursOnly={command.exposure === "person"}
      aria-pressed={pressed}
      aria-label={accessibleLabel}
      disabled={!!reason}
      title={reason}
      onClick={(event) =>
        void runCommand(command, context, context.session, { event: event.nativeEvent })
      }
    >
      {label ?? command.label}
    </ActionButton>
  );
}

export function SelectionActions({
  outliner = false,
  menuOpen,
  onMenuOpenChange,
}: {
  outliner?: boolean;
  menuOpen?: boolean;
  onMenuOpenChange?: (open: boolean) => void;
}) {
  const context = useWorkshopWindow();
  const { editor, registry, state, session } = context;
  const entries: readonly SelectionCommand[] = useSyncExternalStore(
    registry.subscribe,
    registry.read,
  );
  const [localOpen, setOpen] = useState(false);
  const open = menuOpen ?? localOpen;
  const available = entries.filter((entry) => entry.chip && !entry.unavailable?.(context));
  const quick = available.filter(({ chip: placement }) => placement === "quick");
  const part = selection(state);
  useEffect(() => {
    if (outliner) return;
    function keydown(event: KeyboardEvent) {
      if (
        event.key === "F10" &&
        event.shiftKey &&
        part &&
        session.isTrusted(event) &&
        event.target instanceof Element &&
        event.target.closest("[data-shell-keymap=viewport]")
      ) {
        event.preventDefault();
        setOpen(true);
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [outliner, part, session]);
  if (!part || !available.length) return null;
  return (
    <div className="core-selection-actions" data-panel-interior>
      {!outliner &&
        quick.map((entry) => (
          <PartCommandButton
            key={entry.id}
            command={entry}
            small
            accessibleLabel={entry.id === "part-nudge" ? "Open nudge controls" : undefined}
            label={entry.id === "part-protect" ? "Keep shape" : undefined}
            pressed={entry.id === "part-protect" ? editor?.isProtected(part.id) : undefined}
          />
        ))}
      <Popover open={open} onOpenChange={onMenuOpenChange ?? setOpen}>
        <PopoverTrigger
          aria-label={outliner ? "Outliner branch actions" : "Selected part actions"}
          aria-keyshortcuts={outliner ? undefined : "Shift+F10"}
          className="core-part-menu-trigger"
        >
          ⋯
        </PopoverTrigger>
        <PopoverContent
          className="shell-menu shell-control-menu"
          onClick={(event) => {
            if (event.target instanceof Element && event.target.closest("button"))
              (onMenuOpenChange ?? setOpen)(false);
          }}
        >
          <PopoverTitle data-workshop-sr-only>
            {outliner ? "Outliner branch actions" : "Selected part actions"}
          </PopoverTitle>
          {available
            .filter((entry) => outliner || entry.chip === "menu")
            .map((entry) => (
              <PartCommandButton key={entry.id} command={entry} />
            ))}
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function Outliner() {
  const { editor, session, state } = useWorkshopWindow();
  const [menuOpen, setMenuOpen] = useState(false);
  const branches = useMemo(() => {
    const children = new Map<string | null, Part[]>();
    for (const part of state.document?.parts ?? []) {
      const group = children.get(part.parent) ?? [];
      group.push(part);
      children.set(part.parent, group);
    }
    return children;
  }, [state.document]);
  const render = (parent: string | null) => (
    <ul>
      {branches.get(parent)?.map((part) => {
        const locked = editor?.isProtected(part.id);
        return (
          <li key={part.id}>
            <div
              className="core-outliner-row"
              data-part={part.id}
              data-selected={state.selection === part.id}
            >
              <ActionButton
                size="hud"
                aria-label={`Select ${part.label}`}
                aria-pressed={state.selection === part.id}
                onContextMenu={(event) => {
                  if (!session.isTrusted(event.nativeEvent)) return;
                  event.preventDefault();
                  editor?.selectPart(part.id);
                  setMenuOpen(true);
                }}
                onKeyDown={(event) => {
                  if (
                    event.key !== "F10" ||
                    !event.shiftKey ||
                    !session.isTrusted(event.nativeEvent)
                  )
                    return;
                  event.preventDefault();
                  editor?.selectPart(part.id);
                  setMenuOpen(true);
                }}
                onClick={(event) => {
                  if (session.isTrusted(event.nativeEvent)) editor?.selectPart(part.id);
                  else if (session.isAgentExecuting())
                    void session.runViewportAction(({ actor }) => {
                      editor?.selectPart(part.id, actor);
                      return `Selected ${part.label}`;
                    });
                }}
              >
                <span>{part.label}</span>
              </ActionButton>
              <ActionButton
                size="hud"
                aria-label={`Protect ${part.label}`}
                aria-pressed={locked}
                onClick={(event) => {
                  if (session.isTrusted(event.nativeEvent) || session.isAgentExecuting())
                    editor?.protectPart(part.id, !locked);
                }}
              >
                <span aria-hidden="true" data-workshop-lock data-locked={locked} />
              </ActionButton>
            </div>
            {branches.has(part.id) && render(part.id)}
          </li>
        );
      })}
    </ul>
  );
  return (
    <section className="core-outliner" aria-label="Parts" id="outliner">
      <header>
        <h2>Parts</h2>
        <SelectionActions outliner menuOpen={menuOpen} onMenuOpenChange={setMenuOpen} />
      </header>
      {render(null)}
    </section>
  );
}

export function PartIdentity() {
  const { state } = useWorkshopWindow();
  const part = selection(state);
  if (!part) return null;
  return (
    <p className="core-part-identity">
      {part.shape} ·{" "}
      {state.document?.parts.find(({ id }) => id === part.parent)?.label ?? "Root part"}
    </p>
  );
}

export function PartTransform() {
  const { state } = useWorkshopWindow();
  const part = selection(state);
  return part && <TransformFields key={`${part.id}:${state.inspect?.revision}`} part={part} />;
}

function TransformFields({ part }: { part: Part }) {
  const { session } = useWorkshopWindow();
  const { ops, report } = useCoreEdit();
  const [size, setSize] = useState<Vec3>(part.size);
  const [position, setPosition] = useState<Vec3>(part.position);
  const [turn, setTurn] = useState<Vec3>([0, 0, 0]);
  const [color, setColor] = useState(part.color);
  const apply = (event: Event) =>
    ops(event, `Transform ${part.label}`, () => {
      const rotation = quatMultiply(
        quatMultiply(
          quatMultiply(part.rotation, quatFromAxisAngle(units.X, (turn[0] * Math.PI) / 180)),
          quatFromAxisAngle(units.Y, (turn[1] * Math.PI) / 180),
        ),
        quatFromAxisAngle(units.Z, (turn[2] * Math.PI) / 180),
      );
      return [{ op: "part.set", part: part.id, set: { size, position, rotation, color } }];
    });
  return (
    <div className="core-fields">
      {(
        [
          ["Position", position, setPosition, -100, 100],
          ["Turn", turn, setTurn, -360, 360],
          ["Size", size, setSize, 0.0005, 100],
        ] as const
      ).map(([name, values, setValue, min, max]) => (
        <fieldset key={name} className="core-axis-fields">
          <legend>
            {name} ({name === "Turn" ? "degrees" : "m"})
          </legend>
          {axes.map((axis, index) => (
            <NumberField
              key={axis}
              label={`${name} ${axis}`}
              value={values[index] ?? min}
              min={min}
              max={max}
              step={0.0005}
              onValueChange={(next) => {
                if (next === null) return;
                const updated: [number, number, number] = [...values];
                updated[index] = next;
                setValue(updated);
              }}
            />
          ))}
        </fieldset>
      ))}
      <TextField
        label="Part colour"
        value={color}
        maxLength={7}
        onValueChange={(next) => setColor(next)}
      />
      <ActionButton
        onClick={(event) => {
          if (!/^#[0-9a-f]{6}$/i.test(color)) {
            report(new Error("Enter a six-digit hex colour."));
            return;
          }
          if (session.isTrusted(event.nativeEvent) || session.isAgentExecuting())
            void apply(event.nativeEvent);
        }}
      >
        Apply transform
      </ActionButton>
    </div>
  );
}

export function PartNudge() {
  const { state } = useWorkshopWindow();
  const part = selection(state);
  return part && <NudgeFields key={`${part.id}:${state.inspect?.revision}`} part={part} />;
}

function NudgeFields({ part }: { part: Part }) {
  const [mode, setMode] = useState<"Size (%)" | "Move (cm)" | "Turn (degrees)">("Size (%)");
  const [axis, setAxis] = useState<(typeof axes)[number]>("X");
  const [amount, setAmount] = useState(10);
  const { ops } = useCoreEdit();
  return (
    <div className="core-fields">
      <ChoiceField
        label="Nudge operation"
        items={["Size (%)", "Move (cm)", "Turn (degrees)"]}
        value={mode}
        onChange={setMode}
      />
      <ChoiceField label="Nudge axis" items={axes} value={axis} onChange={setAxis} />
      <NumberField
        label="Nudge amount"
        value={amount}
        min={mode === "Size (%)" ? -99.9 : -360}
        max={360}
        step={0.1}
        onValueChange={(next) => next !== null && setAmount(next)}
      />
      <ActionButton
        onClick={() => {
          const random = randomSeed();
          setMode("Size (%)");
          const index = random % 3;
          setAxis(axes[index] ?? "X");
          const size = part.size[index] ?? 1;
          const magnitude = 3 + (random % 10);
          setAmount(
            size > 100 / (1 + magnitude / 100) ||
              (random % 20 >= 10 && size * (1 - magnitude / 100) >= 0.0005)
              ? -magnitude
              : magnitude,
          );
        }}
      >
        Small reroll
      </ActionButton>
      <ActionButton
        onClick={() => {
          setMode("Size (%)");
          setAxis("X");
          setAmount(10);
        }}
      >
        Reset nudge
      </ActionButton>
      <ActionButton
        onClick={(event) =>
          void ops(event.nativeEvent, `Nudge ${part.label}`, () => {
            const unit = units[axis];
            const change =
              mode === "Size (%)"
                ? { scale: unit.map((v) => 1 + (v * amount) / 100) }
                : mode === "Move (cm)"
                  ? { translate: unit.map((v) => (v * amount) / 100) }
                  : { rotate: quatFromAxisAngle(unit, (amount * Math.PI) / 180) };
            return [{ op: "part.transform", part: part.id, ...change }];
          })
        }
      >
        Apply nudge
      </ActionButton>
    </div>
  );
}

export function PartBuild() {
  const { editor, state } = useWorkshopWindow();
  const { ops } = useCoreEdit();
  const [shape, setShape] = useState<(typeof detailShapes)[number]>("ellipsoid");
  return (
    <div className="core-fields">
      <ChoiceField label="New part shape" items={detailShapes} value={shape} onChange={setShape} />
      <ActionButton
        disabled={!state.document}
        onClick={(event) => {
          let id: string;
          void ops(
            event.nativeEvent,
            `Add ${shape}`,
            () => {
              const part = addDetail(selection(state), shape);
              id = part.id;
              return [{ op: "part.add", part }];
            },
            () => editor?.selectPart(id),
          );
        }}
      >
        Add part
      </ActionButton>
      {partCommands
        .filter(({ id }) => ["part-duplicate", "part-mirror", "part-remove"].includes(id))
        .map((command) => (
          <PartCommandButton key={command.id} command={command} />
        ))}
    </div>
  );
}
