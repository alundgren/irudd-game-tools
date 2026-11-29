import type { OperationProgress } from "./action-feedback.js";
import type { Actor, CharacterDocument } from "@irudd/document";
import type { InspectView } from "@irudd/workshop/contract";
import type { SessionState, SessionView } from "@irudd/workshop/wire";
import type { LibraryEntry, LibraryFile, ProjectState, SteerNotice } from "../shared/api.js";
import type { ShapeMode } from "./shape-mode.js";
import type { Tool } from "./viewport.js";

export type Stage = NonNullable<SessionView["stage"]>;
export const stages = [
  "start",
  "draft",
  "refine",
  "test",
  "export",
] as const satisfies readonly Stage[];

export function isStage(value: unknown): value is Stage {
  return stages.some((stage) => stage === value);
}

export const stageTabs = {
  start: [],
  draft: ["body", "variation", "scale", "part"],
  refine: ["part", "surface", "face", "hair", "wear", "refs"],
  test: ["motion", "pose", "face", "review"],
  export: ["export"],
} as const satisfies Record<Stage, readonly string[]>;

export type InspectorTab = (typeof stageTabs)[Stage][number] | "all";

export function inspectorScope(tab: InspectorTab | undefined): "character" | "part" {
  return tab === "part" ? "part" : "character";
}

export type DraftChoice = { proposalId: string; version: number };

export interface CharacterLoadingState {
  label: string;
  verb: "Creating" | "Opening";
  step?: string;
  startedAt: number;
  shownAt?: number | null;
}

export interface WindowState {
  stage: Stage;
  tab: InspectorTab;
  documentId: string | undefined;
  document: CharacterDocument | undefined;
  characterLoading: CharacterLoadingState | null;
  characterEditPending: boolean;
  characterFilePending: boolean;
  inspect: InspectView | undefined;
  project: ProjectState["project"];
  recentProjects: ProjectState["recent"];
  characters: readonly { documentId: string; label?: string | null; revision: number }[];
  selection: string | null;
  selectionAuthor: Actor | null;
  tool: Tool;
  shapeMode: ShapeMode;
  checkFileOpen: boolean;
  unsavedCharacters: readonly string[];
  checkFileId: string | null;
  detailPlacement: boolean;
  historyFocus: { revision?: number; activity?: string } | null;
  comparingCurrent: boolean;
  draftComparison: readonly [Uint8Array, Uint8Array] | null;
  checkedFile: LibraryFile | null;
  exportOptions: {
    preset: import("@irudd/workshop/wire").ReviewPreset;
    includeMotion: boolean;
    allOutfits: boolean;
  };
  exporting: boolean;
  operations: readonly OperationProgress[];
  lastEdit: {
    documentId: string;
    revision: number;
    affectedParts: readonly string[];
  } | null;
  editComparison: boolean;
  savedExport: LibraryEntry | null;
  bodyPlanOpen: boolean;
  outlinerOpen: boolean;
  inspectorOpen: boolean;
  inspectorSection: { id: string; item?: string; focus?: boolean } | null;
  studyComparison: string | null;
  chatOpen: boolean;
  artworkOpen: boolean;
  artworkKind: import("@irudd/workshop/wire").ArtKind | "painted-part" | null;
  variationChat?: boolean;
  accessRequested?: boolean;
  session: SessionState | null;
  viewportPins: SessionView["pins"];
  viewportHighlight: SessionView["highlight"];
  draftGhost: DraftChoice | null;
  draftAcceptErrors: readonly (DraftChoice & { message: string })[];
  draftPreviewOwner: Actor | null;
  draftBuildOwner: Actor | null;
  draftComparisonOwner: Actor | null;
  waitingDraft: DraftChoice | null;
  agentCue: { actor: Actor; text: string; partId?: string } | null;
  steer: SteerNotice | null;
  artVersion: number;
  refinement: { id: string; version: number; offline: boolean } | null;
  refinementJob: { pending: boolean; error?: string } | null;
  proposalReviewOwner: Actor | null;
  agentStage: Stage | null;
  control: SessionView["control"];
  status: string;
  revisionStatus: string;
  banner: { kind: "info" | "error"; message: string; details: readonly string[] } | null;
}

