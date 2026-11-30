# Tool rail

The tool rail is a 56 px column at the start of the window. Each group is a raised menu trigger with a tool mark and a chevron. Rows align tool names at the start and shortcuts at the end. A check marks the selected tool or an open panel. The trigger tooltip also gives the active tool’s shortcut. The rail is empty on Start.

| Group | Tools | Stages |
| --- | --- | --- |
| Transform tools | Select (Q), Move (G), Rotate (R), Scale (S). The trigger shows the current transform tool's key. | Draft, Refine, Test and Export |
| Sculpt tools | Pull (P), Draw (D), Place branch (A), Mark (M), Cage (K). The trigger shows the current sculpt tool's key. | Refine |
| Workshop panels | Outliner (O) and Inspector (I). | Draft, Refine, Test and Export |

Sculpt skin (Shift+P) is a variant of Pull for connected adult regions, run from the keyboard or Everything. Single-letter keys work only while the viewport has focus, so typing in a field never changes the tool.

While a sculpt tool is active, the inspector pins its [Tool section](inspector.md#tool-section) above the tabs. Returning to Select closes it.

| Tool | Does |
| --- | --- |
| Pull | Drags one part's surface, or with Sculpt skin, the skin across connected regions |
| Draw | Draws a horn, tail, fin or walking limb onto the surface |
| Place branch | Copies or moves a branch between two picked anchors. The source anchor shows in the person colour until the second click |
| Mark | Names a location on the model for later reference |
| Cage | Edits the part through its control cage, with face operations on the selection chip |

## Outliner

A branch has one disclosure chevron that turns down when expanded. Each row offers a separate ⋯ button for part actions. Shift+F10 opens those actions from the focused row.

The outliner is a drawer beside the tool rail that lists the character's parts as a tree. In Refine it opens when nothing is selected. Elsewhere, O opens it. It grows with its rows and scrolls when it reaches the bottom of the viewport, and it can stay open over the viewport.

The selected row has the corner-bracket mark and a start edge in the person colour. Each row has a lock column for **Keep shape in AI edits**. A diamond in the agent colour marks the part the agent is looking at. Shift+F10 or a context click opens the same part menu as the [selection chip](viewport.md#selection).
