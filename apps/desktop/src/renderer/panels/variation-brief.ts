import { fillSteering } from "../steering.js";
import type { WindowStore } from "../window-state.js";

export function fillVariationBrief(store: WindowStore) {
  store.set({
    chatOpen: true,
    artworkOpen: false,
    artworkKind: null,
    refinement: null,
    variationChat: true,
  });
  fillSteering("Explore a variation using the current direction, references and protected parts.");
}
