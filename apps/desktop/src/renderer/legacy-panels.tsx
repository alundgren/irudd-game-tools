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

export const LegacyCharacter = memo(function LegacyCharacter() {
  return (
    <>
      <div className="doc-picker">
        <button
          id="character-save"
          title="Save this character with its artwork, history and undo as an .irudd-character file"
          disabled
        >
          Save character…
        </button>
        <button
          id="character-open"
          title="Open a saved .irudd-character file into this project"
          disabled
        >
          Open character…
        </button>
      </div>
    </>
  );
});

export const LegacyOutliner = memo(function LegacyOutliner() {
  return (
    <>
      <aside className="panel outliner">
        <h2>Outliner</h2>
        <ul id="outliner" className="tree" role="tree"></ul>
      </aside>
    </>
  );
});

export const LegacyLaunch = memo(function LegacyLaunch() {
  return (
    <>
      <select id="start" aria-label="Start a new character" disabled />
      <button id="random-human" className="quick-start" hidden>
        New random human
      </button>
      <button id="random-creature" className="quick-start" hidden>
        New random creature
      </button>
      <dialog id="creature-start">
        <form method="dialog">
          <h2 id="creature-start-title">New random creature</h2>
          <label>
            Starting form<select id="creature-form"></select>
          </label>
          <label>
            Archetype<select id="form-frame"></select>
          </label>
          <label>
            Family<select id="creature-family"></select>
          </label>
          <label>
            Colour range<select id="creature-colours"></select>
          </label>
          <label>
            Seed (optional)
            <input
              type="number"
              min="0"
              max="4294967295"
              step="1"
              id="creature-seed"
              placeholder="Random"
            />
          </label>
          <div className="display-controls">
            <button type="button" id="creature-cancel">
              Cancel
            </button>
            <button type="submit" id="create-form">
              Create creature
            </button>
          </div>
        </form>
      </dialog>
      <dialog id="human-start">
        <form method="dialog">
          <h2>New random human</h2>
          <label>
            Archetype
            <select id="human-archetype">
              <option value="any">Any</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="neutral">Neutral</option>
            </select>
          </label>
          <label>
            Colour range
            <select id="human-colours"></select>
          </label>
          <div className="display-controls">
            <button value="cancel" type="button" id="human-start-cancel">
              Cancel
            </button>
            <button value="create" type="submit">
              Create human
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
});

export const LegacyExportControls = memo(function LegacyExportControls() {
  return (
    <>
      <select id="export-preset" title="Export preset" aria-label="Export preset">
        <option value="clay">Clay</option>
        <option value="full">Full</option>
        <option value="game">Game</option>
        <option value="portrait">Portrait</option>
      </select>
      <label
        className="export-outfits"
        title="Export every saved outfit as its own scene, with its own rig and clips"
      >
        <input type="checkbox" id="export-outfits" disabled />
        All outfits
      </label>
      <button
        id="export"
        title="Export this revision at the chosen preset with the review worker and open it in the library"
      >
        Export GLB
      </button>
    </>
  );
});

export const LegacyDialog = memo(function LegacyDialog() {
  return (
    <>
      <dialog id="game-report">
        <h2>Game export inspection</h2>
        <div id="game-results"></div>
        <button id="inspection-close">Close</button>
      </dialog>
    </>
  );
});

export const LegacyLibrary = memo(function LegacyLibrary() {
  return (
    <>
      <main id="library" className="workspace library" hidden>
        <aside className="panel">
          <h2>Library</h2>
          <button id="library-open">Open GLB…</button>
          <ul id="library-list" className="entries"></ul>
        </aside>
        <section className="viewport-wrap">
          <div id="player" className="viewport" aria-label="GLB player"></div>
        </section>
        <aside className="panel side">
          <h2>Player</h2>
          <div id="player-controls"></div>
          <button id="save-sheet" disabled>
            Save inspection sheet
          </button>
          <p id="sheet-status" className="muted"></p>
        </aside>
      </main>
    </>
  );
});

export const LegacyPanels = memo(function LegacyPanels() {
  return (
    <>
      <div id="properties" data-legacy-tab="part"></div>
      <details id="portrait-editor" data-legacy-tab="refs">
        <summary>Portraits and references</summary>
        <div id="portrait-actions"></div>
      </details>
      <details id="export-options" data-legacy-tab="export">
        <summary>Game export</summary>
        <button id="inspect-game">Inspect game export</button>
        <label>
          <input type="checkbox" id="export-motion" defaultChecked />
          Include skeleton and motion in exports
        </label>
      </details>
      <dialog id="portrait-dialog" data-legacy-tab="refs">
        <h2 id="portrait-title"></h2>
        <div id="portrait-fields"></div>
        <p id="portrait-status" role="status"></p>
        <button id="portrait-apply">Apply</button>
        <button id="portrait-close">Close</button>
      </dialog>
      <details id="shape-editor" data-legacy-tab="part">
        <summary>Shape tools</summary>
        <div></div>
      </details>
      <details id="surface-editor" data-legacy-tab="surface face hair part">
        <summary>Parts and surface details</summary>
        <div></div>
      </details>
      <details id="variation" data-legacy-tab="variation">
        <summary>Variation</summary>
        <div className="variation-controls">
          <label>
            Variation range
            <select id="variation-strength" defaultValue="exploratory">
              <option value="subtle">Subtle</option>
              <option value="exploratory">Exploratory</option>
              <option value="radical">Radical</option>
            </select>
          </label>
          <label>
            Your random choices
            <textarea
              id="variation-decks"
              rows={3}
              maxLength={3200}
              placeholder="mood = calm | wary | fierce"
            ></textarea>
          </label>
          <button id="variation-draw">Draw direction</button>
          <div id="variation-results"></div>
          <label>
            Direction code <input id="variation-code" spellCheck={false} />
          </label>
          <div className="row-actions">
            <button id="variation-copy">Copy code</button>
            <button id="variation-replay">Replay</button>
            <button id="variation-clear">Clear direction</button>
          </div>
          <label>
            Use reference for
            <select id="variation-reference-role">
              <option>Face</option>
              <option>Body silhouette</option>
              <option>Garment</option>
              <option>Color and surface</option>
            </select>{" "}
          </label>
          <label>
            Visual references
            <input
              id="variation-files"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
            />
          </label>
          <div id="variation-references"></div>
          <label>
            <input id="variation-protect" type="checkbox" /> Keep shape in AI edits
            <span id="variation-part"></span>
          </label>
          <p id="variation-note" className="muted" role="status"></p>
        </div>
      </details>
      <details id="motion-editor" data-legacy-tab="motion pose face review" hidden>
        <summary>Motion and poses</summary>
        <div className="surface-fields"></div>
      </details>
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

export const LegacyDisplay = memo(function LegacyDisplay() {
  return (
    <>
      <section aria-labelledby="display-heading">
        <h2 id="display-heading">Display</h2>
        <div className="display-controls">
          <select id="display-mode" aria-label="Viewport shading">
            <option value="studio">Studio colour</option>
            <option value="clay">Clay</option>
            <option value="silhouette">Silhouette</option>
          </select>
        </div>
      </section>
    </>
  );
});

export const LegacyProposals = memo(function LegacyProposals() {
  return (
    <>
      <section>
        <h2>Proposals</h2>
        <div id="proposals"></div>
        <label>
          Variation name
          <input id="variation-name" maxLength={120} />
        </label>
        <button id="save-variation">Keep current variation</button>
        <div id="alternate-shelf"></div>
      </section>
    </>
  );
});

export const LegacyHistory = memo(function LegacyHistory() {
  return (
    <>
      <section>
        <h2>History</h2>
        <div className="filter">
          <select id="history-filter" aria-label="Show revisions by">
            <option value="all">Everyone</option>
            <option value="human">People (manual edits)</option>
            <option value="agent">Agents</option>
          </select>
        </div>
        <ol id="history" className="history"></ol>
        <p id="attribution" className="muted"></p>
      </section>
    </>
  );
});

export const LegacyAgents = memo(function LegacyAgents() {
  return (
    <>
      <section>
        <h2>Agents</h2>
        <div id="agents"></div>
      </section>
    </>
  );
});

export const LegacyChat = memo(function LegacyChat() {
  return (
    <>
      <section>
        <h2>Steer</h2>
        <div id="steering" className="steering"></div>
      </section>
      <section>
        <h2>Artwork</h2>
        <div id="art" className="steering art"></div>
      </section>
    </>
  );
});

export const LegacyStudies = memo(function LegacyStudies() {
  return (
    <details id="study-shelf">
      <summary>Reference studies</summary>
      <a id="study-source" target="_blank" rel="noopener" hidden>
        View the original body scan
      </a>
      <a id="study-rig" href="./rig-study.html" target="_blank" rel="noopener" hidden>
        Compare the editable torso with a rigged 3D reference
      </a>
      <select id="study-choice" aria-label="Reference study"></select>
      <button id="open-study">Open study</button>
    </details>
  );
});
