import { useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from "@ui-sdk/react/command";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { runCommand, type CommandContext, type WindowCommand } from "./commands.js";
import type { WindowSession } from "./window-session.js";
import { fillSteering } from "./workshop-commands.js";

interface Entry {
  id: string;
  label: string;
  home: string;
  shortcut?: string;
  keywords?: readonly string[];
  unavailable?: string;
  run: (event?: Event) => void;
}

const groups = [
  "On the selection",
  "This stage",
  "Everywhere",
  "Characters and files",
  "Ask the agent",
] as const;
const help = [
  ["Move between stages", "Alt+1 through Alt+5"],
  ["Cycle window regions", "F6"],
  ["Edit history", "Ctrl+Z undo · Ctrl+Shift+Z redo"],
  ["Find parts or characters", "@part name · #character name"],
  ["Find commands", ">command name · Ctrl+K"],
];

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
  const { state, editor, store } = context;
  const byGroup: Record<(typeof groups)[number], Entry[]> = {
    "On the selection": [],
    "This stage": [],
    Everywhere: [],
    "Characters and files": [],
    "Ask the agent": [],
  };
  const prefix = query.trim()[0];
  const mode = prefix && "@#?>".includes(prefix) ? prefix : "";
  const text = (mode ? query.trim().slice(1) : query).trim().toLocaleLowerCase();
  const match = (entry: Entry) =>
    [entry.label, entry.home, ...(entry.keywords ?? [])]
      .join(" ")
      .toLocaleLowerCase()
      .includes(text);

  if (!mode || mode === ">")
    for (const command of commands) {
      const group =
        command.group === "selection" && state.selection
          ? "On the selection"
          : command.group === "files"
            ? "Characters and files"
            : command.stage === state.stage
              ? "This stage"
              : "Everywhere";
      const unavailable = command.unavailable?.(context);
      byGroup[group].push({
        id: command.id,
        label: command.label,
        home: command.home,
        ...(command.shortcut ? { shortcut: command.shortcut.toLowerCase() } : {}),
        ...(command.synonyms ? { keywords: command.synonyms } : {}),
        ...(unavailable ? { unavailable } : {}),
        run: (event) => {
          void runCommand(command, context, session, event ? { event } : undefined);
        },
      });
    }
  if (mode === "@")
    for (const part of state.document?.parts ?? []) {
      byGroup["On the selection"].push({
        id: part.id,
        label: part.label,
        home: "Character › Parts",
        keywords: [part.id],
        run: () => editor?.selectPart(part.id),
      });
    }
  if (mode === "#")
    for (const character of state.characters) {
      byGroup["Characters and files"].push({
        id: character.documentId,
        label: character.label ?? character.documentId,
        home: "Project › Characters",
        run: () => editor?.chooseCharacter(character.documentId),
      });
    }
  if (mode === "?")
    for (const [label, home] of help) {
      if (label && home)
        byGroup.Everywhere.push({
          id: label,
          label,
          home,
          run: () => store.set({ status: home }),
        });
    }
  const participant = state.session?.participants.find(
    ({ actor, status }) => actor.kind === "agent" && status !== "offline",
  );
  if (!mode && text && participant) {
    byGroup["Ask the agent"].push({
      id: "ask",
      label: `Ask ${participant.actor.name ?? participant.actor.id}`,
      home: query.trim(),
      run: () => {
        store.set({ chatOpen: true });
        fillSteering(query.trim(), true);
      },
    });
  }
  const entries = groups.flatMap((group) => byGroup[group].filter(match));

  function close() {
    onClose();
    setQuery("");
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
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          close();
        }}
      >
        <DialogTitle>Command palette</DialogTitle>
        <Command
          aria-label="Workshop commands"
          query={query}
          onQueryChange={setQuery}
          filter={false}
          onAction={(id, { event }) => {
            const entry = entries.find((item) => item.id === id);
            if (!entry) return;
            entry.run(event);
            if (!entry.unavailable) close();
          }}
        >
          <CommandInput
            id="command-search"
            aria-label="Search workshop commands"
            placeholder="Command, @part, #character, ?help"
          />
          <CommandEmpty>No matching commands.</CommandEmpty>
          <CommandList>
            {groups.map((group) => {
              const items = byGroup[group].filter(match);
              return (
                items.length > 0 && (
                  <CommandGroup key={group}>
                    <CommandGroupLabel>{group}</CommandGroupLabel>
                    {items.map((entry) => (
                      <CommandItem
                        key={entry.id}
                        value={entry.id}
                        data-unavailable={entry.unavailable ? "" : undefined}
                      >
                        <span>
                          {entry.label}
                          <small>{entry.home}</small>
                          {entry.unavailable && <small>{entry.unavailable}</small>}
                        </span>
                        {entry.shortcut && <kbd>{entry.shortcut}</kbd>}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )
              );
            })}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
