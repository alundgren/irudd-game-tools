import { EditButton } from "../edit-button.js";
import { useCoreEdit } from "./core-edit.js";
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import { Button } from "@ui-sdk/react/button";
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
import { MenuItem } from "@ui-sdk/react/menu";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/react/tree";
import { useWorkshopWindow } from "../workshop-context.js";
import { useActInput } from "../act-field.js";
import {
  revealInspector,
  runCommand,
  type WindowCommand,
  useWorkshopCommands,
} from "../commands.js";
import {
  disabledWith,
  ActionButton,
  Chevron,
  MenuButton,
  ChoiceField,
  ReasonSlot,
} from "../ui/controls.js";
import { SelectionIdentity, SelectionMark } from "../ui/feedback.js";
import { shortcutText } from "../command-palette.js";
import { NumberField, randomSeed } from "./core-fields.js";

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
const editableBranch = (state: ReturnType<typeof useWorkshopWindow>["state"]) => {
  const part = selection(state);
  return !!state.document && !!part && canCopy(state.document, part);
};

function openPart(context: Pick<ReturnType<typeof useWorkshopWindow>, "store">, id: string) {
  context.store.switchStage("refine");
  revealInspector(context.store, "part");
  context.store.set({
    inspectorSection: {
      id: id === "part-build" && !context.store.read().selection ? "part-start" : id,
    },
  });
}

type SelectionCommand = WindowCommand & {
  chip?: "quick" | "menu";
  applies?: (state: ReturnType<typeof useWorkshopWindow>["state"]) => boolean;
};
const chip = (
  command: Omit<SelectionCommand, "home" | "tier" | "group" | "deck" | "category">,
): SelectionCommand => ({
  home: "Refine › Part",
  tier: 2,
  group: "selection",
  category: "Shape",
  ...command,
});

