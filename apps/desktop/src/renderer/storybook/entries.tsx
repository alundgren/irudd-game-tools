import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { createToaster } from "@ui-sdk/react/toast";
import {
  ActionButton,
  disabledWith,
  CheckboxField,
  Chevron,
  Chip,
  ChoiceCardGroup,
  ChoiceField,
  Disclosure,
  MenuButton,
  PanelTabs,
  ReasonSlot,
  SegmentedField,
  ActionOptions,
  StaticTag,
  SwitchField,
  TextField,
  ToggleButton,
  ValueSlider,
} from "../ui/controls.js";
import {
  DraftBar,
  MessageBar,
  Pin,
  PresenceChip,
  SelectionIdentity,
  SelectionMark,
  WorkshopBanner,
  WorkshopStatus,
  WorkshopToasts,
} from "../ui/feedback.js";
import { OperationStrip } from "../ui/action-progress.js";
import type { OperationProgress } from "../action-feedback.js";
import { stories, type StoryId } from "./catalog.js";

const reason = "Create a character first.";
const availability = (disabled?: boolean) => disabledWith(disabled ? reason : undefined);
const noop = () => {};

function Sample({
  state,
  also = [],
  children,
}: {
  state: string;
  also?: readonly string[];
  children: ReactNode;
}) {
  return (
    <div data-story-sample data-story-state={state}>
      <div className="story-state-label">
        {state.replaceAll("-", " ")}
        {also.map((name) => (
          <span key={name} data-story-state={name}>
            {" "}
            · {name.replaceAll("-", " ")}
          </span>
        ))}
      </div>
      <div className="story-sample-content">{children}</div>
    </div>
  );
}

function ControlSamples({
  render,
  children,
}: {
  render: (disabled: boolean) => ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      {["default", "hover", "pressed", "focus-visible"].map((state) => (
        <Sample key={state} state={state}>
          {render(false)}
        </Sample>
      ))}
      <Sample state="disabled">{render(true)}</Sample>
      {children}
    </>
  );
}

const pause = (duration: number) =>
  new Promise<true>((resolve) => setTimeout(resolve, duration, true));

function Buttons() {
  return (
    <ControlSamples
      render={(disabled) => <ActionButton {...availability(disabled)}>Draw variation</ActionButton>}
    >
      <Sample state="tier-1" also={["primary"]}>
        <ActionButton tier={1} tone="primary">
          Create character
        </ActionButton>
      </Sample>
      <Sample state="tier-2">
        <ActionButton>Apply finish</ActionButton>
      </Sample>
      <Sample state="tier-3">
        <ActionButton tier={3}>Reset seed</ActionButton>
      </Sample>
      <Sample state="danger">
        <ActionButton tone="danger">Remove part</ActionButton>
      </Sample>
      <Sample state="compact">
        <ActionButton tier={1} size="compact">
          Save a copy
        </ActionButton>
      </Sample>
      <Sample state="toolbar">
        <ActionButton size="hud">Frame part</ActionButton>
      </Sample>
      <Sample state="pending">
        <ActionButton busyLabel="Preparing export…" onClick={() => pause(3500)}>
          Prepare export
        </ActionButton>
      </Sample>
      <Sample state="done">
        <ActionButton busyLabel="Saving variation…" onClick={() => pause(50)}>
          Save variation
        </ActionButton>
      </Sample>
    </ControlSamples>
  );
}

const variants = [
  { value: "whole", label: "Shuffle whole character", onSelect: noop },
  { value: "visible", label: "Shuffle visible parts", onSelect: noop },
];

function ActionOptionsSamples() {
  return (
    <ControlSamples
      render={(disabled) => (
        <>
          <ActionButton tier={1} {...availability(disabled)}>
            Shuffle selection
          </ActionButton>
          <ActionOptions
            label="Shuffle scope"
            variants={variants}
            {...(disabled ? { reason: "Choose a character first." } : {})}
          />
        </>
      )}
    >
      <Sample state="open">
        <ActionButton tier={1}>Shuffle selection</ActionButton>
        <ActionOptions defaultOpen label="Choose shuffle scope" variants={variants} />
      </Sample>
      <Sample state="grouped-draft">
        <ActionButton tier={1}>Shuffle body</ActionButton>
        <ActionOptions
          defaultOpen
          label="Shuffle scope and strength"
          text="Head · Exploratory · Draft"
          groups={[
            {
              label: "Scope",
              value: "head",
              draft: true,
              items: [
                { value: "whole", label: "Whole creature" },
                { value: "head", label: "Head" },
              ],
              onChange: noop,
            },
            {
              label: "Strength",
              value: "exploratory",
              items: [
                { value: "subtle", label: "Subtle" },
                { value: "exploratory", label: "Exploratory" },
              ],
              onChange: noop,
            },
          ]}
        />
      </Sample>
    </ControlSamples>
  );
}

