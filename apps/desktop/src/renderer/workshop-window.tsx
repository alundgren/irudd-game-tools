import { humanAdultId } from "@irudd/character/human";
import { gpuInfo } from "@irudd/player";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { createToaster } from "@ui-sdk/react/toast";
import type { DesktopApi } from "../shared/api.js";
import {
  type PanelRegistration,
  type WorkshopSlot,
  type PanelRegistry,
  workshopPanels,
  visibleInspectorPanels,
} from "./panel-registry.js";
import { WorkshopUpdates, useWorkshopUpdates } from "./workshop-updates.js";
import { RevisionHistory, activitySentence } from "./panels/timeline.js";
import { VisibleDraftChanges, NameEdit } from "./draft-fields.js";
import { CommandPalette } from "./command-palette.js";
import { runCommand, type CommandRegistry } from "./commands.js";
import type { Editor } from "./editor.js";
import type { DisplayMode } from "./viewport.js";
import { ShellMenu } from "./shell-menu.js";
import { WorkshopViewport } from "./workshop-viewport.js";
import { useWorkshopWindow, WorkshopPanelContext } from "./workshop-context.js";
import { CorePanels, LookDirection, DraftDrawOptions } from "./panels/core-registration.js";
import { SelectionActions } from "./panels/core-parts.js";
import { ExportPreset } from "./panels/export-settings.js";
import { Choice } from "./panels/choice.js";
import { FamilyPanels } from "./panels/family-registration.js";
import { OperationStrip } from "./ui/action-progress.js";
import { EditButton } from "./edit-button.js";
import { ActionButton } from "./ui/controls.js";
import { PresenceChip, WorkshopBanner, WorkshopStatus, WorkshopToasts } from "./ui/feedback.js";
import type { WindowSession } from "./window-session.js";
import {
  activeDraft,
  isStage,
  stages,
  stageTabs,
  inspectorScope,
  type Stage,
  type InspectorTab,
  type WindowState,
  type WindowStore,
} from "./window-state.js";
import { sculptTools, transformTools } from "./workshop-commands.js";

export { useWorkshopWindow } from "./workshop-context.js";

const stageNames = {
  start: "Start",
  draft: "Draft",
  refine: "Refine",
  test: "Test",
  export: "Export",
};
const tabNames = {
  all: "All",
  body: "Body plan",
  variation: "Variation",
  scale: "Scale",
  part: "Part",
  surface: "Surface",
  face: "Face",
  hair: "Hair",
  wear: "Wear",
  refs: "Refs",
  motion: "Motion",
  pose: "Pose",
  review: "Review",
  export: "Export",
  library: "Library",
};