export function createWindowStore() {
  let state: WindowState = {
    stage: "start",
    tab: "all",
    documentId: undefined,
    document: undefined,
    characterLoading: null,
    characterEditPending: false,
    characterFilePending: false,
    inspect: undefined,
    project: null,
    recentProjects: [],
    characters: [],
    selection: null,
    selectionAuthor: null,
    tool: "select",
    shapeMode: "Select",
    checkFileOpen: false,
    unsavedCharacters: [],
    checkFileId: null,
    detailPlacement: false,
    historyFocus: null,
    comparingCurrent: false,
    draftComparison: null,
    checkedFile: null,
    exportOptions: { preset: "full", includeMotion: true, allOutfits: false },
    exporting: false,
    operations: [],
    lastEdit: null,
    editComparison: false,
    savedExport: null,
    bodyPlanOpen: false,
    outlinerOpen: false,
    inspectorOpen: true,
    inspectorSection: null,
    studyComparison: null,
    chatOpen: false,
    artworkOpen: false,
    artworkKind: null,
    session: null,
    viewportPins: [],
    viewportHighlight: null,
    draftGhost: null,
    draftAcceptErrors: [],
    draftPreviewOwner: null,
    draftBuildOwner: null,
    draftComparisonOwner: null,
    waitingDraft: null,
    agentCue: null,
    steer: null,
    artVersion: 0,
    refinement: null,
    refinementJob: null,
    proposalReviewOwner: null,
    agentStage: null,
    control: "idle",
    revisionStatus: "",
    banner: null,
    status: "Starting workshop…",
  };
  const listeners = new Set<() => void>();

  function set(update: Partial<WindowState>) {
    const next = { ...state, ...update };
    if (Object.entries(update).every(([key, value]) => Object.is(Reflect.get(state, key), value)))
      return;
    if (next.documentId !== state.documentId || next.project !== state.project) {
      next.lastEdit = null;
      next.editComparison = false;
      next.draftAcceptErrors = [];
    }
    if (next.project !== state.project) {
      next.checkedFile = null;
      next.checkFileId = null;
      next.savedExport = null;
      next.checkFileOpen = false;
    }
    if (next.stage !== "export") next.checkFileOpen = false;
    if (!next.checkFileOpen) next.checkedFile = null;
    if (
      next.stage === "refine" &&
      next.selection !== state.selection &&
      update.outlinerOpen === undefined
    )
      next.outlinerOpen = !next.selection;
    if (next.documentId !== state.documentId) {
      next.studyComparison = null;
      next.draftComparison = null;
      next.refinement = null;
      next.refinementJob = null;
      next.exportOptions = { ...next.exportOptions, allOutfits: false };
      next.viewportPins = [];
      next.viewportHighlight = null;
      next.selectionAuthor = null;
      next.draftPreviewOwner = null;
      next.draftBuildOwner = null;
      next.draftComparisonOwner = null;
      next.waitingDraft = null;
      next.proposalReviewOwner = null;
      next.comparingCurrent = false;
    }
    if (next.session !== state.session && state.session && next.waitingDraft) {
      const owner = state.inspect?.proposals.find(
        ({ id }) => id === next.waitingDraft?.proposalId,
      )?.author;
      const present = (session: SessionState | null) =>
        session?.participants.some(
          ({ actor, status }) =>
            actor.kind === owner?.kind && actor.id === owner.id && status !== "offline",
        );
      if (present(state.session) && !present(next.session)) next.waitingDraft = null;
    }
    if (
      next.inspect !== state.inspect &&
      next.draftGhost &&
      !next.inspect?.proposals.some(
        ({ id, status }) => id === next.draftGhost?.proposalId && status === "draft",
      )
    ) {
      next.draftPreviewOwner = null;
      next.draftBuildOwner = null;
      next.draftComparison = null;
      next.draftComparisonOwner = null;
      next.proposalReviewOwner = null;
      next.comparingCurrent = false;
      if (!next.waitingDraft) {
        const draft = latestDraft(next);
        next.draftGhost = draft ? { proposalId: draft.id, version: draft.version } : null;
      }
    }
    if (
      next.draftAcceptErrors.length &&
      (next.inspect !== state.inspect || next.draftAcceptErrors !== state.draftAcceptErrors)
    ) {
      next.draftAcceptErrors = next.draftAcceptErrors.filter(({ proposalId, version }) =>
        next.inspect?.proposals.some(
          (proposal) =>
            proposal.id === proposalId &&
            proposal.version === version &&
            proposal.status === "draft",
        ),
      );
    }
    if (next.inspect !== state.inspect || next.documentId !== state.documentId) {
      const previous = latestDraft(state);
      const pending = latestDraft(next);
      if (
        next.documentId !== state.documentId ||
        pending?.id !== previous?.id ||
        pending?.version !== previous?.version
      ) {
        const choice = pending ? { proposalId: pending.id, version: pending.version } : null;
        const previewOpen = personPreviewOpen(next);
        if (
          previewOpen &&
          choice &&
          next.draftGhost?.proposalId === choice.proposalId &&
          next.draftGhost.version === choice.version
        ) {
          next.waitingDraft = null;
        } else if (previewOpen && pending?.author.kind === "agent") {
          next.waitingDraft = choice;
        } else {
          next.draftGhost = choice;
          next.waitingDraft = null;
          next.draftPreviewOwner = null;
          next.proposalReviewOwner = null;
        }
      }
      if (!pending && previous) next.viewportHighlight = null;
    }
    if (next.waitingDraft && !personPreviewOpen(next)) {
      next.draftGhost = next.waitingDraft;
      next.waitingDraft = null;
    }
    state = next;
    listeners.forEach((listener) => listener());
  }

  function preference(documentId: string) {
    return `irudd.workshop.${state.project?.untitled ? "untitled" : state.project?.directory}.${documentId}`;
  }

  function switchStage(stage: Stage, remember = true) {
    if (stage === state.stage || (remember && state.characterLoading)) return;
    set({
      stage,
      tab: stageTabs[stage][0] ?? "all",
      outlinerOpen: stage === "refine" && !state.selection,
      inspectorSection: null,
    });
    if (
      remember &&
      stage !== "start" &&
      state.documentId &&
      state.inspect?.documentId === state.documentId
    )
      localStorage.setItem(preference(state.documentId), stage);
  }

  return {
    read: () => state,
    set,
    showDraft(choice: DraftChoice | null, owner: Actor) {
      const agent = owner.kind === "agent";
      if (agent && personPreviewOpen(state)) {
        set({ waitingDraft: choice });
        return false;
      }
      set({
        draftGhost: choice,
        draftPreviewOwner: choice ? owner : null,
        ...(agent
          ? {
              waitingDraft: null,
              draftComparison: null,
              draftComparisonOwner: null,
              proposalReviewOwner: null,
            }
          : {}),
      });
      return true;
    },
    closePersonDraftPreview() {
      const draft = latestDraft(state);
      set({
        draftPreviewOwner: null,
        draftComparison: null,
        draftComparisonOwner: null,
        proposalReviewOwner: null,
        draftGhost: draft ? { proposalId: draft.id, version: draft.version } : null,
      });
    },
    switchStage,
    restoreStage(documentId: string | undefined, fallback?: Stage) {
      const saved = documentId && localStorage.getItem(preference(documentId));
      const exported = documentId && localStorage.getItem(`${preference(documentId)}.exported`);
      const next = !documentId
        ? "start"
        : exported
          ? "refine"
          : (fallback ?? (state.stage === "start" ? "draft" : state.stage));
      switchStage(isStage(saved) && saved !== "start" ? saved : next, false);
    },
    markExported(documentId: string) {
      localStorage.setItem(`${preference(documentId)}.exported`, "true");
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type WindowStore = ReturnType<typeof createWindowStore>;

export function personActor(state: WindowState): Actor {
  return (
    state.session?.participants.find(({ actor }) => actor.kind === "human")?.actor ?? {
      kind: "human",
      id: "person",
      name: "You",
    }
  );
}

export function draftPreviewOwner(state: WindowState): Actor | null {
  const owners = [
    state.proposalReviewOwner,
    state.draftComparisonOwner,
    state.draftBuildOwner,
    state.draftPreviewOwner,
  ];
  return state.comparingCurrent
    ? personActor(state)
    : (owners.find((actor) => actor?.kind === "human") ?? owners.find((actor) => actor) ?? null);
}

export function personPreviewOpen(state: WindowState) {
  return draftPreviewOwner(state)?.kind === "human";
}

export function sessionPreview(state: WindowState): SessionView["preview"] {
  const shown = state.comparingCurrent ? null : state.draftGhost;
  const author = (id: string) => state.inspect?.proposals.find((draft) => draft.id === id)?.author;
  const owner = draftPreviewOwner(state) ?? (shown && author(shown.proposalId));
  if (!owner) return null;
  const queued = state.waitingDraft;
  const waitingOwner = queued && author(queued.proposalId);
  return {
    owner,
    proposalId: shown?.proposalId ?? null,
    ...(shown ? { version: shown.version } : {}),
    awaiting: owner.kind === "human" ? null : "person",
    ...(queued && waitingOwner ? { waiting: { ...queued, owner: waitingOwner } } : {}),
  };
}

export function activeDraft(state: WindowState) {
  return (
    state.inspect?.proposals.find(
      ({ id, status }) => id === state.draftGhost?.proposalId && status === "draft",
    ) ?? latestDraft(state)
  );
}

export function latestDraft(state: WindowState) {
  return [...(state.inspect?.proposals ?? [])].reverse().find(({ status }) => status === "draft");
}

export function draftPreviewVersion(latest: number, requested = latest): number {
  if (!Number.isSafeInteger(requested) || requested > latest || requested < Math.max(1, latest - 8))
    throw new Error("That draft version is unavailable.");
  return requested;
}
