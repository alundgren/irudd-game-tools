import { themeColor } from "../ui/theme.js";
import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxLabel,
  ComboboxList,
  ComboboxTrigger,
} from "@ui-sdk/react/combobox";
import type { ShapeMode } from "../shape-mode.js";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { createElement, useId, type ReactNode } from "react";
import { humanAdultId } from "@irudd/character/human";
import { ActionButton, Chevron, ReasonSlot } from "../ui/controls.js";
import type { WindowSession } from "../window-session.js";
import { makeFields, type FormValues } from "./core-form-model.js";
import {
  branchKinds,
  branchStroke,
  cageFace,
  drawBranches,
  placeBranch,
  faceAxes,
  drapeSweep,
  foldCloth,
  graftModes,
  markLocation,
  moveControl,
  moveSpine,
  pullPart,
  resizeCharacter,
  shapeBuild,
  shapeFace,
} from "@irudd/character";
import {
  buildAxes,
  descendants,
  humanCorrections,
  jsonEqual,
  isJson,
  isJsonObject,
  isJsonArray,
  readDocument,
  type Registry,
  figureAnatomy,
  figureBuild,
  figureCage,
  figureDrape,
  figureMantle,
  figurePiece,
  figureSculpt,
  figureSweep,
  type CharacterDocument,
  type Part,
  type Vec3,
} from "@irudd/document";
import { el } from "../dom.js";
import type { EditorViewport } from "../viewport.js";
import { stagePicture } from "../art-files.js";
import { failure, type PanelContext } from "./context.js";
import { spinePlates } from "./spine-plates.js";

export const sculptModes = ["Face", "Build", "Cloth", "Spine"] as const;
type SculptMode = (typeof sculptModes)[number];

const facePart = (part: Part) =>
  figurePiece.read(part.features)?.piece === "head" ||
  !!figureSculpt.read(part.features) ||
  figureAnatomy.read(part.features)?.region === "face";
const clothPart = (part: Part) =>
  !!(figureMantle.read(part.features) || figureSweep.read(part.features));
const spinePart = (part: Part) => !!figureSweep.read(part.features)?.knots.length;

export function sculptAvailability(
  mode: SculptMode,
  document: CharacterDocument | undefined,
  part: Part | undefined,
): { applies: boolean; reason?: string } {
  if (!document) return { applies: false, reason: "Open or create a character first." };
  if (mode === "Build") {
    if (document.generation?.generator === humanAdultId)
      return { applies: false, reason: "Use the adult measurements in Appearance." };
    return document.parts.some((entry) => !figureMantle.read(entry.features))
      ? { applies: true }
      : { applies: false, reason: "Open a character with a body to shape." };
  }
  const matches = { Face: facePart, Cloth: clothPart, Spine: spinePart }[mode];
  if (!document.parts.some(matches))
    return {
      applies: false,
      reason: {
        Face: "This character has no figure head or traced face.",
        Cloth: "This character has no swept part or cut garment.",
        Spine: "This character has no swept part.",
      }[mode],
    };
  if (part && matches(part)) return { applies: true };
  const reason = {
    Face: "Select a figure head or traced face.",
    Cloth: "Select a swept part or cut garment.",
    Spine: "Select a swept part.",
  }[mode];
  return { applies: true, reason };
}

