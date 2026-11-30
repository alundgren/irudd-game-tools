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
import {
  MenuCheckboxItem,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
} from "@ui-sdk/react/menu";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { createToaster } from "@ui-sdk/react/toast";
import type { DesktopApi } from "../shared/api.js";
import {
  type PanelRegistration,
  type WorkshopSlot,
  type PanelRegistry,
  workshopPanels,
} from "./panel-registry.js";
import { useWorkshopUpdates, WorkshopUpdateMessage } from "./workshop-updates.js";
import { RevisionHistory, activitySentence } from "./panels/timeline.js";
import { CommandPalette, shortcutText } from "./command-palette.js";
import { runCommand, type CommandRegistry } from "./commands.js";
import type { Editor } from "./editor.js";
import type { DisplayMode } from "./viewport.js";
import { Inspector } from "./inspector.js";
import { ShellHeader, StageContext, stageNames } from "./shell-header.js";
import { ActionDeck } from "./action-deck.js";
import { WorkshopViewport } from "./workshop-viewport.js";
import { WorkshopPanelContext } from "./workshop-context.js";
import { CorePanels } from "./panels/core-registration.js";
import { SelectionActions } from "./panels/core-parts.js";
import { StartFiles } from "./panels/start-files.js";
import { AgentPresence } from "./panels/agent-presence.js";
import { hasOpenModal, ProjectConfirmation } from "./project-confirmation.js";
import { FamilyPanels } from "./panels/family-registration.js";
import { OperationStrip } from "./ui/action-progress.js";
import { disabledWith, ActionButton, MenuButton } from "./ui/controls.js";
import { WorkshopBanner, WorkshopStatus, WorkshopToasts } from "./ui/feedback.js";
import type { ActionSource, WindowSession } from "./window-session.js";
import {
  activeDraft,
  stages,
  type Stage,
  type WindowState,
  type WindowStore,
} from "./window-state.js";
import { sculptTools, transformTools } from "./workshop-commands.js";

