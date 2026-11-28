import { createContext, useContext } from "react";
import type { CommandContext, CommandRegistry } from "./commands.js";
import type { PanelRegistry } from "./panel-registry.js";
import type { WindowSession } from "./window-session.js";

type PanelContext = CommandContext & {
  registry: CommandRegistry;
  panels: PanelRegistry;
  session: WindowSession;
};
export const WorkshopPanelContext = createContext<PanelContext | null>(null);

export function useWorkshopWindow(): PanelContext {
  const value = useContext(WorkshopPanelContext);
  if (!value) throw new Error("Mount workshop panels inside WorkshopWindow.");
  return value;
}
