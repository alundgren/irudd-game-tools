import type { ReactNode } from "react";
import { Toolbar } from "@ui-sdk/react/toolbar";
import {
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
} from "@ui-sdk/react/menu";
import { MenuButton } from "./ui/controls.js";
import { cameraPresets, type CameraAngle } from "./viewport.js";
import { runCommand, type CommandContext, type CommandRegistry } from "./commands.js";
import type { WindowSession } from "./window-session.js";
import type { useViewportMotion } from "./joint-hud.js";

const cameraHelp = "Drag to orbit · Shift + drag to pan · Scroll to zoom";
const viewPaths = {
  focus: "M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5m10-3a2 2 0 1 0-4 0 2 2 0 0 0 4 0Z",
};

function ViewIcon({ kind }: { kind: keyof typeof viewPaths }) {
  return (
    <svg className="viewport-hud-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={viewPaths[kind]} />
    </svg>
  );
}

export function ViewportControls({
  runtime,
  stageName,
  showing,
  hud,
  pending,
  toolbar,
  commandButton,
}: {
  runtime: CommandContext & { registry: CommandRegistry; session: WindowSession };
  stageName: string;
  showing: boolean;
  hud: { preset: CameraAngle | null };
  pending: boolean;
  playback: ReturnType<typeof useViewportMotion>;
  toolbar: ReactNode;
  commandButton: (
    id: string,
    label?: ReactNode,
    selected?: boolean,
    inToolbar?: boolean,
  ) => ReactNode;
}) {
  const { state, registry, session } = runtime;
  const commands = registry.read();
  const focus = commands.find(({ id }) => id === "focus-selection");
  const pickedCamera = cameraPresets.find(({ angle }) => angle === hud.preset);
  return (
    <div className="shell-hud" hidden={!showing}>
      <div className="shell-crumb">
        {state.document?.label ?? "Workshop"} <span>›</span> {stageName}
      </div>
      <Toolbar className="shell-view-controls hudbar" aria-label="Viewport controls">
        <MenuButton
          inToolbar
          className="shell-menu-trigger viewport-hud-button"
          label="Camera angles"
          contentClassName="shell-menu viewport-camera-menu"
          menu={{}}
          hint={cameraHelp}
          text={pickedCamera?.label ?? "Camera"}
        >
          <MenuRadioGroup
            name="camera"
            aria-label="Camera view"
            value={hud.preset}
            onValueChange={(angle, details) => {
              const command = commands.find(({ id }) => id === `camera-${angle}`);
              if (command) void runCommand(command, runtime, session, details);
            }}
          >
            <MenuGroupLabel className="viewport-camera-help">{cameraHelp}</MenuGroupLabel>
            {cameraPresets.map(({ angle, label, key }) => (
              <MenuRadioItem
                key={angle}
                value={angle}
                label={label}
                aria-label={`${label} camera`}
                aria-keyshortcuts={key}
                closeOnSelect
              >
                <MenuItemIndicator />
                <span>{label}</span>
                <kbd aria-hidden="true">{key}</kbd>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
          {pending && focus && (
            <MenuItem
              value={focus.id}
              aria-label={focus.label}
              aria-keyshortcuts="F"
              onSelect={(event) => void runCommand(focus, runtime, session, { event })}
            >
              <span>{focus.label}</span>
              <kbd aria-hidden="true">F</kbd>
            </MenuItem>
          )}
        </MenuButton>
        {!pending &&
          commandButton(
            "focus-selection",
            <>
              <ViewIcon kind="focus" />
              Focus
            </>,
            undefined,
            true,
          )}
        {toolbar}
      </Toolbar>
    </div>
  );
}
