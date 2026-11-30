import { themeColor } from "./ui/theme.js";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  TransformControls,
  TransformControlsGizmo,
} from "three/addons/controls/TransformControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { DesktopApi } from "../shared/api.js";
import { captureViewportFrame, watchViewportObstructions } from "./viewport-capture.js";
import {
  buildCharacter,
  buildCharacterInSlices,
  addDetail,
  type DetailShape,
  type DetailAttachment,
  clayMaterials,
  graftComponent,
  previewPull,
  mirrorCentre,
  startSkinStroke,
  skinMeshData,
  MotionPreview,
  type PoseSession,
  type Rig,
  skinCharacter,
  fanDisplay,
  armChains,
  partBounds,
  portraitFrame,
  cutGarment,
  fitAccessory,
  fitPaintedEyes,
  fitSweptHand,
  domRaster,
  type BuildOptions,
  type BuiltCharacter,
  surfaceMaterials,
  type SurfaceKit,
} from "@irudd/character";
import { currentCreature, creatureEdits } from "@irudd/character/creature";
import type { HumanBody } from "@irudd/character/human";
import { buildDraftGhost, draftLayer } from "./viewport-ghost.js";
import { ViewportOutline } from "./viewport-outline.js";
import { JointHighlight, jointHoverDelay } from "./viewport-joints.js";
import { jointNames } from "./joint-names.js";
import { nearestPartContact } from "./placement-surface.js";
import { selectionOutline, wingRoot } from "./panels/creature-selection.js";
import {
  applyOperations,
  decodeOperations,
  derivePartId,
  type CreaturePlan,
  figureLocations,
  outfitFit,
  humanCorrections,
  worldDeltaInParent,
  type CharacterDocument,
  type Registry,
  type Vec3,
  type Part,
} from "@irudd/document";

export const tools = ["select", "translate", "rotate", "scale"] as const;
export type Tool = (typeof tools)[number];

export type Transform =
  | { readonly kind: "translate"; readonly translate: [number, number, number] }
  | { readonly kind: "rotate"; readonly rotate: [number, number, number, number] }
  | { readonly kind: "scale"; readonly scale: [number, number, number] };

export interface ViewportEvents {
  readonly onStatus?: (message: string) => void;
  readonly onPick: (partId: string | null) => void;
  readonly onDragStart: (partId: string) => void;
  readonly onDragEnd: (
    partId: string,
    transform: Transform | undefined,
    event?: PointerEvent,
  ) => void;
}

export const displayModes = ["studio", "clay", "silhouette"] as const;
export type DisplayMode = (typeof displayModes)[number];

const directions = {
  front: new T.Vector3(0, 0, 1),
  portrait: new T.Vector3(-2.06, 0, 4.33).normalize(),
  side: new T.Vector3(1, 0, 0),
  back: new T.Vector3(0, 0, -1),
  threequarter: new T.Vector3(2.1, 1.36, 4.25).normalize(),
};
export type CameraAngle = keyof typeof directions;
export type CameraPose = { position: Vec3; target: Vec3 };
export type ViewportArea = { left: number; top: number; right: number; bottom: number };
type PlacementContact = { world: Vec3; normal: Vec3 };
export const cameraPresets = [
  { angle: "front", label: "Front", key: "1" },
  { angle: "side", label: "Side", key: "2" },
  { angle: "back", label: "Back", key: "3" },
  { angle: "threequarter", label: "Three-quarter", key: "4" },
  { angle: "portrait", label: "Portrait", key: "5" },
] as const satisfies readonly { angle: CameraAngle; label: string; key: string }[];

function isMesh(object: T.Object3D): object is T.Mesh {
  return object instanceof T.Mesh;
}

const clampScale = (value: number): number => Math.min(Math.max(value, 0.01), 100);

export class EditorViewport {
  readonly renderer: T.WebGLRenderer;
  private readonly scene = new T.Scene();
  private readonly locations = new T.Group();
  setLocations(visible: boolean) {
    this.locations.visible = visible;
    this.request();
  }
  private rebuildLocations(doc: CharacterDocument | undefined) {
    for (const node of this.locations.children.slice()) {
      if (node instanceof T.Sprite) {
        node.material.map?.dispose();
        node.material.dispose();
      }
      this.locations.remove(node);
    }
    if (!doc) return;
    this.scene.add(this.locations);
    for (const p of doc.parts)
      for (const m of figureLocations.read(p.features)?.marks ?? []) {
        const part = this.built?.parts.get(p.id);
        if (!part) continue;
        const canvas = document.createElement("canvas"),
          ctx = canvas.getContext("2d");
        if (!ctx) continue;
        ctx.font = "24px sans-serif";
        canvas.width = Math.ceil(ctx.measureText(m.name).width) + 18;
        canvas.height = 38;
        ctx.font = "24px sans-serif";
        ctx.fillStyle = "#242b30";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#ffbb56";
        ctx.fillRect(0, 0, 5, canvas.height);
        ctx.fillStyle = "white";
        ctx.fillText(m.name, 10, 27);
        const texture = new T.CanvasTexture(canvas);
        texture.colorSpace = T.SRGBColorSpace;
        const sprite = new T.Sprite(
          new T.SpriteMaterial({
            map: texture,
            sizeAttenuation: false,
            depthTest: false,
            depthWrite: false,
          }),
        );
        sprite.position.copy(part.object.localToWorld(new T.Vector3(...m.at)));
        sprite.center.set(0, 0);
        sprite.scale.set(canvas.width * 0.00055, canvas.height * 0.00055, 1);
        sprite.renderOrder = 1000;
        this.locations.add(sprite);
      }
  }
  private readonly camera = new T.PerspectiveCamera(34, 1, 0.01, 500);
  private readonly key = new T.DirectionalLight(0xfff0de, 2.4);
  private readonly keyDirection = new T.Vector3(-2.2, 4, 3.2);
  private fitShadow(camera: T.Camera, target: T.Vector3): void {
    let half = 3;
    if (camera instanceof T.PerspectiveCamera)
      half =
        2 *
        camera.position.distanceTo(target) *
        Math.tan(T.MathUtils.degToRad(camera.fov / 2)) *
        0.83;
    else if (camera instanceof T.OrthographicCamera)
      half = ((camera.top - camera.bottom) / camera.zoom) * 0.83;
    half = Math.max(0.3, half);
    const shadow = this.key.shadow.camera;
    if (
      Math.abs(shadow.top - half) < 0.001 &&
      this.key.target.position.distanceToSquared(target) < 1e-7
    )
      return;
    this.key.target.position.copy(target);
    this.key.position.copy(target).add(this.keyDirection);
    Object.assign(shadow, { left: -half, right: half, top: half, bottom: -half });
    shadow.updateProjectionMatrix();
  }
  private readonly orbit: OrbitControls;
  private readonly reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  private readonly syncDamping = () => {
    this.orbit.enableDamping = !this.reducedMotion.matches;
    this.request();
  };
  private readonly gizmo: TransformControls;
  private readonly outline: ViewportOutline;
  private readonly studioBackground: T.CanvasTexture | T.Color;
  private outlinedParts = new Set<string>();
  private agentPart: string | null = null;
  private actionPreviews = new Map<symbol, ReadonlySet<string>>();
  private actionParts: ReadonlySet<string> = new Set();
  private flashedParts = new Set<string>();
  private flashTimer: ReturnType<typeof setTimeout> | undefined;
  private comparisonDocument: CharacterDocument | undefined;
  private comparingEdit = false;
  private comparison: ReturnType<typeof buildCharacter> | undefined;
  private draftGhost: ReturnType<typeof buildDraftGhost> | undefined;
  private draftGhostVisible = true;
  private comparingDraft = false;
  private readonly frameListeners = new Set<() => void>();
  private readonly lifetime = new AbortController();
  private readonly hudListeners = new Set<() => void>();
  private preset: CameraAngle | null = null;
  private settingCamera = false;
  private automaticPose: CameraPose | undefined;
  private visibleArea: ViewportArea | undefined;
  private cssWidth = 0;
  private cssHeight = 0;
  private projectionRevision = 0;
  private readonly localCorners = new Map<string, readonly T.Vector3[]>();
  private readonly observer: ResizeObserver;
  private readonly environment: T.WebGLRenderTarget;
  private needsResize = true;
  private disposed = false;
  private mode: DisplayMode = "studio";
  private readonly clay = new T.MeshStandardMaterial({
    color: "#adb4ad",
    roughness: 0.86,
    side: T.DoubleSide,
  });
  private readonly silhouette = new T.MeshBasicMaterial({ color: "#0b1310", side: T.DoubleSide });
  private readonly studio = new Map<T.Mesh, T.Material | T.Material[]>();

  private built: BuiltCharacter | undefined;
  private fan: ReturnType<typeof fanDisplay>;
  private doc: CharacterDocument | undefined;
  private registry: Registry | undefined;
  private selected: string | null = null;
  private tool: Tool = "select";
  private placement:
    | {
        parent: Part;
        part: Part;
        span: number;
        ghost: BuiltCharacter;
        marker: T.Group;
        outlineParts: ReadonlySet<string>;
        outlineColor: T.Color;
        commit: (part: Part, event: PointerEvent) => void;
        finish: () => void;
        pointer?: readonly [number, number];
        contact?: { x: number; y: number; revision: number; hit: PlacementContact | undefined };
      }
    | undefined;
  private pending: number | null = null;
  private dragStart:
    | { position: T.Vector3; quaternion: T.Quaternion; scale: T.Vector3; part: string }
    | undefined;
  private framed = false;
  private readonly host: HTMLElement;
  private readonly events: ViewportEvents;

