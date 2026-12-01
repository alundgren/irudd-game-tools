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
  inspectorFold: {
    area: string;
    request: { id: string; item?: string; focus?: boolean } | null;
    id: string | null;
  } | null;
  studyComparison: string | null;
  chatOpen: boolean;
  artworkOpen: boolean;
  artworkKind: import("@irudd/workshop/wire").ArtKind | "painted-part" | null;
  variationChat?: boolean;
  accessRequested?: boolean;
  session: SessionState | null;
  viewportPins: SessionView["pins"];
  viewportHighlight: SessionView["highlight"];
  agentCue: { actor: Actor; text: string; partId?: string } | null;
  steer: SteerNotice | null;
  artVersion: number;
  agentStage: Stage | null;
  handsOff: boolean;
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
    inspectorFold: null,
    studyComparison: null,
    chatOpen: false,
    artworkOpen: false,
    artworkKind: null,
    session: null,
    viewportPins: [],
    viewportHighlight: null,
    agentCue: null,
    steer: null,
    artVersion: 0,
    agentStage: null,
    handsOff: false,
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
      next.exportOptions = { ...next.exportOptions, allOutfits: false };
      next.viewportPins = [];
      next.viewportHighlight = null;
      next.selectionAuthor = null;
      next.comparingCurrent = false;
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
