import type { ReactNode, Ref } from "react";
import { humanAdultId } from "@irudd/character/human";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { runCommand, type CommandContext, type WindowCommand } from "./commands.js";
import { EditButton } from "./edit-button.js";
import { LookDirection, DraftDrawOptions } from "./panels/core-registration.js";
import { ExportPreset } from "./panels/export-settings.js";
import { ActionButton, Chevron } from "./ui/controls.js";
import type { WorkshopSlot } from "./panel-registry.js";
import type { WindowSession } from "./window-session.js";

export function ActionDeck({
  runtime,
  session,
  commands,
  draftBar,
  draft,
  slot,
  commandButton,
}: {
  runtime: CommandContext;
  session: WindowSession;
  commands: readonly WindowCommand[];
  draftBar: Ref<HTMLDivElement>;
  draft: boolean;
  slot: (name: WorkshopSlot) => ReactNode;
  commandButton: (
    id: string,
    label?: ReactNode,
    selected?: boolean,
    inToolbar?: boolean,
  ) => ReactNode;
}) {
  const { state, editor } = runtime;
  const activeStage = state.stage;
  const playing = activeStage === "test";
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

  return (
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
          {activeStage === "export" && commandButton("check-file")}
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
                  command.id === "generate-coat" && label === command.label ? "Coat" : undefined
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
                    <PopoverTrigger aria-label="Shuffle options" title="Shuffle options">
                      <Chevron />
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
                <PopoverContent className="shell-menu" aria-label="Try new look options">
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
  );
}
