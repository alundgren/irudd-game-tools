"use client";

import { generatedCreature } from "@irudd/character/creature";
import { useLayoutEffect, useEffect, useRef, useState, type ReactNode } from "react";
import { createParts } from "@ui-sdk/react/primitive";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { markLocation } from "@irudd/character";
import type { SessionView } from "@irudd/workshop/wire";
import type { DesktopApi } from "../shared/api.js";
import { mountEditor, type Editor } from "./editor.js";
import { ShellMenu } from "./shell-menu.js";
import { ActionButton } from "./ui/controls.js";
import {
  cameraPresets,
  displayModes,
  type CameraAngle,
  type DisplayMode,
  type EditorViewport,
  type ViewportArea,
} from "./viewport.js";
import { viewportPrimitive } from "./viewport-primitive.js";
import { performViewportAction } from "./viewport-actions.js";
import { fillSteering } from "./workshop-commands.js";
import { runCommand, type CommandContext, type CommandRegistry } from "./commands.js";
import type { WindowSession } from "./window-session.js";
import { observeViewportArea } from "./viewport-layout.js";
import { JointHud, useViewportMotion } from "./joint-hud.js";
import "./workshop-viewport.css";

const { Root: ViewportRoot } = createParts(viewportPrimitive, { root: "div" });
type Pin = SessionView["pins"][number];
type Runtime = CommandContext & { registry: CommandRegistry; session: WindowSession };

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

