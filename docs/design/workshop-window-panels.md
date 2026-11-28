# Workshop window panel integration

The window owns the stage rail, command registry, inspector, viewport frame, console and session. Pass panel content to `WorkshopWindow` through `WindowPanels`. Read the live document, selection, stage and current inspector tab with `useWorkshopWindow()`.

- Put stage-specific content in `inspector[tab]`. The shell orders the tabs and assembles **All** from the registered content. Keep state that needs to survive a tab change above the tab content.
- Put persistent sculpt settings in `tool` and the associated controls in `toolRail`. Use `viewToolbar` for camera controls and `viewportOverlay` for selection, pointers and pins.
- Use `launchpad`, `outliner`, `transport`, `draft`, `timeline`, `chat`, `presenceMenu` and `characterMenu` for their respective regions. Draft and transport content override the ordinary deck where supplied.

## Commands and deck moves

Register a stable array of `WindowCommand` entries with `useWorkshopCommands(registry, entries)`. Supply a unique ID, accessible label, breadcrumb, tier, exposure and handler. Add synonyms for search, a stage and tab for the command's home, and an availability function that returns a reason while the command is unavailable. Use `viewportShortcut` for keys that should work only with viewport focus.

Add `deck: { order, primary }` to a tier 1 command to show it in its stage's deck. The deck uses the first three ordered entries. Invoke the same command from menus and panel buttons through `runCommand` and pass the initiating event. `featureHomes` indexes the parity checklist and shows where to find current panels while they are being ported. Remove each temporary route as its owning panel registers a command for that feature.

## Editing with a shared session

Set exposure to `look` for UI state changes, `draft` for character edits and `person` for personal operations such as opening a file. Put `data-agent-hidden` on personally scoped controls or use `yoursOnly` on `ActionButton`. Use `data-agent-confirm` with the sentence you want shown when an agent action needs a decision.

Use the `commit` supplied to a registered command for character edits. An independently rendered control starts its handler with `session.runEdit((commit) => …, source)`. Pass ui-sdk change details for a value change or `{ event: event.nativeEvent }` for a React click. Keep asynchronous preparation and the call to `commit` inside the callback and return its promise. The session captures the edit's origin before it awaits, and the host applies the agent's tagged requests with the current draft policy.

```tsx
onValueChange={(label, details) =>
  void session.runEdit(async (commit) => {
    const cleaned = await prepareLabel(label);
    await commit({
      type: "edit",
      ops: [{ op: "part.rename", part: partId, label: cleaned }],
    }, "Rename part");
  }, details)
}
```

The compatibility panels use their existing human edit path. Keep their controls behind the legacy markup until the port uses the session edit wrapper. The shell's React ref owns the existing viewport mount and the packaged window gate asserts a single hardware-rendered canvas.

## Local verification

Run `pnpm --filter @irudd/desktop test:ui` for the asynchronous edit, confirmation and cancellation tests. Package the desktop and run the real window gate from the repository root.

```powershell
pnpm --filter @irudd/desktop package --out $packageDirectory
node --import ./packages/document/test/support/register.ts apps/desktop/scripts/qa-window-shell.ts $packagedExecutable
```

The gate launches with an isolated project, profile and host state. It exercises five stage changes, a real agent draft, stage persistence, sandboxed styles and session registration in host and attached modes. Run it when changing the window layout, renderer startup or session integration.
