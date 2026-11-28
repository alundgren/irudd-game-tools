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

## Local verification

Run `pnpm --filter @irudd/desktop test:ui` for edit attribution, takeover, concurrent acts, confirmation timing, and draft field isolation. Package and run the visible Electron gate after changing shell layout, startup or the session bridge.

```powershell
pnpm --filter @irudd/desktop package --out $packageDirectory
pnpm --filter @irudd/desktop qa:window-shell -- $packagedExecutable $screenshotDirectory
```

The gate uses hardware graphics, isolated profile and project state, and both project host modes. It captures 1440×900 and 1024×700 layouts, counts hit-tested controls in every stage, and samples the same viewport canvas at Start → Draft and draft arrival. Counts distinguish the fixed shell from the inspector and launchpad interiors. It also verifies CSP, bundled fonts, guarded stages, the draft path and a 2× viewport capture capped at a 1568-pixel long edge.

On Windows with an RTX 5070 Ti, the cold run took 56.13 seconds including build and packaging. The gate itself took 43.92 seconds. A warm run reused the package with a fresh profile and project and took 32.31 seconds.
