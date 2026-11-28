import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { bridge } from "./desktop-client.js";
import { createCommandRegistry } from "./commands.js";
import { createWindowSession } from "./window-session.js";
import { createWindowStore } from "./window-state.js";
import { workshopCommands } from "./workshop-commands.js";
import { WorkshopWindow } from "./workshop-window.js";
import "./window.css";

const api = bridge();
const store = createWindowStore();
const session = createWindowSession(api, store);
const registry = createCommandRegistry();
registry.register(workshopCommands);

const root = document.getElementById("root");
if (!root) throw new Error("The workshop window needs a root element.");
createRoot(root).render(
  <StrictMode>
    <WorkshopWindow api={api} store={store} session={session} registry={registry} />
  </StrictMode>,
);
