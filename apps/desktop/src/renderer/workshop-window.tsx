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
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { createToaster } from "@ui-sdk/react/toast";
import type { DesktopApi } from "../shared/api.js";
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
import { ActionButton, TextField } from "./ui/controls.js";
import { DraftBar, PresenceChip, WorkshopToasts } from "./ui/feedback.js";
import type { ActionSource, WindowSession } from "./window-session.js";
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

export interface WindowPanels {
  launchpad?: ReactNode;
  viewToolbar?: ReactNode;
  viewportOverlay?: ReactNode;
  toolRail?: ReactNode;
  tool?: ReactNode;
  inspector?: Partial<Record<InspectorTab, ReactNode>>;
  outliner?: ReactNode;
  transport?: ReactNode;
  draft?: ReactNode;
  timeline?: ReactNode;
  chat?: ReactNode;
  presenceMenu?: ReactNode;
  characterMenu?: ReactNode;
}

type PanelContext = CommandContext & { registry: CommandRegistry; session: WindowSession };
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
  panels = {},
}: {
  api: DesktopApi;
  store: WindowStore;
  registry: CommandRegistry;
  session: WindowSession;
  panels?: WindowPanels;
}) {
  const state = useSyncExternalStore(store.subscribe, store.read);
  const commands = useSyncExternalStore(registry.subscribe, registry.read);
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
            if (details.source === "agent") return;
            document.getElementById("tab-workshop")?.click();
            store.switchStage(stage);
          },
        },
      });
    },
    [store, toaster],
  );
  const runtime = { state, store, editor, registry, session, offerStage };

  useEffect(() => {
    if (previousControl.current === "agent" && state.control === "person")
      toaster("You have the camera", { type: "info", data: { author: "person" } });
    previousControl.current = state.control;
  }, [state.control, toaster]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || editorRef.current) return;
    const instance = mountEditor(api, viewport, store, session);
    editorRef.current = instance;
    setEditor(instance);
    void instance.ready.catch((error: unknown) => store.set({ status: String(error) }));
  }, [api, session, store]);

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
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
        if (paletteOpen || state.session?.pendingConfirm || document.querySelector("dialog[open]"))
          return;
        if (state.chatOpen) store.set({ chatOpen: false });
        else if (state.libraryOpen) document.getElementById("tab-workshop")?.click();
        else editor?.closePreview();
        return;
      }
      if (paletteOpen || state.session?.pendingConfirm) return;
      const viewportFocused =
        target instanceof HTMLElement && target.closest("[data-shell-keymap='viewport']");
      if (active && viewportFocused && key === "?" && !mod && !event.altKey) {
        setPaletteOpen(true);
        return;
      }
      const chord = `${mod ? "mod+" : ""}${event.altKey ? "alt+" : ""}${event.shiftKey ? "shift+" : ""}${key === " " ? "space" : key}`;
      const command = commands.find(
        ({ shortcut, viewportShortcut }) =>
          shortcut?.toLowerCase() === chord && (!viewportShortcut || (active && viewportFocused)),
      );
      if (!command || (!active && !mod)) return;
      event.preventDefault();
      void runCommand(command, { state: store.read(), store, editor, offerStage }, session, {
        event,
      });
    }
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [commands, editor, offerStage, paletteOpen, session, state, store]);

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
    .sort((left, right) => (left.deck?.order ?? 0) - (right.deck?.order ?? 0))
    .slice(0, 3);
  const primaryMove = deck.find((entry) => entry.deck?.primary) ?? deck[0];

  function commandButton(id: string, label?: string) {
    const command = commands.find((item) => item.id === id);
    if (!command) return null;
    return (
      <ActionButton
        key={id}
        id={id}
        size="hud"
        yoursOnly={command.exposure === "person"}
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

  return (
    <context.Provider value={runtime}>
      <div className="workshop-shell" data-stage={activeStage}>
        <header
          className="shell-header"
          data-shell-region
          tabIndex={-1}
          aria-label="Workshop navigation"
        >
          <details className="shell-brand" data-agent-hidden>
            <summary title="Workshop settings">
              Irudd<span>Workshop</span>
            </summary>
            <div className="shell-menu">
              <span id="update" className="update" hidden />
              <button
                type="button"
                onClick={() => document.getElementById("workshop-access")?.click()}
              >
                Access settings
              </button>
            </div>
          </details>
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
                {panels.characterMenu}
              </div>
            </details>
          </div>
          <Tabs<ShellStage>
            value={activeStage}
            className="shell-stage-rail"
            onValueChange={(stage, details) => {
              if (details.source === "agent" || !isStage(stage)) {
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
              yoursOnly
              onClick={() => setPaletteOpen(true)}
              title="Command palette (Ctrl+K)"
            >
              <span className="shell-command-glyph" aria-hidden="true">
                ⌕
              </span>
              <span className="shell-palette-label">Commands</span>
              <kbd>Ctrl K</kbd>
            </ActionButton>
            <Popover>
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
                <p>Agents can look and point. You review draft edits and control direct access.</p>
                <LegacyAgents />
                {panels.presenceMenu}
              </PopoverContent>
            </Popover>
            <div className="shell-history-buttons" data-agent-hidden>
              {commandButton("undo")}
              {commandButton("redo")}
            </div>
          </div>
        </header>

        <div className="shell-body">
          <Toolbar
            className="shell-tool-rail"
            orientation="vertical"
            aria-label="Workshop tools"
            data-shell-region
            tabIndex={-1}
          >
            {transformTools.map(({ id, tool, label, shortcut }) => {
              const command = commands.find((item) => item.id === id);
              return (
                <ToolbarButton
                  key={id}
                  id={id}
                  aria-label={label}
                  aria-pressed={state.tool === tool && state.shapeMode === "Select"}
                  title={`${label} (${shortcut})`}
                  onClick={(event) => {
                    if (command)
                      void runCommand(command, runtime, session, { event: event.nativeEvent });
                  }}
                >
                  <span aria-hidden="true">{shortcut}</span>
                  <small>{label}</small>
                </ToolbarButton>
              );
            })}
            {panels.toolRail ??
              sculptTools.map(({ id, label, shortcut }) => {
                const command = commands.find((item) => item.id === id);
                return (
                  <ToolbarButton
                    key={id}
                    aria-label={label}
                    aria-pressed={state.shapeMode === label}
                    disabled={!state.document || activeStage === "start"}
                    title={`${label} (${shortcut})`}
                    onClick={(event) => {
                      if (command)
                        void runCommand(command, runtime, session, { event: event.nativeEvent });
                    }}
                  >
                    <span aria-hidden="true">{shortcut}</span>
                    <small>{id}</small>
                  </ToolbarButton>
                );
              })}
            <ToolbarButton
              aria-pressed={state.outlinerOpen}
              aria-label="Toggle outliner"
              title="Outliner (O)"
              onClick={() => store.set({ outlinerOpen: !state.outlinerOpen })}
            >
              <span aria-hidden="true">≡</span>
              <small>Parts</small>
            </ToolbarButton>
            <ToolbarButton
              aria-pressed={state.inspectorOpen}
              aria-label="Toggle inspector"
              title="Inspector (I)"
              onClick={() => store.set({ inspectorOpen: !state.inspectorOpen })}
            >
              <span aria-hidden="true">▤</span>
              <small>Inspect</small>
            </ToolbarButton>
          </Toolbar>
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
                <div className="shell-hud" hidden={activeStage === "start"}>
                  <div className="shell-crumb">
                    {state.document?.label ?? "Workshop"} <span>›</span> {stageNames[activeStage]}
                  </div>
                  <div className="shell-view-controls" aria-label="Viewport controls">
                    <div data-agent-hidden>
                      <LegacyDisplay />
                    </div>
                    {commandButton("display", "Shading")}
                    {commandButton("focus-selection", "Focus")}
                    {["front", "side", "back", "threequarter", "portrait"].map((angle) =>
                      commandButton(`camera-${angle}`),
                    )}
                    {panels.viewToolbar}
                  </div>
                </div>
                <div className="shell-launchpad" hidden={activeStage !== "start"}>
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
                  {panels.launchpad}
                </div>
                {panels.viewportOverlay}
                <div
                  className="shell-outliner"
                  hidden={!state.outlinerOpen || activeStage === "start"}
                >
                  <div data-agent-hidden>
                    <LegacyOutliner />
                  </div>
                  {panels.outliner}
                </div>
                {showingCharacter && state.control === "agent" && name && (
                  <div className="shell-handoff" role="status">
                    {name} has control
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
                    {panels.draft ??
                      (draft ? (
                        <DraftBar
                          title="Draft"
                          author={draft.author.name ?? draft.author.id}
                          summary={draft.summary}
                          onAccept={() => {
                            void editor?.acceptDraft(draft.id, draft.version);
                          }}
                          onAdjust={() => {
                            store.set({ chatOpen: true });
                            fillSteering("");
                          }}
                          discardYoursOnly
                          onDiscard={(event) => {
                            if (event.nativeEvent.isTrusted) void editor?.discardDraft(draft.id);
                          }}
                          menu={
                            <ActionButton
                              tier={3}
                              onClick={() => store.set({ inspectorOpen: true, tab: "all" })}
                            >
                              Draft details
                            </ActionButton>
                          }
                        />
                      ) : playing && panels.transport ? (
                        panels.transport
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
            {panels.chat}
          </div>
        </div>

        <footer
          className="shell-console"
          data-shell-region
          tabIndex={-1}
          aria-label="Workshop console"
        >
          {panels.timeline ?? (
            <Timeline state={state} onHistory={() => setHistoryOpen((open) => !open)} />
          )}
          <ActionButton
            id="console-prompt"
            yoursOnly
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
        onOpenChange={(open) => {
          if (!open) session.decide(false);
        }}
      >
        <DialogBackdrop className="shell-backdrop" data-agent-hidden />
        <DialogContent className="shell-confirm" data-session-confirm data-agent-hidden>
          <DialogTitle>
            Confirm action for {confirmation?.actor.name ?? confirmation?.actor.id}
          </DialogTitle>
          <DialogDescription>{confirmation?.label}</DialogDescription>
          <div className="shell-confirm-actions">
            <ActionButton onClick={() => session.decide(false)}>Decline</ActionButton>
            <ActionButton
              tier={1}
              size="compact"
              tone="primary"
              onClick={() => session.decide(true)}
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

function Inspector({
  state,
  store,
  session,
  panels,
  hidden,
}: {
  state: WindowState;
  store: WindowStore;
  session: WindowSession;
  panels: WindowPanels;
  hidden: boolean;
}) {
  const part = state.document?.parts.find((entry) => entry.id === state.selection);
  const label = part?.label ?? state.document?.label ?? "Character";
  const tabs: readonly InspectorTab[] = [...stageTabs[state.stage], "all"];
  const tab = tabs.includes(state.tab) ? state.tab : "all";
  const personOnly = state.inspect?.policy.agentDirectEdit
    ? "Direct edits allowed"
    : "Draft approval required";
  return (
    <aside
      className="shell-inspector"
      aria-label="Inspector"
      hidden={hidden}
      data-shell-region
      tabIndex={-1}
    >
      <header>
        <small>
          {part ? "Your selection" : "Character"} <span>{personOnly}</span>
        </small>
        <h2>{label}</h2>
      </header>
      {panels.tool}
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
              />
            )}
            {entry === "all"
              ? Object.entries(panels.inspector ?? {}).map(([key, node]) => (
                  <div key={key}>{node}</div>
                ))
              : panels.inspector?.[entry]}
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

function NameEdit({
  label,
  partId,
  disabled,
  session,
  store,
}: {
  label: string;
  partId: string | undefined;
  disabled: boolean;
  session: WindowSession;
  store: WindowStore;
}) {
  const [value, setValue] = useState(label);
  function rename(next: string, source: ActionSource) {
    const name = next.trim();
    const summary = partId ? "Rename part" : "Rename character";
    if (!name || name === label) return;
    return session
      .runEdit(
        (commit) =>
          commit(
            {
              type: "edit",
              summary,
              ops: [
                partId
                  ? { op: "part.rename", part: partId, label: name }
                  : { op: "document.label", label: name },
              ],
            },
            summary,
          ),
        source,
      )
      .catch((error: unknown) =>
        store.set({ status: error instanceof Error ? error.message : String(error) }),
      );
  }
  return (
    <div className="shell-name-edit">
      <TextField
        label={partId ? "Selected part name" : "Character name"}
        value={value}
        maxLength={120}
        disabled={disabled}
        onValueChange={(next, details) => {
          setValue(next);
          if (details.source === "agent") void rename(next, details);
        }}
      />
      <ActionButton
        tier={3}
        disabled={disabled || !value.trim() || value.trim() === label}
        onClick={(event) => void rename(value, { event: event.nativeEvent })}
      >
        Apply name
      </ActionButton>
    </div>
  );
}

function Timeline({ state, onHistory }: { state: WindowState; onHistory: () => void }) {
  const history = state.inspect?.history.slice(-12) ?? [];
  const activity =
    state.session?.activity.filter(({ actor }) => actor.kind === "agent").slice(-12) ?? [];
  const draft = state.inspect?.proposals.some(({ status }) => status === "draft");
  return (
    <div className="shell-timeline" aria-label="Workshop timeline">
      <div className="shell-lane">
        <ActionButton tier={3} onClick={onHistory}>
          Edits
        </ActionButton>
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
