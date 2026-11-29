import { useState, type ReactNode } from "react";
import { gpuInfo } from "@irudd/player";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { Tabs, TabsList, TabsTab } from "@ui-sdk/react/tabs";
import { shortcutText } from "./command-palette.js";
import type { Editor } from "./editor.js";
import { ActionButton, Chevron } from "./ui/controls.js";
import { isStage, stages, type Stage, type WindowState, type WindowStore } from "./window-state.js";
import type { WindowSession } from "./window-session.js";
import { WorkshopUpdates, type useWorkshopUpdates } from "./workshop-updates.js";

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
export function ShellHeader({
  state,
  store,
  session,
  editor,
  name,
  update,
  announcement,
  setPaletteOpen,
  setHistoryOpen,
  commandButton,
}: {
  state: WindowState;
  store: WindowStore;
  session: WindowSession;
  editor: Editor | null;
  name: string | undefined;
  update: ReturnType<typeof useWorkshopUpdates>;
  announcement: "ready" | "error" | undefined;
  setPaletteOpen: (open: boolean) => void;
  setHistoryOpen: (open: boolean) => void;
  commandButton: (
    id: string,
    label?: ReactNode,
    selected?: boolean,
    inToolbar?: boolean,
  ) => ReactNode;
}) {
  const [brandOpen, setBrandOpen] = useState(false);
  const activeStage = state.stage;
  const showingCharacter = activeStage !== "start";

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
    <>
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
            data-update={announcement}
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
              Everything drawer
            </ActionButton>
            {historyActions()}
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
            if (
              details.source === "agent" ||
              !session.isTrusted(details.event) ||
              !isStage(stage)
            ) {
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
                {stageNames[stage]}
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
              Everything <span className="shell-everything-key">· {shortcutText("Mod+K")}</span>
            </ActionButton>
            {showingCharacter && commandButton("undo", "↶", undefined, true)}
            {showingCharacter && commandButton("redo", "↷", undefined, true)}
          </Toolbar>
        </div>
      </header>
      <p className="shell-stage-purpose">{stagePurpose[activeStage]}</p>
    </>
  );
}
