import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  createCommandController,
} from "@ui-sdk/react/command";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { revealProgressAfter } from "./action-feedback.js";
import {
  runCommand,
  type CommandContext,
  type CommandCategory,
  type WindowCommand,
} from "./commands.js";
import { minimumBusyTime, ReasonSlot, StaticTag } from "./ui/controls.js";
import type { ActionSource, WindowSession } from "./window-session.js";
import { fillSteering } from "./workshop-commands.js";

const categories = ["Character", "Shape", "Surface", "Motion", "Files", "Agent"] as const;
const defaultBusyLabel = "Working…";
const openingCharacterLabel = "Opening…";
const progressHandoffAfter = 3000;
type PendingCard = false | string;
type Category = CommandCategory;
type Entry = {
  id: string;
  category: Category;
  label: string;
  description: string;
  navigation?: string;
  verb?: "Select" | "Open";
  busyLabel?: string;
  stageRank?: number;
  shortcut?: string;
  keywords?: readonly string[];
  unavailable?: string;
  yoursOnly?: boolean;
  run: (event: Event, onProgress?: ActionSource["onProgress"]) => void | Promise<unknown>;
};

const icons: Record<Category, string> = {
  Character: "◉",
  Shape: "◇",
  Surface: "◐",
  Motion: "▷",
  Files: "▤",
  Agent: "✦",
};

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

