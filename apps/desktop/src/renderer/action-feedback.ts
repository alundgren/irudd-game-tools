import { flushSync } from "react-dom";

export interface PreparedEdit {
  command: Record<string, unknown>;
  summary: string;
  after?: () => void;
}

export interface Operation {
  step(label: string): void;
  paint(label?: string): Promise<void>;
  offerCancel(stoppingLabel?: string): AbortSignal;
  stopOfferingCancel(): void;
}

export interface OperationProgress {
  readonly id: string;
  readonly label: string;
  readonly startedAt: number;
  readonly shownAt: number;
  readonly cancel?: () => void;
}

type Observe = (work: Promise<unknown>) => void;
const controls = new WeakMap<Event, Observe>();

export function withControlAction(event: Event, observe: Observe, run: () => unknown) {
  controls.set(event, observe);
  try {
    return run();
  } finally {
    controls.delete(event);
  }
}

export function actionObserver(event?: Event | null) {
  return event ? controls.get(event) : undefined;
}

export const revealProgressAfter = 1000;

export function scheduleProgress(reveal: () => void, delayMs = revealProgressAfter) {
  const deadline = performance.now() + delayMs;
  let frame = 0;
  function cancel() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  }
  function show() {
    cancel();
    flushSync(reveal);
  }
  function checkFrame() {
    if (performance.now() >= deadline) show();
    else frame = requestAnimationFrame(checkFrame);
  }
  const timer = setTimeout(show, delayMs);
  frame = requestAnimationFrame(checkFrame);
  return cancel;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export function yieldTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function paintFrame(): Promise<void> {
  return new Promise((resolve) => {
    const frame = requestAnimationFrame(() => {
      clearTimeout(fallback);
      resolve();
    });
    const fallback = setTimeout(() => {
      cancelAnimationFrame(frame);
      resolve();
    }, 64);
  });
}

export function runOperation<T>(
  label: string,
  publish: (progress: OperationProgress, visible: boolean) => void,
  act: (operation: Operation) => T | PromiseLike<T>,
): Promise<T | false> {
  const id = crypto.randomUUID();
  const controller = new AbortController();
  let visible = false;
  let progress: OperationProgress = { id, label, startedAt: performance.now(), shownAt: 0 };
  function update(next: OperationProgress) {
    progress = next;
    if (visible) publish(progress, true);
  }
  function reveal() {
    if (visible) return;
    visible = true;
    progress = { ...progress, shownAt: performance.now() };
    publish(progress, true);
  }
  const cancelReveal = scheduleProgress(reveal);
  const operation: Operation = {
    step: (label) => update({ ...progress, label, startedAt: performance.now() }),
    async paint(label) {
      if (label) progress = { ...progress, label, startedAt: performance.now() };
      if (visible) publish(progress, true);
      await paintFrame();
      await paintFrame();
    },
    offerCancel(stoppingLabel = "Cancelling\u2026") {
      update({
        ...progress,
        cancel: () => {
          controller.abort();
          update({
            id,
            label: stoppingLabel,
            startedAt: performance.now(),
            shownAt: progress.shownAt,
          });
        },
      });
      return controller.signal;
    },
    stopOfferingCancel: () =>
      update({
        id,
        label: progress.label,
        startedAt: progress.startedAt,
        shownAt: progress.shownAt,
      }),
  };
  return (async () => {
    try {
      return await act(operation);
    } catch (error) {
      if (controller.signal.aborted && isAbortError(error)) return false;
      throw error;
    } finally {
      cancelReveal();
      if (visible) publish(progress, false);
    }
  })();
}
