"use client";

import { useLayoutEffect, useEffect, useRef, type ReactNode, type KeyboardEvent } from "react";
import { createParts } from "@ui-sdk/react/primitive";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { markLocation } from "@irudd/character";
import type { SessionView } from "@irudd/workshop/wire";
import type { DesktopApi } from "../shared/api.js";
import { mountEditor, type Editor } from "./editor.js";
import { LegacyDisplay } from "./legacy-panels.js";
import { ShellMenu } from "./shell-menu.js";
import { ActionButton } from "./ui/controls.js";
import { cameraPresets, type DisplayMode, type EditorViewport } from "./viewport.js";
import { viewportPrimitive } from "./viewport-primitive.js";
import { performViewportAction } from "./viewport-actions.js";
import { fillSteering } from "./workshop-commands.js";
import type { CommandContext, CommandRegistry } from "./commands.js";
import type { WindowSession } from "./window-session.js";
import "./workshop-viewport.css";

const { Root: ViewportRoot } = createParts(viewportPrimitive, { root: "div" });
type Pin = SessionView["pins"][number];
type Runtime = CommandContext & { registry: CommandRegistry; session: WindowSession };

export function WorkshopViewport({
  api,
  runtime,
  onEditor,
  stageName,
  agentName,
  toolbar,
  overlay,
  commandButton,
}: {
  api: DesktopApi;
  runtime: Runtime;
  onEditor: (editor: Editor | null) => void;
  stageName: string;
  agentName: string | undefined;
  toolbar: ReactNode;
  overlay: ReactNode;
  commandButton: (id: string, label?: string) => ReactNode;
}) {
  const { editor, session, store, state } = runtime;
  const host = useRef<HTMLDivElement>(null);
  const anchors = useRef<HTMLDivElement>(null);
  const shading = useRef<DisplayMode | null>(null);
  const showing = state.stage !== "start" && !state.libraryOpen;
  const pending = state.inspect?.proposals.find(({ status }) => status === "draft");
  const part = state.document?.parts.find(({ id }) => state.selection === id);
  const pins = state.viewportPins;
  const viewport = editor?.viewport;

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

  const draftId = pending?.id;
  const draftVersion = pending?.version;
  useEffect(() => {
    if (!editor) return;
    const controller = new AbortController();
    void editor.showDraftGhost(draftId, draftVersion, controller.signal).catch((error: unknown) => {
      if (!controller.signal.aborted) store.set({ status: String(error) });
    });
    return () => controller.abort();
  }, [draftId, draftVersion, editor, state.document, store]);

  useLayoutEffect(() => {
    viewport?.highlightPart(state.viewportHighlight?.partId ?? null);
  }, [viewport, state.viewportHighlight]);

  useLayoutEffect(() => {
    const layer = anchors.current;
    if (!viewport || !layer || !showing) return;
    const place = () => positionAnchors(layer, viewport, part?.id, pins);
    viewport.request();
    return viewport.subscribeFrame(place);
  }, [viewport, showing, part?.id, pins, state.inspectorOpen, state.outlinerOpen]);

  function restoreShading() {
    if (shading.current) viewport?.setDisplay(shading.current);
    shading.current = null;
  }

  function peek(event: KeyboardEvent) {
    if (
      !viewport ||
      !session.isTrusted(event.nativeEvent) ||
      event.repeat ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    const key = event.key.toLowerCase();
    if (key === "v" && event.shiftKey) {
      event.preventDefault();
      shading.current = viewport.sessionCamera().shading;
      viewport.setDisplay("silhouette");
    }
    if (key === "b" && pending) {
      event.preventDefault();
      viewport.peekBeforeDraft(true);
    }
  }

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
        onKeyDown={peek}
        onKeyUp={({ key }) => {
          if (key.toLowerCase() === "v") restoreShading();
          if (key.toLowerCase() === "b") viewport?.peekBeforeDraft(false);
        }}
        onBlur={() => {
          restoreShading();
          viewport?.peekBeforeDraft(false);
        }}
      />
      {showing && <div className="shell-view-finish" key={state.stage} aria-hidden="true" />}
      <div className="shell-hud" hidden={!showing}>
        <div className="shell-crumb">
          {state.document?.label ?? "Workshop"} <span>›</span> {stageName}
        </div>
        <div className="shell-view-controls" aria-label="Viewport controls">
          <div hidden data-agent-hidden>
            <LegacyDisplay />
          </div>
          {commandButton("display", "Shading")}
          <ShellMenu label="Camera angles" text="Camera">
            {cameraPresets.map(({ angle, key }) => commandButton(`camera-${angle}`, key))}
          </ShellMenu>
          {commandButton("focus-selection", "Focus")}
          {toolbar}
        </div>
      </div>
      {showing && (
        <div className="viewport-anchors" ref={anchors}>
          {pins.map((pin, index) => (
            <PinMarker key={pin.id} pin={pin} number={index + 1} runtime={runtime} />
          ))}
          {part && (
            <div className="viewport-part-chip" data-part-chip={part.id} hidden>
              <span aria-hidden="true" />
              {part.label}
            </div>
          )}
        </div>
      )}
      {overlay}
      {showing && state.control === "agent" && agentName && (
        <div className="shell-handoff" role="status">
          {agentName} has the camera · move to take it back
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
  element.hidden = false;
  element.style.setProperty("--scene-x", `${Math.round(x)}px`);
  element.style.setProperty("--scene-y", `${Math.round(y)}px`);
}

function positionAnchors(
  layer: HTMLElement,
  viewport: EditorViewport,
  partId: string | undefined,
  pins: readonly Pin[],
) {
  const occupied: (readonly [number, number])[] = [];
  const nodes = layer.querySelectorAll<HTMLElement>("[data-viewport-pin]");
  for (const [index, pin] of pins.entries()) {
    const node = nodes[index];
    if (!node) continue;
    const point = viewport.projectAnchor(pin.partId, pin.point);
    if (!point) {
      node.hidden = true;
      continue;
    }
    occupied.push(point);
    place(node, ...point);
  }

  const chip = layer.querySelector<HTMLElement>("[data-part-chip]");
  if (!chip || !partId) return;
  const bounds = viewport.projectPartBounds(partId);
  if (!bounds) {
    chip.hidden = true;
    return;
  }
  chip.hidden = false;
  const width = chip.offsetWidth;
  const height = chip.offsetHeight;
  const center = bounds.getCenter(bounds.min.clone());
  const right = layer.clientWidth - width - 10;
  const bottom = layer.clientHeight - height - 70;
  const candidates = [
    [bounds.max.x + 12, center.y - height / 2],
    [bounds.min.x - width - 12, center.y - height / 2],
    [center.x - width / 2, bounds.min.y - height - 12],
    [center.x - width / 2, bounds.max.y + 12],
  ].map(
    ([x = 0, y = 0]) =>
      [Math.min(right, Math.max(10, x)), Math.min(bottom, Math.max(52, y))] as const,
  );
  const clear = ([x, y]: readonly [number, number]) =>
    occupied.every(
      ([px, py]) => px < x - 16 || px > x + width + 16 || py < y - 16 || py > y + height + 34,
    );
  const point = candidates.find(clear) ?? candidates[0];
  if (point) place(chip, ...point);
}
