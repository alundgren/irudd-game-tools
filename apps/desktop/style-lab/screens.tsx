import { useEffect, useId, useState, type ReactNode } from "react";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@ui-sdk/react/command";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Tabs, TabsList, TabsTab } from "@ui-sdk/react/tabs";
import { createToaster } from "@ui-sdk/react/toast";
import { Toggle } from "@ui-sdk/react/toggle";
import { ActionButton, SwitchField, TextField, ValueSlider } from "../src/renderer/ui/controls.js";
import { DraftBar, PresenceChip, WorkshopToasts } from "../src/renderer/ui/feedback.js";
import {
  Chevron,
  Choice,
  UnavailableAction,
  options,
  PanelTabs,
  Segments,
  SplitButton,
} from "./controls.js";
import { ViewportArt } from "./viewport-art.js";

const stages = ["Start", "Draft", "Refine", "Test", "Export"];
const shading = options(["Studio", "Clay", "Silhouette"]);
const tabs = [
  { title: "Part", content: "Edit the selected part." },
  { title: "Surface", content: "Set the material and finish." },
];

function ActionStatus({ message }: { message: string }) {
  return (
    <output data-lab="action-status" aria-live="polite" hidden={!message}>
      {message}
    </output>
  );
}

function Gallery() {
  const [view, setView] = useState("Studio");
  const [status, setStatus] = useState("");
  const items = [
    { name: "Default" },
    { name: "Hover", state: "hover" },
    { name: "Pressed", state: "pressed" },
    { name: "Focus-visible", state: "focus-visible" },
    { name: "Disabled", disabled: true },
  ];

  return (
    <div data-lab="gallery">
      <section data-lab="gallery-block" aria-label="Actions">
        <div data-lab="row">
          <ActionButton
            tier={1}
            tone="primary"
            size="compact"
            onClick={() => setStatus("Variation created.")}
          >
            Draw variation
          </ActionButton>
          <ActionButton onClick={() => setStatus("Camera framed.")}>Frame selection</ActionButton>
          <ActionButton tier={3} onClick={() => setStatus("Seed reset.")}>
            Reset seed
          </ActionButton>
          <SplitButton onAction={(value) => setStatus(`${value} applied.`)} />
        </div>
        <div data-lab="state-grid">
          {items.map(({ name, state, disabled }) => (
            <div key={name} data-lab="state-sample">
              <small>{name}</small>
              <ActionButton
                data-lab-state={state}
                disabled={disabled ?? false}
                onClick={() => setStatus("Preview refreshed.")}
              >
                Preview
              </ActionButton>
            </div>
          ))}
        </div>
      </section>
      <div data-lab="gallery-columns">
        <section data-lab="gallery-block" aria-label="Settings">
          <Choice label="Shading" items={shading} value={view} onChange={setView} />
          <div data-lab="row">
            <SwitchField label="Show grid" defaultChecked />
            <label data-lab="checkbox-label">
              <Checkbox defaultChecked>
                <CheckboxIndicator />
              </Checkbox>{" "}
              Mirror edits
            </label>
          </div>
          <Segments label="View direction" items={["Front", "Side", "Back"]} initial="Front" />
          <ValueSlider label="Wingspan" defaultValue={62} />
        </section>
        <section data-lab="gallery-block" aria-label="Input and selection">
          <TextField label="Character name" defaultValue="Slatewing" />
          <PanelTabs label="Inspector views" initial="Part" pages={tabs} />
          <div data-lab="row">
            <span data-lab="static-tag">Whole character</span>
            <Toggle
              data-lab="chip"
              onPressedChange={(active) =>
                setStatus(active ? "Body selected." : "Selection cleared.")
              }
            >
              body · Part
            </Toggle>
          </div>
          <UnavailableAction label="Export GLB" description="Create a character first." />
        </section>
      </div>
      <ActionStatus message={status} />
    </div>
  );
}

