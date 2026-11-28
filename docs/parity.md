# Desktop workshop feature parity

This is the coverage map for the React workshop. The stages and breadcrumbs in
the table start from the loaded character unless the home is on the Start
launchpad. Fixtures are public examples. The [design specification](design/workshop-ui.md#6-where-everything-went)
also maps the desktop's common surfaces, including history, pairing, policy and
the GLB Library.

The shared-session checks use `state.stamp` and `state.parts` from
`session_read`, the advertised positional Viewport actions and labelled
results from `session_act`. The MCP clients gate covers document summaries,
full reads, part-scoped reads and rejection of an unavailable part ID.

The **Packaged suite** column names the suite with the closest matching desktop
exercise. **Gap** identifies an absent or partial exercise. Coverage requires a
passing run against the package under review.

| # | Feature | Home | Packaged suite |
| --- | --- | --- | --- |
| 1 | Resize, move or turn a part and apply the change | Tool rail Move/Rotate/Scale; exact values in Inspector › Part › Transform | `qa` |
| 2 | Switch between Face, Build, Cloth and Spine modes and edit spine points | Inspector › Part › Shape segmented control; points drag in the viewport | `qa:character` |
| 3 | Make a small reroll or reset the shape | Selection chip › Nudge; Inspector › Part › Nudge (Apply / Reset) | `qa` |
| 4 | Adjust an adult body measurement by region | Draft › Inspector › Body › Anatomy (region, measurement, reroll region) | `qa:adult` |
| 5 | Reroll the body, face, limbs or portrait | SHUFFLE split button scope menu (action deck) | `qa:adult` |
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
| 21 | Edit a creature's body plan with drag handles placed on the browser's spine frame and limb sockets | The Viewport shows handles on the spine frame and limb sockets by default in Draft. H toggles them in any editing stage. See 21a and Inspector › Body plan | `qa:character` |
| 22 | Shuffle a chosen part of a creature's plan, rebuilt with the browser's relief, ridges, joint blending, hands, feet and claws | SHUFFLE scope menu; selection chip › Shuffle region | `qa:character` |
| 23 | Choose a creature's coat and markings, including shell whorls, nostril and ear cartilage, contour feathers and dress livery | Refine › Surface › Coat; GENERATE COAT action (see 23a) | `qa:character` |
| 24 | Match a face to portrait landmarks | Portrait workbench › Landmarks | `qa:portraits` |
| 25 | Attach rigid accessories | Inspector › Part › Accessories (pivot, clearance) | `qa:character` |
| 26 | Shape a face from a side portrait | Portrait workbench › Profile trace | `qa:portraits` |
| 27 | Adjust a portrait's depth | Portrait workbench › Depth map and strength | `qa:portraits` |
| 28 | Fit movable eyes | Refine › Face › Eyes | `qa:character` |
| 29 | Style hair with the groom tools | Refine › Hair › Groom | `qa:character` |
| 30 | Grow strands along guide curves | Refine › Hair › Strands (on a selected sweep) | `qa:character` |
| 31 | Join organic surfaces | Refine › Surface › Shared skin | `qa:character` |
| 32 | Paint markings on a surface | Refine › Surface › Markings | `qa:character` |
| 33 | Add, duplicate, mirror or remove parts | Selection chip; outliner context menu; Part › Build parts | `qa` |
| 34 | Reshape a part with a control cage | Tool rail › Cage (K); face operations in the chip | `qa:character` |
| 35 | Bend an elbow, recut sleeves or set a carry pose | Test › Pose › Arms | `qa:character` |
| 36 | Adjust a hand's finger count, curl and spread | Inspector › Part › Hand (appears when a hand is selected) | `qa:character` |
| 37 | Seat a surface on its parent or release it | Selection chip › Seat / Release | `qa:character` |
| 38 | Grow a field of plates | Inspector › Part › Spine plates › Plate field (drill-in) (see 38a–38b) | `qa:character` |
| 39 | Repeat plates along a spine | Inspector › Part › Spine plates › Repeat plates (see 39a) | `qa:character` |
| 40 | Set a part's clothing region, movement role, finish and colour | Refine › Surface › Material and role | `qa:character` |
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
| 59 | Inspect a game export | Export bay (renders + metrics); Proposal export review for a pending draft (see 59a) | `qa:review`, `qa:player` |
| 60 | Generate a starting form by archetype, colouring and family, dealt from the browser's family deck and biomes | Start launchpad cards; the creature drawer adds Biome (see 60a) | `qa:character` |
| 61 | Trace artwork manually to build a character | Launchpad › Trace from artwork → Trace workbench (see 61a–61f) | `qa:portraits` |
| 62 | Reuse a turnaround on other regions | Trace workbench / Refs › Trace › Reuse turnaround (see 62a) | `qa:portraits` |
| 63 | Save and open form files and choose export options | Character switcher › Save/Open; Export inspector | `qa:character`, `qa:player` |
| 64 | Graft a part from a saved form | Part › Build parts › Graft drill-in; outliner context menu (see 64a–64b) | `qa:character` |
| 65 | Save and revisit variations and alternates | Character switcher › Variations and alternates; draft bar ⋯ Keep (see 65a) | `qa:art` |
| 66 | Open reference studies | Start launchpad › Starters and studies (see 66a–66b) | `qa:portraits` |
| 6a | Load a mesh or installed example, set units and orientation, compare side by side, with a wipe, an overlay or a deviation map | Fitting room › Alignment and comparison view | `qa:reference-parity` |
| 6b | Fit measurements and local contours for the whole body or a region; set stature and rest the arms at the reference angle; undo a step or start over | Fitting room › Fit shape; Apply to character records one History edit | `qa:reference-parity` |
| 6c | On an isolated head, mark eyes and chin, hide parts that are not skin, fit skin or features, match proportions or one feature | Fitting room › Head measurements | `qa:reference-parity` |
| 7a | Sculpt skin across connected adult regions, with reach, mirroring, screen-plane or normal drags | Tool rail › Pull › Sculpt skin (Shift+P); Tool section | `qa:character` · Gap |
| 7b | Soften earlier skin corrections; remove all surface corrections | Tool section › Soften corrections; Part › Skin corrections › Remove surface corrections (danger outline, undoable) | Gap |
| 8a | Choose the appendage kind, radius and colour, and mirror its twin | Tool section while Draw is active | `qa:character` |
| 8b | Place a branch between picked anchors, as a copy or a move, with size, turn axis, angle, seating depth and matched height | Tool rail › Place (A); options in the Tool section; the viewport shows the source anchor in cyan until the second click | Gap |
| 14a | Wider individual styling: haircut, beard, jewellery, and separate main and secondary cloth designs | Refine › Wear › Styling; Refine › Hair | `qa:character` |
| 14b | Character artwork: the original figure and its compatible garments; a studio head that supplies the hair or leaves it editable | Wear › Character artwork; Face › Face family › studio head options | `qa:reference-parity` |
| 15a | Transfer a head from a mesh family's neutral and member as measurements, a fine layer, or both; remove the fine layer | Fitting room › Head from a mesh family, reached from Face › Face family | `qa:reference-parity` |
| 17a | Start tailoring from the current clothing colour or one of four armour sets; order up to twelve pieces, such as boots before trousers | Wear › Tailored pieces drill-in: armour set Select, reorderable piece list | `qa:character` |
| 17b | Cuirass device, heavier plates on one shoulder, mantle shoulder and clasp, knee-length layered skirt cuts | Tailored layer drill-in | Gap |
| 20a | Creature wings with plan membrane, ribs and colours; adult wings follow both shoulder blades | Body plan › Wings; Wear › Adult wings | `qa:character` |
| 21a | Handles on the spine frame and limb sockets: diamonds for girth, rounds to slide a limb group, a live preview while held, Escape cancels, arrow keys nudge | Viewport handles and edge-on hint. H toggles visibility while the Viewport has focus | `qa:character` · Gap |
| 23a | Coat patterns from the plan builder: shell whorls, nostril and ear cartilage, contour feathers, dress livery | Refine › Surface › Coat | Gap |
| 38a | Plate field layout: rows, columns, face, colour, crest height, overlap, relief, start and end along the spine, wrap, tip direction; reroll layout or tips; update the field | Spine plates › Plate field drill-in | Gap |
| 38b | Reroll one plate's tip and pin it; unpin it | Selection chip on a plate › Reroll this tip; Spine plates › Individual tip | Gap |
| 39a | Refit a saved field to an altered carrier (also on a carrier point drag); repeat scutes at a width in centimetres; wear plates only with this outfit; armour colour | Spine plates › Refit to spine and Repeat plates | Gap |
| 48a | Guide wrist: drag a target the wrist reaches while the hand keeps its orientation, or choose a point on the model | Test › Pose › Guide (W); target handle in the viewport | Gap |
| 48b | Guide limb tip: drag the end of a leg or arm | Test › Pose › Guide (T); target handle in the viewport | Gap |
| 48c | Point elbow (existing bend, room for other arms, floor, left, right, back) and elbow turn in degrees | Pose › Guide › Point elbow Select and Elbow turn NumberInput | Gap |
| 48d | Pose together (left and right, or every limb of a kind), keep the other feet planted, undo one pose edit, relax a joint | Pose › Guide switches; Pose › Joint › Undo pose edit and Relax joint | Gap |
| 49a | Portrait camera angle, a head-and-shoulders view | View toolbar camera; key 5 | `qa:character`, `qa:agent-drafts` |
| 57a | Painted edit on a selected part: repaint its region, redesign the part, fit an open or closed garment over it | REQUEST ARTWORK kind menu; selection chip › Painted edit | `qa:art`, `qa:window-shell` · Gap |
| 57b | On a calibrated head: revise the portrait from its source art, fit a clean scalp under the hair | REQUEST ARTWORK kind menu (shown for a calibrated head) | Gap |
| 57c | Design a whole character; capture measured views; add an optional trace map; save an offline brief and import its artwork later | Brief composer in the chat drawer; Save brief and Import artwork in its ⋯ menu (files, yours only) | `qa:art` · Gap |
| 58a | Preview or restore an earlier proposal in the same refinement chain | Draft bar ⋯ › Earlier proposals (Show previous, Show latest, Restore this proposal) | Gap |
| 58b | Request a refinement with measured differences and paired views; export or import a refinement file | Draft bar › Adjust; ⋯ › Export refinement, Import refinement (files, yours only) | `qa:art`, `qa:window-shell` · Gap |
| 59a | Compare a proposal's game export with the earlier export at rest and in motion; garment coverage by view | Proposal export review view | `qa:art` · Gap |
| 60a | Creatures dealt from the plan builder's family deck and biomes, so a seed gives the same creature everywhere | Launchpad creature drawer › Family and Biome; seed field | `qa:character` |
| 61a | Trace on a registered or imported four-view sheet, with a dashed height guide and a subject height | Trace workbench › Sheet and outlines (Undo point, Clear outlines) | `qa:portraits` |
| 61b | Curved centreline from matched points; use the whole silhouette when outlines are empty | Trace workbench › Region shape (Rounded loft, Solid hull, Thin membrane, Curved centreline) | Gap |
| 61c | Trace another region and attach it to the selected region | Refs › Trace › Trace another region → Trace workbench | `qa:portraits` |
| 61d | On a traced head, mark five facial landmarks or match a feature in both views for a depth point | Trace workbench › Head (Mark facial landmarks, Match front and profile) | `qa:art` |
| 61e | Fit a whole biped; build, import or save a part map | Trace workbench › Part map | `qa:art` · Gap |
| 61f | Ask the paired agent to fit separate parts, with optional steering | Trace workbench › Fit with agent; the reply fills the part map as an amber draft | `qa:art` · Gap |
| 62a | Reuse a turnaround with chosen regions, sheet, matching edges and direction | Reuse turnaround drill-in in the Trace workbench and Refs › Trace | `qa:portraits` · Gap |
| 64a | Graft from a project character, a shelf component or a saved character file | Graft drill-in › Source Combobox (Project characters, Shelf components, From a file) | Gap |
| 64b | Attach the donor branch, replace the part or its whole branch, wear it in the current outfit, recut its garment pattern | Graft drill-in › Mode segmented control and Wear switch | Gap |
| 65a | Compare a saved alternate with the open character, or remove it | Character switcher › Variations and alternates › Compare, Remove (Alert Dialog) | `qa:portraits` |
| 66a | Study catalogue: body scan studies, the measured torso, editable body fits, the head scan study, and example forms; each opens with its display mode and camera | Launchpad › Starters and studies, grouped as Studies and Example forms | `qa:portraits` · Gap |
| 66b | View the original scan; compare the measured torso with a rigged reference; open a study or its fitting comparison from the command line | Study card ⋯ menu; the comparison opens in its own window; a command-line study opens on the launchpad, and a 3D comparison opens the Fitting room | Gap |

## Remaining parity gaps

- **7a**. qa:character covers viewport sculpting. Connected skin normal mode and mirror need a packaged case.
- **7b**. Soften and remove connected skin corrections.
- **8b**. Copy and move between picked anchors with seating and turn options.
- **17b**. Asymmetric armour, embossed devices and specialised cuts have historical browser coverage. Verify the advertised desktop options individually.
- **21a**. `qa:character` exercises a spine-handle drag. Verify Escape, arrow nudges and a limb-socket drag in a dedicated case.
- **23a**. qa:character generates coats. Verify all named plan patterns individually.
- **38a**. qa:character grows a field. Verify all inputs and layout and tip rerolls.
- **38b**. Single-tip reroll, pin and unpin.
- **39a**. qa:character repeats plates. Verify automatic refit after a carrier drag and outfit-only armour.
- **48a**. qa:character poses joints. Verify both wrist target placement routes and hand orientation.
- **48b**. Verify a limb-tip drag in the packaged player.
- **48c**. Verify each elbow direction and rotation limit.
- **48d**. Verify group posing, foot planting, undo and relax together.
- **57a**. The packaged suites exercise repaint and open the garment options. Verify completed redesigned parts and both garment coverage modes.
- **57b**. Calibrated portrait and scalp replacement.
- **57c**. Verify the whole-character brief and offline save-and-import round trip.
- **58a**. Verify preview and restore through a multi-version proposal chain.
- **58b**. Verify the measured views and refinement-file round trip.
- **59a**. qa:art compares a proposal. Verify game review frames and garment coverage before and after.
- **61b**. Verify path tracing with matched points and empty-silhouette tracing.
- **61e**. The art gate builds an agent part map. Verify the whole-biped workflow and local map-file round trip in the Trace workbench.
- **61f**. qa:art submits an agent trace map. Verify the Trace workbench request and import path.
- **62a**. `qa:portraits` repaints selected regions. The design lists matching edges and direction for reuse. Both packages expose them when tracing a membrane.
- **64a**. qa:character grafts from a project character. Verify shelf and saved-file donors.
- **64b**. Verify all graft modes, including wear and recut.
- **66a**. qa:portraits opens a bundled study. Verify the whole catalogue including optional scans.
- **66b**. Original scan, rigged torso, and command-line 3D comparison require local assets.

The retired browser comparisons remain available as historical checklists for
[shape](shape-parity-checklist.md), [fields](field-parity-checklist.md),
[style](style-parity-checklist.md), [motion](motion-parity-checklist.md),
[proposals](proposal-parity-checklist.md) and [tracing](trace-parity-checklist.md).
The maintained [Fitting room comparison](reference-parity-checklist.md)
runs against the packaged app and uses bundled fixtures when optional meshes
are absent.

## Run the gates locally

Package the desktop into an OS temporary directory with
`pnpm --filter @irudd/desktop package --out <directory>`. In the commands below,
use `pnpm --filter @irudd/desktop` before the script name. Use a visible
workshop window, a usable hardware GPU and an isolated state directory for
measurements. Each QA runner launches its own project and state.

| Script | Arguments | When to run |
| --- | --- | --- |
| `qa`, `qa:character`, `qa:adult`, `qa:portraits`, `qa:reference-parity` | `--executable <exe>` | Editing, document, styling, portrait or reference workbench changes |
| `qa:art`, `qa:review` | `--packaged <bundle-directory>` | Briefs, proposal handling or offscreen inspection changes |
| `qa:player` | `--packaged <exe>` | GLB player, project export or Library changes |
| `qa:window-shell`, `qa:viewport`, `qa:agent-drafts` | `<exe> <temporary-output>` | Shell, capture, live session or draft review changes |
| `qa:design-system` | Build desktop first. Set `IRUDD_QA_VISIBLE=1`. | Tokens, keyboard behavior, fonts, reduced motion or CSP changes |

## Control counts and contrast

Counts at 1440 × 900 use the same query in both packages. The query counts
enabled buttons, inputs, selects, sliders and tabs with visible, hit-testable
centers. Custom buttons, sliders and select triggers count by ARIA role. Each fixture
has a part selected. Main at `14397b2` uses a single editor view, so its count
applies across the five stage comparisons.

| View | Feline Worker | Adult, seed 4242 | Creature, seed 4242 |
| --- | ---: | ---: | ---: |
| Start | 38 → 20 | 32 → 20 | 37 → 20 |
| Draft | 38 → 21 | 32 → 24 | 37 → 36 |
| Refine | 38 → 35 | 32 → 35 | 37 → 36 |
| Test | 38 → 22 | 32 → 22 | 37 → 22 |
| Export | 38 → 22 | 32 → 22 | 37 → 22 |

The caps are 19, 16 and 18. Every stage exceeds the cap on all three fixtures.
Start groups examples and studies. Draft folds Anatomy and Body plan. Test
puts clip and playback settings in Motion. Export groups the settings under
Game export. The design keeps the Draft handles visible and the Refine
outliner pinned alongside the inspector lenses and contextual part controls.

A broader count that also includes tree labels, links and native disclosure
triggers gives main totals of 46, 44 and 46. With that query, Start totals 20
for all fixtures, Draft 22, 24 and 37, Refine 41, 39 and 51, and Test and
Export 22 for all fixtures.

On the RTX 5070 Ti at device scale 1, axe reported zero contrast violations
across the stages, chat, command palette and the live draft. Axe flagged
composited backgrounds for manual review. Pixel samples of the character
actions control matched the edge and focus tokens at 3.74:1 and 11.97:1.
The three fixtures had zero animations after each reduced-motion stage switch,
zero external renderer requests and zero CSP violations in the audit.

To reproduce the README frame, run `qa:agent-drafts <exe> <temporary-output> highlight`.
It captures the fixed bundled Feline Worker scene at revision 1, in Studio colour
at Three-quarter and 1440 × 900, with the ear draft open. The example supplies its
own fixed geometry and artwork.

Before integration, run `pnpm check`, `pnpm check:comments` and `pnpm test:port`
at the root. Also run desktop `typecheck`, `test` and `test:ui`, the workshop,
MCP and CLI package tests, and the MCP gates `gate:clients`, `gate:steering`,
`gate:session`, `gate:native`, `gate:auto` and `gate:art`. Native exercises
use signed-in Claude Code and Codex clients.

The merged MCP check verifies `read_document` with `partId`, including alongside
`detail: "full"`. On the seed-4242 adult, a full document with 52 parts was
62,597 characters. A scoped read returned the same part and document stamp
in 971 characters.

## Local timing samples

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
| `qa:design-system` | 1.86 (0) | 2.83 (0) | 2.32 (0) |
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

## Human checks

### Together

On the person's machine, open a fresh starter and connect Claude Code or Codex.
Have the agent read the window and wait for a message. Start a 15-minute timer.
Keep the person in the workshop. Ask them to select a part, request a change in
chat, watch the agent point or turn the camera, interrupt the camera, review
the draft with **B**, and accept or request an adjustment. Have the agent wait
again after responding. The observer counts terminal switches and records any
moment the person cannot explain the agent's state or action. At the end ask
“How often did you need the terminal?”, “When did you lose track of what the
agent was doing?” and “How did this compare with your usual workflow?”

### First run

Launch a packaged app with fresh app state for someone who has never used the
workshop. Give only this task sentence. “Make a winged creature, give it longer
wings, watch it fly and export a GLB.” Watch quietly and record any hesitation
or point where progress stops. Afterwards ask “What did the big buttons do?”,
“Where would you change the wing membrane colour?” and “What was your first
impression of the look?” The observer records whether the GLB exists and the
person's responses.
