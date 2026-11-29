# Header

The header has two rows in fixed slots: the header row for navigation and the context bar for the current stage. Nothing in the header moves when the stage, selection or loading state changes.

## Header row

The row is 56 px tall and holds, from start to end:

1. **The brand menu.** A raised trigger with the Irudd mark, the "Workshop" wordmark and a visible chevron. See [brand menu](#brand-menu).
2. **The character title.** Static text with the character's name. An untitled character with changes shows **· Unsaved** after its name until it is saved to a file.
3. **The stage rail.** Tabs for Start, Draft, Refine, Test and Export. Each tab shows its number (01–05) and has an Alt+1 to Alt+5 tooltip. The current stage is rung 2 of the ladder, and the other tabs are rung 3. A diamond in the agent colour marks the stage the agent's last action relates to. The rail is the only navigation in this row.
4. **The header actions.** Everything with its Ctrl+K key label, then Undo and Redo as icon buttons with names and tooltips. Undo and Redo are toolbar controls on rung 4, so they stay quieter than the stage rail. When there is nothing to undo or redo, the button is disabled with the reason "No edits to undo." or "No edits to redo." They are hidden on Start, where no character is being edited. Their tooltips say they are the person's only.

The header actions sit visibly apart from the native window controls.

## Brand menu

The brand menu holds things about the app rather than the character:

- **Updates.** The current update state and its action: Check for updates, Cancel, Retry, Restart to update or Previous version.
- **The graphics device** the renderer is using, so people can tell hardware from software rendering.
- **Everything drawer**, the same drawer as Ctrl+K.
- **Revision history**, which opens the [history drawer](console.md#revision-history).

When an update needs attention, a small dot on the trigger points to it: accent when ready, danger with a "×" when it failed. The dot only points. The message bar below carries the action.

## Context bar

The context bar is 30 px tall and sits under the header row on the canvas surface. All of its controls are toolbar controls on rung 4, so they stay quieter than the stage rail.

| Slot | Contents |
| --- | --- |
| Start | **Mode**: the active tool, as a compact segmented control or dropdown that matches the [tool rail](tool-rail.md) |
| Middle | **Subject**: what edits apply to, such as **body · Part** or **Whole character**, as a static tag. With nothing to edit, it shows the stage's question, such as "Explore the body plan, shape and proportions." |
| End | **Display**: shading (Colour, Clay or Silhouette) and toggles such as Guides |

## Update message

When an update is ready, a neutral message bar appears under the context bar. It has the update icon, the title **Version ready**, one sentence naming the version in words people use, and a **Restart** button. It stays until the person restarts or the update is cancelled from the brand menu. An update that fails shows the same bar in the error tone with a "×" icon, the reason and **Retry**.

Update and info bars share the neutral tone and differ by icon and action. A toast never carries the update, because people miss messages that disappear on their own.
