import { humanAdultId } from "@irudd/character/human";
import {
  createContext,
  useCallback,
  useContext,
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
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { createToaster } from "@ui-sdk/react/toast";
import type { DesktopApi } from "../shared/api.js";
import {
  type PanelRegistration,
  type WorkshopSlot,
  type PanelRegistry,
  workshopPanels,
} from "./panel-registry.js";
import { DraftChanges, NameEdit } from "./draft-fields.js";
import { CommandPalette } from "./command-palette.js";
import { runCommand, type CommandContext, type CommandRegistry } from "./commands.js";
import { mountEditor, type Editor } from "./editor.js";
import {
  LegacyAgents,
  LegacyCharacter,
  LegacyChat,
  LegacyDialog,
  LegacyDisplay,
  LegacyExportControls,
  LegacyHistory,
  LegacyLaunch,
  LegacyLibrary,
  LegacyOutliner,
  LegacyPanels,
  LegacyProject,
  LegacyProposals,
  LegacyStudies,
} from "./legacy-panels.js";
import { ActionButton } from "./ui/controls.js";
import { DraftBar, PresenceChip, WorkshopToasts } from "./ui/feedback.js";
import type { WindowSession } from "./window-session.js";
import {
  isStage,
  stages,
  stageTabs,
  type InspectorTab,
  type WindowState,
  type WindowStore,
} from "./window-state.js";
import { fillSteering, sculptTools, transformTools } from "./workshop-commands.js";

const stageNames = {
  start: "Start",
  draft: "Draft",
  refine: "Refine",
  test: "Test",
  export: "Export",
};
const tabNames: Record<InspectorTab, string> = {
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

type PanelContext = CommandContext & {
  registry: CommandRegistry;
  panels: PanelRegistry;
  session: WindowSession;
};
const context = createContext<PanelContext | null>(null);

export function useWorkshopWindow(): PanelContext {
  const value = useContext(context);
  if (!value) throw new Error("Mount workshop panels inside WorkshopWindow.");
  return value;
}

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
  const viewportRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [inspectorWidth, setInspectorWidth] = useState(364);
  const [toaster] = useState(() => createToaster());
  const previousControl = useRef(state.control);
  const activeStage = state.stage;
  const offerStage = useCallback(
    (label: string, stage: ShellStage) => {
      toaster(label, {
        action: {
          label: `Go to ${stageNames[stage]}`,
          onAction: (_event, details) => {
            if (details.source === "agent" || !session.isTrusted(_event)) return;
            document.getElementById("tab-workshop")?.click();
            store.switchStage(stage);
          },
        },
      });
    },
    [session, store, toaster],
  );
  const runtime = { state, store, editor, registry, panels: panelRegistry, session, offerStage };

  useEffect(() => {
    if (previousControl.current === "agent" && state.control === "person")
      toaster("You have the camera", { type: "info", data: { author: "person" } });
    previousControl.current = state.control;
  }, [state.control, toaster]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    let canceled = false;
    queueMicrotask(() => {
      if (canceled) return;
      const instance = mountEditor(api, viewport, store, session);
      editorRef.current = instance;
      setEditor(instance);
      void instance.ready.catch((error: unknown) => {
        if (!canceled) store.set({ status: String(error) });
      });
    });
    return () => {
      canceled = true;
      editorRef.current?.dispose();
      editorRef.current = null;
    };
  }, [api, session, store]);

  const paletteRef = useRef(paletteOpen);
  useLayoutEffect(() => {
    paletteRef.current = paletteOpen;
  }, [paletteOpen]);

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || !session.isTrusted(event)) return;
      const state = store.read();
      const currentEditor = editorRef.current;
      const target = event.target;
      const active =
        !(target instanceof Element) ||
        !target.closest("input, textarea, select, [contenteditable=true]");
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && (key === "k" || (event.shiftKey && key === "p"))) {
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (event.altKey && !mod) {
        const stage = stages[Number(key) - 1];
        if (stage) {
          event.preventDefault();
          document.getElementById("tab-workshop")?.click();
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
        if (
          paletteRef.current ||
          state.session?.pendingConfirm ||
          document.querySelector("dialog[open]")
        )
          return;
        if (state.chatOpen) store.set({ chatOpen: false });
        else if (state.libraryOpen) document.getElementById("tab-workshop")?.click();
        else currentEditor?.closePreview();
        return;
      }
      if (paletteRef.current || state.session?.pendingConfirm) return;
      const viewportFocused =
        target instanceof HTMLElement && target.closest("[data-shell-keymap='viewport']");
      if (active && viewportFocused && key === "?" && !mod && !event.altKey) {
        setPaletteOpen(true);
        return;
      }
      const chord = `${mod ? "mod+" : ""}${event.altKey ? "alt+" : ""}${event.shiftKey ? "shift+" : ""}${key === " " ? "space" : key}`;
      const command = registry
        .read()
        .find(
          ({ shortcut, viewportShortcut }) =>
            shortcut?.toLowerCase() === chord && (!viewportShortcut || (active && viewportFocused)),
        );
      if (!command || (!active && !mod)) return;
      event.preventDefault();
      void runCommand(command, { state, store, editor: currentEditor, offerStage }, session, {
        event,
      });
    }
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [offerStage, registry, session, store]);

  const participants =
    state.session?.participants.filter(({ actor }) => actor.kind === "agent") ?? [];
  const connected = participants.find(({ status }) => status !== "offline");
  const name = connected?.actor.name ?? connected?.actor.id;
  const draft = state.inspect?.proposals.find((proposal) => proposal.status === "draft");
  const playing = activeStage === "test";
  const showingCharacter = activeStage !== "start" && !state.libraryOpen;
  const confirmation = state.session?.pendingConfirm;
  const deck = commands
    .filter((entry) => entry.stage === activeStage && entry.deck)
    .sort((left, right) => (left.deck?.order ?? 0) - (right.deck?.order ?? 0));
  const primaryMove = deck.find((entry) => entry.deck?.primary) ?? deck[0];

  function commandButton(id: string, label?: string, selected?: boolean) {
    const command = commands.find((item) => item.id === id);
    if (!command) return null;
    return (
      <ActionButton
        key={id}
        id={id}
        size="hud"
        yoursOnly={command.exposure === "person"}
        {...(command.legacy ? { "data-agent-hidden": "" } : {})}
        aria-label={command.label}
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
        {commandButton("undo")}
        {commandButton("redo")}
        <ActionButton size="hud" onClick={() => setHistoryOpen(true)}>
          Revision history
        </ActionButton>
      </>
    );
  }

  return (
    <context.Provider value={runtime}>
      <div className="workshop-shell" data-stage={activeStage}>
        <header
          className="shell-header"
          data-shell-region
          tabIndex={-1}
          aria-label="Workshop navigation"
        >
          <div className="shell-brand" aria-label="Irudd Workshop">
            Irudd<span>Workshop</span>
          </div>
          <div className="shell-characters">
            <select id="document" aria-label="Character" data-agent-hidden />
            <details className="shell-character-menu" data-agent-hidden>
              <summary aria-label="Character and file actions">⋯</summary>
              <div className="shell-menu">
                <LegacyProject />
                <LegacyCharacter />
                <button id="tab-library" type="button" aria-selected={state.libraryOpen}>
                  Open library
                </button>
                <span id="update" className="update" hidden />
                {slot("characterMenu")}
                {draft && historyActions()}
              </div>
            </details>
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
              document.getElementById("tab-workshop")?.click();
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
            <ActionButton
              size="hud"
              data-agent-hidden
              aria-label="Command palette"
              onClick={() => setPaletteOpen(true)}
              title="Command palette (Ctrl+K)"
            >
              <span className="shell-command-glyph" aria-hidden="true">
                ⌕
              </span>
              <kbd>Ctrl K</kbd>
            </ActionButton>
            <Popover open={accessOpen} onOpenChange={setAccessOpen}>
              <PopoverTrigger
                id="workshop-access"
                aria-label="Workshop presence and access"
                className="shell-presence"
                data-agent-hidden
              >
                <PresenceChip author="person" name="You" />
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
                        void editor?.setAgentPolicy(!state.inspect?.policy.agentDirectEdit);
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
                <LegacyAgents />
                {slot("presenceMenu")}
              </PopoverContent>
            </Popover>
            {!draft && (
              <ShellMenu label="Edit history" text="↶" hiddenFromAgent>
                {historyActions()}
              </ShellMenu>
            )}
          </div>
        </header>

        <div className="shell-body">
          <nav
            className="shell-tool-rail"
            aria-label="Workshop tools"
            data-shell-region
            tabIndex={-1}
          >
            {showingCharacter && state.document && (
              <>
                <ShellMenu
                  label="Transform tools"
                  text={transformTools.find(({ tool }) => tool === state.tool)?.shortcut ?? "Q"}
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
                      label="Sculpt tools"
                      text={
                        sculptTools.find(({ label }) => label === state.shapeMode)?.shortcut ?? "P"
                      }
                    >
                      {sculptTools.map(({ id, label }) =>
                        commandButton(id, undefined, state.shapeMode === label),
                      )}
                    </ShellMenu>
                  ))}
                <ShellMenu label="Workshop panels" text="▤">
                  {commandButton("outliner-toggle", "Outliner", state.outlinerOpen)}
                  {commandButton("inspector-toggle", "Inspector", state.inspectorOpen)}
                </ShellMenu>
              </>
            )}
          </nav>
          <main id="workshop" className="shell-stage-view" hidden={state.libraryOpen}>
            <div
              id="stage-view"
              className="shell-workspace"
              role="tabpanel"
              aria-label={`${stageNames[activeStage]} workspace`}
              data-inspector-width={inspectorWidth}
              data-inspector={showingCharacter && state.inspectorOpen ? "open" : "closed"}
            >
              <section
                className="viewport-wrap shell-viewport"
                data-shell-region
                data-shell-keymap="viewport"
                tabIndex={-1}
                aria-label={activeStage === "start" ? "Launchpad" : "Viewport area"}
              >
                <div
                  id="viewport"
                  className="viewport"
                  ref={viewportRef}
                  tabIndex={activeStage === "start" ? -1 : 0}
                  aria-label="Character viewport"
                  aria-hidden={activeStage === "start" || undefined}
                />
                {showingCharacter && (
                  <div className="shell-view-finish" key={activeStage} aria-hidden="true" />
                )}
                <div className="shell-hud" hidden={activeStage === "start"}>
                  <div className="shell-crumb">
                    {state.document?.label ?? "Workshop"} <span>›</span> {stageNames[activeStage]}
                  </div>
                  <div className="shell-view-controls" aria-label="Viewport controls">
                    <div hidden data-agent-hidden>
                      <LegacyDisplay />
                    </div>
                    {commandButton("display", "Shading")}
                    <ShellMenu label="Camera angles" text="Camera">
                      {[
                        ["front", "F"],
                        ["side", "S"],
                        ["back", "B"],
                        ["threequarter", "¾"],
                        ["portrait", "P"],
                      ].map(([angle, key]) => commandButton(`camera-${angle}`, key))}
                    </ShellMenu>
                    {commandButton("focus-selection", "Focus")}
                    {slot("viewToolbar")}
                  </div>
                </div>
                <div
                  className="shell-launchpad"
                  data-panel-interior
                  hidden={activeStage !== "start"}
                >
                  <h1>Start a character</h1>
                  <div className="shell-launch-actions" data-agent-hidden>
                    <LegacyLaunch />
                    <button
                      type="button"
                      onClick={() => {
                        const starter = document.querySelector<HTMLSelectElement>("#start");
                        if (starter) {
                          starter.value = "workshop-form/seed";
                          starter.dispatchEvent(new Event("change"));
                        }
                      }}
                    >
                      Figure or hybrid
                    </button>
                  </div>
                  <div id="start-studies" data-agent-hidden tabIndex={-1}>
                    <LegacyStudies />
                  </div>
                  {slot("launchpad")}
                </div>
                {slot("viewportOverlay")}
                <div
                  className="shell-outliner"
                  hidden={!state.outlinerOpen || activeStage === "start"}
                >
                  <div data-agent-hidden>
                    <LegacyOutliner />
                  </div>
                  {slot("outliner")}
                </div>
                {showingCharacter && state.control === "agent" && name && (
                  <div className="shell-handoff" role="status">
                    {name} has the camera · move to take it back
                  </div>
                )}
                {showingCharacter && state.selection && (
                  <div className="shell-selection">
                    <span>Your selection</span>
                    {state.document?.parts.find((part) => part.id === state.selection)?.label ??
                      state.selection}
                  </div>
                )}
                <div id="banner" className="banner" hidden data-agent-hidden />
                <div data-agent-hidden>
                  <LegacyDialog />
                </div>
                {showingCharacter && (
                  <div className="shell-deck">
                    {slot("draft") ??
                      (draft ? (
                        <DraftBar
                          title="Draft"
                          author={draft.author.name ?? draft.author.id}
                          summary={draft.summary}
                          onAccept={(event) => {
                            if (session.isTrusted(event.nativeEvent))
                              void editor?.acceptDraft(draft.id, draft.version);
                          }}
                          onAdjust={() => {
                            store.set({ chatOpen: true });
                            fillSteering("");
                          }}
                          discardAgentHidden
                          onDiscard={(event) => {
                            if (session.isTrusted(event.nativeEvent))
                              void editor?.discardDraft(draft.id);
                          }}
                          menu={<DraftMenu draft={draft} editor={editor} session={session} />}
                        />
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
                            return (
                              <ActionButton
                                key={command.id}
                                tier={1}
                                {...(command === primaryMove ? { tone: "primary" } : {})}
                                yoursOnly={command.exposure === "person"}
                                {...(command.legacy ? { "data-agent-hidden": "" } : {})}
                                disabled={!!reason}
                                title={reason ?? command.shortcut}
                                onClick={(event) =>
                                  void runCommand(command, runtime, session, {
                                    event: event.nativeEvent,
                                  })
                                }
                              >
                                {label}
                              </ActionButton>
                            );
                          })}
                        </div>
                      ))}
                  </div>
                )}
              </section>
              {showingCharacter && state.inspectorOpen && (
                <div
                  className="shell-inspector-resize"
                  role="separator"
                  tabIndex={0}
                  aria-label="Inspector width"
                  aria-orientation="vertical"
                  aria-valuemin={320}
                  aria-valuemax={480}
                  aria-valuenow={inspectorWidth}
                  data-agent-hidden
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
                    setInspectorWidth((width) =>
                      Math.min(480, Math.max(320, width + (event.key === "ArrowLeft" ? 8 : -8))),
                    );
                  }}
                />
              )}
              <Inspector
                state={state}
                store={store}
                session={session}
                panels={panels}
                showAccess={(event) => {
                  if (session.isTrusted(event)) setAccessOpen(true);
                }}
                hidden={!showingCharacter || !state.inspectorOpen}
              />
            </div>
          </main>
          <div className="shell-library-return" hidden={!state.libraryOpen} data-agent-hidden>
            <button id="tab-workshop" type="button" aria-selected={!state.libraryOpen}>
              Return to {stageNames[activeStage]}
            </button>
          </div>
          <div data-agent-hidden className="shell-library">
            <LegacyLibrary />
          </div>
          <div
            className="shell-chat"
            hidden={!state.chatOpen}
            aria-label={name ? `Chat with ${name}` : "Agent chat"}
          >
            <div className="shell-drawer-heading">
              <strong>{name ? `Chat with ${name}` : "Agent chat"}</strong>
              <ActionButton size="hud" onClick={() => store.set({ chatOpen: false })}>
                Close chat
              </ActionButton>
            </div>
            <div data-agent-hidden>
              <LegacyChat />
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
          {slot("timeline") ?? <Timeline state={state} />}
          <ActionButton
            id="console-prompt"
            data-agent-hidden
            hidden={!!draft && showingCharacter}
            onClick={() => {
              store.set({ chatOpen: true });
              fillSteering("");
            }}
          >
            <span className="shell-prompt-symbol" aria-hidden="true">
              ›
            </span>{" "}
            {name ? `Ask ${name}…` : "Open agent chat"} <kbd>/</kbd>
          </ActionButton>
          <span id="status" role="status">
            {state.status}
          </span>
          <span id="status-right" hidden />
        </footer>

        <div className="shell-history" hidden={!historyOpen} data-agent-hidden>
          <div className="shell-drawer-heading">
            <strong>Revision history</strong>
            <ActionButton size="hud" onClick={() => setHistoryOpen(false)}>
              Close history
            </ActionButton>
          </div>
          <LegacyHistory />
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
    </context.Provider>
  );
}

