import { useEffect } from "react";
import type { Editor } from "./editor.js";
import type { ActionSource, DocumentCommit, WindowSession } from "./window-session.js";
import type { InspectorTab, Stage, WindowState, WindowStore } from "./window-state.js";

export interface CommandContext {
  state: WindowState;
  store: WindowStore;
  editor: Editor | null;
  offerStage?: (label: string, stage: Stage) => void;
}

export interface WindowCommand {
  id: string;
  label: string;
  synonyms?: readonly string[];
  home: string;
  stage?: Stage;
  tab?: InspectorTab;
  tier: 1 | 2 | 3;
  exposure: "look" | "draft" | "person";
  group?: "selection" | "files";
  shortcut?: string;
  viewportShortcut?: boolean;
  deck?: { order: number; primary?: boolean };
  unavailable?: (context: CommandContext) => string | undefined;
  run: (context: CommandContext & { commit: DocumentCommit }) => void | Promise<unknown>;
}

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
      const ids = new Set<string>();
      for (const item of items) {
        if (ids.has(item.id) || commands.has(item.id))
          throw new Error(`The workshop command ${item.id} is already registered.`);
        ids.add(item.id);
      }
      items.forEach((item) => commands.set(item.id, item));
      changed();
      return () => {
        items.forEach((item) => commands.delete(item.id));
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
) {
  const unavailable = command.unavailable?.(context);
  if (unavailable) {
    context.store.set({ status: unavailable });
    return;
  }
  const action = session.runEdit(
    (commit, agent) => {
      if (agent && command.exposure === "person") throw new Error("Only you can run this command.");
      const result = command.run({ ...context, commit });
      const stage = command.stage;
      if (agent || !stage || stage === context.state.stage || command.tier !== 1) return result;
      return Promise.resolve(result).then(() => {
        if (context.store.read().stage !== stage) context.offerStage?.(command.label, stage);
      });
    },
    source,
    command.exposure === "draft",
  );
  return action.catch((error: unknown) => {
    context.store.set({ status: error instanceof Error ? error.message : String(error) });
  });
}

export function revealInspector(store: WindowStore, tab: InspectorTab) {
  store.set({ inspectorOpen: true, tab });
}

export function pressLegacy(id: string) {
  document.getElementById(id)?.click();
}
