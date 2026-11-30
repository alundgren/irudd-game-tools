# Tool rail

The tool rail is a 56 px vertical [toolbar](../components.md#toolbar) at the start of the window. Each tool is a [tool button](../components.md#tool-button): one click makes it the active tool. The active tool shows a pressed face, and its name appears as the title of the inspector's Tool section, or in the status line for the transform tools. Each tooltip gives the tool's name, what it does and its shortcut. The rail is hidden on Start.

| Group | Tools | Stages |
| --- | --- | --- |
| Transform | Select (Q), Move (G), Rotate (R) and Scale (S) | Draft, Refine, Test and Export |
| Sculpt | Pull (P), Draw (D), Place branch (A), Mark (M) and Cage (K) | Refine |

A gap separates the two groups. Pull has a corner mark that opens its variant, Sculpt skin (Shift+P), which works on the skin across connected adult regions. Single-letter keys work only while the viewport has focus or the pointer is over it, so typing in a field never changes the tool.

While a sculpt tool is active, the inspector pins its [Tool section](inspector.md#tool-section) above the tabs. Returning to Select closes it.

| Tool | Does |
| --- | --- |
| Pull | Drags one part's surface, or with Sculpt skin, the skin across connected regions |
| Draw | Draws a horn, tail, fin or walking limb onto the surface |
| Place branch | Copies or moves a branch between two picked anchors. The source anchor shows in the person colour until the second click |
| Mark | Names a location on the model for later reference |
| Cage | Edits the part through its control cage, with face operations on the selection chip |

The Outliner and Inspector toggles live in the [context bar](header.md#context-bar), not among the tools.

## Outliner

The outliner is a drawer beside the tool rail that lists the character's parts as a [tree](../components.md#tree-and-list-rows). In Refine it opens when nothing is selected. Elsewhere, O or its toggle in the context bar opens it. It grows with its rows, scrolls when it reaches the bottom of the viewport, and can stay open over the viewport. A filter field at its top keeps matching parts and their ancestors.

Each row has a disclosure chevron for a branch, the part's name, a lock column for **Keep shape in AI edits** and a ⋯ button for part actions. A locked part shows its lock on every row without hover. The selected row has the corner-bracket mark and a start edge in the person colour. A diamond in the agent colour marks the part the agent is looking at.

Selecting a part in the viewport expands its ancestors and scrolls its row into view. The outliner remembers which branches are expanded for each character. Shift+F10 or a context click opens the same part menu as the [selection chip](viewport.md#selection).
