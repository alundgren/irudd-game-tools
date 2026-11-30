import type { ReactNode } from "react";
import { Toolbar } from "@ui-sdk/react/toolbar";
import { MenuButton } from "./ui/controls.js";
import { cameraPresets, type CameraAngle } from "./viewport.js";
import type { CommandContext, CommandRegistry } from "./commands.js";
import type { WindowSession } from "./window-session.js";
import type { useViewportMotion } from "./joint-hud.js";

const cameraHelp = "Drag to orbit · Shift + drag to pan · Scroll to zoom";
const viewPaths = {
  camera: "M4 8h4l2-3h4l2 3h4v11H4ZM15 13a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z",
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
  const { state } = runtime;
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
          hint={cameraHelp}
          text={
            <>
              <ViewIcon kind="camera" />
              {pickedCamera?.label ?? "Camera"} {pickedCamera && <kbd>{pickedCamera.key}</kbd>}
              <span className="viewport-camera-hint" aria-hidden="true">
                ?
              </span>
            </>
          }
        >
          <p className="viewport-camera-help">{cameraHelp}</p>
          {cameraPresets.map(({ angle, label, key }) =>
            commandButton(
              `camera-${angle}`,
              <>
                {label} <kbd>{key}</kbd>
              </>,
              hud.preset === angle,
            ),
          )}
          {pending &&
            commandButton(
              "focus-selection",
              <>
                Focus view <kbd>F</kbd>
              </>,
            )}
        </MenuButton>
        {!pending &&
          commandButton(
            "focus-selection",
            <>
              <ViewIcon kind="focus" />
              Focus <kbd>F</kbd>
            </>,
            undefined,
            true,
          )}
        {toolbar}
      </Toolbar>
    </div>
  );
}