export const partCommands: readonly SelectionCommand[] = [
  chip({
    id: "part-nudge",
    description: "Adjust the position of the selected part.",
    navigation: "Refine",
    label: "Nudge",
    exposure: "look",
    chip: "quick",
    unavailable: noSelection,
    run: (context) => openPart(context, "part-nudge-fields"),
  }),
  chip({
    id: "part-protect",
    description: "Keep the selected shape available but protected during agent edits.",
    label: "Keep shape in AI edits",
    exposure: "look",
    chip: "quick",
    shortcut: "L",
    unavailable: noSelection,
    run: ({ state, editor }) => {
      if (!state.selection || !editor) return;
      const locked = editor.isProtected(state.selection);
      if (locked && editor.session.isAgentExecuting())
        throw new Error("Only you can release shape protection.");
      editor.protectPart(state.selection, !locked);
    },
  }),
  chip({
    id: "part-add",
    description: "Find the construction tools for this part.",
    navigation: "Refine",
    label: "Add a part",
    exposure: "look",
    chip: "menu",
    run: (context) => openPart(context, "part-build"),
  }),
  ...([false, true] as const).map((mirror) =>
    chip({
      id: mirror ? "part-mirror" : "part-duplicate",
      label: mirror ? "Mirror branch" : "Duplicate branch",
      description: mirror
        ? "Copy the selected branch on the opposite side."
        : "Copy the selected branch.",
      exposure: "draft",
      chip: "menu",
      applies: editableBranch,
      shortcut: mirror ? "Mod+M" : "Shift+D",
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
    description: "Delete the selected part and its descendants.",
    label: "Remove branch",
    exposure: "draft",
    chip: "menu",
    shortcut: "Delete",
    applies: editableBranch,
    unavailable: ({ state }) => {
      const part = selection(state);
      return state.document &&
        part &&
        canCopy(state.document, part) &&
        (part.parent !== null ||
          state.document.parts.some(({ id, parent }) => id !== part.id && parent === null))
        ? undefined
        : "Select a child or another removable branch.";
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
    description: "Fit the selected surface onto the parent.",
    label: "Seat or release",
    exposure: "look",
    chip: "menu",
    applies: (state) => !!selection(state)?.parent,
    unavailable: ({ state }) => (selection(state)?.parent ? undefined : "Select a child part."),
    run: (context) => openPart(context, "part-fit"),
  }),
  chip({
    id: "part-release",
    description: "Free the selected surface from its parent fit.",
    label: "Release seated surface",
    exposure: "draft",
    chip: "menu",
    applies: (state) => !!selection(state)?.parent,
    unavailable: ({ state }) => {
      const part = selection(state);
      if (!part?.parent) return "Select a child part.";
      return figureJoin.read(part.features) ? undefined : "Seat this surface first.";
    },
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
    description: "Explore another shape for the selected region.",
    label: "Shuffle selected region",
    exposure: "draft",
    chip: "menu",
    applies: (state) => !!state.document && generatedCreature(state.document),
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
    description: "Choose a donor and an attachment mode.",
    navigation: "Refine",
    label: "Choose a graft source",
    exposure: "look",
    chip: "menu",
    unavailable: noSelection,
    run: (context) => {
      openPart(context, "part-build");
      context.store.set({ inspectorSection: { id: "part-build", item: "graft", focus: true } });
    },
  }),
  chip({
    id: "part-pin",
    description: "Leave a viewport marker for your agent.",
    label: "Pin selection",
    exposure: "look",
    chip: "menu",
    unavailable: ({ state }) =>
      noSelection({ state }) ??
      (state.viewportPins.length >= 16 ? "Dismiss a pin before adding another." : undefined),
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

export function PartSelectionIdentity({ part }: { part: Part }) {
  return <SelectionIdentity name={part.label} kind="Part" count={1} />;
}

export function AgentSelectionLabel({ author }: { author: Actor }) {
  return (
    <span className="part-selection-author">
      <span data-workshop-diamond aria-hidden="true" />
      {author.name ?? author.id} selected
    </span>
  );
}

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
  protectedPart,
}: {
  command: WindowCommand;
  label?: string | undefined;
  pressed?: boolean | undefined;
  small?: boolean | undefined;
  accessibleLabel?: string | undefined;
  protectedPart?: boolean | undefined;
}) {
  const context = useWorkshopWindow();
  const reason = command.unavailable?.(context);
  const shortcut = command.shortcut && shortcutText(command.shortcut);
  return (
    <ActionButton
      {...(small ? { size: "hud" as const, render: <ToolbarButton /> } : {})}
      {...(command.id === "part-remove" ? { tone: "danger" as const } : {})}
      yoursOnly={command.exposure === "person" || !!protectedPart}
      data-protection-active={protectedPart || undefined}
      aria-pressed={pressed}
      aria-label={accessibleLabel}
      aria-keyshortcuts={small ? command.shortcut : undefined}
      {...disabledWith(reason)}
      title={shortcut}
      onClick={(event) =>
        void runCommand(command, context, context.session, { event: event.nativeEvent })
      }
    >
      {protectedPart && <span className="core-lock-icon" aria-hidden="true" />}
      {label ?? command.label}
    </ActionButton>
  );
}

export function SelectionActions({
  partId,
  menuOpen,
  onMenuOpenChange,
}: {
  partId?: string;
  menuOpen?: boolean;
  onMenuOpenChange?: (open: boolean) => void;
}) {
  const workshop = useWorkshopWindow();
  const outliner = partId !== undefined;
  const state = outliner ? { ...workshop.state, selection: partId } : workshop.state;
  const context = outliner ? { ...workshop, state } : workshop;
  const { editor, registry, session } = context;
  const entries: readonly SelectionCommand[] = useSyncExternalStore(
    registry.subscribe,
    registry.read,
  );
  const [localOpen, setOpen] = useState(false);
  const open = menuOpen ?? localOpen;
  const available = entries.filter(
    (entry) => entry.chip && (entry.applies ? entry.applies(state) : !entry.unavailable?.(context)),
  );
  const quick = available.filter(({ chip: placement }) => placement === "quick");
  const part = selection(state);
  const locked = !!part && !!editor?.isProtected(part.id);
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
    <Toolbar
      className="core-selection-actions"
      aria-label={outliner ? "Outliner part controls" : "Selected part controls"}
      data-panel-interior
    >
      {!outliner &&
        state.stage === "refine" &&
        quick.map((entry) => (
          <PartCommandButton
            key={entry.id}
            command={entry}
            small
            accessibleLabel={entry.id === "part-nudge" ? "Open nudge controls" : undefined}
            label={entry.id === "part-protect" ? "Keep shape" : undefined}
            pressed={entry.id === "part-protect" ? locked : undefined}
            protectedPart={entry.id === "part-protect" && locked}
          />
        ))}
      <MenuButton
        menu={{}}
        inToolbar
        open={open}
        onOpenChange={onMenuOpenChange ?? setOpen}
        label={outliner ? "Outliner branch actions" : "Selected part actions"}
        hiddenFromAgent={outliner && workshop.state.selection !== partId}
        trigger={{
          "aria-keyshortcuts": "Shift+F10",
          ...(outliner ? { tabIndex: -1, onClick: (event) => event.stopPropagation() } : {}),
        }}
        hint={
          outliner ? `Actions for ${part.label} (Shift+F10)` : "Selected part actions (Shift+F10)"
        }
        className="core-part-menu-trigger"
        contentClassName="shell-menu core-part-menu"
        popupTitle="Part actions"
        affordance="ellipsis"
      >
        {available
          .filter(
            (entry) =>
              (outliner || state.stage !== "refine" || entry.chip === "menu" || entry.shortcut) &&
              !(entry.id === "part-protect" && locked),
          )
          .map((entry) => (
            <PartMenuItem
              key={entry.id}
              command={entry}
              reason={entry.unavailable?.(context)}
              onSelect={(event) => void runCommand(entry, context, session, { event })}
            />
          ))}
      </MenuButton>
    </Toolbar>
  );
}

function PartMenuItem({
  command,
  reason,
  onSelect,
}: {
  command: SelectionCommand;
  reason: string | undefined;
  onSelect: (event: Event) => void;
}) {
  const reasonId = useId();
  const shortcut = command.shortcut;
  return (
    <MenuItem
      value={command.id}
      aria-label={command.label}
      aria-keyshortcuts={shortcut?.replace("Mod+", "Control+")}
      aria-describedby={reason ? reasonId : undefined}
      title={reason}
      data-shortcut={shortcut && shortcutText(shortcut)}
      data-danger={command.id === "part-remove" || undefined}
      data-agent-hidden={command.exposure === "person" || undefined}
      disabled={!!reason}
      onSelect={onSelect}
    >
      <span>
        {command.label}
        {reason && <ReasonSlot id={reasonId}>{reason}</ReasonSlot>}
      </span>
    </MenuItem>
  );
}

export function Outliner() {
  const { editor, session, state } = useWorkshopWindow();
  const [menuPart, setMenuPart] = useState<string>();
  const labelPrefix = useId();
  const [hoverPreview] = useState(() => Symbol("Outliner hover"));
  const [focusPreview] = useState(() => Symbol("Outliner focus"));
  useEffect(
    () => () => {
      editor?.viewport.previewAffectedParts([], hoverPreview);
      editor?.viewport.previewAffectedParts([], focusPreview);
    },
    [editor, state.documentId, hoverPreview, focusPreview],
  );
  const [tree, setTree] = useState<{
    documentId: string | undefined;
    selection: string | null;
    expanded: string[];
  }>({ documentId: state.documentId, selection: null, expanded: [] });
  const branches = useMemo(() => {
    const anatomy = (part: Part) => {
      if (/\b(body|torso|trunk|pelvis)\b/i.test(part.label)) return 0;
      if (/\b(head|neck)\b/i.test(part.label)) return 1;
      if (/\b(arm|hand|shoulder)\b/i.test(part.label)) return 2;
      if (/\bwing\b/i.test(part.label)) return 3;
      if (/\b(leg|thigh|foot)\b/i.test(part.label)) return 4;
      if (/\btail\b/i.test(part.label)) return 5;
      return 6;
    };
    const children = new Map<string | null, Part[]>();
    for (const part of state.document?.parts ?? []) {
      const group = children.get(part.parent) ?? [];
      group.push(part);
      children.set(part.parent, group);
    }
    for (const group of children.values())
      group.sort(
        (a, b) =>
          anatomy(a) - anatomy(b) || a.label.localeCompare(b.label, undefined, { numeric: true }),
      );
    return children;
  }, [state.document]);
  const parts = state.document?.parts;
  if (tree.documentId !== state.documentId || tree.selection !== state.selection) {
    const ancestors: string[] = [];
    let ancestor = parts?.find(({ id }) => id === state.selection)?.parent;
    while (ancestor) {
      ancestors.push(ancestor);
      const parent = ancestor;
      ancestor = parts?.find(({ id }) => id === parent)?.parent;
    }
    setTree({
      documentId: state.documentId,
      selection: state.selection,
      expanded: ancestors,
    });
  }
  function openMenu(part: Part, event: Event) {
    if (!session.isTrusted(event)) return;
    event.preventDefault();
    event.stopPropagation();
    editor?.selectPart(part.id);
    setMenuPart(part.id);
  }
  const render = (parent: string | null, depth = 0) =>
    branches.get(parent)?.map((part) => {
      const locked = editor?.isProtected(part.id) ?? false;
      const children = branches.has(part.id);
      const selected = state.selection === part.id;
      const looking =
        state.viewportHighlight?.partId === part.id || state.agentCue?.partId === part.id;
      return (
        <TreeItem
          key={part.id}
          value={part.id}
          data-part-id={part.id}
          aria-labelledby={`${labelPrefix}-${part.id}`}
          aria-description={looking ? "Agent is looking at this part." : undefined}
          onFocus={(event) => {
            if (
              event.currentTarget === event.target &&
              event.currentTarget.matches(":focus-visible")
            )
              editor?.viewport.previewAffectedParts([part.id], focusPreview);
          }}
          onBlur={(event) => {
            if (event.currentTarget === event.target)
              editor?.viewport.previewAffectedParts([], focusPreview);
          }}
          onContextMenu={(event) => openMenu(part, event.nativeEvent)}
          onKeyDown={(event) => {
            if (event.key === "F10" && event.shiftKey) openMenu(part, event.nativeEvent);
          }}
        >
          <TreeItemLabel
            className="core-outliner-row"
            data-part={part.id}
            data-indent={Math.min(depth, 3)}
            title={part.label}
            onPointerEnter={() => {
              if (!selected) editor?.viewport.previewAffectedParts([part.id], hoverPreview);
            }}
            onPointerLeave={() => editor?.viewport.previewAffectedParts([], hoverPreview)}
          >
            {children ? (
              <TreeItemIndicator
                aria-label={`${tree.expanded.includes(part.id) ? "Collapse" : "Expand"} ${part.label}`}
              >
                <Chevron />
              </TreeItemIndicator>
            ) : (
              <span className="core-tree-leaf" />
            )}
            {selected && <SelectionMark />}
            <span className="core-tree-name" id={`${labelPrefix}-${part.id}`}>
              {part.label}
            </span>
            {looking && (
              <span className="core-tree-agent" data-workshop-diamond aria-hidden="true" />
            )}
            <Button
              className="core-tree-lock"
              type="button"
              tabIndex={-1}
              data-agent-hidden
              data-locked={locked}
              aria-label={locked ? `Release protection for ${part.label}` : `Protect ${part.label}`}
              title={locked ? "Release protection (L)" : "Keep shape in AI edits (L)"}
              onClick={(event) => {
                event.stopPropagation();
                if (session.isTrusted(event.nativeEvent)) editor?.protectPart(part.id, !locked);
              }}
            >
              <span className="core-lock-icon" aria-hidden="true" />
            </Button>
            <SelectionActions
              partId={part.id}
              menuOpen={menuPart === part.id}
              onMenuOpenChange={(open) => {
                if (open && !selected) editor?.selectPart(part.id);
                setMenuPart(open ? part.id : undefined);
              }}
            />
          </TreeItemLabel>
          {children && <TreeGroup>{render(part.id, depth + 1)}</TreeGroup>}
        </TreeItem>
      );
    });
  return (
    <section className="core-outliner" aria-label="Parts outliner" id="outliner">
      <header>
        <h2>Parts</h2>
      </header>
      <Tree
        aria-label="Parts"
        keepMounted
        value={state.selection}
        expanded={tree.expanded}
        onExpandedChange={(expanded) => setTree({ ...tree, expanded })}
        onValueChange={(part, details) => {
          if (session.isTrusted(details.event)) editor?.selectPart(part);
          else if (details.source === "agent" && session.isAgentExecuting())
            void session.runViewportAction(({ actor }) => {
              editor?.selectPart(part, actor);
              return `Selected ${parts?.find(({ id }) => id === part)?.label ?? "no part"}`;
            });
          else details.cancel();
        }}
      >
        {render(null)}
      </Tree>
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
  const { editor, state, session } = useWorkshopWindow();
  const { preview } = useCoreEdit();
  const [size, setSize, sizeDraft] = useActInput<Vec3>(session, part.size);
  const [position, setPosition, positionDraft] = useActInput<Vec3>(session, part.position);
  const [turn, setTurn, turnDraft] = useActInput<Vec3>(session, [0, 0, 0]);
  const dirty =
    turn.some((value) => value !== 0) ||
    position.some((value, axis) => value !== part.position[axis]) ||
    size.some((value, axis) => value !== part.size[axis]);
  const apply = preview(`Transform ${part.label}`, () => {
    const rotation = quatMultiply(
      quatMultiply(
        quatMultiply(part.rotation, quatFromAxisAngle(units.X, (turn[0] * Math.PI) / 180)),
        quatFromAxisAngle(units.Y, (turn[1] * Math.PI) / 180),
      ),
      quatFromAxisAngle(units.Z, (turn[2] * Math.PI) / 180),
    );
    return [{ op: "part.set", part: part.id, set: { size, position, rotation } }];
  });
  return (
    <div className="core-fields">
      {(
        [
          ["Position", position, setPosition, -100, 100, positionDraft],
          ["Turn", turn, setTurn, -360, 360, turnDraft],
          ["Size", size, setSize, 0.0005, 100, sizeDraft],
        ] as const
      ).map(([name, values, setValue, min, max, draft]) => (
        <fieldset key={name} className="core-axis-fields">
          <legend>
            {name} ({name === "Turn" ? "degrees" : "m"})
          </legend>
          {axes.map((axis, index) => (
            <NumberField
              key={axis}
              label={`${name} ${axis}`}
              draft={draft}
              value={values[index] ?? min}
              min={min}
              max={max}
              step={0.0005}
              onValueChange={(next, source) => {
                if (next === null) return;
                const updated: [number, number, number] = [...values];
                updated[index] = next;
                setValue(updated, source);
              }}
            />
          ))}
        </fieldset>
      ))}
      <EditButton
        {...apply}
        editor={editor}
        character={state.document}
        disabled={!dirty}
        reason="Change a transform value first."
      >
        Apply transform
      </EditButton>
    </div>
  );
}

export function PartNudge() {
  const { state } = useWorkshopWindow();
  const part = selection(state);
  return part && <NudgeFields key={`${part.id}:${state.inspect?.revision}`} part={part} />;
}

function NudgeFields({ part }: { part: Part }) {
  const { session } = useWorkshopWindow();
  const [mode, setMode, modeDraft] = useActInput<"Size (%)" | "Move (cm)" | "Turn (degrees)">(
    session,
    "Size (%)",
  );
  const [axis, setAxis, axisDraft] = useActInput<(typeof axes)[number]>(session, "X");
  const [amount, setAmount, amountDraft] = useActInput(session, 10);
  const { ops } = useCoreEdit();
  return (
    <div className="core-fields">
      <ChoiceField
        label="Nudge operation"
        draft={modeDraft}
        items={["Size (%)", "Move (cm)", "Turn (degrees)"]}
        value={mode}
        onChange={setMode}
      />
      <ChoiceField
        label="Nudge axis"
        draft={axisDraft}
        items={axes}
        value={axis}
        onChange={setAxis}
      />
      <NumberField
        label="Nudge amount"
        draft={amountDraft}
        value={amount}
        min={mode === "Size (%)" ? -99.9 : -360}
        max={360}
        step={0.1}
        onValueChange={(next, source) => next !== null && setAmount(next, source)}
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
        tier={1}
        tone="primary"
        size="compact"
        disabled={amount === 0}
        reason="Enter a nudge amount other than zero."
        onClick={(event) =>
          void ops(
            event.nativeEvent,
            `${mode === "Turn (degrees)" ? "Turn" : mode === "Move (cm)" ? "Move" : "Resize"} ${part.label.replace(/_/g, " ")} ${axis} ${amount}${mode === "Turn (degrees)" ? "°" : mode === "Move (cm)" ? " cm" : "%"}`,
            () => {
              const unit = units[axis];
              const change =
                mode === "Size (%)"
                  ? { scale: unit.map((v) => 1 + (v * amount) / 100) }
                  : mode === "Move (cm)"
                    ? { translate: unit.map((v) => (v * amount) / 100) }
                    : { rotate: quatFromAxisAngle(unit, (amount * Math.PI) / 180) };
              return [{ op: "part.transform", part: part.id, ...change }];
            },
          )
        }
      >
        Apply nudge
      </ActionButton>
    </div>
  );
}

export function PartBuild({ empty = false }: { empty?: boolean } = {}) {
  const { editor, state, session, store } = useWorkshopWindow();
  const { ops, report } = useCoreEdit();
  const [shape, setShape, draft] = useActInput<(typeof detailShapes)[number]>(session, "ellipsoid");
  const [pickerOpen, setPickerOpen] = useState(false);
  const viewport = editor?.viewport;
  const placing = state.detailPlacement;
  const placementLabel = "Placing… Esc to cancel";
  useEffect(
    () => () => {
      viewport?.cancelDetailPlacement();
    },
    [viewport, state.stage, shape],
  );
  const fields = (
    <>
      <ChoiceField
        label="New part shape"
        draft={draft}
        items={detailShapes}
        value={shape}
        onChange={setShape}
      />
      <ActionButton
        tier={1}
        tone="primary"
        size="compact"
        disabled={!state.document}
        reason="Open or create a character first."
        aria-pressed={placing}
        aria-description="Place the shape on the selected part, or on the main part when no part is selected. Keyboard and agent activation attach it at the surface nearest the view centre."
        onClick={(event) => {
          const current = store.read();
          const parent =
            selection(current) ?? current.document?.parts.find(({ parent }) => parent === null);
          const source = event.nativeEvent;
          if (placing && session.isTrusted(source) && viewport?.cancelDetailPlacement()) return;
          const attach = (part: Part, input: Event) =>
            void ops(
              input,
              `Add ${shape}`,
              () => [{ op: "part.add", part }],
              () => editor?.selectPart(part.id),
            );
          try {
            if (parent && viewport && source.detail > 0 && session.isTrusted(source)) {
              viewport.cancelDetailPlacement();
              editor?.setShapeMode("Select");
              const name = parent.label.charAt(0).toUpperCase() + parent.label.slice(1);
              const status = `Click on ${name} to place the ${shape}`;
              const previous = store.read().status;
              viewport.beginDetailPlacement(parent, shape, attach, () => {
                const current = store.read().status;
                const ownsStatus =
                  current === status ||
                  current?.startsWith(`No front-facing surface on ${parent.label}`);
                store.set({ detailPlacement: false, ...(ownsStatus ? { status: previous } : {}) });
              });
              store.set({ status, detailPlacement: true });
            } else {
              attach(
                parent && viewport
                  ? viewport.detailAtViewCentre(parent, shape)
                  : addDetail(parent, shape),
                source,
              );
            }
            setPickerOpen(false);
          } catch (error) {
            report(error);
          }
        }}
      >
        {placing ? placementLabel : empty ? "Create part" : "Add part"}
      </ActionButton>
    </>
  );
  if (empty)
    return (
      <MenuButton
        label={placing ? placementLabel : "Add part"}
        contentClassName="shell-menu"
        popupTitle="New part"
        closeOnAction={false}
        trigger={{
          render: <ActionButton tier={2} />,
          "aria-pressed": placing,
        }}
        open={pickerOpen}
        onOpenChange={(open) => {
          if (open && placing && viewport?.cancelDetailPlacement()) return;
          setPickerOpen(open);
        }}
      >
        <div className="core-fields">{fields}</div>
      </MenuButton>
    );
  return (
    <div className="core-fields">
      {fields}
      {state.selection &&
        partCommands
          .filter(
            ({ id, applies }) =>
              ["part-duplicate", "part-mirror", "part-remove"].includes(id) &&
              (applies?.(state) ?? true),
          )
          .map((command) => <PartCommandButton key={command.id} command={command} />)}
    </div>
  );
}