const finishes = [
  "Clay",
  "Chalk",
  "Graphite",
  "Wax",
  { value: "glaze", label: "Glaze", disabled: true, reason: "Add a coat before glazing." },
];

function Finish({ disabled, draft, open }: { disabled?: boolean; draft?: true; open?: boolean }) {
  const [value, setValue] = useState("Clay");
  return (
    <ChoiceField
      label="Surface finish"
      items={finishes}
      value={value}
      onChange={setValue}
      {...(open ? { defaultOpen: true } : {})}
      {...(draft ? { draft: "draft" } : {})}
      {...availability(disabled)}
    />
  );
}

function Dropdowns() {
  return (
    <ControlSamples render={(disabled) => <Finish disabled={disabled} />}>
      <Sample state="draft">
        <Finish draft />
      </Sample>
      <Sample state="open" also={["highlighted-item", "selected-item", "disabled-item"]}>
        <Finish open />
      </Sample>
    </ControlSamples>
  );
}

function CameraMenu({ disabled }: { disabled?: boolean }) {
  return (
    <MenuButton label="Camera" {...availability(disabled)}>
      <ActionButton>Frame character</ActionButton>
    </MenuButton>
  );
}

function ChoiceCards() {
  const creature = {
    value: "creature",
    label: "Choose Creature",
    title: "Creature",
    description: "Start from a generated body plan.",
    icon: "✦",
  };
  return (
    <ControlSamples
      render={(disabled) => (
        <ChoiceCardGroup
          label="New character"
          items={[{ ...creature, ...availability(disabled) }]}
        />
      )}
    >
      <Sample state="selected">
        <ChoiceCardGroup
          label="Selected character type"
          defaultValue={["creature"]}
          items={[creature]}
        />
      </Sample>
    </ControlSamples>
  );
}

function PlaybackMenu() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <ActionButton onClick={() => setOpen(true)}>Open playback settings</ActionButton>
      <MenuButton label="Playback" open={open} onOpenChange={setOpen}>
        <Finish />
        <ToggleButton>Loop preview</ToggleButton>
        <ActionButton>Play clip</ActionButton>
      </MenuButton>
    </>
  );
}

function MenuButtons() {
  return (
    <ControlSamples render={(disabled) => <CameraMenu disabled={disabled} />}>
      <Sample state="open" also={["controlled", "nested-controls"]}>
        <PlaybackMenu />
      </Sample>
    </ControlSamples>
  );
}

function Toggles() {
  return (
    <ControlSamples
      render={(disabled) => <ToggleButton {...availability(disabled)}>Joints</ToggleButton>}
    >
      <Sample state="off" also={["toolbar"]}>
        <ToggleButton>Joints</ToggleButton>
      </Sample>
      <Sample state="on">
        <ToggleButton defaultPressed>Joints</ToggleButton>
      </Sample>
    </ControlSamples>
  );
}

function Switches() {
  return (
    <ControlSamples
      render={(disabled) => <SwitchField label="Show grid" {...availability(disabled)} />}
    >
      <Sample state="off">
        <SwitchField label="Show grid" />
      </Sample>
      <Sample state="on">
        <SwitchField label="Show grid" defaultChecked />
      </Sample>
    </ControlSamples>
  );
}

function Checkboxes() {
  return (
    <ControlSamples
      render={(disabled) => <CheckboxField label="Mirror edits" {...availability(disabled)} />}
    >
      <Sample state="checked">
        <CheckboxField label="Mirror edits" defaultChecked />
      </Sample>
      <Sample state="indeterminate">
        <CheckboxField label="Mirror edits" defaultChecked="indeterminate" />
      </Sample>
    </ControlSamples>
  );
}

const directions = ["Front", "Side", "Back"];
function Segmented() {
  return (
    <ControlSamples
      render={(disabled) => (
        <SegmentedField
          label="Camera direction"
          items={directions}
          defaultValue="Front"
          {...availability(disabled)}
        />
      )}
    >
      <Sample state="checked">
        <SegmentedField label="Camera direction" items={directions} defaultValue="Side" />
      </Sample>
    </ControlSamples>
  );
}