  constructor(host: HTMLElement, events: ViewportEvents) {
    this.host = host;
    this.events = events;
    this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(globalThis.devicePixelRatio || 1);
    this.renderer.toneMapping = T.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    const canvas = this.renderer.domElement;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    host.append(canvas);

    this.outline = new ViewportOutline({
      person: new T.Color(this.workshopColor("--person")),
      agent: new T.Color(this.workshopColor("--agent")),
      draft: new T.Color(this.workshopColor("--draft")),
      accent: new T.Color(this.workshopColor("--accent")),
      ink: new T.Color(this.workshopColor("--ink")),
    });
    this.studioBackground = this.workshopBackdrop();
    this.scene.background = this.studioBackground;
    const room = new RoomEnvironment();
    const pmrem = new T.PMREMGenerator(this.renderer);
    this.environment = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.45;
    room.dispose();
    pmrem.dispose();
    this.scene.add(new T.HemisphereLight(0xf4f6ff, 0x6f6258, 0.8));
    const key = this.key;
    key.position.copy(this.keyDirection);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.normalBias = 0.0015;
    key.shadow.bias = -0.00012;
    key.shadow.radius = 2;
    Object.assign(key.shadow.camera, {
      left: -3,
      right: 3,
      top: 3,
      bottom: -3,
      near: 0.5,
      far: 12,
    });
    this.scene.add(key, key.target);
    const fill = new T.DirectionalLight(0xc8dcff, 1.2);
    fill.position.set(3, 2.5, -4);
    this.scene.add(fill);
    const floor = new T.Mesh(
      new T.PlaneGeometry(40, 40),
      new T.ShadowMaterial({ opacity: 0.25, depthWrite: false }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(
      floor,
      new T.GridHelper(
        20,
        40,
        this.workshopColor("--control-edge"),
        this.workshopColor("--divider"),
      ),
    );
    for (const object of this.scene.children)
      if (object instanceof T.Light) object.layers.enable(draftLayer);

    this.orbit = new OrbitControls(this.camera, canvas);
    this.syncDamping();
    this.reducedMotion.addEventListener("change", this.syncDamping);
    this.orbit.addEventListener("change", () => {
      if (!this.settingCamera) this.setPreset(null);
      this.projectionRevision++;
      this.request();
    });
    this.camera.position.set(2.4, 1.6, 3.2);
    this.orbit.target.set(0, 0.7, 0);

    this.gizmo = new TransformControls(this.camera, canvas);
    this.gizmo.setSize(0.9);
    const gizmo = this.gizmo
      .getHelper()
      .children.find((node) => node instanceof TransformControlsGizmo);
    for (const ring of gizmo?.gizmo.rotate.children ?? []) {
      if (!(ring instanceof T.Mesh) || !(ring.geometry instanceof T.TorusGeometry)) continue;
      const position = ring.geometry.getAttribute("position");
      const normal = ring.geometry.getAttribute("normal");
      const point = new T.Vector3(),
        direction = new T.Vector3();
      for (let i = 0; i < position.count; i++) {
        point
          .fromBufferAttribute(position, i)
          .addScaledVector(direction.fromBufferAttribute(normal, i), -0.0025);
        position.setXYZ(i, point.x, point.y, point.z);
      }
    }
    this.gizmo.addEventListener("change", () => this.request());
    this.gizmo.addEventListener("objectChange", () => {
      this.localCorners.clear();
      this.projectionRevision++;
      if (this.motion && this.posing) {
        this.posing.guide();
        this.onPoseChange?.();
      }
    });
    let releaseEvent: PointerEvent | undefined;
    canvas.addEventListener(
      "pointerup",
      (event) => {
        if (this.gizmo.dragging) releaseEvent = event;
      },
      true,
    );
    this.gizmo.addEventListener("dragging-changed", (event) => {
      const dragging = event.value === true;
      const released = releaseEvent;
      releaseEvent = undefined;
      this.orbit.enabled = !dragging;
      if (this.motion) {
        this.motion.playing = false;
        this.onMotionFrame?.(this.motion.time);
        if (dragging) this.posing?.beginDrag();
        else this.posing?.endDrag();
        this.onPoseChange?.();
        return;
      }
      if (dragging) this.beginDrag();
      else this.endDrag(released);
    });
    this.scene.add(this.gizmo.getHelper());

    let pressed: [number, number] | undefined;
    let explainedPan = false;
    canvas.addEventListener("pointerdown", (e) => {
      pressed =
        e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey
          ? [e.clientX, e.clientY]
          : undefined;
    });
    canvas.addEventListener("pointermove", (event) => {
      if (
        !explainedPan &&
        pressed &&
        event.buttons === 1 &&
        !event.defaultPrevented &&
        !this.gizmo.dragging &&
        this.orbit.enabled &&
        !this.placement &&
        Math.hypot(event.clientX - pressed[0], event.clientY - pressed[1]) > 4
      ) {
        explainedPan = true;
        this.events.onStatus?.("Shift+drag to pan");
      }
      if (this.placement) {
        if (event.buttons) delete this.placement.pointer;
        else this.placement.pointer = [event.clientX, event.clientY];
        this.request();
      }
      if (this.jointsVisible() && !this.pickingSurface) {
        this.previewJoint();
        if (!event.buttons && !this.gizmo.axis) {
          this.jointHoverTimer = setTimeout(() => {
            this.jointHoverTimer = undefined;
            this.jointPointer = [event.clientX, event.clientY];
            this.request();
          }, jointHoverDelay);
        }
      }
    });
    canvas.addEventListener("pointerleave", () => {
      if (this.placement) {
        delete this.placement.pointer;
        this.request();
      }
      this.previewJoint();
    });
    canvas.addEventListener("pointerup", (e) => {
      const start = pressed;
      pressed = undefined;
      if (!start || e.defaultPrevented || this.gizmo.dragging) return;
      if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 4) return;
      if (this.placement) {
        if (!e.isTrusted) return;
        const { parent, part, span, commit } = this.placement;
        const hit = this.placementHit(parent.id, e.clientX, e.clientY);
        if (!hit) {
          this.events.onStatus?.(
            `No front-facing surface on ${parent.label} from this view. Orbit to expose it, or press Esc to cancel.`,
          );
          return;
        }
        const contact = this.detailContact(parent.id, hit.world, hit.normal, span);
        const placed = this.placeDetail(part, contact);
        this.cancelDetailPlacement();
        commit(placed, e);
        return;
      }
      if (this.motion) {
        if (this.motion.playing) return;
        if (this.pickingSurface && this.posing) {
          const rect = canvas.getBoundingClientRect();
          const ray = new T.Raycaster();
          ray.setFromCamera(
            new T.Vector2(
              ((e.clientX - rect.left) * 2) / rect.width - 1,
              1 - ((e.clientY - rect.top) * 2) / rect.height,
            ),
            this.camera,
          );
          if (this.posing.pickSurface(ray)) this.pickingSurface = false;
          this.attachGizmo();
          this.onPoseChange?.();
          this.request();
        } else if (this.jointsVisible() && !this.gizmo.axis) {
          const key = this.jointAt(e.clientX, e.clientY);
          if (key) this.onJointPick?.(key);
        }
        return;
      }
      this.events.onPick(this.pick(e.clientX, e.clientY));
    });

    this.observer = new ResizeObserver(() => {
      this.needsResize = true;
      this.request();
    });
    this.observer.observe(host);
    this.request();
  }

  cut(host: string, kind: Parameters<typeof cutGarment>[2], color: string) {
    if (!this.built) throw new Error("Wait for the character to load.");
    return cutGarment(this.built, host, kind, color);
  }

  fitHand(p: import("@irudd/document").Part) {
    if (!this.built) throw new Error("Wait for the character to load.");
    return fitSweptHand(this.built, p);
  }

  fitEyes(id: string) {
    const built = this.built,
      root = built?.parts.get(id)?.object;
    const face = built && [...built.faces.keys()].find((m) => m === root || m.parent === root);
    if (!face || !built) throw new Error("Select a registered face.");
    return fitPaintedEyes(
      face,
      built.faces.get(face),
      this.studio.get(face) ?? face.material,
      domRaster(),
    );
  }

  accessoryAnchor(face: string, pivot: string) {
    if (!this.built) throw new Error("Wait for the character to load.");
    return fitAccessory(this.built, face, pivot);
  }

  get dragging(): boolean {
    return this.dragStart !== undefined;
  }

  cancelDrag(): boolean {
    const drag = this.dragStart;
    if (!drag) return false;
    this.dragStart = undefined;
    this.gizmo.reset();
    this.gizmo.pointerUp(null);
    this.events.onDragEnd(drag.part, undefined);
    this.request();
    return true;
  }

  motion: MotionPreview | undefined;
  private parkedRig: { built: BuiltCharacter; rig: Rig } | undefined;
  private joints: T.SkeletonHelper | undefined;
  private jointsEnabled = false;
  private jointHighlight: JointHighlight | undefined;
  private hoveredJoint: string | undefined;
  private jointPointer: readonly [number, number] | undefined;
  private jointHoverTimer: ReturnType<typeof setTimeout> | undefined;
  private guideSelection: T.Bone | undefined;
  private guidePreview: T.Bone | undefined;
  private guideColorsReady = false;
  private readonly minorBones = new Set<T.Bone>();
  private lastFrame = 0;
  onMotionFrame: ((time: number) => void) | undefined;

  arms() {
    return this.built ? armChains(this.built) : [];
  }

  preview() {
    if (!this.built || this.motion) return this.motion;
    const display = this.mode;
    const parked = this.parkedRig?.built === this.built ? this.parkedRig.rig : undefined;
    this.setDisplay("studio");
    try {
      this.fan?.show(false);
      if (!parked) this.disposeParkedRig();
      this.parkedRig = undefined;
      const rig = parked ?? skinCharacter(this.built);
      this.motion = new MotionPreview(rig);
      this.scene.add(rig.actor);
      rig.actor.traverse((node) => {
        if (isMesh(node)) this.studio.set(node, node.material);
      });
      this.built.group.visible = false;
      this.gizmo.detach();
    } finally {
      if (!this.motion) this.fan?.show(true);
      this.setDisplay(display);
    }
    if (!parked) this.renderer.compile(this.motion.rig.actor, this.camera, this.scene);
    return this.motion;
  }

  onJointPick: ((key: string) => void) | undefined;
  onPoseChange: (() => void) | undefined;
  private pickedBone: T.Bone | undefined;
  private jointMode: "rotate" | "translate" = "rotate";
  private posing: PoseSession | undefined;
  pickingSurface = false;

  poseJoint(key: string, mode: "rotate" | "translate", session?: PoseSession) {
    this.pickedBone = this.motion?.rig.bindings.get(key)?.bone;
    this.previewJoint();
    this.jointMode = mode;
    if (session !== this.posing) {
      this.posing?.target.removeFromParent();
      this.posing = session;
      if (session) this.scene.add(session.target);
    }
    this.attachGizmo();
    this.keepJointInView();
    this.request();
  }

  private jointAt(x: number, y: number) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    let distance = 12;
    let key: string | undefined;
    const at = new T.Vector3();
    for (const [id, b] of this.motion?.rig.bindings ?? []) {
      b.bone.getWorldPosition(at).project(this.camera);
      if (at.z < -1 || at.z > 1) continue;
      const d = Math.hypot(
        rect.left + ((1 + at.x) * rect.width) / 2 - x,
        rect.top + ((1 - at.y) * rect.height) / 2 - y,
      );
      if (d < distance) {
        key = id;
        distance = d;
      }
    }
    return key ?? this.jointHighlight?.pick(this.pointerRay(x, y));
  }

