# Desktop workshop feature parity

This is the coverage map for the React workshop. The stages and breadcrumbs in
the table start from the loaded character unless the home is on the Start
launchpad. Fixtures are public examples. The [area documents](design/areas/index.md)
describe the desktop's common surfaces, including history, pairing, policy and
the player in Export.

Every capability is reachable from its tab or the palette.

The shared-session checks use `state.stamp` and `state.parts` from
`session_read`, the advertised positional Viewport actions and labelled
results from `session_act`. The MCP clients gate covers document summaries,
full reads, part-scoped reads and rejection of an unavailable part ID.

The **Coverage** column names the packaged exercises or focused tests for each
feature. The optional local scans have an explicit skip when their assets are
absent.

| # | Feature | Home | Coverage |
| --- | --- | --- | --- |
| 1 | Resize, move or turn a part and apply the change | Tool rail Move/Rotate/Scale; exact values in Inspector › Part › Transform | `qa` |
| 2 | Switch between Face, Build, Cloth and Spine modes and edit spine points | Inspector › Part › Sculpt segmented control; points drag in the viewport | `qa:character` |
| 3 | Make a small reroll or reset the shape | Selection chip › Nudge opens the controls (Apply / Reset) | `qa` |
| 4 | Adjust an adult body measurement by region | Draft › Inspector › Body plan › Anatomy (region, measurement, reroll region) | `qa:adult` |
| 5 | Reroll the body, face, limbs or portrait | Creature deck › Shuffle body › Scope; Adult › Body plan › Anatomy › Reroll region; Portrait › Variations | `qa:character`, `qa:adult`, `qa:portraits` |
| 6 | Fit a character to a 3D reference | Refine › Refs › Fit to reference: Quick fit, or the Fitting room dialog (see 6a–6c) | `qa:reference-parity` |
| 7 | Sculpt on the model by pulling its surface | Tool rail › Pull (P); Sculpt skin (Shift+P) for connected adult regions (see 7a–7b) | `qa:character` |
| 8 | Draw an appendage or place a branch | Tool rail › Draw (D) and Place (A), options in the Tool section (see 8a–8b) | `qa:character` |
| 9 | Protect selected parts during AI edits | Selection chip › Keep shape lock; lock column in the outliner | `qa`, `qa:agent-drafts` |
| 10 | Frame the selected part or the whole character | Viewport HUD › Camera › Focus view (F), Escape clears | `qa`, `qa:agent-drafts` |
| 11 | Switch between the current outfit and the base shape | Refine › Wear header toggle; Shift+B | `qa:adult` |
| 12 | Try a new outfit and hairstyle and set a preference for new looks | TRY NEW LOOK action (human) with lean menu | `qa:adult` |
| 13 | Adjust skin tone, eye colour and facial detail | Refine › Face › Appearance | `qa:adult` |
| 14 | Style hair, fringe, brows, makeup, arm ink, eyewear, necklace, clothing, colours, designs and cast looks | Refine › Hair and Wear › Styling (Individual styling or cast look); Wear › Character artwork (see 14a–14b) | `qa:character` |
| 15 | Choose a face family or studio head | Refine › Face › Face family; Head from a mesh family opens the Fitting room (see 15a) | `qa:reference-parity` |
| 16 | Adjust an adult's posture | Test › Inspector › Pose › Posture | `qa:character` |
| 17 | Tailor layers of clothing | Refine › Wear › Tailored pieces (drill-in), starting from an armour set or the clothing colour (see 17a–17b) | `qa:character` |
| 18 | Add freckles, scars or moles | Refine › Face › Face marks | `qa:character` |
| 19 | Apply a portrait to an adult's own head | Refine › Refs › Portrait → Portrait workbench | `qa:portraits` |
| 20 | Mount a pair of wings on an adult; a creature's own wings now take the browser plan's membrane, ribs and colours | + LIMBS action menu › Adult wings or Wings; creature wing membrane, ribs and colours in Body plan › Wings (see 20a) | `qa:character` |
| 21 | Edit a creature's body plan with drag handles placed on the browser's spine frame and limb sockets | In Draft, hover the body or open Body plan to show handles. Press H in any editing stage. See 21a and Inspector › Body plan | `qa:character` |
| 22 | Shuffle a chosen part of a creature's plan, rebuilt with the browser's relief, ridges, joint blending, hands, feet and claws | SHUFFLE scope menu; selection chip › Shuffle region | `qa:character` |
| 23 | Choose a creature's coat and markings, including shell whorls, nostril and ear cartilage, contour feathers and dress livery | Refine › Surface › Coat; GENERATE COAT action (see 23a) | `qa:character` |
| 24 | Match a face to portrait landmarks | Portrait workbench › Landmarks | `qa:portraits` |
| 25 | Attach rigid accessories | Inspector › Part › Accessories (pivot, clearance) | `qa:character` |
| 26 | Shape a face from a side portrait | Portrait workbench › Profile trace | `qa:portraits` |
| 27 | Adjust a portrait's depth | Portrait workbench › Depth map and strength | `qa:portraits` |
| 28 | Fit movable eyes | Refine › Part › Fitted details › Movable eyes | `qa:character` |
| 29 | Style hair with the groom tools | Refine › Part › Fitted details › Hair groom | `qa:character` |
| 30 | Grow strands along guide curves | Refine › Part › Fitted details › Guide strands (on a selected sweep) | `qa:character` |
| 31 | Join organic surfaces | Refine › Surface › Shared skin. Joining the selected part applies the pending tint, softness and texture in the same edit. | `qa:character` |
| 32 | Paint markings on a surface | Refine › Surface › Surface markings | `qa:character` |
| 33 | Add, duplicate, mirror or remove parts | Selection chip; outliner context menu; Part › Part construction | `qa` |
| 34 | Reshape a part with a control cage | Tool rail › Cage (K); face operations in the chip | `qa:character` |
| 35 | Bend an elbow, recut sleeves or set a carry pose | Test › Pose › Arms | `qa:character` |
| 36 | Adjust a hand's finger count, curl and spread | Inspector › Part › Hand (appears when a hand is selected) | `qa:character` |
| 37 | Seat a surface on its parent or release it | Selection chip › Seat / Release | `qa:character` |
| 38 | Grow a field of plates | Inspector › Part › Spine plates › Plate field (drill-in) (see 38a–38b) | `qa:character` |
| 39 | Repeat plates along a spine | Inspector › Part › Spine plates › Repeat plates (see 39a) | `qa:character` |
| 40 | Set a part's clothing region, movement role, finish and colour | Refine › Surface › Material and roles | `qa:character` |
| 41 | Choose an outfit in the wardrobe | Refine › Wear › Outfit | `qa:adult` |
| 42 | Cut a cape, poncho, tabard or skirt | Selection chip › Cut garment here; Wear › Garments | `qa:adult`, `qa:window-shell` |
| 43 | Show, hide, overdye or reorder garment layers | Refine › Wear › Layers (reorderable list) | `qa:adult`, `qa:window-shell` |
| 44 | Adjust the cut of a garment | Wear › Layers › layer drill-in | `qa:adult`, `qa:window-shell` |
| 45 | Save, wear or update an outfit | Refine › Wear › Saved outfits | `qa:adult` |
| 46 | Choose a pose or clip, scrub time, play motion and inspect joints | Test transport bar (Space) + Inspector › Motion | `qa:character` |
| 47 | Adjust gaze and facial expression | Test › Inspector › Face (gaze pad, expression sliders) | `qa:character` |
| 48 | Pose individual joints | Test › Pose › Joint with joint gizmos (J) and exact values; Pose › Guide for wrist and limb-tip targets (see 48a–48d) | `qa:character` |
| 49 | Switch between Studio colour, Clay and Silhouette and choose a camera angle | Viewport HUD (V, 1-5, see 49a) | `qa:character` |
| 50 | Set world scale and compare character sizes | Viewport HUD › Scale chip popover | `qa:character` |
| 51 | Write a brief for an AI variation | Console prompt / chat drawer; Variation › Ask agent | `qa:art`, `qa:agent-drafts` |
| 52 | Set a variation range, give direction cues and pin choices | Draft › Inspector › Variation | `qa:window-shell` |
| 53 | Build decks of your own random choices | Variation › Decks (drill-in editor) | `qa:window-shell` |
| 54 | Replay a direction from its code | Variation › Direction code; palette › Replay direction | `qa:window-shell` |
| 55 | Mark a location on the model | Tool rail › Mark (M) | `qa:character` |
| 56 | Add visual references | Refine › Refs › Pictures (drop zone, role) | `qa:character` |
| 57 | Request and apply painted edits | REQUEST ARTWORK split button (kind menu) → brief in chat; selection chip › Painted edit; reply arrives in the draft bar (see 57a–57c) | `qa:art` |
| 58 | Refine a proposal, compare it or keep an alternate | Draft bar › Adjust, Compare (hold B), ⋯ Keep as alternate, Earlier proposals, Export or Import refinement (see 58a–58b) | `qa:art`, `qa:agent-drafts` |
| 59 | Inspect a game export | Export › Check file for a GLB or the Game preset preview; Proposal export review for a pending draft (see 59a) | `qa:review`, `qa:player` |
| 60 | Generate a starting form by archetype, colouring and family, dealt from the browser's family deck and biomes | Start launchpad cards; the creature drawer adds Biome (see 60a) | `qa:character` |
| 61 | Trace artwork manually to build a character | Launchpad › Trace from artwork → Trace workbench (see 61a–61f) | `qa:portraits` |
| 62 | Reuse a turnaround on other regions | Trace workbench / Refs › Tracing › Reuse turnaround (see 62a) | `qa:portraits` |
| 63 | Save and open form files and choose export options | Native File menu; Export settings | `qa:character`, `qa:player` |
| 64 | Graft a part from a saved form | Part › Part construction › Graft drill-in; outliner context menu (see 64a–64b) | `qa:character` |
| 65 | Save and revisit variations and alternates | Start › Variations and alternates; draft bar ⋯ Keep (see 65a) | `qa:art` |
| 66 | Open reference studies | Start launchpad › Starters and studies (see 66a–66b) | `qa:portraits` |
| 6a | Load a mesh or installed example, set units and orientation, compare side by side, with a wipe, an overlay or a deviation map | Fitting room › Alignment and comparison view | `qa:reference-parity` |
| 6b | Fit measurements and local contours for the whole body or a region; set stature and rest the arms at the reference angle; undo a step or start over | Fitting room › Fit shape; Apply to character records one History edit | `qa:reference-parity` |
| 6c | On an isolated head, mark eyes and chin, hide parts that are not skin, fit skin or features, match proportions or one feature | Fitting room › Head measurements | `qa:reference-parity` |
| 7a | Sculpt skin across connected adult regions, with reach, mirroring, screen-plane or normal drags | Tool rail › Pull › Sculpt skin (Shift+P); Tool section | `qa:parity-details` |
| 7b | Soften earlier skin corrections; remove all surface corrections | Tool section › Soften corrections; Part › Skin corrections › Remove surface corrections (danger outline, undoable) | `qa:parity-details`, `desktop-ui` |
| 8a | Choose the appendage kind, radius and colour, and mirror its twin | Tool section while Draw is active | `qa:character` |
| 8b | Place a branch between picked anchors, as a copy or a move, with size, turn axis, angle, seating depth and matched height | Tool rail › Place (A); options in the Tool section; the viewport shows the source anchor in cyan until the second click | `desktop-ui` (core-shape, with stubbed surface hits) |
| 14a | Wider individual styling: haircut, beard, jewellery, and separate main and secondary cloth designs | Refine › Wear › Styling; Refine › Hair | `qa:character` |
| 14b | Character artwork: the original figure and its compatible garments; a studio head that supplies the hair or leaves it editable | Wear › Character artwork; Face › Face family › studio head options | `qa:reference-parity` |
| 15a | Transfer a head from a mesh family's neutral and member as measurements, a fine layer, or both; remove the fine layer | Fitting room › Head from a mesh family, reached from Face › Face family | `qa:reference-parity` |
| 17a | Start tailoring from the current clothing colour or one of four armour sets; order up to twelve pieces, such as boots before trousers | Wear › Tailored pieces drill-in: armour set Select, reorderable piece list | `qa:character` |
| 17b | Cuirass device, heavier plates on one shoulder, mantle shoulder and clasp, knee-length layered skirt cuts | Tailored layer drill-in | `desktop-ui` (families) |
| 20a | Creature wings with plan membrane, ribs and colours; adult wings follow both shoulder blades | Draft › select a creature wing › Part › Wing shape › Wing length; Body plan › Wings for all groups; Wear › Adult wings | `qa:character`, `qa:parity-details` (live preview and release) |
| 21a | Handles on the spine frame and limb sockets: diamonds for girth, rounds to slide a limb group, a live preview while held, Escape cancels, arrow keys nudge | Viewport handles and edge-on hint. H toggles visibility while the Viewport has focus | `qa:character`, `qa:parity-details` |
| 23a | Coat patterns from the plan builder: shell whorls, nostril and ear cartilage, contour feathers, dress livery | Refine › Surface › Coat; Body plan › Head, Back growth and Worn layers | `desktop-ui` (families), `qa:character` |
| 38a | Plate field layout: rows, columns, face, colour, crest height, overlap, relief, start and end along the spine, wrap, tip direction; reroll layout or tips; update the field | Spine plates › Plate field drill-in | `desktop-ui` (core-shape), `qa:character` |
| 38b | Reroll one plate's tip and pin it; unpin it | Selection chip on a plate › Reroll this tip; Spine plates › Individual tip | `desktop-ui` (core-shape) |
| 39a | Refit a saved field to an altered carrier (also on a carrier point drag); repeat scutes at a width in centimetres; wear plates only with this outfit; armour colour | Spine plates › Refit to spine and Repeat plates | `qa:parity-details`, `desktop-ui` (core-shape) |
| 48a | Guide wrist: drag a target the wrist reaches while the hand keeps its orientation, or choose a point on the model | Test › Pose › Guide (W); target handle in the viewport | `qa:parity-details`, `vp run @irudd/character#test` (limb-pose orientation) |
| 48b | Guide limb tip: drag the end of a leg or arm | Test › Pose › Guide (T); target handle in the viewport | `qa:parity-details` |
| 48c | Point elbow (existing bend, room for other arms, floor, left, right, back) and elbow turn in degrees | Pose › Guide › Point elbow Select and Elbow turn NumberInput | `desktop-ui` (core-motion) |
| 48d | Pose together (left and right, or every limb of a kind), keep the other feet planted, undo one pose edit, relax a joint | Pose › Guide switches; Pose › Joint › Undo pose edit and Relax joint | `desktop-ui` (core-motion) |
| 49a | Portrait camera angle, a head-and-shoulders view | View toolbar camera; key 5 | `qa:character`, `qa:agent-drafts` |
| 57a | Painted edit on a selected part: repaint its region, redesign the part, fit an open or closed garment over it | REQUEST ARTWORK kind menu; selection chip › Painted edit | `desktop-ui` (collaboration requests), `qa:art`, `qa:window-shell` |
| 57b | On a calibrated head: revise the portrait from its source art, fit a clean scalp under the hair | REQUEST ARTWORK kind menu (shown for a calibrated head) | `qa:parity-details` (calibrated head briefs and source sheet), `qa:art` (portrait apply lifecycle) |
| 57c | Design a whole character; capture measured views; add an optional trace map; save an offline brief and import its artwork later | Brief composer in the chat drawer; Save brief and Import artwork in its ⋯ menu (files, yours only) | `desktop-ui` (collaboration), `qa:art` |
| 58a | Preview or restore an earlier proposal in the same refinement chain | Draft bar ⋯ › Earlier proposals (Show previous, Show latest, Restore this proposal) | `desktop-ui` (collaboration) |
| 58b | Request a refinement with measured differences and paired views; export or import a refinement file | Draft bar › Adjust; ⋯ › Export refinement, Import refinement (files, yours only) | `qa:parity-details` (export), `desktop-ui` (collaboration import and request), `qa:art` |
| 59a | Compare a proposal's game export with the earlier export at rest and in motion; garment coverage by view | Proposal export review view | `qa:parity-details`, `qa:review` |
| 60a | Creatures dealt from the plan builder's family deck and biomes, so a seed gives the same creature everywhere | Launchpad creature drawer › Family and Biome; seed field | `qa:character` |
| 61a | Trace on a registered or imported four-view sheet, with a dashed height guide and a subject height | Trace workbench › Sheet and outlines (Undo point, Clear outlines) | `qa:portraits` |
| 61b | Curved centreline from matched points; use the whole silhouette when outlines are empty | Trace workbench › Region shape (Rounded loft, Solid hull, Thin membrane, Curved centreline) | `qa:parity-details` (matched marks), `desktop-ui` (core-shape empty silhouette) |
| 61c | Trace another region and attach it to the selected region | Refs › Tracing › Trace another region → Trace workbench | `qa:portraits` |
| 61d | On a traced head, mark five facial landmarks or match a feature in both views for a depth point | Trace workbench › Head (Mark facial landmarks, Match front and profile) | `qa:art` |
| 61e | Fit a whole biped; build, import or save a part map | Trace workbench › Part map | `desktop-ui` (core-shape), `qa:art` |
| 61f | Ask the paired agent to fit separate parts, with optional steering | Trace workbench › Fit with agent; the reply fills the part map as an amber draft | `desktop-ui` (core-shape), `qa:art` |
| 62a | Reuse a turnaround with chosen regions and a sheet. Choose matching edges and direction when tracing a membrane | Refs › Tracing › Reuse turnaround and Trace another region › Thin membrane | `qa:portraits`, `desktop-ui` (core-shape fields and repaint request) |
| 64a | Graft from a project character, a shelf component or a saved character file | Graft drill-in › Source Combobox (Project characters, Shelf components, From a file) | `qa:agent-drafts` (shelf), `desktop-ui` (project and file donors) |
| 64b | Attach the donor branch, replace the part or its whole branch, wear it in the current outfit, recut its garment pattern | Part construction › Graft › Attachment | `desktop-ui` (core-shape), `qa:character` |
| 65a | Compare a saved alternate with the open character, or remove it | Character switcher › Variations and alternates › Compare, Remove (Alert Dialog) | `qa:portraits` |
| 66a | Study catalogue: body scan studies, the measured torso, editable body fits, the head scan study, and example forms; each opens with its display mode and camera | Launchpad › Starters and studies, grouped as Studies and Example forms | `qa:parity-details` (52 catalogue entries), `qa:portraits`; skip when optional assets are absent |
| 66b | View the original scan; compare the measured torso with a rigged reference; open a study or its fitting comparison from the command line | Study card ⋯ menu; the comparison opens in its own window; a command-line study opens on the launchpad, and a 3D comparison opens the Fitting room | `qa:parity-details` (bundled command-line study); skip when optional assets are absent |