function Views({ disabled = false, value = "body" }: { disabled?: boolean; value?: string }) {
  return (
    <PanelTabs
      label="Inspector views"
      defaultValue={value}
      pages={[
        { value: "body", title: "Body", content: "Body plan" },
        {
          value: "surface",
          title: "Surface",
          content: "Surface finish",
          ...availability(disabled),
        },
      ]}
    />
  );
}

function Tabs() {
  return (
    <ControlSamples render={(disabled) => <Views disabled={disabled} />}>
      <Sample state="selected" also={["joined-to-panel"]}>
        <Views value="surface" />
      </Sample>
    </ControlSamples>
  );
}

function Sliders() {
  return (
    <ControlSamples
      render={(disabled) => (
        <ValueSlider label="Wingspan" defaultValue={32} {...availability(disabled)} />
      )}
    >
      <Sample state="dragging">
        <ValueSlider label="Wingspan" defaultValue={53} />
      </Sample>
      <Sample state="draft">
        <ValueSlider label="Wingspan" defaultValue={65} data-state="draft" />
      </Sample>
    </ControlSamples>
  );
}

function TextFields() {
  return (
    <ControlSamples
      render={(disabled) => (
        <TextField label="Character name" defaultValue="Mosswing" {...availability(disabled)} />
      )}
    >
      <Sample state="placeholder">
        <TextField label="Character name" placeholder="Enter a name" />
      </Sample>
      <Sample state="invalid">
        <TextField label="Character name" error="Enter a name to continue." />
      </Sample>
      <Sample state="draft">
        <TextField label="Character name" defaultValue="Thistlewing" data-state="draft" />
      </Sample>
    </ControlSamples>
  );
}

function Chips() {
  return (
    <ControlSamples render={(disabled) => <Chip {...availability(disabled)}>Wing tip</Chip>}>
      <Sample state="toggled">
        <Chip defaultPressed>Wing tip</Chip>
      </Sample>
    </ControlSamples>
  );
}

function Anatomy({ disabled, open }: { disabled?: boolean; open?: boolean }) {
  return (
    <Disclosure
      label="Anatomy"
      summary="Two wings"
      {...availability(disabled)}
      {...(open ? { defaultOpen: true } : {})}
    >
      Forewing and hindwing
    </Disclosure>
  );
}

function Disclosures() {
  return (
    <ControlSamples render={(disabled) => <Anatomy disabled={disabled} />}>
      <Sample state="open">
        <Anatomy open />
      </Sample>
    </ControlSamples>
  );
}

function Messages() {
  return (
    <>
      <Sample state="update">
        <MessageBar
          tone="update"
          title="Update available"
          message="A new workshop build is ready."
          action={<ActionButton>Review update</ActionButton>}
        />
      </Sample>
      <Sample state="info">
        <MessageBar title="Local project" message="Edits are saved on this computer." />
      </Sample>
      <Sample state="warning">
        <MessageBar
          tone="warning"
          title="Draft waiting"
          message="Review the wing change before saving."
        />
      </Sample>
      <Sample state="error">
        <MessageBar
          tone="error"
          title="Export failed"
          message="Choose a writable folder to try again."
        />
      </Sample>
    </>
  );
}

const notifications = {
  success: "View restored",
  info: "Camera centered",
  warning: "Some parts were skipped",
  error: "Could not save view",
  loading: "Saving view…",
  default: "View changed",
} as const;

function Notification({ type, title }: { type: keyof typeof notifications; title: string }) {
  const [toaster] = useState(() => createToaster());
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const anchor = useCallback(
    (node: HTMLDivElement | null) => {
      node?.style.setProperty("--story-toast-anchor", `--story-toast-${type}`);
      setContainer(node);
    },
    [type],
  );
  useEffect(() => {
    if (!container) return;
    toaster(title, { type, duration: Infinity });
    return () => toaster.dismiss();
  }, [container, toaster, title, type]);
  return (
    <div className="story-notification" ref={anchor}>
      {container && <WorkshopToasts toaster={toaster} container={container} aria-label={title} />}
    </div>
  );
}

function Toasts() {
  return Object.keys(notifications)
    .filter(isNotification)
    .map((type) => (
      <Sample key={type} state={type} also={type === "success" ? ["close"] : []}>
        <Notification type={type} title={notifications[type]} />
      </Sample>
    ));
}

