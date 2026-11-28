export function createAgentFrames() {
  let users = 0;
  let restore: (() => void) | undefined;
  return async function withFrames<Result>(run: () => Promise<Result>) {
    if (users++ === 0) {
      const restoreGlobal = boundFrames(globalThis);
      const restoreWindow = window === globalThis ? undefined : boundFrames(window);
      restore = () => {
        restoreWindow?.();
        restoreGlobal();
      };
    }
    try {
      return await run();
    } finally {
      if (--users === 0) restore?.();
    }
  };
}

function boundFrames(target: Pick<Window, "requestAnimationFrame" | "cancelAnimationFrame">) {
  const request = target.requestAnimationFrame;
  const cancel = target.cancelAnimationFrame;
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  function requestFrame(callback: FrameRequestCallback) {
    const frame = request.call(window, (time) => {
      clearTimeout(timers.get(frame));
      timers.delete(frame);
      callback(time);
    });
    timers.set(
      frame,
      setTimeout(() => {
        timers.delete(frame);
        cancel.call(window, frame);
        callback(performance.now());
      }, 40),
    );
    return frame;
  }
  function cancelFrame(frame: number) {
    clearTimeout(timers.get(frame));
    timers.delete(frame);
    cancel.call(window, frame);
  }
  const originalRequest = replaceFrame(target, "requestAnimationFrame", requestFrame);
  const originalCancel = replaceFrame(target, "cancelAnimationFrame", cancelFrame);
  return () => {
    originalRequest();
    originalCancel();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  };
}

function replaceFrame<Key extends "requestAnimationFrame" | "cancelAnimationFrame">(
  target: Pick<Window, Key>,
  key: Key,
  value: Window[Key],
) {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, writable: true, value });
  return () => {
    if (descriptor) Object.defineProperty(target, key, descriptor);
    else Reflect.deleteProperty(target, key);
  };
}
