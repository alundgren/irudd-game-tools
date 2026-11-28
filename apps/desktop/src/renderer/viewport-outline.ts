import * as T from "three";
import { partOwner } from "./viewport-paint.js";

type MeshEntry = { mesh: T.Mesh; id: string | undefined };

function isMesh(object: T.Object3D): object is T.Mesh {
  return object instanceof T.Mesh;
}

export class ViewportOutline {
  private readonly mask = new T.WebGLRenderTarget(1, 1, {
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
  });
  private readonly tag = [
    new T.MeshBasicMaterial({ color: 0x000000, toneMapped: false, side: T.DoubleSide }),
    new T.MeshBasicMaterial({ color: 0xff0000, toneMapped: false, side: T.DoubleSide }),
    new T.MeshBasicMaterial({ color: 0x00ff00, toneMapped: false, side: T.DoubleSide }),
  ] as const;
  private readonly pixelSize = new T.Vector2();
  private readonly material = new T.ShaderMaterial({
    uniforms: {
      mask: { value: this.mask.texture },
      pixel: { value: this.pixelSize },
      solid: { value: false },
      solidColor: { value: new T.Color() },
    },
    depthTest: false,
    depthWrite: false,
    transparent: true,
    vertexShader: `
      varying vec2 uvMask;
      void main() {
        uvMask = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D mask;
      uniform vec2 pixel;
      uniform bool solid;
      uniform vec3 solidColor;
      varying vec2 uvMask;
      vec2 tagAt(vec2 shift) { return texture2D(mask, uvMask + shift * pixel).rg; }
      vec2 spread(float radius) {
        vec2 h = max(tagAt(vec2(-radius, 0)), tagAt(vec2(radius, 0)));
        vec2 v = max(tagAt(vec2(0, -radius)), tagAt(vec2(0, radius)));
        vec2 d = max(max(tagAt(vec2(-radius, -radius)), tagAt(vec2(radius, radius))),
                     max(tagAt(vec2(-radius, radius)), tagAt(vec2(radius, -radius))));
        return max(max(h, v), d);
      }
      void main() {
        vec2 here = tagAt(vec2(0));
        vec2 edge = max(spread(1.0) - here, 0.0);
        vec2 halo = max(spread(2.0) - here, 0.0);
        float glow = max(spread(3.0).g - here.g, 0.0);
        float horizontal = abs(tagAt(vec2(1, 0)).r - tagAt(vec2(-1, 0)).r);
        float axis = horizontal > 0.1 ? gl_FragCoord.y : gl_FragCoord.x;
        float cyan = edge.r * (solid ? 1.0 : step(1.8, mod(axis, 6.0)));
        vec3 color = vec3(0.004, 0.006, 0.005);
        if (cyan > 0.5) color = solid ? solidColor : vec3(0.0395, 0.761, 1.0);
        if (edge.g > 0.5) color = vec3(1.0, 0.107, 0.708);
        float alpha = max(max(halo.r, halo.g), glow * 0.42);
        if (alpha <= 0.0) discard;
        if (alpha < 0.5) color = vec3(1.0, 0.107, 0.708);
        gl_FragColor = vec4(color, alpha);
        #include <colorspace_fragment>
      }`,
  });
  private readonly quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.material);
  private readonly scene = new T.Scene();
  private readonly camera = new T.Camera();
  private group: T.Object3D | undefined;
  private meshes: MeshEntry[] = [];
  private readonly clear = new T.Color();

  constructor() {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  render(
    renderer: T.WebGLRenderer,
    camera: T.Camera,
    group: T.Object3D,
    selection: ReadonlySet<string>,
    agent: boolean,
    highlight: string | null,
    solidColor?: T.Color,
  ) {
    if ((!selection.size && !highlight) || !group.visible) return;
    if (this.group !== group) {
      this.group = group;
      this.meshes = [];
      group.traverse((mesh) => {
        if (isMesh(mesh)) this.meshes.push({ mesh, id: partOwner(mesh) });
      });
    }
    const canvas = renderer.domElement;
    const width = Math.max(1, Math.ceil(canvas.width / 2));
    const height = Math.max(1, Math.ceil(canvas.height / 2));
    if (this.mask.width !== width || this.mask.height !== height) this.mask.setSize(width, height);
    this.pixelSize.set(1 / width, 1 / height);
    this.material.uniforms["solid"] = { value: !!solidColor };
    if (solidColor) this.material.uniforms["solidColor"] = { value: solidColor };
    const target = renderer.getRenderTarget();
    const clear = renderer.getClearColor(this.clear);
    const alpha = renderer.getClearAlpha();
    const { autoClear } = renderer;
    const shadowUpdate = renderer.shadowMap.autoUpdate;
    const originals = this.meshes.map(({ mesh, id }) => {
      const original = mesh.material;
      mesh.material =
        this.tag[id && id === highlight ? 2 : id && selection.has(id) ? (agent ? 2 : 1) : 0];
      return original;
    });
    try {
      renderer.autoClear = true;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(this.mask);
      renderer.setClearColor(0, 1);
      renderer.render(group, camera);
      renderer.setRenderTarget(target);
      renderer.autoClear = false;
      renderer.render(this.scene, this.camera);
    } finally {
      for (const [index, entry] of this.meshes.entries()) {
        const material = originals[index];
        if (material) entry.mesh.material = material;
      }
      renderer.setRenderTarget(target);
      renderer.setClearColor(clear, alpha);
      renderer.shadowMap.autoUpdate = shadowUpdate;
      renderer.autoClear = autoClear;
    }
  }

  dispose() {
    this.meshes = [];
    this.group = undefined;
    this.mask.dispose();
    for (const material of this.tag) material.dispose();
    this.quad.geometry.dispose();
    this.material.dispose();
  }
}