function isNotification(type: string): type is keyof typeof notifications {
  return Object.hasOwn(notifications, type);
}

function Presence() {
  return (
    <>
      <Sample state="person">
        <PresenceChip name="You" author="person" />
      </Sample>
      <Sample state="agent-working">
        <Popover>
          <PopoverTrigger data-workshop-presence-trigger>
            <PresenceChip name="Atlas" author="agent" state="drafting" />
          </PopoverTrigger>
          <PopoverContent>Agent connection</PopoverContent>
        </Popover>
      </Sample>
      <Sample state="offline">
        <PresenceChip name="Atlas" author="agent" state="offline" />
      </Sample>
    </>
  );
}

function Pins() {
  return (
    <ControlSamples
      render={(disabled) => (
        <div className="story-pin-line">
          <Pin
            number={1}
            label="Wing tip"
            {...availability(disabled)}
            ref={(pin) => {
              pin?.style.setProperty("--x", "24px");
              pin?.style.setProperty("--y", "20px");
            }}
          />
        </div>
      )}
    />
  );
}

function Operations() {
  const [timed, setTimed] = useState<OperationProgress[]>([]);
  const [indeterminate] = useState(() => [
    {
      id: "preview",
      label: "Building preview…",
      startedAt: performance.now(),
      shownAt: performance.now(),
    },
  ]);
  const [fixed] = useState(() => [
    {
      id: "wings",
      label: "Finishing wings · Step 2 of 3",
      startedAt: performance.now(),
      shownAt: performance.now(),
      value: 67,
      cancel: noop,
    },
  ]);
  return (
    <>
      <Sample state="determinate">
        <OperationStrip operations={fixed} />
      </Sample>
      <Sample state="indeterminate">
        <OperationStrip operations={indeterminate} />
      </Sample>
      <Sample state="timing">
        <ActionButton
          onClick={() => {
            const now = performance.now();
            setTimed([
              { id: "preview", label: "Preparing preview…", startedAt: now, shownAt: now },
            ]);
            return pause(50).then(() => {
              setTimed([]);
            });
          }}
        >
          Prepare preview
        </ActionButton>
        <OperationStrip operations={timed} />
      </Sample>
    </>
  );
}

const entries: Record<StoryId, ComponentType> = {
  button: Buttons,
  "action-options": ActionOptionsSamples,
  dropdown: Dropdowns,
  "choice-card": ChoiceCards,
  "menu-button": MenuButtons,
  toggle: Toggles,
  switch: Switches,
  checkbox: Checkboxes,
  segmented: Segmented,
  tabs: Tabs,
  slider: Sliders,
  "text-field": TextFields,
  chip: Chips,
  "static-tag": () => (
    <Sample state="default">
      <StaticTag>Whole character</StaticTag>
    </Sample>
  ),
  disclosure: Disclosures,
  "message-bar": Messages,
  toast: Toasts,
  "reason-slot": () => (
    <Sample state="visible">
      <ReasonSlot id="story-reason">{reason}</ReasonSlot>
    </Sample>
  ),
  presence: Presence,
  "draft-bar": () => (
    <Sample state="draft">
      <DraftBar
        title="Draft ready"
        author="Atlas"
        summary="Wider wings"
        conflict="One locked part"
        onAccept={noop}
        onAdjust={noop}
        onDiscard={noop}
      />
    </Sample>
  ),
  pin: Pins,
  "selection-identity": () => (
    <Sample state="selected">
      <SelectionIdentity name="Wing tips" kind="Part" count={2} />
    </Sample>
  ),
  "selection-mark": () => (
    <Sample state="default">
      <SelectionMark />
    </Sample>
  ),
  "operation-strip": Operations,
  chevron: () => (
    <Sample state="default">
      <Chevron />
    </Sample>
  ),
  banner: () => (
    <Sample state="error">
      <WorkshopBanner
        banner={{ kind: "error", message: "The saved finish was skipped.", details: [] }}
        dismiss={noop}
      />
    </Sample>
  ),
  status: () => (
    <Sample state="default">
      <WorkshopStatus status="Character saved" revisionStatus="Saved" />
    </Sample>
  ),
};

export function StoryEntry({ id }: { id: StoryId }) {
  const Entry = entries[id];
  return (
    <section data-story-entry={id} aria-labelledby="story-title">
      <h1 id="story-title">{stories[id]}</h1>
      <div className="story-samples">
        <Entry />
      </div>
    </section>
  );
}
