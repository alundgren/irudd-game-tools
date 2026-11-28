import type { Actor, CharacterDocument } from "@irudd/document";
import type { InspectView } from "@irudd/workshop/contract";
import type { SessionState, SessionView } from "@irudd/workshop/wire";
import type { ProjectState, SteerNotice } from "../shared/api.js";
import type { ShapeMode } from "./shape-mode.js";
import type { Tool } from "./viewport.js";

export const stages = ["start", "draft", "refine", "test", "export"] as const;
export type Stage = (typeof stages)[number];

export function isStage(value: unknown): value is Stage {
  return stages.some((stage) => stage === value);
}

export const stageTabs = {
  start: [],
  draft: ["body", "variation", "scale"],
  refine: ["part", "surface", "face", "hair", "wear", "refs"],
  test: ["motion", "pose", "face", "review"],
  export: ["export", "library"],
} as const satisfies Record<Stage, readonly string[]>;

export type InspectorTab = (typeof stageTabs)[Stage][number] | "all";

export type DraftChoice = { proposalId: string; version: number };

export interface WindowState {
  stage: Stage;
  tab: InspectorTab;
  documentId: string | undefined;
  document: CharacterDocument | undefined;
  inspect: InspectView | undefined;
  project: ProjectState["project"];
  characters: readonly { documentId: string; label?: string | null }[];
  selection: string | null;
  selectionAuthor: Actor | null;
  tool: Tool;
  shapeMode: ShapeMode;
  libraryOpen: boolean;
  libraryVisited: boolean;
  characterMenuOpen: boolean;
  historyFocus: { revision?: number; activity?: string } | null;
  comparingCurrent: boolean;
  draftComparison: readonly [Uint8Array, Uint8Array] | null;
  libraryFile: import("../shared/api.js").LibraryFile | null;
  exportOptions: {
    preset: import("@irudd/workshop/wire").ReviewPreset;
    includeMotion: boolean;
    allOutfits: boolean;
  };
  exporting: boolean;
  outlinerOpen: boolean;
  inspectorOpen: boolean;
  inspectorSection: { id: string } | null;
  chatOpen: boolean;
  artworkOpen: boolean;
  artworkKind: import("@irudd/workshop/wire").ArtKind | null;
  session: SessionState | null;
  viewportPins: SessionView["pins"];
  viewportHighlight: SessionView["highlight"];
  draftGhost: DraftChoice | null;
  personDraftPreview: boolean;
  buildingPersonPreview: boolean;
  waitingDraft: DraftChoice | null;
  agentCue: { actor: Actor; text: string; partId?: string } | null;
  steer: SteerNotice | null;
  artVersion: number;
  refinement: { id: string; version: number; offline: boolean } | null;
  refinementJob: { pending: boolean; error?: string } | null;
  proposalReviewOpen: boolean;
  agentStage: Stage | null;
  control: SessionView["control"];
  status: string;
}

export function createWindowStore() {
  let state: WindowState = {
    stage: "start",
    tab: "all",
    documentId: undefined,
    document: undefined,
    inspect: undefined,
    project: null,
    characters: [],
    selection: null,
    selectionAuthor: null,
    tool: "select",
    shapeMode: "Select",
    libraryOpen: false,
    libraryVisited: false,
    characterMenuOpen: false,
    historyFocus: null,
    comparingCurrent: false,
    draftComparison: null,
    libraryFile: null,
    exportOptions: { preset: "clay", includeMotion: true, allOutfits: false },
    exporting: false,
    outlinerOpen: false,
    inspectorOpen: true,
    inspectorSection: null,
    chatOpen: false,
    artworkOpen: false,
    artworkKind: null,
    session: null,
    viewportPins: [],
    viewportHighlight: null,
    draftGhost: null,
    personDraftPreview: false,
    buildingPersonPreview: false,
    waitingDraft: null,
    agentCue: null,
    steer: null,
    artVersion: 0,
    refinement: null,
    refinementJob: null,
    proposalReviewOpen: false,
    agentStage: null,
    control: "idle",
    status: "Starting workshop…",
  };
  const listeners = new Set<() => void>();

  function set(update: Partial<WindowState>) {
    const next = { ...state, ...update };
    if (Object.entries(update).every(([key, value]) => Object.is(Reflect.get(state, key), value)))
      return;
    if (next.project !== state.project) {
      next.libraryFile = null;
      next.libraryOpen = false;
    }
    if (next.stage !== state.stage || next.libraryOpen !== state.libraryOpen)
      next.characterMenuOpen = false;
    if (next.libraryOpen) next.libraryVisited = true;
    if (next.documentId !== state.documentId) {
      next.draftComparison = null;
      next.refinement = null;
      next.refinementJob = null;
      next.exportOptions = { ...next.exportOptions, allOutfits: false };
      next.viewportPins = [];
      next.viewportHighlight = null;
      next.selectionAuthor = null;
      next.personDraftPreview = false;
      next.buildingPersonPreview = false;
      next.waitingDraft = null;
      next.proposalReviewOpen = false;
      next.comparingCurrent = false;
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
          next.personDraftPreview = false;
          next.proposalReviewOpen = false;
        }
        next.characterMenuOpen = false;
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
    if (stage === state.stage) return;
    set({
      stage,
      tab: stageTabs[stage][0] ?? "all",
      outlinerOpen: stage === "refine",
      inspectorSection: null,
    });
    if (remember && state.documentId && state.inspect?.documentId === state.documentId)
      localStorage.setItem(preference(state.documentId), stage);
  }

  return {
    read: () => state,
    set,
    showDraft(choice: DraftChoice | null, agent: boolean) {
      if (agent && personPreviewOpen(state)) {
        if (choice) set({ waitingDraft: choice });
        return false;
      }
      set({
        draftGhost: choice,
        personDraftPreview: !agent && !!choice,
        ...(agent ? { waitingDraft: null } : {}),
      });
      return true;
    },
    closePersonDraftPreview() {
      const draft = latestDraft(state);
      set({
        personDraftPreview: false,
        draftGhost: draft ? { proposalId: draft.id, version: draft.version } : null,
      });
    },
    switchStage,
    restoreStage(documentId: string | undefined) {
      const saved = documentId && localStorage.getItem(preference(documentId));
      const exported = documentId && localStorage.getItem(`${preference(documentId)}.exported`);
      const next = !documentId
        ? "start"
        : exported
          ? "refine"
          : state.stage === "start"
            ? "draft"
            : state.stage;
      switchStage(isStage(saved) ? saved : next, false);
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

export function personPreviewOpen(state: WindowState) {
  return (
    state.personDraftPreview ||
    state.buildingPersonPreview ||
    state.comparingCurrent ||
    state.proposalReviewOpen ||
    !!state.draftComparison
  );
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
