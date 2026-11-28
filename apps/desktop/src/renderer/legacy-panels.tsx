import { memo } from "react";

export const LegacyProject = memo(function LegacyProject() {
  return (
    <>
      <div className="project">
        <span id="project-label">No project</span>
        <button id="project-untitled">New untitled</button>
        <button id="project-open">Open project…</button>
        <button id="project-new">New folder project…</button>
      </div>
    </>
  );
});