  showJoints(visible: boolean) {
    this.jointsEnabled = visible;
    this.syncJointGuides();
    this.attachGizmo();
    this.request();
  }

  jointsVisible() {
    return !!this.motion && this.jointsEnabled && !this.motion.playing;
  }

  previewJoint(key?: string) {
    clearTimeout(this.jointHoverTimer);
    this.jointHoverTimer = undefined;
    this.jointPointer = undefined;
    if (this.hoveredJoint === key) return;
    this.hoveredJoint = key;
    this.request();
  }

  jointAnchors() {
    if (!this.jointsVisible()) return {};
    const hovered = this.hoveredJoint && this.motion?.rig.bindings.get(this.hoveredJoint)?.bone;
    const anchor = (bone: T.Bone | undefined) => {
      if (!bone) return;
      const position = bone.getWorldPosition(new T.Vector3()).toArray();
      return this.project(position);
    };
    return {
      selected: anchor(this.pickedBone),
      hovered: hovered ? anchor(hovered) : undefined,
      key: this.hoveredJoint,
    };
  }

  private syncJointGuides() {
    const visible = this.jointsVisible();
    if (visible && this.motion && !this.joints) {
      this.joints = new T.SkeletonHelper(this.motion.rig.actor);
      const color = this.joints.geometry.getAttribute("color");
      this.joints.geometry.setAttribute(
        "color",
        new T.Float32BufferAttribute(new Float32Array(color.count * 4), 4),
      );
      const names = jointNames(this.motion.rig);
      for (const [key, { bone }] of this.motion.rig.bindings)
        if (names.get(key)?.group === "More") this.minorBones.add(bone);
      if (this.joints.material instanceof T.Material) {
        this.joints.material.depthTest = false;
        this.joints.material.depthWrite = false;
        this.joints.material.transparent = true;
      }
      this.joints.renderOrder = 1;
      this.jointHighlight = new JointHighlight(
        this.motion.rig,
        this.workshopColor("--accent-fill"),
      );
      this.scene.add(this.joints);
    }
    if (!this.joints || this.joints.visible === visible) return;
    this.joints.visible = visible;
    if (!visible) {
      this.previewJoint();
      this.jointHighlight?.restore();
    }
    this.attachGizmo();
  }

  private drawJointGuides() {
    if (!this.joints?.visible || !this.motion) return;
    if (this.jointPointer) {
      this.hoveredJoint = this.jointAt(...this.jointPointer);
      this.jointPointer = undefined;
    }
    const hovered = this.hoveredJoint
      ? this.motion.rig.bindings.get(this.hoveredJoint)?.bone
      : undefined;
    this.jointHighlight?.show(this.pickedBone);
    this.sizeJointGizmo();
    if (
      this.guideColorsReady &&
      this.guideSelection === this.pickedBone &&
      this.guidePreview === hovered
    )
      return;
    this.guideColorsReady = true;
    this.guideSelection = this.pickedBone;
    this.guidePreview = hovered;
    const color = this.joints.geometry.getAttribute("color");
    let index = 0;
    for (const bone of this.joints.bones) {
      if (!(bone.parent instanceof T.Bone)) continue;
      const picked = bone === this.pickedBone || bone.parent === this.pickedBone;
      const preview = bone === hovered || bone.parent === hovered;
      const hidden =
        !picked &&
        !preview &&
        (this.minorBones.has(bone) || bone.parent === this.motion.rig.skeleton.bones[0]);
      const alpha = hidden ? 0 : picked ? 0.95 : preview ? 0.62 : this.pickedBone ? 0.24 : 0.52;
      const [r, g, b] = picked ? [0.1, 0.9, 0.65] : preview ? [0.85, 0.91, 1] : [0.32, 0.64, 0.56];
      color.setXYZW(index++, r, g, b, alpha);
      color.setXYZW(index++, r, g, b, alpha);
    }
    color.needsUpdate = true;
  }

  private keepJointInView() {
    const area = this.visibleArea;
    const bone = this.pickedBone;
    if (!area || !bone || !this.motion || !this.jointsVisible()) return;
    const [x, y] = this.project(bone.getWorldPosition(new T.Vector3()).toArray());
    if (x >= area.left + 24 && x <= area.right - 24 && y >= area.top + 24 && y <= area.bottom - 24)
      return;
    const bounds = new T.Box3().setFromObject(this.motion.rig.actor);
    bounds.expandByPoint(bone.getWorldPosition(new T.Vector3()));
    const direction = this.camera.position.clone().sub(this.orbit.target).normalize();
    this.applyCameraPose(this.framePose(bounds, direction));
  }

  private sizeJointGizmo() {
    const bone = this.pickedBone;
    if (!bone || !this.gizmo.object) return;
    const neighbour = bone.children.find((node) => node instanceof T.Bone) ?? bone.parent;
    const pivot = bone.getWorldPosition(new T.Vector3());
    const length =
      neighbour instanceof T.Bone
        ? pivot.distanceTo(neighbour.getWorldPosition(new T.Vector3()))
        : 0;
    this.gizmo.size = T.MathUtils.clamp(
      (length * 5) / Math.max(0.01, this.camera.position.distanceTo(pivot)),
      0.35,
      0.7,
    );
  }

  closeMotion() {
    if (!this.motion) return;
    this.joints?.removeFromParent();
    this.joints?.dispose();
    this.joints = undefined;
    this.jointHighlight?.dispose();
    this.jointHighlight = undefined;
    this.previewJoint();
    this.guideColorsReady = false;
    this.minorBones.clear();
    const actor = this.motion.rig.actor;
    actor.removeFromParent();
    actor.traverse((node) => {
      if (!isMesh(node)) return;
      const original = this.studio.get(node);
      if (original) node.material = original;
      this.studio.delete(node);
    });
    this.gizmo.detach();
    this.pickedBone = undefined;
    this.posing?.target.removeFromParent();
    this.posing = undefined;
    this.pickingSurface = false;
    this.onPoseChange = undefined;
    this.onJointPick = undefined;
    this.onMotionFrame = undefined;
    const rig = this.motion.release();
    this.motion = undefined;
    this.disposeParkedRig();
    if (this.built) this.parkedRig = { built: this.built, rig };
    else rig.dispose();
    this.fan?.show(true);
    if (this.built) this.built.group.visible = true;
    this.select(this.selected);
  }

  private disposeParkedRig() {
    this.parkedRig?.rig.dispose();
    this.parkedRig = undefined;
  }

