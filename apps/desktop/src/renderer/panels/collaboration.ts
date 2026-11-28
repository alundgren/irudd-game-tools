import { VariationSettings } from "./variation-settings.js";
import { Artwork } from "./artwork.js";
import { SteeringChat } from "./steering-chat.js";
import { Agents } from "./agent-controls.js";
import { DraftComparison, DraftControls, RefinementComposer } from "./draft-controls.js";
import { Timeline } from "./timeline.js";
import { ExportSettings } from "./export-settings.js";
import { Library, RecentGlbs } from "./glb-library.js";
import { Alternates } from "./alternates.js";
import type { PanelRegistration } from "../panel-registry.js";

export const collaborationPanels = [
  { id: "timeline", slot: "timeline", component: Timeline },
  { id: "draft-controls", slot: "draft", component: DraftControls },
  { id: "draft-comparison", slot: "viewportOverlay", component: DraftComparison },
  { id: "agents", slot: "presenceMenu", component: Agents },
  { id: "refine-proposal", slot: "chat", component: RefinementComposer },
  { id: "artwork", slot: "chat", component: Artwork },
  { id: "steering-chat", slot: "chat", component: SteeringChat },
  {
    id: "export-settings",
    tab: "export",
    title: "Game export",
    tier: 3,
    component: ExportSettings,
  },
  { id: "recent-glbs", tab: "library", title: "Recent GLBs", tier: 2, component: RecentGlbs },
  { id: "library", slot: "library", component: Library },
  {
    id: "variation-settings",
    tab: "variation",
    title: "Variation",
    tier: 2,
    component: VariationSettings,
  },
  { id: "alternates", slot: "characterMenu", component: Alternates },
] satisfies readonly PanelRegistration[];
