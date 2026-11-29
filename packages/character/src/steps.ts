export function drainSteps<T>(steps: Generator<void, T>): T {
  for (let next = steps.next(); ; next = steps.next()) {
    if (next.done) return next.value;
  }
}
