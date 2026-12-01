import {
  createRegistry,
  decodeWith,
  DocumentId,
  emptyState,
  isUndone as realIsUndone,
  memoryEnvironment,
  reduce,
  type CommandEnvelopeInput,
  type DocumentState,
  type Environment,
  type Outcome,
  type Step,
} from "@irudd/document";
import {
  allowed,
  checkState,
  fields,
  initialWorld,
  isUndone,
  prng,
  step as modelStep,
  universe,
  worldKey,
  type Bounds,
  type Field,
  type ModelEnvelope,
  type ModelOutcome,
  type ProjectName,
  type ProjectState,
  type WorldState,
} from "./model.js";

export type Reduce = (state: DocumentState, input: unknown, env: Environment) => Step;

export const environment: Environment = memoryEnvironment(createRegistry());

const documentIds: Readonly<Record<ProjectName, string>> = {
  A: "doc-protocol-a",
  B: "doc-protocol-b",
};
const partFor: Readonly<Record<Field, string>> = { x: "p-x", y: "p-y" };
const actors = {
  human: { kind: "human", id: "person" },
  agent: { kind: "agent", id: "assistant" },
} as const;
const setupRequests = new Set(["setup-create"]);

const label = (value: number): string => `value ${value}`;
const requestId = (req: string): string => `${req}-request`;

function part(id: string, parent: string | null, y: number): Record<string, unknown> {
  return {
    id,
    label: label(0),
    parent,
    shape: "box",
    position: [0, y, 0],
    rotation: [0, 0, 0, 1],
    size: [0.2, 0.2, 0.2],
    color: "#808080",
    sculpt: [],
    features: {},
  };
}

function envelope(
  project: ProjectName,
  actor: keyof typeof actors,
  requestId: string,
  expectedRevision: number,
  command: CommandEnvelopeInput["command"],
): CommandEnvelopeInput {
  return {
    format: "irudd.command",
    version: 1,
    requestId,
    documentId: documentIds[project],
    actor: actors[actor],
    expectedRevision,
    command,
  };
}

function renameOps(field: Field, value: number) {
  return [{ op: "part.rename" as const, part: partFor[field], label: label(value) }];
}

export function toRealCommand(c: ModelEnvelope["command"]): CommandEnvelopeInput["command"] {
  switch (c.type) {
    case "edit":
      return { type: "edit", ops: renameOps(c.field, c.value) };
    case "undo":
      return { type: "undo", target: c.target };
  }
}

export function toReal(e: ModelEnvelope): CommandEnvelopeInput {
  return envelope(e.doc, e.actor, requestId(e.req), e.expected, toRealCommand(e.command));
}

export type RealWorld = Readonly<Record<ProjectName, DocumentState>>;

export function initialRealWorld(): RealWorld {
  const create = (project: ProjectName): DocumentState => {
    const id = documentIds[project];
    const decoded = decodeWith(DocumentId, id);
    if (!decoded.ok) throw new Error(`Bad document ID ${id}`);
    let s = emptyState(decoded.value);
    const setup = [
      envelope(project, "human", "setup-create", 0, {
        type: "document.create",
        document: {
          format: "irudd.character",
          version: 1,
          id,
          label: `Protocol ${project}`,
          requires: [{ feature: "core.parts", version: 1 }],
          catalog: [],
          assets: [],
          parts: [part("p-x", null, 0), part("p-y", "p-x", 0.3)],
          poses: [],
          features: {},
          extensions: {},
        },
      }),
    ];
    for (const e of setup) {
      const next = reduce(s, e, environment);
      if (next.outcome.kind !== "committed")
        throw new Error(`Setup failed: ${JSON.stringify(next.outcome)}`);
      s = next.state;
    }
    return s;
  };
  return { A: create("A"), B: create("B") };
}

export function abstractOutcome(outcome: Outcome): ModelOutcome {
  if (outcome.kind === "rejected")
    return { kind: "rejected", code: outcome.diagnostics[0]?.code ?? "(no diagnostic)" };
  return { kind: outcome.kind, revision: outcome.receipt.revision };
}

export const outcomeLabel = (o: ModelOutcome): string =>
  o.kind === "rejected" ? `rejected:${o.code}` : o.kind;

const valueOf = (text: unknown): number | undefined => {
  const match = typeof text === "string" ? /^value (\d+)$/.exec(text) : null;
  return match ? Number(match[1]) : undefined;
};

function fieldValue(state: DocumentState, field: Field): number | undefined {
  return valueOf(state.document?.parts.find((p) => p.id === partFor[field])?.label);
}

export function abstractReal(state: DocumentState): string {
  const doc = Object.fromEntries(fields.map((f) => [f, fieldValue(state, f)]));
  const history = state.history.map((r) => [
    r.revision,
    r.kind,
    r.revision === 1 ? "init" : r.actor.kind,
    r.revision === 1 ? "init" : r.author.kind,
    r.revision === 1 ? "init" : r.requestId,
    r.undoes ?? null,
    realIsUndone(state, r.revision),
  ]);
  const receipts = [...state.receipts.values()]
    .filter((r) => !setupRequests.has(r.requestId))
    .map((r) => [r.requestId, r.revision])
    .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1));
  return JSON.stringify([state.head, doc, history, receipts]);
}