export function WorkshopWindow({
  api,
  store,
  registry,
  session,
  panelRegistry = workshopPanels,
}: {
  api: DesktopApi;
  store: WindowStore;
  registry: CommandRegistry;
  session: WindowSession;
  panelRegistry?: PanelRegistry;
}) {
  const state = useSyncExternalStore(store.subscribe, store.read);
  const commands = useSyncExternalStore(registry.subscribe, registry.read);
  const panels = useSyncExternalStore(panelRegistry.subscribe, panelRegistry.read);
  const slot = (name: WorkshopSlot) => renderSlot(panels, name);
  const [accessOpen, setAccessOpen] = useState(false);
  const editorRef = useRef<Editor | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const onEditor = useCallback((instance: Editor | null) => {
    editorRef.current = instance;
    setEditor(instance);
  }, []);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const historyOpen = state.historyFocus !== null;
  const setHistoryOpen = (open: boolean) => store.set({ historyFocus: open ? {} : null });
  const fileButton = useRef<HTMLButtonElement>(null);
  const draftBar = useRef<HTMLDivElement>(null);
  const [draftHeight, setDraftHeight] = useState(0);
  const [brandOpen, setBrandOpen] = useState(false);
  const [inspectorWidths, setInspectorWidths] = useState<
    Partial<Record<Stage, number | undefined>>
  >({});
  const [measuredInspectorWidth, setMeasuredInspectorWidth] = useState(320);
  const setInspectorWidth = (width: number | undefined) =>
    setInspectorWidths((current) => ({ ...current, [state.stage]: width }));
  const [toaster] = useState(() => createToaster());
  const update = useWorkshopUpdates(api);
  const announcement = update.error
    ? "error"
    : update.status?.phase === "ready" || update.status?.phase === "error"
      ? update.status.phase
      : undefined;
  const updateMessage = update.error || update.status?.message;
  useEffect(() => {
    if (announcement && updateMessage)
      toaster(updateMessage, { type: announcement === "error" ? "error" : "info" });
  }, [announcement, updateMessage, toaster]);
  const previousControl = useRef(state.control);
  const previousActivity = useRef<WindowState["session"]>(null);
  const activeStage = state.stage;
  const transformTool = transformTools.find(({ tool }) => tool === state.tool) ?? transformTools[0];
  const sculptTool = sculptTools.find(({ label }) => label === state.shapeMode) ?? sculptTools[0];
  const draft = activeDraft(state);
  useLayoutEffect(() => {
    if (!state.chatOpen || !draft || !draftBar.current) {
      setDraftHeight(0);
      return;
    }
    const view = draftBar.current;
    const measure = () => {
      const bottom = view.closest(".shell-body")?.getBoundingClientRect().bottom;
      if (bottom !== undefined)
        setDraftHeight(Math.ceil(bottom - view.getBoundingClientRect().top));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    measure();
    return () => observer.disconnect();
  }, [state.chatOpen, draft, state.stage, state.libraryOpen]);
  useEffect(() => {
    if (!state.characterMenuOpen && document.activeElement?.closest(".shell-character-actions"))
      fileButton.current?.focus();
  }, [state.characterMenuOpen]);
  useEffect(() => {
    const saved = state.savedExport;
    if (!saved || !api) return;
    toaster.success("GLB exported", {
      description: saved.path,
      action: {
        label: "Show in folder",
        onAction: (event, details) => {
          if (details.source !== "agent" && session.isTrusted(event))
            void api.revealExport(saved.id).catch((error: unknown) => toaster.error(String(error)));
        },
      },
    });
  }, [api, session, state.savedExport, toaster]);
  const offerStage = useCallback(
    (label: string, stage: ShellStage) => {
      store.set({ status: `${label} is available in ${stageNames[stage]}.` });
    },
    [store],
  );
  const runtime = {
    api,
    state,
    store,
    editor,
    registry,
    panels: panelRegistry,
    session,
    offerStage,
  };

  useEffect(() => {
    if (previousControl.current === "agent" && state.control === "person")
      toaster("You have the camera", { type: "info", data: { author: "person" } });
    previousControl.current = state.control;
  }, [state.control, toaster]);
  useEffect(() => {
    const previous = previousActivity.current;
    const last = previous?.activity.at(-1);
    const next = state.session?.activity.at(-1);
    previousActivity.current = state.session;
    if (
      !previous ||
      !next ||
      (next.at === last?.at && next.label === last.label) ||
      next.kind !== "refused" ||
      next.actor.kind !== "agent"
    )
      return;
    toaster(`${next.actor.name ?? next.actor.id} could not complete an action`, {
      type: "error",
      data: { author: "agent" },
    });
  }, [state.session, toaster]);

  const paletteRef = useRef(paletteOpen);
  useLayoutEffect(() => {
    paletteRef.current = paletteOpen;
  }, [paletteOpen]);

  useEffect(() => {
    let viewportHovered = false;
    let shading: { viewport: Editor["viewport"]; mode: DisplayMode } | undefined;
    function restoreShading() {
      shading?.viewport.setDisplay(shading.mode);
      shading = undefined;
    }
    const overViewport = (target: EventTarget | null) =>
      target instanceof Element &&
      !!target.closest("#viewport, .shell-view-controls, .viewport-joint-chip");
    const pointerover = (event: PointerEvent) => {
      viewportHovered = overViewport(event.target);
    };
    const pointerout = (event: PointerEvent) => {
      viewportHovered = overViewport(event.relatedTarget);
    };
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || !session.isTrusted(event)) return;
      const state = store.read();
      const currentEditor = editorRef.current;
      const target = event.target;
      const active =
        !(target instanceof Element) ||
        !target.closest(
          "input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox]",
        );
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && (key === "z" || key === "y") && !active) return;
      if (
        key === "b" &&
        active &&
        !mod &&
        !event.altKey &&
        !event.shiftKey &&
        !paletteRef.current &&
        !state.session?.pendingConfirm &&
        !state.libraryOpen &&
        (activeDraft(state) || (state.stage === "refine" && state.editComparison))
      ) {
        event.preventDefault();
        if (!event.repeat) {
          currentEditor?.peekDraft("keyboard", true);
          store.set({ comparingCurrent: true });
        }
        return;
      }
      if (mod && (key === "k" || (event.shiftKey && key === "p"))) {
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (event.altKey && !mod) {
        const stage = stages[Number(key) - 1];
        if (stage) {
          event.preventDefault();
          store.set({ libraryOpen: false });
          store.switchStage(stage);
          return;
        }
      }
      if (event.key === "F6") {
        event.preventDefault();
        const regions = [...document.querySelectorAll<HTMLElement>("[data-shell-region]")].filter(
          (region) => !region.closest("[hidden]") && region.getClientRects().length > 0,
        );
        const index = regions.findIndex((region) => region.contains(document.activeElement));
        regions[(index + (event.shiftKey ? -1 : 1) + regions.length) % regions.length]?.focus();
        return;
      }
      const popupOpen =
        state.characterMenuOpen ||
        document.querySelector("dialog[open]") ||
        [
          ...document.querySelectorAll(
            '[data-slot="dialog-content"][data-open], [data-slot="popover-content"][data-open], [data-slot="select-content"][data-open], [data-slot="menu-content"][data-open], [role="listbox"], [role="menu"]',
          ),
        ].some(
          (popup) =>
            popup.getClientRects().length > 0 &&
            !popup.closest("[hidden]") &&
            getComputedStyle(popup).visibility === "visible",
        ) ||
        (target instanceof Element &&
          target.closest(
            '[role="menu"], [role="listbox"], [data-slot="select-trigger"][aria-expanded=true]',
          ));
      if (event.key === "Escape") {
        if (paletteRef.current || state.session?.pendingConfirm || popupOpen) return;
        if (currentEditor?.viewport.cancelDetailPlacement()) {
          event.preventDefault();
          return;
        }
        if (state.proposalReviewOwner) store.set({ proposalReviewOwner: null });
        else if (state.chatOpen) store.set({ chatOpen: false });
        else if (state.historyFocus) store.set({ historyFocus: null });
        else if (state.libraryOpen) store.set({ libraryOpen: false });
        else currentEditor?.closePreview();
        return;
      }
      if (paletteRef.current || state.session?.pendingConfirm) return;
      const viewportFocused =
        target instanceof HTMLElement && target.closest("[data-shell-keymap='viewport']");
      const viewportKeys = active && !popupOpen && (viewportFocused || viewportHovered);
      const bracket = key === "{" ? "[" : key === "}" ? "]" : key;
      if (
        viewportKeys &&
        key === "v" &&
        event.shiftKey &&
        !mod &&
        !event.altKey &&
        currentEditor &&
        state.stage !== "start" &&
        !state.libraryOpen
      ) {
        event.preventDefault();
        if (!event.repeat && !shading) {
          const viewport = currentEditor.viewport;
          shading = { viewport, mode: viewport.sessionCamera().shading };
          viewport.setDisplay("silhouette");
        }
        return;
      }
      if (viewportKeys && key === "?" && !mod && !event.altKey) {
        setPaletteOpen(true);
        return;
      }
      if (
        viewportKeys &&
        state.stage === "test" &&
        !state.libraryOpen &&
        !mod &&
        !event.altKey &&
        (bracket === "[" || bracket === "]") &&
        currentEditor?.viewport.jointsVisible()
      ) {
        event.preventDefault();
        currentEditor.motion.stepJoint(
          event.shiftKey
            ? bracket === "["
              ? "previous sibling"
              : "next sibling"
            : bracket === "["
              ? "parent"
              : "child",
        );
        return;
      }
      const chord = `${mod ? "mod+" : ""}${event.altKey ? "alt+" : ""}${event.shiftKey ? "shift+" : ""}${key === " " ? "space" : key}`;
      const command = registry
        .read()
        .find(
          ({ shortcut, shortcutStage, viewportShortcut, group }) =>
            shortcut?.toLowerCase() === chord &&
            (!shortcutStage || (!state.libraryOpen && state.stage === shortcutStage)) &&
            (!viewportShortcut || viewportKeys) &&
            (group !== "selection" ||
              (active && !!state.selection && !state.libraryOpen && state.stage !== "start")),
        );
      if (!command || (!active && !mod)) return;
      if (key === "enter" && target instanceof Element && target.closest("button, a[href]")) return;
      event.preventDefault();
      if (command.id === "play" && state.stage !== "test") {
        store.set({ status: "Space plays motion in Test." });
        return;
      }
      void runCommand(
        command,
        { state, store, editor: currentEditor, offerStage, panels: panelRegistry },
        session,
        {
          event,
        },
      );
    }
    function stopComparison() {
      editorRef.current?.peekDraft("keyboard", false);
      if (!store.read().comparingCurrent) return;
      store.set({ comparingCurrent: false });
    }
    function keyup(event: KeyboardEvent) {
      if (event.isTrusted && event.key.toLowerCase() === "b") stopComparison();
      if (session.isTrusted(event) && event.key.toLowerCase() === "v") restoreShading();
    }
    document.addEventListener("keydown", keydown);
    document.addEventListener("keyup", keyup);
    document.addEventListener("pointerover", pointerover);
    document.addEventListener("pointerout", pointerout);
    function blur() {
      viewportHovered = false;
      restoreShading();
      stopComparison();
    }
    window.addEventListener("blur", blur);
    return () => {
      restoreShading();
      document.removeEventListener("keydown", keydown);
      document.removeEventListener("keyup", keyup);
      document.removeEventListener("pointerover", pointerover);
      document.removeEventListener("pointerout", pointerout);
      window.removeEventListener("blur", blur);
    };
  }, [offerStage, panelRegistry, registry, session, store]);

  const participants =
    state.session?.participants.filter(({ actor }) => actor.kind === "agent") ?? [];
  const connected = participants.find(({ status }) => status !== "offline");
  const name = connected?.actor.name ?? connected?.actor.id;
  useEffect(() => {
    if (draft?.author.kind !== "agent") return;
    const activity = store
      .read()
      .session?.activity.slice()
      .reverse()
      .find(({ kind, proposalId }) => kind === "draft" && proposalId === draft.id);
    store.set({
      status: activity
        ? activitySentence(activity, [draft])
        : `${draft.author.name ?? draft.author.id} drafted: ${draft.summary}`,
    });
  }, [draft, store]);
  const playing = activeStage === "test";
  const showingCharacter = activeStage !== "start" && !state.libraryOpen;
  const confirmation = state.session?.pendingConfirm;
  const deck = commands
    .filter(
      (entry) =>
        entry.stage === activeStage &&
        entry.deck &&
        (entry.id !== "shuffle" || !entry.unavailable?.(runtime)),
    )
    .sort((left, right) => (left.deck?.order ?? 0) - (right.deck?.order ?? 0));
  const primaryMove =
    deck.find((entry) => entry.deck?.primary && !entry.unavailable?.(runtime)) ??
    deck.find((entry) => !entry.unavailable?.(runtime));

  function commandButton(id: string, label?: ReactNode, selected?: boolean, inToolbar?: boolean) {
    const command = commands.find((item) => item.id === id);
    if (!command) return null;
    return (
      <ActionButton
        key={id}
        {...(inToolbar ? { render: <ToolbarButton /> } : {})}
        id={id}
        size="hud"
        yoursOnly={command.exposure === "person"}
        aria-label={command.label}
        aria-keyshortcuts={command.viewportShortcut ? command.shortcut : undefined}
        aria-pressed={selected}
        disabled={Boolean(command.unavailable?.(runtime))}
        title={command.shortcut}
        onClick={(event) =>
          void runCommand(command, runtime, session, { event: event.nativeEvent })
        }
      >
        {label ?? command.label}
      </ActionButton>
    );
  }

  function historyActions() {
    return (
      <>
        <ActionButton
          size="hud"
          onClick={(event) =>
            void session.runEdit(
              () => {
                setBrandOpen(false);
                setHistoryOpen(true);
              },
              { event: event.nativeEvent },
              false,
            )
          }
        >
          Revision history
        </ActionButton>
      </>
    );
  }

  return (
    <WorkshopPanelContext.Provider value={runtime}>
      <CorePanels />
      <FamilyPanels />
      <div
        className="workshop-shell"
        data-stage={activeStage}
        data-selection-author={state.selectionAuthor?.kind ?? "person"}
      >
        <header
          className="shell-header"
          data-shell-region
          tabIndex={-1}
          aria-label="Workshop navigation"
        >
          <Popover open={brandOpen} onOpenChange={setBrandOpen}>
            <PopoverTrigger
              className="shell-brand"
              aria-label="Workshop menu"
              data-update={announcement}
            >
              Irudd<span>Workshop</span>
            </PopoverTrigger>
            <PopoverContent className="shell-menu" keepMounted>
              <PopoverTitle>Irudd Workshop</PopoverTitle>
              <WorkshopUpdates update={update} />
              {brandOpen && editor && (
                <p className="muted">{gpuInfo(editor.viewport.renderer).renderer}</p>
              )}
              <ActionButton
                size="hud"
                yoursOnly
                onClick={(event) => {
                  if (!session.isTrusted(event.nativeEvent)) return;
                  setBrandOpen(false);
                  setPaletteOpen(true);
                }}
              >
                Command palette
              </ActionButton>
              {historyActions()}
            </PopoverContent>
          </Popover>
          <div className="shell-characters" data-current-character={state.documentId ?? ""}>
            <Choice
              label="Character"
              yoursOnly
              disabled={state.characters.length === 0}
              value={state.documentId ?? null}
              items={state.characters.map(({ documentId, label, revision }) => ({
                value: documentId,
                label:
                  documentId === state.documentId && state.document
                    ? `${state.document.label} · r${state.inspect?.revision ?? revision}`
                    : `${label ?? documentId} · r${revision}`,
              }))}
              onChange={(id) => void editor?.chooseCharacter(id)}
            />
            <Popover
              open={state.characterMenuOpen}
              onOpenChange={(open) => store.set({ characterMenuOpen: open })}
            >
              <PopoverTrigger
                ref={fileButton}
                className="shell-menu-trigger"
                aria-label="Character and file actions"
              >
                ⋯
              </PopoverTrigger>
              <PopoverContent
                className="shell-menu shell-character-actions"
                keepMounted
                finalFocus={() => fileButton.current}
              >
                <PopoverTitle data-workshop-sr-only>Character and file actions</PopoverTitle>
                {commandButton("start-new")}
                <div className="shell-project" data-agent-hidden>
                  <span
                    title={
                      state.project?.untitled
                        ? "Characters stay in memory until you save them."
                        : state.project?.directory
                    }
                  >
                    {state.project?.label ?? "No project"}
                  </span>
                  <ActionButton
                    yoursOnly
                    onClick={(event) => {
                      if (session.isTrusted(event.nativeEvent))
                        void editor?.changeProject("untitled");
                    }}
                  >
                    New untitled
                  </ActionButton>
                  <ActionButton
                    yoursOnly
                    onClick={(event) => {
                      if (session.isTrusted(event.nativeEvent)) void editor?.changeProject("open");
                    }}
                  >
                    Open project…
                  </ActionButton>
                  <ActionButton
                    yoursOnly
                    onClick={(event) => {
                      if (session.isTrusted(event.nativeEvent))
                        void editor?.changeProject("folder");
                    }}
                  >
                    New folder project…
                  </ActionButton>
                </div>
                {commandButton("character-save")}
                {commandButton("character-open")}
                {commandButton("tab-library")}
                {slot("characterMenu")}
              </PopoverContent>
            </Popover>
          </div>
          <Tabs<ShellStage>
            value={activeStage}
            className="shell-stage-rail"
            onValueChange={(stage, details) => {
              if (
                details.source === "agent" ||
                !session.isTrusted(details.event) ||
                !isStage(stage)
              ) {
                details.cancel();
                return;
              }
              store.set({ libraryOpen: false });
              store.switchStage(stage);
            }}
          >
            <TabsList aria-label="Workshop stages">
              {stages.map((stage, index) => (
                <TabsTab
                  value={stage}
                  key={stage}
                  data-agent-stage={name && state.agentStage === stage ? "" : undefined}
                  aria-controls="stage-view"
                  title={`Alt+${index + 1}`}
                >
                  <small aria-hidden="true">0{index + 1}</small>
                  {stageNames[stage]}
                </TabsTab>
              ))}
            </TabsList>
          </Tabs>
          <div className="shell-header-actions">
            {showingCharacter && (
              <Toolbar aria-label="Edit history" className="shell-history-actions">
                {commandButton("undo", "↶", undefined, true)}
                {commandButton("redo", "↷", undefined, true)}
              </Toolbar>
            )}
            <Popover
              open={accessOpen || !!state.accessRequested}
              onOpenChange={(open) => {
                setAccessOpen(open);
                if (state.accessRequested) store.set({ accessRequested: false });
              }}
            >
              <PopoverTrigger
                id="workshop-access"
                aria-label="Workshop presence and access"
                className="shell-presence"
                data-agent-hidden
              >
                <PresenceChip author="person" name="You" />
                {state.inspect && (
                  <span className="shell-policy">
                    {state.inspect.policy.agentDirectEdit
                      ? "Agents can edit"
                      : "You approve drafts"}
                  </span>
                )}
                {participants.map(({ actor, status }) => (
                  <PresenceChip
                    key={actor.id}
                    author="agent"
                    name={actor.name ?? actor.id}
                    state={status === "idle" ? "ready" : status}
                  />
                ))}
              </PopoverTrigger>
              <PopoverContent className="shell-menu shell-access" keepMounted data-agent-hidden>
                <PopoverTitle>
                  {name ? `${name} · Workshop access` : "Workshop access"}
                </PopoverTitle>
                <p>
                  The lock marks actions reserved for you, including files, pairing, policy, undo
                  and accepting drafts.
                </p>
                <p>
                  {state.inspect?.policy.agentDirectEdit
                    ? "Direct edits are on. Agents can edit this character under their own name."
                    : "Draft review is on. Agents can look and propose changes for you to accept."}
                </p>
                {state.inspect && (
                  <ActionButton
                    yoursOnly
                    aria-pressed={state.inspect.policy.agentDirectEdit}
                    disabled={state.inspect.access.mode !== "writable"}
                    onClick={(event) => {
                      if (session.isTrusted(event.nativeEvent))
                        void editor?.setAgentPolicy(
                          !state.inspect?.policy.agentDirectEdit,
                          event.nativeEvent,
                        );
                    }}
                  >
                    Allow direct agent edits
                  </ActionButton>
                )}
                {connected && (
                  <ActionButton
                    yoursOnly
                    onClick={(event) => {
                      if (session.isTrusted(event.nativeEvent))
                        void editor?.disconnectAgent(connected.actor.id);
                    }}
                  >
                    Disconnect {name}
                  </ActionButton>
                )}
                {slot("presenceMenu")}
              </PopoverContent>
            </Popover>
          </div>
        </header>

        <div className="shell-body">
          <Toolbar
            orientation="vertical"
            className="shell-tool-rail"
            aria-label="Workshop tools"
            data-shell-region
            tabIndex={-1}
          >
            {showingCharacter && state.document && (
              <>
                <ShellMenu
                  inToolbar
                  label="Transform tools"
                  hint={`${transformTool.label} (${transformTool.shortcut})`}
                  text={<ToolMark shortcut={transformTool.shortcut} />}
                >
                  {transformTools.map(({ id, tool }) =>
                    commandButton(
                      id,
                      undefined,
                      state.tool === tool && state.shapeMode === "Select",
                    ),
                  )}
                </ShellMenu>
                {activeStage === "refine" &&
                  (slot("toolRail") ?? (
                    <ShellMenu
                      inToolbar
                      label="Sculpt tools"
                      hint={`${sculptTool.label} (${sculptTool.shortcut})`}
                      text={<ToolMark shortcut={sculptTool.shortcut} />}
                    >
                      {sculptTools.map(({ id, label }) =>
                        commandButton(id, undefined, state.shapeMode === label),
                      )}
                    </ShellMenu>
                  ))}
                <ShellMenu inToolbar label="Workshop panels" text="▤">
                  {commandButton("outliner-toggle", "Outliner", state.outlinerOpen)}
                  {commandButton("inspector-toggle", "Inspector", state.inspectorOpen)}
                </ShellMenu>
              </>
            )}
          </Toolbar>
          <main id="workshop" className="shell-stage-view" hidden={state.libraryOpen}>
            <div
              id="stage-view"
              className="shell-workspace"
              data-show-outliner={state.outlinerOpen || undefined}
              role="tabpanel"
              aria-label={`${stageNames[activeStage]} workspace`}
              data-inspector-width={inspectorWidths[activeStage]}
              data-inspector-editing={
                activeStage === "draft" || activeStage === "refine" || undefined
              }
              data-inspector={showingCharacter && state.inspectorOpen ? "open" : "closed"}
            >
              <section
                className="viewport-wrap shell-viewport"
                data-shell-region
                data-shell-keymap="viewport"
                tabIndex={-1}
                aria-label={activeStage === "start" ? "Launchpad" : "Viewport area"}
              >
                <WorkshopViewport
                  api={api}
                  runtime={runtime}
                  onEditor={onEditor}
                  stageName={stageNames[activeStage]}
                  toolbar={slot("viewToolbar")}
                  overlay={slot("viewportOverlay")}
                  commandButton={commandButton}
                  selectionActions={state.selection ? <SelectionActions /> : null}
                />
                <OperationStrip operations={state.operations} />
                {state.editComparison && !state.draftGhost && activeStage === "refine" && (
                  <div className="shell-edit-comparison" role="status">
                    {state.comparingCurrent ? "Before" : "Hold B to see before"}
                  </div>
                )}
                <div
                  className="shell-launchpad"
                  data-panel-interior
                  hidden={activeStage !== "start"}
                >
                  {slot("launchpad")}
                </div>
                <div
                  className="shell-outliner"
                  data-panel-interior
                  hidden={!state.outlinerOpen || activeStage === "start"}
                >
                  {slot("outliner")}
                </div>
                <WorkshopBanner banner={state.banner} dismiss={() => store.set({ banner: null })} />
                {showingCharacter && (
                  <div className="shell-deck">
                    {draft && slot("draft") ? (
                      <div ref={draftBar}>{slot("draft")}</div>
                    ) : playing && slot("transport") ? (
                      slot("transport")
                    ) : (
                      <div
                        className="shell-moves"
                        role="toolbar"
                        aria-label={playing ? "Transport" : "Action deck"}
                      >
                        {deck.map((command) => {
                          const reason = command.unavailable?.(runtime);
                          const label =
                            command.id === "generate-coat" &&
                            state.document?.generation?.generator === humanAdultId
                              ? "Try new look"
                              : command.label;
                          const button = (
                            <EditButton
                              key={command.id}
                              id={command.id === "export" ? "export" : undefined}
                              tier={1}
                              {...(command === primaryMove ? { tone: "primary" } : {})}
                              yoursOnly={command.exposure === "person" && command.id !== "export"}
                              {...(command.id === "export"
                                ? {
                                    "data-agent-hidden": "",
                                    "aria-description": "Saves a GLB to a local folder",
                                  }
                                : {})}
                              disabled={!!reason}
                              title={reason ?? command.shortcut}
                              {...(command.busyLabel ? { busyLabel: command.busyLabel } : {})}
                              editor={editor}
                              character={state.document}
                              previewLabel={
                                command.id === "generate-coat" && label === command.label
                                  ? "Coat"
                                  : undefined
                              }
                              prepare={command.prepare && (() => command.prepare?.(runtime))}
                              run={(event, prepared) =>
                                runCommand(command, runtime, session, { event }, prepared)
                              }
                            >
                              {label}
                            </EditButton>
                          );
                          if (command.id === "export")
                            return (
                              <div key={command.id} className="shell-split-move">
                                {button}
                                <ExportPreset />
                              </div>
                            );
                          if (command.id === "shuffle")
                            return (
                              <div key={command.id} className="shell-split-move">
                                {button}
                                <Popover>
                                  <PopoverTrigger
                                    aria-label="Shuffle options"
                                    title="Shuffle options"
                                  >
                                    ⌄
                                  </PopoverTrigger>
                                  <PopoverContent className="shell-menu">
                                    <PopoverTitle>Shuffle options</PopoverTitle>
                                    <DraftDrawOptions />
                                  </PopoverContent>
                                </Popover>
                              </div>
                            );
                          return label === "Try new look" ? (
                            <Popover key={command.id}>
                              <PopoverTrigger
                                render={<ActionButton tier={1} tone="primary" />}
                                disabled={!!reason}
                                title={reason ?? command.shortcut}
                              >
                                Try new look
                              </PopoverTrigger>
                              <PopoverContent
                                className="shell-menu"
                                aria-label="Try new look options"
                              >
                                <LookDirection />
                                <ActionButton
                                  onClick={(event) =>
                                    void runCommand(command, runtime, session, {
                                      event: event.nativeEvent,
                                    })
                                  }
                                >
                                  Try new look
                                </ActionButton>
                              </PopoverContent>
                            </Popover>
                          ) : (
                            button
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </section>
              {showingCharacter && state.inspectorOpen && (
                <div
                  className="shell-inspector-resize"
                  role="separator"
                  tabIndex={0}
                  aria-label="Inspector width"
                  title="Double-click to reset the inspector width"
                  aria-orientation="vertical"
                  aria-valuemin={320}
                  aria-valuemax={480}
                  aria-valuenow={measuredInspectorWidth}
                  data-agent-hidden
                  onDoubleClick={() => setInspectorWidth(undefined)}
                  onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
                  onPointerMove={(event) => {
                    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                    const right = event.currentTarget.parentElement?.getBoundingClientRect().right;
                    if (right !== undefined)
                      setInspectorWidth(
                        Math.round(Math.min(480, Math.max(320, right - event.clientX))),
                      );
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                    event.preventDefault();
                    setInspectorWidth(
                      Math.min(
                        480,
                        Math.max(
                          320,
                          measuredInspectorWidth + (event.key === "ArrowLeft" ? 8 : -8),
                        ),
                      ),
                    );
                  }}
                />
              )}
              <Inspector
                state={state}
                store={store}
                session={session}
                panels={panels}
                hidden={!showingCharacter || !state.inspectorOpen}
                onResize={setMeasuredInspectorWidth}
              />
            </div>
          </main>
          <div className="shell-library-view" hidden={!state.libraryOpen}>
            <>
              <div className="shell-library-return">
                <ActionButton
                  id="tab-workshop"
                  onClick={(event) => {
                    void session.runEdit(
                      () => store.set({ libraryOpen: false }),
                      { event: event.nativeEvent },
                      false,
                    );
                  }}
                >
                  Return to {stageNames[activeStage]}
                </ActionButton>
              </div>
              <div className="shell-library">{slot("library")}</div>
            </>
          </div>
          <div
            className="shell-chat"
            data-panel-interior
            style={
              draftHeight
                ? {
                    bottom: draftHeight + 8,
                    maxHeight: `min(76vh, calc(100% - ${draftHeight + 16}px))`,
                  }
                : undefined
            }
            hidden={!state.chatOpen}
            aria-label={name ? `Chat with ${name}` : "Agent chat"}
          >
            <div className="shell-drawer-heading">
              <strong>{name ? `Chat with ${name}` : "Agent chat"}</strong>
              <ActionButton size="hud" onClick={() => store.set({ chatOpen: false })}>
                Close chat
              </ActionButton>
            </div>
            {slot("chat")}
          </div>
        </div>

        <footer
          className="shell-console"
          data-shell-region
          tabIndex={-1}
          aria-label="Workshop console"
        >
          {slot("timeline")}
          <div hidden={!!draft && showingCharacter} className="shell-console-prompt">
            {commandButton(
              "chat",
              <>
                <span className="shell-prompt-symbol" aria-hidden="true">
                  ›
                </span>{" "}
                {name ? `Ask ${name}…` : "Open agent chat"} <kbd>/</kbd>
              </>,
            )}
          </div>
          <WorkshopStatus status={state.status} revisionStatus={state.revisionStatus} />
          {state.inspect?.access.mode === "upgrade-required" && (
            <ActionButton
              yoursOnly
              size="hud"
              onClick={(event) => void editor?.upgrade(event.nativeEvent)}
            >
              Upgrade to edit
            </ActionButton>
          )}
        </footer>

        <div className="shell-history" hidden={!historyOpen}>
          <div className="shell-drawer-heading">
            <strong>Revision history</strong>
            <ActionButton size="hud" onClick={() => setHistoryOpen(false)}>
              Close history
            </ActionButton>
          </div>
          {historyOpen && <RevisionHistory key={JSON.stringify(state.historyFocus)} />}
        </div>
      </div>
      <div data-agent-hidden>
        <WorkshopToasts toaster={toaster} />
      </div>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        context={runtime}
        commands={commands}
        session={session}
      />
      <Dialog
        open={!!confirmation}
        onOpenChange={(open, details) => {
          if (!open) session.decide(false, details.event);
        }}
      >
        <DialogBackdrop className="shell-backdrop" data-agent-hidden />
        <DialogContent className="shell-confirm" data-session-confirm data-agent-hidden>
          <DialogTitle>
            Confirm action for {confirmation?.actor.name ?? confirmation?.actor.id}
          </DialogTitle>
          <DialogDescription>{confirmation?.label}</DialogDescription>
          <div className="shell-confirm-actions">
            <ActionButton onClick={(event) => session.decide(false, event.nativeEvent)}>
              Decline
            </ActionButton>
            <ActionButton
              tier={1}
              size="compact"
              tone="primary"
              onClick={(event) => session.decide(true, event.nativeEvent)}
            >
              Confirm
            </ActionButton>
          </div>
        </DialogContent>
      </Dialog>
    </WorkshopPanelContext.Provider>
  );
}

type ShellStage = (typeof stages)[number];

function renderSlot(panels: readonly PanelRegistration[], name: WorkshopSlot) {
  const items = panels.filter((panel) => "slot" in panel && panel.slot === name);
  return items.length ? items.map(({ id, component: Panel }) => <Panel key={id} />) : undefined;
}

const toolIcons: Readonly<Record<string, string>> = {
  Q: "↖",
  G: "✥",
  R: "⟳",
  S: "↗",
  P: "↥",
  D: "✎",
  A: "⊕",
  M: "⚑",
  C: "◇",
  K: "◇",
};

function ToolMark({ shortcut }: { shortcut: string }) {
  return (
    <span className="shell-tool-mark">
      <span aria-hidden="true">{toolIcons[shortcut] ?? "◇"}</span>
      <kbd>{shortcut}</kbd>
    </span>
  );
}

function InspectorSection({
  item,
  open,
  onOpenChange,
}: {
  item: Extract<PanelRegistration, { tab: InspectorTab }>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const Panel = item.component;
  const { state, store } = useWorkshopWindow();
  useEffect(() => {
    if (item.id !== "family-body-plan" || !open || !state.inspectorOpen) return;
    store.set({ bodyPlanOpen: true });
    return () => store.set({ bodyPlanOpen: false });
  }, [item.id, open, state.inspectorOpen, store]);
  const request = state.inspectorSection;
  const section = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (request?.id !== item.id || (item.tier === 3 && !open)) return;
    const target = section.current;
    const subsection =
      request.item && target
        ? [...target.querySelectorAll<HTMLElement>("[data-inspector-subsection]")].find(
            (entry) => entry.dataset["inspectorSubsection"] === request.item,
          )
        : undefined;
    if (subsection instanceof HTMLDetailsElement) subsection.open = true;
    const trigger = subsection?.querySelector<HTMLButtonElement>(
      ':scope > [data-slot="collapsible-trigger"][aria-expanded="false"]',
    );
    trigger?.click();
    const scroller = target?.closest<HTMLElement>(".shell-inspector");
    if (target && scroller) {
      const header = scroller.querySelector(".shell-inspector-top");
      const offset = header?.getBoundingClientRect().height ?? 0;
      scroller.scrollTop +=
        (subsection ?? target).getBoundingClientRect().top -
        scroller.getBoundingClientRect().top -
        offset;
    }
    if (!request.focus) return;
    const frame = requestAnimationFrame(() => {
      const content = subsection
        ? (subsection.querySelector('[data-slot="collapsible-panel"]') ?? subsection)
        : item.tier === 3
          ? target?.querySelector('[data-slot="collapsible-panel"]')
          : target;
      const first = content?.querySelector<HTMLElement>(
        '[role="combobox"]:not([disabled]), [role="slider"], input:not([type="hidden"]):not([hidden]):not([disabled]), [data-slot="button"]:not([disabled]), [data-slot="collapsible-trigger"]',
      );
      first?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [item.id, item.tier, request, open]);
  const content = <Panel key={request?.id === item.id ? request.item : undefined} />;
  const summary = item.summary?.(state);
  return (
    <div
      ref={section}
      data-inspector-section={item.id}
      data-section-tier={item.tier}
      data-body-card={item.tab === "body" || undefined}
    >
      {item.tier === 3 ? (
        <Collapsible id={item.id} className="core-section" open={open} onOpenChange={onOpenChange}>
          <h3>
            <CollapsibleTrigger aria-label={item.title} aria-description={summary}>
              {item.title}
              {summary && <span className="inspector-card-summary">{summary}</span>}
            </CollapsibleTrigger>
          </h3>
          <CollapsiblePanel>{content}</CollapsiblePanel>
        </Collapsible>
      ) : (
        <section aria-label={item.title}>
          {!item.hideTitle && <h3>{item.title}</h3>}
          {content}
        </section>
      )}
    </div>
  );
}

export function Inspector({
  state,
  store,
  session,
  panels,
  hidden,
  onResize,
}: {
  state: WindowState;
  store: WindowStore;
  session: WindowSession;
  panels: readonly PanelRegistration[];
  hidden: boolean;
  onResize?: (width: number) => void;
}) {
  const selection = state.document?.parts.find((entry) => entry.id === state.selection);
  const sections = visibleInspectorPanels(state, panels).sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0),
  );
  const tabs = stageTabs[state.stage].filter((entry) =>
    sections.some((item) => item.tab === entry),
  );
  const tab = tabs.find((entry) => entry === state.tab) ?? tabs[0];
  const scope = inspectorScope(tab);
  const part = scope === "part" ? selection : undefined;
  const label =
    scope === "part" ? (part?.label ?? "Parts") : (state.document?.label ?? "Character");
  const draft = state.inspect?.proposals.find((proposal) => proposal.status === "draft");
  const area = `${state.stage}:${tab}`;
  const request = state.inspectorSection;
  const [fold, setFold] = useState<{ area: string; request: typeof request; id: string | null }>({
    area,
    request,
    id: request?.id ?? null,
  });
  if (fold.area !== area || fold.request !== request)
    setFold({ area, request, id: request?.id ?? null });
  const scroller = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [area, part?.id, state.shapeMode]);
  useEffect(() => {
    const panel = scroller.current;
    if (!panel || !onResize) return;
    const observer = new ResizeObserver(() => {
      if (panel.offsetWidth) onResize(panel.offsetWidth);
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, [onResize]);
  return (
    <aside
      ref={scroller}
      className="shell-inspector"
      data-panel-interior
      aria-label="Inspector"
      hidden={hidden}
      data-shell-region
      tabIndex={-1}
    >
      <Tabs<InspectorTab>
        value={tab ?? null}
        onValueChange={(next) => {
          if (next) store.set({ tab: next, inspectorSection: null });
        }}
      >
        <div className="shell-inspector-top">
          <header data-inspector-scope={scope}>
            <small>
              {part
                ? state.selectionAuthor?.kind === "agent"
                  ? `${state.selectionAuthor.name ?? state.selectionAuthor.id} selected`
                  : "Your selection"
                : scope === "character"
                  ? "Whole character"
                  : "No part selected"}
            </small>
            <h2>
              {state.document && (scope === "character" || part) ? (
                <Popover>
                  <PopoverTrigger
                    aria-label={part ? "Rename selected part" : "Rename character"}
                    title="Click to rename"
                  >
                    {label}
                  </PopoverTrigger>
                  <PopoverContent className="shell-menu">
                    <PopoverTitle>{part ? "Rename part" : "Rename character"}</PopoverTitle>
                    <NameEdit
                      key={`${part?.id ?? state.document.id}:${label}`}
                      partId={part?.id}
                      label={label}
                      session={session}
                      store={store}
                      disabled={state.inspect?.access.mode !== "writable"}
                      pending={!!draft}
                    />
                  </PopoverContent>
                </Popover>
              ) : (
                label
              )}
            </h2>
          </header>
          <TabsList aria-label="Inspector tabs">
            {tabs.map((entry) => (
              <TabsTab key={entry} value={entry}>
                {tabNames[entry]}
              </TabsTab>
            ))}
          </TabsList>
          {renderSlot(panels, "tool")}
        </div>
        {draft && <VisibleDraftChanges />}
        {tabs.map((entry) => (
          <TabsPanel key={entry} value={entry}>
            {tab === entry && renderSections(entry)}
          </TabsPanel>
        ))}
      </Tabs>
    </aside>
  );

  function renderSections(entry: InspectorTab) {
    return sections.map((item) => {
      if (item.tab !== entry) return null;
      const initial = sections.find(
        (entry) => entry.tab === item.tab && entry.defaultOpen?.includes(state.stage),
      );
      const open = (fold.id ?? initial?.id) === item.id;
      return (
        <InspectorSection
          key={item.id}
          item={item}
          open={open}
          onOpenChange={(next) => setFold({ area, request, id: next ? item.id : "" })}
        />
      );
    });
  }
}