export function WorkshopViewport({
  api,
  runtime,
  onEditor,
  stageName,
  toolbar,
  overlay,
  commandButton,
  selectionActions,
}: {
  api: DesktopApi;
  runtime: Runtime;
  onEditor: (editor: Editor | null) => void;
  stageName: string;
  toolbar: ReactNode;
  overlay: ReactNode;
  commandButton: (
    id: string,
    label?: ReactNode,
    selected?: boolean,
    inToolbar?: boolean,
  ) => ReactNode;
  selectionActions?: ReactNode;
}) {
  const { editor, session, store, state } = runtime;
  const host = useRef<HTMLDivElement>(null);
  const anchors = useRef<HTMLDivElement>(null);
  const availableArea = useRef<ViewportArea | undefined>(undefined);
  const showing = state.stage !== "start" && !state.checkFileOpen;
  const pending = state.inspect?.proposals.find(({ status }) => status === "draft");
  const part = state.document?.parts.find(({ id }) => state.selection === id);
  const pins = state.viewportPins;
  const viewport = editor?.viewport;
  const playback = useViewportMotion(state.stage === "test" ? editor : undefined);
  const jointRow =
    !!playback?.bones && !playback.preview?.playing && !!playback.preview?.rig.bindings.size;
  const showPartChip =
    !state.detailPlacement && !playback?.preview?.playing && !(playback?.bones && playback.joint);
  const cue = state.agentCue;
  const author = state.selectionAuthor;
  const agentSelected = author?.kind === "agent";
  const [hud, setHud] = useState<{ preset: CameraAngle | null; mode: DisplayMode }>({
    preset: null,
    mode: "studio",
  });
  const pickedCamera = cameraPresets.find(({ angle }) => angle === hud.preset);

  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    let canceled = false;
    let instance: Editor | undefined;
    queueMicrotask(() => {
      if (canceled) return;
      instance = mountEditor(api, element, store, session);
      onEditor(instance);
      void instance.ready.catch((error: unknown) => {
        if (!canceled) store.set({ status: String(error) });
      });
    });
    return () => {
      canceled = true;
      instance?.dispose();
    };
  }, [api, onEditor, session, store]);

  const ghost = state.draftGhost;
  const revision = state.inspect?.revision;
  useEffect(() => {
    if (!editor) return;
    let current = true;
    void editor.refreshDraftGhost().catch((error: unknown) => {
      if (current) store.set({ status: String(error) });
    });
    return () => {
      current = false;
    };
  }, [ghost, revision, editor, state.document, store]);

  useLayoutEffect(() => {
    viewport?.highlightPart(state.viewportHighlight?.partId ?? null);
  }, [viewport, state.viewportHighlight]);
  useLayoutEffect(() => {
    viewport?.setSelectionAuthor(agentSelected);
  }, [viewport, agentSelected]);
  useLayoutEffect(() => {
    if (!viewport) return;
    const sync = () =>
      setHud({ preset: viewport.cameraChoice(), mode: viewport.sessionCamera().shading });
    sync();
    return viewport.subscribeHud(sync);
  }, [viewport]);

  useLayoutEffect(() => {
    const element = host.current;
    if (!viewport || !element || !showing) return;
    const section = element.closest<HTMLElement>(".shell-viewport");
    return observeViewportArea(
      element,
      (area) => {
        availableArea.current = area;
        viewport.setVisibleArea(area);
        section?.style.setProperty("--viewport-safe-left", `${area.left}px`);
        section?.style.setProperty("--viewport-safe-top", `${area.top}px`);
        section?.style.setProperty("--viewport-safe-width", `${area.right - area.left}px`);
      },
      jointRow,
    );
  }, [
    viewport,
    showing,
    state.stage,
    state.shapeMode,
    state.outlinerOpen,
    state.inspectorOpen,
    jointRow,
    pending?.id,
  ]);

  useLayoutEffect(() => {
    const layer = anchors.current;
    if (!viewport || !layer || !showing) return;
    const chip = layer.querySelector<HTMLElement>("[data-part-chip]");
    const pointer = layer.querySelector<HTMLElement>("[data-agent-pointer]");
    const markers = [...layer.querySelectorAll<HTMLElement>("[data-viewport-pin]")];
    let chipSize = { width: 0, height: 0 };
    let previous = -1;
    const observer =
      chip &&
      new ResizeObserver(([entry]) => {
        if (!entry) return;
        const box = entry.borderBoxSize[0];
        chipSize = {
          width: box?.inlineSize ?? entry.contentRect.width,
          height: box?.blockSize ?? entry.contentRect.height,
        };
        previous = -1;
        viewport.request();
      });
    if (observer && chip) observer.observe(chip);
    const place = () => {
      const area = availableArea.current;
      const stamp = viewport.projectionStamp();
      if (!area || stamp === previous) return;
      previous = stamp;
      positionAnchors(
        viewport,
        area,
        pins,
        markers,
        chip,
        chipSize,
        part?.id,
        pointer,
        cue?.partId,
      );
    };
    viewport.request();
    const stop = viewport.subscribeFrame(place);
    return () => {
      observer?.disconnect();
      stop();
    };
  }, [viewport, showing, showPartChip, part?.id, pins, cue]);

  return (
    <>
      <ViewportRoot
        ref={host}
        id="viewport"
        className="viewport"
        tabIndex={showing ? 0 : -1}
        aria-label="Viewport"
        aria-hidden={!showing || undefined}
        available={showing && !!editor && !!state.document}
        perform={(action, args) => performViewportAction(runtime, action, args)}
        onPointerDown={(event) => {
          if (session.isTrusted(event.nativeEvent) && event.target instanceof HTMLCanvasElement)
            host.current?.focus({ preventScroll: true });
        }}
      />
      {showing &&
        state.stage === "draft" &&
        state.document &&
        generatedCreature(state.document) && (
          <span className="shell-handle-help">
            <kbd>H</kbd> · handles
          </span>
        )}
      {showing && <div className="shell-view-finish" key={state.stage} aria-hidden="true" />}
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
                    void runCommand(
                      command,
                      { ...runtime, viewAction: { display: mode } },
                      session,
                      { event: event.nativeEvent },
                    );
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
                if (command)
                  void runCommand(command, runtime, session, { event: event.nativeEvent });
              }}
            >
              Joints <kbd>J</kbd>
            </ActionButton>
          )}
          {toolbar}
        </Toolbar>
      </div>
      {showing && (
        <div className="viewport-anchors" ref={anchors} data-panel-interior>
          {state.detailPlacement && (
            <div className="viewport-placement-hint" role="status">
              Placing… Esc to cancel
            </div>
          )}
          {pins.map((pin, index) => (
            <PinMarker key={pin.id} pin={pin} number={index + 1} runtime={runtime} />
          ))}
          {editor && state.stage === "test" && <JointHud editor={editor} area={availableArea} />}
          {part && showPartChip && (
            <div
              className="viewport-part-chip"
              data-part-chip={part.id}
              data-author={agentSelected ? "agent" : "person"}
            >
              <span aria-hidden="true" />
              {agentSelected && <small>{author.name ?? author.id} selected</small>}
              <b data-part-name>{part.label}</b>
              {selectionActions}
            </div>
          )}
          {cue && (
            <div className="viewport-agent-pointer" data-agent-pointer aria-hidden="true">
              <svg viewBox="0 0 26 26">
                <path d="M3 3 22 11 13 13 11 22Z" />
              </svg>
              <span>{cue.actor.name ?? cue.actor.id}</span>
            </div>
          )}
        </div>
      )}
      {overlay}
      {showing && cue && (
        <div className="shell-handoff" role="status">
          <strong>
            {cue.actor.name ?? cue.actor.id} {cue.text}.
          </strong>{" "}
          Move or press any key to take it back.
        </div>
      )}
    </>
  );
}

