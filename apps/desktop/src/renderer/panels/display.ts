import { byId } from "../elements.js";
import { displayModes, type EditorViewport } from "../viewport.js";

export function mountDisplay(viewport: EditorViewport): void {
  const shading = byId("display-mode", HTMLSelectElement);
  shading.onchange = () => {
    const mode = displayModes.find((value) => value === shading.value);
    if (mode) viewport.setDisplay(mode);
  };
}
