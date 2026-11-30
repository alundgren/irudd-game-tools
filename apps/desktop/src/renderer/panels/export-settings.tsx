import { useEffect, useState } from "react";
import type { ReviewPreset } from "@irudd/workshop/wire";
import { ActionButton, SwitchField } from "../ui/controls.js";
import { useWorkshopWindow } from "../workshop-context.js";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import type { Operation } from "../action-feedback.js";
import { artifactBytes, outfitCount } from "./export-files.js";

export const presets = [
  { value: "clay", label: "Clay" },
  { value: "full", label: "Full" },
  { value: "game", label: "Game" },
  { value: "portrait", label: "Portrait" },
] as const;

export function ExportPreset() {
  const { state, store, session } = useWorkshopWindow();
  return (
    <div className="shell-export-preset">
      <span aria-hidden="true">Export preset</span>
      <SegmentedControl<ReviewPreset>
        aria-label="Export preset"
        value={state.exportOptions.preset}
        onValueChange={(preset, details) => {
          if (details.source !== "agent" && !session.isTrusted(details.event)) {
            details.cancel();
            return;
          }
          if (preset) store.set({ exportOptions: { ...store.read().exportOptions, preset } });
        }}
      >
        <SegmentedControlIndicator />
        {presets.map(({ value, label }) => (
          <SegmentedControlItem key={value} value={value}>
            {label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}

export function ExportSettings() {
  const { state, store } = useWorkshopWindow();
  const { exportOptions } = state;
  function update(values: Partial<typeof exportOptions>) {
    store.set({ exportOptions: { ...store.read().exportOptions, ...values } });
  }
  return (
    <div id="export-options" className="collab-fields">
      <SwitchField
        id="export-motion"
        label="Include skeleton and motion in exports"
        checked={exportOptions.includeMotion}
        onCheckedChange={(includeMotion) => update({ includeMotion })}
      />
      <SwitchField
        id="export-outfits"
        label="All saved outfits as scenes"
        checked={outfitCount(state) > 0 && exportOptions.allOutfits}
        disabled={outfitCount(state) === 0}
        reason="Add an outfit to include it in the export."
        onCheckedChange={(allOutfits) => update({ allOutfits })}
      />
    </div>
  );
}

export function GameExportInspection() {
  const { state, store, editor, session } = useWorkshopWindow();
  const [report, setReport] = useState<{
    summary: string;
    notes: readonly string[];
    images: readonly { name: string; url: string }[];
  }>();
  const [working, setWorking] = useState(false);
  const { exportOptions, documentId, project, inspect } = state;

  useEffect(() => () => report?.images.forEach(({ url }) => URL.revokeObjectURL(url)), [report]);

  async function inspectGame(operation: Operation) {
    if (!editor || !documentId || !inspect || working) return false;
    setWorking(true);
    operation.step(`Inspecting revision ${inspect.revision}…`);
    try {
      const signal = operation.offerCancel();
      const result = await editor.host.call("review.inspect", {
        documentId,
        revision: inspect.revision,
        preset: "game",
        ...(!exportOptions.includeMotion ? { staticMesh: true } : {}),
        sheets: ["body", "portrait"],
        width: 256,
        height: 256,
      });
      signal.throwIfAborted();
      operation.step("Loading inspection sheets\u2026");
      const images = await Promise.all(
        result.images.map(async (image) => ({
          name: image.name,
          bytes: await artifactBytes(editor.host, image.sha256, signal),
        })),
      );
      if (store.read().project !== project || store.read().documentId !== documentId) return false;
      const { geometry, textures, rig } = result.metrics;
      setReport({
        summary: `Revision ${result.source.revision} · ${geometry.triangles.toLocaleString()} triangles · ${textures.images} textures · ${rig.joints} joints · ${rig.clips} clips`,
        notes: result.notes,
        images: images.map(({ name, bytes }) => ({
          name,
          url: URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/png" })),
        })),
      });
      return true;
    } finally {
      setWorking(false);
    }
  }

  return (
    <details className="shell-game-preflight">
      <summary>Check the current character</summary>
      <p>Preview the Game preset before writing a file.</p>
      <ActionButton
        id="inspect-game"
        disabled={!documentId || !inspect}
        reason="Open or create a character first."
        busyLabel={"Inspecting\u2026"}
        onClick={(event) =>
          session.runEdit(
            (_commit, _agent, operation) => inspectGame(operation),
            { event: event.nativeEvent, busyLabel: "Inspecting\u2026" },
            false,
          )
        }
      >
        Inspect Game preset
      </ActionButton>
      {report && (
        <section id="game-results" aria-label="Game export inspection">
          <p>{report.summary}</p>
          <div className="collab-review-images">
            {report.images.map(({ url, name }) => (
              <img key={name} src={url} alt={name} />
            ))}
          </div>
          {report.notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </section>
      )}
    </details>
  );
}
