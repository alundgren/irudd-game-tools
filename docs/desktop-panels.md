# Desktop panel integration

This guide explains how renderer code adds content to the desktop window. The [area documents](design/areas/index.md) describe what each area shows and how it behaves, and the [design system](design/design-system.md) describes the look.

## Panels and sections

Register panel content with `workshopPanels.register(entries)` from the module that owns it. Use `useWorkshopPanels(registry, entries)` for content whose lifetime follows a mounted component. Pass a stable array. The registration returns cleanup for the entries it accepted.

- A slot entry supplies `id`, `slot` and `component`. The slots are `launchpad`, `viewToolbar`, `viewportOverlay`, `toolRail`, `tool`, `outliner`, `transport`, `draft`, `timeline`, `chat`, `presenceMenu` and `characterMenu`.
- An inspector section supplies `id`, `tab`, `title`, `tier` and `component`. Optional `partKinds` matches selected shapes and `visible(state)` restricts a section to the state it supports. Tier-three sections open by default in the stages listed in `defaultOpen`. **All** shows the sections from the active stage's tabs. Keep state that must survive a tab change above the section.
- Import `useWorkshopWindow()` from `workshop-context.ts` to read the document, selection, stage, session and registries. A duplicate ID is diagnosed and the original entry stays registered.

## Commands and deck moves

Use `useWorkshopCommands(registry, entries)` with a stable array. Give each command a unique ID, accessible label, breadcrumb, tier, exposure and handler. Add synonyms, a shortcut and an availability reason where appropriate. Use `viewportShortcut` when the shortcut needs viewport focus.

A deck command requires `tier: 1`, a stage and `deck: { order, primary }`. The registry rejects a fourth move or a second primary for the same stage. The palette ranks real commands ahead of temporary feature-home entries. Invoke a command through `runCommand` with its triggering event.

## Creating and opening characters

Person-initiated Create, the starter shelf and character opens use the editor's character replacement flow. A canceled file picker leaves the current character and selection in place. The flow clears the viewport, selection and published document before host creation, import or reading begins. Create and starters enter Draft. Recent characters enter their saved stage, and a file import restores its saved stage when it returns its document ID. The editor publishes the character and its title after `viewport.afterFrame`. Failed changes return to Start, restore the previous character's selection and draft preview, and show an error message bar. If the project had no character and an agent created one during the failed load, the editor opens the new character. Agent notices for the displayed character resume when the load finishes. The character file picker issues a single-use ticket for the current project.

The `viewportOverlay` slot shows the character placeholder after 1 s of work and retains a painted indicator for at least 400 ms. A fast finish can retire a pending indicator before its first paint. After 3 s the slot shows the current renderer phase, from creation or import through document reading, paint preparation, mesh building and the first frame.

Run `vp run @irudd/desktop#qa --executable $exe --start-only` in a visible window after changes to creation, character imports, first-frame rendering or the loading indicator. It opens the marsh-draw-3 example and then creates each form with seed 4242. Each measurement starts when the old title clears and ends when the new title appears after a rendered frame. First use follows app launch and the initial example. Repeat use runs in the same window with warm caches. The first-frame check also runs in the full gate. It uses the stage and Figure shortcuts and verifies that the first Draft frame draws only the floor and backdrop.

| Action | First use total | First spinner paint | First longest task | Repeat total | Repeat spinner paint | Repeat longest task |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Create Creature | 1.43–1.45 s | 1.002–1.006 s | 60–91 ms | 0.98–1.44 s | 1.005 s (one run) | 58–60 ms |
| Create Human | 2.69–3.16 s | 0.997–1.007 s | 197–291 ms | 1.44–1.72 s | 0.991–1.003 s | 121–141 ms |
| Create Figure | 0.19–0.21 s | — | 99–112 ms | 0.10–0.15 s | — | <50 to 56 ms |
| Open a recent character | 0.19–0.24 s | — | 141–190 ms | 0.17–0.19 s | — | 125–138 ms |

Three visible packaged runs used an RTX 5070 Ti with ANGLE and Direct3D 11 at 125% display scaling on a shared Windows workstation. Chromium reports main-thread tasks of at least 50 ms. Figure and Recent finished within 1 s. The Creature repeat finished before the spinner painted in two runs. One first-use Human run crossed the 3 s threshold for the phase label.