## Coverage limits

All matrix rows have a gate. The packaged details runner checks the study
catalogue and command-line launch. For optional torso and head scans the local
package printed “skipped: asset absent”. The human checks below require the
person.

The retired browser comparisons remain available as historical checklists for
[shape](shape-parity-checklist.md), [fields](field-parity-checklist.md),
[style](style-parity-checklist.md), [motion](motion-parity-checklist.md),
[proposals](proposal-parity-checklist.md) and [tracing](trace-parity-checklist.md).
The maintained [Fitting room comparison](reference-parity-checklist.md)
runs against the packaged app and uses bundled fixtures when optional meshes
are absent.


### Edit feedback

Hover or focus **Generate coat** in Refine for a dashed outline and the names
of the coat-bearing parts. **Shuffle body** shows **Whole body** when the
shuffle scope covers the character.
Activate it to see the button work, then show a check mark, flash those parts
and pulse the new edit in History. Hold **B** to see the previous coat.
On an untouched form, **Apply** gives the reason **Change an edit value first**.
A longer export shows **Building GLB**, **Packing GLB** and **Saving GLB** as the
work reaches those steps. **Building GLB** shows elapsed seconds. **Cancel**
waits for the current build or read to finish and stops before saving. Untitled
projects launched with `IRUDD_STATE_DIR` use its `exports` directory.

