import type { createAgent } from "@ui-sdk/react/agent";
import type { WindowState } from "./window-state.js";

type Agent = ReturnType<typeof createAgent>;
export type AgentStep = Parameters<Agent["act"]>[0]["steps"][number];
export type AgentStepResult = Awaited<ReturnType<Agent["act"]>>;
export type AgentSnapshotEntry = ReturnType<Agent["snapshot"]>[number];

const actionSynonyms: Readonly<Record<string, readonly string[]>> = {
  open: ["setOpen"],
  close: ["setOpen"],
  show: ["setOpen"],
  hide: ["setOpen"],
  toggle: ["setOpen", "setChecked", "setPressed"],
  select: ["setValue"],
};

export function foldLabel(text: string): string {
  return text
    .replace(/[ßẞ]/g, "ss")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

function decimalsOf(value: number): number {
  if (!Number.isFinite(value) || Number.isInteger(value)) return 0;
  const [mantissa = "", exponent] = String(value).toLowerCase().split("e");
  const decimals = (mantissa.split(".")[1] ?? "").length;
  return Math.max(0, decimals - Number(exponent ?? 0));
}

function roundTo(value: number, decimals: number): number {
  return Number(value.toFixed(Math.min(decimals, 100)));
}

function stepCount(distance: number, step: number): number {
  return Number((distance / step).toPrecision(15));
}

export function snapToStep(value: number, min: number, max: number, step: number): number {
  if (!(step > 0)) return Math.min(Math.max(value, min), max);
  const base = Number.isFinite(min) ? min : 0;
  const precision = Math.max(decimalsOf(step), decimalsOf(base));
  const maxGrid = Number.isFinite(max)
    ? roundTo(base + Math.floor(stepCount(max - base, step)) * step, precision)
    : max;
  const onGrid = roundTo(base + Math.round(stepCount(value - base, step)) * step, precision);
  return roundTo(Math.min(Math.max(onGrid, min), maxGrid), precision);
}

export function parseNumericArg(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

function supportsAction(entry: AgentSnapshotEntry, action: string): boolean {
  if (action === "expect") return true;
  const normalized = action === "click" ? "press" : action;
  if (entry.actions.includes(normalized)) return true;
  return actionSynonyms[normalized]?.some((alias) => entry.actions.includes(alias)) ?? false;
}

export function matchVisibleEntry(
  ref: string,
  action: string,
  entries: readonly AgentSnapshotEntry[],
): AgentSnapshotEntry | undefined {
  const byRef = entries.find((entry) => entry.ref === ref);
  if (byRef) return byRef;
  if (ref.includes(">")) return undefined;
  const needle = foldLabel(ref);
  if (!needle) return undefined;
  const exact = entries.filter(
    (entry) => entry.label !== undefined && foldLabel(entry.label) === needle,
  );
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) {
    const able = exact.filter((entry) => supportsAction(entry, action));
    if (able.length === 1) return able[0];
  }
  return undefined;
}

export function prepareStep(
  step: AgentStep,
  entries: readonly AgentSnapshotEntry[],
): { step: AgentStep; snapped?: { requested: number; value: number } } {
  const matched = matchVisibleEntry(step.ref, step.action, entries);
  let resolved = matched && matched.ref !== step.ref ? { ...step, ref: matched.ref } : step;
  if (!matched || step.action !== "setValue" || !step.args?.length) return { step: resolved };
  const stepSize =
    typeof matched["step"] === "number" && Number.isFinite(matched["step"]) && matched["step"] > 0
      ? matched["step"]
      : undefined;
  const asked = parseNumericArg(step.args[0]);
  if (stepSize === undefined || asked === undefined) return { step: resolved };
  const min =
    typeof matched["min"] === "number" && Number.isFinite(matched["min"])
      ? matched["min"]
      : -Infinity;
  const max =
    typeof matched["max"] === "number" && Number.isFinite(matched["max"])
      ? matched["max"]
      : Infinity;
  if (asked < min || asked > max) return { step: resolved };
  const target = snapToStep(asked, min, max, stepSize);
  if (Math.abs(target - asked) <= 1e-9 * Math.max(1, Math.abs(asked))) return { step: resolved };
  resolved = { ...resolved, args: [target, ...step.args.slice(1)] };
  return { step: resolved, snapped: { requested: asked, value: target } };
}

export function recoverSnappedStep(
  step: AgentStep,
  result: AgentStepResult,
  entries: readonly AgentSnapshotEntry[],
): { result: AgentStepResult; unchanged: boolean } | undefined {
  const errorMessage = result.error?.message;
  if (result.ok || step.action !== "setValue" || !errorMessage?.includes("it moves in steps of"))
    return undefined;
  const asked = parseNumericArg(step.args?.[0]);
  if (asked === undefined) return undefined;
  const refMatch = /\(([^()]+)\)\s+(?:took|didn't take)/.exec(errorMessage);
  const targetRef = refMatch?.[1];
  const fallbackName = step.ref.split(">").at(-1)?.trim() ?? step.ref;
  const entry =
    (targetRef ? entries.find((item) => item.ref === targetRef) : undefined) ??
    matchVisibleEntry(fallbackName, step.action, entries);
  if (!entry) return undefined;
  const stepSize =
    typeof entry["step"] === "number" && Number.isFinite(entry["step"]) && entry["step"] > 0
      ? entry["step"]
      : undefined;
  const current =
    typeof entry["value"] === "number" && Number.isFinite(entry["value"])
      ? entry["value"]
      : undefined;
  if (stepSize === undefined || current === undefined) return undefined;
  const min =
    typeof entry["min"] === "number" && Number.isFinite(entry["min"]) ? entry["min"] : -Infinity;
  const max =
    typeof entry["max"] === "number" && Number.isFinite(entry["max"]) ? entry["max"] : Infinity;
  if (asked < min || asked > max) return undefined;
  const expected = snapToStep(asked, min, max, stepSize);
  if (Math.abs(current - expected) > 1e-9 * Math.max(1, Math.abs(current))) return undefined;
  return {
    unchanged: errorMessage.includes("didn't take"),
    result: {
      ok: true,
      steps: [{ step: 0, ref: entry.ref, result: { requested: asked, value: current } }],
      values: result.values,
      appeared: result.appeared,
    },
  };
}

export function compactValues(
  steps: readonly AgentStepResult[],
  liveEntries: readonly AgentSnapshotEntry[],
): Record<string, unknown> {
  const liveRefs = new Set(liveEntries.map((entry) => entry.ref));
  const out: Record<string, unknown> = {};
  for (const step of steps) {
    for (const [key, value] of Object.entries(step.values)) {
      if (key === "more") continue;
      const ref = key.split(" ")[0];
      if (ref && liveRefs.has(ref)) out[key] = value;
    }
  }
  return out;
}

export function compactAppeared(
  steps: readonly AgentStepResult[],
  liveEntries: readonly AgentSnapshotEntry[],
): AgentSnapshotEntry[] {
  const liveRefs = new Set(liveEntries.map((entry) => entry.ref));
  const byRef = new Map<string, AgentSnapshotEntry>();
  for (const step of steps) {
    for (const entry of step.appeared) {
      if (liveRefs.has(entry.ref)) byRef.set(entry.ref, entry);
    }
  }
  return [...byRef.values()];
}

export function captureUiPosition(state: WindowState) {
  return {
    stage: state.stage,
    tab: state.tab,
    inspectorSection: state.inspectorSection,
    inspectorFold: state.inspectorFold,
    outlinerOpen: state.outlinerOpen,
    checkFileOpen: state.checkFileOpen,
  };
}
