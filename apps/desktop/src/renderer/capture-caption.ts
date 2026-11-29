import { visibleViewportElement, type SessionViewportFrame } from "./viewport-capture.js";
import type { WindowState } from "./window-state.js";

export function captureCaption(frame: SessionViewportFrame, state: WindowState): string {
  const parts = state.document?.parts ?? state.inspect?.document?.parts ?? [];
  const short = (value: string, limit: number) => value.replace(/\s+/g, " ").trim().slice(0, limit);
  const label = (id: string) => {
    const name = parts.find((part) => part.id === id)?.label ?? id;
    const clean = short(name.replace(/[_-]/g, " "), 40);
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  };
  const draft = state.inspect?.proposals.find(({ id }) => id === state.draftGhost?.proposalId);
  const pieces = [
    frame.overlays === "included"
      ? "Overlays included"
      : `Scene only (${frame.reason ?? "window overlays unavailable"})`,
  ];
  if (state.selection) {
    const author = state.selectionAuthor;
    const by = author?.kind === "agent" ? short(author.name ?? author.id, 30) : "you";
    pieces.push(`Selected: ${label(state.selection)} (dashed person-colour outline, by ${by})`);
  }
  if (state.viewportHighlight && state.viewportHighlight.partId !== state.selection)
    pieces.push(
      `Agent highlight: ${label(state.viewportHighlight.partId)} (solid agent-colour outline)`,
    );
  if (state.comparingCurrent) pieces.push("Comparing the committed character with the draft");
  else if (state.draftComparison)
    pieces.push("Comparing the current character and draft side by side");
  const draftParts = frame.draftParts ?? [];
  if (draft && draftParts.length) {
    const changed = draftParts.slice(0, 3).map(label).join(", ");
    const more = draftParts.length > 3 ? " and others" : "";
    const description =
      draft.version === state.draftGhost?.version
        ? JSON.stringify(short(draft.summary, 45))
        : `version ${state.draftGhost?.version}`;
    pieces.push(`Draft ${draft.id} ${description}: yellow hatching on ${changed}${more}`);
  }
  if (frame.overlays === "included") {
    const pins = Array.from(document.querySelectorAll("[data-viewport-pin]"));
    const notes = state.viewportPins.flatMap((pin, index) =>
      visibleViewportElement(
        pins.find((element) => element.getAttribute("data-viewport-pin") === pin.id),
      )
        ? [`Pin ${index + 1} on ${label(pin.partId)}: ${JSON.stringify(short(pin.text, 54))}`]
        : [],
    );
    pieces.push(...notes.slice(0, 2));
    if (notes.length > 2) pieces.push(`${notes.length - 2} more pins in state`);
    if (state.agentCue && visibleViewportElement(document.querySelector("[data-agent-pointer]")))
      pieces.push("Agent pointer: agent-colour arrow and name tag");
  }
  if (frame.cameraPreset)
    pieces.push(
      `Camera: ${frame.cameraPreset.charAt(0).toUpperCase() + frame.cameraPreset.slice(1)}`,
    );
  return pieces.join(". ").slice(0, 499) + ".";
}
