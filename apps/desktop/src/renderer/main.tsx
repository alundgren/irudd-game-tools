import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { bridge } from "./bridge.js";
import { createCommandRegistry } from "./commands.js";
import { createWindowSession } from "./window-session.js";
import { createWindowStore } from "./window-state.js";
import { workshopCommands } from "./workshop-commands.js";
import { workshopPanels } from "./panel-registry.js";
import { collaborationPanels } from "./panels/collaboration.js";
import { collaborationCommands } from "./panels/collaboration-commands.js";
import { WorkshopWindow } from "./workshop-window.js";
import "./window.css";
import "./action-feedback.css";
import "./panels/collaboration.css";

const api = bridge();
const store = createWindowStore();
const session = createWindowSession(api, store);
const registry = createCommandRegistry();
registry.register(workshopCommands);
registry.register(collaborationCommands);
workshopPanels.register(collaborationPanels);

const root = document.getElementById("root");
if (!root) throw new Error("The workshop window needs a root element.");
const application = createRoot(root);
application.render(
  <StrictMode>
    <WorkshopWindow api={api} store={store} session={session} registry={registry} />
  </StrictMode>,
);
window.addEventListener(
  "pagehide",
  () => {
    application.unmount();
    session.dispose();
  },
  { once: true },
);