function Header({ onNavigate }: { onNavigate: () => void }) {
  const [stage, setStage] = useState("Draft");
  const [view, setView] = useState("Studio");
  const [undone, setUndone] = useState(false);
  const [status, setStatus] = useState("");
  const historyReason = useId();
  return (
    <div data-lab="header-demo">
      <header data-lab="workshop-header" className="shell-header" aria-label="Workshop navigation">
        <Menu
          onAction={(value) =>
            value === "Everything" ? onNavigate() : setStatus(`${value} opened.`)
          }
        >
          <MenuTrigger className="shell-brand" data-lab="brand-trigger" aria-label="Workshop menu">
            <img
              src={new URL("../brand/pivot-small.svg", import.meta.url).href}
              width="28"
              height="28"
              alt=""
            />
            <span data-lab="wordmark">
              Irudd<small>Workshop</small>
            </span>
            <Chevron />
          </MenuTrigger>
          <MenuContent>
            <MenuItem value="Settings">Settings</MenuItem>
            <MenuItem value="Everything">Everything drawer</MenuItem>
          </MenuContent>
        </Menu>
        <strong className="shell-character-title" data-lab="character-title">
          Slatewing
        </strong>
        <Tabs
          className="shell-stage-rail"
          data-lab="stage-rail"
          value={stage}
          onValueChange={(next) => {
            if (next) setStage(next);
          }}
        >
          <TabsList aria-label="Workshop stages">
            {stages.map((name) => (
              <TabsTab key={name} value={name}>
                {name}
              </TabsTab>
            ))}
          </TabsList>
        </Tabs>
        <div data-lab="header-actions">
          <ActionButton size="hud" aria-keyshortcuts="Control+k" onClick={onNavigate}>
            Everything <kbd>Ctrl+K</kbd>
          </ActionButton>
          <ActionButton
            size="hud"
            aria-label="Undo"
            disabled={undone}
            data-unavailable={undone ? "" : undefined}
            aria-describedby={undone ? historyReason : undefined}
            onClick={() => {
              setUndone(true);
              setStatus("Wingspan edit undone.");
            }}
          >
            ↶
          </ActionButton>
          <ActionButton
            size="hud"
            aria-label="Redo"
            disabled={!undone}
            data-unavailable={!undone ? "" : undefined}
            aria-describedby={!undone ? historyReason : undefined}
            onClick={() => {
              setUndone(false);
              setStatus("Wingspan edit restored.");
            }}
          >
            ↷
          </ActionButton>
        </div>
      </header>
      <div data-lab="context-bar" aria-label="Stage context">
        <div data-lab="context-mode">
          <span>Mode</span>
          <Segments label="Edit mode" items={["Select", "Move"]} initial="Select" />
        </div>
        <div data-lab="context-subject">
          <span>Subject</span>
          <strong>body · Part</strong>
        </div>
        <div data-lab="context-display">
          <Choice
            compact
            label="Viewport shading"
            items={shading}
            value={view}
            onChange={setView}
          />
          <Toggle aria-label="Show guides">Guides</Toggle>
        </div>
      </div>
      <div data-lab="header-stage">
        <small id={historyReason} data-lab="disabled-reason">
          {undone ? "No edits to undo." : "No edits to redo."}
        </small>
        <ActionStatus message={status} />
      </div>
    </div>
  );
}

function SelectionIdentity() {
  return (
    <span data-lab="selection-identity">
      <span data-lab="selection-mark" aria-hidden="true" />
      <strong>
        body <small>· Part</small>
      </strong>
      <span data-lab="selection-count">1 selected</span>
    </span>
  );
}

function Section({
  title,
  summary,
  open,
  children,
}: {
  title: string;
  summary: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <Collapsible defaultOpen={open ?? false} className="core-section" data-lab="inspector-section">
      <CollapsibleTrigger aria-label={title} aria-description={summary}>
        <span data-lab="section-name">{title}</span>
        <small data-lab="section-summary">{summary}</small>
      </CollapsibleTrigger>
      <CollapsiblePanel>{children}</CollapsiblePanel>
    </Collapsible>
  );
}

