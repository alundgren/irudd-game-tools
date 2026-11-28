import { useLayoutEffect, useMemo, useRef, useSyncExternalStore, type RefObject } from "react";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import type { Editor } from "./editor.js";
import { ActionButton } from "./ui/controls.js";
import type { ViewportArea } from "./viewport.js";
import { jointNames } from "./joint-names.js";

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
  const rig = playback?.preview?.rig;
  const names = useMemo(() => rig && jointNames(rig), [rig]);
  const groups = useMemo(() => {
    const groups = new Map<string, [string, string][]>();
    for (const [key, { label, group }] of names ?? []) {
      const entries = groups.get(group) ?? [];
      entries.push([key, label]);
      groups.set(group, entries);
    }
    const more = groups.get("More");
    if (more) {
      groups.delete("More");
      groups.set("More", more);
    }
    return groups;
  }, [names]);
  const joint = playback?.joint;
  const name = joint ? names?.get(joint)?.label : undefined;
  const visible = !!playback?.bones && !playback.preview?.playing && !!names?.size;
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
        const label = names?.get(anchors.key)?.label ?? "";
        if (hint.textContent !== label) hint.textContent = label;
      }
    });
  }, [viewport, area, visible, joint, names]);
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
            {[...groups].map(([group, entries]) => (
              <MenuGroup key={group}>
                <MenuGroupLabel>{group}</MenuGroupLabel>
                {entries.map(([key, label]) => (
                  <MenuItem
                    key={key}
                    value={key}
                    onPointerEnter={() => motion.previewJoint(key)}
                    onFocus={() => motion.previewJoint(key)}
                  >
                    {label}
                  </MenuItem>
                ))}
              </MenuGroup>
            ))}
          </MenuContent>
        </Menu>
        {name &&
          (["parent", "child"] as const).map((direction) => (
            <ActionButton
              key={direction}
              size="hud"
              title={
                direction === "parent"
                  ? "Parent joint ([). Shift+[ selects the previous sibling."
                  : "Child joint (]). Shift+] selects the next sibling."
              }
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
