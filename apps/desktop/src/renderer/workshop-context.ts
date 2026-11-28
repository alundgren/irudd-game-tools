import { createContext, useContext } from "react";
import type { DesktopApi } from "../shared/api.js";
import type { CommandContext, CommandRegistry } from "./commands.js";
import type { PanelRegistry } from "./panel-registry.js";
import type { WindowSession } from "./window-session.js";

export type WorkshopWindowContext = CommandContext & {
  api: DesktopApi;
  registry: CommandRegistry;
  panels: PanelRegistry;
  session: WindowSession;
};
export const WorkshopPanelContext = createContext<WorkshopWindowContext | null>(null);

export function useWorkshopWindow(): WorkshopWindowContext {
  const value = useContext(WorkshopPanelContext);
  if (!value) throw new Error("Mount workshop panels inside WorkshopWindow.");
  return value;
}
