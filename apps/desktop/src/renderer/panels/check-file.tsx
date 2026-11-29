import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Player,
  Inspector,
  clampAngle,
  isPortrait,
  isSurface,
  isView,
  reviewShots,
  views,
  viewLabels,
  type InspectionSheet,
  type PlayerState,
  type Surface,
} from "@irudd/player";
import type { LibraryEntry, LibraryFile } from "../../shared/api.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { ActionButton, ValueSlider, ChoiceField } from "../ui/controls.js";
import { toBase64 } from "../art-files.js";
import { GameExportInspection } from "./export-settings.js";
import { failure } from "./context.js";

const fileSize = (entry: LibraryEntry) =>
  entry.byteLength < 1024 ? `${entry.byteLength} B` : `${(entry.byteLength / 1024).toFixed(1)} KiB`;

export function ExportResult() {
  const { api, state, session, store } = useWorkshopWindow();
  const entry = state.savedExport;
  if (!entry) return null;
  return (
    <section className="shell-export-result" aria-label="Export result" data-agent-hidden>
      <div className="shell-export-result-heading">
        <strong>Exported {entry.name}</strong>
        <ActionButton
          size="hud"
          aria-label="Dismiss export result"
          onClick={() => store.set({ savedExport: null })}
        >
          ×
        </ActionButton>
      </div>
      <p title={entry.path}>
        {entry.path} · {fileSize(entry)}
      </p>
      <div className="row-actions">
        <ActionButton
          onClick={(event) => {
            if (!session.isTrusted(event.nativeEvent)) return;
            void api
              .revealExport(entry.id)
              .catch((error: unknown) => store.set({ status: failure(error) }));
          }}
        >
          Show in folder
        </ActionButton>
        <ActionButton
          onClick={(event) => {
            if (!session.isTrusted(event.nativeEvent)) return;
            store.set({ checkFileOpen: true, checkFileId: entry.id, outlinerOpen: false });
          }}
        >
          Check file
        </ActionButton>
      </div>
    </section>
  );
}

