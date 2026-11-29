import { useEffect, useState } from "react";
import { Progress, ProgressLabel, ProgressTrack, ProgressIndicator } from "@ui-sdk/react/progress";
import type { OperationProgress } from "../action-feedback.js";
import { ActionButton } from "./controls.js";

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
  if (!operations.length) return null;
  return (
    <div className="shell-operation-progress">
      {operations.map(({ id, label, cancel, startedAt }) => (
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