function PinMarker({ pin, number, runtime }: { pin: Pin; number: number; runtime: Runtime }) {
  const { session, store } = runtime;
  function dismiss() {
    store.set({ viewportPins: store.read().viewportPins.filter(({ id }) => id !== pin.id) });
  }
  return (
    <div
      className="viewport-pin"
      data-viewport-pin={pin.id}
      data-message-id={pin.messageId}
      data-agent-hidden
      hidden
    >
      <Popover>
        <PopoverTrigger className="viewport-pin-marker" aria-label={`Pin ${number}: ${pin.text}`}>
          <span>{number}</span>
        </PopoverTrigger>
        <PopoverContent className="viewport-pin-note">
          <PopoverTitle>
            {pin.author.name ?? pin.author.id} · Pin {number}
          </PopoverTitle>
          <p>{pin.text}</p>
          <div className="viewport-pin-actions">
            <ActionButton
              size="hud"
              onClick={(event) => {
                if (!session.isTrusted(event.nativeEvent)) return;
                store.set({ chatOpen: true });
                fillSteering(`Re: pin ${number} — ${pin.text}\n\n`);
              }}
            >
              Reply
            </ActionButton>
            <ActionButton
              size="hud"
              onClick={(event) => {
                const part = store.read().document?.parts.find(({ id }) => id === pin.partId);
                if (!part || !session.isTrusted(event.nativeEvent)) return;
                const name = pin.text.slice(0, 48).trim();
                void session
                  .runEdit(
                    async (commit) => {
                      if (
                        await commit(
                          { type: "edit", ops: [markLocation(part, name, pin.point)] },
                          "Mark pin location",
                        )
                      )
                        dismiss();
                    },
                    { event: event.nativeEvent },
                  )
                  .catch((error: unknown) => store.set({ status: String(error) }));
              }}
            >
              Mark location
            </ActionButton>
            <ActionButton
              size="hud"
              onClick={(event) => {
                if (session.isTrusted(event.nativeEvent)) dismiss();
              }}
            >
              Dismiss
            </ActionButton>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function place(element: HTMLElement, x: number, y: number) {
  element.style.setProperty("--scene-x", `${Math.round(x)}px`);
  element.style.setProperty("--scene-y", `${Math.round(y)}px`);
  element.hidden = false;
  element.dataset["positioned"] = "";
}

function positionAnchors(
  viewport: EditorViewport,
  area: ViewportArea,
  pins: readonly Pin[],
  nodes: readonly HTMLElement[],
  chip: HTMLElement | null,
  { width, height }: { width: number; height: number },
  partId: string | undefined,
  pointer: HTMLElement | null,
  pointerPart: string | undefined,
) {
  const { left, right, top, bottom } = area;
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  const fit = (x: number, y: number, w: number, h: number) =>
    [clamp(x, left + 10, right - w - 10), clamp(y, top + 10, bottom - h - 10)] as const;
  const occupied: ViewportArea[] = [];
  const placements: { node: HTMLElement; point?: readonly [number, number] }[] = [];
  for (const [index, pin] of pins.entries()) {
    const node = nodes[index];
    if (!node) continue;
    const anchor = viewport.projectAnchor(pin.partId, pin.point);
    const point =
      anchor &&
      ([clamp(anchor[0], left + 18, right - 18), clamp(anchor[1], top + 33, bottom - 12)] as const);
    if (point)
      occupied.push({
        left: point[0] - 17,
        right: point[0] + 17,
        top: point[1] - 30,
        bottom: point[1] + 5,
      });
    placements.push({ node, ...(point ? { point } : {}) });
  }

  if (pointer) {
    const point = pointerPart && viewport.projectAnchor(pointerPart, [0, 0, 0]);
    const at = point || [left + 0.63 * (right - left), top + 0.38 * (bottom - top)];
    const location = fit(at[0], at[1], 125, 32);
    placements.push({ node: pointer, point: location });
    occupied.push({
      left: location[0],
      right: location[0] + 125,
      top: location[1],
      bottom: location[1] + 32,
    });
  }

  if (chip && partId) {
    const bounds = viewport.projectSelectionBounds(partId);
    if (bounds && width && height && width + 20 <= right - left && height + 20 <= bottom - top) {
      const center = bounds.getCenter(bounds.min.clone());
      const candidates = [
        fit(bounds.max.x + 12, center.y - height / 2, width, height),
        fit(bounds.min.x - width - 12, center.y - height / 2, width, height),
        fit(center.x - width / 2, bounds.min.y - height - 12, width, height),
        fit(center.x - width / 2, bounds.max.y + 12, width, height),
      ];
      const outside = ([x, y]: readonly [number, number]) =>
        x + width < bounds.min.x ||
        x > bounds.max.x ||
        y + height < bounds.min.y ||
        y > bounds.max.y;
      const clear = ([x, y]: readonly [number, number]) =>
        occupied.every(
          (box) =>
            box.right + 6 < x ||
            box.left - 6 > x + width ||
            box.bottom + 6 < y ||
            box.top - 6 > y + height,
        );
      const outsideCandidates = candidates.filter(outside);
      const above = [
        clamp(center.x - width / 2, left + 10, right - width - 10),
        Math.max(4, top - height - 4),
      ] as const;
      const point =
        outsideCandidates.find(clear) ??
        (outside(above) && clear(above) ? above : outsideCandidates[0]) ??
        candidates.find(clear) ??
        candidates[0];
      if (point) placements.push({ node: chip, point });
    } else delete chip.dataset["positioned"];
  }

  for (const { node, point } of placements) {
    if (point) place(node, ...point);
    else node.hidden = true;
  }
}