function Inspector() {
  return (
    <aside data-lab="inspector" aria-label="Inspector">
      <header data-lab="scope-header">
        <small>Your selection</small>
        <SelectionIdentity />
      </header>
      <PanelTabs
        label="Inspector sections"
        initial="Part"
        pages={[
          {
            title: "Part",
            content: (
              <div data-lab="inspector-sections">
                <Section title="Wings" summary="2 wings · membrane" open>
                  <ValueSlider label="Wingspan" defaultValue={62} />
                  <ValueSlider label="Sweep" defaultValue={35} />
                  <ValueSlider label="Membrane depth" defaultValue={46} />
                </Section>
                <Section title="Head and tail" summary="Crest · tapered tail">
                  <ValueSlider label="Tail length" defaultValue={58} />
                </Section>
                <Section title="Back growth" summary="3 spine plates">
                  <ValueSlider label="Plate height" defaultValue={33} />
                </Section>
                <div data-lab="inspector-unavailable">
                  <strong>Sculpt</strong>
                  <UnavailableAction
                    label="Face"
                    description="Select a figure head or traced face"
                  />
                </div>
              </div>
            ),
          },
          { title: "Surface", content: <ValueSlider label="Roughness" defaultValue={54} /> },
          {
            title: "Scale",
            content: <ValueSlider label="Scale percent" min={10} max={200} defaultValue={100} />,
          },
        ]}
      />
    </aside>
  );
}

function Viewport() {
  const [selection, setSelection] = useState(true);
  const [status, setStatus] = useState("");
  return (
    <div
      data-lab="viewport"
      data-selection={selection ? "body" : undefined}
      aria-label="Character viewport"
    >
      <div data-lab="viewport-caption">
        <span>Perspective</span>
        <span>Studio</span>
      </div>
      <ViewportArt />
      <Toggle
        data-lab="selection-chip"
        pressed={selection}
        onPressedChange={setSelection}
        aria-label="Select body"
      >
        <SelectionIdentity />
      </Toggle>
      <div data-lab="action-deck" aria-label="Draft actions">
        <ActionButton
          tier={1}
          size="compact"
          tone="primary"
          onClick={() => setStatus("Body shuffled.")}
        >
          Shuffle body
        </ActionButton>
        <ActionButton tier={1} size="compact" onClick={() => setStatus("Variation drawn.")}>
          Draw variation
        </ActionButton>
        <ActionButton tier={1} size="compact" onClick={() => setStatus("Limbs editor opened.")}>
          Limbs
        </ActionButton>
      </div>
      <ActionStatus message={status} />
    </div>
  );
}

function MessageBar({
  tone,
  icon,
  title,
  children,
  action,
}: {
  tone: string;
  icon: string;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div data-lab="message-bar" data-tone={tone} role={tone === "error" ? "alert" : "status"}>
      <span data-lab="message-icon" aria-hidden="true">
        {icon}
      </span>
      <div data-lab="message-copy">
        <strong>{title}</strong>
        <span>{children}</span>
      </div>
      {action && <div data-lab="message-action">{action}</div>}
    </div>
  );
}

function Messages({ capture }: { capture: boolean }) {
  const [toaster] = useState(() => createToaster());
  const [updated, setUpdated] = useState(false);
  useEffect(() => {
    if (!capture) return;
    toaster("View restored", { type: "success", duration: Infinity });
  }, [capture, toaster]);
  return (
    <div data-lab="feedback">
      {!updated && (
        <MessageBar
          tone="update"
          icon="↓"
          title="Version ready"
          action={
            <ActionButton
              tier={1}
              tone="primary"
              size="compact"
              onClick={() => {
                setUpdated(true);
                toaster("Workshop restarted", { type: "success" });
              }}
            >
              Restart
            </ActionButton>
          }
        >
          Restart Workshop to finish installing the update.
        </MessageBar>
      )}
      <MessageBar tone="info" icon="i" title="Information">
        Studio lighting is active in the viewport.
      </MessageBar>
      <MessageBar tone="warning" icon="!" title="Unsaved edits">
        Save Slatewing before opening another character.
      </MessageBar>
      <MessageBar tone="error" icon="×" title="Export failed">
        The destination folder is unavailable.
      </MessageBar>
      <div data-lab="toast-example">
        <ActionButton tier={3} onClick={() => toaster("View restored", { type: "success" })}>
          Restore view
        </ActionButton>
        <WorkshopToasts toaster={toaster} />
      </div>
    </div>
  );
}