## Run the gates locally

Package the desktop into an OS temporary directory with
`vp run @irudd/desktop#package --out <directory>`. Run the `qa` tasks below with
`vp run @irudd/desktop#<task>`. Use a visible
workshop window, a usable hardware GPU and an isolated state directory for
measurements. Each QA runner launches its own project and state.

| Script | Arguments | When to run |
| --- | --- | --- |
| `qa` | `--executable <exe>` | Core selections, editing, author history and file behavior |
| `qa:character`, `qa:adult` | `--executable <exe>` | Shape, family, anatomy, motion, wardrobe and portable-character changes |
| `qa:portraits` | `--executable <exe>` | Portrait fitting, depth, studies and alternates |
| `qa:reference-parity` | `--executable <exe>` | Browser and desktop fitting geometry, measurements, reuse and attribution |
| `qa:parity-details` | `--executable <exe>` | Full parity gate for contextual drags, studies, portrait briefs, traces and refinement exports |
| `qa:clutter` | `<main-exe> <branch-exe>` | Changes to the controls visible by default |
| `qa:art` | `--packaged <directory-containing-exe>` | Brief transport, image import and the proposal lifecycle |
| `qa:review` | `--packaged <directory-containing-exe>` | Offscreen render comparisons, export formats and wardrobe scenes |
| `qa:player` | `--packaged <exe>` | GLB player, project export or Check file changes |
| `qa:window-shell` | `<exe> <temporary-output> [--hidden]` | Shell layout, visual conformance, focus and live session at both sizes |
| `qa:viewport`, `qa:agent-drafts` | `<exe> <temporary-output>` | Capture, viewport editing, live session or draft review changes |
| `qa:action-feedback` | `<exe> <directory>` | Busy and done states, renderer frame gaps, affected parts and export cancellation at 1024 by 700 |
| `qa:design-system` | Builds the component storybook. Set `IRUDD_QA_VISIBLE=1` for a visible Electron window. | Shared controls, required states, sizing, neutral surfaces, keyboard behavior, fonts, reduced motion or CSP changes |
| `storybook:shots` | `--record` or `--compare`, with the same `--scale` for both | Appearance changes to a shared component |
| `vp test run --project desktop-ui` | Repository root | Named controls, agent requests, keyboard interaction and renderer state |
| `vp test run --project desktop-fitting-ui` | Repository root | Staged fitting and transfer across reference meshes, run when changing either workflow |

