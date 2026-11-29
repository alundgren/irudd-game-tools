import * as T from "three";
import { buildCharacter, type BuildOptions } from "@irudd/character";
import { jsonEqual, type CharacterDocument } from "@irudd/document";
import { partOwner } from "./viewport-paint.js";

export const draftLayer = 1;

function isMesh(object: T.Object3D): object is T.Mesh {
  return object instanceof T.Mesh;
}

export function changedGhostParts(original: CharacterDocument, proposed: CharacterDocument) {
  const before = new Map(original.parts.map((part) => [part.id, part]));
  const changed = new Set<string>();
  const global =
    !jsonEqual(original.features, proposed.features) || !jsonEqual(original.poses, proposed.poses);
  for (const { label: _label, ...part } of proposed.parts) {
    const previous = before.get(part.id);
    if (!previous || global) changed.add(part.id);
    else {
      const { label: _previousLabel, ...fields } = previous;
      if (!jsonEqual(fields, part)) changed.add(part.id);
    }
  }
  const parents = new Map(proposed.parts.map(({ id, parent }) => [id, parent]));
  const visible = new Set(changed);
  for (const { id } of proposed.parts) {
    for (let parent = parents.get(id); parent; parent = parents.get(parent)) {
      if (!changed.has(parent)) continue;
      visible.add(id);
      break;
    }
  }
  return visible;
}

export function buildDraftGhost(
  original: CharacterDocument,
  document: CharacterDocument,
  options: BuildOptions,
  draftColor: T.Color,
) {
  const changed = changedGhostParts(original, document);
  if (!changed.size) return;
  const built = buildCharacter(document, options);
  const originals = new Map<T.Mesh, T.Material | T.Material[]>();
  const materials = new Map<T.Material, T.Material>();
  function hatch(original: T.Material) {
    const existing = materials.get(original);
    if (existing) return existing;
    const ink = original.clone();
    ink.toneMapped = false;
    ink.onBeforeCompile = (shader, renderer) => {
      original.onBeforeCompile(shader, renderer);
      shader.uniforms["draftColor"] = { value: draftColor };
      shader.fragmentShader =
        "uniform vec3 draftColor;\n" +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          [
            "if (mod(gl_FragCoord.x + gl_FragCoord.y, 10.0) > 3.0) discard;",
            "outgoingLight = mix(outgoingLight, draftColor, 0.94);",
            "#include <opaque_fragment>",
          ].join("\n"),
        );
    };
    ink.customProgramCacheKey = () => original.customProgramCacheKey() + ":draft-hatch";
    materials.set(original, ink);
    return ink;
  }
  built.group.traverse((node) => {
    if (!isMesh(node)) return;
    const owner = partOwner(node);
    if (!owner || !changed.has(owner)) {
      node.layers.disableAll();
      return;
    }
    node.layers.set(draftLayer);
    originals.set(node, node.material);
    node.material = Array.isArray(node.material) ? node.material.map(hatch) : hatch(node.material);
  });
  return {
    group: built.group,
    parts: Array.from(changed),
    dispose() {
      built.group.removeFromParent();
      for (const [mesh, original] of originals) mesh.material = original;
      for (const material of materials.values()) material.dispose();
      built.dispose();
    },
  };
}
