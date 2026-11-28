import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import type { Editor } from "./editor.js";
import { ActionButton } from "./ui/controls.js";
import type { ViewportArea } from "./viewport.js";

const subscribeNone = () => () => {};
const noGuides = () => "";

export function useViewportMotion(editor: Editor | null | undefined) {
  const motion = editor?.motion;
  useSyncExternalStore(motion?.subscribe ?? subscribeNone, motion?.guidesRead ?? noGuides);
  return motion?.get();
}

export function JointHud({
  editor,
  area,
}: {
  editor: Editor;
  area: RefObject<ViewportArea | undefined>;
}) {
  const { motion, viewport } = editor;
  const playback = useViewportMotion(editor);
  const selected = useRef<HTMLDivElement>(null);
  const hover = useRef<HTMLDivElement>(null);
  const bindings = playback?.preview?.rig.bindings;
  const regions = playback?.preview?.rig.regions;
  const names = new Map(
    [...(bindings ?? [])].map(([key, { address }]) => {
      const region = address.part ? regions?.get(address.part) : undefined;
      const label = region?.part.label;
      const part = label && label.charAt(0).toLocaleUpperCase() + label.slice(1);
      if (!part) return [key, "Whole skeleton"];
      const side = /^(left|right)\b/i.exec(part)?.[0];
      const role = region.role;
      if (side && role && address.station === 0 && !address.digit) {
        const name = new Map([
          ["thigh", "hip"],
          ["shin", "knee"],
          ["foot", "ankle"],
          ["upper arm", "shoulder"],
          ["forearm", "elbow"],
          ["hand", "wrist"],
        ]).get(role);
        if (name) return [key, part.replace(/(thigh|shin|foot|upper arm|forearm|hand)/i, name)];
      }
      return [key, `${part} · ${address.digit ?? "joint"} ${address.station + 1}`];
    }),
  );
  const joint = playback?.joint;
  const name = joint ? names.get(joint) : undefined;
  const visible = !!playback?.bones && !playback.preview?.playing && !!bindings?.size;
  useLayoutEffect(() => {
    if (!visible) return;
    const position = (
      node: HTMLDivElement | null,
      point: readonly [number, number] | undefined,
    ) => {
      if (!node) return;
      const bounds = area.current;
      node.hidden =
        !point ||
        !bounds ||
        point[0] < bounds.left ||
        point[0] > bounds.right ||
        point[1] < bounds.top ||
        point[1] > bounds.bottom;
      if (!point || !bounds || node.hidden) return;
      node.style.setProperty("--scene-x", `${point[0]}px`);
      node.style.setProperty("--scene-y", `${point[1]}px`);
      node.dataset["labelSide"] = point[0] + 190 > bounds.right ? "left" : "right";
      node.dataset["labelEdge"] = point[1] + 66 > bounds.bottom ? "bottom" : "middle";
    };
    viewport.request();
    return viewport.subscribeFrame(() => {
      const anchors = viewport.jointAnchors();
      position(selected.current, anchors.selected);
      position(hover.current, anchors.key === joint ? undefined : anchors.hovered);
      if (hover.current)
        hover.current.toggleAttribute(
          "data-dot-only",
          !!anchors.selected &&
            !!anchors.hovered &&
            Math.abs(anchors.selected[1] - anchors.hovered[1]) < 46 &&
            Math.abs(anchors.selected[0] - anchors.hovered[0]) < 155,
        );
      const hint = hover.current?.querySelector("strong");
      if (hint && anchors.key) {
        const label = names.get(anchors.key) ?? "";
        if (hint.textContent !== label) hint.textContent = label;
      }
    });
  });
  if (!visible) return null;

  return (
    <>
      <div className="viewport-joint-chip">
        <Menu
          onAction={(value) => motion.selectJoint(value)}
          onOpenChange={(open) => {
            if (!open) motion.previewJoint();
          }}
        >
          <MenuTrigger
            className="shell-menu-trigger"
            aria-label="Choose viewport joint"
            aria-description={name}
          >
            {name ? `Joint · ${name}` : "Pick a joint"} <span aria-hidden="true">▾</span>
          </MenuTrigger>
          <MenuContent
            className="viewport-joint-menu shell-menu"
            onPointerLeave={() => motion.previewJoint()}
          >
            {[...names].map(([key, label]) => (
              <MenuItem
                key={key}
                value={key}
                onPointerEnter={() => motion.previewJoint(key)}
                onFocus={() => motion.previewJoint(key)}
              >
                {label}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
        {name &&
          (["parent", "child"] as const).map((direction) => (
            <ActionButton
              key={direction}
              size="hud"
              title={direction === "parent" ? "Parent joint ([)" : "Child joint (])"}
              aria-label={direction === "parent" ? "Parent joint" : "Child joint"}
              aria-keyshortcuts={direction === "parent" ? "[" : "]"}
              disabled={!motion.adjacentJoint(direction)}
              onClick={() => motion.stepJoint(direction)}
            >
              {direction === "parent" ? "▲" : "▼"}
            </ActionButton>
          ))}
      </div>
      {name && (
        <div className="viewport-joint-anchor" ref={selected} hidden aria-hidden="true">
          <span className="viewport-joint-label">
            <strong>{name}</strong>
            <span>
              {playback.tool === "rotate" ? "Drag a ring to rotate" : "Drag an arrow to move"}
            </span>
          </span>
        </div>
      )}
      <div className="viewport-joint-anchor" data-joint-hover ref={hover} hidden aria-hidden="true">
        <span className="viewport-joint-label">
          <strong />
        </span>
      </div>
    </>
  );
}