The packaged action-feedback gate took 47 seconds on a warm run and 76 seconds
alongside other validation. Run it after changes to edit progress, coat previews
or the export action. It records the longest renderer frame gap and checks narrow
export layout, cancellation and the isolated export directory.

## Control counts and contrast

Run `vp run @irudd/desktop#qa:clutter <main-exe> <branch-exe>`
at 1440 × 900. Both packages use the shared Playwright query in
[window-controls.ts](../apps/desktop/scripts/window-controls.ts). It counts
visible, enabled controls by their clipped and hit-tested boxes. Native
disclosures and links count. The stage rail, inspector tabs, outliner,
toolbars, timeline and viewport handles each count as a composite. The runner
checks total counts against half of main, rounded down.
Structural regions with negative `tabindex` are focus destinations and are
excluded. Actual controls in roving groups remain eligible to be grouped.

Main at `14397b2` uses one editor view, so its count applies to each stage.
The runner selects the reference part on this legacy build. It measures the
staged build with no selection and no sections manually expanded. The fixtures
and generated seed are the same across builds. The table records an earlier
run in which both builds had the reference part selected.

| View | Feline Worker | Adult, seed 4242 | Creature, seed 4242 |
| --- | ---: | ---: | ---: |
| Start | 40 → 16 | 38 → 16 | 40 → 16 |
| Draft | 40 → 22 | 38 → 19 | 40 → 23 |
| Refine | 40 → 21 | 38 → 20 | 40 → 22 |
| Test | 40 → 18 | 38 → 18 | 40 → 18 |
| Export | 40 → 18 | 38 → 18 | 40 → 18 |