export function SculptModeChoices({
  mode,
  document,
  part,
  setMode,
}: {
  mode: ShapeMode;
  document: CharacterDocument;
  part: Part | undefined;
  setMode: (mode: ShapeMode) => void;
}) {
  const reasonId = useId();
  const choices = sculptModes
    .map((value) => ({ value, ...sculptAvailability(value, document, part) }))
    .filter(({ applies }) => applies);
  return (
    <>
      <SegmentedControl
        aria-label="Shape mode"
        className="core-shape-modes"
        value={choices.find(({ value, reason }) => value === mode && !reason)?.value ?? null}
        onValueChange={(value) => {
          if (value) setMode(value);
        }}
      >
        {choices.map(({ value, reason }) => (
          <SegmentedControlItem
            key={value}
            value={value}
            disabled={!!reason}
            title={reason}
            aria-describedby={reason ? `${reasonId}-${value}` : undefined}
          >
            {value}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      {choices.map(({ value, reason }) =>
        reason ? (
          <div key={value} className="sculpt-mode-reason">
            <strong>{value}</strong>
            <ReasonSlot id={`${reasonId}-${value}`}>{reason}</ReasonSlot>
          </div>
        ) : null,
      )}
    </>
  );
}

export function mountShape(
  ctx: Pick<
    PanelContext,
    "doc" | "view" | "selection" | "part" | "host" | "showBanner" | "say" | "selectPart"
  > & {
    api: Pick<PanelContext["api"], "bundledImage" | "openCharacterDonor">;
  },
  host: HTMLDivElement,
  viewport: EditorViewport,
  read: (id: string) => Promise<CharacterDocument>,
  registry: () => Registry,
  changed: (mode: ShapeMode) => void,
  session: WindowSession,
  characters: () => readonly { documentId: string; label?: string | null }[],
  editing: () => boolean,
) {
  const canvas = viewport.renderer.domElement;
  const overlay = el("div", { className: "shape-overlay" });
  host.append(overlay);
  const listeners = new Set<() => void>();
  let sections: readonly { name: string; fields: ReactNode[] }[] = [];
  const values: FormValues = new Map();
  let draftGraft = false;
  let actionEvent: Event | undefined;
  let valueDocument = "";

  let mode: ShapeMode = "Select",
    donor: CharacterDocument | undefined,
    request = 0,
    pending = false;
  let comparison: { doc: CharacterDocument; image: string } | undefined;
  let pinned: { label: string; height: number; image: string } | undefined;
  let graftMode: (typeof graftModes)[number] = graftModes[0],
    matchHeight = true;
  let sourcePart = "",
    shelfKey = "";
  const shelf = new Map<
    string,
    { label: string; doc: CharacterDocument; root: string; children: boolean }
  >();
  let loadingShelf: Promise<void> | undefined;
  function loadShelf() {
    loadingShelf ??= fetch(new URL("../graft-shelf.json", import.meta.url))
      .then((r) => r.json())
      .then((raw: unknown) => {
        if (!isJson(raw) || !isJsonArray(raw)) throw new Error("Invalid graft shelf.");
        for (const row of raw) {
          if (
            !isJsonObject(row) ||
            typeof row["key"] !== "string" ||
            typeof row["label"] !== "string" ||
            typeof row["root"] !== "string" ||
            typeof row["children"] !== "boolean"
          )
            throw new Error("Invalid shelf component.");
          const doc = readDocument(row["document"], { registry: registry() });
          if (!doc.ok) throw new Error("Invalid shelf donor " + row["label"]);
          shelf.set(row["key"], {
            label: row["label"],
            doc: doc.value,
            root: row["root"],
            children: row["children"],
          });
        }
        render();
      })
      .catch((e) => ctx.showBanner("error", failure(e)));
  }
  let projectHandle: (() => void)[] = [];
  let startStroke: ((e: PointerEvent) => void) | undefined;
  let active:
    | { id: number; move: (e: PointerEvent) => void; finish: (e: PointerEvent) => void }
    | undefined;
  let brushFrame = 0;
  let trace: HTMLCanvasElement | undefined;
  let restore: (() => void) | undefined, hover: ((e: PointerEvent) => void) | undefined;
  let placementClick: ((e: PointerEvent) => void) | undefined;
  let placementDown: { id: number; x: number; y: number } | undefined;
  let pin: { source: string; world: Vec3; revision: number } | undefined;
  const ring = el("div", { className: "skin-brush-ring" });
  canvas.addEventListener("pointerleave", () => {
    if (!active) ring.hidden = true;
  });
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (session.isTrusted(e) && placementClick && e.isPrimary && e.button === 0)
        placementDown = { id: e.pointerId, x: e.clientX, y: e.clientY };
    },
    true,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      const down = placementDown;
      placementDown = undefined;
      if (
        placementClick &&
        down?.id === e.pointerId &&
        Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5
      ) {
        e.preventDefault();
        try {
          placementClick(e);
        } catch (err) {
          ctx.showBanner("error", failure(err));
        }
      }
    },
    true,
  );
  function stop() {
    cancelAnimationFrame(brushFrame);
    brushFrame = 0;
    restore?.();
    restore = undefined;
    viewport.request();
    ring.hidden = true;
    trace?.remove();
    trace = undefined;
    if (active && canvas.hasPointerCapture(active.id)) canvas.releasePointerCapture(active.id);
    active = undefined;
  }
  function intercept(e: PointerEvent) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (
        session.isTrusted(e) &&
        e.button === 0 &&
        !pending &&
        !active &&
        startStroke &&
        !viewport.motion
      ) {
        try {
          startStroke(e);
        } catch (err) {
          stop();
          ctx.showBanner("error", failure(err));
        }
        if (active) intercept(e);
      }
    },
    true,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (active?.id === e.pointerId) {
        intercept(e);
        active.move(e);
      } else hover?.(e);
    },
    true,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (active?.id === e.pointerId) {
        intercept(e);
        const finish = active.finish;
        try {
          finish(e);
        } catch (err) {
          ctx.showBanner("error", failure(err));
        } finally {
          stop();
        }
      }
    },
    true,
  );
  canvas.addEventListener(
    "pointercancel",
    (e) => {
      if (placementDown?.id === e.pointerId) placementDown = undefined;
      if (active?.id === e.pointerId) stop();
    },
    true,
  );
  let lastId: string | undefined;
  function setMode(next: ShapeMode) {
    pin = undefined;
    mode = next;
    render();
  }

  function render() {
    stop();
    if (placementDown) placementDown = undefined;
    hover = undefined;
    placementClick = undefined;
    startStroke = undefined;
    overlay.replaceChildren();
    projectHandle = [];
    const { doc, view } = ctx;
    if (lastId !== doc?.id) {
      request++;
      mode = "Select";
      donor = undefined;
      shelfKey = "";
      pin = undefined;
      lastId = doc?.id;
    }
    viewport.setLocations(editing() && mode === "Mark");
    changed(mode);
    const valueKey = `${doc?.id}:${view?.revision}:${ctx.selection}`;
    if (valueDocument !== valueKey) {
      values.clear();
      valueDocument = valueKey;
    }
    const next: { name: string; fields: ReactNode[] }[] = [];
    const publish = () => {
      sections = next;
      listeners.forEach((listener) => listener());
    };
    if (!doc || !view || !viewport.shows(doc)) {
      publish();
      return;
    }
    const p = ctx.part(ctx.selection ?? ""),
      base = { documentId: doc.id, revision: view.revision };
    function marker(
      id: string,
      at: Vec3,
      label: string,
      control: { kind: "Cage" | "Spine"; index: number },
    ) {
      const node = el("button", { className: "shape-point", title: label });
      node.setAttribute("aria-label", label);
      overlay.append(node);
      let world = viewport.partPoint(id, at, "world");
      const place = () => {
        const [x, y] = viewport.project(world);
        node.style.left = x + "px";
        node.style.top = y + "px";
      };
      projectHandle.push(place);
      place();
      if (!p) return;
      const selected = p,
        origin = world;
      node.onpointerdown = (e) => {
        if (!session.isTrusted(e) || e.button !== 0 || pending) return;
        intercept(e);
        node.setPointerCapture(e.pointerId);
      };
      node.onpointermove = (e) => {
        if (!node.hasPointerCapture(e.pointerId)) return;
        world = viewport.planePoint(e.clientX, e.clientY, origin);
        place();
      };
      node.onpointercancel = () => {
        world = origin;
        place();
      };
      node.onpointerup = (e) => {
        if (!node.hasPointerCapture(e.pointerId)) return;
        node.releasePointerCapture(e.pointerId);
        world = viewport.planePoint(e.clientX, e.clientY, origin);
        place();
        if (Math.hypot(world[0] - origin[0], world[1] - origin[1], world[2] - origin[2]) > 0.00001)
          edit(
            "Move " + label,
            () => {
              const to = viewport.partPoint(id, world, "local");
              if (control.kind === "Spine" && doc)
                return moveSpine(doc, selected, control.index, to);
              return [moveControl(selected, control.kind, control.index, to)];
            },
            undefined,
            e,
          );
      };
    }
    function edit(
      summary: string,
      make: () => readonly object[] | Promise<readonly object[]>,
      select?: () => string | null,
      event?: Event,
    ) {
      const source = event ?? actionEvent;
      if (pending || !source) return;
      void session
        .runEdit(
          async (commit, agent) => {
            const ops = await make();
            if (!ops.length) return;
            if (!agent) pending = true;
            try {
              if ((await commit({ type: "edit", summary, ops }, summary, base)) && !agent && select)
                ctx.selectPart(select());
            } finally {
              if (!agent) pending = false;
            }
          },
          { event: source },
        )
        .catch((error: unknown) => ctx.showBanner("error", failure(error)));
    }
    const section = (name: string) => {
      const fields = makeFields(
        values,
        render,
        (event, run) => {
          actionEvent = event;
          try {
            run();
          } catch (error) {
            ctx.showBanner("error", failure(error));
          } finally {
            actionEvent = undefined;
          }
        },
        name === "Tool" ? mode : name,
        session,
      );
      next.push({ name, fields: fields.rows });
      return fields;
    };
    const sculpt = ["Cage", "Pull", "Sculpt skin", "Place branch", "Draw", "Mark"].includes(mode);
    const shape = section("Shape");
    shape.rows.push(
      <SculptModeChoices key="shape-mode" mode={mode} document={doc} part={p} setMode={setMode} />,
    );
    const f = sculpt ? section("Tool") : shape;
    function hint(text: string) {
      f.rows.push(createElement("p", { key: "hint", className: "muted" }, text));
    }
    if (mode === "Face") {
      if (p && facePart(p)) {
        const axis = f.choose("Face feature", faceAxes, "jaw"),
          v = f.numeric("Face multiplier", 1, 0.35, 2);
        f.action("Shape face", () => edit("Shape " + axis(), () => [shapeFace(p, axis(), v())]));
      }
    }
    if (mode === "Build" && sculptAvailability("Build", doc, p).applies) {
      const axis = f.choose("Build feature", buildAxes, "mass"),
        v = f.numeric("Build multiplier", figureBuild.read(doc.features)?.mass ?? 1, 0.4, 2.4);
      f.action("Shape build", () => edit("Adjust " + axis(), () => [shapeBuild(doc, axis(), v())]));
    }
    if (mode === "Cloth") {
      const mantle = p && figureMantle.read(p.features);
      if (p && mantle) {
        const folds = f.numeric("Fold count", mantle.cut.folds, 0, 24, 1),
          flare = f.numeric("Hem flare", mantle.cut.flare, 0.65, 2.2);
        f.action("Shape cloth", () =>
          edit("Adjust garment folds", () => [foldCloth(p, folds(), flare())]),
        );
      } else if (p && figureSweep.read(p.features)) {
        const current = figureDrape.read(p.features),
          folds = f.numeric("Fold count", current?.folds ?? 10, 2, 32, 1),
          depth = f.numeric("Fold depth", current?.depth ?? 0.09, 0, 0.3),
          slit = f.numeric("Hem opening", current?.slit ?? 0, 0, 0.35),
          slitHeight = f.numeric("Slit height", current?.slitHeight ?? 0.6, 0.05, 1);
        f.action("Drape cloth", () =>
          edit("Drape swept cloth", () => [
            drapeSweep(p, {
              folds: folds(),
              depth: depth(),
              slit: slit(),
              slitHeight: slitHeight(),
              twist: current?.twist ?? 0.25,
            }),
          ]),
        );
      }
    }
    if (mode === "Spine" || mode === "Cage") {
      const cage = p && figureCage.read(p.features),
        sweep = p && figureSweep.read(p.features);
      const pts = mode === "Cage" ? cage?.vertices : sweep?.knots;
      if (editing() && !viewport.motion && p && pts) {
        for (const [index, pt] of pts.entries())
          marker(p.id, [pt[0], pt[1], pt[2]], mode + " point " + (index + 1), {
            kind: mode,
            index,
          });
        hint("Drag a point on the model.");
        if (mode === "Cage" && cage) {
          const index = f.numeric("Face number", 1, 1, cage.faces.length, 1),
            op = f.choose(
              "Face operation",
              ["Inset", "Extrude", "Crease", "Tunnel"] as const,
              "Extrude",
            ),
            other = f.numeric(
              "Tunnel to face",
              Math.min(2, cage.faces.length),
              1,
              cage.faces.length,
              1,
            ),
            amount = f.numeric("Face amount", 0.2, 0.01, 0.94);
          f.action("Edit cage face", () =>
            edit(op() + " cage face", () => [
              cageFace(p, index() - 1, op(), amount(), other() - 1),
            ]),
          );
        }
      } else if (mode === "Cage") hint("Select a cage part.");
    }
    const shifted = (v: Vec3, n: Vec3, amount: number): Vec3 => [
      v[0] + n[0] * amount,
      v[1] + n[1] * amount,
      v[2] + n[2] * amount,
    ];
    if (editing() && !viewport.motion && mode === "Place branch") {
      const operation = f.choose(
          "Placement",
          ["Copy branch", "Move branch"] as const,
          "Copy branch",
        ),
        scale = f.numeric("Branch size (%)", 100, 10, 400),
        axis = f.choose("Turn around", ["Surface normal", "View axis"] as const, "Surface normal"),
        twist = f.numeric("Turn (degrees)", 0, -360, 360),
        depth = f.numeric("Seat inside surface (mm)", 8, 0, 100),
        match = f.check("Match destination height", false);
      if (pin?.revision !== base.revision) pin = undefined;
      hint(
        pin
          ? "Click the receiving surface. Drag to orbit."
          : p
            ? "Pick an anchor on " + p.label + " or one of its children."
            : "Pick an anchor on the branch to place.",
      );
      if (pin) {
        const dot = el("div", { className: "branch-anchor" }),
          at = pin.world;
        overlay.append(dot);
        const project = () => {
          const [x, y] = viewport.project(at);
          dot.style.left = x + "px";
          dot.style.top = y + "px";
        };
        projectHandle.push(project);
        project();
      }
      placementClick = (e) => {
        if (pending) return;
        const hit = viewport.surfaceHit(e.clientX, e.clientY);
        const target = hit && ctx.part(hit.id);
        if (!target || !hit) return ctx.say("Pick a visible surface. Drag empty space to orbit.");
        if (!pin) {
          const source = p ?? target;
          if (!descendants(doc, source.id).has(target.id))
            return ctx.say("Pick a point on " + source.label + " or a child.");
          pin = { source: source.id, world: hit.world, revision: base.revision };
          render();
          return;
        }
        const source = ctx.part(pin.source);
        if (!source) return;
        const result = placeBranch(
          doc,
          source,
          target,
          viewport.branchMatrix(source.id, "object"),
          viewport.branchMatrix(target.id, "mount"),
          {
            anchor: pin.world,
            point: hit.world,
            normal: hit.normal,
            axis: axis() === "View axis" ? viewport.viewAxis() : hit.normal,
            depth: depth() / 1000,
            twist: twist(),
            scale: Math.max(
              0.1,
              Math.min(4, (scale() / 100) * (match() ? target.size[1] / source.size[1] : 1)),
            ),
            copy: operation() === "Copy branch",
          },
        );
        edit(
          operation(),
          () => result.ops,
          () => {
            pin = undefined;
            mode = "Select";
            return result.id;
          },
          e,
        );
      };
    }
    if (
      editing() &&
      !viewport.motion &&
      (mode === "Draw" || mode === "Mark" || mode === "Pull" || mode === "Sculpt skin")
    ) {
      const tool = mode,
        skin = tool === "Sculpt skin",
        pull = tool === "Pull",
        draw = tool === "Draw";
      const radius = skin
        ? f.numeric("Reach (cm)", 6, 2, 16, 1)
        : pull
          ? f.numeric("Reach (cm)", 7, 1, 150)
          : draw
            ? f.numeric("Radius (m)", 0.06, 0.005, 0.6)
            : () => 0;
      const direction = skin
        ? f.choose(
            "Drag direction",
            ["Screen plane", "Normal", "Soften corrections"] as const,
            "Screen plane",
          )
        : pull
          ? f.choose("Drag direction", ["Screen plane", "Normal"] as const, "Screen plane")
          : () => "Screen plane";
      const mirror =
        tool === "Mark"
          ? () => false
          : f.check(pull ? "Mirror across this part" : "Mirror across the character", skin);
      const branch = draw ? f.choose("Appendage", branchKinds, "Horn") : undefined,
        colour = draw ? f.color("Branch colour", "#987453") : undefined;
      const name = tool === "Mark" ? f.text("Location name", "Location", 48) : () => "";
      if (skin) {
        hint("Drag on bare skin. Drag up to raise, down to sink, or across to soften.");
        f.action("Remove surface corrections", () => {
          if (!humanCorrections.read(doc.features))
            return ctx.say("This body has no surface corrections.");
          edit("Remove surface corrections", () => [
            { op: "feature.set", feature: humanCorrections.id, value: null },
          ]);
        });
        overlay.append(ring);
        ring.hidden = true;
      } else
        hint(
          draw
            ? "Drag from the surface to draw an appendage."
            : pull
              ? "Drag the surface. In Normal mode, drag up to raise or down to indent."
              : "Click the model to place the named location.",
        );
      const mark = (world: Vec3, size: number) => {
        const [x, y] = viewport.project(world);
        ring.style.left = x + "px";
        ring.style.top = y + "px";
        ring.style.width = ring.style.height = (2 * size) / viewport.pixelSize(world) + "px";
        ring.hidden = false;
      };
      if (skin)
        hover = (e) => {
          const h = viewport.surfaceHit(e.clientX, e.clientY);
          if (h?.skin) {
            try {
              mark(h.world, radius() / 100);
            } catch {
              ring.hidden = true;
            }
          } else ring.hidden = true;
        };
      startStroke = (e) => {
        const hit = viewport.surfaceHit(e.clientX, e.clientY, tool === "Mark"),
          q = hit && ctx.part(hit.id);
        if (!hit || !q || (skin && !hit.skin)) return;
        const reach = radius() / (draw ? 1 : 100),
          sym = mirror(),
          dragMode = direction();
        const at = viewport.partPoint(q.id, hit.world, "local"),
          fieldReach = pull ? viewport.brushReach(q.id, reach) : undefined;
        const brush = pull ? viewport.partBrush(q.id, sym) : undefined,
          adult = skin ? viewport.skinBrush(hit, reach, sym) : undefined;
        restore = () => {
          brush?.restore();
          adult?.restore();
        };
        if (adult) mark(hit.world, adult.radius);
        canvas.setPointerCapture(e.pointerId);
        const stroke = draw ? branchStroke(hit.world, hit.normal, reach) : undefined;
        const rect = canvas.getBoundingClientRect();
        if (draw) {
          trace = el("canvas");
          trace.className = "shape-trace";
          trace.width = canvas.clientWidth;
          trace.height = canvas.clientHeight;
          overlay.append(trace);
        }
        const line = trace?.getContext("2d");
        if (line) {
          line.strokeStyle = themeColor("--draft");
          line.lineWidth = 2;
          line.beginPath();
          line.moveTo(e.clientX - rect.left, e.clientY - rect.top);
        }
        let delta: Vec3 = [0, 0, 0],
          fit: ReturnType<typeof humanCorrections.read>;
        const sample = (event: PointerEvent) => {
          const plane = viewport.planePoint(event.clientX, event.clientY, hit.world);
          const end =
            dragMode === "Normal"
              ? shifted(
                  hit.world,
                  hit.normal,
                  (e.clientY - event.clientY) * viewport.pixelSize(hit.world),
                )
              : plane;
          const local = viewport.partPoint(q.id, end, "local");
          if (stroke) {
            if (stroke.sample(plane)) {
              line?.lineTo(event.clientX - rect.left, event.clientY - rect.top);
              line?.stroke();
            }
          } else if (brush && fieldReach) {
            const clamp = (n: number) => Math.min(4, Math.max(-4, n));
            delta = [clamp(local[0] - at[0]), clamp(local[1] - at[1]), clamp(local[2] - at[2])];
            brush.apply({
              at,
              offset: delta,
              reach: fieldReach,
              ...(brush.mirrorX === undefined ? {} : { mirrorX: brush.mirrorX }),
            });
          } else if (adult) {
            delta = [end[0] - hit.world[0], end[1] - hit.world[1], end[2] - hit.world[2]];
            const share = Math.min(
              1,
              Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) / 140,
            );
            fit = adult.apply(
              dragMode === "Soften corrections"
                ? share > 0.02
                  ? share
                  : 0
                : Math.hypot(...delta) > 0.0005
                  ? delta
                  : [0, 0, 0],
            );
          }
          viewport.request();
        };
        let latest = e;
        active = {
          id: e.pointerId,
          move: (event) => {
            if (!adult) return sample(event);
            latest = event;
            brushFrame ||= requestAnimationFrame(() => {
              brushFrame = 0;
              sample(latest);
            });
          },
          finish: (event) => {
            sample(event);
            if (tool === "Mark")
              return edit("Mark " + name(), () => [markLocation(q, name(), at)], undefined, event);
            if (stroke && branch && colour && stroke.points.length > 1) {
              const parts = drawBranches(
                doc,
                q,
                stroke.points,
                branch(),
                reach,
                colour(),
                sym,
                (id) => viewport.branchMatrix(id, "mount"),
              );
              const first = parts[0];
              if (first)
                edit(
                  "Draw appendage",
                  () => parts.map((part) => ({ op: "part.add", part })),
                  () => first.id,
                  event,
                );
            } else if (brush && fieldReach && Math.hypot(...delta) > 0.0001)
              edit(
                "Pull " + q.label,
                () => [pullPart(q, at, delta, fieldReach, brush.mirrorX)],
                () => q.id,
                event,
              );
            else if (adult && fit) {
              const value = fit.controls.length ? humanCorrections.json(fit) : null;
              if (jsonEqual(doc.features[humanCorrections.id] ?? null, value))
                return ctx.say("No surface correction changed.");
              edit(
                "Sculpt " + q.label,
                () => [{ op: "feature.set", feature: humanCorrections.id, value }],
                undefined,
                event,
              );
            }
          },
        };
      };
    }
    if (p) spinePlates(doc, p, section, edit);
    const scale = section("World scale"),
      height = viewport.height();
    scale.rows.push(createElement("p", { key: "height" }, "Height " + height.toFixed(3) + " m"));
    if (pinned) {
      const largest = Math.max(height, pinned.height);
      if (comparison?.doc !== doc) comparison = { doc, image: viewport.comparisonImage() };
      scale.rows.push(
        createElement(
          "div",
          { className: "size-comparison", key: "comparison" },
          createElement("img", {
            src: pinned.image,
            alt: pinned.label,
            style: { height: (96 * pinned.height) / largest },
          }),
          createElement("img", {
            src: comparison.image,
            alt: doc.label,
            style: { height: (96 * height) / largest },
          }),
          createElement(
            "output",
            null,
            `${pinned.label} ? ${pinned.height.toFixed(3)} m. Current character ${(height / pinned.height).toFixed(2)} times as tall.`,
          ),
        ),
      );
    }
    scale.action("Pin height for comparison", () => {
      pinned = { label: doc.label, height, image: viewport.comparisonImage() };
      render();
    });
    const target = scale.numeric("Target height (m)", Number(height.toFixed(3)), 0.01, 100);
    scale.action("Set height", () =>
      edit("Set world height", () => resizeCharacter(doc, height, target())),
    );
    const graft = section("Graft a saved part");
    loadShelf();
    const projectSources = characters()
      .filter(({ documentId }) => documentId !== doc.id)
      .map(({ documentId, label }) => ({ value: documentId, label: label ?? documentId }));
    const shelfSources = [...shelf].map(([key, entry]) => ({
      value: "shelf-" + key,
      label: entry.label,
    }));
    const fromFile =
      donor && !shelfKey && !projectSources.some(({ value }) => value === donor?.id)
        ? [{ value: donor.id, label: donor.label }]
        : [];
    const sources = [
      { type: "group" as const, label: "Project characters", items: projectSources },
      { type: "group" as const, label: "Shelf components", items: shelfSources },
      { type: "group" as const, label: "From a file", items: fromFile },
    ];
    const source = values.get("Graft a saved partSource character");
    const sourceValue =
      typeof source === "string" ? source : shelfKey ? "shelf-" + shelfKey : (donor?.id ?? null);
    graft.rows.push(
      <Combobox<string>
        key="graft-source"
        value={sourceValue}
        items={sources}
        onValueChange={(value, details) => {
          const drafting = details.source === "agent";
          if (drafting && !session.isAgentExecuting()) return;
          if (drafting && !draftGraft) {
            draftGraft = true;
            const previous = {
              donor,
              sourcePart,
              shelfKey,
              fields: ["Graft a saved partSource character", "Graft a saved partSource part"].map(
                (key) => [key, values.get(key)] as const,
              ),
            };
            session.resetFieldAfterAct(() => {
              draftGraft = false;
              if (ctx.doc?.id !== doc.id) return;
              request++;
              ({ donor, sourcePart, shelfKey } = previous);
              for (const [key, value] of previous.fields) {
                if (value === undefined) values.delete(key);
                else values.set(key, value);
              }
              render();
            });
          }
          const seq = ++request;
          donor = undefined;
          sourcePart = "";
          values.set("Graft a saved partSource character", value ?? "");
          values.delete("Graft a saved partSource part");
          shelfKey = value?.startsWith("shelf-") ? value.slice(6) : "";
          const entry = shelf.get(shelfKey);
          render();
          if (!value) return;
          const load = entry ? Promise.resolve(entry.doc) : read(value);
          const work = load
            .then((result) => {
              if (seq !== request) return;
              donor = result;
              sourcePart = entry?.root ?? "";
              render();
            })
            .catch((error: unknown) => ctx.showBanner("error", failure(error)));
          if (drafting) void session.runEdit(async () => work, details, false);
        }}
      >
        <ComboboxLabel>Source character</ComboboxLabel>
        <div className="core-graft-source" data-state={draftGraft ? "draft" : undefined}>
          <ComboboxInput placeholder="Search graft sources" />
          <ComboboxTrigger aria-label="Show graft sources" title="Show graft sources">
            <Chevron />
          </ComboboxTrigger>
        </div>
        <ComboboxContent>
          <ComboboxList />
        </ComboboxContent>
      </Combobox>,
    );
    graft.action(
      "Use a saved form",
      () => {
        const seq = ++request;
        void ctx.api
          .openCharacterDonor()
          .then((opened) => {
            if (!opened.ok) {
              if (!opened.canceled) throw new Error(opened.error.message);
              return;
            }
            if (opened.action !== "opened") throw new Error("Expected a donor character.");
            const result = readDocument(opened.document, { registry: registry() });
            if (!result.ok) throw new Error("The donor character is invalid.");
            const d = result.value;
            if (seq === request) {
              values.delete("Graft a saved partSource character");
              values.delete("Graft a saved partSource part");
              donor = d;
              sourcePart = "";
              shelfKey = "";
              render();
            }
          })
          .catch((e) => ctx.showBanner("error", failure(e)));
      },
      { person: true },
    );
    if (donor && p) {
      const selected = donor;
      const list = shelfKey
        ? () => sourcePart
        : graft.choose(
            "Source part",
            selected.parts.map((part) => ({
              value: String(part.id),
              label: part.label,
            })),
            sourcePart || selected.parts[0]?.id || "",
          );
      const attachment = graft.choose("Attachment", graftModes, graftMode, (value, source) => {
        if (source.source !== "agent") graftMode = value;
      });
      const fit =
        attachment() === "Recut garment pattern"
          ? undefined
          : graft.check("Match destination height", matchHeight);
      graft.action("Graft branch", () => {
        let id: string | null = null;
        edit(
          "Graft saved branch",
          async () => {
            const root = selected.parts.find((q) => q.id === list());
            if (!root) throw new Error("Choose a source part.");
            const match = fit?.() ?? matchHeight;
            if (!session.isAgentExecuting()) matchHeight = match;
            const shelfDonor = shelf.get(shelfKey);
            const mode = attachment();
            if (shelfDonor)
              await Promise.all(
                shelfDonor.doc.assets.map(async (asset) =>
                  stagePicture(ctx.host, await ctx.api.bundledImage(asset.digest)),
                ),
              );
            const result = viewport.graft(selected, root, p, mode, match, shelfDonor?.children);
            id = result.id;
            return result.ops;
          },
          () => {
            viewport.setAngle("threequarter");
            return id;
          },
        );
      });
    } else
      graft.rows.push(
        <ActionButton
          key="graft-branch"
          disabled
          reason={p ? "Choose a donor first." : "Select a destination part first."}
        >
          Graft branch
        </ActionButton>,
      );
    publish();
  }
  return {
    render,
    setMode,
    getSections: () => sections,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    place: () => {
      for (const f of projectHandle) f();
    },
  };
}
