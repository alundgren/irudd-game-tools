import type { Vec3 } from "@irudd/document";
import { viewportArguments, type ViewportAction } from "@irudd/workshop/viewport";
import type { CommandContext, CommandRegistry } from "./commands.js";
import { cameraPresets, displayModes, type CameraPose, type DisplayMode } from "./viewport.js";
import type { WindowSession } from "./window-session.js";
import { sculptTools, transformTools } from "./workshop-commands.js";

function vector(value: unknown): value is Vec3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every(
      (coordinate) =>
        typeof coordinate === "number" &&
        Number.isFinite(coordinate) &&
        Math.abs(coordinate) <= 10_000,
    )
  );
}

function cameraPose(value: unknown): CameraPose {
  if (
    !value ||
    typeof value !== "object" ||
    !("position" in value) ||
    !("target" in value) ||
    !vector(value.position) ||
    !vector(value.target)
  )
    throw new Error("Provide position and target as finite three-coordinate vectors in metres.");
  const [x, y, z] = value.position;
  const [a, b, c] = value.target;
  if (Math.hypot(x - a, y - b, z - c) < 0.001)
    throw new Error("The camera position must differ from its target.");
  return { position: value.position, target: value.target };
}

export function performViewportAction(
  context: CommandContext & { registry: CommandRegistry; session: WindowSession },
  action: ViewportAction,
  [first, second, third, fourth]: readonly unknown[],
) {
  const { editor, registry, session, store } = context;
  return session.runViewportAction(
    async ({ actor, signal, cue, setHighlight, captureViewportImage }) => {
      const state = store.read();
      const document = state.document;
      if (!editor || !document || state.stage === "start" || state.checkFileOpen)
        throw new Error("Open the character viewport first.");
      const { viewport } = editor;
      const signature = `Viewport.${action}(${viewportArguments[action]})`;
      function findPart(id: unknown) {
        const match = document?.parts.find((part) => part.id === id);
        if (!match) {
          const words =
            typeof id === "string"
              ? id
                  .toLowerCase()
                  .split(/[^a-z0-9]+/)
                  .filter(Boolean)
              : [];
          const parts = document?.parts ?? [];
          const suggestions = parts
            .map((part) => ({
              part,
              score: words.filter(
                (word) =>
                  word !== "p" &&
                  `${part.id} ${part.label} ${part.slot ?? ""}`
                    .toLowerCase()
                    .split(/[^a-z0-9]+/)
                    .includes(word),
              ).length,
            }))
            .sort((a, b) => b.score - a.score)
            .slice(0, 4)
            .map(({ part }) => `${part.id} (${part.label})`);
          throw new Error(
            `Expected ${signature}. Current selection: ${state.selection ?? "none"}. ${words.length ? "Closest part IDs" : "Example part IDs"}: ${suggestions.join(", ")}. See state.parts from session_read.`,
          );
        }
        return match;
      }
      async function rendered(label: string) {
        await viewport.afterFrame(signal);
        return label;
      }
      async function command(id: string, display?: DisplayMode) {
        const entry = registry.read().find((item) => item.id === id);
        if (!entry || entry.exposure !== "look" || entry.featureHome)
          throw new Error("That viewport command is unavailable.");
        const runtime = {
          ...context,
          state,
          viewAction: { signal, ...(display ? { display } : {}) },
        };
        const unavailable = entry.unavailable?.(runtime);
        if (unavailable) throw new Error(unavailable);
        await session.runEdit(
          (commit, _agent, operation) => entry.run?.({ ...runtime, commit, operation }),
          { source: "agent" },
          false,
        );
      }

      switch (action) {
        case "selectPart": {
          const part = first === null ? null : findPart(first);
          editor.selectPart(part?.id ?? null, actor);
          cue(part ? `selected ${part.label}` : "cleared the selection", part?.id);
          return rendered(part ? `Selected ${part.label}` : "Cleared selection");
        }
        case "setCameraPreset": {
          const preset = cameraPresets.find(({ angle }) => angle === first);
          if (!preset) throw new Error(`Expected ${signature}.`);
          cue(`turned the camera to ${preset.label}`, state.selection ?? undefined);
          await command(`camera-${preset.angle}`);
          return rendered(`Turned camera to ${preset.label}`);
        }
        case "setCameraPose":
          cue("moved the camera");
          await viewport.setCameraPose(cameraPose(first), signal);
          return rendered("Set camera pose");
        case "focus":
          cue("focused the view", state.selection ?? undefined);
          await command("focus-selection");
          return rendered("Focused view");
        case "setTool": {
          const tool = [...transformTools, ...sculptTools].find(
            (entry) =>
              ("tool" in entry && entry.tool === first) ||
              entry.label === first ||
              entry.id === first,
          );
          if (!tool && first !== "sculpt-skin" && first !== "Sculpt skin")
            throw new Error(
              "Choose Select, Move, Rotate, Scale, Pull, Draw, Place branch, Mark, Cage or Sculpt skin.",
            );
          await command(tool?.id ?? "sculpt-skin");
          return rendered(`Selected ${tool?.label ?? "Sculpt skin"} tool`);
        }
        case "setDisplayMode": {
          const mode = displayModes.find((value) => value === first);
          if (!mode) throw new Error("Choose studio, clay or silhouette.");
          await command("display", mode);
          return rendered(`Set shading to ${mode}`);
        }
        case "highlight": {
          const part = first === null ? null : findPart(first);
          setHighlight(part?.id ?? null);
          cue(part ? `highlighted ${part.label}` : "cleared the highlight", part?.id);
          return rendered(part ? `Highlighted ${part.label}` : "Cleared highlight");
        }
        case "pin": {
          const part = findPart(first);
          if (!vector(second))
            throw new Error(`Expected ${signature} with three finite coordinates.`);
          if (typeof third !== "string" || !third.trim() || third.length > 500)
            throw new Error(`Expected ${signature} with a note of 1 to 500 characters.`);
          if (fourth !== undefined && (typeof fourth !== "string" || fourth.length > 500))
            throw new Error(`Expected ${signature} with a message ID of at most 500 characters.`);
          if (state.viewportPins.length >= 16)
            throw new Error("Dismiss a viewport pin before adding another.");
          store.set({
            viewportPins: [
              ...state.viewportPins,
              {
                id: crypto.randomUUID(),
                partId: part.id,
                point: second,
                text: third.trim(),
                author: actor,
                createdAt: Date.now(),
                ...(typeof fourth === "string" ? { messageId: fourth } : {}),
              },
            ],
          });
          cue(`pinned a note on ${part.label}`, part.id);
          return rendered(`Pinned a note on ${part.label}`);
        }
        case "showDraft": {
          if (first !== undefined && first !== null && (typeof first !== "string" || !first))
            throw new Error("Use a draft ID or null to clear the ghost.");
          if (
            second !== undefined &&
            (typeof second !== "number" || !Number.isSafeInteger(second) || second < 1)
          )
            throw new Error("Use a positive draft version number.");
          const shown = await editor.showDraftGhost(first, second, signal, actor);
          if (first === null)
            return {
              label: shown
                ? await rendered("Cleared the draft ghost")
                : "Cleared the waiting draft and kept the person’s preview",
            };
          if (!shown)
            return {
              label: "Draft waiting for the person to close their preview",
              preview: "waiting",
            };
          return { label: await rendered("Showed the draft ghost"), preview: "shown" };
        }
        case "capture":
          await captureViewportImage();
          return "Captured the viewport";
      }
    },
  );
}