The caps are 20, 19 and 20. Five fixture and stage combinations exceed their
cap after the inspector changes. Feline Worker and the creature exceed their
caps in Draft and Refine, and the adult exceeds its cap in Refine. Draft shows body-plan handles on hover, while Body plan is open, or with **H**.
Clip selection sits in the transport. Export keeps its preset beside Export
GLB and puts advanced settings in Game export.

On the RTX 5070 Ti at device scale 1, axe reported zero contrast violations
across the stages, chat, command palette and the live draft. Axe flagged
composited backgrounds for manual review. Pixel samples of the character
actions control matched the edge and focus tokens at 3.74:1 and 11.97:1.
The three fixtures had zero animations after each reduced-motion stage switch,
zero external renderer requests and zero CSP violations in the audit.

To reproduce the README frame, run `qa:agent-drafts <exe> <temporary-output> wing-highlight`.
It captures the Glider body plan at seed 4242, revision 1, in Colour at
Three-quarter and 1440 × 900. Quill’s amber wings show the pending length edit
beside the person’s request in chat. On the RTX 5070 Ti with ANGLE and Direct3D 11,
the capture took 16.61 seconds.

Before integration, run `vp check`, `vp run check`, `vp run check:comments`,
`vp run test` and `vp run -r test` at the root. Also run
`vp run @irudd/desktop#typecheck`, `vp test run --project desktop-ui`, and the MCP
gates `gate:clients`, `gate:steering`,
`gate:session`, `gate:native`, `gate:auto` and `gate:art`. Native exercises
use signed-in Claude Code and Codex clients.