Packaging took 12.1 s. The visible gate took 17.0–17.5 s per run with a fresh profile and project. The first-frame check measured 262 ms from title clear to publish in the full gate and 96–109 ms in the Start-only runs. The full check took 359 ms including the shortcuts.

## Edits and permissions

Use `look` for UI changes and decisions such as files, pairing or accepting a draft, and `draft` for character edits. Every control is in the agent's view. Gate a handler with `session.allows(event)`, which accepts a person's trusted event or a step of the agent's running act, and never with `isTrusted` alone. Keep `isTrusted` for raw keyboard and pointer input.

Use the `commit` supplied to a registered command. A standalone click handler uses `session.runEdit((commit) => …, { event: event.nativeEvent })`. A field uses `session.runDraftValue((commit) => …, details)` for an agent-sourced change. The latter keeps the field's local value and returns the edit as a document request. Keep asynchronous preparation and the commit inside the callback and return its promise.

```tsx
onValueChange={(label, details) => {
  if (details.source === "agent") {
    void session.runDraftValue(async (commit) => {
      const cleaned = await prepareLabel(label);
      return commit({
        type: "edit",
        ops: [{ op: "part.rename", part: partId, label: cleaned }],
      }, "Rename part");
    }, details);
  } else if (session.isTrusted(details.event)) {
    setName(label);
  } else {
    details.cancel();
  }
}}
```

## Viewport

The live `Viewport` component exposes these `session_act` steps. Use the document stamp from the latest `session_read`.

| Action | Arguments |
| --- | --- |
| `selectPart`, `highlight` | Part ID, or `null` to clear |
| `setCameraPreset` | `front`, `side`, `back`, `threequarter` or `portrait` |
| `setCameraPose` | One object containing `position` and `target`, each a three-coordinate world vector in metres |
| `focus` | None. Frames the selection or the whole character |
| `setTool` | Tool label such as `Move` or `Pull`, or the matching command ID |
| `setDisplayMode` | `studio`, `clay` or `silhouette` |
| `pin` | Part ID, three-coordinate part-local point, note text and optional chat message ID |
| `showDraft` | Optional proposal ID and version. Omit the ID for the pending draft or pass `null` to clear the ghost |
| `capture` | None. Uses the host request's 1568-pixel limit |

Draft review can call `editor.showDraftGhost(proposalId?, version?, signal?)` to load the full proposal preview with the editor's paint and assets, or clear it by omitting the ID. `viewport.peekBeforeDraft(boolean)` supports hold-to-compare. Call `await viewport.afterFrame(signal)` when a consumer needs to wait for the rendered change.

Session reads and the Viewport `capture` step use `captureWindow`. Desktop main checks that the session job is active, then uses Electron's `webContents.capturePage` with the viewport bounds in device-independent coordinates. It uses the image's device scale to fit the compositor bitmap to the long-edge cap before encoding PNG. The renderer retries the crop once when native and page dimensions disagree. The image includes the displayed ghost and DOM overlays such as the part chip, agent pointer and pins. A dialog, menu or backdrop over the viewport, or an unavailable compositor, yields a labelled scene-only capture. Person capture callers use `captureLive(longEdge)` for the WebGL scene. Pin anchors have `data-viewport-pin` and optional `data-message-id`.

The Viewport owns the canvas, view HUD, selection chip, anchor layer, camera banner, body handles and their H shortcut. Panel items should leave those regions in place. Use the `viewToolbar` and `viewportOverlay` slots for added controls or overlays, and keep body-plan settings in the inspector.

## Local verification

Run `vp test run --project desktop-ui` for edit attribution, takeover, concurrent acts, confirmation timing, and draft field isolation. Package and run the visible Electron gate after changing shell layout, startup or the session bridge.

```powershell
vp run @irudd/desktop#package --out $packageDirectory
vp run @irudd/desktop#qa:window-shell -- $packagedExecutable $screenshotDirectory
vp run @irudd/desktop#qa:viewport -- $packagedExecutable $screenshotDirectory
```

