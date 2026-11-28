import { useEffect, type ComponentType } from "react";
import type { CharacterDocument } from "@irudd/document";
import { stageTabs, type InspectorTab, type Stage, type WindowState } from "./window-state.js";

export type WorkshopSlot =
  | "launchpad"
  | "viewToolbar"
  | "viewportOverlay"
  | "toolRail"
  | "tool"
  | "outliner"
  | "transport"
  | "draft"
  | "timeline"
  | "chat"
  | "checkFile"
  | "exportResult"
  | "presenceMenu"
  | "startFiles";

type PartKind = CharacterDocument["parts"][number]["shape"];

export type PanelRegistration = { id: string; component: ComponentType } & (
  | { slot: WorkshopSlot }
  | {
      tab: Exclude<InspectorTab, "all">;
      title: string;
      tier: 2 | 3;
      hideTitle?: boolean;
      order?: number;
      partKinds?: readonly PartKind[];
      visible?: (state: WindowState) => boolean;
      defaultOpen?: readonly Stage[];
      summary?: (state: WindowState) => string | undefined;
    }
);

export type InspectorPanel = Extract<PanelRegistration, { tab: InspectorTab }>;

export function visibleInspectorPanels(state: WindowState, panels: readonly PanelRegistration[]) {
  const part = state.document?.parts.find(({ id }) => id === state.selection);
  const tabs: readonly InspectorTab[] = stageTabs[state.stage];
  return panels.filter(
    (panel): panel is InspectorPanel =>
      "tab" in panel &&
      tabs.includes(panel.tab) &&
      (panel.visible?.(state) ?? true) &&
      (!panel.partKinds || (part !== undefined && panel.partKinds.includes(part.shape))),
  );
}

export function createPanelRegistry() {
  const panels = new Map<string, PanelRegistration>();
  const listeners = new Set<() => void>();
  let snapshot: readonly PanelRegistration[] = [];

  function publish() {
    snapshot = [...panels.values()];
    listeners.forEach((notify) => notify());
  }

  return {
    register(items: readonly PanelRegistration[]) {
      const registered: PanelRegistration[] = [];
      for (const item of items) {
        if (panels.has(item.id)) {
          console.warn(`Workshop panel ID already registered: ${item.id}`);
          continue;
        }
        panels.set(item.id, item);
        registered.push(item);
      }
      if (registered.length) publish();
      return () => {
        if (!registered.length) return;
        for (const item of registered) panels.delete(item.id);
        publish();
      };
    },
    read: () => snapshot,
    subscribe: (notify: () => void) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
  };
}

export type PanelRegistry = ReturnType<typeof createPanelRegistry>;
export const workshopPanels = createPanelRegistry();

export function useWorkshopPanels(registry: PanelRegistry, panels: readonly PanelRegistration[]) {
  useEffect(() => registry.register(panels), [registry, panels]);
}