Set `IRUDD_SESSION_GATE_LONG_WAIT=1` to test a CLI wait across the full host
timeout. The native gate uses three fresh Haiku sessions and one Codex session.
It publishes a 64 × 64 PNG and stops each client once it observes the expected
wait behavior. The clients gate limits `tools/list` to 64 KiB and generated
instructions to 2,000 bytes.

| MCP gate | What it catches and when to run it |
| --- | --- |
| `gate:clients` | Tool discovery, document read and edit contracts, imports and CLI interoperability after schema or client changes |
| `gate:steering` | Message routing, inbox acknowledgement and session playback after steering or handoff changes |
| `gate:session` | Session reads, actions and wait cursors after shared-session changes |
| `gate:native` | Native Claude Code and Codex tool discovery, waits and captures after guide or protocol changes |
| `gate:auto` | Client discovery and automatic pairing after installer or bootstrap changes |
| `gate:art` | Briefs, submissions and artwork capabilities after art transport or proposal changes |

The merged MCP check verifies `read_document` with `partId`, including alongside
`detail: "full"`. On the seed-4242 adult, a full document with 52 parts was
62,597 characters. A scoped read returned the same part and document stamp
in 971 characters.

## Historical local timing samples

Times are wall seconds with the command exit code in parentheses. First and
repeat are the initial and warm cleanup samples on Windows with an RTX 5070 Ti.
After merge records the final result for each command. The packaged gates use
separate projects and real rendering. Concurrent runs share the GPU. The
reference gate builds and fits generated fixtures, runs 67 paired browser
and desktop comparisons, and reopens saved results. Run that gate when
changing fitting, reference inputs or studio-head export.

