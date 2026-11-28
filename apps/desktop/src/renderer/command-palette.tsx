import { useRef, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@ui-sdk/react/command";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { runCommand, type CommandContext, type WindowCommand } from "./commands.js";
import type { WindowSession } from "./window-session.js";
import { fillSteering } from "./workshop-commands.js";

const categories = ["Character", "Shape", "Surface", "Motion", "Files", "Agent"] as const;
type Category = (typeof categories)[number];
type Entry = {
  id: string;
  category: Category;
  label: string;
  description: string;
  navigation?: boolean;
  shortcut?: string;
  keywords?: readonly string[];
  unavailable?: string;
  yoursOnly?: boolean;
  run: (event: Event) => void;
};

const icons: Record<Category, string> = {
  Character: "◉",
  Shape: "◇",
  Surface: "◐",
  Motion: "▷",
  Files: "▤",
  Agent: "✦",
};

const descriptions: Record<string, string> = {
  "start-new": "Choose a form on the Start stage.",
  "start-creature": "Use a procedural creature as a starting form.",
  "start-human": "Use an adult human as a starting form.",
  "start-figure": "Use an editable figure as a starting form.",
  "start-create": "Create a character from the settings on Start.",
  "character-save": "Save this character and its edit history to a file.",
  "character-open": "Import a character file into this project.",
  "project-open": "Choose a project folder to work in.",
  "project-folder": "Create a project in an empty folder.",
  "project-untitled": "Start a fresh untitled project.",
  "check-file": "Open an exported or local GLB in the Export player.",
  export: "Write a game-ready GLB to the exports folder.",
  undo: "Revert your most recent edit.",
  redo: "Reapply your most recently undone edit.",
  chat: "Open the prompt and conversation with the agent.",
  "agent-access": "Connect an agent or change its editing permissions.",
  "request-artwork": "Open an artwork request in the agent chat.",
  shuffle: "Draw a new shape within the chosen shuffle scope.",
  "draw-variation": "Draw a fresh direction for the current character.",
  limbs: "Open the controls for limbs and anatomy.",
  "generate-coat": "Try a new coat or look on the current character.",
  play: "Start or pause playback of the selected clip.",
  "focus-selection": "Centre the camera on the selection.",
  display: "Switch between viewport shading modes.",
  "body-handles": "Show or hide the body plan handles.",
  "outliner-toggle": "Show or hide the list of character parts.",
  "inspector-toggle": "Show or hide the editing panels.",
  "tool-select": "Pick a part in the viewport.",
  "tool-move": "Translate the selected part.",
  "tool-rotate": "Turn the selected part.",
  "tool-scale": "Resize the selected part.",
  "sculpt-skin": "Adjust the surface directly in the viewport.",
  pull: "Pull the surface of the selected part.",
  draw: "Draw a shape on the character.",
  place: "Place a new branch on the selected part.",
  mark: "Mark the selected surface.",
  cage: "Edit the control cage of the selected part.",
};

const commandLabels: Record<string, string> = {
  "start-new": "Start a new character",
  limbs: "Open limb controls",
  "inspector-toggle": "Toggle inspector",
  "outliner-toggle": "Toggle outliner",
};

const navigationIds = new Set([
  "start-new",
  "limbs",
  "check-file",
  "chat",
  "agent-access",
  "request-artwork",
  "outliner-toggle",
  "inspector-toggle",
]);

function categoryFor(command: WindowCommand): Category {
  if (
    ["chat", "agent-access", "request-artwork", "feature-51", "feature-57", "feature-57a"].includes(
      command.id,
    )
  )
    return "Agent";
  if (command.group === "files" || command.stage === "export" || command.tab === "export")
    return "Files";
  if (command.stage === "test" || command.tab === "motion" || command.tab === "pose")
    return "Motion";
  if (
    command.id === "generate-coat" ||
    ["surface", "face", "hair", "wear"].includes(command.tab ?? "")
  )
    return "Surface";
  if (
    command.stage === "start" ||
    ["undo", "redo", "draw-variation", "feature-65"].includes(command.id)
  )
    return "Character";
  return "Shape";
}

export function shortcutText(shortcut: string): string {
  const keys = shortcut.split("+");
  if (navigator.platform.startsWith("Mac")) {
    const symbols = { Mod: "⌘", Shift: "⇧", Alt: "⌥", Ctrl: "⌃" };
    return keys
      .map((key) =>
        key === "Mod" || key === "Shift" || key === "Alt" || key === "Ctrl"
          ? symbols[key]
          : key.toUpperCase(),
      )
      .join("");
  }
  return keys
    .map((key) => (key === "Mod" ? "Ctrl" : key.length === 1 ? key.toUpperCase() : key))
    .join("+");
}

function cardLabel(command: WindowCommand): string {
  const custom = commandLabels[command.id];
  if (custom) return custom;
  if (command.id.startsWith("camera-")) return "Set " + command.label.toLowerCase();
  if (!command.featureHome) return command.label;
  const first = command.label.split(/[;(]/)[0]?.trim() ?? command.label;
  if (
    /^(add|apply|choose|compare|copy|draw|edit|find|fit|focus|graft|inspect|keep|load|make|mark|move|open|paint|pick|place|play|pose|pull|redo|remove|replay|request|reroll|resize|save|sculpt|select|set|show|soften|test|toggle|turn|undo|use)\b/i.test(
      first,
    )
  )
    return first;
  return "Find " + first.charAt(0).toLowerCase() + first.slice(1);
}

const help = [
  ["Move between stages", "Alt+1 through Alt+5"],
  ["Cycle window regions", "F6"],
  ["Edit history", "Ctrl+Z undo · Ctrl+Shift+Z redo"],
  ["Find parts or characters", "@part name · #character name"],
  ["Find commands", ">command name · Ctrl+K"],
] as const;

export function CommandPalette({
  open,
  onClose,
  context,
  commands,
  session,
}: {
  open: boolean;
  onClose: () => void;
  context: CommandContext;
  commands: readonly WindowCommand[];
  session: WindowSession;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | null>(null);
  const activation = useRef<Event | null>(null);
  const { state, editor, store } = context;
  const entries: Entry[] = [];
  const prefix = query.trim()[0];
  const mode = prefix && "@#?>".includes(prefix) ? prefix : "";
  const text = (mode ? query.trim().slice(1) : query).trim().toLocaleLowerCase();

  if (!mode || mode === ">") {
    for (const command of commands) {
      const navigation = !!command.featureHome || navigationIds.has(command.id);
      const unavailable = command.unavailable?.(context);
      const label = cardLabel(command);
      entries.push({
        id: command.id,
        category: categoryFor(command),
        label,
        description:
          descriptions[command.id] ??
          (command.featureHome
            ? command.label
            : command.id.startsWith("camera-")
              ? "Switch to a fixed camera angle."
              : (command.home.split("›").at(-1)?.trim() ?? command.label)),
        navigation,
        ...(command.shortcut ? { shortcut: shortcutText(command.shortcut) } : {}),
        keywords: [command.label, command.home, ...(command.synonyms ?? [])],
        ...(unavailable ? { unavailable } : {}),
        yoursOnly: command.exposure === "person",
        run: (event) => {
          void runCommand(command, context, session, { event });
        },
      });
    }
  }
  if (mode === "@") {
    for (const part of state.document?.parts ?? [])
      entries.push({
        id: part.id,
        category: "Shape",
        label: "Select " + part.label,
        description: "Select this part in the character.",
        navigation: true,
        keywords: [part.id],
        run: () => editor?.selectPart(part.id),
      });
  }
  if (mode === "#") {
    for (const character of state.characters)
      entries.push({
        id: character.documentId,
        category: "Character",
        label: "Open " + (character.label ?? character.documentId),
        description: "Open this character from the current project.",
        navigation: true,
        run: () => editor?.chooseCharacter(character.documentId),
      });
  }
  if (mode === "?") {
    for (const [label, shortcut] of help)
      entries.push({
        id: label,
        category: "Character",
        label,
        description: shortcut,
        run: () => store.set({ status: shortcut }),
      });
  }
  const participant = state.session?.participants.find(
    ({ actor, status }) => actor.kind === "agent" && status !== "offline",
  );
  if (!mode && text && participant)
    entries.unshift({
      id: "ask",
      category: "Agent",
      label: "Ask " + (participant.actor.name ?? participant.actor.id),
      description: query.trim(),
      navigation: true,
      run: (event) => {
        store.set({ chatOpen: true });
        fillSteering(query.trim(), event);
      },
    });

  const filtered = entries.filter(
    (entry) =>
      (!category || entry.category === category) &&
      [entry.label, entry.description, ...(entry.keywords ?? [])]
        .join(" ")
        .toLocaleLowerCase()
        .includes(text),
  );

  function close() {
    onClose();
    setQuery("");
    setCategory(null);
    activation.current = null;
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(shown) => {
        if (!shown) close();
      }}
    >
      <DialogBackdrop className="shell-backdrop" data-agent-hidden />
      <DialogContent
        className="shell-palette"
        initialFocus="#command-search"
        data-agent-hidden
        onKeyDownCapture={(event) => {
          if (event.key === "Enter" && session.isTrusted(event.nativeEvent))
            activation.current = event.nativeEvent;
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          close();
        }}
        onClickCapture={(event) => {
          if (session.isTrusted(event.nativeEvent)) activation.current = event.nativeEvent;
        }}
      >
        <DialogTitle>Everything drawer</DialogTitle>
        <Command
          aria-label="Workshop commands"
          query={query}
          onQueryChange={setQuery}
          filter={false}
          onAction={(id, { event }) => {
            const entry = filtered.find((item) => item.id === id);
            const current = session.isTrusted(event) ? event : activation.current;
            activation.current = null;
            if (!entry || !current || !session.isTrusted(current)) return;
            entry.run(current);
            if (!entry.unavailable) close();
          }}
        >
          <CommandInput
            id="command-search"
            aria-label="Search workshop commands"
            placeholder="Command, @part, #character, ?help"
          />
          <ToggleGroup
            aria-label="Command categories"
            deselectable={false}
            value={[category ?? "All"]}
            onValueChange={(value) => {
              setCategory(categories.find((item) => item === value[0]) ?? null);
            }}
          >
            {["All", ...categories].map((item) => (
              <Toggle key={item} value={item}>
                {item}
              </Toggle>
            ))}
          </ToggleGroup>
          <CommandEmpty>No matching commands.</CommandEmpty>
          <CommandList>
            {filtered.map((entry) => (
              <CommandItem
                key={entry.id}
                value={entry.id}
                data-navigation={entry.navigation ? "" : undefined}
                data-unavailable={entry.unavailable ? "" : undefined}
                aria-description={entry.yoursOnly ? "Only you" : undefined}
              >
                <span className="shell-command-icon" aria-hidden="true">
                  {icons[entry.category]}
                </span>
                <span className="shell-command-copy">
                  <strong>{entry.label}</strong>
                  <small title={entry.unavailable ?? entry.description}>
                    {entry.navigation ? "→ " : ""}
                    {entry.unavailable ?? entry.description}
                  </small>
                </span>
                {entry.shortcut && <kbd>{entry.shortcut}</kbd>}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
