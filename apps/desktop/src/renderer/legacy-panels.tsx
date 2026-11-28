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

export const LegacyPanels = memo(function LegacyPanels() {
  return (
    <>
      <details id="portrait-editor" data-legacy-tab="refs">
        <summary>Portraits and references</summary>
        <div id="portrait-actions"></div>
      </details>
      <dialog id="portrait-dialog" data-legacy-tab="refs">
        <h2 id="portrait-title"></h2>
        <div id="portrait-fields"></div>
        <p id="portrait-status" role="status"></p>
        <button id="portrait-apply">Apply</button>
        <button id="portrait-close">Close</button>
      </dialog>
      <details id="creature-editor" data-legacy-tab="body scale surface" hidden>
        <summary>Creature workshop</summary>
        <div></div>
      </details>
      <section id="human-editor" data-legacy-tab="body face hair" hidden>
        <h2>Adult human</h2>
        <details id="human-anatomy" open>
          <summary>Anatomy</summary>
          <div></div>
        </details>
        <details id="human-appearance">
          <summary>Appearance</summary>
          <div></div>
        </details>
        <details id="human-styling">
          <summary>Outfit and hairstyle</summary>
          <div></div>
        </details>
      </section>
      <section id="wardrobe" data-legacy-tab="wear" hidden>
        <h2>Wardrobe</h2>
        <details>
          <summary>Outfits and garments</summary>
          <div id="wardrobe-base"></div>
          <details id="tailor">
            <summary>Tailored pieces</summary>
            <div></div>
          </details>
          <details>
            <summary>Cut and layer garments</summary>
            <div id="cutting"></div>
            <div id="garment-layers"></div>
          </details>
          <details>
            <summary>Saved outfits</summary>
            <div id="saved-outfits"></div>
          </details>
        </details>
      </section>
    </>
  );
});