| Command | First | Repeat | After merge |
| --- | ---: | ---: | ---: |
| `check` | 29.06 (0) | 28.04 (0) | 32.47 (0) |
| `check:comments` | 6.04 (0) | 2.79 (0) | 9.02 (0) |
| `test:port` | 38.76 (0) | 48.46 (0) | 68.96 (0) |
| Desktop `typecheck` | 60.80 (0) | 12.85 (0) | 31.85 (0) |
| Desktop `test` | 23.54 (0) | 14.99 (0) | 26.70 (0) |
| Desktop `test:ui` | 84.51 (0) | 103.87 (0) | 111.04 (0) |
| `qa` | 45.55 (0) | 66.28 (0) | 88.52 (0) |
| `qa:character` | 353.32 (0) | 256.56 (1) | 507.19 (0) |
| `qa:adult` | 250.75 (0) | 222.63 (0) | 184.77 (0) |
| `qa:portraits` | 119.89 (0) | 138.69 (1) | 109.11 (0) |
| `qa:art` | 229.39 (0) | 228.01 (0) | 223.64 (0) |
| `qa:review` | 253.37 (0) | 222.48 (0) | 224.52 (0) |
| `qa:player` | 19.62 (0) | 36.44 (0) | 53.25 (0) |
| `qa:window-shell` | 135.90 (0) | 100.16 (0) | 159.78 (0) |
| `qa:viewport` | 71.16 (0) | 74.11 (0) | 62.58 (0) |
| `qa:agent-drafts` | 121.59 (0) | 105.34 (0) | 112.39 (0) |
| `qa:reference-parity` | 832.23 (0) | 644.76 (0) | 760.56 (0) |
| Workshop `test` | 7.30 (0) | 6.76 (0) | 13.94 (0) |
| MCP `test` | 2.01 (0) | 2.14 (0) | 3.05 (0) |
| CLI `test` | 1.95 (0) | 1.97 (0) | 3.43 (0) |
| `gate:clients` | 10.78 (0) | 7.50 (0) | 36.77 (0) |
| `gate:steering` | 19.84 (0) | 19.64 (0) | 74.42 (0) |
| `gate:session` | 10.30 (0) | 9.89 (0) | 20.29 (0) |
| `gate:native` | 39.73 (0) | 38.27 (0) | 80.89 (0) |
| `gate:auto` | 3.70 (0) | 2.36 (0) | 2.86 (0) |
| `gate:art` | 14.05 (0) | 16.43 (0) | 21.01 (0) |

The initial merged CLI test and `test:port` runs failed on stale `show` and
guide text expectations. Their failed times were 3.15, 35.07 and 24.61 seconds.
The initial Viewport run failed after 50.88 seconds because the restored GPU
frame differed by 28 amber pixels. The rerun checks that the overlay restores
the baseline within a small pixel tolerance and still produces a clearly
visible change when shown. The highlight capture took 35.28 seconds and
the merged package took 11.37 seconds. Both exited 0.

## Historical review verification timing

Times are wall seconds with exit codes in parentheses. The first review run
starts the local gate after the first review package build. The latest run
reuses the worktree and records the last attempt. Several concurrent runs
competed for CPU and GPU time and hit timeouts. A dash means that the same
command was measured once in this review.

