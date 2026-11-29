import { useEffect } from "react";
import type { Operation, PreparedEdit } from "./action-feedback.js";
import type { Editor } from "./editor.js";
import type { ActionSource, DocumentCommit, WindowSession } from "./window-session.js";
import type { InspectorTab, Stage, WindowState, WindowStore } from "./window-state.js";
import type { DisplayMode } from "./viewport.js";
import type { PanelRegistry } from "./panel-registry.js";

export interface CommandContext {
  state: WindowState;
  store: WindowStore;
  editor: Editor | null;
  panels?: PanelRegistry;
  event?: Event;
  viewAction?: { signal?: AbortSignal; display?: DisplayMode };
  offerStage?: (label: string, stage: Stage) => void;
}

type DeckMove = { order: number; primary?: boolean };

export type CommandTier =
  | { tier: 1; stage: Stage; deck: DeckMove }
  | { tier: 1 | 2 | 3; stage?: Stage; deck?: never };

export type CommandCategory = "Character" | "Shape" | "Surface" | "Motion" | "Files" | "Agent";

export type WindowCommand = {
  id: string;
  label: string;
  category: CommandCategory;
  description: string;
  navigation?: string;
  closeDrawerBeforeRun?: boolean;
  drawerLabel?: string;
  synonyms?: readonly string[];
  home: string;
  tab?: InspectorTab;
  exposure: "look" | "draft" | "person";
  featureHome?: boolean;
  group?: "selection" | "files";
  shortcut?: string;
  shortcutStage?: Stage;
  viewportShortcut?: boolean;
  unavailable?: (context: CommandContext) => string | undefined;
  prepare?: (context: CommandContext) => PreparedEdit | undefined;
  busyLabel?: string;
  run?: (
    context: CommandContext & { commit: DocumentCommit; operation: Operation },
  ) => void | Promise<unknown>;
} & CommandTier;

export function createCommandRegistry() {
  const commands = new Map<string, WindowCommand>();
  const listeners = new Set<() => void>();
  let snapshot: readonly WindowCommand[] = [];
  const changed = () => {
    snapshot = [...commands.values()];
    listeners.forEach((listener) => listener());
  };

  return {
    register(items: readonly WindowCommand[]) {
      const accepted: WindowCommand[] = [];
      for (const item of items) {
        if (commands.has(item.id)) {
          console.warn(`Workshop command ID already registered: ${item.id}`);
          continue;
        }
        if (item.deck) {
          const deck = [...commands.values()].filter(
            (entry) => entry.deck && entry.stage === item.stage,
          );
          if (
            deck.length >= 3 ||
            (item.deck.primary && deck.some((entry) => entry.deck?.primary))
          ) {
            console.warn(`Workshop action deck rejected ${item.id} in ${item.stage}.`);
            continue;
          }
        }
        commands.set(item.id, item);
        accepted.push(item);
      }
      if (accepted.length) changed();
      return () => {
        if (!accepted.length) return;
        accepted.forEach((item) => commands.delete(item.id));
        changed();
      };
    },
    read: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type CommandRegistry = ReturnType<typeof createCommandRegistry>;

export function useWorkshopCommands(registry: CommandRegistry, commands: readonly WindowCommand[]) {
  useEffect(() => registry.register(commands), [registry, commands]);
}

export function runCommand(
  command: WindowCommand,
  context: CommandContext,
  session: WindowSession,
  source?: ActionSource,
  prepared?: PreparedEdit,
) {
  const unavailable = command.unavailable?.(context);
  if (unavailable) {
    context.store.set({ status: unavailable });
    return;
  }
  const action = session.runEdit(
    (commit, agent, operation) => {
      if (agent && (command.exposure === "person" || command.featureHome))
        throw new Error("This command needs a person.");
      const text = command.id.startsWith("camera-")
        ? `turned the camera to ${command.label.replace(/ camera$/, "")}`
        : command.id === "focus-selection"
          ? "focused the view"
          : undefined;
      const signal = agent && text ? session.beginCameraCommand(text) : undefined;
      const edit = prepared ?? command.prepare?.(context);
      if (edit) return commit(edit.command, edit.summary);
      const result = command.run?.({
        ...context,
        operation,
        ...(source?.event ? { event: source.event } : {}),
        ...(signal ? { viewAction: { ...context.viewAction, signal } } : {}),
        commit,
      });
      const stage = command.stage;
      if (agent || !stage || stage === context.state.stage || command.tier !== 1) return result;
      return Promise.resolve(result).then((value) => {
        if (value === undefined && context.store.read().stage !== stage)
          context.offerStage?.(command.label, stage);
        return value;
      });
    },
    { ...source, ...(command.busyLabel ? { busyLabel: command.busyLabel } : {}) },
    command.exposure === "draft",
  );
  return action.catch((error: unknown) => {
    context.store.set({ status: error instanceof Error ? error.message : String(error) });
  });
}

export function revealInspector(store: WindowStore, tab: InspectorTab) {
  store.set({ inspectorOpen: true, tab });
}