  private planPreview: BuiltCharacter | undefined;
  private buildOptions: (() => BuildOptions) | undefined;
  private previewMaterials = new Map<T.Mesh, T.Material | T.Material[]>();
  handleAxes() {
    return {
      forward: this.camera.getWorldDirection(new T.Vector3()).toArray(),
      up: new T.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).toArray(),
    };
  }
  previewPlan(next?: CreaturePlan) {
    if (this.planPreview) {
      this.planPreview.group.removeFromParent();
      for (const [mesh, material] of this.previewMaterials) mesh.material = material;
      this.previewMaterials.clear();
      this.planPreview.dispose();
      this.planPreview = undefined;
    }
    if (this.built) this.built.group.visible = true;
    this.request();
    const doc = this.doc,
      registry = this.registry;
    if (!next || !doc || !registry || !this.buildOptions || !this.built) return;
    const plan = currentCreature(doc);
    if (!plan) return;
    const ops = decodeOperations(creatureEdits(doc, plan, next));
    if (!ops.ok) throw new Error(ops.diagnostics.map((d) => d.message).join(" "));
    const result = applyOperations(doc, ops.value, {
      registry,
      retired: new Set(),
      idFor: (slot) => derivePartId(doc.id, "handle-preview", slot),
    });
    if (!result.ok) throw new Error(result.diagnostics.map((d) => d.message).join(" "));
    const preview = buildCharacter(result.value, this.buildOptions());
    if (this.mode !== "studio")
      preview.group.traverse((n) => {
        if (isMesh(n)) {
          this.previewMaterials.set(n, n.material);
          n.material = this.mode === "clay" ? this.clay : this.silhouette;
        }
      });
    this.built.group.visible = false;
    this.scene.add(preview.group);
    this.planPreview = preview;
  }

  human: HumanBody | undefined;

  async prepareCharacter(
    doc: CharacterDocument,
    studio: Parameters<EditorViewport["characterOptions"]>[0],
    humanPaint: BuildOptions["humanPaint"],
    yieldFrame: () => Promise<void>,
    checkCurrent: () => void,
  ) {
    const built = await buildCharacterInSlices(
      doc,
      this.characterOptions(studio, humanPaint),
      yieldFrame,
    );
    try {
      checkCurrent();
      if (
        !this.doc &&
        !this.disposed &&
        this.mode === "studio" &&
        this.renderer.extensions.has("KHR_parallel_shader_compile")
      )
        await this.renderer.compileAsync(built.group, this.camera, this.scene);
      checkCurrent();
      return built;
    } catch (error) {
      built.dispose();
      throw error;
    }
  }

  show(
    doc: CharacterDocument | undefined,
    registry: Registry,
    studio?: { readonly kit: SurfaceKit; readonly finish: NonNullable<BuildOptions["finish"]> },
    humanPaint?: BuildOptions["humanPaint"],
    prepared?: ReturnType<typeof buildCharacter>,
  ): void {
    this.cancelDetailPlacement();
    this.previewPlan();
    this.closeMotion();
    this.disposeParkedRig();
    this.dragStart = undefined;
    this.gizmo.detach();
    if (this.built) {
      this.built.group.removeFromParent();
      for (const [mesh, original] of this.studio) mesh.material = original;
      this.studio.clear();
      this.fan?.dispose();
      this.fan = undefined;
      if (this.doc !== doc && this.doc === this.comparisonDocument && doc)
        this.comparison = this.built;
      else this.built.dispose();
      this.built = undefined;
    }
    this.doc = doc;
    this.localCorners.clear();
    this.projectionRevision++;
    this.registry = registry;
    if (doc && studio) {
      this.buildOptions = () => this.characterOptions(studio, humanPaint);
      this.built = prepared ?? buildCharacter(doc, this.buildOptions());
      this.fan = fanDisplay(this.built);
      this.built.group.traverse((node) => {
        if (isMesh(node)) {
          node.castShadow = true;
          this.studio.set(node, node.material);
        }
      });
      this.setDisplay(this.mode);
      this.scene.add(this.built.group);
      if (!this.framed) {
        this.frame();
        this.framed = true;
      }
    }
    this.rebuildLocations(doc);
    this.select(this.selected && this.built?.parts.has(this.selected) ? this.selected : null);
    this.request();
  }

  shows(doc: CharacterDocument): boolean {
    return this.doc === doc && this.built !== undefined;
  }

  clearCharacter(registry: Registry): void {
    this.rememberComparison();
    this.setDraftGhost();
    this.show(undefined, registry);
  }

  get selection(): string | null {
    return this.selected;
  }

  select(partId: string | null): void {
    if (this.placement && this.selected !== partId) this.cancelDetailPlacement();
    this.selected = partId;
    this.outlinedParts = new Set(selectionOutline(this.doc, partId));
    this.attachGizmo();
    this.request();
  }

  highlightPart(id: string | null) {
    this.agentPart = id;
    this.request();
  }

  previewAffectedParts(ids: readonly string[], source: symbol) {
    this.actionPreviews.delete(source);
    if (ids.length) this.actionPreviews.set(source, new Set(ids));
    this.actionParts = [...this.actionPreviews.values()].at(-1) ?? new Set();
    this.request();
  }

  flashParts(ids: readonly string[]) {
    clearTimeout(this.flashTimer);
    this.flashedParts = new Set(ids);
    this.request();
    this.flashTimer = setTimeout(() => {
      this.flashedParts.clear();
      this.request();
    }, 950);
  }

  rememberComparison(before?: CharacterDocument) {
    this.peekBeforeEdit(false);
    this.comparison?.dispose();
    this.comparison = undefined;
    this.comparisonDocument = before;
  }

  peekBeforeEdit(held: boolean) {
    if (this.comparison && held !== this.comparingEdit) {
      this.comparingEdit = held;
      if (held) {
        this.comparison.group.visible = true;
        this.scene.add(this.comparison.group);
        if (this.built) this.built.group.visible = false;
      } else {
        this.comparison.group.removeFromParent();
        if (this.built && !this.planPreview) this.built.group.visible = true;
      }
      this.request();
    }
  }

  private characterOptions(
    studio: { readonly kit: SurfaceKit; readonly finish: NonNullable<BuildOptions["finish"]> },
    humanPaint?: BuildOptions["humanPaint"],
  ): BuildOptions {
    const materials = surfaceMaterials(studio.kit);
    return {
      materials,
      groomMaterials: materials,
      wingMaterials: materials,
      human: this.human,
      humanPaint,
      finish: studio.finish,
    };
  }

  setDraftGhost(next?: {
    original: CharacterDocument;
    document: CharacterDocument;
    studio: Parameters<EditorViewport["characterOptions"]>[0];
    humanPaint?: BuildOptions["humanPaint"];
  }) {
    const replacement =
      next &&
      buildDraftGhost(
        next.original,
        next.document,
        this.characterOptions(next.studio, next.humanPaint),
        new T.Color(this.workshopColor("--draft")),
      );
    this.draftGhost?.dispose();
    this.draftGhost = replacement;
    if (replacement) {
      this.scene.add(replacement.group);
      this.frameDraftInVisibleArea();
    }
    this.request();
  }

  showDraftGhost(visible: boolean) {
    this.draftGhostVisible = visible;
    this.request();
  }

  peekBeforeDraft(peeking: boolean) {
    this.comparingDraft = peeking;
    this.request();
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    this.attachGizmo();
    this.request();
  }

  private attachGizmo(): void {
    const part = this.selected === null ? undefined : this.built?.parts.get(this.selected);
    if (this.jointsVisible() && this.pickedBone && this.posing?.guiding && !this.pickingSurface) {
      this.gizmo.setSpace("world");
      this.gizmo.setMode("translate");
      this.gizmo.attach(this.posing.target);
      return;
    }
    if (this.motion && this.pickingSurface) {
      this.gizmo.detach();
      return;
    }
    if (this.jointsVisible() && this.pickedBone) {
      this.gizmo.showE = false;
      this.gizmo.showXYZE = false;
      this.gizmo.setSpace("local");
      this.gizmo.setMode(this.jointMode);
      this.gizmo.attach(this.pickedBone);
      return;
    }
    this.gizmo.setSize(0.9);
    if (this.motion || this.placement || !part || this.tool === "select") {
      this.gizmo.detach();
      return;
    }
    this.gizmo.showE = true;
    this.gizmo.showXYZE = true;
    this.gizmo.setMode(this.tool);
    this.gizmo.setSpace(this.tool === "translate" ? "world" : "local");
    this.gizmo.attach(part.object);
  }

  setDisplay(mode: DisplayMode): void {
    this.jointHighlight?.restore();
    const changed = this.mode !== mode;
    this.mode = mode;
    const material = mode === "clay" ? this.clay : this.silhouette;
    for (const [mesh, original] of this.studio)
      mesh.material =
        mode === "studio"
          ? original
          : Array.isArray(original)
            ? original.map(() => material)
            : material;
    this.scene.background =
      mode === "studio"
        ? this.studioBackground
        : new T.Color(
            this.workshopColor(mode === "silhouette" ? "--text-secondary" : "--surface-control"),
          );
    if (changed) this.hudListeners.forEach((listener) => listener());
    this.request();
  }

  private setPreset(preset: CameraAngle | null) {
    if (this.preset === preset) return;
    this.preset = preset;
    this.hudListeners.forEach((listener) => listener());
  }

  subscribeHud(listener: () => void) {
    this.hudListeners.add(listener);
    return () => {
      this.hudListeners.delete(listener);
    };
  }

  cameraChoice() {
    return this.preset;
  }

  setAngle(angle: CameraAngle): void;
  setAngle(angle: CameraAngle, signal: AbortSignal | undefined): void | Promise<void>;
  setAngle(angle: CameraAngle, signal?: AbortSignal): void | Promise<void> {
    const part = this.selected === null ? undefined : this.built?.parts.get(this.selected);
    const pose = this.framePose(part && partBounds(part.object), directions[angle]);
    if (!signal) {
      this.applyCameraPose(pose);
      this.setPreset(angle);
      return;
    }
    return this.animateCamera(pose, signal, angle).then(() => this.setPreset(angle));
  }

  setCameraPose(pose: CameraPose, signal?: AbortSignal): void | Promise<void> {
    this.setPreset(null);
    if (signal) return this.animateCamera(pose, signal);
    this.applyCameraPose(pose);
  }

  private applyCameraPose({ position, target }: CameraPose) {
    const damping = this.orbit.enableDamping;
    this.settingCamera = true;
    this.orbit.enableDamping = false;
    try {
      this.orbit.update();
      this.orbit.target.set(...target);
      this.camera.position.set(...position);
      this.orbit.update();
    } finally {
      this.orbit.enableDamping = damping;
      this.settingCamera = false;
    }
    this.request();
  }

  private animateCamera(pose: CameraPose, signal: AbortSignal, angle = "pose") {
    signal.throwIfAborted();
    if (this.disposed) return Promise.reject(this.lifetime.signal.reason);
    if (document.hidden) {
      this.applyCameraPose(pose);
      return Promise.resolve();
    }
    const reduced = this.reducedMotion.matches;
    const start = performance.now();
    const token = getComputedStyle(this.host).getPropertyValue("--motion-camera").trim();
    const value = Number.parseFloat(token);
    const duration = value > 0 ? value * (token.endsWith("ms") ? 1 : 1_000) : reduced ? 120 : 450;
    const from = this.orbit.target.clone();
    const to = new T.Vector3(...pose.target);
    const a = this.camera.position.clone().sub(from);
    const b = new T.Vector3(...pose.position).sub(to);
    const startDistance = a.length();
    const endDistance = b.length();
    const turn = new T.Quaternion().setFromUnitVectors(a.normalize(), b.normalize());
    const rotation = new T.Quaternion();
    const target = new T.Vector3();
    const position = new T.Vector3();
    const overlay = reduced ? this.cameraCrossfade() : undefined;
    if (reduced) this.applyCameraPose(pose);
    this.host.dataset["cameraMoving"] = angle;
    const cancellation = AbortSignal.any([signal, this.lifetime.signal]);
    return new Promise<void>((resolve, reject) => {
      let frame = 0;
      let deadline: ReturnType<typeof setTimeout>;
      const cleanup = () => {
        cancelAnimationFrame(frame);
        clearTimeout(deadline);
        overlay?.remove();
        delete this.host.dataset["cameraMoving"];
        cancellation.removeEventListener("abort", abort);
        document.removeEventListener("visibilitychange", visibility);
      };
      const abort = () => {
        cleanup();
        reject(cancellation.reason);
      };
      const finish = () => {
        cleanup();
        this.applyCameraPose(pose);
        resolve();
      };
      const visibility = () => {
        if (document.hidden) finish();
      };
      const tick = (now: number) => {
        const t = T.MathUtils.clamp((now - start) / duration, 0, 1);
        if (t >= 1) return finish();
        if (!reduced) {
          const eased = t * t * (3 - 2 * t);
          target.lerpVectors(from, to, eased);
          rotation.identity().slerp(turn, eased);
          position
            .copy(a)
            .applyQuaternion(rotation)
            .multiplyScalar(T.MathUtils.lerp(startDistance, endDistance, eased))
            .add(target);
          this.applyCameraPose({ position: position.toArray(), target: target.toArray() });
        }
        frame = requestAnimationFrame(tick);
      };
      cancellation.addEventListener("abort", abort, { once: true });
      document.addEventListener("visibilitychange", visibility);
      deadline = setTimeout(finish, duration + 100);
      frame = requestAnimationFrame(tick);
    });
  }

  private cameraCrossfade() {
    const canvas = this.renderer.domElement;
    const overlay = document.createElement("canvas");
    overlay.width = canvas.width;
    overlay.height = canvas.height;
    const context = overlay.getContext("2d");
    if (!context) return;
    this.renderScene(this.camera, true);
    context.drawImage(canvas, 0, 0);
    overlay.setAttribute("aria-hidden", "true");
    overlay.dataset["workshopMotion"] = "camera-crossfade";
    this.host.append(overlay);
    return overlay;
  }

  cycleDisplay() {
    const next =
      displayModes[(displayModes.indexOf(this.mode) + 1) % displayModes.length] ?? "studio";
    this.setDisplay(next);
  }

  focusSelection(): void;
  focusSelection(signal: AbortSignal | undefined): void | Promise<void>;
  focusSelection(signal?: AbortSignal): void | Promise<void> {
    const part = this.selected === null ? undefined : this.built?.parts.get(this.selected);
    const pose = this.framePose(
      part && partBounds(part.object),
      this.camera.position.clone().sub(this.orbit.target).normalize(),
    );
    if (signal) return this.animateCamera(pose, signal, "focus");
    this.applyCameraPose(pose);
  }

  frame(bounds?: T.Box3, along = directions.threequarter): void {
    const pose = this.framePose(bounds, along);
    this.applyCameraPose(pose);
    if (!bounds) this.automaticPose = pose;
    this.setPreset(along === directions.threequarter ? "threequarter" : null);
  }

  frameMotion() {
    const preview = this.motion;
    if (!preview) return;
    const { time, rig } = preview;
    const bounds = new T.Box3().setFromObject(rig.actor);
    const margin = bounds.getSize(new T.Vector3()).length() * 0.16;
    const point = new T.Vector3();
    for (let sample = 0; sample <= 8; sample++) {
      preview.seek(sample / 8);
      rig.actor.updateMatrixWorld(true);
      for (const bone of rig.skeleton.bones) bounds.expandByPoint(bone.getWorldPosition(point));
    }
    preview.seek(time);
    bounds.expandByScalar(margin);
    const direction = this.camera.position.clone().sub(this.orbit.target).normalize();
    this.applyCameraPose(this.framePose(bounds, direction));
  }

  reframeUnmoved() {
    const pose = this.automaticPose;
    if (
      !pose ||
      this.camera.position.distanceToSquared(new T.Vector3(...pose.position)) > 1e-8 ||
      this.orbit.target.distanceToSquared(new T.Vector3(...pose.target)) > 1e-8
    )
      return false;
    this.frame();
    return true;
  }

  setVisibleArea(area: ViewportArea) {
    const prior = this.visibleArea;
    this.visibleArea = area;
    if (
      prior?.right !== area.right ||
      prior.left !== area.left ||
      prior.bottom !== area.bottom ||
      prior.top !== area.top
    ) {
      this.frameDraftInVisibleArea();
      const framed = !this.draftGhost && !this.motion && this.reframeUnmoved();
      if (this.motion) this.keepJointInView();
      else if (!framed && !this.draftGhost && this.selection) {
        const part = this.built?.parts.get(this.selection);
        const bounds = part && partBounds(part.object);
        if (bounds) {
          const [x, y] = this.project(bounds.getCenter(new T.Vector3()).toArray());
          if (x < area.left || x > area.right || y < area.top || y > area.bottom) {
            const direction = this.camera.position.clone().sub(this.orbit.target).normalize();
            this.applyCameraPose(this.framePose(bounds, direction));
          }
        }
      }
    }
    this.projectionRevision++;
    this.request();
  }

  private frameDraftInVisibleArea() {
    const area = this.visibleArea;
    if (!this.draftGhost || !area || area.right >= this.host.clientWidth - 40) return;
    const bounds = new T.Box3().setFromObject(this.draftGhost.group);
    if (!bounds.isEmpty()) {
      const direction = this.camera.position.clone().sub(this.orbit.target).normalize();
      this.applyCameraPose(this.framePose(bounds, direction));
    }
  }

  private framePose(bounds: T.Box3 | undefined, along: T.Vector3): CameraPose {
    const box = bounds ?? new T.Box3();
    if (!bounds && this.built) box.setFromObject(this.built.group);
    if (box.isEmpty()) box.set(new T.Vector3(-0.5, 0, -0.5), new T.Vector3(0.5, 1.4, 0.5));
    const centre = box.getCenter(new T.Vector3());
    const size = Math.max(0.001, box.getSize(new T.Vector3()).length());
    const width = Math.max(1, this.host.clientWidth || this.cssWidth);
    const height = Math.max(1, this.host.clientHeight || this.cssHeight);
    const area = this.visibleArea ?? { left: 0, top: 0, right: width, bottom: height };
    const right = new T.Vector3(0, 1, 0).cross(along);
    if (right.lengthSq() < 0.00001) right.set(1, 0, 0);
    right.normalize();
    const up = along.clone().cross(right).normalize();
    const offset = new T.Vector3();
    const slope = Math.tan(T.MathUtils.degToRad(this.camera.fov / 2));
    const halfX = Math.max(16, (area.right - area.left) / 2 - 20);
    const halfY = Math.max(16, (area.bottom - area.top) / 2 - 20);
    const shiftX = (area.right + area.left - width) / 2;
    const shiftY = (area.bottom + area.top - height) / 2;
    let distance = 0.08;
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          offset.set(x, y, z).sub(centre);
          const depth = offset.dot(along);
          distance = Math.max(
            distance,
            depth +
              Math.max(
                Math.abs((offset.dot(right) * height) / (2 * slope) + shiftX * depth) / halfX,
                Math.abs((offset.dot(up) * height) / (2 * slope) - shiftY * depth) / halfY,
              ),
          );
        }
    const scale = (2 * distance * slope) / height;
    centre.addScaledVector(right, -shiftX * scale).addScaledVector(up, shiftY * scale);
    this.camera.near = Math.max(size / 500, 0.001);
    this.camera.far = Math.max(size * 60, distance + size, 10);
    this.camera.updateProjectionMatrix();
    return {
      target: centre.toArray(),
      position: centre.clone().addScaledVector(along, distance).toArray(),
    };
  }

  private pointerRay(x: number, y: number) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2((2 * (x - rect.left)) / rect.width - 1, 1 - (2 * (y - rect.top)) / rect.height),
      this.camera,
    );
    return ray;
  }

  private surfaceMeshes() {
    const meshes: T.Mesh[] = [];
    this.built?.group.traverseVisible((n) => {
      if (isMesh(n)) meshes.push(n);
    });
    return meshes;
  }

  private surfaceOwner(mesh: T.Object3D, a: number, b: number, c: number, blended: boolean) {
    const owners = blended && isMesh(mesh) && this.built?.blendOwners.get(mesh);
    if (owners) {
      const scores = new Map<string, number>();
      for (const vertex of [a, b, c]) {
        const w = owners.weight[vertex] ?? 1;
        for (const [idx, weight] of [
          [owners.first[vertex], w],
          [owners.second[vertex], 1 - w],
        ] as const) {
          const id = idx === undefined ? undefined : owners.ids[idx];
          if (id) scores.set(id, (scores.get(id) ?? 0) + weight);
        }
      }
      const id = [...scores].sort((left, right) => right[1] - left[1])[0]?.[0];
      if (id) return id;
    }
    for (let node: T.Object3D | null = mesh; node; node = node.parent) {
      const id: unknown = node.userData["partId"];
      if (typeof id === "string") return id;
    }
    return;
  }

  surfaceHit(x: number, y: number, blendedOwner = true, preferClothing = false, partId?: string) {
    if (!this.built || this.motion) return;
    const meshes = this.surfaceMeshes();
    const hits = this.pointerRay(x, y).intersectObjects(meshes, false);
    const front = hits[0];
    if (preferClothing && front) {
      const index = hits.findIndex((hit) => {
        if (hit.distance - front.distance > 0.035) return false;
        for (let node: T.Object3D | null = hit.object; node; node = node.parent) {
          const id: unknown = node.userData["partId"];
          if (typeof id !== "string") continue;
          const part = this.doc?.parts.find((part) => part.id === id);
          return !!part && !!outfitFit.read(part.features);
        }
        return false;
      });
      if (index > 0) hits.unshift(...hits.splice(index, 1));
    }
    for (const hit of hits) {
      if (!hit.face) continue;
      const id = this.surfaceOwner(hit.object, hit.face.a, hit.face.b, hit.face.c, blendedOwner);
      if (!id || (partId && id !== partId)) continue;
      const normal = hit.face.normal
        .clone()
        .applyNormalMatrix(new T.Matrix3().getNormalMatrix(hit.object.matrixWorld));
      if (partId && normal.dot(this.camera.position.clone().sub(hit.point)) <= 0) continue;
      return {
        id,
        world: hit.point.toArray(),
        normal: normal.toArray(),
        mesh: hit.object,
        face: hit.faceIndex ?? 0,
        skin: skinMeshData.has(hit.object),
      };
    }
    return;
  }

  private detailSpan(parent: Part) {
    const host = this.built?.parts.get(parent.id);
    if (!host) throw new Error("Select a visible part.");
    const inverse = this.branchMatrix(parent.id, "mount").invert();
    return Math.max(0.025, ...partBounds(host.object, inverse).getSize(new T.Vector3()).toArray());
  }

  private detailContact(id: string, world: Vec3, normal: Vec3, span: number): DetailAttachment {
    const inverse = this.branchMatrix(id, "mount").invert();
    return {
      point: new T.Vector3(...world).applyMatrix4(inverse).toArray(),
      normal: new T.Vector3(...normal).transformDirection(inverse).toArray(),
      span,
    };
  }

  detailAtViewCentre(parent: Part, shape: DetailShape) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const area = this.visibleArea;
    const x = area ? (area.left + area.right) / 2 : rect.width / 2;
    const y = area ? (area.top + area.bottom) / 2 : rect.height / 2;
    const span = this.detailSpan(parent);
    const hit = this.placementHit(parent.id, rect.left + x, rect.top + y);
    if (!hit) throw new Error("Bring the selected part into view.");
    return addDetail(parent, shape, this.detailContact(parent.id, hit.world, hit.normal, span));
  }

  private placementHit(id: string, x: number, y: number): PlacementContact | undefined {
    const saved = this.placement?.contact;
    if (saved?.x === x && saved.y === y && saved.revision === this.projectionRevision)
      return saved.hit;
    const hit = this.findPlacementHit(id, x, y);
    if (this.placement) this.placement.contact = { x, y, revision: this.projectionRevision, hit };
    return hit;
  }

  private findPlacementHit(id: string, x: number, y: number) {
    const hit = this.surfaceHit(x, y, true, false, id);
    if (hit) return { world: hit.world, normal: hit.normal };
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nearest = nearestPartContact(
      this.camera,
      this.surfaceMeshes().filter(
        (mesh) =>
          this.built?.blendOwners.get(mesh)?.ids.includes(id) ||
          this.surfaceOwner(mesh, 0, 0, 0, false) === id,
      ),
      new T.Vector2((2 * (x - rect.left)) / rect.width - 1, 1 - (2 * (y - rect.top)) / rect.height),
      (mesh, a, b, c) => this.surfaceOwner(mesh, a, b, c, true) === id,
    );
    return nearest && { world: nearest.world.toArray(), normal: nearest.normal.toArray() };
  }

  beginDetailPlacement(
    parent: Part,
    shape: DetailShape,
    commit: (part: Part, event: PointerEvent) => void,
    finish: () => void,
  ) {
    const doc = this.doc;
    if (!doc) throw new Error("Wait for the character to load.");
    const span = this.detailSpan(parent);
    const ghostColor = this.workshopColor("--person");
    const contactColor = this.workshopColor("--text");
    const part = addDetail(parent, shape, { point: [0, 0, 0], normal: [0, 1, 0], span });
    const ghost = buildCharacter(
      {
        format: doc.format,
        version: doc.version,
        id: doc.id,
        label: doc.label,
        requires: [],
        catalog: [],
        assets: [],
        poses: [],
        extensions: {},
        features: {},
        parts: [{ ...part, parent: null, color: ghostColor }],
      },
      { materials: clayMaterials() },
    );
    ghost.group.traverse((node) => {
      if (!isMesh(node)) return;
      node.castShadow = false;
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        material.transparent = true;
        material.opacity = 0.66;
        material.depthWrite = false;
        if (material instanceof T.MeshStandardMaterial) {
          material.emissive.set(ghostColor);
          material.emissiveIntensity = 0.55;
        }
      }
    });
    ghost.group.visible = false;
    ghost.group.matrixAutoUpdate = false;
    const marker = new T.Group();
    const ring = new T.Mesh(
      new T.RingGeometry(0.81, 1, 40).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({
        color: contactColor,
        toneMapped: false,
        side: T.DoubleSide,
        depthTest: false,
        depthWrite: false,
      }),
    );
    const tick = new T.Line(
      new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3(0, 2.2, 0)]),
      new T.LineBasicMaterial({
        color: contactColor,
        toneMapped: false,
        depthTest: false,
        depthWrite: false,
      }),
    );
    ring.renderOrder = 10;
    tick.renderOrder = 10;
    marker.add(ring, tick);
    marker.visible = false;
    this.cancelDetailPlacement();
    this.placement = {
      parent,
      part,
      span,
      ghost,
      marker,
      outlineParts: new Set([part.id]),
      outlineColor: new T.Color(ghostColor),
      commit,
      finish,
    };
    this.scene.add(ghost.group, marker);
    this.renderer.domElement.dataset["detailPlacement"] = "";
    this.attachGizmo();
    this.request();
  }

  cancelDetailPlacement() {
    const current = this.placement;
    if (!current) return false;
    this.placement = undefined;
    current.ghost.group.removeFromParent();
    current.ghost.dispose();
    current.marker.removeFromParent();
    current.marker.traverse((node) => {
      if (isMesh(node) || node instanceof T.Line) {
        const geometry: unknown = node.geometry;
        const material: unknown = node.material;
        if (geometry instanceof T.BufferGeometry) geometry.dispose();
        if (material instanceof T.Material) material.dispose();
      }
    });
    delete this.renderer.domElement.dataset["detailPlacement"];
    current.finish();
    this.attachGizmo();
    this.request();
    return true;
  }

  private placeDetail(part: Part, { point, normal }: DetailAttachment): Part {
    const rotation = new T.Quaternion()
      .setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(...normal))
      .toArray();
    return { ...part, position: point, rotation };
  }

  private workshopBackdrop() {
    const deep = this.workshopColor("--surface-deep");
    const hover = this.workshopColor("--surface-hover");
    const light = this.workshopColor("--paint-light");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const context = canvas.getContext("2d");
    if (!context) return new T.Color(deep);
    const gradient = context.createRadialGradient(128, 108, 0, 128, 108, 160);
    gradient.addColorStop(0, `color-mix(in srgb, ${hover} 80%, ${light})`);
    gradient.addColorStop(0.76, deep);
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    return texture;
  }

  private workshopColor(token: `--${string}`) {
    return themeColor(token, this.host);
  }

  private drawDetailPlacement() {
    const current = this.placement;
    if (!current) return;
    const hit = current.pointer && this.placementHit(current.parent.id, ...current.pointer);
    current.ghost.group.visible = current.marker.visible = !!hit;
    if (!hit) return;
    const normal = new T.Vector3(...hit.normal);
    const size = Math.max(0.001, this.pixelSize(hit.world) * 11);
    current.marker.position.set(...hit.world).addScaledVector(normal, size * 0.04);
    current.marker.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), normal);
    current.marker.scale.setScalar(size);
    const contact = this.detailContact(current.parent.id, hit.world, hit.normal, current.span);
    const { position, rotation } = this.placeDetail(current.part, contact);
    const frame = new T.Matrix4().compose(
      new T.Vector3(...position),
      new T.Quaternion(...rotation),
      new T.Vector3(1, 1, 1),
    );
    current.ghost.group.matrix.multiplyMatrices(
      this.branchMatrix(current.parent.id, "mount"),
      frame,
    );
    current.ghost.group.matrixWorldNeedsUpdate = true;
  }

  private pick(x: number, y: number) {
    return wingRoot(this.doc, this.surfaceHit(x, y, true, true)?.id ?? null);
  }

  planePoint(x: number, y: number, anchor: Vec3): Vec3 {
    const plane = new T.Plane().setFromNormalAndCoplanarPoint(
      this.camera.getWorldDirection(new T.Vector3()),
      new T.Vector3(...anchor),
    );
    return (
      this.pointerRay(x, y).ray.intersectPlane(plane, new T.Vector3()) ?? new T.Vector3(...anchor)
    ).toArray();
  }

  partPoint(id: string, p: Vec3, direction: "world" | "local" | "mount"): Vec3 {
    const part = this.built?.parts.get(id);
    if (!part) throw new Error("Select a visible part.");
    const v = new T.Vector3(...p);
    return (
      direction === "world"
        ? part.object.localToWorld(v)
        : (direction === "mount" ? part.mount : part.object).worldToLocal(v)
    ).toArray();
  }

  branchMatrix(id: string, kind: "object" | "mount") {
    const node = this.built?.parts.get(id)?.[kind];
    if (!node) throw new Error("Choose a visible branch.");
    node.updateWorldMatrix(true, false);
    return node.matrixWorld.clone();
  }
  viewAxis() {
    return this.camera.getWorldDirection(new T.Vector3()).negate().toArray();
  }
  pixelSize(world: Vec3) {
    const cameraPoint = new T.Vector3(...world).applyMatrix4(this.camera.matrixWorldInverse);
    return (
      (-2 * cameraPoint.z * Math.tan(T.MathUtils.degToRad(this.camera.fov / 2))) /
      this.renderer.domElement.clientHeight
    );
  }
  skinBrush(
    hit: NonNullable<ReturnType<EditorViewport["surfaceHit"]>>,
    reach: number,
    mirror: boolean,
  ) {
    if (!this.built || !this.doc) throw new Error("Choose an adult body.");
    return startSkinStroke(
      this.built.group,
      hit.mesh,
      hit.face,
      hit.world,
      humanCorrections.read(this.doc.features),
      reach,
      mirror,
    );
  }
  partBrush(id: string, mirror: boolean) {
    const node = this.built?.parts.get(id)?.object;
    if (!node) throw new Error("Choose a visible part.");
    return { ...previewPull(node), mirrorX: mirror ? mirrorCentre(node) : undefined };
  }
  brushReach(id: string, metres: number): Vec3 {
    const s =
      this.built?.parts.get(id)?.object.getWorldScale(new T.Vector3()) ?? new T.Vector3(1, 1, 1);
    const radius = (axis: number) => T.MathUtils.clamp(metres / Math.abs(axis), 0.001, 20);
    return [radius(s.x), radius(s.y), radius(s.z)];
  }

  graft(
    donor: CharacterDocument,
    root: Part,
    target: Part,
    mode: Parameters<typeof graftComponent>[6],
    fit: boolean,
    shelfChildren?: boolean,
  ) {
    if (!this.doc || !this.built) throw new Error("Select a destination part.");
    const built = buildCharacter(donor, { materials: clayMaterials(), human: this.human });
    try {
      return graftComponent(
        donor,
        root,
        built,
        this.doc,
        target,
        this.built,
        mode,
        fit,
        this.human,
        shelfChildren,
      );
    } finally {
      built.dispose();
    }
  }

  private sizePreview: { doc: CharacterDocument; image: string } | undefined;
  private measured: { doc: CharacterDocument; box: T.Box3 } | undefined;

  private visibleBounds() {
    if (this.doc && this.measured?.doc === this.doc) return this.measured.box;
    const box = new T.Box3(),
      v = new T.Vector3();
    this.built?.group.updateWorldMatrix(true, true);
    this.built?.group.traverseVisible((n) => {
      if (!isMesh(n)) return;
      const pos = n.geometry.getAttribute("position");
      for (let i = 0; i < pos.count; i++)
        box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(n.matrixWorld));
    });
    if (this.doc) this.measured = { doc: this.doc, box };
    return box;
  }

  height() {
    return this.visibleBounds().getSize(new T.Vector3()).y;
  }

  comparisonImage() {
    if (!this.doc || !this.built) return "";
    if (this.sizePreview?.doc === this.doc) return this.sizePreview.image;
    const box = this.visibleBounds(),
      span = box.getSize(new T.Vector3()),
      centre = box.getCenter(new T.Vector3());
    const height = Math.max(0.01, span.y) * 1.04,
      width = Math.max(0.01, span.x) * 1.04;
    const camera = new T.OrthographicCamera(
      -width / 2,
      width / 2,
      height / 2,
      -height / 2,
      0.01,
      span.z * 2 + 4,
    );
    camera.position.copy(centre);
    camera.position.z += span.z + 1;
    camera.lookAt(centre);
    const canvas = document.createElement("canvas");
    canvas.height = 144;
    canvas.width = Math.max(1, Math.min(512, Math.round((144 * width) / height)));
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    const target = new T.WebGLRenderTarget(canvas.width, canvas.height);
    target.texture.colorSpace = T.SRGBColorSpace;
    const previous = this.renderer.getRenderTarget(),
      pixels = new Uint8Array(canvas.width * canvas.height * 4);
    const hidden = this.scene.children.filter(
      (node) => node.visible && node !== this.built?.group && !(node instanceof T.Light),
    );
    try {
      for (const node of hidden) node.visible = false;
      this.renderer.setRenderTarget(target);
      this.fitShadow(camera, centre);
      this.renderer.render(this.scene, camera);
      this.renderer.readRenderTargetPixels(target, 0, 0, canvas.width, canvas.height, pixels);
    } finally {
      this.renderer.setRenderTarget(previous);
      for (const node of hidden) node.visible = true;
      target.dispose();
    }
    const result = ctx.createImageData(canvas.width, canvas.height),
      stride = canvas.width * 4;
    for (let y = 0; y < canvas.height; y++)
      result.data.set(
        pixels.subarray(y * stride, (y + 1) * stride),
        (canvas.height - 1 - y) * stride,
      );
    ctx.putImageData(result, 0, 0);
    const image = canvas.toDataURL();
    this.sizePreview = { doc: this.doc, image };
    return image;
  }

  private beginDrag(): void {
    const object = this.gizmo.object;
    if (!object || this.selected === null) return;
    object.updateWorldMatrix(true, false);
    this.dragStart = {
      position: object.getWorldPosition(new T.Vector3()),
      quaternion: object.quaternion.clone(),
      scale: object.scale.clone(),
      part: this.selected,
    };
    this.events.onDragStart(this.selected);
  }

  private endDrag(event?: PointerEvent): void {
    const start = this.dragStart;
    this.dragStart = undefined;
    const object = this.gizmo.object;
    if (!start || !object || !this.doc) return;
    object.updateWorldMatrix(true, false);
    this.events.onDragEnd(start.part, this.transformOf(start, object), event);
  }

  private transformOf(
    start: { position: T.Vector3; quaternion: T.Quaternion; scale: T.Vector3; part: string },
    object: T.Object3D,
  ): Transform | undefined {
    const doc = this.doc;
    if (!doc) return undefined;
    switch (this.tool) {
      case "translate": {
        const delta = object.getWorldPosition(new T.Vector3()).sub(start.position);
        if (delta.length() < 1e-6) return undefined;
        const local = worldDeltaInParent(
          doc,
          start.part,
          [delta.x, delta.y, delta.z],
          this.registry,
        );
        return local ? { kind: "translate", translate: [local[0], local[1], local[2]] } : undefined;
      }
      case "rotate": {
        const r = start.quaternion.clone().invert().multiply(object.quaternion).normalize();
        if (Math.abs(r.w) > 1 - 1e-9) return undefined;
        return { kind: "rotate", rotate: [r.x, r.y, r.z, r.w] };
      }
      case "scale": {
        const s: [number, number, number] = [
          clampScale(object.scale.x / start.scale.x),
          clampScale(object.scale.y / start.scale.y),
          clampScale(object.scale.z / start.scale.z),
        ];
        if (s.every((v) => Math.abs(v - 1) < 1e-6)) return undefined;
        return { kind: "scale", scale: s };
      }
      case "select":
        return undefined;
    }
  }

  private resize(): void {
    const rect = this.host.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (!width || !height) return;
    this.cssWidth = width;
    this.cssHeight = height;
    this.projectionRevision++;
    const ratio = globalThis.devicePixelRatio || 1;
    const size = this.renderer.getSize(new T.Vector2());
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    if (size.x !== width || size.y !== height) this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  get resolution(): { width: number; height: number; cssWidth: number; cssHeight: number } {
    const canvas = this.renderer.domElement;
    return {
      width: canvas.width,
      height: canvas.height,
      cssWidth: canvas.clientWidth,
      cssHeight: canvas.clientHeight,
    };
  }

  portraitGuide(id: string) {
    const object = this.built?.parts.get(id)?.object;
    const face = object?.userData["faceSurface"]
      ? object
      : object?.children.find((c) => c.userData["faceSurface"]);
    if (!face || !isMesh(face)) throw new Error("Choose a built-in head or traced face.");
    const { center, factor, half } = portraitFrame(face);
    const mesh = new T.Mesh(face.geometry, face.material);
    mesh.scale.copy(factor);
    mesh.position.copy(center).multiply(factor).negate();
    const scene = new T.Scene();
    scene.background = new T.Color(this.workshopColor("--surface-hover"));
    const light = new T.DirectionalLight(0xffffff, 2);
    light.position.set(2, 3, 4);
    scene.add(mesh, new T.AmbientLight(0xffffff, 1.8), light);
    const w = this.renderer.domElement.width,
      h = this.renderer.domElement.height;
    const vertical = half * Math.max(1, h / w),
      horizontal = (vertical * w) / h;
    const camera = new T.OrthographicCamera(-horizontal, horizontal, vertical, -vertical, 0.01, 10);
    camera.position.z = 3;
    this.renderer.render(scene, camera);
    const image = document.createElement("canvas");
    image.width = w;
    image.height = h;
    image.getContext("2d")?.drawImage(this.renderer.domElement, 0, 0);
    this.request();
    return {
      image,
      pick: (u: number, v: number): Vec3 => {
        const ray = new T.Raycaster();
        ray.setFromCamera(new T.Vector2(u * 2 - 1, 1 - v * 2), camera);
        const hit = ray.intersectObject(mesh, false)[0];
        if (!hit) throw new Error("Click a point on the face.");
        return hit.point.toArray();
      },
    };
  }

  proposalGuide() {
    const built = this.built;
    if (!built) throw new Error("Open the proposal before requesting a refinement.");
    type Point = [number, number, number];
    const regions: { id: string; pivot: Point; bounds: [Point, Point] | null }[] = [];
    const surfaceMarks: { name: string; region: string; world: Point }[] = [];
    const roots = new Map([...built.parts].map(([id, p]) => [p.object, id]));
    built.group.updateWorldMatrix(true, true);
    for (const [id, part] of built.parts) {
      const box = new T.Box3(),
        round = (v: T.Vector3): Point => [
          Number(v.x.toFixed(3)),
          Number(v.y.toFixed(3)),
          Number(v.z.toFixed(3)),
        ];
      function visit(node: T.Object3D) {
        if (!node.visible || (node !== part.object && roots.has(node))) return;
        if (isMesh(node)) {
          if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
          if (node.geometry.boundingBox)
            box.union(node.geometry.boundingBox.clone().applyMatrix4(node.matrixWorld));
        }
        for (const child of node.children) visit(child);
      }
      visit(part.object);
      regions.push({
        id,
        pivot: round(part.object.getWorldPosition(new T.Vector3())),
        bounds: box.isEmpty() ? null : [round(box.min), round(box.max)],
      });
      const original = this.doc?.parts.find((p) => p.id === id);
      if (original)
        for (const mark of figureLocations.read(original.features)?.marks ?? [])
          surfaceMarks.push({
            name: mark.name,
            region: id,
            world: round(part.object.localToWorld(new T.Vector3(...mark.at))),
          });
    }
    return {
      spatialGuide: {
        units:
          "Metres in standing world space, +X character left, +Y up, +Z front. Bounds exclude child parts.",
        regions,
      },
      surfaceMarks,
    };
  }

  async measuredView(target: string | null, rear = false) {
    const built = this.built;
    const subject = target ? built?.parts.get(target)?.object : built?.group;
    if (!built || !subject) throw new Error("Select the part to capture.");
    subject.updateWorldMatrix(true, true);
    const roots = new Set([...built.parts.values()].map((p) => p.object));
    const scene = new T.Scene();
    scene.background = this.scene.background;
    this.scene.traverse((light) => {
      if (light instanceof T.Light) scene.add(light.clone());
    });
    function collect(node: T.Object3D) {
      if ((!node.visible && node !== subject) || (target && node !== subject && roots.has(node)))
        return;
      if (isMesh(node)) {
        const clone = node.clone(false);
        clone.matrixAutoUpdate = false;
        clone.matrix.copy(node.matrixWorld);
        scene.add(clone);
      }
      for (const child of node.children) collect(child);
    }
    collect(subject);
    const box = new T.Box3().setFromObject(scene, true);
    if (box.isEmpty()) throw new Error("This part has no visible geometry to capture.");
    const size = box.getSize(new T.Vector3());
    const centre = box.getCenter(new T.Vector3());
    const radius = Math.max(0.035, size.length() * 0.56);
    const source = this.renderer.domElement;
    const aspect = source.width / source.height;
    const half = radius / Math.min(aspect, 1);
    const camera = new T.OrthographicCamera(
      -half * aspect,
      half * aspect,
      half,
      -half,
      0.01,
      8 * radius + 4,
    );
    const direction = rear
      ? new T.Vector3(-0.7, 0.16, -1)
      : target
        ? new T.Vector3(0.62, 0.1, 1)
        : new T.Vector3(0.45, 0.18, 1);
    camera.position.copy(centre).addScaledVector(direction.normalize(), radius * 3.5 + 2);
    camera.lookAt(centre);
    const image = document.createElement("canvas");
    image.width = image.height = 448;
    const ctx = image.getContext("2d");
    if (!ctx) throw new Error("Cannot capture a reference view.");
    try {
      this.renderer.render(scene, camera);
      const side = Math.min(source.width, source.height);
      ctx.drawImage(
        source,
        (source.width - side) / 2,
        (source.height - side) / 2,
        side,
        side,
        0,
        0,
        448,
        448,
      );
    } finally {
      this.request();
    }
    const blob = await new Promise<Blob>((resolve, reject) =>
      image.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Could not encode the reference view."))),
        "image/jpeg",
        0.84,
      ),
    );
    return { bytes: new Uint8Array(await blob.arrayBuffer()), height: size.y };
  }

  sessionCamera() {
    const round = (value: number) => Math.round(value * 1000) / 1000;
    return {
      position: this.camera.position.toArray().map(round),
      target: this.orbit.target.toArray().map(round),
      shading: this.mode,
    };
  }

  captureLive(longEdge: number) {
    return this.capture("current", false, { includeOverlays: true, longEdge });
  }

  async captureWindow(
    longEdge: number,
    signal: AbortSignal,
    api: {
      captureViewport: (
        longEdge: number,
        bounds: Parameters<DesktopApi["captureViewport"]>[2],
      ) => ReturnType<DesktopApi["captureViewport"]>;
      sceneOnly?: boolean;
    },
  ) {
    const obstruction = api.sceneOnly ? undefined : watchViewportObstructions(this.host);
    try {
      const frame = await captureViewportFrame(
        signal,
        async () => {
          await this.afterFrame(signal);
          return this.captureLive(longEdge);
        },
        async () => {
          await this.afterFrame(signal);
          const { left, top, right, bottom } = this.host.getBoundingClientRect();
          return api.captureViewport(longEdge, {
            left,
            top,
            right,
            bottom,
            innerWidth,
            innerHeight,
          });
        },
        () => obstruction?.check() ?? false,
        api.sceneOnly,
      );
      const draftParts = this.visibleDraftParts();
      return {
        ...frame,
        ...(draftParts ? { draftParts } : {}),
        cameraPreset: this.cameraChoice() ?? "custom",
      };
    } finally {
      obstruction?.close();
    }
  }

  async capture(
    view: "current" | "front" | "side" | "back",
    frameHead: boolean,
    { includeOverlays = false, longEdge }: { includeOverlays?: boolean; longEdge?: number } = {},
  ): Promise<Uint8Array> {
    let camera: T.Camera = this.camera;
    const target = this.orbit.target.clone();
    if (view !== "current") {
      const along = {
        front: new T.Vector3(0, 0, 1),
        portrait: new T.Vector3(-2.06, 0, 4.33).normalize(),
        side: new T.Vector3(1, 0, 0),
        back: new T.Vector3(0, 0, -1),
      }[view];
      let distance = this.camera.position.distanceTo(target);
      if (frameHead) {
        const bounds = new T.Box3();
        for (const face of this.built?.faces.keys() ?? []) bounds.expandByObject(face, true);
        if (bounds.isEmpty()) {
          for (const bp of this.built?.parts.values() ?? []) {
            if (bp.part.motion === "head") bounds.expandByObject(bp.object, true);
          }
        }
        const selected = this.selected && this.built?.parts.get(this.selected);
        if (bounds.isEmpty() && selected) bounds.expandByObject(selected.object, true);
        if (bounds.isEmpty())
          throw new Error("Select the head to capture a portrait depth reference.");
        bounds.getCenter(target);
        const size = bounds.getSize(new T.Vector3());
        const aspect = this.camera.aspect;
        const halfHeight = 0.55 * Math.max(size.y, size.x / aspect, size.z / aspect, 0.001);
        const halfWidth = halfHeight * aspect;
        distance = Math.max(1, size.length() * 2);
        camera = new T.OrthographicCamera(
          -halfWidth,
          halfWidth,
          halfHeight,
          -halfHeight,
          0.001,
          2 * distance,
        );
      } else {
        camera = this.camera.clone();
      }
      camera.position.copy(target).addScaledVector(along, distance);
      camera.lookAt(target);
    }
    const helper = this.gizmo.getHelper();
    const shown = helper.visible;
    if (!includeOverlays) helper.visible = false;
    let image: Promise<Blob>;
    try {
      this.fitShadow(camera, target);
      this.renderScene(camera, includeOverlays && view === "current");
      const canvas = this.renderer.domElement;
      const size = Math.max(canvas.width, canvas.height);
      if (longEdge && size > longEdge) {
        const scale = longEdge / size;
        const width = Math.max(1, Math.round(canvas.width * scale));
        const height = Math.max(1, Math.round(canvas.height * scale));
        const output = new OffscreenCanvas(width, height);
        const context = output.getContext("2d");
        if (!context) throw new Error("The view could not be resized.");
        context.drawImage(canvas, 0, 0, width, height);
        image = output.convertToBlob({ type: "image/png" });
      } else {
        image = new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error("The view could not be captured."));
          }, "image/png");
        });
      }
    } finally {
      helper.visible = shown;
      this.request();
    }
    return new Uint8Array(await (await image).arrayBuffer());
  }

  onFrame: (() => void) | undefined;
  project(point: readonly [number, number, number]): readonly [number, number] {
    const v = new T.Vector3(...point).project(this.camera);
    return [((v.x + 1) * this.cssWidth) / 2, ((1 - v.y) * this.cssHeight) / 2];
  }

  projectionStamp() {
    return this.projectionRevision;
  }

  private anchorMatrix(id: string, point: T.Vector3) {
    const part = this.built?.parts.get(id);
    if (!part) return undefined;
    part.object.updateWorldMatrix(true, false);
    const region = this.motion?.rig.regions.get(id);
    if (!region) return part.object.matrixWorld;
    const world = point.clone().applyMatrix4(part.object.matrixWorld);
    const rig = this.motion?.rig;
    let distance = Infinity;
    let transform = part.object.matrixWorld;
    for (const [index, centre] of region.points.entries()) {
      const bone = region.bones[index];
      const inverse = bone && rig?.skeleton.boneInverses[rig.skeleton.bones.indexOf(bone)];
      const squared = centre.distanceToSquared(world);
      if (!bone || !inverse || squared >= distance) continue;
      bone.updateWorldMatrix(true, false);
      transform = bone.matrixWorld.clone().multiply(inverse).multiply(part.object.matrixWorld);
      distance = squared;
    }
    return transform;
  }

  projectAnchor(id: string, point: Vec3) {
    const local = new T.Vector3(...point);
    const matrix = this.anchorMatrix(id, local);
    const projected = matrix && local.applyMatrix4(matrix).project(this.camera);
    if (
      !projected ||
      Math.abs(projected.x) > 1 ||
      Math.abs(projected.y) > 1 ||
      Math.abs(projected.z) > 1 ||
      !Number.isFinite(projected.z)
    )
      return undefined;
    return [
      ((1 + projected.x) * this.cssWidth) / 2,
      ((1 - projected.y) * this.cssHeight) / 2,
    ] as const;
  }

  projectSelectionBounds(id: string) {
    const group = this.outlinedParts;
    if (!group || group.size <= 1 || id !== this.selected) return this.projectPartBounds(id);
    const bounds = new T.Box2();
    for (const part of group) {
      const projected = this.projectPartBounds(part);
      if (projected) bounds.union(projected);
    }
    return bounds.isEmpty() ? undefined : bounds;
  }

  projectPartBounds(id: string) {
    const part = this.built?.parts.get(id);
    if (!part) return undefined;
    let corners = this.localCorners.get(id);
    if (!corners) {
      const { min, max } = partBounds(part.object);
      const local = part.object.matrixWorld.clone().invert();
      corners = Array.from({ length: 8 }, (_, index) =>
        new T.Vector3(
          index & 1 ? max.x : min.x,
          index & 2 ? max.y : min.y,
          index & 4 ? max.z : min.z,
        ).applyMatrix4(local),
      );
      this.localCorners.set(id, corners);
    }
    const center = corners[0]?.clone().lerp(corners[7] ?? new T.Vector3(), 0.5) ?? new T.Vector3();
    const matrix = this.anchorMatrix(id, center);
    if (!matrix) return undefined;
    const projected = new T.Box2();
    for (const corner of corners) {
      const point = corner.clone().applyMatrix4(matrix).project(this.camera);
      if (Math.abs(point.z) <= 1)
        projected.expandByPoint(
          new T.Vector2(((1 + point.x) * this.cssWidth) / 2, ((1 - point.y) * this.cssHeight) / 2),
        );
    }
    return projected.isEmpty() ? undefined : projected;
  }

  subscribeFrame(listener: () => void) {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  }

  afterFrame(signal: AbortSignal) {
    const wait = AbortSignal.any([signal, this.lifetime.signal]);
    wait.throwIfAborted();
    if (document.hidden) {
      this.drawNow();
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        unsubscribe();
        clearTimeout(deadline);
        wait.removeEventListener("abort", abort);
        document.removeEventListener("visibilitychange", visibility);
      };
      const done = () => {
        cleanup();
        resolve();
      };
      const unsubscribe = this.subscribeFrame(done);
      const abort = () => {
        cleanup();
        reject(wait.reason);
      };
      const fallback = () => {
        cleanup();
        try {
          this.drawNow();
          resolve();
        } catch (error) {
          reject(error);
        }
      };
      const visibility = () => {
        if (document.hidden) fallback();
      };
      const deadline = setTimeout(fallback, 160);
      wait.addEventListener("abort", abort, { once: true });
      document.addEventListener("visibilitychange", visibility);
      this.request();
    });
  }

  private drawNow() {
    if (this.pending !== null) cancelAnimationFrame(this.pending);
    this.draw();
  }

  request(): void {
    if (!this.disposed && this.pending === null)
      this.pending = requestAnimationFrame(() => this.draw());
  }

  dispose(): void {
    this.rememberComparison();
    clearTimeout(this.flashTimer);
    this.disposed = true;
    this.lifetime.abort(new Error("The viewport was disposed before drawing."));
    this.observer.disconnect();
    this.reducedMotion.removeEventListener("change", this.syncDamping);
    if (this.pending !== null) cancelAnimationFrame(this.pending);
    if (this.registry) this.show(undefined, this.registry);
    this.draftGhost?.dispose();
    this.frameListeners.clear();
    this.hudListeners.clear();
    this.outline.dispose();
    if (this.studioBackground instanceof T.Texture) this.studioBackground.dispose();
    this.orbit.dispose();
    this.gizmo.getHelper().removeFromParent();
    this.gizmo.dispose();
    this.environment.dispose();
    this.key.shadow.dispose();
    this.scene.traverse((node) => {
      if (!(node instanceof T.Mesh || node instanceof T.LineSegments)) return;
      const geometry: unknown = node.geometry;
      if (geometry instanceof T.BufferGeometry) geometry.dispose();
      const material: unknown = node.material;
      const materials: readonly unknown[] = Array.isArray(material) ? material : [material];
      for (const item of materials) if (item instanceof T.Material) item.dispose();
    });
    this.clay.dispose();
    this.silhouette.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private draw(): void {
    this.pending = null;
    if (this.needsResize) {
      this.needsResize = false;
      this.resize();
    }
    const now = performance.now();
    if (this.motion) this.projectionRevision++;
    if (this.motion?.playing) {
      this.motion.advance(Math.min(0.08, (now - this.lastFrame) / 1000));
      this.onMotionFrame?.(this.motion.time);
      this.request();
    }
    this.lastFrame = now;
    const moved = this.orbit.update();
    this.syncJointGuides();
    this.drawJointGuides();
    this.drawDetailPlacement();
    this.fitShadow(this.camera, this.orbit.target);
    this.renderScene(this.camera, true);
    for (const listener of [this.onFrame, ...this.frameListeners]) {
      try {
        listener?.();
      } catch (error) {
        console.warn("Viewport frame listener failed:", error);
      }
    }
    if (moved) this.request();
  }

  private renderScene(camera: T.Camera, includeOverlays: boolean) {
    this.renderer.render(this.scene, camera);
    if (!includeOverlays) return;
    this.renderGhost(camera);
    if (this.placement?.ghost.group.visible) {
      this.outline.render(
        this.renderer,
        camera,
        this.placement.ghost.group,
        this.placement.outlineParts,
        null,
        { solidColor: this.placement.outlineColor },
      );
    } else if (this.built && !this.planPreview && !this.placement)
      this.outline.render(
        this.renderer,
        camera,
        this.built.group,
        this.outlinedParts,
        this.agentPart,
        {
          affected: this.flashedParts.size ? this.flashedParts : this.actionParts,
          flash: this.flashedParts.size > 0,
        },
      );
  }

  private renderGhost(camera: T.Camera) {
    const renderer = this.renderer;
    if (!this.draftGhost || !this.draftGhostVisible || this.comparingDraft || this.planPreview)
      return;
    const { background } = this.scene;
    const { autoClear } = renderer;
    const shadowUpdate = renderer.shadowMap.autoUpdate;
    const layers = camera.layers.mask;
    try {
      camera.layers.set(draftLayer);
      this.scene.background = null;
      renderer.autoClear = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.clearDepth();
      renderer.render(this.scene, camera);
    } finally {
      camera.layers.mask = layers;
      this.scene.background = background;
      renderer.autoClear = autoClear;
      renderer.shadowMap.autoUpdate = shadowUpdate;
    }
  }

  private visibleDraftParts() {
    return this.draftGhostVisible && !this.comparingDraft && !this.planPreview
      ? this.draftGhost?.parts
      : undefined;
  }
}
