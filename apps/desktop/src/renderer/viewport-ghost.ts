import * as T from "three";
import { buildCharacter, type BuildOptions } from "@irudd/character";
import type { CharacterDocument } from "@irudd/document";

export const draftLayer = 1;

function isMesh(object: T.Object3D): object is T.Mesh {
  return object instanceof T.Mesh;
}

export function buildDraftGhost(document: CharacterDocument, options: BuildOptions) {
  const built = buildCharacter(document, options);
  const originals = new Map<T.Mesh, T.Material | T.Material[]>();
  const materials = new Map<T.Material, T.Material>();
  function hatch(original: T.Material) {
    const existing = materials.get(original);
    if (existing) return existing;
    const ink = original.clone();
    ink.onBeforeCompile = (shader, renderer) => {
      original.onBeforeCompile(shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        [
          "if (mod(gl_FragCoord.x + gl_FragCoord.y, 10.0) > 3.0) discard;",
          "outgoingLight = mix(outgoingLight, vec3(1.0, 0.56, 0.047), 0.76);",
          "#include <opaque_fragment>",
        ].join("\n"),
      );
    };
    ink.customProgramCacheKey = () => original.customProgramCacheKey() + ":draft-hatch";
    materials.set(original, ink);
    return ink;
  }
  built.group.traverse((node) => {
    node.layers.set(draftLayer);
    if (!isMesh(node)) return;
    originals.set(node, node.material);
    node.material = Array.isArray(node.material) ? node.material.map(hatch) : hatch(node.material);
  });
  return {
    group: built.group,
    dispose() {
      built.group.removeFromParent();
      for (const [mesh, original] of originals) mesh.material = original;
      for (const material of materials.values()) material.dispose();
      built.dispose();
    },
  };
}
