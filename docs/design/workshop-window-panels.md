# Workshop window panel integration

Register panel content with `workshopPanels.register(entries)` from the module that owns it. Use `useWorkshopPanels(registry, entries)` for content whose lifetime follows a mounted component. Pass a stable array. The registration returns cleanup for the entries it accepted.

- A slot entry supplies `id`, `slot` and `component`. The slots are `launchpad`, `viewToolbar`, `viewportOverlay`, `toolRail`, `tool`, `outliner`, `transport`, `draft`, `timeline`, `chat`, `presenceMenu` and `characterMenu`.
- An inspector section supplies `id`, `tab`, `title`, `tier` and `component`. Optional `partKinds` matches selected shapes and `visible(state)` restricts a section to the state it supports. Tier-three sections open by default in the stages listed in `defaultOpen`. **All** shows the sections from the active stage's tabs. Keep state that must survive a tab change above the section.
- Import `useWorkshopWindow()` from `workshop-context.ts` to read the document, selection, stage, session and registries. A duplicate ID is diagnosed and the original entry stays registered.

## Commands and deck moves

Use `useWorkshopCommands(registry, entries)` with a stable array. Give each command a unique ID, accessible label, breadcrumb, tier, exposure and handler. Add synonyms, a shortcut and an availability reason where appropriate. Use `viewportShortcut` when the shortcut needs viewport focus.

A deck command requires `tier: 1`, a stage and `deck: { order, primary }`. The registry rejects a fourth move or a second primary for the same stage. The palette ranks real commands ahead of temporary feature-home entries. Invoke a command through `runCommand` with its triggering event.

## Edits and permissions

Use `look` for UI changes, `draft` for character edits and `person` for reserved actions such as files, pairing or accepting a draft. Use `yoursOnly` for the reserved controls. A compatibility command whose edits still use a legacy handler uses `legacy: true` and stays out of the agent's view until ported.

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

Run `pnpm --filter @irudd/desktop test:ui` for edit attribution, takeover, concurrent acts, confirmation timing, and draft field isolation. Package and run the visible Electron gate after changing shell layout, startup or the session bridge.

```powershell
pnpm --filter @irudd/desktop package --out $packageDirectory
pnpm --filter @irudd/desktop qa:window-shell -- $packagedExecutable $screenshotDirectory
pnpm --filter @irudd/desktop qa:viewport -- $packagedExecutable $screenshotDirectory
```

The gate uses hardware graphics, isolated profile and project state, and both project host modes. It captures 1440×900 and 1024×700 layouts, counts hit-tested controls in every stage, and samples the same viewport canvas at Start → Draft and draft arrival. Counts distinguish the fixed shell from the inspector and launchpad interiors. It also verifies CSP, bundled fonts, guarded stages and the draft path. A separate window launched at device scale 2 checks that the composed viewport PNG preserves its aspect ratio and caps the long edge at 1568 pixels.

On Windows with an RTX 5070 Ti, the cold shell run took 98.5 seconds including build and packaging. The gate command took 65.4 seconds. A warm run reused the package with a fresh profile and project and took 58.2 seconds.

Run `qa:viewport` after viewport, session-action or capture changes. The visible packaged gate compares real MCP acts with mouse input to catch handler drift. It also interrupts an in-flight camera move with trusted input to catch takeover regressions and checks selection and capture while minimized.

The Feline Worker capture check compares the inline MCP PNG against a Playwright screenshot of the same viewport, with a pin, selected part and pending draft ghost on screen. It checks the caption, saves the image through the packaged CLI, and exercises explicit scene capture, dialog fallback, and capture activity. The desktop node and UI suites cover crop geometry, a compositor that returns no image, one resize retry, and a canceled capture.

On the same machine, the cold viewport run took 94.4 seconds including build and packaging. The warm run reused the package and took 58.6 seconds. The Feline Worker phase took 5.9 and 7.8 seconds respectively.