const startOptions = [
  { id: "creature", name: "New Creature", detail: "Shape an original creature", icon: "◇" },
  { id: "human", name: "Human", detail: "Start from a human rig", icon: "♙" },
  { id: "figure", name: "Figure", detail: "Assemble a poseable figure", icon: "⬡" },
];
const fileOptions = [
  { id: "character", name: "Open character", detail: "Open a character file", icon: "↗" },
  { id: "project", name: "Open project", detail: "Open a project folder", icon: "↗" },
];

function Start() {
  const [choice, setChoice] = useState("");
  const [status, setStatus] = useState("");
  const [family, setFamily] = useState("Glider");
  const create = startOptions.find(({ id }) => id === choice);
  const file = fileOptions.find(({ id }) => id === choice);
  const choiceButton = ({ id, name, detail, icon }: (typeof startOptions)[number]) => (
    <Toggle
      data-lab="start-choice"
      key={id}
      pressed={choice === id}
      onPressedChange={(pressed) => {
        setChoice(pressed ? id : "");
        setStatus("");
      }}
    >
      <span data-lab="start-icon" aria-hidden="true">
        {icon}
      </span>
      <span data-lab="start-choice-copy">
        <strong>{name}</strong>
        <small>{detail}</small>
      </span>
    </Toggle>
  );
  return (
    <div data-lab="start" className="shell-launchpad">
      <div data-lab="start-title">
        <img
          src={new URL("../brand/pivot-small.svg", import.meta.url).href}
          width="56"
          height="56"
          alt=""
        />
        <h2>What are you making?</h2>
      </div>
      <div data-lab="start-choices" aria-label="New character">
        {startOptions.map(choiceButton)}
      </div>
      <div data-lab="start-files" aria-label="Open existing work">
        {fileOptions.map(choiceButton)}
      </div>
      {create && (
        <div data-lab="start-options" key={choice}>
          <TextField label="Character name" defaultValue="Slatewing" />
          {choice === "creature" && (
            <Choice
              label="Family"
              value={family}
              onChange={setFamily}
              items={options(["Glider", "Crawler", "Runner"])}
            />
          )}
          <ActionButton
            tier={1}
            size="compact"
            tone="primary"
            onClick={() => setStatus(`${create.name} created.`)}
          >
            Create
          </ActionButton>
        </div>
      )}
      {file && (
        <div data-lab="start-options" key={choice}>
          <TextField
            label={choice === "character" ? "Character file" : "Project folder"}
            placeholder={choice === "character" ? "Slatewing.irudd" : "Workshop project"}
          />
          <ActionButton
            tier={1}
            size="compact"
            tone="primary"
            onClick={() => setStatus(`${file.name} previewed.`)}
          >
            {file.name}
          </ActionButton>
        </div>
      )}
      <ActionStatus message={status} />
    </div>
  );
}

const commands: readonly {
  id: string;
  label: string;
  detail: string;
  verb: string;
  icon: string;
  destination?: Screen;
  unavailable?: string;
}[] = [
  {
    id: "shuffle",
    label: "Shuffle body",
    detail: "Generate a new body shape",
    verb: "Run",
    icon: "⤨",
  },
  {
    id: "view",
    label: "Frame selection",
    detail: "Centre the viewport on body",
    verb: "Run",
    icon: "◎",
  },
  {
    id: "inspect",
    label: "Part inspector",
    detail: "Edit the selected part",
    verb: "Open inspector",
    icon: "☷",
    destination: "C",
  },
  {
    id: "export-motion",
    label: "Export animation",
    detail: "Save a motion clip",
    verb: "Unavailable",
    icon: "↥",
    unavailable: "Create or load a motion clip first.",
  },
  {
    id: "start",
    label: "Start screen",
    detail: "Create or open a character",
    verb: "Go to Start",
    icon: "⌂",
    destination: "F",
  },
];