The gate uses hardware graphics, isolated profile and project state, and both project host modes. It captures 1440×900 and 1024×700 layouts, compares fixed header slots during loading and in every stage, and counts hit-tested controls. It verifies that stage switches keep the header, tool rail and canvas mounted, and samples three viewport frames after each switch into a character stage. The visible gate checks that the default camera refits as the inspector changes width, including a viewport where width constrains the framing. The ready update bar must persist for 30 seconds and across stage changes. The gate also verifies CSP, bundled fonts and the draft path. A separate window at device scale 2 checks that the composed viewport PNG preserves its aspect ratio and caps the long edge at 1568 pixels.

The header, context bar and tool rail have the same visible control counts at both widths. These counts are for an example form without a generated body plan, include disabled buttons and count each shading option once. A generated creature adds Handles in Draft and Refine.

| Stage | Start | Draft | Refine | Test | Export |
| --- | ---: | ---: | ---: | ---: | ---: |
| Controls | 7 | 14 | 15 | 15 | 14 |

On Windows with an RTX 5070 Ti, building and packaging took 11.9 seconds. Measured in sequence against the package with fresh profiles and projects, the hidden shell gate took 210.7 seconds and the visible shell gate took 185.5 seconds. The cold hidden run including packaging took 222.6 seconds.

Run `qa:viewport` after viewport, session-action or capture changes. The visible packaged gate compares real MCP acts with mouse input to catch handler drift. It also interrupts an in-flight camera move with trusted input to catch takeover regressions and checks selection and capture while minimized.

The Feline Worker capture check compares the inline MCP PNG against a Playwright screenshot of the same viewport, with a pin, selected part and pending draft ghost on screen. It checks the caption, saves the image through the packaged CLI, and exercises explicit scene capture, dialog fallback, and capture activity. The desktop node and UI suites cover crop geometry, a compositor that returns no image, one resize retry, and a canceled capture.

On the same machine, the cold viewport run took 94.4 seconds including build and packaging. The warm run reused the package and took 58.6 seconds. The Feline Worker phase took 5.9 and 7.8 seconds respectively.

On the RTX 5070 Ti, resizing a 2432×1070 compositor frame to 1568×690 and encoding it took 217 ms on the first bitmap run and 216 ms at the median of 14 repeats. Encoding an intermediate PNG took 473 ms on the first run and 457 ms at the median from the same frame. These timings exclude copying the frame from the compositor.

Run `vp run @irudd/desktop#qa:tab-switch -- --executable $packagedExecutable` after changes to stage switching, inspector tabs or the Test motion preview. It opens the Chore jacket, braid adult human and a seed 4242 creature in a visible 1440×900 window. It clicks each stage tab and inspector tab five times and returns to the characters from Start. Each switch is timed in the page from the input event to the first frame after the target stage or tab shows, its long tasks end and no frame gap exceeds 50 ms. The first switch of each kind is the cold value. `--repeats` changes the count, `--json` writes the summary and `--profile <dir>` saves a CPU profile of the first two switches of each kind for attribution.

| Switch | Cold | Warm median |
| --- | ---: | ---: |
| Stage tabs other than into Test | 4–76 ms | 10–14 ms |
| Inspector tabs | 6–69 ms | 8–14 ms |
| Refine to Test, human | 1.13–1.23 s | 11–12 ms |
| Refine to Test, creature | 331–344 ms | 13 ms |
| Start to the other recent character | 1.8–2.3 s | 1.8–2.1 s |

The first entry to Test skins the character and links its skinned shaders. Later entries reuse the rig until the character is rebuilt. Opening another recent character rebuilds it, including the creature hide bake. On the RTX 5070 Ti, packaging took 17.6 s and each run took 161–177 s against the package.

The minimized check verifies Electron's native window state. On an isolated Windows desktop, Chromium can omit the page visibility change. In that case the QA harness supplies the hidden flag to exercise the synchronous frame path and reports that it did so.

Run the same shell gate with `--hidden` after changes to the session field bridge. Agent-entered values stay in a draft overlay while ui-sdk settles the field. The session restores the committed values at the end of the act and preserves the SDK values and appeared controls in the result. Electron can pause animation frames while leaving document.hidden false. Each SDK act uses a 40 ms timer fallback for missing animation callbacks, then restores the normal scheduler. The two-step regression tests run with real animation frames and with animation frames suspended. Both check the following button press and enforce a sub-second result.

## Selection commands

