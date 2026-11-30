import { themeColor } from "../ui/theme.js";
import { required } from "../dom.js";
import type { DocumentCommit } from "../window-session.js";
import type { DesktopApi } from "../../shared/api.js";
import { Vector3 } from "three";
import {
  clearMask,
  createMask,
  fitLandmarks,
  fitMarkedProportions,
  fitSurface,
  fittingSkin,
  hideBeyond,
  hidePatch,
  humanMeasurements,
  humanRange,
  isHumanAxis,
  matchReferenceFeature,
  maskSummary,
  maskText,
  maskedIndices,
  placeHeadScan,
  poseReadings,
  prealignAdult,
  proportionChoices,
  proportionPoints,
  proportionReadings,
  proportions,
  readFittingFile,
  readProportion,
  referenceTree,
  registerNeutral,
  transferHead,
  undoMask,
  type AlignmentOptions,
  type FittedAdult,
  type FitRegion,
  type HumanAdultParams,
  type HumanBody,
  type ReferenceMesh,
} from "@irudd/character/human/reference";
import {
  humanCorrections,
  humanFineHead,
  humanReferenceRigs,
  jsonEqual,
  type CharacterDocument,
} from "@irudd/document";
import { referenceModels } from "../../shared/reference-models.js";
import { failure } from "./context.js";
import { referenceViewport, type ReferenceMarker } from "./fitting-viewport.js";

type Source = ReferenceMesh & { name: string; credit: string; meshes: number; id?: string };
export type FittingReferences = {
  source?: Source;
  neutral?: Source;
  head?: boolean;
};
const regions: FitRegion[] = ["whole", "head", "trunk", "arms", "legs"];
const regionOf = (s: string) => regions.find((r) => r === s) ?? "whole";
const waitPaint = () =>
  new Promise<void>((done) => {
    const fallback = setTimeout(done, 100);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(fallback);
        done();
      }),
    );
  });
export type FittingOpening = {
  body: HumanBody;
  params: HumanAdultParams;
  doc: CharacterDocument;
  base: { documentId: string; revision: number };
};
const defaults = {
  kind: "body",
  source: "",
  frame: "whole",
  region: "whole",
  units: "auto",
  up: "auto",
  turn: "auto",
  "mask-kind": "patch",
  "prop-pick": proportions[0]?.id ?? "",
  "nudge-x": 0,
  "nudge-y": 0,
  "nudge-z": 0,
  opacity: 60,
  wipe: 50,
  "mask-size": 15,
  "feature-reach": 5,
  original: false,
  "match-stature": true,
  "match-arms": true,
  eyes: false,
  measure: true,
  contour: false,
  "feature-mirror": false,
  "family-measure": true,
  "family-detail": true,
};

type Values = typeof defaults;
type Field = keyof Values;
type Row = { id: string; cells: readonly string[] };
type ProportionRow = Row & { selected: boolean };

