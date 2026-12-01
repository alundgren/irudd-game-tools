import path from "node:path";
import type { UpdateAction, UpdateStatus } from "../../shared/api.js";
import {
  buildDirectory,
  prune,
  readState,
  refreshShellIcons,
  rollback,
  validateBuild,
  type Installation,
} from "./installation.js";
import { activateBuild, prepareBuild, relaunch, remoteHead } from "./process.js";

const updateProcesses = { activateBuild, prepareBuild, remoteHead };

export interface UpdaterOptions {
  readonly appDirectory: string;
  readonly installation: Installation | undefined;
  readonly onChange: (status: UpdateStatus) => void;
  readonly relaunchArgs: () => ReadonlyArray<string>;
  readonly quit: () => void;
}

export class Updater {
  private value: UpdateStatus;
  private controller: AbortController | undefined;
  private pending: Promise<void> | undefined;
  private activating: Promise<void> | undefined;
  private reopening = false;

  private readonly options: UpdaterOptions;
  private readonly processes: typeof updateProcesses;

  constructor(options: UpdaterOptions, processes = updateProcesses) {
    this.options = options;
    this.processes = processes;
    const installation = options.installation;
    this.value = installation
      ? {
          phase: "idle",
          message: "Updates are checked when the app opens.",
          current: installation.commit,
          ...this.previousField(installation),
        }
      : {
          phase: "unmanaged",
          message:
            process.platform === "darwin"
              ? "Run the macOS install command again to update."
              : "Automatic updates are available in an installed build.",
        };
  }

  status(): UpdateStatus {
    return this.value;
  }

  private previousField(installation: Installation): { previous?: string } {
    try {
      const previous = readState(installation.root).previous;
      return !previous || previous === installation.commit ? {} : { previous };
    } catch {
      return {};
    }
  }

  private change(next: Partial<UpdateStatus>, replace = false): void {
    const merged: UpdateStatus = replace
      ? { phase: this.value.phase, message: this.value.message, ...next }
      : { ...this.value, ...next };
    this.value = merged;
    this.options.onChange(merged);
  }

  async act(action: UpdateAction): Promise<UpdateStatus> {
    switch (action) {
      case "status":
        break;
      case "check":
        void this.check();
        break;
      case "cancel":
        await this.cancel();
        break;
      case "restart":
        await this.restart();
        break;
      case "rollback":
        await this.rollback();
        break;
    }
    return this.value;
  }

  check(): Promise<void> {
    const installation = this.options.installation;
    if (!installation || this.value.phase === "ready") return Promise.resolve();
    if (this.pending) return this.pending;
    const controller = new AbortController();
    this.controller = controller;
    this.change(
      {
        phase: "checking",
        message: "Checking for updates…",
        current: installation.commit,
        ...this.previousField(installation),
      },
      true,
    );
    this.pending = this.prepare(installation, controller.signal)
      .catch((error: unknown) => {
        const canceled = controller.signal.aborted;
        this.change(
          {
            current: installation.commit,
            ...this.previousField(installation),
            phase: canceled ? "idle" : "error",
            message: canceled
              ? "Build canceled. This version is still in use."
              : "Could not prepare the update. This version is still in use.",
            ...(canceled
              ? {}
              : { output: error instanceof Error ? error.message.slice(-8_000) : String(error) }),
          },
          true,
        );
      })
      .finally(() => {
        this.pending = undefined;
        this.controller = undefined;
      });
    return this.pending;
  }

  private async prepare(installation: Installation, signal: AbortSignal): Promise<void> {
    const { root } = installation;
    const source = path.join(root, "source");
    const commit = await this.processes.remoteHead(source, installation.branch, signal);
    if (commit === installation.commit) {
      this.change(
        {
          phase: "idle",
          message: "This is the latest version.",
          current: installation.commit,
          ...this.previousField(installation),
        },
        true,
      );
      return;
    }
    const build = buildDirectory(root, commit);
    if (readState(root).prepared !== commit) {
      this.change({
        phase: "building",
        message: "Preparing the update. You can keep working while it builds.",
        next: commit,
      });
      await this.processes.prepareBuild(
        path.join(this.options.appDirectory, "install.ps1"),
        commit,
        {
          IRUDD_INSTALL_ROOT: root,
          IRUDD_REPOSITORY: installation.origin,
          IRUDD_BRANCH: installation.branch,
          IRUDD_VP: installation.vp,
        },
        root,
        signal,
        (output) => this.change({ output }),
      );
    }
    if (readState(root).prepared !== commit)
      throw new Error("The installer did not record the prepared build.");
    validateBuild(root, build);
    this.change(
      {
        phase: "ready",
        message: "Restart or close Workshop to install the update.",
        current: installation.commit,
        next: commit,
        ...this.previousField(installation),
      },
      true,
    );
  }

  async cancel(): Promise<void> {
    this.controller?.abort();
    await this.pending;
    const installation = this.options.installation;
    if (installation && this.value.phase === "ready") {
      this.change(
        {
          phase: "idle",
          message: "Update canceled. This version is still in use.",
          current: installation.commit,
          ...this.previousField(installation),
        },
        true,
      );
    }
  }

  private reopen(): void {
    const installation = this.options.installation;
    if (!installation) return;
    relaunch(path.join(installation.root, "Irudd Workshop.exe"), this.options.relaunchArgs());
    this.reopening = true;
    this.options.quit();
  }

  private activateReady(installation: Installation, next: string): Promise<void> {
    if (this.activating) return this.activating;
    this.activating = (async () => {
      const { root, commit } = installation;
      const build = buildDirectory(root, next);
      const state = readState(root);
      if (state.current === next) return;
      if (state.current !== commit || state.prepared !== next)
        throw new Error("The active or prepared build changed. Check for updates again.");
      validateBuild(root, build);
      try {
        await this.processes.activateBuild(build, root, commit);
      } catch (error) {
        if (readState(root).current !== next) throw error;
      }
    })().finally(() => {
      this.activating = undefined;
    });
    return this.activating;
  }

  async installOnQuit(): Promise<void> {
    const { installation } = this.options;
    const { phase, next } = this.value;
    if (this.reopening || !installation || phase !== "ready" || !next) return;
    try {
      await this.activateReady(installation, next);
    } catch (error) {
      console.warn("Workshop closed without installing the update.", error);
    }
  }

  async restart(): Promise<void> {
    const installation = this.options.installation;
    if (!installation || this.value.phase !== "ready" || !this.value.next)
      throw new Error("No update is ready.");
    try {
      await this.activateReady(installation, this.value.next);
    } catch (error) {
      this.change({
        phase: "error",
        message:
          "The updater stopped during restart. Reopen Workshop from its launcher to use the active build.",
        output: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    this.reopen();
  }

  async rollback(): Promise<void> {
    const installation = this.options.installation;
    if (!installation) throw new Error("Rollback is available in the installed app.");
    if (this.pending) throw new Error("Cancel the running build first.");
    try {
      await rollback(installation.root);
      refreshShellIcons(installation.root);
    } catch (error) {
      this.change({
        phase: "error",
        message: "Workshop could not switch to the previous version.",
        failedAction: "rollback",
        output: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    this.reopen();
  }

  async prune(): Promise<void> {
    const installation = this.options.installation;
    if (!installation) return;
    try {
      await prune(installation.root, [path.resolve(this.options.appDirectory, "..", "..", "..")]);
    } catch {}
  }
}
