import { useCallback, useState, useSyncExternalStore, type ReactNode } from "react";
import { gpuInfo } from "@irudd/player";
import { generatedCreature } from "@irudd/character/creature";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { createSegmentedControlController } from "@ui-sdk/react/segmented-control";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { Tabs, TabsList, TabsTab } from "@ui-sdk/react/tabs";
import { shortcutText } from "./command-palette.js";
import type { Editor } from "./editor.js";
import { ActionButton, Chevron, SegmentedField, StaticTag } from "./ui/controls.js";
import { runCommand, type CommandContext, type WindowCommand } from "./commands.js";
import { useViewportMotion } from "./joint-hud.js";
import type { DisplayMode } from "./viewport.js";
import { isStage, stages, type Stage, type WindowState, type WindowStore } from "./window-state.js";
import type { WindowSession } from "./window-session.js";
import { WorkshopUpdates, type WorkshopUpdate } from "./workshop-updates.js";

export const stageNames = {
  start: "Start",
  draft: "Draft",
  refine: "Refine",
  test: "Test",
  export: "Export",
};
const stagePurpose = {
  start: "Choose a starting form or open a character.",
  draft: "Explore the body plan, shape and proportions.",
  refine: "Shape the parts, finish the surface and dress the character.",
  test: "Try poses and motion before exporting.",
  export: "Save a GLB and check it in the player.",
};

type CommandButton = (
  id: string,
  label?: ReactNode,
  selected?: boolean,
  inToolbar?: boolean,
  accessibleName?: string,
) => ReactNode;

const shading = [
  { value: "studio", label: "Colour" },
  { value: "clay", label: "Clay" },
  { value: "silhouette", label: "Silhouette" },
] as const;

export function ShellHeader({
  state,
  store,
  session,
  editor,
  name,
  update,
  setPaletteOpen,
  setHistoryOpen,
  commandButton,
}: {
  state: WindowState;
  store: WindowStore;
  session: WindowSession;
  editor: Editor | null;
  name: string | undefined;
  update: WorkshopUpdate;
  setPaletteOpen: (open: boolean) => void;
  setHistoryOpen: (open: boolean) => void;
  commandButton: CommandButton;
}) {
  const [brandOpen, setBrandOpen] = useState(false);
  const activeStage = state.stage;
  const showingCharacter = activeStage !== "start";

  return (
    <header
      className="shell-header"
      data-shell-region
      tabIndex={-1}
      aria-label="Workshop navigation"
    >
      <Popover open={brandOpen} onOpenChange={setBrandOpen}>
        <PopoverTrigger
          className="shell-brand"
          data-workshop-menu-trigger
          aria-label="Workshop menu"
          aria-haspopup="dialog"
          data-update={update.attention}
          title="Workshop menu"
        >
          <img
            src={new URL("../../brand/pivot-small.svg", import.meta.url).href}
            width="28"
            height="28"
            alt=""
          />
          <span>
            Irudd<small>Workshop</small>
          </span>
          <Chevron />
          {update.attention && (
            <span className="shell-brand-update" aria-hidden="true">
              {update.attention === "error" ? "×" : ""}
            </span>
          )}
        </PopoverTrigger>
        <PopoverContent className="shell-menu shell-brand-menu" keepMounted align="start">
          <PopoverTitle>Irudd Workshop</PopoverTitle>
          <WorkshopUpdates update={update} session={session} />
          <p className="muted">
            Graphics device ·{" "}
            {brandOpen && editor ? gpuInfo(editor.viewport.renderer).renderer : "Starting…"}
          </p>
          <ActionButton
            size="hud"
            yoursOnly
            onClick={(event) => {
              if (!session.isTrusted(event.nativeEvent)) return;
              setBrandOpen(false);
              setPaletteOpen(true);
            }}
          >
            Everything drawer
          </ActionButton>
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
        </PopoverContent>
      </Popover>
      <span
        className="shell-character-title"
        data-current-character={state.documentId ?? ""}
        title={
          state.documentId && state.unsavedCharacters.includes(state.documentId)
            ? "Not saved to a file · " + shortcutText("Mod+S")
            : state.inspect
              ? String(state.inspect.revision) + " edits saved"
              : undefined
        }
      >
        {state.document?.label}
        {state.documentId && state.unsavedCharacters.includes(state.documentId) && " · Unsaved"}
      </span>
      <Tabs<Stage>
        value={activeStage}
        className="shell-stage-rail"
        onValueChange={(stage, details) => {
          if (details.source === "agent" || !session.isTrusted(details.event) || !isStage(stage)) {
            details.cancel();
            return;
          }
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
              <span>{stageNames[stage]}</span>
            </TabsTab>
          ))}
        </TabsList>
      </Tabs>
      <div className="shell-header-actions">
        <Toolbar aria-label="Workshop shortcuts" className="shell-history-actions">
          <ActionButton
            render={<ToolbarButton />}
            size="hud"
            yoursOnly
            aria-keyshortcuts={shortcutText("Mod+K")}
            onClick={() => setPaletteOpen(true)}
          >
            Everything <kbd>{shortcutText("Mod+K")}</kbd>
          </ActionButton>
          {showingCharacter && commandButton("undo", "↶", undefined, true)}
          {showingCharacter && commandButton("redo", "↷", undefined, true)}
        </Toolbar>
      </div>
    </header>
  );
}