export function abstractModel(p: ProjectState): string {
  const history = p.history.map((r) => [
    r.n,
    r.kind,
    r.actor,
    r.author,
    r.kind === "create" ? "init" : requestId(r.req),
    r.undoes ?? null,
    isUndone(p.history, r.n),
  ]);
  const receipts = [...p.receipts]
    .map(([req, r]) => [requestId(req), r.revision])
    .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1));
  return JSON.stringify([p.head, p.doc, history, receipts]);
}

export interface Mismatch {
  readonly trace: ReadonlyArray<ModelEnvelope>;
  readonly expected: string;
  readonly actual: string;
}

export interface DifferentialResult {
  readonly name: string;
  readonly cases: number;
  readonly steps: number;
  readonly outcomes: Readonly<Record<string, number>>;
  readonly mismatch?: Mismatch;
}

const sameOutcome = (a: ModelOutcome, b: ModelOutcome): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

function compareStep(
  model: WorldState,
  real: RealWorld,
  e: ModelEnvelope,
  impl: Reduce,
  outcomes: Record<string, number>,
): { model: WorldState; real: RealWorld; outcome: ModelOutcome; problem?: [string, string] } {
  const m = modelStep(model, e);
  const r = impl(real[e.to], toReal(e), environment);
  const nextReal: RealWorld = { ...real, [e.to]: r.state };
  const actual = abstractOutcome(r.outcome);
  const key = outcomeLabel(actual);
  outcomes[key] = (outcomes[key] ?? 0) + 1;
  if (!sameOutcome(m.outcome, actual))
    return {
      model: m.world,
      real: nextReal,
      outcome: m.outcome,
      problem: [JSON.stringify(m.outcome), JSON.stringify(actual)],
    };
  if (m.outcome.kind !== "committed" && r.state !== real[e.to])
    return {
      model: m.world,
      real: nextReal,
      outcome: m.outcome,
      problem: ["rejected request returns the same state", "a new state object"],
    };
  for (const project of ["A", "B"] as const) {
    const expected = abstractModel(m.world[project]);
    const got = abstractReal(nextReal[project]);
    if (expected !== got)
      return { model: m.world, real: nextReal, outcome: m.outcome, problem: [expected, got] };
  }
  return { model: m.world, real: nextReal, outcome: m.outcome };
}

export function exhaustive(b: Bounds, impl: Reduce = reduce): DifferentialResult {
  const envelopes = universe(b);
  type Node = { model: WorldState; real: RealWorld; trace: ReadonlyArray<ModelEnvelope> };
  const start = initialWorld();
  const seen = new Set<string>([worldKey(start)]);
  const outcomes: Record<string, number> = {};
  let frontier: Node[] = [{ model: start, real: initialRealWorld(), trace: [] }];
  let steps = 0;
  while (frontier.length > 0) {
    const next: Node[] = [];
    for (const node of frontier)
      for (const e of envelopes) {
        if (!allowed(b, node.model, e)) continue;
        const peek = modelStep(node.model, e);
        if (peek.outcome.kind === "committed" && peek.outcome.revision > b.maxRevision) continue;
        steps++;
        const s = compareStep(node.model, node.real, e, impl, outcomes);
        const trace = [...node.trace, e];
        if (s.problem)
          return {
            name: b.name,
            cases: seen.size,
            steps,
            outcomes,
            mismatch: { trace, expected: s.problem[0], actual: s.problem[1] },
          };
        if (s.outcome.kind !== "committed") continue;
        const key = worldKey(s.model);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ model: s.model, real: s.real, trace });
      }
    frontier = next;
  }
  return { name: b.name, cases: seen.size, steps, outcomes };
}

export function randomTraces(
  b: Bounds,
  seed: number,
  traces: number,
  length: number,
  impl: Reduce = reduce,
): DifferentialResult {
  const random = prng(seed);
  const envelopes = universe(b);
  const outcomes: Record<string, number> = {};
  let steps = 0;
  for (let t = 0; t < traces; t++) {
    let model = initialWorld();
    let real = initialRealWorld();
    const trace: ModelEnvelope[] = [];
    for (let i = 0; i < length; i++) {
      const roll = random();
      const fresh = envelopes.filter(
        (e) =>
          e.doc === e.to && e.expected === model[e.to].head && !model[e.to].receipts.has(e.req),
      );
      const pool =
        roll < 0.25 && trace.length > 0
          ? trace
          : roll < 0.75 && fresh.length > 0
            ? fresh
            : envelopes;
      const pick = pool[Math.floor(random() * pool.length)];
      if (!pick) continue;
      trace.push(pick);
      steps++;
      const s = compareStep(model, real, pick, impl, outcomes);
      if (s.problem)
        return {
          name: `${b.name} seed ${seed}`,
          cases: t + 1,
          steps,
          outcomes,
          mismatch: { trace, expected: s.problem[0], actual: s.problem[1] },
        };
      model = s.model;
      real = s.real;
    }
  }
  return { name: `${b.name} seed ${seed}`, cases: traces, steps, outcomes };
}

