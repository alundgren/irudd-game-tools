import { useEffect, useState } from "react";
import { Progress, ProgressLabel, ProgressTrack, ProgressIndicator } from "@ui-sdk/react/progress";
import type { OperationProgress } from "../action-feedback.js";
import { ActionButton, minimumBusyTime } from "./controls.js";

type StripProgress = OperationProgress & { readonly value?: number | undefined };

function progressKey({ id, startedAt }: StripProgress) {
  return `${id}:${startedAt}`;
}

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

export function OperationStrip({ operations }: { operations: readonly StripProgress[] }) {
  const [visible, setVisible] = useState(operations);
  const [previousOperations, setPreviousOperations] = useState(operations);
  const [painted, setPainted] = useState<ReadonlyMap<string, number>>(() => new Map());
  if (operations !== previousOperations) {
    setPreviousOperations(operations);
    const active = new Set(operations.map(({ id }) => id));
    setVisible((previous) => [
      ...operations,
      ...previous.flatMap(({ id, label, startedAt, shownAt, value }) =>
        active.has(id) ? [] : [{ id, label, startedAt, shownAt, value }],
      ),
    ]);
  }

  useEffect(() => {
    const keys = visible.map(progressKey);
    if (painted.size === keys.length && keys.every((key) => painted.has(key))) return;
    const record = () => {
      const at = performance.now();
      setPainted(new Map(keys.map((key) => [key, painted.get(key) ?? at])));
    };
    const frame = requestAnimationFrame(() => {
      clearTimeout(fallback);
      record();
    });
    const fallback = setTimeout(() => {
      cancelAnimationFrame(frame);
      record();
    }, 64);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(fallback);
    };
  }, [painted, visible]);

  useEffect(() => {
    const active = new Set(operations.map(({ id }) => id));
    const deadline = (progress: StripProgress) =>
      (painted.get(progressKey(progress)) ?? Infinity) + minimumBusyTime;
    const expiry = Math.min(...visible.filter(({ id }) => !active.has(id)).map(deadline));
    if (!Number.isFinite(expiry)) return;
    const timer = setTimeout(
      () => {
        const now = performance.now();
        setVisible((previous) =>
          previous.filter((progress) => active.has(progress.id) || now < deadline(progress)),
        );
      },
      Math.ceil(Math.max(0, expiry - performance.now())),
    );
    return () => clearTimeout(timer);
  }, [operations, painted, visible]);

  if (!visible.length) return null;
  return (
    <div className="shell-operation-progress">
      {visible.map(({ id, label, cancel, startedAt, value }) => (
        <div key={id}>
          <Progress value={value ?? null}>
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
