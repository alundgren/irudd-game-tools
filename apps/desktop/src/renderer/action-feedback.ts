export interface PreparedEdit {
  command: Record<string, unknown>;
  summary: string;
}

export interface Operation {
  step(label: string): void;
  offerCancel(): AbortSignal;
  stopOfferingCancel(): void;
}

export interface OperationProgress {
  readonly id: string;
  readonly label: string;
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

export const revealProgressAfter = 400;

export function runOperation<T>(
  label: string,
  publish: (progress: OperationProgress, visible: boolean) => void,
  act: (operation: Operation) => T | PromiseLike<T>,
): Promise<T | false> {
  const id = crypto.randomUUID();
  const controller = new AbortController();
  let visible = false;
  let progress: OperationProgress = { id, label };
  function update(next: OperationProgress) {
    progress = next;
    if (visible) publish(progress, true);
  }
  const timer = setTimeout(() => {
    visible = true;
    publish(progress, true);
  }, revealProgressAfter);
  const operation: Operation = {
    step: (label) => update({ ...progress, label }),
    offerCancel() {
      update({
        ...progress,
        cancel: () => {
          controller.abort();
          update({ id, label: "Cancelling\u2026" });
        },
      });
      return controller.signal;
    },
    stopOfferingCancel: () => update({ id, label: progress.label }),
  };
  return (async () => {
    try {
      return await act(operation);
    } catch (error) {
      if (controller.signal.aborted) return false;
      throw error;
    } finally {
      clearTimeout(timer);
      if (visible) publish(progress, false);
    }
  })();
}
