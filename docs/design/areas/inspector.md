# Inspector

The inspector sits at the end of the window and holds the edits for the current subject. It keeps one width in every stage, tab and section: 400 px by default. A [splitter](../components.md#splitter) on its start edge sets a width from 320 to 480 px with the pointer or the arrow keys, Enter or a double-click resets it, and the width is remembered between sessions. I, or its toggle in the context bar, hides and shows it. A hidden inspector leaves a handle at the window's end edge that brings it back.

The selection header and the tab strip stay pinned while the sections below them scroll.

## Selection header

The pinned header names the subject of the open tab:

| Label | Name | When |
| --- | --- | --- |
| **Your selection** | The part's name and kind, with the corner-bracket mark and count | The Part tab with a selection |
| **‹agent› selected** with a diamond in the agent colour | The part's name and kind, with the corner-bracket mark and count | The Part tab when the agent made the selection |
| **Whole character** | The character's name | A character tab, even with a part selected |
| **No part selected** | — | The Part tab with nothing selected |

The Part tab's selection header has a start edge in the person colour, matching the viewport outline and chip. The name is a raised button with a chevron that opens a rename popover. The viewport chip and outliner keep showing the selection while a character tab is open.

## Tabs by stage

A tab shows only if it has at least one section for the current character, and the tab strip shows only with two or more tabs. **All** shows every section from the stage's tabs.

| Stage | Tab | Sections |
| --- | --- | --- |
| Draft | Body plan | For creatures: family, biome, colour range, spine sliders and limb groups, each with its own drill-in, plus Head and tail, Wings (membrane, ribs and colours) and Back growth and equipment. For adult humans: Anatomy (region, measurement and Shuffle region), archetype and stature, with a posture shortcut |
| Draft | Variation | Range (Subtle, Exploratory or Radical), draw direction, cue results with pins, decks with a drill-in editor, direction code (copy, replay and clear), Ask agent for a variation brief and Keep current variation |
| Draft | Scale | World height, pin height for comparison and compare characters |
| Draft | Part | Controls for the selected creature region: body, limb, wing, head, tail or back. Wing shape starts with length, rise and sweep, and the scope line and outline show the wing group an edit affects |
| Refine | Part | With nothing selected, "Click a part to shape it" and Add part. With a part: Transform, Sculpt (Face, Build, Cloth or Spine), Precise placement, Part construction, Fitted details (hand, movable eyes, hair groom, guide strands, accessories and parent attachment), plates, spine plates and skin corrections, as they apply |
| Refine | Surface | Material and roles, Surface markings, Body markings, Shared skin and, for creatures, Coat |
| Refine | Face | Face family or studio head, Head from a mesh family, Appearance, Face marks, and individual styling or a cast look |
| Refine | Hair | Hairstyle, fringe, brows and facial hair |
| Refine | Wear | Base outfit with a base-shape switch (Shift+B), Styling, Character artwork, Tailored pieces, Garments, Layers, Saved outfits, Adult wings and Accessories |
| Refine | Refs | Pictures and their roles, Fit to reference (Quick fit or the Fitting room), Portrait, Tracing (Trace another region and Reuse turnaround) and Start editable copy from plan |
| Test | Motion | Playback settings for loop and speed, with a shortcut to the Player |
| Test | Pose | Joint, Guide, Arms, Posture and Named poses |
| Test | Face | Gaze pad and expressions |
| Test | Review | Review renders |
| Export | Export, shown without a tab strip | See [Export](export.md) |

Some features sit where the person thinks of them rather than where the code keeps them:

- **Posture** shapes the body but belongs to motion, so it lives in Test › Pose with a shortcut row in Draft for adults.
- **Base shape or outfit** changes geometry but is a view, so it is a switch in the Wear tab and Shift+B, not a shading mode.
- **World scale** matters in Draft and Test, and lives in the Draft Scale tab.
- **The variation brief** overlaps with chat. Both send the same brief with the draw, pictures and locked parts. Ask agent fills the prompt with that brief.

## Sections

Each tab panel holds its sections directly, at the panel inset, separated by the section gap. Sections are either always open or [disclosures](../components.md#disclosure) with a noun header and a one-line summary of their values. A tab's most-used section is always open, and so is a tab's only section. Several sections can be open at once, Ctrl-click on a header keeps only that section open, and each section's open state is remembered per character.

Inside a section, properties form a [property grid](../patterns.md#inspector): labels in a shared label column, values in a value column and a state column at the end that marks values changed by the pending draft or the agent. Numbers use the [number field](../components.md#number-field), with the unit inside the field and reset to default, and every slider pairs with one. Free text, such as a name or a brief, keeps its label above the field. Fields apply when committed. A section shows about eight fields before deeper detail moves to a drill-in page with a back control.

**Graft** in Part › Part construction takes a part from a project character, a shelf component or a saved character file, chosen in one grouped source list, so no second character has to be open. Its mode attaches the donor branch or replaces the part or its whole branch, and a switch wears it in the current outfit.

While a draft is pending, a **Draft · n changes** list sits above the sections, with before → after values in mono. Parts locked with Keep shape are listed as untouched.

## Tool section

While a sculpt tool is active, a **Tool** section is pinned above the tabs with that tool's options:

| Tool | Options |
| --- | --- |
| Pull | One part or Sculpt skin, reach in centimetres, mirror, Screen plane or Normal drag, and Soften corrections |
| Draw | Horn, tail, fin or walking limb, radius, colour and mirror |
| Place branch | Copy or Move, size, turn axis, angle, seating depth and match destination height |
| Mark | Location name |
| Cage | Face operation |

Tool options have no selection to follow, so they live here rather than over the character.

## Unavailable and not applicable

The inspector shows the tools that apply to the current subject.

- **Unavailable** tools apply to the character or part and need an enabling step. For a figure with its body selected, Sculpt shows Face disabled with "Select a figure head or traced face." A child part's menu shows Release seated surface disabled until the surface is seated. These reasons appear beside the controls and are available to assistive technology.
- **Not applicable** tools belong to a different subject or stage. Sculpt leaves Face out when the character has no figure head or traced face, and a root part's menu leaves out Seat or release. The commands stay findable in [Everything](everything.md), which shows why they are unavailable or opens their home when they can run.

A batch form with no changes keeps Apply disabled and describes what to change first.
