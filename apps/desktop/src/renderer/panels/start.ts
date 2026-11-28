import { isJson, isJsonArray, isJsonObject, type CreaturePlan, type Json } from "@irudd/document";
import type { Starter } from "@irudd/workshop/wire";
import type { CameraAngle } from "../viewport.js";
import { describe, failure, type PanelContext } from "./context.js";

interface Study {
  id: string;
  starter: string;
  title: string;
  source?: string;
  angle: string;
  mode?: string;
  referenceRigs?: boolean;
}

interface StarterShelf {
  starters: readonly Starter[];
  studies: readonly Study[];
  rig: boolean;
}

export function mountStart(
  ctx: PanelContext,
  onStarted: (id: string) => Promise<void>,
  setView: (mode: "studio" | "clay" | "silhouette", angle: CameraAngle) => void,
  revealFitting: () => void,
) {
  const { host, showBanner } = ctx;
  const listeners = new Set<() => void>();
  let shelf: StarterShelf = { starters: [], studies: [], rig: false };
  let busy = false;
  const requested = new URLSearchParams(location.hash.slice(1));
  let initialStudy = requested.get("study");

  async function start(starter: string, params?: Json, label?: string, preset?: string) {
    if (busy || !ctx.project) return false;
    const project = ctx.project;
    const id = `doc-${starter.replace(/[^a-z0-9-]/g, "")}-${crypto.randomUUID().slice(0, 8)}`;
    busy = true;
    try {
      const { result } = await host.call("start", {
        documentId: id,
        requestId: "desk-" + crypto.randomUUID(),
        starter,
        ...(params === undefined ? {} : { params }),
        ...(label ? { label } : {}),
        ...(preset ? { preset } : {}),
      });
      if (result.kind === "rejected") throw new Error(describe(result.diagnostics));
      if (project !== ctx.project) return false;
      await onStarted(id);
      const study = shelf.studies.find((item) => item.starter === starter);
      if (study) {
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
      }
      ctx.say(`Started ${label ?? starter}`);
      return true;
    } catch (error) {
      showBanner("error", `Could not start: ${failure(error)}`);
      return false;
    } finally {
      busy = false;
    }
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
    if ((await start(study.starter)) && study.referenceRigs && requested.get("compare") === "3d") {
      revealFitting();
      for (let attempt = 0; attempt < 300; attempt++) {
        const fit = document.getElementById("fit-study-reference");
        if (fit) {
          fit.click();
          return;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 100));
      }
      showBanner("error", "The study's 3D reference could not be opened.");
    }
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

export type StartService = ReturnType<typeof mountStart>;
