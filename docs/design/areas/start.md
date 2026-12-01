# Start

Start asks **What are you making?** beside the workshop mark. The launchpad replaces the viewport and hides the tool rail and inspector. With a character open, Escape or another stage returns to the character.

## Create

The **Creature**, **Human** and **Figure** cards come first. Each has an icon and separate lines for its title and description. C, H and F choose a card from the keyboard.

Start opens with all three cards unpressed. Choose a card to reveal its options beside the cards and the primary **Create** action. Tab enters the card group and arrow keys move between cards. Enter or Space picks the focused card. With focus outside the cards, Enter creates. Press the chosen card again to clear it, or choose another card to switch options.

| Card | Options |
| --- | --- |
| Creature | Creature family, biome, colour range and starting seed. A seed with the same options gives the same creature anywhere |
| Human | Adult archetype, adult colour range and starting seed |
| Figure | Figure form, figure archetype, colour range and starting seed. Choose Hybrid to also pick a creature family |

Creating clears the previous character and selection, then moves to Draft. On longer waits, a character-shaped placeholder and **Creating** appear in the viewport. The title appears when the new character has rendered. If creation fails, the workshop shows an error and restores the previous character. When an agent creates a character, the window opens it. An agent pressing **Create** creates a character exactly as the person's press does. See [loading feedback](../patterns.md#loading-feedback) for the timing.

## Open existing work

Below a divider, **Open character…** opens a character file and **Open project…** opens a folder that holds characters. Open or create a project to enable **Open character…**. **Recent characters** and **Recent projects** appear when there are entries.

The file picker leaves your current character and selection in place, including when you cancel. Once you choose a file, the import clears the current character and selection. A recent character opens in its saved stage. A character file opens in its saved stage when one is available, or in Draft. A longer wait shows **Opening** in the viewport. The title appears once the character has rendered.

## Starters and studies

A collapsible **Starters and studies** shelf follows existing work. Choose from **Example forms** or **Reference study**, then open the selection in Draft. The studies include body scans, a measured torso, editable body fits and a head scan study. Each opens with its own display mode and camera.

Studies show **View original scan** or **Compare with a rigged reference** when a source or rig is available. The comparison opens in its own [rig comparison window](workbenches.md#rig-comparison-window). A 3D comparison requested from the command line opens the [Fitting room](workbenches.md#fitting-room).

**Trace from artwork** sits beside the shelf and opens the [Trace workbench](workbenches.md#trace-workbench).

## Variations and alternates

A collapsible **Variations and alternates** section follows the shelf. **Keep current variation** saves a named variation. Each saved item is a character in the project. **Open ‹title›** opens it, and **Remove** asks for confirmation because removal is permanent.

## File menu

The native **File** menu holds New character (Ctrl+N), New untitled project, New folder project…, Open project…, Open character… (Ctrl+O) and Save character… (Ctrl+S). The agent runs the same commands from Everything. The person answers the file chooser that opens.

When the person leaves an untitled project with unsaved changes, a dialog asks whether to save, discard or keep editing. Discard sits at the leading end, and Keep editing comes before Save at the trailing end. Save has focus when it opens.
