import type { MotionPreview } from "@irudd/character";
import type { Object3D } from "three";

export type JointDirection = "parent" | "child" | "previous sibling" | "next sibling";

export function jointNavigation(bindings: MotionPreview["rig"]["bindings"]) {
  const keys = new Map<Object3D, string>([...bindings].map(([key, { bone }]) => [bone, key]));
  const parents = new Map<string, string | undefined>();
  const children = new Map<string | undefined, string[]>();
  const remembered = new Map<string, string>();
  for (const [key, { bone }] of bindings) {
    let ancestor = bone.parent;
    while (ancestor && !keys.has(ancestor)) ancestor = ancestor.parent;
    const parent = ancestor ? keys.get(ancestor) : undefined;
    parents.set(key, parent);
    const siblings = children.get(parent) ?? [];
    siblings.push(key);
    children.set(parent, siblings);
  }
  return {
    select(key: string) {
      for (let parent = parents.get(key); parent; parent = parents.get(parent)) {
        remembered.set(parent, key);
        key = parent;
      }
    },
    adjacent(key: string, direction: JointDirection) {
      const parent = parents.get(key);
      if (direction === "parent") return parent;
      if (direction === "child") return remembered.get(key) ?? children.get(key)?.[0];
      const siblings = children.get(parent);
      if (!siblings || siblings.length < 2) return;
      const index = siblings.indexOf(key);
      if (index < 0) return;
      const offset = direction === "previous sibling" ? -1 : 1;
      return siblings[(index + offset + siblings.length) % siblings.length];
    },
  };
}