export function CheckFile() {
  const { api, state, session, store } = useWorkshopWindow();
  const [player, setPlayer] = useState<Player>();
  const [model, setModel] = useState<PlayerState>();
  const [surface, setSurface] = useState<Surface>("source");
  const [note, setNote] = useState("");
  const [report, setReport] = useState("");
  const [sheet, setSheet] = useState<InspectionSheet>();
  const [working, setWorking] = useState<"motion" | "sheet" | "save">();
  const [entries, setEntries] = useState<readonly LibraryEntry[]>([]);
  const [allFiles, setAllFiles] = useState(false);
  const [listError, setListError] = useState("");
  const request = useRef(0);
  const file = state.checkedFile;

  useEffect(() => {
    let active = true;
    void api
      .library()
      .then((next) => {
        if (active) setEntries(next);
      })
      .catch((error: unknown) => {
        if (active) setListError(failure(error));
      });
    return () => {
      active = false;
    };
  }, [api, state.project, state.savedExport, file]);

  const closeButton = useRef<HTMLButtonElement>(null);
  const loadFile = useCallback(
    (read: () => Promise<LibraryFile | null>, missing?: string) => {
      const id = ++request.current;
      return Promise.resolve()
        .then(read)
        .then((result) => {
          if (
            id !== request.current ||
            state.project !== store.read().project ||
            !store.read().checkFileOpen
          )
            return;
          if (result) store.set({ checkedFile: result, checkFileId: result.entry.id });
          else if (missing) setNote(missing);
        })
        .catch((error: unknown) => {
          if (id === request.current) setNote(failure(error));
        });
    },
    [state.project, store],
  );

  const cancelRequest = useCallback(() => {
    request.current++;
  }, []);

  useEffect(() => {
    closeButton.current?.focus();
    return cancelRequest;
  }, [cancelRequest]);

  useEffect(() => {
    const id = state.checkFileId;
    if (id && store.read().checkedFile?.entry.id !== id)
      void loadFile(() => api.readLibrary(id), "The exported file could not be read.");
  }, [api, state.checkFileId, loadFile, store]);

  const info = model?.info?.name === file?.entry.name ? model?.info : undefined;

  const canvas = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const next = new Player(element, "workshop");
    next.setPlaying(!matchMedia("(prefers-reduced-motion: reduce)").matches);
    const unsubscribe = next.subscribe(setModel);
    setPlayer(next);
    return () => {
      unsubscribe();
      next.dispose();
    };
  }, []);

  useEffect(() => {
    if (!player) return;
    if (!file) {
      player.clear();
      return;
    }
    let active = true;
    void player
      .load(file.bytes, file.entry.name)
      .then(() => {
        if (!active) return;
        setNote("");
        setSheet(undefined);
        setReport("");
      })
      .catch((error: unknown) => {
        if (active) setNote(failure(error));
      });
    return () => {
      active = false;
    };
  }, [file, player]);

  useEffect(() => player?.setSurface(surface), [player, surface, info]);

  async function examine(kind: "motion" | "sheet" | "save") {
    if (!file || !model || !info || info.name !== file.entry.name || working) return;
    setWorking(kind);
    const workersize = kind === "motion" ? 64 : 512;
    const inspector = new Inspector(workersize, workersize);
    try {
      if (kind === "motion") {
        await inspector.load(file.bytes, file.entry.name, info.scene);
        setReport(
          inspector
            .measure()
            .map(
              (m) =>
                `${m.clip} · movement ${m.movement.toFixed(3)} m · lowest vertex ${m.lowest.toFixed(3)} m`,
            )
            .join("\n") || "No clips.",
        );
        return;
      }
      const taken = await inspector.sheet(file.bytes, file.entry.name, {
        scene: info.scene,
        shots: reviewShots(info, {
          clip: model.clip,
          time: model.time,
          surface,
          morph: model.morph,
          gaze: model.gaze,
          angle: model.angle,
        }),
      });
      if (store.read().checkedFile !== file) return;
      setSheet(taken);
      if (kind === "save") {
        const directory = await api.saveInspection({
          model: taken.model,
          metadata: {
            format: "irudd.inspection-sheet",
            version: 1,
            model: taken.model,
            width: taken.width,
            height: taken.height,
            gpu: taken.gpu,
            info,
            shots: taken.shots.map(({ png, ...shot }) => ({ ...shot, bytes: png.byteLength })),
          },
          images: taken.shots.map(({ view, png }) => ({ view, png })),
        });
        setNote(`Saved to ${directory}`);
      }
    } catch (error) {
      setReport(failure(error));
    } finally {
      inspector.dispose();
      setWorking(undefined);
    }
  }

  const surfaces = [
    { value: "source", label: "File materials" },
    { value: "clay", label: "Clay" },
    { value: "ink", label: "Silhouette" },
  ] as const;
  const provenance = info?.summary.provenance;

  const exported = entries.filter(({ origin }) => origin === "export");
  const opened = entries.filter(({ origin }) => origin === "opened");
  const rows = (files: readonly LibraryEntry[]) =>
    files.map((entry) => (
      <li key={entry.id} className={entry.id === file?.entry.id ? "selected" : ""}>
        <ActionButton
          className="library-file-name"
          title={entry.name}
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent))
              void loadFile(() => api.readLibrary(entry.id), "The file could not be read.");
          }}
        >
          {entry.name}
        </ActionButton>
        <span className="muted">{fileSize(entry)}</span>
      </li>
    ));

  return (
    <section className="shell-check-file" aria-label="Check file" data-panel-interior>
      <header className="shell-check-heading">
        <div>
          <h2>Check file</h2>
          <p>See the exported file exactly as a game engine loads it.</p>
        </div>
        <ActionButton
          ref={closeButton}
          size="hud"
          onClick={() => store.set({ checkFileOpen: false })}
        >
          Close Check file
        </ActionButton>
      </header>
      <aside className="panel">
        <h3>Exported files</h3>
        <ActionButton
          id="library-open"
          yoursOnly
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) void loadFile(() => api.openGlb());
          }}
        >
          Open GLB…
        </ActionButton>
        {listError && <p role="status">{listError}</p>}
        {exported.length === 0 && <p>No exports yet.</p>}
        <ul id="exported-files" className="entries">
          {rows(allFiles ? exported : exported.slice(0, 5))}
        </ul>
        {!allFiles && exported.length > 5 && (
          <ActionButton onClick={() => setAllFiles(true)}>All exported files…</ActionButton>
        )}
        {opened.length > 0 && (
          <>
            <h3>Recently opened</h3>
            <ul className="entries">{rows(opened)}</ul>
          </>
        )}
        <GameExportInspection key={state.documentId} />
      </aside>
      <section className="shell-file-preview" aria-label="Player">
        <h3 title={file?.entry.name}>{file ? `Player · ${file.entry.name}` : "Player"}</h3>
        {file ? (
          <div id="player" ref={canvas} className="viewport" aria-label="GLB player" />
        ) : (
          <p className="muted">Choose an exported file or open a GLB.</p>
        )}
      </section>
      <aside className="panel side">
        <div id="player-controls" className="collab-fields">
          <p className="pl-status" role="status">
            {note ||
              (info
                ? `${info.name} · ${info.heightMetres.toFixed(3)} m · ${info.skeletons} skeletons · ${info.clips.length} clips`
                : file
                  ? "Loading file…"
                  : "")}
          </p>
          {info && model && player && (
            <>
              <p>
                {info.triangles.toLocaleString()} triangles · {info.meshes} meshes ·{" "}
                {info.drawnMaterials} materials · {(info.summary.byteLength / 1024).toFixed(0)} KiB
              </p>
              <p className="pl-origin">
                {provenance
                  ? `Workshop export: ${provenance.document} revision ${provenance.revision}, ${provenance.preset} preset, build ${provenance.build.slice(0, 12)}`
                  : `No workshop recipe in this file${info.summary.generator ? ` (made by ${info.summary.generator})` : ""}.`}
              </p>
              {info.summary.scenes.length > 1 && (
                <ChoiceField
                  compact
                  label="Scene"
                  value={String(info.scene)}
                  onChange={(value) => player.showScene(Number(value))}
                  items={info.summary.scenes.map((label, index) => ({
                    value: String(index),
                    label,
                  }))}
                />
              )}
              <ChoiceField
                compact
                label="Camera"
                value={model.view ?? "free"}
                onChange={(value) => {
                  if (isView(value)) player.view(value);
                }}
                items={[
                  ...views.map((value) => ({
                    value,
                    label: viewLabels[value],
                    disabled: !info.face && isPortrait(value),
                    reason: "Open an export with a portrait camera.",
                  })),
                  {
                    value: "free",
                    label: "Free orbit",
                    disabled: true,
                    reason: "Drag the preview to orbit freely.",
                  },
                ]}
              />
              {model.view === "portrait-angle" && (
                <div className="collab-fields">
                  <ValueSlider
                    label="Camera turn (°)"
                    min={-180}
                    max={180}
                    step={1}
                    value={model.angle.yaw}
                    onValueChange={(yaw) =>
                      player.view("portrait-angle", clampAngle({ ...model.angle, yaw }))
                    }
                  />
                  <ValueSlider
                    label="Camera elevation (°)"
                    min={-80}
                    max={80}
                    step={1}
                    value={model.angle.pitch}
                    onValueChange={(pitch) =>
                      player.view("portrait-angle", clampAngle({ ...model.angle, pitch }))
                    }
                  />
                </div>
              )}
              <ChoiceField
                compact
                label="Surface"
                value={surface}
                items={surfaces}
                onChange={(value) => {
                  if (isSurface(value)) setSurface(value);
                }}
              />
              {info.gaze && (
                <div className="collab-fields">
                  <ValueSlider
                    label="Look across"
                    min={-100}
                    max={100}
                    value={model.gaze.x * 100}
                    onValueChange={(x) => player.setGaze(x / 100, model.gaze.y)}
                  />
                  <ValueSlider
                    label="Look up or down"
                    min={-100}
                    max={100}
                    value={model.gaze.y * 100}
                    onValueChange={(y) => player.setGaze(model.gaze.x, y / 100)}
                  />
                </div>
              )}
              {info.expressions.length > 0 && (
                <ChoiceField
                  compact
                  label="Facial expression"
                  value={model.morph ?? "rest"}
                  onChange={(value) => player.setMorph(value === "rest" ? null : value)}
                  items={[
                    { value: "rest", label: "Rest" },
                    ...info.expressions.map((value) => ({
                      value,
                      label: value === "BrowLift" ? "Raise brows" : value,
                    })),
                  ]}
                />
              )}
              {info.clips.length > 0 && (
                <>
                  <ChoiceField
                    compact
                    label="Clip"
                    value={model.clip ?? "rest"}
                    onChange={(value) => player.setClip(value === "rest" ? null : value)}
                    items={[
                      { value: "rest", label: "Rest pose" },
                      ...info.clips.map(({ name, duration }) => ({
                        value: name,
                        label: `${name} (${duration.toFixed(2)} s)`,
                      })),
                    ]}
                  />
                  <ActionButton onClick={() => player.setPlaying(!model.playing)}>
                    {model.playing ? "Pause" : "Play"}
                  </ActionButton>
                  <ValueSlider
                    label="Clip time"
                    min={0}
                    max={1}
                    step={0.001}
                    value={model.time}
                    onValueChange={(value) => player.setTime(value)}
                  />
                </>
              )}
              <div className="row-actions">
                <ActionButton
                  disabled={(working !== undefined && working !== "motion") || !info.clips.length}
                  reason={
                    working
                      ? "Wait for the file operation to finish."
                      : "Open an export that contains a motion clip."
                  }
                  busyLabel="Checking motion…"
                  onClick={(event) =>
                    session.runEdit(() => examine("motion"), { event: event.nativeEvent }, false)
                  }
                >
                  Check motion
                </ActionButton>
                <ActionButton
                  disabled={working !== undefined && working !== "sheet"}
                  reason="Wait for the file operation to finish."
                  busyLabel="Rendering sheet…"
                  onClick={(event) =>
                    session.runEdit(() => examine("sheet"), { event: event.nativeEvent }, false)
                  }
                >
                  Inspection sheet
                </ActionButton>
                <ActionButton
                  id="save-sheet"
                  yoursOnly
                  disabled={(working !== undefined && working !== "save") || !state.project}
                  reason={
                    working ? "Wait for the file operation to finish." : "Open a project first."
                  }
                  busyLabel="Saving sheet…"
                  onClick={(event) =>
                    session.isTrusted(event.nativeEvent) ? examine("save") : undefined
                  }
                >
                  Save inspection sheet
                </ActionButton>
              </div>
            </>
          )}
          {working && <p role="status">Inspecting {file?.entry.name}…</p>}
          {file && report && <pre className="pl-report">{report}</pre>}
          {file && sheet && <PlayerSheet sheet={sheet} />}
        </div>
      </aside>
    </section>
  );
}

function PlayerSheet({ sheet }: { sheet: InspectionSheet }) {
  const images = useMemo(
    () =>
      sheet.shots.map((shot, index) => ({
        key: `${shot.requested}:${index}`,
        url: "data:image/png;base64," + toBase64(shot.png),
        label:
          viewLabels[shot.view] +
          (shot.angle ? ` ${shot.angle.yaw}°/${shot.angle.pitch}°` : "") +
          (shot.view === shot.requested ? "" : ` (no face for ${viewLabels[shot.requested]})`),
      })),
    [sheet],
  );
  return (
    <div className="pl-shots">
      {images.map(({ key, url, label }) => (
        <figure key={key}>
          <img src={url} alt={`${label} view`} />
          <figcaption>{label}</figcaption>
        </figure>
      ))}
      <p>
        {sheet.width}×{sheet.height} px · {sheet.gpu.renderer}
        {sheet.gpu.software ? " (software fallback)" : ""}
      </p>
    </div>
  );
}
