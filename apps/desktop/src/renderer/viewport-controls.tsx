import type { ReactNode } from "react";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { ShellMenu } from "./shell-menu.js";
import { ActionButton } from "./ui/controls.js";
import { cameraPresets, displayModes, type CameraAngle, type DisplayMode } from "./viewport.js";
import { runCommand, type CommandContext, type CommandRegistry } from "./commands.js";
import type { WindowSession } from "./window-session.js";
import type { useViewportMotion } from "./joint-hud.js";

const shadingNames = { studio: "Colour", clay: "Clay", silhouette: "Silhouette" };
const cameraHelp = "Drag to orbit · Shift + drag to pan · Scroll to zoom";
const viewPaths = {
  studio: "M6 14a4 4 0 1 1 4-7 4 4 0 0 1 5 0 4 4 0 1 1 3 7 4 4 0 1 1-12 0Z",
  clay: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 0v16",
  silhouette: "M4 19 9 5l4 9 3-5 4 10Z",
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
  playback,
  toolbar,
  commandButton,
}: {
  runtime: CommandContext & { registry: CommandRegistry; session: WindowSession };
  stageName: string;
  showing: boolean;
  hud: { preset: CameraAngle | null; mode: DisplayMode };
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
  const { state, session } = runtime;
  const pickedCamera = cameraPresets.find(({ angle }) => angle === hud.preset);
  return (
    <div className="shell-hud" hidden={!showing}>
      <div className="shell-crumb">
        {state.document?.label ?? "Workshop"} <span>›</span> {stageName}
      </div>
      <Toolbar className="shell-view-controls hudbar" aria-label="Viewport controls">
        <ShellMenu
          id="display"
          inToolbar
          className="shell-menu-trigger viewport-hud-button"
          label="Shading"
          text={
            <>
              <ViewIcon kind={hud.mode} />
              {shadingNames[hud.mode]} <kbd>V</kbd>
            </>
          }
        >
          {displayModes.map((mode) => (
            <ActionButton
              key={mode}
              size="hud"
              aria-pressed={hud.mode === mode}
              onClick={(event) => {
                const command = runtime.registry.read().find(({ id }) => id === "display");
                if (command)
                  void runCommand(command, { ...runtime, viewAction: { display: mode } }, session, {
                    event: event.nativeEvent,
                  });
              }}
            >
              <ViewIcon kind={mode} />
              {shadingNames[mode]}
            </ActionButton>
          ))}
        </ShellMenu>
        <ShellMenu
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
        </ShellMenu>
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
        {state.stage === "test" && playback?.preview && (
          <ActionButton
            render={<ToolbarButton />}
            size="hud"
            className="viewport-hud-button"
            aria-label="Joints (J)"
            aria-keyshortcuts="J"
            aria-pressed={playback.bones && !playback.preview.playing}
            disabled={playback.preview.playing}
            onClick={(event) => {
              const command = runtime.registry.read().find(({ id }) => id === "show-joints");
              if (command) void runCommand(command, runtime, session, { event: event.nativeEvent });
            }}
          >
            Joints <kbd>J</kbd>
          </ActionButton>
        )}
        {toolbar}
      </Toolbar>
    </div>
  );
}