On the RTX 5070 Ti, resizing a 2432×1070 compositor frame to 1568×690 and encoding it took 217 ms on the first bitmap run and 216 ms at the median of 14 repeats. Encoding an intermediate PNG took 473 ms on the first run and 457 ms at the median from the same frame. These timings exclude copying the frame from the compositor.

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
pnpm --filter @irudd/desktop test:ui
pnpm --filter @irudd/desktop qa --executable $packagedExecutable
pnpm --filter @irudd/desktop qa:character --executable $packagedExecutable --only shape,surface,display,motion
```

The UI suite covers session attribution without starting Electron. The packaged checks use the real host, deterministic starters, hardware WebGL and pointer or keyboard gestures. The character gate captures the composited canvas with the surrounding controls hidden for the duration of each capture. Use it for model changes such as dragging a spine point, growing plates, applying a material or saving a pose, where a component test cannot validate the resulting geometry.

The pointer transform callback keeps the trusted pointer-up event until Three.js reports that the drag ended. Clearing it in a microtask could remove the event between the capture and target listeners. The base gate checks that a pointer drag creates one revision and that a competing revision cancels an active drag.

The UI coverage runs the Start, Parts and Surface, Shape and Trace, and Display and Test fixtures in separate workers. It checks visible names, captured edit requests and the absence of person commits for agent steps. The Start fixture loads the real adult pack. Its two runs took 5.96 and 5.76 seconds end to end, with the Create test taking 3.68 and 3.69 seconds. The full reviewed suite took 21.24 seconds and 18.77 seconds on the repeat. Some packaged checks were running in parallel. Run the focused UI file during edits to its controls and the full suite after changing session attribution or command registration.

The packaged gates ran on Windows with ANGLE and an RTX 5070 Ti. Each run used a fresh project and Electron profile. A build and packaging run took 8.91 and 5.68 seconds respectively. The repeat took 15.07 and 3.34 seconds with other checks active. With the package built, base QA took 37.71 seconds and 34.02 seconds on the repeat. The four selected character checks took 254.78 seconds with other graphics checks running. The first visible and hidden shell gates took 91.87 and 174.22 seconds. A visible shell repeat took 80.89 seconds. The viewport gate took 40.52 seconds and the design-system fixture took 5.49 seconds.

Use `qa:window-shell` after changes to keyboard routing, panel layout or the docked frame. It counts hit-tested controls at 1440×900 and 1024×700 and checks the 100-entry snapshot limit. The 52-part human produced 26 snapshot entries with branches collapsed and 27 with branches expanded. The Parts Tree entry described all 52 rows. At 1440×900 in the host window, Start, Draft, Refine, Test and Export had 11, 19, 19, 18 and 18 fixed-frame controls. Their total counts were 26, 25, 47, 27 and 27. Toasts count toward the total while visible and sit outside the fixed frame.

## Artwork requests and refinements

Use `api.onArt(listener)` from the renderer bridge. The listener receives an `art.changed` frame with `artId` and `documentId`. Subscribe before loading the first result with `art.get` or `art.list`, then refresh the matching request when the frame arrives. The host emits after a request, reply or cancellation returns. A replay can emit the same notice, so key updates by art ID and submission ID. Unsubscribe when the tool closes or changes project. The window receives these notices in both host and attached mode. A human pipe client can subscribe with `client.onEvent` and `client.call("subscribe", {})`. A co-located window can subscribe with `host.onArt`.

The renderer sends a refinement with `art.request` and an `ArtBrief` whose `kind` is `variation`. The `ArtRefinement` schema in the workshop wire contract identifies the proposal and version and carries the earlier direction, spatial guide, surface marks and optional export metrics. When selected, export differences travel with paired renders in the brief attachments. The action catalog's `art_brief` and `art_submit` descriptions explain that refinement operations target that draft version.

## Collaboration mounts

Keep the shared provider in `workshop-context.ts`, including its `api` field. The shell controls the character and file Popover with `state.characterMenuOpen`. Its trigger has the accessible name **Character and file actions**, and the menu renders registered commands `start-new`, `character-save`, `character-open` and `tab-library` plus the `characterMenu` slot. The stage and draft transitions clear the open state. The remaining legacy project fields need `keepMounted` until project controls move to React.

Register `collaborationCommands` and `collaborationPanels` once in the renderer entry. `SteeringChat`, `WorkshopUpdates`, `DraftControls`, `Timeline` and `RevisionHistory`, `Agents`, and `VariationSettings` replace the legacy mounts `mountSteering`, `mountUpdates`, `mountProposals`, `mountHistory`, `mountAgents`, and `mountVariation`. The editor owns `createArtwork`, `createProposalReview`, `createVariation`, and `personHistory` for its lifetime. Keep those controllers when removing legacy mounts. The Library player is scoped to the workshop window and pauses while its panel is hidden.

## Draft review

The `draft` slot renders `DraftControls` for the pending proposal. Read `activeDraft(state)` for the proposal and `state.draftGhost` for the version shown. Call `editor.showDraftGhost(id, version)` to preview a version. Hold B anywhere outside editable controls to compare with the head. Use `editor.peekDraft(holder, held)` to manage independent keyboard and comparison holders. `state.refinement` opens the composer for a stamped proposal. `state.proposalReviewOpen` keeps the export review in view above the draft bar. The shared session publishes the preview through the existing session view. To add agent-shown or waiting states, pass the session preview through this slot without changing the trusted Accept handler or the editor's ghost renderer.

Discard is on the draft bar and checks the displayed proposal version at commit. Use the options menu to compare side by side, inspect the game export, view an earlier version, keep an alternate, or move a refinement file. Comparison images and refinement job status live in the window store across proposal replacement.

## Collaboration coverage

Run `pnpm --filter @irudd/desktop test:ui` after changing a collaboration control or its keyboard path. The fixture runs named actions against the window session bridge with a revision history, paired agents, a draft and an artwork request. It checks that state changes reach the same handlers as a person and that Accept, restore, pairing, refinement files and other reserved controls stay out of the snapshot. The packaged shell gate also drives Open agent chat and Draw variation through `session.act` and checks the file and access menus while open.

The UI suite uses the real artwork and proposal controllers with IPC fixtures and substitutes canvas rendering, capture and camera placement. It exercises the typed refinement through `ArtBrief`, person undo during an in-flight agent act, stale steering receipts, recipient permissions and Library selection. On Windows the first passing run took 8.67 seconds, and the warm rerun took 9.60 seconds with packaged GPU gates running concurrently.

Use a visible packaged app with a fresh project and profile for the art, review and player gates.

```powershell
pnpm --filter @irudd/desktop qa:art --packaged $packageDirectory --keep
pnpm --filter @irudd/desktop qa:review --packaged $packageDirectory --keep
pnpm --filter @irudd/desktop qa:player --packaged $packagedExecutable --screenshots $screenshotDirectory
```

Here `$packageDirectory` is the directory containing the Windows executable. Run the art gate for changes to artwork requests, previews, acceptance, refinement, files or undo. Run the review gate for exporter changes. It checks revision pinning, image repeatability, the isolated review worker, wardrobe scenes and recovery after a worker exits. Run the player gate for Library changes. It checks camera, surface, sheet rendering and twenty visits after loading a GLB produced by the real host. Both the editor and player canvases and their GPU contexts must survive. The standalone portion also tests portrait views, gaze and motion.

The review reruns used Windows x64 with an RTX 5070 Ti and hardware rendering. Packaging took 15.31 seconds. All packaged gates launched fresh profiles. The Artwork gate compares scene-only samples through the live host so chat and inspector placement cannot change the pixel comparison.

| Gate | Prepared package | Including packaging |
| --- | ---: | ---: |
| Artwork | 155.64 s | 170.95 s |
| Review | 174.34 s | 189.65 s |
| Library and standalone Player | 24.16 s | 39.47 s |
| Window shell | 62.74 s | 78.05 s |
| Viewport | 40.82 s | 56.13 s |

## Family panel verification

Run the family component fixture through the desktop UI suite after changing a family form or its session binding. It uses generated creature and adult documents, an imported hybrid, a fitted garment and a portrait with existing depth data. Group a field change and its Apply button in one agent act to check both the captured request and the restored field value. The fixture requires zero person commits. Portrait pictures and local reference files use the person-only file picker.

Use a fresh project and visible packaged window for geometry, reference and export checks.

```powershell
pnpm --filter @irudd/desktop qa:character --executable $packagedExecutable
pnpm --filter @irudd/desktop qa:character --executable $packagedExecutable --only creature
pnpm --filter @irudd/desktop qa:adult --executable $packagedExecutable
pnpm --filter @irudd/desktop qa:portraits --executable $packagedExecutable
pnpm --filter @irudd/desktop qa --executable $packagedExecutable
```

Place the package under the OS temporary directory. Character, adult, portrait and variation checks also write their output there by default. The character, adult and portrait commands accept `--out` for an explicit output directory.

The creature check exercises seeded creation, paired wings, pointer handles, limb groups, scoped shuffles and coat edits. The adult gate checks exported provenance, carried part edits, measurements, appearance and wardrobe. The portrait gate uses a mesh made from the bundled adult template. It checks that a comparison fit and its Undo stay staged, then applies the fit in one revision. It also exercises painting, landmark and depth workflows. The base gate follows a variation brief from the Variation panel through chat to the paired agent, including reference bytes and protected part IDs.

On Windows with an RTX 5070 Ti, the first desktop build and package took 7.15 and 10.00 seconds. A subsequent package took 10.91 seconds. Base QA took 57.71 seconds, including 7.00 seconds for the variation check. The packaged viewport gate took 70.94 seconds while other GPU checks ran. Full UI reruns should run separately from the packaged gates because their concurrent load can exhaust the fixture's action deadlines.

The visible shell gate took 75.48 seconds on the baseline and 75.94 seconds on the rebuilt window with a prepared package. Its fixed frame peaked at 19 controls in both runs. Full character QA took 320.74 seconds and the focused creature run took 118.20 seconds. The adult gate took 218.90 seconds, including 51.97 seconds for wardrobe and 87.21 seconds for human editing. Add 16.78 seconds for preparing the validated Windows package. The original staged fitting component fixture took 16.01 seconds in a fresh UI test process, including adult pack loading.

The full UI suite took 49.07 seconds for 39 tests with two workers. With limb specializations, tailored pieces, portrait landmarks and head transfer exercised, it took 65.98 seconds for 42 tests. The focused family file took 37.31 seconds before adding the landmark and profile case. The focused Fitting room file took 36.13 seconds including adult pack loading and real registration of a matching neutral mesh. Portrait QA took 121.68 seconds on a prepared package and reopened five saved files. A fitting step draws the original shape and the fitted shape side by side with the same hardware renderer as the live workshop.