type ShellStage = (typeof stages)[number];

function renderSlot(panels: readonly PanelRegistration[], name: WorkshopSlot) {
  const items = panels.filter((panel) => "slot" in panel && panel.slot === name);
  return items.length ? items.map(({ id, component: Panel }) => <Panel key={id} />) : undefined;
}

function ShellMenu({
  label,
  text,
  children,
  hiddenFromAgent,
}: {
  label: string;
  text: string;
  children: ReactNode;
  hiddenFromAgent?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={label}
        title={label}
        className="shell-menu-trigger"
        {...(hiddenFromAgent ? { "data-agent-hidden": "" } : {})}
      >
        {text}
      </PopoverTrigger>
      <PopoverContent
        className="shell-menu shell-control-menu"
        aria-label={label}
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest("button")) setOpen(false);
        }}
        {...(hiddenFromAgent ? { "data-agent-hidden": "" } : {})}
      >
        <PopoverTitle data-workshop-sr-only>{label}</PopoverTitle>
        {children}
      </PopoverContent>
    </Popover>
  );
}

function InspectorSection({
  item,
  stage,
}: {
  item: Extract<PanelRegistration, { tab: InspectorTab }>;
  stage: ShellStage;
}) {
  const Panel = item.component;
  return item.tier === 3 ? (
    <details key={stage} open={item.defaultOpen?.includes(stage)}>
      <summary>{item.title}</summary>
      <Panel />
    </details>
  ) : (
    <section aria-label={item.title}>
      <h3>{item.title}</h3>
      <Panel />
    </section>
  );
}