export { Inspector } from "./inspector.js";
export { useWorkshopWindow } from "./workshop-context.js";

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
  const editorRef = useRef<Editor | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const onEditor = useCallback((instance: Editor | null) => {
    editorRef.current = instance;
    setEditor(instance);
  }, []);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const historyOpen = state.historyFocus !== null;
  const checkingFile = useRef(false);
  useEffect(() => {
    if (checkingFile.current && !state.checkFileOpen && state.stage === "export")
      document.getElementById("check-file")?.focus();
    checkingFile.current = state.checkFileOpen;
  }, [state.checkFileOpen, state.stage]);
  const setHistoryOpen = (open: boolean) => store.set({ historyFocus: open ? {} : null });
  const deck = useRef<HTMLDivElement>(null);
  const [deckHeight, setDeckHeight] = useState(0);
  const [inspectorWidths, setInspectorWidths] = useState<
    Partial<Record<Stage, number | undefined>>
  >({});
  const [measuredInspectorWidth, setMeasuredInspectorWidth] = useState(320);
  const setInspectorWidth = (width: number | undefined) =>
    setInspectorWidths((current) => ({ ...current, [state.stage]: width }));
  const [toaster] = useState(() => createToaster());
  const update = useWorkshopUpdates(api);
  const previousControl = useRef(state.control);
  const previousActivity = useRef<WindowState["session"]>(null);
  const activeStage = state.stage;
  const transformTool = transformTools.find(({ tool }) => tool === state.tool) ?? transformTools[0];
  const sculptTool = sculptTools.find(({ label }) => label === state.shapeMode) ?? sculptTools[0];
  const draft = activeDraft(state);
  useLayoutEffect(() => {
    if (!state.chatOpen || !deck.current) {
      setDeckHeight(0);
      return;
    }
    const view = deck.current;
    const measure = () => {
      const bottom = view.closest(".shell-workspace")?.getBoundingClientRect().bottom;
      if (bottom !== undefined) setDeckHeight(Math.ceil(bottom - view.getBoundingClientRect().top));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    measure();
    return () => observer.disconnect();
  }, [state.chatOpen, draft, state.stage, state.checkFileOpen]);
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
      if (
        event.defaultPrevented ||
        event.isComposing ||
        !session.isTrusted(event) ||
        (hasOpenModal() && !paletteRef.current)
      )
        return;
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
      const popupOpen =
        hasOpenModal() ||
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
      if (
        key === "b" &&
        active &&
        !mod &&
        !event.altKey &&
        !event.shiftKey &&
        !paletteRef.current &&
        !popupOpen &&
        !state.session?.pendingConfirm &&
        !state.checkFileOpen &&
        (activeDraft(state) || (state.stage === "refine" && state.editComparison))
      ) {
        event.preventDefault();
        if (!event.repeat) {
          currentEditor?.peekDraft("keyboard", true);
          store.set({ comparingCurrent: true });
        }
        return;
      }
      if (paletteRef.current) {
        if (mod && ["n", "o", "s"].includes(key)) event.preventDefault();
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
      if (event.key === "Escape") {
        if (paletteRef.current || state.session?.pendingConfirm || popupOpen) return;
        if (currentEditor?.viewport.cancelDetailPlacement()) {
          event.preventDefault();
          return;
        }
        if (state.proposalReviewOwner) store.set({ proposalReviewOwner: null });
        else if (state.chatOpen) store.set({ chatOpen: false });
        else if (state.historyFocus) store.set({ historyFocus: null });
        else if (state.checkFileOpen) store.set({ checkFileOpen: false });
        else currentEditor?.closePreview();
        return;
      }
      if (state.session?.pendingConfirm) return;
      const viewportFocused =
        target instanceof HTMLElement && target.closest("[data-shell-keymap='viewport']");
      const viewportKeys =
        active && !popupOpen && !state.checkFileOpen && (viewportFocused || viewportHovered);
      const bracket = key === "{" ? "[" : key === "}" ? "]" : key;
      if (
        viewportKeys &&
        key === "v" &&
        event.shiftKey &&
        !mod &&
        !event.altKey &&
        currentEditor &&
        state.stage !== "start" &&
        !state.checkFileOpen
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
        !state.checkFileOpen &&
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
            (!shortcutStage || (!state.checkFileOpen && state.stage === shortcutStage)) &&
            (!viewportShortcut || viewportKeys) &&
            (group !== "selection" ||
              (active &&
                !popupOpen &&
                !!state.selection &&
                !state.checkFileOpen &&
                state.stage !== "start")),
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
  const showingCharacter = activeStage !== "start";
  const confirmation = state.session?.pendingConfirm;
  function commandButton(
    id: string,
    label?: ReactNode,
    selected?: boolean,
    inToolbar?: boolean,
    accessibleName?: string,
  ) {
    const command = commands.find((item) => item.id === id);
    if (!command) return null;
    const reason = command.unavailable?.(runtime);
    const name = accessibleName ?? command.label;
    return (
      <ActionButton
        key={id}
        {...(inToolbar ? { render: <ToolbarButton /> } : {})}
        id={id}
        size="hud"
        yoursOnly={command.exposure === "person"}
        aria-label={name}
        aria-keyshortcuts={command.viewportShortcut ? command.shortcut : undefined}
        aria-pressed={selected}
        {...disabledWith(reason)}
        title={
          reason ??
          [
            name,
            command.shortcut ? shortcutText(command.shortcut) : undefined,
            command.exposure === "person" ? "Only you" : undefined,
          ]
            .filter(Boolean)
            .join(" · ")
        }
        onClick={(event) =>
          void runCommand(command, runtime, session, { event: event.nativeEvent })
        }
      >
        {label ?? command.label}
      </ActionButton>
    );
  }

  function chooseRailCommand(id: string, source: ActionSource) {
    const command = commands.find((entry) => entry.id === id);
    if (command) void runCommand(command, runtime, session, source);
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
        <ShellHeader
          state={state}
          store={store}
          session={session}
          editor={editor}
          name={name}
          update={update}
          setPaletteOpen={setPaletteOpen}
          setHistoryOpen={setHistoryOpen}
          commandButton={commandButton}
        />
        <StageContext runtime={runtime} commands={commands} commandButton={commandButton} />
        <WorkshopUpdateMessage update={update} session={session} />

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
                <RailToolMenu
                  label="Transform tools"
                  tools={transformTools}
                  current={transformTool}
                  selected={state.shapeMode === "Select" ? transformTool.id : null}
                  onChoose={chooseRailCommand}
                />
                {activeStage === "refine" &&
                  (slot("toolRail") ?? (
                    <RailToolMenu
                      label="Sculpt tools"
                      tools={sculptTools}
                      current={sculptTool}
                      selected={state.shapeMode === sculptTool.label ? sculptTool.id : null}
                      onChoose={chooseRailCommand}
                    />
                  ))}
                <MenuButton
                  inToolbar
                  label="Workshop panels"
                  menu={{}}
                  text={<span aria-hidden="true">▤</span>}
                >
                  <MenuCheckboxItem
                    value="outliner-toggle"
                    label="Outliner"
                    aria-keyshortcuts="O"
                    checked={state.outlinerOpen}
                    closeOnSelect
                    onCheckedChange={(_, source) => chooseRailCommand("outliner-toggle", source)}
                  >
                    <MenuItemIndicator />
                    <span>Outliner</span>
                    <kbd aria-hidden="true">O</kbd>
                  </MenuCheckboxItem>
                  <MenuCheckboxItem
                    value="inspector-toggle"
                    label="Inspector"
                    aria-keyshortcuts="I"
                    checked={state.inspectorOpen}
                    closeOnSelect
                    onCheckedChange={(_, source) => chooseRailCommand("inspector-toggle", source)}
                  >
                    <MenuItemIndicator />
                    <span>Inspector</span>
                    <kbd aria-hidden="true">I</kbd>
                  </MenuCheckboxItem>
                </MenuButton>
              </>
            )}
          </Toolbar>
          <main id="workshop" className="shell-stage-view">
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
                data-file-check={state.checkFileOpen || undefined}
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
                  <StartFiles>{slot("startFiles")}</StartFiles>
                </div>
                <div
                  className="shell-outliner"
                  data-panel-interior
                  hidden={!state.outlinerOpen || activeStage === "start"}
                >
                  {slot("outliner")}
                </div>
                <WorkshopBanner banner={state.banner} dismiss={() => store.set({ banner: null })} />
                {state.checkFileOpen && slot("checkFile")}
                {showingCharacter && (
                  <ActionDeck
                    runtime={runtime}
                    session={session}
                    commands={commands}
                    deckRef={deck}
                    draft={!!draft}
                    slot={slot}
                  />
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
                tools={slot("tool")}
                exportResult={activeStage === "export" ? slot("exportResult") : null}
              />
              <div
                className="shell-chat"
                data-panel-interior
                style={
                  deckHeight
                    ? {
                        bottom: deckHeight + 12,
                        maxBlockSize: `min(76vh, calc(100% - var(--chat-top) - ${deckHeight + 12}px))`,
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
                <div className="shell-chat-content">
                  {!name && (
                    <ActionButton
                      yoursOnly
                      onClick={() => {
                        store.set({ chatOpen: false, accessRequested: true });
                      }}
                    >
                      Connect Claude Code / Codex
                    </ActionButton>
                  )}
                  {slot("chat")}
                </div>
              </div>
            </div>
          </main>
        </div>

        <footer
          className="shell-console"
          data-shell-region
          tabIndex={-1}
          aria-label="Workshop console"
        >
          {slot("timeline")}
          <div className="shell-console-prompt">
            <AgentPresence participants={participants} connected={connected}>
              {slot("presenceMenu")}
            </AgentPresence>
            {commandButton(
              "chat",
              <>
                <span className="shell-prompt-symbol" aria-hidden="true">
                  ›
                </span>{" "}
                {name ? `Ask ${name}…` : "Open agent chat"}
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
      <ProjectConfirmation api={api} editor={editor} store={store} />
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

type RailTool = { id: string; label: string; shortcut: string };

function RailToolMenu({
  label,
  tools,
  current,
  selected,
  onChoose,
}: {
  label: string;
  tools: readonly RailTool[];
  current: RailTool;
  selected: string | null;
  onChoose: (id: string, source: ActionSource) => void;
}) {
  return (
    <MenuButton
      inToolbar
      label={label}
      menu={{}}
      hint={`${current.label} (${current.shortcut})`}
      text={<ToolMark shortcut={current.shortcut} />}
    >
      <MenuRadioGroup aria-label={label} value={selected} onValueChange={onChoose}>
        {tools.map(({ id, label, shortcut }) => (
          <MenuRadioItem
            key={id}
            value={id}
            label={label}
            aria-keyshortcuts={shortcut}
            closeOnSelect
          >
            <MenuItemIndicator />
            <span>{label}</span>
            <kbd aria-hidden="true">{shortcut}</kbd>
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </MenuButton>
  );
}

function ToolMark({ shortcut }: { shortcut: string }) {
  return (
    <span className="shell-tool-mark" aria-hidden="true">
      {toolIcons[shortcut] ?? "◇"}
    </span>
  );
}