Register selection actions through `useWorkshopCommands` like other commands. Use the `SelectionCommand` type from `panels/core-parts.tsx`, set `group: "selection"`, and choose `chip: "quick"` or `chip: "menu"`. Supply an `unavailable` predicate for contextual actions. The selection chip and outliner read the same registry. Shift+F10 opens the selected part's actions when the viewport has focus. The outliner opens its actions with Shift+F10 or a context click.

For an action that reveals an inspector drill-in, switch to its stage and tab and set `store.set({ inspectorSection: { id: "registered-section-id" } })`. Agent actions that edit the document use the command's supplied `commit` and keep any asynchronous preparation in the same action.

## Trace reply subscription

Trace listens to `ctx.api.onArt` and refreshes when `notice.artId` matches the request. It reads the current reply after subscribing, which also covers replies sent while the request was opening. Closing the workbench or changing sheets aborts the request and removes the listener.

## Core editing verification

Run these gates after changing the core panels, viewport tool settings or edit attribution.

```powershell
vp test run --project desktop-ui
vp run @irudd/desktop#qa --executable $packagedExecutable
vp run @irudd/desktop#qa:character --executable $packagedExecutable --only shape,surface,display,motion
```

The UI suite covers session attribution without starting Electron. The packaged checks use the real host, deterministic starters, hardware WebGL and pointer or keyboard gestures. The character gate captures the composited canvas with the surrounding controls hidden for the duration of each capture. Use it for model changes such as dragging a spine point, growing plates, applying a material or saving a pose, where a component test cannot validate the resulting geometry.

The pointer transform callback keeps the trusted pointer-up event until Three.js reports that the drag ended. Clearing it in a microtask could remove the event between the capture and target listeners. The base gate checks that a pointer drag creates one revision and that a competing revision cancels an active drag.

The UI coverage runs the Start, Parts and Surface, Shape and Trace, and Display and Test fixtures in separate workers. It checks visible names, captured edit requests and the absence of person commits for agent steps. The Start fixture loads the real adult pack. Run the focused UI file during edits to its controls and the full suite after changing session attribution or command registration.