const draftActions = [
  ["alternate", "Keep as alternate", false],
  ["compare", "Compare side by side", false],
  ["inspect", "Inspect game export", false],
  ["earlier", "Earlier proposals", false],
  ["export", "Export refinement", true],
  ["import", "Import refinement", true],
] as const;

function DraftMenu({
  draft,
  editor,
  session,
}: {
  draft: import("@irudd/document").Proposal;
  editor: Editor | null;
  session: WindowSession;
}) {
  const [comparison, setComparison] = useState<readonly [string, string]>();
  useEffect(
    () => () => {
      comparison?.forEach((url) => URL.revokeObjectURL(url));
    },
    [comparison],
  );
  return (
    <>
      <ShellMenu label="Draft options" text="⋯" hiddenFromAgent>
        {draftActions.map(([action, label, yoursOnly]) => (
          <ActionButton
            key={action}
            tier={3}
            yoursOnly={yoursOnly}
            disabled={action === "earlier" && draft.version < 2}
            onClick={(event) => {
              if (!editor || !session.isTrusted(event.nativeEvent)) return;
              if (action === "compare") {
                void editor.compareDraft(draft.id).then((images) => {
                  if (!images) return;
                  const url = (bytes: Uint8Array) =>
                    URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
                  setComparison([url(images[0]), url(images[1])]);
                });
              } else {
                void editor.draftAction(draft.id, draft.version, action);
              }
            }}
          >
            {label}
          </ActionButton>
        ))}
      </ShellMenu>
      <Dialog
        open={!!comparison}
        onOpenChange={(open) => {
          if (!open) setComparison(undefined);
        }}
      >
        <DialogBackdrop className="shell-backdrop" />
        <DialogContent className="shell-comparison">
          <DialogTitle>Compare draft</DialogTitle>
          {comparison && (
            <div>
              <figure>
                <img src={comparison[0]} alt="Current character" />
                <figcaption>Current</figcaption>
              </figure>
              <figure>
                <img src={comparison[1]} alt="Draft character" />
                <figcaption>Draft</figcaption>
              </figure>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Inspector({
  state,
  store,
  session,
  panels,
  showAccess,
  hidden,
}: {
  state: WindowState;
  store: WindowStore;
  session: WindowSession;
  panels: readonly PanelRegistration[];
  showAccess: (event: Event) => void;
  hidden: boolean;
}) {
  const part = state.document?.parts.find((entry) => entry.id === state.selection);
  const label = part?.label ?? state.document?.label ?? "Character";
  const tabs: readonly InspectorTab[] = [...stageTabs[state.stage], "all"];
  const tab = tabs.includes(state.tab) ? state.tab : "all";
  const draft = state.inspect?.proposals.find((proposal) => proposal.status === "draft");
  const available: readonly InspectorTab[] = stageTabs[state.stage];
  const sections = panels.filter(
    (item) =>
      "tab" in item &&
      available.includes(item.tab) &&
      (!item.partKinds || (part && item.partKinds.includes(part.shape))),
  );
  return (
    <aside
      className="shell-inspector"
      data-panel-interior
      aria-label="Inspector"
      hidden={hidden}
      data-shell-region
      tabIndex={-1}
    >
      <header>
        <small>
          {part ? "Your selection" : "Character"}
          <ActionButton
            tier={3}
            data-agent-hidden
            className="shell-policy"
            onClick={(event) => showAccess(event.nativeEvent)}
          >
            {state.inspect?.policy.agentDirectEdit ? "Direct edits" : "Draft review"}
          </ActionButton>
        </small>
        <h2>{label}</h2>
      </header>
      {renderSlot(panels, "tool")}
      {draft && <DraftChanges draft={draft} document={state.document} />}
      <Tabs<InspectorTab>
        value={tab}
        onValueChange={(next) => {
          if (next) store.set({ tab: next });
        }}
      >
        <TabsList aria-label="Inspector tabs">
          {tabs.map((entry) => (
            <TabsTab key={entry} value={entry}>
              {entry === "body" && state.document?.generation?.generator === humanAdultId
                ? "Body"
                : tabNames[entry]}
            </TabsTab>
          ))}
        </TabsList>
        {tabs.map((entry) => (
          <TabsPanel key={entry} value={entry}>
            {(entry === "part" || entry === "all") && state.document && (
              <NameEdit
                key={`${part?.id ?? state.document.id}:${label}`}
                partId={part?.id}
                label={label}
                session={session}
                store={store}
                disabled={state.inspect?.access.mode !== "writable"}
                pending={!!draft}
              />
            )}
            {tab === entry &&
              sections.map((item) => {
                if (!("tab" in item) || (entry !== "all" && item.tab !== entry)) return null;
                return <InspectorSection key={item.id} item={item} stage={state.stage} />;
              })}
          </TabsPanel>
        ))}
      </Tabs>
      <div className="shell-legacy-inspector" data-legacy-active={tab} data-agent-hidden>
        <LegacyPanels />
        <section data-legacy-tab="export">
          <LegacyExportControls />
        </section>
        <section data-legacy-tab="library">
          <button type="button" onClick={() => document.getElementById("tab-library")?.click()}>
            Open library
          </button>
        </section>
        <section data-legacy-tab="all">
          <LegacyProposals />
        </section>
      </div>
    </aside>
  );
}

function Timeline({ state }: { state: WindowState }) {
  const history = state.inspect?.history.slice(-12) ?? [];
  const activity =
    state.session?.activity.filter(({ actor }) => actor.kind === "agent").slice(-12) ?? [];
  const draft = state.inspect?.proposals.some(({ status }) => status === "draft");
  return (
    <div className="shell-timeline" aria-label="Workshop timeline">
      <div className="shell-lane">
        <span className="shell-lane-name">Edits</span>
        {history.map(({ revision, author, summary, kind }) => (
          <span
            key={revision}
            data-author={author.kind === "agent" ? "agent" : "person"}
            title={`Revision ${revision} · ${summary ?? kind}`}
          />
        ))}
        {draft && <span data-state="draft" title="Pending draft" />}
      </div>
      <div className="shell-lane">
        <span className="shell-lane-name">Agent</span>
        {activity.map(({ at, label, actor }, index) => (
          <span
            key={`${at}-${index}`}
            data-author="agent"
            title={`${actor.name ?? actor.id} · ${label}`}
          />
        ))}
      </div>
    </div>
  );
}