| Command | First review run | Latest review run |
| --- | ---: | ---: |
| `check` | 41.15 (1) | 35.61 (0) |
| `check:comments` | 4.52 (0) | 2.45 (0) |
| `Root test` | 304.87 (0) | 259.56 (0) |
| `test:port` | 95.40 (0) | 36.00 (0) |
| `Desktop typecheck` | 18.14 (0) | 24.49 (0) |
| `Desktop test` | 21.49 (0) | 12.67 (0) |
| `Desktop test:ui` | 88.23 (0) | 63.40 (0) |
| `Desktop gate:fitting-ui` | 80.34 (0) | 39.81 (0) |
| `Workshop test` | 8.66 (0) | 25.18 (0) |
| `MCP test` | 2.49 (0) | 36.14 (0) |
| `CLI test` | 2.42 (0) | 21.30 (0) |
| `qa` | 166.69 (1) | 35.66 (0) |
| `qa:character` | 266.69 (1) | 290.37 (0) |
| `qa:adult` | 403.95 (0) | 160.53 (0) |
| `qa:portraits` | 397.54 (0) | 116.33 (0) |
| `qa:art` | 256.10 (0) | 414.79 (0) |
| `qa:review` | 494.16 (0) | 362.46 (0) |
| `qa:player` | 25.97 (0) | 41.35 (0) |
| `qa:window-shell` | 43.93 (1) | 109.80 (0) |
| `qa:viewport` | 54.99 (1) | 42.85 (0) |
| `qa:agent-drafts` | 110.71 (1) | 140.52 (0) |
| `qa:reference-parity` | 1317.53 (0) | 1160.18 (0) |
| `qa:parity-details` | 15.17 (1) | 77.96 (0) |
| `qa:clutter` | 176.74 (1) | 112.83 (0) |
| `gate:clients` | 33.29 (0) | 68.72 (0) |
| `gate:steering` | 71.77 (0) | 45.50 (0) |
| `gate:session` | 23.40 (0) | 69.20 (0) |
| `gate:native` | 66.50 (0) | 120.16 (0) |
| `gate:auto` | 2.57 (0) | 34.18 (0) |
| `gate:art` | 19.45 (0) | 82.74 (0) |
| `Packaged contrast and reduced motion` | 206.65 (0) | 78.69 (0) |
| `Desktop package` | 12.38 (0) | 11.38 (0) |

## Human checks

### Together

Open the installed Irudd Workshop and create a fresh starter. Beside **Open
agent chat**, open the presence menu and choose **Connect Claude Code / Codex**.
Check the registration status, start a new session in a connected client and ask
it to use Irudd Workshop. Have the agent read the window and wait for a message.
Start a 15-minute timer.
Keep the person in the workshop. Ask them to select a part, request a change in
chat, watch the agent point or turn the camera, interrupt the camera, review
the draft with **B**, and accept or request an adjustment. Have the agent wait
again after responding. The observer counts terminal switches and records any
moment the person cannot explain the agent's state or action. At the end ask
“How often did you need the terminal?”, “When did you lose track of what the
agent was doing?” and “How did this compare with your usual workflow?”

### Viewport and posing

- In Test, turn on Joints (J) and select a joint from the chip or the character.
  Check its affected surface, pivot, label and rotation rings. Move over a
  different joint to preview it while the selected tint stays visible. Press
  `[` or `]` to change levels and add Shift to step through siblings.
  Play Fly and check that the overlays disappear. Pause and check that the same
  joint returns. With a stage button focused and the pointer over the viewport,
  press J to hide the guides and their handle.
- In Refine, select Body and click Add part. Check the pressed placement button
  and the contact ring. Move off Body and check that the ghost snaps to its
  camera-facing surface. Cancel with Escape, then repeat and click to commit.
  Activate the button with Enter to place the shape nearest the view centre.

### First run

Launch the installed app with fresh app state for someone who has never used the
workshop. Give only this task sentence. “Make a winged creature, give it longer
wings, watch it fly and export a GLB.” Watch quietly and record any hesitation.
Record whether Export shows the file name, path and size, and whether the person
finds **Check file**. Then ask them to connect Claude Code or Codex. Observe
whether they find **Connect Claude Code / Codex** in the presence menu and can
start a fresh client session and ask it to use Irudd Workshop. Afterwards ask
what the big buttons did, where they would change wing membrane colour and what
their first impression of the look was.
