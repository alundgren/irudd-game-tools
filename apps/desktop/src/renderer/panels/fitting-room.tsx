import { useEffect, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createParts } from "@ui-sdk/react/primitive";
import { definePrimitive } from "@ui-sdk/core";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { OperationStrip } from "../ui/action-progress.js";
import {
  ActionButton,
  SwitchField,
  ChoiceField,
  disabledWith,
  useDisabledReason,
  type ChoiceOption,
} from "../ui/controls.js";
import type { ActionSource } from "../window-session.js";
import { useWorkshopWindow } from "../workshop-context.js";
import {
  createFittingRoom,
  type FittingOpening,
  type FittingReferences,
} from "./fitting-session.js";
import { NumberField } from "./core-fields.js";
import { CoreSection } from "./core-form-model.js";
import { useCoreEdit } from "./core-edit.js";

const regionItems = [
  { value: "whole", label: "Whole body" },
  { value: "head", label: "Head" },
  { value: "trunk", label: "Trunk" },
  { value: "arms", label: "Arms" },
  { value: "legs", label: "Legs" },
];
const compared = [
  { value: "side", label: "Side by side" },
  { value: "wipe", label: "Wipe" },
  { value: "overlay", label: "Overlay" },
  { value: "deviation", label: "Deviation map" },
];
const cameraAngles = [
  [0, "Front comparison"],
  [0.62, "Three-quarter"],
  [1.5708, "Side comparison"],
  [3.1416, "Back comparison"],
] as const;

const fittingSurface = definePrimitive({
  name: "fitting-surface",
  options: { available: "boolean", mark: "action" },
  state: ({ available }: { available: boolean; mark: (x: number, y: number) => void }) => ({
    available,
  }),
  sync: ({ available }) => ({ available }),
  api(context) {
    return {
      mark(x: unknown, y: unknown) {
        const { available, mark } = context.options();
        if (!available) throw new Error("Choose a fitting tool before placing a mark.");
        if (
          typeof x !== "number" ||
          typeof y !== "number" ||
          !(x >= 0 && x <= 1 && y >= 0 && y <= 1)
        )
          throw new Error("Give the horizontal and vertical comparison coordinates from 0 to 1.");
        mark(x, y);
      },
    };
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["mark"], shown: ({ available }) => available },
});
const { Root: FittingSurface } = createParts(fittingSurface, { root: "div" });

