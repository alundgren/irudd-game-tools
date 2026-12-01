# Header

The header has two rows in fixed slots: the header row for navigation and the context bar for the current stage. Nothing in the header moves when the stage, selection or loading state changes.

## Header row

The row is 56 px tall and holds, from start to end:

1. **The brand menu.** A raised trigger with the Irudd mark, the "Workshop" wordmark and a visible chevron. See [brand menu](#brand-menu).
2. **The character title.** Static text with the character's name. An untitled character with changes shows **· Unsaved** after its name until it is saved to a file.
3. **The stage rail.** Tabs for Start, Draft, Refine, Test and Export. Each tab shows its number (01–05) and has an Alt+1 to Alt+5 tooltip. The current stage is rung 2 of the ladder, and the other tabs are rung 3. A diamond in the agent colour marks the stage the agent's last action relates to. The rail is the only navigation in this row.
4. **The header actions.** Everything, then Undo and Redo as icon buttons with names and tooltips. Everything shows Ctrl+K in its tooltip. Undo and Redo are toolbar controls on rung 4. When available, their tooltips include the shortcut. When there is nothing to undo or redo, the tooltip and accessible description give the reason, "No edits to undo." or "No edits to redo." The buttons leave their space empty on Start.

The header actions sit visibly apart from the native window controls.

## Brand menu

The brand menu holds things about the app rather than the character:

- **Updates.** The current update state and the available actions, including Check for updates, Cancel update, Retry update, Restart to update and Previous version.
- **The graphics device** the renderer is using, in plain words: the device's name and whether rendering uses the hardware or the software fallback.
- **Revision history**, which opens the [history drawer](console.md#revision-history).

When an update needs attention, a small dot on the trigger points to it: accent when ready, danger with a "×" when it failed. The dot only points. The message bar below carries the action.

## Context bar

The context bar is 30 px tall and sits under the header row on the canvas surface. All of its controls are toolbar controls on rung 4, so they stay quieter than the stage rail.

- At the start, **Subject** shows what edits apply to as a static tag, such as **body · Part** or **Whole character**. With nothing to edit, it shows the stage's purpose.
- Toward the end, **Display** holds Shading as a segmented control (Colour, Clay and Silhouette) and, in Test, the Joints toggle button (J). In Draft and Refine, a generated creature also has the Handles toggle button (H), which works with the Select tool. Each toggle keeps its label, and its pressed face shows that it is on. V cycles shading and holding Shift+V shows the silhouette.
- At the end, **Panels** holds the Outliner (O) and Inspector (I) toggle buttons, outside Start.

The [tool rail](tool-rail.md) holds the tools.

## Update message

When an update is ready, a neutral message bar appears under the context bar. It has the update icon, the title **Version ready**, and a secondary **Restart** button. It explains that restarting or closing Workshop installs the update. It stays through stage changes until the person restarts, closes Workshop or cancels the update from the brand menu. An update that fails while Workshop is open shows the same bar in the error tone with a "×" icon, the reason and **Retry**. A failed switch to the previous version offers **Retry previous version**.

The update is never reported only in a toast.