function words(value: string): string[] {
  return value.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function score(entry: Entry, tokens: readonly string[]): number {
  if (entry.id === "ask") return 0;
  const title = words(entry.label);
  const searchable = [...title, ...words([entry.description, ...(entry.keywords ?? [])].join(" "))];
  if (!tokens.every((token) => searchable.some((word) => word.includes(token)))) return -1;
  const labelMatches = tokens.filter((token) =>
    title.some((word) => word.startsWith(token)),
  ).length;
  const firstWord = title[0];
  const leading = firstWord && tokens.some((token) => firstWord.startsWith(token));
  if (!entry.navigation && leading && labelMatches === tokens.length) return 100;
  if (labelMatches === tokens.length) return 80;
  return (
    10 +
    labelMatches * 3 +
    tokens.filter((token) => searchable.some((word) => word.startsWith(token))).length
  );
}

const help = [
  ["Move between stages", "Alt+1 through Alt+5"],
  ["Cycle window regions", "F6"],
  ["Edit history", "Ctrl+Z undo · Ctrl+Shift+Z redo"],
  ["Find parts or characters", "@part name · #character name"],
  ["Find commands", ">command name · Ctrl+K"],
] as const;

function CommandCard({ entry, pending }: { entry: Entry; pending: PendingCard | undefined }) {
  const reasonId = useId();
  const accessId = useId();
  const { unavailable, navigation, busyLabel } = entry;
  return (
    <CommandItem
      value={entry.id}
      data-navigation={navigation ? "" : undefined}
      data-unavailable={unavailable ? "" : undefined}
      data-command-busy={Boolean(pending) || undefined}
      aria-busy={pending !== undefined || undefined}
      aria-disabled={pending !== undefined || undefined}
      aria-label={unavailable ? entry.label : undefined}
      aria-describedby={
        unavailable ? (entry.yoursOnly ? `${reasonId} ${accessId}` : reasonId) : undefined
      }
      aria-description={!unavailable && entry.yoursOnly ? "Only you" : undefined}
    >
      <span className="shell-command-icon" aria-hidden="true">
        {icons[entry.category]}
      </span>
      <span className="shell-command-copy">
        <strong>{entry.label}</strong>
        {unavailable ? (
          <>
            <ReasonSlot id={reasonId}>{unavailable}</ReasonSlot>
            {entry.yoursOnly && (
              <span id={accessId} data-workshop-sr-only>
                Only you
              </span>
            )}
          </>
        ) : (
          <small title={entry.description}>{entry.description}</small>
        )}
      </span>
      <span className="shell-command-end">
        {unavailable ? (
          <StaticTag>UNAVAILABLE</StaticTag>
        ) : navigation ? (
          <span className="shell-command-destination">Go to {navigation} →</span>
        ) : (
          <>
            {busyLabel && (
              <span data-workshop-action-icon aria-hidden="true">
                {pending && <span data-workshop-spinner />}
              </span>
            )}
            <span data-workshop-action-copy data-workshop-action-reserve={busyLabel}>
              <span
                className="shell-command-verb"
                data-workshop-action-idle
                data-busy={Boolean(pending) || undefined}
                aria-hidden={Boolean(pending) || undefined}
              >
                {entry.verb ?? "Run"}
                {entry.shortcut && <kbd>{entry.shortcut}</kbd>}
              </span>
              {pending && <span data-workshop-action-busy>{pending}</span>}
            </span>
          </>
        )}
      </span>
    </CommandItem>
  );
}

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
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState<ReadonlyMap<string, PendingCard>>(() => new Map());
  const activation = useRef<Event | null>(null);
  const dismissAfter = useRef<string | null>(null);
  const [controller] = useState(() => createCommandController());
  if (!open) return null;
  const { state, editor, store } = context;
  const entries: Entry[] = [];
  const prefix = query.trim()[0];
  const mode = prefix && "@#?>".includes(prefix) ? prefix : "";
  const text = (mode ? query.trim().slice(1) : query).trim().toLocaleLowerCase();

  if (!mode || mode === ">") {
    for (const command of commands) {
      if (command.featureHome && !query.trim() && !category) continue;
      const unavailable = pending.has(command.id) ? undefined : command.unavailable?.(context);
      const stage =
        command.stage ?? command.shortcutStage ?? command.home.split(" ›")[0]?.toLowerCase();
      entries.push({
        id: command.id,
        category: command.category,
        label: command.drawerLabel ?? command.label,
        description: command.description,
        ...(command.navigation
          ? { navigation: command.navigation }
          : command.closeDrawerBeforeRun
            ? {}
            : { busyLabel: command.busyLabel ?? defaultBusyLabel }),
        stageRank: (stage === state.stage ? 2 : 0) + (unavailable ? 0 : 1),
        ...(command.shortcut ? { shortcut: shortcutText(command.shortcut) } : {}),
        keywords: [command.label, command.home, ...(command.synonyms ?? [])],
        ...(unavailable ? { unavailable } : {}),
        yoursOnly: command.exposure === "person",
        run: (event, onProgress) =>
          runCommand(command, context, session, { event, ...(onProgress ? { onProgress } : {}) }),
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
        verb: "Select",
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
        verb: "Open",
        busyLabel: openingCharacterLabel,
        run: () =>
          session.perform(openingCharacterLabel, () =>
            editor?.chooseCharacter(character.documentId),
          ),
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
    entries.push({
      id: "ask",
      category: "Agent",
      label: "Ask " + (participant.actor.name ?? participant.actor.id),
      description: query.trim(),
      navigation: "Agent chat",
      run: (event) => {
        store.set({ chatOpen: true });
        fillSteering(query.trim(), event);
      },
    });

  const tokens = words(text);
  const filtered = entries
    .filter((entry) => !category || entry.category === category)
    .map((entry) => ({
      entry,
      rank: tokens.length ? score(entry, tokens) : (entry.stageRank ?? 0),
    }))
    .filter(({ rank }) => rank >= 0)
    .sort((a, b) => b.rank - a.rank)
    .map(({ entry }) => entry);

  function close() {
    onClose();
    setQuery("");
    setCategory(null);
    setStatus("");
    activation.current = null;
    dismissAfter.current = null;
  }

  function setPendingCard(id: string, busy: PendingCard | undefined) {
    setPending((current) => {
      const next = new Map(current);
      if (busy === undefined) next.delete(id);
      else next.set(id, busy);
      return next;
    });
  }

  async function runInPlace(entry: Entry, event: Event, busyLabel: string) {
    dismissAfter.current = pending.size ? null : entry.id;
    setPendingCard(entry.id, false);
    let revealTimer: ReturnType<typeof setTimeout> | undefined;
    let minimumVisible: Promise<void> | undefined;
    let handedOff = false;
    function handOff() {
      if (handedOff) return;
      handedOff = true;
      clearTimeout(revealTimer);
      function releaseCard() {
        setPendingCard(entry.id, false);
        if (dismissAfter.current === entry.id) close();
      }
      if (minimumVisible) void minimumVisible.then(releaseCard);
      else releaseCard();
    }
    const handoffTimer = setTimeout(handOff, progressHandoffAfter);
    try {
      const work = entry.run(event, ({ cancel }) => {
        if (cancel) handOff();
      });
      if (!handedOff) {
        revealTimer = setTimeout(() => {
          setPendingCard(entry.id, busyLabel);
          minimumVisible = new Promise((done) => setTimeout(done, minimumBusyTime));
        }, revealProgressAfter);
      }
      await work;
    } catch (error) {
      store.set({ status: error instanceof Error ? error.message : String(error) });
    } finally {
      clearTimeout(revealTimer);
      clearTimeout(handoffTimer);
      if (minimumVisible) await minimumVisible;
      setPendingCard(entry.id, undefined);
      if (dismissAfter.current === entry.id) close();
    }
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
        data-workshop-modal
        onKeyDownCapture={(event) => {
          dismissAfter.current = null;
          if (event.key === "Enter" && session.isTrusted(event.nativeEvent))
            activation.current = event.nativeEvent;
          const input = event.target;
          if (
            input instanceof HTMLInputElement &&
            input.id === "command-search" &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.shiftKey
          ) {
            const list = event.currentTarget.querySelector<HTMLElement>(
              '[data-slot="command-list"]',
            );
            const columns = list ? getComputedStyle(list).gridTemplateColumns.split(" ").length : 1;
            const index = filtered.findIndex(({ id }) => id === controller.getValue());
            const collapsed = input.selectionStart === input.selectionEnd;
            const offset =
              event.key === "ArrowDown"
                ? columns
                : event.key === "ArrowUp"
                  ? -columns
                  : event.key === "ArrowRight" &&
                      collapsed &&
                      input.selectionEnd === input.value.length
                    ? 1
                    : event.key === "ArrowLeft" && collapsed && input.selectionStart === 0
                      ? -1
                      : 0;
            if (offset && columns > 1 && index >= 0) {
              event.preventDefault();
              event.stopPropagation();
              const next = filtered[Math.max(0, Math.min(filtered.length - 1, index + offset))];
              if (next) controller.setValue(next.id);
              return;
            }
          }
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          close();
        }}
        onClickCapture={(event) => {
          dismissAfter.current = null;
          if (session.isTrusted(event.nativeEvent)) activation.current = event.nativeEvent;
        }}
      >
        <DialogTitle>Everything drawer</DialogTitle>
        <Command
          aria-label="Workshop commands"
          controller={controller}
          query={query}
          onQueryChange={(value) => {
            dismissAfter.current = null;
            setQuery(value);
            setStatus("");
          }}
          filter={false}
          onAction={(id, { event }) => {
            const entry = filtered.find((item) => item.id === id);
            const current = session.isTrusted(event) ? event : activation.current;
            activation.current = null;
            if (!entry || !current || !session.isTrusted(current) || pending.has(id)) return;
            if (entry.unavailable) {
              store.set({ status: entry.unavailable });
              setStatus(entry.unavailable);
              return;
            }
            setStatus("");
            if (entry.busyLabel) {
              void runInPlace(entry, current, entry.busyLabel);
              return;
            }
            flushSync(close);
            void entry.run(current);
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
              <CommandCard key={entry.id} entry={entry} pending={pending.get(entry.id)} />
            ))}
          </CommandList>
          <span role="status" data-workshop-sr-only>
            {status || [...pending.values()].filter(Boolean).join(" ")}
          </span>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