export function missingOutcomes(
  required: Readonly<Record<string, number>>,
  ...seen: ReadonlyArray<Readonly<Record<string, number>>>
): string[] {
  return Object.keys(required)
    .filter((k) => !seen.some((s) => (s[k] ?? 0) > 0))
    .sort();
}

export interface NamedTrace {
  readonly name: string;
  readonly steps: ReadonlyArray<readonly [ModelEnvelope, string]>;
}

const on = (
  actor: ModelEnvelope["actor"],
  req: string,
  expected: number,
  command: ModelEnvelope["command"],
): ModelEnvelope => ({ to: "A", doc: "A", actor, req, expected, command });

export const namedTraces: ReadonlyArray<NamedTrace> = [
  {
    name: "branched undo and undo of undo",
    steps: [
      [on("human", "u1", 1, { type: "edit", field: "x", value: 1 }), "committed 2"],
      [on("human", "u2", 2, { type: "undo", target: 2 }), "committed 3"],
      [on("human", "u3", 3, { type: "undo", target: 3 }), "committed 4"],
      [on("human", "u4", 4, { type: "undo", target: 2 }), "committed 5"],
      [on("human", "u5", 5, { type: "edit", field: "x", value: 1 }), "committed 6"],
      [on("human", "u6", 6, { type: "undo", target: 4 }), "rejected:already-undone"],
      [on("human", "u6", 6, { type: "undo", target: 5 }), "rejected:conflict"],
      [on("human", "u6", 6, { type: "undo", target: 6 }), "committed 7"],
      [on("human", "u7", 7, { type: "undo", target: 5 }), "committed 8"],
      [on("human", "u8", 8, { type: "undo", target: 4 }), "committed 9"],
      [on("human", "u9", 9, { type: "undo", target: 8 }), "rejected:already-undone"],
      [on("human", "u9", 9, { type: "undo", target: 9 }), "committed 10"],
      [on("human", "u10", 10, { type: "undo", target: 2 }), "committed 11"],
      [on("human", "u11", 11, { type: "undo", target: 10 }), "rejected:already-undone"],
      [on("human", "u11", 11, { type: "undo", target: 11 }), "committed 12"],
      [on("human", "u11", 11, { type: "undo", target: 11 }), "replayed 12"],
      [on("agent", "u11", 12, { type: "undo", target: 12 }), "rejected:request-reused"],
    ],
  },
  {
    name: "person and agent edit the same character",
    steps: [
      [on("agent", "a1", 1, { type: "edit", field: "x", value: 1 }), "committed 2"],
      [on("human", "a2", 1, { type: "edit", field: "y", value: 1 }), "rejected:stale-revision"],
      [on("human", "a2", 2, { type: "edit", field: "y", value: 1 }), "committed 3"],
      [on("agent", "a3", 3, { type: "undo", target: 3 }), "committed 4"],
      [on("human", "a4", 4, { type: "undo", target: 2 }), "committed 5"],
      [on("agent", "a4", 5, { type: "edit", field: "x", value: 2 }), "rejected:request-reused"],
      [on("agent", "a5", 5, { type: "edit", field: "x", value: 0 }), "rejected:no-change"],
      [on("agent", "a5", 5, { type: "undo", target: 4 }), "committed 6"],
    ],
  },
];

export function runNamedTrace(
  t: NamedTrace,
  impl: Reduce = reduce,
): { readonly problem?: string; readonly outcomes: Readonly<Record<string, number>> } {
  const outcomes: Record<string, number> = {};
  let model = initialWorld();
  let real = initialRealWorld();
  for (const [i, [e, want]] of t.steps.entries()) {
    const s = compareStep(model, real, e, impl, outcomes);
    const got =
      s.outcome.kind === "rejected"
        ? outcomeLabel(s.outcome)
        : `${s.outcome.kind} ${s.outcome.revision}`;
    if (got !== want)
      return { problem: `${t.name} step ${i + 1}: model gave ${got}, expected ${want}`, outcomes };
    if (s.problem)
      return {
        problem: `${t.name} step ${i + 1}: model ${s.problem[0]} but reducer ${s.problem[1]}`,
        outcomes,
      };
    const violation = checkState(s.model);
    if (violation) return { problem: `${t.name} step ${i + 1}: ${violation.message}`, outcomes };
    model = s.model;
    real = s.real;
  }
  return { outcomes };
}

export const forgetfulReduce: Reduce = (state, input, env) => {
  const step = reduce(state, input, env);
  if (step.outcome.kind !== "replayed" || typeof input !== "object" || input === null) return step;
  return reduce(state, { ...input, requestId: `retry-${step.outcome.receipt.requestId}` }, env);
};

export const staleReduce: Reduce = (state, input, env) => {
  if (typeof input !== "object" || input === null) return reduce(state, input, env);
  return reduce(state, { ...input, expectedRevision: state.head }, env);
};