Use `qa:window-shell` after changes to keyboard routing, panel layout or the docked frame. The gate reports hit-tested totals at 1440×900 and 1024×700, including the visible part chip, body handles and messages. See [Local verification](#local-verification) for the fixed frame counts. The gate checks the 100-entry snapshot limit. The 52-part human produced 20 snapshot entries with branches collapsed and 20 with branches expanded. The Parts Tree entry described all 52 rows.

## Artwork requests and refinements

Use `api.onArt(listener)` from the renderer bridge. The listener receives an `art.changed` frame with `artId` and `documentId`. Subscribe before loading the first result with `art.get` or `art.list`, then refresh the matching request when the frame arrives. The host emits after a request, reply or cancellation returns. A replay can emit the same notice, so key updates by art ID and submission ID. Unsubscribe when the tool closes or changes project. The window receives these notices in both host and attached mode. A human pipe client can subscribe with `client.onEvent` and `client.call("subscribe", {})`. A co-located window can subscribe with `host.onArt`.

The renderer sends a refinement with `art.request` and an `ArtBrief` whose `kind` is `variation`. The `ArtRefinement` schema in the workshop wire contract identifies the proposal and version and carries the earlier direction, spatial guide, surface marks and optional export metrics. When selected, export differences travel with paired renders in the brief attachments. The action catalog's `art_brief` and `art_submit` descriptions explain that refinement operations target that draft version.

## Collaboration mounts

Keep the shared provider in `workshop-context.ts`, including its `api` field. Start owns recent characters and projects. The `startFiles` slot holds saved variations and alternates. Electron’s native File menu invokes the renderer’s project and character actions through the preload API. The `exportResult` and `checkFile` slots sit inside Export. Leaving Export closes the file check.

Register `collaborationCommands` and `collaborationPanels` once in the renderer entry. They mount `SteeringChat`, `WorkshopUpdates`, `DraftControls`, `Timeline` and `RevisionHistory`, `Agents` and `VariationSettings`. The editor owns `createArtwork`, `createProposalReview`, `createVariation` and `personHistory` for its lifetime. The Library player is scoped to the workshop window and pauses while its panel is hidden.

## Draft review

The `draft` slot renders `DraftControls` for the pending proposal. Read `activeDraft(state)` for the proposal and `state.draftGhost` for the version shown. Call `editor.showDraftGhost(id, version)` to preview a version. Hold B anywhere outside editable controls to compare with the head. Use `editor.peekDraft(holder, held)` to manage independent keyboard and comparison holders. `state.refinement` opens the composer for a stamped proposal. `state.proposalReviewOwner` records who opened the export review. The shared session publishes preview ownership and the waiting draft through the session view.

Discard is on the draft bar and checks the displayed proposal version at commit. Use the options menu to compare side by side, inspect the game export, view an earlier version, keep an alternate, or move a refinement file. Comparison images and refinement job status live in the window store across proposal replacement.

Use **Draft options → Preview draft** to hold the version in view. While a person previews or compares, an incoming agent draft waits. The session reports the visible proposal and version under `state.preview` and the queued choice under `state.preview.waiting`. Use **Show [agent]’s draft** in the notice or release B to show the waiting draft. The inspector shows the displayed version’s changes until then.

Pass the returned draft ID to `Viewport.showDraft` immediately after the edit. The action reads the current proposal list from the host before it chooses a version.

Use the packaged draft gate after changing the preview queue, editing attribution or shared steering.

```powershell
$screenshotDirectory = Join-Path $env:TEMP 'irudd-agent-drafts'
vp run @irudd/desktop#qa:agent-drafts -- $packagedExecutable $screenshotDirectory
vp run @irudd/desktop#qa:agent-drafts -- $packagedExecutable $screenshotDirectory real-client
```

The gate uses the packaged client and a fresh visible GPU window. It sends steering through the chat, compares the same ear draft under agent and person preview at a fixed camera, and checks acceptance, discard and replacement. The guardrails phase inventories protected controls from the desktop views, exercises Duplicate branch, and uses Graft branch to test a handler that awaits a host asset write. A seeded adult supplies the posture slider. Run `draft-in-view`, `point-ask` or `guardrails` to focus a run. The `real-client` phase uses a signed-in Claude Code client with a strict local MCP configuration and records its tool calls and results.

The act result reports `preview: "shown" | "waiting"` for a show request. A default wait can return a draft event with `kind`, `proposalId`, `version`, and `outcome`. Its outcomes are `shown`, `waiting`, `replaced`, `accepted`, and `discarded`.

On Windows x64 with an RTX 5070 Ti, the guardrails phase took 86.8 seconds with a prepared package and 106.5 seconds including build and packaging. The scripted Claude and Codex identity phase took 32.1 seconds with a prepared package. The real Claude Code phase uses a signed-in Haiku client and depends on its response time. Its tool transcript records any recovered or incomplete attempts.

## Collaboration coverage

Run `vp test run --project desktop-ui` after changing a collaboration control or its keyboard path. The fixture runs named actions against the window session bridge with a revision history, paired agents, a draft and an artwork request. It checks that state changes reach the same handlers as a person and that Accept, restore, pairing, refinement files and other reserved controls stay out of the snapshot. The packaged shell gate also drives Open agent chat and Draw variation through `session.act` and checks the file and access menus while open.

The UI suite uses the real artwork and proposal controllers with IPC fixtures and substitutes canvas rendering, capture and camera placement. It exercises the typed refinement through `ArtBrief`, person undo and field restoration during an in-flight agent act, stale steering receipts, recipient permissions and Library selection. On Windows, passing default-worker review runs took 44.3 seconds alongside several packaged checks and 23.0 seconds on rerun.

Use a visible packaged app with a fresh project and profile for the art, review and player gates.

```powershell
vp run @irudd/desktop#qa:art --packaged $packageDirectory --keep
vp run @irudd/desktop#qa:review --packaged $packageDirectory --keep
vp run @irudd/desktop#qa:player --packaged $packagedExecutable --screenshots $screenshotDirectory
```

Here `$packageDirectory` is the directory containing the Windows executable. Run the art gate for changes to artwork requests, previews, acceptance, refinement, files or undo. Run the review gate for exporter changes. It checks revision pinning, image repeatability, the isolated review worker, wardrobe scenes and recovery after a worker exits. Run the player gate for Library changes. It checks camera, surface, sheet rendering and twenty visits after loading a GLB produced by the real host. Both the editor and player canvases and their GPU contexts must survive. The standalone portion also tests portrait views, gaze and motion.

The timings used Windows x64 with an RTX 5070 Ti and hardware rendering. Packaging took 15.31 seconds. All packaged gates launched fresh profiles. The Artwork gate compares scene-only samples through the live host so chat and inspector placement cannot change the pixel comparison.

| Gate | Prepared package | Including packaging |
| --- | ---: | ---: |
| Artwork | 155.64 s | 170.95 s |
| Review | 174.34 s | 189.65 s |
| Library and standalone Player | 24.16 s | 39.47 s |

## Family panel verification

Run the desktop UI suite after changing a family form, its Inspector registration, or its session binding. It uses generated creature and adult documents, an imported hybrid, a fitted garment, and portraits with front, profile and depth pictures. Group staged field changes and Apply in one agent act to check the captured document request, transient draft values and field reset. The fixture requires zero person commits. Portrait pictures and local reference files use a native file chooser that the person answers.

Use a fresh project and visible packaged window for geometry, reference and export checks.

```powershell
vp run @irudd/desktop#qa:character --executable $packagedExecutable
vp run @irudd/desktop#qa:character --executable $packagedExecutable --only creature
vp run @irudd/desktop#qa:adult --executable $packagedExecutable
vp run @irudd/desktop#qa:portraits --executable $packagedExecutable
vp run @irudd/desktop#qa:reference-parity --executable $packagedExecutable
vp run @irudd/desktop#qa --executable $packagedExecutable
vp run @irudd/desktop#qa:window-shell -- $packagedExecutable $screenshotDirectory
vp run @irudd/desktop#qa:viewport -- $packagedExecutable $screenshotDirectory
```

Place the package under the OS temporary directory. Character, adult, portrait and variation checks also write their output there by default. The character, adult and portrait commands accept `--out` for an explicit output directory.

Run Character QA after changing character geometry, controls, rendering or export. The `--only creature` option focuses on seeded creation, paired wings, pointer handles, limb groups, scoped shuffles and coat edits. Run Adult QA for exported provenance, carried part edits, measurements, appearance and wardrobe. Run Portrait QA for painting, landmarks, profiles, depth, and a comparison fit that stays staged through Undo and records one revision on Apply. Run Reference Parity for the Fitting room and head transfer. It compares against the browser workshop and reopens the saved fit in a fresh desktop project. Run base QA for staging and delivery of the Variation brief, including reference bytes and protected part IDs. Run shell QA for layout, fixed-frame counts, focus and visible draft state. Run Viewport QA for real pointer targets, agent selection, live captures and overlays.

Run the UI suite separately from the GPU gates to keep action deadlines steady. A fitting step uses the same hardware renderer as the live viewport and draws the original and fitted shapes side by side.

The desktop UI suite runs 55 tests with two workers in 72.72 seconds cold and 71.64 seconds warm. The family fixture opens all 27 registered sections and drives six chip commands through the Inspector or chat.

The gates ran on Windows x64 with an RTX 5070 Ti, ANGLE and fresh projects and profiles. The cold budget includes the measured desktop build of 7.03 seconds and package of 10.02 seconds. Reference Parity also includes 1.23 seconds to build the browser workshop. Several visible GPU gates overlapped during measurement.

| Packaged gate | Warm package | Cold budget |
| --- | ---: | ---: |
| Window shell | 99.52 s | 116.57 s |
| Viewport | 46.43 s | 63.48 s |
| Base, including Variation | 32.90 s | 49.95 s |
| Draft in view | 42.39 s | 59.44 s |
| Character, including Creature | 356.62 s | 373.68 s |
| Adult, including wardrobe and human editing | 212.89 s | 229.94 s |
| Portraits | 114.75 s | 131.80 s |
| Reference Parity, 67 cases | 588.71 s | 606.99 s |

## Styling within the CSP

Keep `<meta property="csp-nonce" />` in the renderer head. The empty marker tells ui-sdk to use constructed stylesheets for its behaviour rules under `style-src 'self'`.

Put control styles in `ui/workshop.css` and keep the values defined in the [design system foundations](design/design-system.md#foundations). Use tokens for colors and hard shadows. Style ui-sdk parts by `data-slot` and state attributes such as `data-pressed`, `data-selected` and `data-highlighted`. App hooks include `data-stage`, `data-author="person|agent"` and `data-state="draft"`.

The packaged build checks that markup carries no inline `style` attributes and that CSSOM custom properties are allowed for runtime coordinates. Set coordinates for pins, the agent pointer and the selection chip with `element.style.setProperty("--x", value)`. Use `data-workshop-motion="camera-crossfade"` on the camera overlay for the reduced-motion crossfade.

## Component storybook

In a desktop development session, choose **View → Component storybook** to open the gallery in a separate window. For a browser-only session, run `vp run @irudd/desktop#storybook` and open the local URL it prints. Use the Component picker or link to an entry with a hash such as `#entry=button`. Add `&capture` to hide the picker and pause animation. The storybook renders the workshop's shared components and theme. Use the app's screen gates for layouts.

Run `vp run @irudd/desktop#storybook:shots` to capture one PNG per entry in `apps/desktop/dist/storybook/shots/`. Use `--scale 2` for 2240 × 1440 PNGs from the same 1120 × 720 layout. Use `--record` to write baselines to `apps/desktop/dist/storybook/baseline/`. Both directories stay local. Record before changing a shared control, then run with `--compare` at the same scale on the same GPU. The capture waits for fonts, image decoding and compositor frames, then uses the browser's own hover, press and focus states with animation paused. A pixel differs when a channel changes by more than 8. The command reports entries above 0.5 percent overall or 1.5 percent in any 32 × 32 tile.

Style the shared components with their slots and workshop hooks. Each story sample has a `data-story-state` marker.

| Component | Slots | Workshop hooks |
| --- | --- | --- |
| Button | `button` | `data-workshop-label`, `data-workshop-action-icon`, `data-workshop-action-copy`, `data-workshop-spinner`, `data-workshop-done`, `data-workshop-action-error` |
| Split button | `button`, `menu-trigger`, `menu-content`, `menu-item` | `data-workshop-split-button`, `data-workshop-menu-trigger`, `data-workshop-chevron` |
| Dropdown | `select-label`, `select-trigger`, `select-value`, `select-content`, `select-item`, `select-item-indicator` | `data-workshop-choice-trigger`, `data-workshop-chevron` |
| Menu button | `popover-trigger` or `toolbar-button`, `popover-content` | `data-workshop-menu-trigger`, `data-workshop-chevron`, optional `data-workshop-menu-item` |
| Choice card group | `toggle-group`, `toggle` | `data-workshop-choice-card`, `data-workshop-choice-card-copy`, `aria-pressed` |
| Toggle | `toggle` | `data-workshop-toggle`, `data-workshop-toggle-glyph` |
| Switch | `switch`, `switch-thumb` | `data-workshop-switch-label` |
| Checkbox | `checkbox`, `checkbox-indicator` | `data-workshop-checkbox-label` |
| Segmented control | `segmented-control`, `segmented-control-indicator`, `segmented-control-item` | `data-workshop-reason` when unavailable |
| Panel tabs | `tabs`, `tabs-list`, `tabs-tab`, `tabs-panel` | `data-workshop-panel-tabs` |
| Slider | `slider`, `slider-control`, `slider-track`, `slider-indicator`, `slider-thumb`, `slider-value` | `data-workshop-slider-label` |
| Text field | `field`, `field-label`, `input`, `field-description`, `field-error` | `data-workshop-reason` when unavailable |
| Chip | `toggle` | `data-workshop-chip` |
| Static tag | | `data-workshop-static-tag` |
| Disclosure | `collapsible`, `collapsible-trigger`, `collapsible-panel` | `data-workshop-disclosure`, `data-workshop-chevron` |
| Chevron | | `data-workshop-chevron` |
| Message bar | | `data-workshop-message-bar`, `data-workshop-message-icon`, `data-workshop-message-copy`, `data-workshop-message-action` |
| Toast | `toast-region`, `toast`, `toast-title`, `toast-description`, `toast-action`, `toast-close` | `data-workshop-toasts`, `data-workshop-toast-stamp`, `data-workshop-toast-copy` |
| Reason slot | | `data-workshop-reason`, referenced by `aria-describedby` |
| Presence chip | | `data-workshop-presence`, `data-workshop-avatar`, `data-workshop-presence-state`, `data-workshop-pulse` |
| Draft bar | | `data-workshop-draft-bar`, `data-workshop-draft-copy`, `data-workshop-draft-actions`, `data-workshop-draft-accept-error`, `data-workshop-diamond`, `data-workshop-conflict` |
| Pin | `button` | `data-workshop-pin`, `data-workshop-pin-with-reason` |
| Selection identity | | `data-workshop-selection-identity`, `data-workshop-selection-count` |
| Selection mark | | `data-workshop-selection-mark` |
| Operation strip | `progress`, `progress-label`, `progress-track`, `progress-indicator` | |
| Workshop banner | | `data-workshop-banner` and the message bar hooks |
| Workshop status | | `data-workshop-revision` on the hidden revision label |

Pass `open` and `onOpenChange` to `MenuButton` when a shortcut or parent control also opens it. Use `ActionButton` or mark a command trigger with `data-workshop-menu-item` to close the menu when that command runs. Embedded settings such as `ChoiceField` keep the menu open while the person edits them. The menu closes when focus leaves it.

## Design-system checks

Run `vp test run --project desktop-ui` during control edits. The storybook test renders each entry in jsdom and checks the required state markers and accessible names, including labels in agent snapshots. The design conformance test checks contrast and the documented theme tokens, scans stylesheets for literal colours and blurred shadows, and uses the TypeScript syntax tree to check for shared controls, menu triggers and interactive pointer targets. Run `vp run @irudd/desktop#typecheck` for the disabled-reason prop contract. Use `disabledWith(reason)` when a missing reason means the control is available.

Run `vp run @irudd/desktop#qa:design-system` before merging changes to shared controls, theme styles, fonts or the renderer CSP. It builds the storybook under the production CSP and checks minimum text and target sizes, icon-only control names and tooltips, neutral surfaces, eight local fonts, keyboard paths and reduced motion. It checks computed hover, pressed and focus-visible states, disabled reasons, paired colour signals and the 400 ms minimum for an indicator that appears. The packaged `qa:window-shell` checks names and tooltips on hit-tested buttons, disabled reasons and neutral surfaces in each stage at both window sizes. It prints a stage warning when more than one primary action is visible.

Run `vp run @irudd/desktop#storybook:shots` before reviewing a shared component appearance change. It catches missing or clipped samples, incorrect capture bounds and failed frame captures. Run `vp run check:bundles` after building for the renderer CSP and `vp run check:bundles --packaged $packageDirectory` after packaging to inspect the packaged renderer HTML and check that the package excludes Storybook files. Pass the Windows application directory or the `.app` directory on macOS.

Run `vp run @irudd/desktop#qa:action-feedback -- $packagedExecutable $screenshotDirectory` in a visible window after changing edit or export progress. When work reaches one second, a frame callback commits the progress state before the next paint. A timer checks the deadline when frames pause. The gate measures click-to-progress against the first eligible frame and checks the completion mark, stable button width, frame gaps and export cancellation.

The storybook commands build the gallery and start Electron with a fresh profile on every run. These are wall times from sequential runs on Windows with hardware compositing and rasterization on an RTX 5070 Ti.

| Command | Cold | Warm |
| --- | ---: | ---: |
| `vp run @irudd/desktop#qa:design-system` with `IRUDD_QA_VISIBLE=1` | 5.77 s | 4.94 s |
| `vp run @irudd/desktop#qa:design-system` with `IRUDD_QA_VISIBLE` unset | 13.40 s | 13.45 s |
| `vp run @irudd/desktop#storybook:shots --record` at scale 1 | 6.10 s | 5.97 s |
| `vp run @irudd/desktop#storybook:shots --compare` at scale 1 | 6.76 s | 6.79 s |
| `vp test run --project desktop-ui` for contrast, tokens, shared controls and states | 50.11 s | 47.24 s |
| `vp run @irudd/desktop#typecheck` for disabled reasons and the desktop type contracts | 9.92 s | 11.24 s |
| `vp run @irudd/desktop#qa:window-shell -- $packagedExecutable $screenshotDirectory --hidden` | 202.14 s | 194.72 s |
| `vp run check:bundles --packaged $packageDirectory` | 0.26 s | 0.30 s |

The focused shared-controls check completes in under two seconds. The packaged shell gate also checks the control names, target sizes and surfaces that the stage view exposes.
