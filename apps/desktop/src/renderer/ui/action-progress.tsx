import { Progress, ProgressLabel, ProgressTrack, ProgressIndicator } from "@ui-sdk/react/progress";
import type { OperationProgress } from "../action-feedback.js";
import { ActionButton } from "./controls.js";

export function OperationStrip({ operations }: { operations: readonly OperationProgress[] }) {
  if (!operations.length) return null;
  return (
    <div className="shell-operation-progress">
      {operations.map(({ id, label, cancel }) => (
        <div key={id}>
          <Progress value={null}>
            <ProgressLabel>{label}</ProgressLabel>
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
