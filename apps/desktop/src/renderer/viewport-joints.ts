import * as T from "three";
import type { MotionPreview } from "@irudd/character";

export const jointHoverDelay = 75;

function isSkinnedMesh(node: T.Object3D): node is T.SkinnedMesh {
  return node instanceof T.SkinnedMesh;
}

export class JointHighlight {
  private readonly mask: T.DataTexture;
  private readonly meshes: T.SkinnedMesh[] = [];
  private readonly materials = new Map<T.Material, T.Material>();
  private readonly originals = new Map<T.SkinnedMesh, T.Material | T.Material[]>();
  private readonly accent: T.Color;
  private readonly weights: Uint8Array;
  private readonly rig: MotionPreview["rig"];
  private current: T.Bone | undefined;

  constructor(rig: MotionPreview["rig"], accent: string) {
    this.rig = rig;
    this.accent = new T.Color(accent);
    this.weights = new Uint8Array(rig.skeleton.bones.length);
    this.mask = new T.DataTexture(this.weights, this.weights.length, 1, T.RedFormat);
    rig.actor.traverse((node) => {
      if (isSkinnedMesh(node)) this.meshes.push(node);
    });
  }

  restore() {
    for (const [mesh, material] of this.originals) mesh.material = material;
    this.originals.clear();
  }

  show(bone: T.Bone | undefined) {
    if (!bone) {
      this.restore();
      this.current = undefined;
      return;
    }
    if (bone !== this.current) {
      this.current = bone;
      const affected = new Set<T.Object3D>();
      bone.traverse((child) => affected.add(child));
      this.weights.set(this.rig.skeleton.bones.map((joint) => (affected.has(joint) ? 255 : 0)));
      this.mask.needsUpdate = true;
    }
    for (const mesh of this.meshes) {
      if (this.originals.has(mesh)) continue;
      this.originals.set(mesh, mesh.material);
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map((material) => this.tinted(material))
        : this.tinted(mesh.material);
    }
  }

  private tinted(source: T.Material) {
    const existing = this.materials.get(source);
    if (existing) return existing;
    const material = source.clone();
    material.customProgramCacheKey = () => source.customProgramCacheKey() + ":joint-highlight";
    material.onBeforeCompile = (shader, renderer) => {
      source.onBeforeCompile.call(material, shader, renderer);
      shader.uniforms["jointMask"] = { value: this.mask };
      shader.uniforms["jointCount"] = { value: this.weights.length };
      shader.uniforms["jointAccent"] = { value: this.accent };
      shader.vertexShader =
        "uniform sampler2D jointMask; uniform float jointCount; varying float jointInfluence;\n" +
        shader.vertexShader.replace(
          "#include <skinbase_vertex>",
          `#include <skinbase_vertex>
          jointInfluence = dot(skinWeight, vec4(
            texture2D(jointMask, vec2((skinIndex.x + 0.5) / jointCount, 0.5)).r,
            texture2D(jointMask, vec2((skinIndex.y + 0.5) / jointCount, 0.5)).r,
            texture2D(jointMask, vec2((skinIndex.z + 0.5) / jointCount, 0.5)).r,
            texture2D(jointMask, vec2((skinIndex.w + 0.5) / jointCount, 0.5)).r
          ));`,
        );
      shader.fragmentShader =
        "uniform vec3 jointAccent; varying float jointInfluence;\n" +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `float jointStrength = clamp(jointInfluence, 0.0, 1.0);
          outgoingLight = mix(outgoingLight * mix(0.86, 1.0, jointStrength), jointAccent, jointStrength * 0.55)
            + jointAccent * jointStrength * 0.18;
          #include <opaque_fragment>`,
        );
    };
    this.materials.set(source, material);
    return material;
  }

  pick(ray: T.Raycaster) {
    const hit = ray.intersectObjects(this.meshes, false)[0];
    if (!hit?.face || !isSkinnedMesh(hit.object)) return;
    const mesh = hit.object;
    const indices = mesh.geometry.getAttribute("skinIndex");
    const weights = mesh.geometry.getAttribute("skinWeight");
    const { a, b, c } = hit.face;
    const triangle = new T.Triangle(
      mesh.getVertexPosition(a, new T.Vector3()),
      mesh.getVertexPosition(b, new T.Vector3()),
      mesh.getVertexPosition(c, new T.Vector3()),
    );
    const barycentric = triangle.getBarycoord(mesh.worldToLocal(hit.point), new T.Vector3());
    if (!barycentric) return;
    const scores = new Map<T.Bone, number>();
    const keys = new Map([...this.rig.bindings].map(([key, { bone }]) => [bone, key]));
    for (const [index, vertex] of [a, b, c].entries()) {
      for (let component = 0; component < 4; component++) {
        const bone = this.rig.skeleton.bones[indices.getComponent(vertex, component)];
        const weight = weights.getComponent(vertex, component) * barycentric.getComponent(index);
        if (!bone || !keys.has(bone) || weight <= 0) continue;
        scores.set(bone, (scores.get(bone) ?? 0) + weight);
      }
    }
    const best = [...scores].sort((left, right) => right[1] - left[1])[0];
    return best && keys.get(best[0]);
  }

  dispose() {
    this.restore();
    for (const material of this.materials.values()) material.dispose();
    this.mask.dispose();
  }
}
