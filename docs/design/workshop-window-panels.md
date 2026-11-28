# Workshop window panel integration

Register panel content with `workshopPanels.register(entries)` from the module that owns it. Use `useWorkshopPanels(registry, entries)` for content whose lifetime follows a mounted component. Pass a stable array. The registration returns cleanup for the entries it accepted.

- A slot entry supplies `id`, `slot` and `component`. The slots are `launchpad`, `viewToolbar`, `viewportOverlay`, `toolRail`, `tool`, `outliner`, `transport`, `draft`, `timeline`, `chat`, `presenceMenu` and `characterMenu`.
- An inspector section supplies `id`, `tab`, `title`, `tier` and `component`. Optional `partKinds` matches selected shapes. Tier-three sections open by default in the stages listed in `defaultOpen`. **All** shows the sections from the active stage's tabs. Keep state that must survive a tab change above the section.
- Use `useWorkshopWindow()` to read the document, selection, stage, session and registries. A duplicate ID is diagnosed and the original entry stays registered.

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

The live capture path calls `viewport.captureLive(longEdge)` for PNG bytes from the existing WebGL context. The Viewport `capture` step returns the same PNG through the act result image path. The WebGL frame includes the ghost and selection and highlight outlines. For live-view-capture, compose the DOM projection layer separately to include the part chip, agent pointer and pins. Pin anchors have `data-viewport-pin` and optional `data-message-id`.

The Viewport owns the canvas, view HUD, selection chip, anchor layer, camera banner, body handles and their H shortcut. Panel items should leave those regions in place. Use the `viewToolbar` and `viewportOverlay` slots for added controls or overlays, and keep body-plan settings in the inspector.

## Local verification

Run `pnpm --filter @irudd/desktop test:ui` for edit attribution, takeover, concurrent acts, confirmation timing, and draft field isolation. Package and run the visible Electron gate after changing shell layout, startup or the session bridge.

```powershell
pnpm --filter @irudd/desktop package --out $packageDirectory
pnpm --filter @irudd/desktop qa:window-shell -- $packagedExecutable $screenshotDirectory
pnpm --filter @irudd/desktop qa:viewport -- $packagedExecutable $screenshotDirectory
```

The gate uses hardware graphics, isolated profile and project state, and both project host modes. It captures 1440×900 and 1024×700 layouts, counts hit-tested controls in every stage, and samples the same viewport canvas at Start → Draft and draft arrival. Counts distinguish the fixed shell from the inspector and launchpad interiors. It also verifies CSP, bundled fonts, guarded stages, the draft path and a 2× viewport capture capped at a 1568-pixel long edge.

On Windows with an RTX 5070 Ti, the cold run took 56.13 seconds including build and packaging. The gate itself took 43.92 seconds. A warm run reused the package with a fresh profile and project and took 32.31 seconds.

Run `qa:viewport` after viewport or session-action changes. The visible packaged gate compares real MCP acts with mouse input to catch handler drift. It also interrupts an in-flight camera move with trusted input to catch takeover regressions and checks selection and capture while minimized. The original viewport gate took 71.5 seconds with a prepared package and fresh profile, and 83 seconds including build and packaging, on the RTX 5070 Ti.

The minimized check verifies Electron's native window state. On an isolated Windows desktop, Chromium can omit the page visibility change. In that case the QA harness supplies the hidden flag to exercise the synchronous frame path and reports that it did so.

Run the same shell gate with `--hidden` after changes to the session field bridge. The name field deliberately cancels the ui-sdk value update to keep draft text out of the person's field. The bridge could then wait for the UI value to settle on animation frames that Electron did not deliver while hidden. The workshop now completes the step as soon as it captures the document request and cancels the outstanding ui-sdk step. The window-session test suspends animation frames and checks the request, the unchanged field and the absence of a person commit.

## Selection commands

Register selection actions through `useWorkshopCommands` like other commands. Use the `SelectionCommand` type from `panels/core-parts.tsx`, set `group: "selection"`, and choose `chip: "quick"` or `chip: "menu"`. Supply an `unavailable` predicate for contextual actions. The selection chip and outliner read the same registry. Shift+F10 opens the selected part's actions when the viewport has focus. The outliner opens its actions with Shift+F10 or a context click.

For an action that reveals an inspector drill-in, switch to its stage and tab and set `store.set({ inspectorSection: { id: "registered-section-id" } })`. Agent actions that edit the document use the command's supplied `commit` and keep any asynchronous preparation in the same action.

## Trace reply subscription

`agentTraceMap` accepts a subscription callback and an abort signal. The current adapter uses the desktop's steering notices, matching the request by `messageId` before reading the typed art reply once. The workbench aborts the request when it closes or changes sheets. A later art-event adapter can replace the subscription callback when the collaboration panel's typed events land.

## Core editing verification

Run these gates after changing the core panels, viewport tool settings or edit attribution.

```powershell
pnpm --filter @irudd/desktop test:ui
pnpm --filter @irudd/desktop qa --executable $packagedExecutable
pnpm --filter @irudd/desktop qa:character --executable $packagedExecutable --only shape,surface,display,motion
```

The UI suite covers session attribution without starting Electron. The packaged checks use the real host, deterministic starters, hardware WebGL and pointer or keyboard gestures. The character gate captures the composited canvas with the surrounding controls hidden for the duration of each capture. Use it for model changes such as dragging a spine point, growing plates, applying a material or saving a pose, where a component test cannot validate the resulting geometry.
