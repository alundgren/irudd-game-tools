import { isJson, isJsonArray, isJsonObject, type CreaturePlan, type Json } from "@irudd/document";
import type { Starter } from "@irudd/workshop/wire";
import type { CameraAngle } from "../viewport.js";
import { describe, type PanelContext } from "./context.js";

interface Study {
  id: string;
  starter: string;
  title: string;
  source?: string;
  angle: string;
  mode?: string;
  referenceRigs?: boolean;
}

interface ShelfContents {
  starters: readonly Starter[];
  studies: readonly Study[];
  rig: boolean;
}

export function createStarterShelf(
  ctx: PanelContext,
  createCharacter: (
    id: string,
    label: string,
    create: () => Promise<void>,
    frame: () => void,
  ) => Promise<boolean>,
  setView: (mode: "studio" | "clay" | "silhouette", angle: CameraAngle) => void,
  revealFitting: (documentId: string) => void,
) {
  const { host, showBanner } = ctx;
  const listeners = new Set<() => void>();
  let shelf: ShelfContents = { starters: [], studies: [], rig: false };
  const requested = new URLSearchParams(location.hash.slice(1));
  let initialStudy = requested.get("study");

  async function start(
    starter: string,
    params?: Json,
    label?: string,
    preset?: string,
  ): Promise<string | undefined> {
    if (!ctx.project) return;
    const id = `doc-${starter.replace(/[^a-z0-9-]/g, "")}-${crypto.randomUUID().slice(0, 8)}`;
    const study = shelf.studies.find((item) => item.starter === starter);
    const entry = shelf.starters.find(({ id }) => id === starter);
    const name =
      label ??
      study?.title ??
      entry?.presets.find(({ id }) => id === preset)?.label ??
      entry?.label ??
      "character";
    const started = await createCharacter(
      id,
      name,
      async () => {
        const { result } = await host.call("start", {
          documentId: id,
          requestId: "desk-" + crypto.randomUUID(),
          starter,
          ...(params === undefined ? {} : { params }),
          ...(label ? { label } : {}),
          ...(preset ? { preset } : {}),
        });
        if (result.kind === "rejected") throw new Error(describe(result.diagnostics));
      },
      () => {
        if (!study) return;
        const angle = new Map<string, CameraAngle>([
          ["Front", "front"],
          ["Side", "side"],
          ["Back", "back"],
          ["Portrait", "portrait"],
        ]);
        setView(
          study.mode === "Clay" ? "clay" : study.mode === "Silhouette" ? "silhouette" : "studio",
          angle.get(study.angle) ?? "threequarter",
        );
      },
    );
    if (!started) return;
    ctx.say(`Started ${label ?? starter}`);
    return id;
  }

  async function loadStudies(): Promise<Study[]> {
    const raw: unknown = await fetch("./studies.json").then((response) => response.json());
    if (!isJson(raw) || !isJsonArray(raw)) return [];
    return raw.flatMap((entry) => {
      if (!isJsonObject(entry)) return [];
      const { id, starter, title, angle, source, mode, referenceRigs } = entry;
      if (
        typeof id !== "string" ||
        typeof starter !== "string" ||
        typeof title !== "string" ||
        typeof angle !== "string"
      )
        return [];
      return [
        {
          id,
          starter,
          title,
          angle,
          ...(typeof source === "string" ? { source } : {}),
          ...(typeof mode === "string" ? { mode } : {}),
          referenceRigs: referenceRigs === true,
        },
      ];
    });
  }

  async function loadStarters() {
    const project = ctx.project;
    if (!project) {
      shelf = { starters: [], studies: [], rig: false };
      listeners.forEach((listener) => listener());
      return;
    }
    const [list, studies, rig] = await Promise.all([
      host.call("starters", {}),
      loadStudies(),
      fetch("./rig-available.json").then(async (response) => (await response.json()) === true),
    ]);
    if (project !== ctx.project) return;
    const available = new Set(list.starters.map(({ id }) => id));
    shelf = {
      starters: list.starters,
      studies: studies.filter(({ starter }) => available.has(starter)),
      rig,
    };
    listeners.forEach((listener) => listener());
    if (!initialStudy) return;
    const study = shelf.studies.find(({ id }) => id === initialStudy);
    initialStudy = null;
    if (!study) {
      showBanner("error", "Unknown workshop study.");
      return;
    }
    const id = await start(study.starter);
    if (id && study.referenceRigs && requested.get("compare") === "3d") revealFitting(id);
  }

  const stop = ctx.api.onTorsoStudy(() => void start("study.mhr-torso"));
  return {
    loadStarters,
    start,
    stop,
    getShelf: () => shelf,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    fromPlan: async (plan: CreaturePlan, label: string) => {
      await start("creature-plan", plan, label);
    },
  };
}

export type StarterShelf = ReturnType<typeof createStarterShelf>;