export function createFittingRoom(
  api: DesktopApi,
  stage: HTMLElement,
  canvas: HTMLCanvasElement,
  changed: () => void,
  trusted: (event: Event) => boolean,
  references: FittingReferences,
) {
  const values = { ...defaults };
  if (references.head) {
    values.kind = "head";
    values.frame = values.region = "head";
  }
  const disabled = new Set<string>();
  const hidden = new Set<string>();
  const text: Record<string, string> = {};
  const labels: Record<string, string> = {};
  const actions: Record<string, () => void | Promise<void>> = {};
  const changes: Partial<Record<Field, () => void | Promise<void>>> = {};
  let installed: string[] = [];
  let distanceRows: Row[] = [];
  let propRows: ProportionRow[] = [];
  let viewLabels: string[] = [];
  let active = true;
  const on = (key: string, action: () => void | Promise<void>) => {
    actions[key] = action;
  };
  const enabled = (key: string, enabled: boolean) => {
    if (enabled) disabled.delete(key);
    else disabled.add(key);
  };
  function unavailable(key: string) {
    if (busy) return "Wait for the fitting operation to finish.";
    if (!disabled.has(key)) return undefined;
    if (["reset", "undo", "apply"].includes(key)) return "Make a fitting change first.";
    if (["region", "match-stature", "match-arms"].includes(key))
      return "Open a whole-body fitting to change this setting.";
    if (["mask-undo", "mask-clear"].includes(key)) return "Mark an area to exclude first.";
    if (key === "family-run") return "Load a matching neutral mesh and choose what to fit.";
    if (key === "family-clear") return "Build a family detail layer first.";
    if (key === "prop-fit") return "Choose an unlocked measurement to fit.";
    if (tool === "landmarks") return "Finish placing the landmarks first.";
    if (!source) return "Load a reference mesh first.";
    return "Complete the alignment or close the active fitting tool first.";
  }
  let viewport: ReturnType<typeof referenceViewport> | undefined;
  const view = () =>
    (viewport ??= referenceViewport(stage, canvas, () => {
      if (text["view-reading"]) {
        text["view-reading"] = "";
        changed();
      }
    }));
  let opening: FittingOpening | undefined;
  let source = references.source;
  let neutral = references.neutral;
  let registered: ReturnType<typeof registerNeutral> | undefined,
    registrationKey = "",
    landmarks: ReturnType<typeof fitLandmarks> | undefined;
  let original: FittedAdult = { human: {} },
    working = original;
  let placed: ReferenceMesh | undefined,
    tree: ReturnType<typeof referenceTree> | undefined,
    hiddenTree: ReturnType<typeof referenceTree> | undefined;
  let mask: ReturnType<typeof createMask> | undefined,
    busy = false,
    token = 0,
    mode = "side",
    tool = "",
    referenceFacts = "",
    warningText: string[] = [];
  let steps: { adult: FittedAdult; label: string }[] = [];
  let pairs: Vector3[] = [],
    feature: Vector3 | undefined,
    pending: Vector3 | undefined,
    marked = new Map<string, [Vector3, Vector3]>();
  let choices: ReturnType<typeof proportionChoices> = [],
    kept = new Set<string>();
  const manual = new Map<string, boolean>();
  const surfaceMarks = new WeakMap<Vector3, { corners: readonly number[]; shares: Vector3 }>();
  function snapshot() {
    const point = (value: Vector3) => {
      const copy = value.clone();
      const surface = surfaceMarks.get(value);
      if (surface) surfaceMarks.set(copy, surface);
      return copy;
    };
    return {
      values: { ...values },
      text: { ...text },
      placed,
      tree,
      hiddenTree,
      source,
      neutral,
      references: { ...references },
      registered,
      registrationKey,
      landmarks,
      original,
      working,
      baseline,
      mode,
      tool,
      referenceFacts,
      warningText,
      steps: steps.slice(),
      mask: mask && { hidden: mask.hidden.slice(), count: mask.count, steps: mask.steps.slice() },
      pairs: pairs.map(point),
      feature: feature?.clone(),
      pending: pending && point(pending),
      marked: new Map<string, [Vector3, Vector3]>(
        [...marked].map(([key, [left, right]]) => [key, [point(left), point(right)]]),
      ),
      choices,
      kept: new Set(kept),
      manual: new Map(manual),
    };
  }

  function restore(saved: ReturnType<typeof snapshot>) {
    if (!active) return;
    token++;
    busy = false;
    Object.assign(values, saved.values);
    Object.assign(text, saved.text);
    for (const key of Object.keys(text)) if (!Object.hasOwn(saved.text, key)) delete text[key];
    for (const key of ["head", "source", "neutral"] as const)
      if (!Object.hasOwn(saved.references, key)) delete references[key];
    Object.assign(references, saved.references);
    ({
      placed,
      tree,
      hiddenTree,
      source,
      neutral,
      registered,
      registrationKey,
      landmarks,
      original,
      working,
      baseline,
      mode,
      tool,
      referenceFacts,
      warningText,
      steps,
      mask,
      pairs,
      feature,
      pending,
      marked,
      choices,
      kept,
    } = saved);
    manual.clear();
    for (const [key, value] of saved.manual) manual.set(key, value);
    view().setReference(tree?.mesh, hiddenTree?.mesh);
    draw();
    view().frame(regionOf(values.frame), 0);
    refreshProportions();
  }

  function startingShape({ params, doc }: FittingOpening): FittedAdult {
    const corrections = humanCorrections.read(doc.features),
      fineHead = humanFineHead.read(doc.features);
    return {
      human: humanMeasurements(params),
      ...(corrections ? { corrections } : {}),
      ...(fineHead ? { fineHead } : {}),
    };
  }

  function rebase(next: FittingOpening) {
    const fresh = startingShape(next);
    for (const key of ["corrections", "fineHead"] as const) {
      if (
        !jsonEqual(original[key] ?? null, fresh[key] ?? null) &&
        [working, ...steps.map(({ adult }) => adult)].some(
          (adult) => !jsonEqual(adult[key] ?? null, original[key] ?? null),
        )
      ) {
        note("The character's fitted surface also changed. Close and reopen to fit that surface.");
        return;
      }
    }
    function carry(adult: FittedAdult): FittedAdult {
      const human = { ...fresh.human };
      for (const [axis, value] of Object.entries(adult.human)) {
        if (!isHumanAxis(axis)) continue;
        const [min, max, initial] = humanRange(axis);
        const difference = value - (original.human[axis] ?? initial);
        if (difference)
          human[axis] = Math.min(max, Math.max(min, (human[axis] ?? initial) + difference));
      }
      const corrections = jsonEqual(adult.corrections ?? null, original.corrections ?? null)
        ? fresh.corrections
        : adult.corrections;
      const fineHead = jsonEqual(adult.fineHead ?? null, original.fineHead ?? null)
        ? fresh.fineHead
        : adult.fineHead;
      return { human, ...(corrections ? { corrections } : {}), ...(fineHead ? { fineHead } : {}) };
    }
    working = carry(working);
    steps = steps.map((step) => ({ ...step, adult: carry(step.adult) }));
    opening = next;
    original = fresh;
    baseline = undefined;
    draw();
    refreshProportions(true);
    note("Staged fitting rebased onto the current character.");
  }
  const note = (message: string) => {
    text["note"] = message;
    changed();
  };
  const head = () => values["kind"] === "head";
  const settings = (): AlignmentOptions => ({
    units: values["units"],
    up: values["up"],
    turn: values["turn"],
    nudge: [
      values["nudge-x"] / 1000 || 0,
      values["nudge-y"] / 1000 || 0,
      values["nudge-z"] / 1000 || 0,
    ],
  });
  const held = (p: Vector3, shown: number) => {
    const h = hiddenTree?.nearest(p);
    return !!h && h.distance < Math.abs(shown);
  };
  const show = (key: string, visible: boolean) => {
    if (visible) hidden.delete(key);
    else hidden.add(key);
  };
  const score = (x: number) => x.toFixed(1);
  const body = () => {
    if (!opening) throw new Error("Open an editable adult.");
    return opening.body;
  };
  function angles() {
    view().settings(
      mode,
      values["original"],
      values["opacity"] / 100,
      values["wipe"] / 100,
      tool === "mask",
    );
  }
  function sync() {
    changed();
    if (busy) return;
    disabled.clear();
    const ready = !!source,
      aligned = ready && (!head() || !!landmarks);
    enabled("view-score", ready);
    enabled("run", !(!aligned || tool === "landmarks"));
    enabled("region", !head());
    for (const s of ["match-stature", "match-arms"]) enabled(s, !head());
    for (const s of ["reset", "undo", "apply"]) enabled(s, steps.length > 0);
    show("contour-field", ["whole", "head"].includes(values["region"]));
    show("eyes-field", head());
    show("head-tools", head() && ready);
    show("mask-tools", head() && ready);
    show("empty", !ready);
    show("opacity-field", ready && mode === "overlay");
    show("wipe-line", ready && mode === "wipe");
    show("wipe-field", ready && mode === "wipe");
    show("legend", ready && mode === "deviation");
    enabled("original", !(tool === "landmarks"));
    enabled("views", tool !== "landmarks");
    for (const s of ["units", "up", "turn"]) enabled(s, tool !== "landmarks");
    const states: Record<string, string> = {
      feature: "Match a feature",
      mask: "Hide parts that are not skin",
      prop: "Match proportions",
      landmarks: "Match three landmarks",
    };
    for (const [k, label] of Object.entries(states)) {
      labels[k] =
        tool === k
          ? ({
              mask: "Stop hiding parts",
              feature: "Stop matching features",
              prop: "Stop matching proportions",
              landmarks: "Cancel landmark placement",
            }[k] ?? label)
          : label;
    }
    enabled("feature", !(!aligned || tool === "landmarks"));
    enabled("mask", !(tool === "landmarks" || tool === "feature"));
    enabled("prop", !(disabled.has("feature") || tool === "feature" || tool === "mask"));
    show("feature-settings", tool === "feature");
    show("mask-settings", tool === "mask");
    show("prop-panel", tool === "prop");
    for (const key of ["mask-undo", "mask-clear"])
      enabled(key, !disabled.has("mask") && !!mask?.count);
    show("mask-size-field", values["mask-kind"] === "patch");
    text["mask-size-reading"] = values["mask-size"] + " mm";
    text["feature-size"] = values["feature-reach"] + " cm";
    const same =
      !!source &&
      !!neutral &&
      neutral.positions.length === source.positions.length &&
      neutral.indices.length === source.indices.length;
    enabled("family-run", !(!same || !(values["family-measure"] || values["family-detail"])));
    enabled("family-clear", !!working.fineHead);
    enabled("prop-fit", !!choices.some((choice) => choice.free && !kept.has(choice.key)));
    text["family-reading"] = neutral
      ? neutral.name +
        " · " +
        (neutral.positions.length / 3).toLocaleString() +
        " vertices" +
        (registered
          ? " · registered, head " +
            registered.registered +
            " of " +
            registered.headVertices +
            " vertices"
          : "") +
        (source
          ? same
            ? ". The reference has the same vertex count."
            : ". This reference has a different vertex count."
          : ". Choose the family member above.")
      : "Choose a neutral mesh for this session.";
    text["landmark-instruction"] =
      tool === "landmarks"
        ? "Click the " +
          (["right outer eye corner", "left outer eye corner", "centre of the chin"][
            Math.floor(pairs.length / 2)
          ] ?? "landmark") +
          " on the " +
          (pairs.length % 2 ? "editable head." : "reference.")
        : landmarks
          ? "Three landmarks matched. RMS placement error " + score(landmarks.rmsMm) + " mm."
          : "Match both outer eye corners and the chin.";
    const shapeLabel = values["original"] ? "Original" : steps.length ? "Fitted" : "Aligned adult";
    viewLabels =
      source && (mode === "side" || mode === "wipe")
        ? ["Reference", shapeLabel]
        : [
            source
              ? (mode === "overlay" ? "Reference overlay" : "Signed distance to the reference") +
                " ? " +
                shapeLabel
              : "Editable adult",
          ];
    text["facts"] =
      referenceFacts +
      (source ? " · " : "") +
      "Adult stature " +
      (working.human.height ?? 1.72).toFixed(3) +
      " m" +
      (working.corrections
        ? " · " + working.corrections.controls.length + " surface corrections"
        : "") +
      (working.fineHead
        ? " · fine head layer on " + working.fineHead.vertices.length + " vertices"
        : "");
  }
  function drawMarkers() {
    const dots: ReferenceMarker[] = [];
    if (feature && tool === "feature")
      dots.push({ point: feature, side: "both", color: themeColor("--accent") });
    pairs.forEach((point, i) =>
      dots.push({ point, side: i % 2 ? "human" : "reference", color: themeColor("--draft") }),
    );
    if (tool === "prop") {
      const spec = proportions.find((p) => p.id === values["prop-pick"]);
      const pts = proportionPoints(body(), working);
      if (spec) {
        const a = required(pts.get(spec.from)),
          b = required(pts.get(spec.to));
        dots.push(
          { point: a, to: b, side: "human", color: themeColor("--person"), radius: 0.0012 },
          { point: b, side: "human", color: themeColor("--person"), radius: 0.0012 },
        );
      }
      for (const [key, [a, b]] of marked) {
        const selected = key === spec?.id;
        const style = {
          side: "reference",
          color: themeColor(selected ? "--accent" : "--text-hint"),
          radius: selected ? 0.0012 : 0.0009,
        } as const;
        dots.push({ point: a, ...(selected ? { to: b } : {}), ...style }, { point: b, ...style });
      }
      if (pending) dots.push({ point: pending, side: "reference", color: themeColor("--accent") });
    }
    view().markers(dots);
  }
  function draw(currentOnly = false) {
    const stage = view();
    const results = stage.actor(
      "now",
      body(),
      working,
      tree,
      head(),
      hiddenTree ? held : undefined,
    );
    if (!currentOnly || !baseline)
      baseline = stage.actor(
        "original",
        body(),
        original,
        tree,
        head(),
        hiddenTree ? held : undefined,
      );
    distanceRows = regions.map((region) => {
      const a = baseline?.regions[region],
        b = results.regions[region];
      return {
        id: region,
        cells: [
          region,
          a ? score(a.meanMm) + " / " + score(a.p95Mm) : "?",
          b ? score(b.meanMm) + " / " + score(b.p95Mm) : "?",
          b ? score(b.biasMm) : "?",
        ],
      };
    });
    if (mask?.count && placed)
      text["mask-reading"] =
        maskText(maskSummary(mask, placed.positions, placed.indices)) +
        " · " +
        score(100 * results.hiddenShare) +
        "% of editable head surface held";
    sync();
    angles();
    drawMarkers();
  }
  let baseline: ReturnType<ReturnType<typeof referenceViewport>["actor"]> | undefined;
  function restart() {
    steps = [];
    working = original;
    feature = pending = undefined;
    text["feature-reading"] = text["prop-reading"] = "";
    choices = [];
    warningText = [];
    referenceFacts = "";
    baseline = undefined;
    hiddenTree = undefined;
    tree = undefined;
    placed = undefined;
    if (source) {
      const options = settings();
      if (head()) {
        const p = placeHeadScan(source, options, fittingSkin(body(), original), landmarks);
        placed = { indices: source.indices, positions: p.positions };
        referenceFacts = "Scan " + p.report.stature.toFixed(3) + " m";
      } else {
        const result = prealignAdult(
          body(),
          original,
          source,
          options,
          values["match-stature"],
          values["match-arms"],
        );
        working = result.prepared;
        const r = result.placed.report;
        placed = { indices: source.indices, positions: result.placed.positions };
        warningText = [...r.notes];
        const skin = fittingSkin(body(), working),
          mine = poseReadings(skin.positions.subarray(0, skin.bodyVertices * 3));
        const arm = (v: number | null) => (v === null ? "unreadable" : v.toFixed(1) + "°");
        const feet = (v: number | null) =>
          v === null ? "unreadable" : (100 * v).toFixed(1) + " cm";
        referenceFacts =
          (r.unit === "stature" ? "Unknown units" : r.unit) +
          (r.unitAuto ? " (detected)" : "") +
          " · input " +
          r.sourceHeight.toFixed(2) +
          " · scale ×" +
          r.factor.toPrecision(4) +
          " · " +
          r.stature.toFixed(3) +
          " m · " +
          r.up +
          (r.upAuto ? " up (detected)" : " up") +
          " · turn " +
          r.turn +
          "°" +
          (r.turnReason === "feet" ? " (read from feet)" : "") +
          " · arms reference / adult " +
          arm(result.pose.armsBelowHorizontal) +
          " / " +
          arm(mine.armsBelowHorizontal) +
          " · feet reference / adult " +
          feet(result.pose.footSpacing) +
          " / " +
          feet(mine.footSpacing);
        if (r.stature < 1.425 || r.stature > 2.085)
          warningText.push("Stature lies outside the editable adult range.");
        else if (Math.abs((working.human.height ?? 1.72) - r.stature) > 0.02)
          warningText.push("Stature differs. Match it under Alignment or fit measurements first.");
        if (result.pose.armsBelowHorizontal === null)
          warningText.push("The arm angle could not be read.");
        else if (
          mine.armsBelowHorizontal !== null &&
          Math.abs(mine.armsBelowHorizontal - result.pose.armsBelowHorizontal) > 6
        )
          warningText.push("The template and reference arms rest at different angles.");
        if ((result.pose.armDifference ?? 0) > 10)
          warningText.push("The reference arms are posed differently.");
        if (
          mine.footSpacing !== null &&
          result.pose.footSpacing !== null &&
          Math.abs(mine.footSpacing - result.pose.footSpacing) > 0.06
        )
          warningText.push("Foot spacing differs. Fit measurements first to move the legs.");
        if (source.indices.length < 9000)
          warningText.push("Coarse reference. Distances follow flat facets.");
      }
      referenceFacts =
        source.name +
        " · " +
        (source.indices.length / 3).toLocaleString() +
        " triangles · " +
        source.meshes +
        " meshes · " +
        referenceFacts;
      if (head() && mask?.count) {
        const { hidden, shown } = maskedIndices(mask, placed.indices);
        const summary = maskText(maskSummary(mask, placed.positions, placed.indices));
        text["mask-reading"] = summary;
        referenceFacts += " · " + summary;
        hiddenTree = referenceTree({ ...placed, indices: hidden });
        tree = referenceTree({ ...placed, indices: shown });
      } else {
        tree = referenceTree(placed);
        text["mask-reading"] = "All triangles shown.";
      }
    }
    if (placed) {
      for (const pair of marked.values())
        for (const point of pair) {
          const mark = surfaceMarks.get(point);
          if (mark) {
            point.set(0, 0, 0);
            mark.corners.forEach((v, i) =>
              point.addScaledVector(
                new Vector3().fromArray(required(placed).positions, 3 * v),
                mark.shares.getComponent(i),
              ),
            );
          }
        }
    }
    view().setReference(tree?.mesh, hiddenTree?.mesh);
    draw();
    refreshProportions(true);
  }
  function step(adult: FittedAdult, label: string) {
    steps.push({ adult: working, label });
    working = adult;
    draw(true);
    refreshProportions(true);
    note(label + ". Apply to keep it.");
  }
  function chooseTool(name: string) {
    tool = tool === name ? "" : name;
    feature = pending = undefined;
    pairs = [];
    if (tool) {
      mode = "side";
      values["original"] = tool === "landmarks";
      if (tool === "landmarks") {
        values["frame"] = "head";
        view().frame("head", 0);
      }
    }
    sync();
    angles();
    refreshProportions(true);
    drawMarkers();
  }
  async function run(action: (current: () => boolean) => void | Promise<void>) {
    if (busy) return;
    const request = ++token,
      current = () => request === token && active;
    busy = true;
    sync();
    try {
      await waitPaint();
      if (current()) await action(current);
    } catch (e) {
      if (current()) note(failure(e));
    } finally {
      if (current()) {
        busy = false;
        sync();
      }
    }
  }
  const chooseSource = async (read: () => Promise<Source>) => {
    const request = ++token;
    busy = true;
    sync();
    try {
      const loaded = await read();
      if (request !== token) return;
      const previous = source,
        oldMask = mask,
        oldLandmarks = landmarks;
      const previousState = {
        working,
        steps,
        placed,
        tree,
        hiddenTree,
        baseline,
        referenceFacts,
        warningText,
        tool,
        pairs,
        marked: new Map(marked),
        manual: new Map(manual),
        kept: new Set(kept),
      };
      try {
        source = loaded;
        marked.clear();
        manual.clear();
        kept.clear();
        mask = createMask(loaded.indices.length / 3);
        landmarks = undefined;
        pairs = [];
        tool = "";
        restart();
      } catch (e) {
        source = previous;
        mask = oldMask;
        landmarks = oldLandmarks;
        ({
          working,
          steps,
          placed,
          tree,
          hiddenTree,
          baseline,
          referenceFacts,
          warningText,
          tool,
          pairs,
          marked,
          kept,
        } = previousState);
        manual.clear();
        for (const [key, value] of previousState.manual) manual.set(key, value);
        view().setReference(tree?.mesh, hiddenTree?.mesh);
        draw();
        refreshProportions(true);
        throw e;
      }
      references.source = source;
      text["licence"] = source.credit || "This local reference stays in this session.";
      values.source = source.id ?? "local";
      view().frame(regionOf(values["frame"]));
      note("Reference aligned. Choose a region to fit.");
    } catch (e) {
      if (request === token) {
        values["source"] = source?.id ?? (source ? "local" : "");
        const error = failure(e);
        note(
          /DRACO|KHR_draco/i.test(error)
            ? "Draco-compressed files are not supported. Export without Draco compression."
            : /JSON|Unexpected|token/i.test(error)
              ? "This is not a readable single-file GLB."
              : error,
        );
      }
    } finally {
      if (request === token) {
        busy = false;
        sync();
      }
    }
  };
  const loadFile = async (file: File): Promise<Source> => ({
    ...(await readFittingFile(file)),
    name: file.name,
  });
  function example(key: string) {
    const spec = referenceModels.find((r) => r.id === key);
    if (spec)
      return chooseSource(async () => ({
        ...(await loadFile(new File([Uint8Array.from(await api.referenceModel(key))], spec.file))),
        id: key,
        name: spec.label,
        credit:
          "Momentum Human Rig v1.0.1 · Meta Platforms, Inc. and affiliates · Apache License 2.0. Converted reference.",
      }));
    return undefined;
  }
  changes.source = () => example(values.source);
  function compare(next: string) {
    mode = next;
    if (mode !== "side" && tool) {
      tool = "";
      pairs = [];
      feature = pending = undefined;
      values.original = false;
    }
    sync();
    angles();
    drawMarkers();
  }
  changes["frame"] = () => view().frame(regionOf(values["frame"]));
  changes["region"] = () => {
    values["frame"] = values["region"];
    view().frame(regionOf(values.frame));
    sync();
  };
  changes["original"] = () => {
    if (values["original"] && (tool === "feature" || tool === "prop")) chooseTool(tool);
    sync();
    angles();
  };
  changes["opacity"] = angles;
  changes.wipe = angles;
  for (const k of [
    "units",
    "up",
    "turn",
    "nudge-x",
    "nudge-y",
    "nudge-z",
    "match-stature",
    "match-arms",
  ] as const)
    changes[k] = () => {
      if (["units", "up", "turn"].includes(k)) {
        registered = undefined;
        landmarks = undefined;
      }
      tool = "";
      pairs = [];
      const count = steps.length;
      restart();
      note(count ? "Alignment changed. The previous steps were cleared." : "Alignment updated.");
    };
  changes["kind"] = () => {
    references.head = head();
    tool = "";
    pairs = [];
    landmarks = undefined;
    if (mask) clearMask(mask);
    values["region"] = values["frame"] = head() ? "head" : "whole";
    restart();
    view().frame(regionOf(values["frame"]), 0);
  };
  on("run", () =>
    run(() => {
      if (!tree) return;
      const region = regionOf(values["region"]);
      const result = fitSurface(body(), working, tree.mesh, region, {
        measurements: values["measure"],
        contours: !hidden.has("contour-field") && values["contour"],
        keepEyes: head() && values["eyes"],
        headOnly: head(),
        held,
      });
      step(
        result.adult,
        region +
          " fit · " +
          result.fitted +
          " of " +
          result.candidates +
          " eligible anchors · " +
          (result.metrics?.heldAnchors ?? 0) +
          " held" +
          (result.metrics
            ? " · " +
              score(result.metrics.before.meanMm) +
              " → " +
              score(result.metrics.after.meanMm) +
              " mm mean · " +
              score(result.metrics.after.p95Mm) +
              " mm at 95%"
            : "") +
          (result.metrics?.refinedFacialContours ? " · facial contours refined" : "") +
          (result.problem ? " · " + result.problem : "") +
          (result.measure
            ? " · measurements " +
              score(result.measure.before.meanMm) +
              " → " +
              score(result.measure.after.meanMm) +
              " mm mean"
            : " · surface only") +
          (head() && values["eyes"] ? " · eye openings kept" : "") +
          (result.preserved
            ? " · head kept: moved " +
              score(result.preserved.carried) +
              " → " +
              score(result.preserved.kept) +
              " mm, " +
              result.preserved.limited +
              " at layer limit, " +
              result.preserved.folds +
              " folds"
            : ""),
      );
    }),
  );
  on("view-score", () => {
    try {
      const s = view().score();
      const fmt = (v: typeof s.original) =>
        v.sharedPixels
          ? (100 * (v.overlap ?? 0)).toFixed(1) +
            "% outline overlap · " +
            score(v.meanMm ?? 0) +
            " mm mean and " +
            score(v.p95Mm ?? 0) +
            " mm P95 depth" +
            (v.contours
              ? " · normals " +
                score(v.contours.normalMeanDeg) +
                "° · relief " +
                score(v.contours.reliefErrorP95Mm) +
                " mm"
              : "")
          : "No shared surface pixels";
      text["view-reading"] =
        "Original " +
        fmt(s.original) +
        ". Current " +
        fmt(s.fitted) +
        ". " +
        s.width +
        " × " +
        s.height +
        " pixels.";
    } catch (e) {
      note(failure(e));
    }
  });
  on("undo", () => {
    const prior = steps.pop();
    if (prior) {
      working = prior.adult;
      feature = undefined;
      text["feature-reading"] = text["prop-reading"] = "";
      draw(true);
      refreshProportions(true);
      note("Last fit step undone.");
    }
  });
  on("reset", () => {
    tool = "";
    restart();
    note("Back to the aligned starting shape.");
  });
  function apply(commit: DocumentCommit, close: () => void) {
    return run(async () => {
      if (!opening || !steps.length) return;
      const { params, doc, base } = opening,
        human = { ...params.human };
      for (const [axis, value] of Object.entries(working.human)) {
        if (!isHumanAxis(axis)) continue;
        const [lo, hi, base] = humanRange(axis),
          old = original.human[axis] ?? base;
        if (value !== old)
          human[axis] = Math.min(hi, Math.max(lo, (human[axis] ?? base) + value - old));
      }
      const ops: Record<string, unknown>[] = [];
      if (!jsonEqual(params.human, human))
        ops.push({ op: "generation.steer", params: { ...params, human } });
      for (const [family, value] of [
        [humanCorrections, working.corrections],
        [humanFineHead, working.fineHead],
      ] as const)
        if (!jsonEqual(doc.features[family.id] ?? null, value ?? null))
          ops.push({ op: "feature.set", feature: family.id, value: value ?? null });
      const rig = referenceModels.find((r) => r.id === source?.id);
      if (rig) {
        const rigs = humanReferenceRigs.read(doc.features)?.rigs ?? [];
        if (!rigs.some((id) => id === rig.id))
          ops.push({
            op: "feature.set",
            feature: humanReferenceRigs.id,
            value: { rigs: [...rigs, rig.id] },
          });
      }
      if (!ops.length) {
        note("The character already has this fit.");
        return;
      }
      const summary = "Fit adult to " + (source?.name ?? "reference");
      if (await commit({ type: "edit", summary, ops }, summary, base)) close();
    });
  }
  for (const k of ["landmarks", "feature", "prop", "mask"]) on(k, () => chooseTool(k));
  for (const k of ["feature-reach", "mask-size"] as const) changes[k] = sync;
  changes["mask-kind"] = sync;
  on("mask-undo", () => {
    if (mask) {
      undoMask(mask);
      restart();
      note("Last hide undone.");
    }
  });
  on("mask-clear", () => {
    if (mask) {
      clearMask(mask);
      restart();
      note("All reference surfaces shown.");
    }
  });
  function loadNeutral(file: File) {
    return run(async (current) => {
      const loaded = await loadFile(file);
      if (!current()) return;
      neutral = loaded;
      references.neutral = loaded;
      registered = undefined;
      note("Neutral loaded. Transfer a member of the same family.");
    });
  }
  for (const k of ["family-measure", "family-detail"] as const) changes[k] = sync;
  on("family-run", () =>
    run(async (current) => {
      if (!source || !neutral) return;
      const options = settings(),
        key = JSON.stringify([options.units, options.up, options.turn]);
      if (!registered || key !== registrationKey) {
        note("Fitting and registering the family's neutral…");
        await waitPaint();
        if (!current()) return;
        registered = registerNeutral(body(), neutral, { ...options, nudge: [0, 0, 0] });
        registrationKey = key;
      }
      note("Transferring the head…");
      await waitPaint();
      if (!current()) return;
      const r = transferHead(
        body(),
        registered,
        source,
        working,
        values["family-measure"],
        values["family-detail"],
      );
      step(
        r.adult,
        "Head from the family · " +
          r.registered +
          " matched points · " +
          r.measurementKeys.length +
          " head measurements · " +
          score(r.before.mean) +
          " → " +
          score(r.after.mean) +
          " mm mean · " +
          score(r.after.p95) +
          " mm at 95% · " +
          (r.adult.fineHead?.vertices.length ?? 0) +
          " fine vertices" +
          (r.adult.fineHead
            ? ", " + score(r.fineMean) + " mm mean, " + score(r.fineMax) + " mm longest"
            : "") +
          (r.limited
            ? " · " +
              r.limited +
              " reached the layer limit; fit the whole body first to carry larger differences"
            : "") +
          " · outside head moved " +
          score(r.outsideMm) +
          " mm · touching skin " +
          score(r.contactAfter) +
          " mm apart (" +
          score(r.contactBefore) +
          " before) · " +
          r.folds +
          " triangles turned over",
      );
    }),
  );
  on("family-clear", () => {
    const next = { ...working };
    delete next.fineHead;
    step(next, "Fine head layer removed");
  });
  changes["eyes"] = () => {
    refreshProportions(true);
    drawMarkers();
  };
  changes["prop-pick"] = () => {
    pending = undefined;
    refreshProportions();
    drawMarkers();
  };
  function refreshProportions(recommend = false) {
    if (tool !== "prop") return;
    const spec = required(proportions.find((p) => p.id === values["prop-pick"]));
    text["prop-hint"] =
      (marked.has(spec.id) && !pending ? "Mark again to replace. " : "") +
      "Mark " +
      spec.ends[pending ? 1 : 0] +
      " on the reference." +
      (spec.kind === "height" ? " This reading is set by hand." : "");
    const current = proportionReadings(body(), working);
    const targetIds = [...marked.keys()].filter(
      (key) => proportions.find((p) => p.id === key)?.kind !== "height",
    );
    if (recommend) {
      choices = proportionChoices(
        body(),
        working,
        targetIds,
        hiddenTree ? (p) => held(p, tree?.nearest(p)?.signed ?? 0) : undefined,
        head() && values["eyes"],
      );
      kept = new Set(choices.filter((c) => !(manual.get(c.key) ?? c.suggested)).map((c) => c.key));
    }
    show("prop-list", marked.size > 0);
    show("prop-choice", targetIds.length > 0);
    propRows = [...marked].map(([key, pair]) => {
      const wanted = readProportion(key, ...pair),
        mine = current.get(key) ?? 0;
      return {
        id: key,
        selected: spec.id === key,
        cells: [
          required(proportions.find((p) => p.id === key)).name +
            (targetIds.includes(key) ? "" : " (reading)"),
          score(wanted),
          score(mine),
          score(mine - wanted),
        ],
      };
    });
    enabled(
      "prop-fit",
      choices.some((c) => c.free && !kept.has(c.key)),
    );
    text["prop-kept"] = kept.size + " controls kept.";
    changed();
  }

  function removeMark(key: string) {
    marked.delete(key);
    refreshProportions(true);
    drawMarkers();
  }

  function toggleProportion(key: string, checked: boolean) {
    manual.set(key, checked);
    if (checked) kept.delete(key);
    else kept.add(key);
    refreshProportions();
  }
  on("prop-fit", () =>
    run(() => {
      const targets = new Map(
        [...marked]
          .filter(([k]) => proportions.find((p) => p.id === k)?.kind !== "height")
          .map(([key, pair]) => [key, readProportion(key, ...pair)]),
      );
      const axes = choices.filter((c) => c.free && !kept.has(c.key)).map((c) => c.key);
      const fit = fitMarkedProportions(
        body(),
        working,
        targets,
        axes,
        hiddenTree ? (p) => held(p, tree?.nearest(p)?.distance ?? 0) : undefined,
        head() && values["eyes"],
      );
      if (!fit.changed) {
        note("The chosen controls cannot bring the marks closer.");
        return;
      }
      const readings = fit.proportions.map(
        (p) =>
          p.name +
          " " +
          score(p.beforeMm) +
          " → " +
          score(p.afterMm) +
          " mm (reference " +
          score(p.referenceMm) +
          ")",
      );
      const controls = fit.controls.map(
        (c) => c.key + " " + c.from + " → " + c.to + (c.atLimit ? " at limit" : ""),
      );
      const others = fit.others
        .filter((o) => Math.abs(o.afterMm - o.beforeMm) >= 0.3)
        .map((o) => o.name + " " + score(o.afterMm - o.beforeMm) + " mm");
      const label =
        readings.join(", ") +
        " · " +
        controls.join(", ") +
        " · skin moved " +
        score(fit.skinMovedMm) +
        " mm" +
        (others.length ? " · other changes: " + others.join(", ") : "");
      text["prop-reading"] = label;
      step(fit.form, label);
    }),
  );
  let down: Vector3 | undefined;
  function startMark(e: PointerEvent) {
    down = e.button === 0 && trusted(e) ? new Vector3(e.clientX, e.clientY, 0) : undefined;
  }
  function endMark(e: PointerEvent) {
    if (!trusted(e)) return;
    if (
      !tool ||
      busy ||
      !placed ||
      !down ||
      down.distanceTo(new Vector3(e.clientX, e.clientY, 0)) > 5
    )
      return;
    markAt(e.clientX, e.clientY);
  }
  function markAt(clientX: number, clientY: number) {
    if (!tool || busy || !placed) return;
    try {
      const hit = view().pick({ clientX, clientY }, tool);
      if (!hit) {
        note("Click directly on the surface.");
        return;
      }
      if (tool === "landmarks") {
        if (hit.side !== (pairs.length % 2 ? "human" : "reference")) {
          note("Alternate between the reference and your head.");
          return;
        }
        const p = hit.point.clone().sub(new Vector3(...(settings().nudge ?? [0, 0, 0])));
        if (hit.side === "reference" && landmarks)
          p.applyMatrix4(landmarks.transform.clone().invert());
        pairs.push(p);
        if (pairs.length === 6) {
          const marks = pairs;
          pairs = [];
          tool = "";
          landmarks = fitLandmarks(
            [
              required(marks[0]).toArray(),
              required(marks[2]).toArray(),
              required(marks[4]).toArray(),
            ],
            [
              required(marks[1]).toArray(),
              required(marks[3]).toArray(),
              required(marks[5]).toArray(),
            ],
          );
          values["original"] = false;
          restart();
          note("Head aligned. RMS " + score(landmarks.rmsMm) + " mm.");
          return;
        }
      } else if (tool === "mask" && mask && hit.side === "reference") {
        const kind = values["mask-kind"];
        if (kind === "patch")
          hidePatch(
            mask,
            placed.positions,
            placed.indices,
            hit.point.toArray(),
            values["mask-size"] / 1000,
          );
        else
          hideBeyond(
            mask,
            placed.positions,
            placed.indices,
            hit.point.toArray(),
            view()
              .cameraUp()
              .multiplyScalar(kind === "above" ? 1 : -1)
              .toArray(),
          );
        restart();
        note("Hidden triangles excluded from the fit and distances.");
        return;
      } else if (tool === "feature") {
        if (!feature && hit.side === "reference") {
          feature = hit.point;
          note("Click the same feature on your skin.");
        } else if (feature && hit.side === "human" && hit.latest && hit.quad !== undefined) {
          const target = feature;
          const r = matchReferenceFeature(
            body(),
            working,
            hit.face,
            hit.point,
            target,
            values["feature-reach"] / 100,
            values["feature-mirror"],
          );
          feature = undefined;
          const label =
            "Matched a feature · asked " +
            score(r.requestedMm) +
            " mm, moved " +
            score(r.achievedMm) +
            " mm at the clicked skin, " +
            score(r.leftMm) +
            " mm apart now" +
            (r.limited ? " · limited to " + score(r.limitMm) + " mm" : "");
          text["feature-reading"] = label;
          if (r.adult !== working) step(r.adult, label);
          else note(label);
          return;
        } else note("Pick the reference first, then your skin.");
      } else if (tool === "prop") {
        if (hit.side !== "reference") {
          note("Mark both ends on the reference.");
          return;
        }
        if (hit.corners && hit.shares)
          surfaceMarks.set(hit.point, { corners: hit.corners, shares: hit.shares });
        if (!pending) pending = hit.point;
        else {
          if (Math.hypot(hit.point.x - pending.x, hit.point.y - pending.y) < 0.001) {
            pending = undefined;
            note("Mark two distinct ends.");
          } else {
            marked.set(values["prop-pick"], [pending, hit.point]);
            pending = undefined;
            refreshProportions(true);
          }
        }
        refreshProportions();
      }
      sync();
      drawMarkers();
    } catch (error) {
      note(failure(error));
      sync();
    }
  }
  canvas.addEventListener("pointerdown", startMark);
  canvas.addEventListener("pointerup", endMark);

  function update<K extends Field>(key: K, value: Values[K]) {
    values[key] = value;
    try {
      const pending = changes[key]?.();
      changed();
      return pending;
    } catch (error) {
      note(failure(error));
      return undefined;
    }
  }

  return {
    snapshot,
    restore,
    rebase,
    read: () => ({
      revision: opening?.base.revision,
      values,
      mode,
      tool,
      busy,
      text,
      labels,
      distanceRows,
      propRows,
      viewLabels,
      steps: steps.map((step) => step.label),
      warnings: warningText,
      shown: (key: string) => !hidden.has(key),
      disabled: (key: string) => busy || disabled.has(key),
      unavailable,
      modelItems: [
        { value: "", label: installed.length ? "Choose a reference…" : "No file chosen" },
        ...referenceModels
          .filter((item) => installed.includes(item.id))
          .map(({ id, label }) => ({ value: id, label })),
        ...(source && !source.id ? [{ value: "local", label: "Your file · " + source.name }] : []),
      ],
      proportionItems: proportions.map((item) => ({
        value: item.id,
        label: item.name + (marked.has(item.id) ? " ✓" : ""),
      })),
      proportionControls: choices.map((choice) => ({
        ...choice,
        checked: choice.free && !kept.has(choice.key),
      })),
    }),
    update,
    compare,
    look: (angle: number) => view().look(angle),
    act: (key: string) => actions[key]?.(),
    apply,
    load: (file: File) => chooseSource(() => loadFile(file)),
    loadNeutral,
    placeMark(u: number, v: number) {
      const box = canvas.getBoundingClientRect();
      markAt(box.left + u * box.width, box.top + v * box.height);
    },
    removeMark,
    toggleProportion,
    dispose() {
      token++;
      active = false;
      canvas.removeEventListener("pointerdown", startMark);
      canvas.removeEventListener("pointerup", endMark);
      viewport?.dispose();
    },
    async open(next: FittingOpening) {
      const request = ++token;
      const changedForm =
        opening?.base.documentId !== next.base.documentId ||
        opening?.base.revision !== next.base.revision;
      opening = next;
      const { doc } = next;
      original = startingShape(next);
      tool = "";
      pairs = [];
      if (changedForm) landmarks = undefined;
      values["original"] = false;
      installed = await api.referenceModels();
      if (request !== token) return;
      values["source"] = source?.id ?? (source ? "local" : "");
      if (source?.credit) text["licence"] = source.credit;
      restart();
      if (source && !mask) mask = createMask(source.indices.length / 3);
      view().frame(regionOf(values["frame"]), 0.35);
      note("Choose a reference or compare and fit a region.");
      const linked = [...(humanReferenceRigs.read(doc.features)?.rigs ?? [])]
        .reverse()
        .find((k) => installed.includes(k));
      if ((changedForm || !source) && linked && source?.id !== linked) {
        values["kind"] = "body";
        references.head = false;
        values["frame"] = values["region"] = "whole";
        for (const k of ["units", "up", "turn"] as const) values[k] = "auto";
        for (const k of ["nudge-x", "nudge-y", "nudge-z"] as const) values[k] = 0;
        await example(linked);
      }
    },
  };
}