function Everything({ onNavigate }: { onNavigate: Navigate }) {
  const heading = useId();
  const [status, setStatus] = useState("");
  return (
    <section data-lab="drawer" aria-labelledby={heading}>
      <header data-lab="drawer-header">
        <h2 id={heading}>Everything drawer</h2>
        <kbd>Ctrl+K</kbd>
      </header>
      <Command
        data-lab="command"
        onAction={(id) => {
          const entry = commands.find((command) => command.id === id);
          if (entry?.destination) onNavigate(entry.destination);
          else if (entry && !entry.unavailable) setStatus(`${entry.label} applied.`);
        }}
      >
        <CommandInput
          aria-label="Search workshop commands"
          placeholder="Command, @part, #character, ?help"
        />
        <CommandEmpty>No matching commands.</CommandEmpty>
        <CommandList aria-label="Workshop commands">
          {commands.map(({ id, label, detail, verb, icon, destination, unavailable }) => (
            <CommandItem
              key={id}
              value={id}
              label={label}
              disabled={Boolean(unavailable)}
              data-unavailable={unavailable ? "" : undefined}
              aria-describedby={unavailable ? `${heading}-${id}` : undefined}
              data-navigation={destination ? "" : undefined}
              data-lab="command-card"
            >
              <span data-lab="command-icon" aria-hidden="true">
                {icon}
              </span>
              <span data-lab="command-copy">
                <strong>{label}</strong>
                {unavailable ? (
                  <small data-lab="disabled-reason" id={`${heading}-${id}`}>
                    {unavailable}
                  </small>
                ) : (
                  <small>{detail}</small>
                )}
              </span>
              <span data-lab="command-verb">
                {verb}
                {destination && <span aria-hidden="true"> →</span>}
              </span>
            </CommandItem>
          ))}
        </CommandList>
      </Command>
      <ActionStatus message={status} />
    </section>
  );
}

function Presence() {
  const [draft, setDraft] = useState(true);
  const [status, setStatus] = useState("");
  return (
    <div data-lab="collaboration">
      <header data-lab="presence-header">
        <span>Workshop chat</span>
        <PresenceChip author="agent" name="Atlas" state={draft ? "drafting" : "ready"} />
      </header>
      <div data-lab="chat" aria-label="Conversation">
        <div data-lab="chat-bubble" data-author="person">
          <strong>● You</strong>
          <p>Give the wings a wider sweep.</p>
        </div>
        <div data-lab="chat-bubble" data-author="agent">
          <strong>◆ Atlas</strong>
          <p>I drafted wider wings and kept the membrane depth.</p>
        </div>
      </div>
      {draft && (
        <DraftBar
          title="Draft ready"
          author="Atlas"
          summary="Wider wings · 2 edits"
          onAccept={() => {
            setDraft(false);
            setStatus("Draft accepted.");
          }}
          onAdjust={() => setStatus("Draft ready to adjust in the inspector.")}
          onDiscard={() => {
            setDraft(false);
            setStatus("Draft discarded.");
          }}
        />
      )}
      <ActionStatus message={status} />
    </div>
  );
}

export const screens = {
  A: "Control gallery",
  B: "Header",
  C: "Inspector",
  D: "Viewport overlay",
  E: "Persistent messages",
  F: "Start",
  G: "Everything drawer",
  H: "Agent presence",
};

export type Screen = keyof typeof screens;
type Navigate = (screen: Screen) => void;
export function isScreen(value: string | null): value is Screen {
  return value !== null && Object.hasOwn(screens, value);
}

export function ScreenFixture({
  screen,
  capture,
  onNavigate,
}: {
  screen: Screen;
  capture: boolean;
  onNavigate: Navigate;
}) {
  switch (screen) {
    case "A":
      return <Gallery />;
    case "B":
      return <Header onNavigate={() => onNavigate("G")} />;
    case "C":
      return <Inspector />;
    case "D":
      return <Viewport />;
    case "E":
      return <Messages capture={capture} />;
    case "F":
      return <Start />;
    case "G":
      return <Everything onNavigate={onNavigate} />;
    case "H":
      return <Presence />;
  }
}