export function StageContext({
  runtime,
  commands,
  commandButton,
}: {
  runtime: CommandContext & { session: WindowSession };
  commands: readonly WindowCommand[];
  commandButton: CommandButton;
}) {
  const { state, editor, session } = runtime;
  const { stage } = state;
  const [shadingControl] = useState(createSegmentedControlController<DisplayMode>);
  const showingCharacter = stage !== "start" && !!state.document;
  const part = state.document?.parts.find(({ id }) => id === state.selection);
  const viewport = editor?.viewport;
  const subscribe = useCallback(
    (listener: () => void) => viewport?.subscribeHud(listener) ?? (() => {}),
    [viewport],
  );
  const mode = useSyncExternalStore(subscribe, () => viewport?.sessionCamera().shading ?? "studio");
  const subscribeHandles = useCallback(
    (listener: () => void) => viewport?.subscribeFrame(listener) ?? (() => {}),
    [viewport],
  );
  const handles = useSyncExternalStore(subscribeHandles, () => editor?.handlesVisible() ?? false);
  const playback = useViewportMotion(stage === "test" ? editor : undefined);
  const display = commands.find(({ id }) => id === "display");
  const reason = display?.unavailable?.(runtime);

  return (
    <div className="shell-stage-context" role="group" aria-label="Stage context">
      {showingCharacter ? (
        <div className="shell-stage-subject">
          <span className="shell-context-label">Subject</span>
          <StaticTag>
            {part ? `${part.label || "Selected part"} · Part` : "Whole character"}
          </StaticTag>
        </div>
      ) : (
        <span className="shell-stage-purpose">{stagePurpose[stage]}</span>
      )}
      {showingCharacter && !state.checkFileOpen && (
        <div className="shell-stage-display">
          <span className="shell-context-label">Display</span>
          <SegmentedField<DisplayMode>
            id="display"
            label="Shading"
            title={reason ?? "Shading · V · Hold Shift+V for silhouette"}
            items={shading}
            value={mode}
            controller={shadingControl}
            tabIndex={-1}
            onFocus={(event) => {
              if (event.target === event.currentTarget) shadingControl.focus();
            }}
            disabled={Boolean(reason)}
            reason={reason}
            onValueChange={(next, details) => {
              if (
                !next ||
                !display ||
                (details.source !== "agent" && !session.isTrusted(details.event))
              ) {
                details.cancel();
                return;
              }
              void runCommand(display, { ...runtime, viewAction: { display: next } }, session, {
                event: details.event,
                source: details.source,
              });
            }}
          />
          {(stage === "draft" || stage === "refine") &&
            state.document &&
            generatedCreature(state.document) &&
            commandButton(
              "body-handles",
              <>
                Handles <kbd>H</kbd>
              </>,
              handles,
              false,
              "Handles",
            )}
          {stage === "test" &&
            commandButton(
              "show-joints",
              <>
                Joints <kbd>J</kbd>
              </>,
              !!playback?.bones && !playback.preview?.playing,
              false,
              "Joints",
            )}
        </div>
      )}
    </div>
  );
}
