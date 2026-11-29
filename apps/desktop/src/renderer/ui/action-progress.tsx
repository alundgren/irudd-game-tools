import { useEffect, useState } from "react";
import { Progress, ProgressLabel, ProgressTrack, ProgressIndicator } from "@ui-sdk/react/progress";
import type { OperationProgress } from "../action-feedback.js";
import { ActionButton, minimumBusyTime } from "./controls.js";

function OperationLabel({ label, startedAt }: Pick<OperationProgress, "label" | "startedAt">) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (label !== "Building GLB\u2026") return;
    const timer = setInterval(
      () => setElapsed(Math.floor((performance.now() - startedAt) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [label, startedAt]);
  return (
    <ProgressLabel>
      {label}
      {elapsed > 0 ? ` ${elapsed}s` : ""}
    </ProgressLabel>
  );
}

export function OperationStrip({ operations }: { operations: readonly OperationProgress[] }) {
  const [visible, setVisible] = useState(operations);
  const [previousOperations, setPreviousOperations] = useState(operations);
  if (operations !== previousOperations) {
    setPreviousOperations(operations);
    const active = new Set(operations.map(({ id }) => id));
    setVisible((previous) => [
      ...operations,
      ...previous.flatMap(({ id, label, startedAt, shownAt }) =>
        active.has(id) ? [] : [{ id, label, startedAt, shownAt }],
      ),
    ]);
  }

  useEffect(() => {
    const active = new Set(operations.map(({ id }) => id));
    const expiry = Math.min(
      ...visible
        .filter(({ id }) => !active.has(id))
        .map(({ shownAt }) => shownAt + minimumBusyTime),
    );
    if (!Number.isFinite(expiry)) return;
    const timer = setTimeout(
      () => {
        const now = performance.now();
        setVisible((previous) =>
          previous.filter(({ id, shownAt }) => active.has(id) || now < shownAt + minimumBusyTime),
        );
      },
      Math.ceil(Math.max(0, expiry - performance.now())),
    );
    return () => clearTimeout(timer);
  }, [operations, visible]);

  if (!visible.length) return null;
  return (
    <div className="shell-operation-progress">
      {visible.map(({ id, label, cancel, startedAt }) => (
        <div key={id}>
          <Progress value={null}>
            <OperationLabel key={startedAt} label={label} startedAt={startedAt} />
            <ProgressTrack>
              <ProgressIndicator />
            </ProgressTrack>
          </Progress>
          {cancel && <ActionButton onClick={cancel}>Cancel</ActionButton>}
        </div>
      ))}
    </div>
  );
}