export function FittingRoom({
  opening,
  currentOpening = opening,
  close,
  family = false,
  references,
}: {
  opening: FittingOpening;
  currentOpening?: FittingOpening;
  close: () => void;
  family?: boolean;
  references: FittingReferences;
}) {
  const { api, session, state, store } = useWorkshopWindow();
  const { report } = useCoreEdit();
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const [room, setRoom] = useState<ReturnType<typeof createFittingRoom>>();
  useEffect(() => {
    if (!stage.current || !canvas.current) return;
    const next = createFittingRoom(
      api,
      stage.current,
      canvas.current,
      refresh,
      session.isTrusted,
      references,
    );
    setRoom(next);
    void next.open(opening).catch((error: unknown) =>
      store.set({
        status: error instanceof Error ? error.message : String(error),
      }),
    );
    return () => next.dispose();
  }, [api, session, opening, store, references]);
  const current = room?.read();
  const viewsReason = useDisabledReason(current?.disabled("views"), {
    reason: current?.unavailable("views"),
  });
  const stale = !!current && current.revision !== currentOpening.base.revision;
  const transaction = useRef<{ applied: boolean; fields: Set<string> } | undefined>(undefined);
  const [draftFields, setDraftFields] = useState<ReadonlySet<string>>(() => new Set());
  function stageChange(source: ActionSource, change: () => void | Promise<void>, key?: string) {
    if (!room) return;
    void session
      .runEdit(
        (_commit, agent) => {
          if (agent && !transaction.current) {
            const snapshot = room.snapshot();
            const act = { applied: false, fields: new Set<string>() };
            transaction.current = act;
            session.resetFieldAfterAct(() => {
              transaction.current = undefined;
              if (!act.applied) room.restore(snapshot);
              setDraftFields(new Set());
            });
          }
          if (agent && key && transaction.current) {
            transaction.current.fields.add(key);
            setDraftFields(new Set(transaction.current.fields));
          }
          const result = change();
          if (result instanceof Promise)
            return result.then(() => {
              if (agent) flushSync(refresh);
            });
          refresh();
          return Promise.resolve(result);
        },
        { ...source, busyLabel: "Preparing fit\u2026" },
        false,
      )
      .catch(report);
  }
  const draft = (key: string) => (draftFields.has(key) ? ("draft" as const) : undefined);
  const actions = { stage: stageChange, draft };
  const [drop, setDrop] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogBackdrop className="shell-backdrop" />
      <DialogContent className="family-dialog fitting-room" id="hfit-room">
        <header className="family-dialog-bar">
          <DialogTitle>Fitting room</DialogTitle>
          <ActionButton id="hfit-close" onClick={close}>
            Close fitting room
          </ActionButton>
        </header>
        <div className="hfit-body">
          <div className="hfit-view">
            <OperationStrip operations={state.operations} />
            {room && current && (
              <div className="core-fields">
                <SegmentedControl
                  id="hfit-views"
                  aria-label="Comparison view"
                  value={current.mode}
                  data-state={draft("comparison")}
                  disabled={current.disabled("views")}
                  onValueChange={(value, source) => {
                    if (value) stageChange(source, () => room.compare(value), "comparison");
                  }}
                >
                  {compared.map(({ value, label }) => (
                    <SegmentedControlItem
                      key={value}
                      value={value}
                      data-view={value}
                      {...viewsReason.props}
                      aria-describedby={viewsReason.describe()}
                    >
                      {label}
                    </SegmentedControlItem>
                  ))}
                </SegmentedControl>
                {viewsReason.slot}
                <div className="row-actions" id="hfit-angles">
                  {cameraAngles.map(([angle, label]) => (
                    <ActionButton
                      key={angle}
                      disabled={current.busy}
                      reason="Wait for the fitting operation to finish."
                      data-angle={angle}
                      onClick={() => room.look(angle)}
                    >
                      {label}
                    </ActionButton>
                  ))}
                </div>
              </div>
            )}
            <FittingSurface
              render={<div ref={stage} />}
              id="hfit-stage"
              aria-label="Comparison surface"
              available={!!current?.tool && !current.busy}
              mark={(u, v) =>
                stageChange({ source: "agent" }, () => room?.placeMark(u, v), "surface")
              }
              data-state={draft("surface")}
              className={drop ? "hfit-drop" : ""}
              onDragOver={(event) => {
                event.preventDefault();
                setDrop(true);
              }}
              onDragLeave={() => setDrop(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDrop(false);
                const file = event.dataTransfer.files[0];
                if (file && session.isTrusted(event.nativeEvent) && !current?.busy)
                  void room?.load(file);
              }}
            >
              <canvas
                id="hfit-canvas"
                ref={canvas}
                aria-label="Reference model and editable human. Drag to orbit, scroll to zoom."
                className={current?.tool ? "fitting-mark-mode" : undefined}
              />
              {current && (
                <>
                  {current.shown("wipe-line") && (
                    <div id="hfit-wipe-line" style={{ left: current.values.wipe + "%" }} />
                  )}
                  <div id="hfit-labels">
                    {current.viewLabels.map((label) => (
                      <span key={label}>{label}</span>
                    ))}
                  </div>
                  {current.shown("legend") && current.mode === "deviation" && (
                    <div id="hfit-legend">
                      <i />
                      <div>
                        <span>20 mm inside</span>
                        <span>On the reference</span>
                        <span>20 mm outside</span>
                      </div>
                    </div>
                  )}
                  {!current.values.source && (
                    <p id="hfit-empty">Choose a reference model or drop a mesh here.</p>
                  )}
                </>
              )}
            </FittingSurface>
            {room && current && <FittingViewControls room={room} actions={actions} />}
          </div>
          {room && current && <FittingControls room={room} family={family} actions={actions} />}
        </div>
        <footer className="family-dialog-bar hfit-foot">
          <p id="hfit-note" role="status">
            {current?.text["note"]}
          </p>
          {stale && (
            <ActionButton
              disabled={current.busy}
              reason="Wait for the fitting operation to finish."
              onClick={(event) => {
                if (session.isTrusted(event.nativeEvent)) room?.rebase(currentOpening);
              }}
              yoursOnly
            >
              Rebase staged fitting
            </ActionButton>
          )}
          <ActionButton
            id="hfit-apply"
            tier={1}
            tone="primary"
            busyLabel={"Applying fit\u2026"}
            disabled={!current || stale || current.disabled("apply")}
            reason={
              stale
                ? "Refresh the fitting reference first."
                : current?.busy
                  ? "Wait for the fitting operation to finish."
                  : "Make a fitting change first."
            }
            title={!current || current.disabled("apply") ? "No changes to apply" : undefined}
            onClick={(event) => {
              if (!room) return;
              void session
                .runEdit(
                  (commit, agent) =>
                    room.apply(commit, () => {
                      if (!agent) close();
                      else if (transaction.current) transaction.current.applied = true;
                    }),
                  {
                    event: event.nativeEvent,
                  },
                )
                .catch(report);
            }}
          >
            Apply to character
          </ActionButton>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

type Room = ReturnType<typeof createFittingRoom>;
type Values = ReturnType<Room["read"]>["values"];
type Keys<T> = { [K in keyof Values]: Values[K] extends T ? K : never }[keyof Values];
type RoomActions = {
  stage: (source: ActionSource, change: () => void | Promise<void>, key?: string) => void;
  draft: (key: string) => "draft" | undefined;
};

function useRoomFields(room: Room, actions: RoomActions) {
  const view = room.read();
  function update<K extends keyof Values>(key: K, value: Values[K], source: ActionSource) {
    actions.stage(source, () => room.update(key, value), key);
  }
  function choice(key: Keys<string>, label: string, items: readonly ChoiceOption[]) {
    return (
      <ChoiceField
        label={label}
        items={items}
        value={view.values[key]}
        draft={actions.draft(key)}
        {...disabledWith(view.unavailable(key))}
        onChange={(value, source) => update(key, value, source)}
      />
    );
  }
  function number(key: Keys<number>, label: string, min: number, max: number, step: number) {
    return (
      <NumberField
        label={label}
        value={view.values[key]}
        draft={actions.draft(key)}
        min={min}
        max={max}
        step={step}
        {...disabledWith(view.unavailable(key))}
        onValueChange={(value, source) => {
          if (value !== null) update(key, value, source);
        }}
      />
    );
  }
  function toggle(key: Keys<boolean>, label: string) {
    return (
      <SwitchField
        id={"hfit-" + key}
        label={label}
        aria-label={label}
        checked={view.values[key]}
        data-state={actions.draft(key)}
        {...disabledWith(view.unavailable(key))}
        onCheckedChange={(value, source) => update(key, value, source)}
      />
    );
  }
  function action(key: string, label: string) {
    return (
      <ActionButton
        id={"hfit-" + key}
        aria-pressed={
          ["mask", "prop", "feature", "landmarks"].includes(key) ? view.tool === key : undefined
        }
        {...disabledWith(view.unavailable(key))}
        onClick={(event) => actions.stage({ event: event.nativeEvent }, () => room.act(key))}
      >
        {view.labels[key] ?? label}
      </ActionButton>
    );
  }
  return { view, choice, number, toggle, action };
}

function FittingViewControls({ room, actions }: { room: Room; actions: RoomActions }) {
  const { view, choice, toggle, number } = useRoomFields(room, actions);
  return (
    <div className="hfit-bar">
      {choice("frame", "Frame", regionItems)}
      {toggle("original", "Show my original shape")}
      {view.mode === "wipe" &&
        view.shown("wipe-field") &&
        number("wipe", "Reference coverage", 0, 100, 1)}
      {view.mode === "overlay" &&
        view.shown("opacity-field") &&
        number("opacity", "Reference opacity", 15, 100, 1)}
    </div>
  );
}

function FittingControls({
  room,
  actions,
  family = false,
}: {
  room: Room;
  actions: RoomActions;
  family?: boolean;
}) {
  const { view, choice, toggle, number, action } = useRoomFields(room, actions);
  const { text, shown } = view;
  return (
    <div className="hfit-panel core-fields">
      <section className="core-fields">
        <h3>Reference</h3>
        {choice("kind", "Reference contains", [
          { value: "body", label: "Standing body" },
          { value: "head", label: "Isolated head or bust" },
        ])}
        {choice("source", "Model", view.modelItems)}
        <ReferenceFile
          id="file"
          label="Choose reference mesh…"
          disabled={view.busy}
          receive={room.load}
        />
        <p className="micro">
          {text["licence"] ?? "Reference meshes stay in this workshop session."}
        </p>
        <p className="micro" id="hfit-facts">
          {text["facts"]}
        </p>
        {shown("head-tools") && text["landmark-instruction"] && (
          <CoreSection title="Head alignment and masking">
            {action("landmarks", "Match three landmarks")}
            <p aria-live="polite">{text["landmark-instruction"]}</p>
            {action("mask", "Hide parts that are not skin")}
            {shown("mask-settings") && (
              <>
                {choice("mask-kind", "A click hides", [
                  { value: "patch", label: "A patch around the click" },
                  { value: "above", label: "Everything above the click" },
                  { value: "below", label: "Everything below the click" },
                ])}
                {shown("mask-size-field") && number("mask-size", "Patch radius (mm)", 5, 60, 5)}
                <div className="row-actions">
                  {action("mask-undo", "Undo hide")}
                  {action("mask-clear", "Show everything")}
                </div>
              </>
            )}
            <p aria-live="polite">{text["mask-reading"]}</p>
          </CoreSection>
        )}
        <CoreSection title="Alignment">
          {choice("units", "Source units", [
            { value: "auto", label: "Detect from height" },
            { value: "m", label: "Metres" },
            { value: "cm", label: "Centimetres" },
            { value: "mm", label: "Millimetres" },
            { value: "in", label: "Inches" },
            { value: "ft", label: "Feet" },
            { value: "stature", label: "Scale to template" },
          ])}
          {choice("up", "Up axis", [
            { value: "auto", label: "Detect" },
            { value: "y", label: "Y up" },
            { value: "z", label: "Z up" },
          ])}
          {choice("turn", "Turn to face front", [
            { value: "auto", label: "Detect from width and feet" },
            { value: "0", label: "No turn" },
            { value: "90", label: "90°" },
            { value: "180", label: "180°" },
            { value: "270", label: "270°" },
          ])}
          <div className="hfit-three">
            {number("nudge-x", "Right (mm)", -10000, 10000, 5)}
            {number("nudge-y", "Up (mm)", -10000, 10000, 5)}
            {number("nudge-z", "Forward (mm)", -10000, 10000, 5)}
          </div>
          {toggle("match-stature", "Set my stature to the reference")}
          {toggle("match-arms", "Rest my arms at the reference angle")}
        </CoreSection>
      </section>
      <section className="core-fields">
        <h3>Fit</h3>
        {choice("region", "Region", regionItems)}
        {toggle("measure", "Fit measurements first")}
        {shown("contour-field") && toggle("contour", "Refine facial contours")}
        {shown("eyes-field") && toggle("eyes", "Keep my eye openings")}
        <div className="row-actions">
          {action("run", "Fit shape")}
          {action("undo", "Undo step")}
          {action("reset", "Start over")}
        </div>
        {action("feature", "Match a feature")}
        {shown("feature-settings") && (
          <>
            {number("feature-reach", "Area around the click (cm)", 3, 14, 1)}
            {toggle("feature-mirror", "Mirror left and right")}
          </>
        )}
        {text["feature-reading"] && <p aria-live="polite">{text["feature-reading"]}</p>}
        {action("prop", "Match proportions")}
        {shown("prop-panel") && view.tool === "prop" && (
          <>
            {choice("prop-pick", "Proportion to mark", view.proportionItems)}
            <p aria-live="polite">{text["prop-hint"]}</p>
            {shown("prop-list") && (
              <table id="hfit-prop-list">
                <thead>
                  <tr>
                    <th>Marked</th>
                    <th>Reference</th>
                    <th>Yours</th>
                    <th>Apart</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {view.propRows.map(({ id, cells, selected }) => (
                    <tr key={id} aria-current={selected || undefined}>
                      {cells.map((cell, index) => (
                        <td key={id + ":" + index}>{cell}</td>
                      ))}
                      <td>
                        <ActionButton
                          aria-label={"Remove the mark for " + cells[0]}
                          onClick={(event) =>
                            actions.stage(
                              { event: event.nativeEvent },
                              () => room.removeMark(id),
                              "surface",
                            )
                          }
                        >
                          Remove
                        </ActionButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {shown("prop-choice") && (
              <>
                {view.proportionControls.map(({ key, checked, free, reason }) => (
                  <SwitchField
                    key={key}
                    label={key + (reason ? " (" + reason + ")" : "")}
                    aria-label={key}
                    checked={checked}
                    disabled={view.busy || !free}
                    reason={
                      view.busy
                        ? "Wait for the fitting operation to finish."
                        : "Choose a region that is available for this fit."
                    }
                    data-state={actions.draft(key)}
                    onCheckedChange={(value, source) =>
                      actions.stage(source, () => room.toggleProportion(key, value), key)
                    }
                  />
                ))}
                <p>{text["prop-kept"]}</p>
                {action("prop-fit", "Fit controls to the marks")}
              </>
            )}
          </>
        )}
        {text["prop-reading"] && <p aria-live="polite">{text["prop-reading"]}</p>}
        <CoreSection title="Head from a mesh family" defaultOpen={family}>
          <p>
            Use a neutral mesh and a reference with matching vertex order. Transfer measurements, a
            fine head layer, or both.
          </p>
          <ReferenceFile
            id="family-file"
            label="Choose the family neutral mesh…"
            disabled={view.busy}
            receive={room.loadNeutral}
          />
          <p aria-live="polite">{text["family-reading"]}</p>
          {toggle("family-measure", "Head measurements")}
          {toggle("family-detail", "Fine head layer")}
          <div className="row-actions">
            {action("family-run", "Transfer head")}
            {action("family-clear", "Remove fine layer")}
          </div>
        </CoreSection>
        {!!view.steps.length && (
          <ol id="hfit-steps">
            {view.steps.map((step, index) => (
              <li key={index + ":" + step}>{step}</li>
            ))}
          </ol>
        )}
      </section>
      <CoreSection title="Distance to the reference">
        <table id="hfit-table">
          <thead>
            <tr>
              <th>Mean / 95% in mm</th>
              <th>Original</th>
              <th>Now</th>
              <th>Bias</th>
            </tr>
          </thead>
          <tbody>
            {view.distanceRows.map(({ id, cells }) => (
              <tr key={id}>
                {cells.map((cell, index) => (
                  <td key={id + ":" + index}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Distances run from the editable skin to the nearest reference surface. Positive bias means
          the skin lies outside.
        </p>
        {action("view-score", "Measure this camera view")}
        {text["view-reading"] && <p aria-live="polite">{text["view-reading"]}</p>}
        {!!view.warnings.length && (
          <ul id="hfit-warnings">
            {view.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}
      </CoreSection>
    </div>
  );
}

function ReferenceFile({
  id,
  label,
  disabled,
  receive,
}: {
  id: string;
  label: string;
  disabled: boolean;
  receive: (file: File) => Promise<void>;
}) {
  const { session } = useWorkshopWindow();
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <ActionButton
        yoursOnly
        disabled={Boolean(disabled)}
        reason="Wait for the fitting operation to finish before choosing a file."
        onClick={(event) => {
          if (session.isTrusted(event.nativeEvent)) file.current?.click();
        }}
      >
        {label}
      </ActionButton>
      <input
        ref={file}
        id={"hfit-" + id}
        type="file"
        hidden
        data-agent-hidden
        aria-label={label}
        accept=".glb,.gltf,.obj"
        onChange={(event) => {
          const selected = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (selected && session.isTrusted(event.nativeEvent) && !disabled) void receive(selected);
        }}
      />
    </>
  );
}
