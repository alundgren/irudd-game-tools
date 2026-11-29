import { useId, useSyncExternalStore, type ReactNode, type Ref } from "react";
import { creatureScopes, generatedCreature } from "@irudd/character/creature";
import { humanAdultId } from "@irudd/character/human";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { runCommand, type CommandContext, type WindowCommand } from "./commands.js";
import { EditButton } from "./edit-button.js";
import { LookDirection } from "./panels/core-registration.js";
import { presets } from "./panels/export-settings.js";
import { ActionButton, Chevron, ReasonSlot, type SplitButtonOptions } from "./ui/controls.js";
import type { WorkshopSlot } from "./panel-registry.js";
import type { ActionSource, WindowSession } from "./window-session.js";

const unsubscribe = () => () => {};
const zero = () => 0;
const strengths = [
  { value: "subtle", label: "Subtle" },
  { value: "exploratory", label: "Exploratory" },
  { value: "radical", label: "Radical" },
] as const;

export function ActionDeck({
  runtime,
  session,
  commands,
  draftBar,
  draft,
  slot,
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
  const { state } = runtime;
  const activeStage = state.stage;
  const playing = activeStage === "test";
  const checkFile =
    activeStage === "export" ? commands.find(({ id }) => id === "check-file") : undefined;
  const checkFileReason = checkFile?.unavailable?.(runtime);
  const deck = commands
    .filter(
      (entry) =>
        entry.stage === activeStage &&
        entry.deck &&
        (entry.id !== "shuffle" || !state.document || generatedCreature(state.document)),
    )
    .sort((left, right) => (left.deck?.order ?? 0) - (right.deck?.order ?? 0))
    .slice(0, checkFile ? 2 : 3)
    .map((command) => ({ command, reason: command.unavailable?.(runtime) }));
  const primaryMove =
    deck.find(({ command, reason }) => command.deck?.primary && !reason) ??
    deck.find(({ reason }) => !reason) ??
    deck.find(({ command }) => command.deck?.primary) ??
    deck[0];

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
          {checkFile && (
            <div className="shell-deck-move">
              <ActionButton
                id="check-file"
                size="hud"
                yoursOnly={checkFile.exposure === "person"}
                disabled={!!checkFileReason}
                reason={checkFileReason}
                onClick={(event) =>
                  runCommand(checkFile, runtime, session, { event: event.nativeEvent })
                }
              >
                {checkFile.label}
              </ActionButton>
            </div>
          )}
          {deck.map((move) => (
            <div key={move.command.id} className="shell-deck-move">
              <DeckMove
                {...move}
                primary={move === primaryMove}
                runtime={runtime}
                session={session}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function DeckMove({
  command,
  reason,
  primary,
  runtime,
  session,
}: {
  command: WindowCommand;
  reason: string | undefined;
  primary: boolean;
  runtime: CommandContext;
  session: WindowSession;
}) {
  const { state, editor, store } = runtime;
  const reasonId = useId();
  const choices = command.id === "shuffle" ? editor?.coreChoices : undefined;
  const previewVersion = useSyncExternalStore(
    choices?.subscribe ?? unsubscribe,
    choices?.read ?? zero,
  );
  const tone = primary ? { tone: "primary" as const } : {};
  if (command.id === "generate-coat" && state.document?.generation?.generator === humanAdultId)
    return (
      <>
        <Popover>
          <PopoverTrigger
            render={<ActionButton tier={1} {...tone} />}
            disabled={!!reason}
            aria-describedby={reason ? reasonId : undefined}
            data-unavailable={reason ? "" : undefined}
            title={command.shortcut}
          >
            Try new look <Chevron />
          </PopoverTrigger>
          <PopoverContent className="shell-menu">
            <PopoverTitle>Try new look options</PopoverTitle>
            <LookDirection />
            <ActionButton
              onClick={(event) =>
                runCommand(command, runtime, session, { event: event.nativeEvent })
              }
            >
              Generate look
            </ActionButton>
          </PopoverContent>
        </Popover>
        {reason && <ReasonSlot id={reasonId}>{reason}</ReasonSlot>}
      </>
    );

  const exporting = command.id === "export";
  let split: SplitButtonOptions | undefined;
  let shuffleDescription: string | undefined;
  let draftOptions = false;
  if (command.id === "shuffle") {
    const { scope = "Whole creature", strength = "exploratory" } = choices?.get() ?? {};
    const scopeDraft = choices?.isDraft("scope") ?? false;
    const strengthDraft = choices?.isDraft("strength") ?? false;
    const strengthLabel = strengths.find(({ value }) => value === strength)?.label ?? strength;
    draftOptions = scopeDraft || strengthDraft;
    shuffleDescription = `${scope} · ${strengthLabel} strength${draftOptions ? " · Draft" : ""}`;
    const choose = (
      update: Parameters<NonNullable<typeof choices>["set"]>[0],
      source: ActionSource,
    ) => choices?.set(update, source, session);
    split = {
      label: "Shuffle scope and strength",
      groups: [
        {
          label: "Scope",
          value: scope,
          draft: scopeDraft,
          items: creatureScopes.map((value) => ({ value, label: value })),
          onChange: (value, details) => {
            const scope = creatureScopes.find((scope) => scope === value);
            if (scope) choose({ scope }, details);
          },
        },
        {
          label: "Strength",
          value: strength,
          draft: strengthDraft,
          items: strengths,
          onChange: (value, details) => {
            const strength = strengths.find((item) => item.value === value)?.value;
            if (strength) choose({ strength }, details);
          },
        },
      ],
    };
  } else if (exporting) {
    split = {
      label: "Export preset",
      variants: presets.map(({ value, label }) => ({
        value,
        label,
        onSelect: () =>
          store.set({ exportOptions: { ...store.read().exportOptions, preset: value } }),
      })),
    };
  }

  return (
    <>
      <EditButton
        id={exporting ? "export" : undefined}
        tier={1}
        {...tone}
        yoursOnly={command.exposure === "person" && !exporting}
        {...(exporting
          ? { "data-agent-hidden": "", "aria-description": "Saves a GLB to a local folder" }
          : {})}
        disabled={!!reason}
        reason={reason}
        aria-describedby={shuffleDescription ? `${reasonId}-options` : undefined}
        title={command.shortcut}
        {...(command.busyLabel ? { busyLabel: command.busyLabel } : {})}
        editor={editor}
        character={state.document}
        previewLabel={command.id === "generate-coat" ? "Coat" : undefined}
        previewVersion={previewVersion}
        prepare={command.prepare && (() => command.prepare?.(runtime))}
        run={(event, prepared) => runCommand(command, runtime, session, { event }, prepared)}
        split={split}
      >
        {command.label}
      </EditButton>
      {shuffleDescription && (
        <small
          id={`${reasonId}-options`}
          className="shell-shuffle-options"
          data-state={draftOptions ? "draft" : undefined}
        >
          {shuffleDescription}
        </small>
      )}
    </>
  );
}
