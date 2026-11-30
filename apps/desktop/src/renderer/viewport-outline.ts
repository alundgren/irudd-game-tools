import * as T from "three";
import { partOwner } from "./viewport-paint.js";

type OutlineColors = Record<"person" | "agent" | "draft" | "accent" | "ink", T.Color>;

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
    new T.MeshBasicMaterial({ color: 0xffff00, toneMapped: false, side: T.DoubleSide }),
    new T.MeshBasicMaterial({ color: 0x0000ff, toneMapped: false, side: T.DoubleSide }),
    new T.MeshBasicMaterial({ color: 0xff00ff, toneMapped: false, side: T.DoubleSide }),
    new T.MeshBasicMaterial({ color: 0x00ffff, toneMapped: false, side: T.DoubleSide }),
    new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side: T.DoubleSide }),
  ] as const;
  private readonly pixelSize = new T.Vector2();
  private readonly flashing = { value: false };
  private readonly material = new T.ShaderMaterial({
    uniforms: {
      mask: { value: this.mask.texture },
      pixel: { value: this.pixelSize },
      flash: this.flashing,
      solid: { value: false },
      solidColor: { value: new T.Color() },
      personColor: { value: new T.Color() },
      agentColor: { value: new T.Color() },
      draftColor: { value: new T.Color() },
      accentColor: { value: new T.Color() },
      inkColor: { value: new T.Color() },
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
      uniform bool flash;
      uniform bool solid;
      uniform vec3 solidColor;
      uniform vec3 personColor;
      uniform vec3 agentColor;
      uniform vec3 draftColor;
      uniform vec3 accentColor;
      uniform vec3 inkColor;
      varying vec2 uvMask;
      vec3 tagAt(vec2 shift) { return texture2D(mask, uvMask + shift * pixel).rgb; }
      vec3 spread(float radius, vec2 offset) {
        vec3 h = max(tagAt(offset + vec2(-radius, 0)), tagAt(offset + vec2(radius, 0)));
        vec3 v = max(tagAt(offset + vec2(0, -radius)), tagAt(offset + vec2(0, radius)));
        vec3 d = max(max(tagAt(offset + vec2(-radius, -radius)), tagAt(offset + vec2(radius, radius))),
                     max(tagAt(offset + vec2(-radius, radius)), tagAt(offset + vec2(radius, -radius))));
        return max(max(h, v), d);
      }
      void main() {
        vec3 here = tagAt(vec2(0));
        vec3 edge = max(spread(1.0, vec2(0)) - here, 0.0);
        vec3 wide = max(spread(2.0, vec2(0)) - here, 0.0);
        float shadow = max(spread(1.0, vec2(-1, 1)).r - here.r, edge.r);
        float horizontal = abs(tagAt(vec2(1, 0)).r - tagAt(vec2(-1, 0)).r);
        float axis = horizontal > 0.1 ? gl_FragCoord.y : gl_FragCoord.x;
        float selection = edge.r * (solid ? 1.0 : step(2.0, mod(axis, 10.0)));
        vec3 color = inkColor;
        if (wide.g > 0.5 && edge.r < 0.5) color = agentColor;
        if (selection > 0.5) color = solid ? solidColor : personColor;
        float alpha = max(shadow, wide.g);
        float previewEdge = max(spread(4.0, vec2(0)).b - spread(2.0, vec2(0)).b, 0.0);
        float previewHorizontal = abs(tagAt(vec2(3, 0)).b - tagAt(vec2(-3, 0)).b);
        float previewAxis = previewHorizontal > 0.1 ? gl_FragCoord.y : gl_FragCoord.x;
        float dashed = previewEdge * step(3.0, mod(previewAxis, 8.0));
        float overlay = flash ? max(wide.b, here.b * 0.19) : dashed;
        if (alpha <= 0.0 && overlay > 0.0)
          color = flash ? accentColor : draftColor;
        alpha = max(alpha, overlay);
        if (alpha <= 0.0) discard;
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

  constructor(colors: OutlineColors) {
    for (const [role, value] of Object.entries(colors)) {
      this.material.uniforms[role + "Color"] = { value };
    }
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  render(
    renderer: T.WebGLRenderer,
    camera: T.Camera,
    group: T.Object3D,
    selection: ReadonlySet<string>,
    highlight: string | null,
    overlay: {
      affected?: ReadonlySet<string>;
      flash?: boolean;
      solidColor?: T.Color;
    } = {},
  ) {
    const { affected, flash = false, solidColor } = overlay;
    if ((!selection.size && !highlight && !affected?.size) || !group.visible) return;
    this.flashing.value = flash;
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
      const selected = id && selection.has(id);
      const highlighted = id && id === highlight;
      const preview = id && affected?.has(id);
      const ink = Number(!!selected) + Number(!!highlighted) * 2 + Number(!!preview) * 4;
      mesh.material = this.tag[ink] ?? this.tag[0];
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
