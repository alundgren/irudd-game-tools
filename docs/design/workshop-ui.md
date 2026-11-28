# Irudd Workshop desktop: information architecture

This is a concept spec for the React 19 + ui-sdk rebuild of the desktop window, not final pixels. The companion page `concept.html` shows the visual language and full-window mockups of every stage. This spec defines the end state, delivered in one pull request, with no transitional layouts. It was first written against commit 4660b25 and updated for the desktop parity work merged at 97eadd6 (phases 9-1 to 9-7).

## The idea in three sentences

The viewport is the hero, and everything else is arranged by how big a decision it is. Workflow moves such as "New creature", "Shuffle body", "Play motion" and "Export GLB" are few, large and live in one place. Edits follow your selection, and fine detail waits behind a drill-in or the command palette. Five stages change the emphasis without hiding tools. The agent works in the same space you do, and its colour shows what it is allowed to do: magenta when it looks and points, amber when it drafts, and never anything marked yours only.

## 1. Window anatomy

| Region | Size | Always visible | Contents |
| --- | --- | --- | --- |
| Top bar | 56 px tall | yes | Brand menu, character title, stage rail, Undo and Redo |
| Tool rail | 56 px wide | yes | Select, Move, Rotate, Scale; Pull, Draw, Place, Mark, Cage; outliner toggle; settings |
| Viewport | rest | yes | The character, view toolbar (shading, camera, focus, scale), breadcrumb, selection chip, action deck or transport bar or draft bar, pins, agent pointer |
| Inspector | 448 px in Draft and Refine, 320 px in Test and Export, resizable 320–480, collapsible with I | yes, except on the Start launchpad | Header for the selection or character, stage tabs, sections |
| Console | 60 px tall under the viewport | yes | Timeline with Edits and Agent lanes, and the agent prompt, which opens into the chat drawer |

The outliner is a drawer on the tool rail. In Refine it opens when no part is selected. Press O to open it with a selection. The drawer grows with its rows and scrolls when it reaches the bottom of the viewport. The inspector docks beside the viewport at compact widths. The outliner can stay open over the viewport. The chat drawer opens up from the prompt over the right of the viewport and closes with Escape.

While a sculpt tool (Pull, Draw, Place, Mark or Cage) is active, the inspector pins a **Tool** section above the stage tabs with that tool's options, such as reach, mirroring, drag direction, appendage kind or branch placement. It closes when you return to Select. Tool options never sit in the viewport, so the character stays clear while you sculpt.

## 2. Stage model

### The five stages

| # | Stage | Question it answers | Default view | Action deck (tier 1) |
| --- | --- | --- | --- | --- |
| 1 | Start | What am I making? | Launchpad replaces the viewport | New creature · New human · Figure or hybrid → Create |
| 2 | Draft | Is the big shape right? | Clay, contextual body-plan handles, world-scale ruler | Shuffle body (split: scope) · Draw variation · Limbs (split: kind) |
| 3 | Refine | Are the parts, surface and clothes right? | Studio colour, selection chip, outliner when unselected | Generate coat (creature) or Try new look (human) · Request artwork |
| 4 | Test | Does it move and read? | Studio colour, joints, motion trails, silhouette turnaround | Transport bar: Play, clip, scrub, loop, speed, Player |
| 5 | Export | Is it ready to ship? | Export bay: turntable, inspection renders, budget meters | Export GLB with preset · Save character |

### Stages set emphasis. They are not modes.

The line under the stage rail describes the current stage. Refine with no selection prompts you to choose a part in the viewport or outliner. A stage decides four things: which moves the action deck shows, which inspector tabs and sections open first, which viewport overlays are on by default (handles, joints, trails, ruler), and when the outliner opens. The selection chip and command palette link to the relevant inspector tab when an edit belongs to another stage.

Why emphasis rather than modes:

- **Character work loops.** People jump from a surface pass back to a body shuffle and then to a quick walk test. Modes would make each jump a context switch and bring back the "where did it go?" problem the redesign is meant to solve.
- **Selection is the stronger signal.** Selecting a generated creature region in Draft or a part in Refine opens the Part tab.
- **The agent needs one shared vocabulary.** The agent addresses parts, tools and commands that always exist. It never has to switch your mode to do something.
- **Hierarchy comes from tiers, not hiding.** Clutter is solved by tier 3 disclosure, not by taking tools away.

Two exceptions behave like modes, because the screen itself changes:

- **Start** replaces the viewport with the launchpad until a character exists or is opened. With a character open, Start is still a launchpad, but Escape or any other stage returns you to the character.
- **Export** turns the viewport into the export bay. Its turntable is still a live view, and the view toolbar still works.

Export keeps the character in view after writing a GLB. Its result card shows
the file name, path and size in the Export inspector. **Show in folder** reveals
it on disk. **Check file** opens a player panel in the viewport area and loads
the saved file. The stage rail, action deck and inspector remain available.
Choose another item under **Exported files** or use **Open GLB…** for a file from
elsewhere. **Check the current character** previews the Game preset before you
write a file. The player title names the loaded file. **Close Check file** or
Escape returns focus to the export deck. Dismiss the result card with **×**.

Start groups form creation, file opening, recent characters and projects,
and saved variations. Use the native **File** menu to open or save a character
or create or open a project folder. When you leave an untitled project with
unsaved changes, the workshop asks whether to save, discard or keep editing.
The save action is focused when the dialog opens. The title shows **Unsaved**
until a changed untitled character has been saved to a file.

**Proposal export review** is also a view. Open it from the draft bar's ⋯ menu while a draft is pending. It shows the export bay's renders and metrics for the drafted character, with a segmented control for **This proposal** and **Earlier export**, another for **At rest** and **In motion**, and a **Garment coverage** accordion in the inspector. The draft bar stays at the bottom, so you can accept, adjust or discard from the review. Escape returns you to the stage you came from.

### Moving between stages

- Click the stage rail, or press Alt+1 to Alt+5. The rail is a single ui-sdk Tabs list with the stage panels rendered as view configurations.
- Creating or opening a character moves you from Start to Draft. Opening a character that has been exported moves you to Refine. No other action switches stage implicitly.
- Running a tier 1 move from the palette that belongs to another stage, such as Export GLB from Refine, runs it in place. The status line can show where the action lives.
- The current stage is remembered per character, and restored when the character is reopened.
- The agent can show where it is working with a magenta dot on the rail. It can suggest a stage in chat as a chip you can click. It cannot change your stage.

## 3. Tier rules

| Tier | Purpose | Where | Size and style | Control types (ui-sdk) | Limit |
| --- | --- | --- | --- | --- | --- |
| **1 · Moves** | Start or finish a piece of work: create, shuffle, draw a variation, add limbs, generate a coat, request artwork, play, export, save, accept a draft | The action deck centred at the bottom of the viewport; launchpad cards; the draft bar's Accept | 56 px (44 px compact), Bungee display type, skewed cel buttons with a 3 px ink outline and a hard shadow. One button per deck uses the muted green fill | Button, split button (Button + Menu), Toolbar for the deck | At most three per stage; one primary |
| **2 · Edits** | Change the current selection or stage subject | Inspector sections, selection chip, transport bar, view toolbar | 34 px controls (30 px in the HUD), Barlow 14 px, 2 px edge, small hard shadow on buttons | Button, Slider, NumberInput, Select, Combobox (family, clip), Segmented Control / Toggle Group, Switch, Checkbox, Color Picker, File Input, Listbox, Tabs | One open section per concern; up to about eight visible fields before a drill-in |
| **3 · Detail** | Rarely used or deep parameters | Collapsed Accordion sections, drill-in pages with a back crumb, selection chip ⋯ Menu, right-click Menu, dialogs for multi-step workbenches, the Command palette | 28 px rows or text buttons, muted until focused | Accordion, Collapsible, Menu, Popover, Dialog, Command, Tooltip, Tree (outliner) | Unlimited, but each has a route from the palette |

Rules:

1. **A control's tier follows the decision it represents, not how often it is used.** Undo is used constantly but is a tier 2 edit. Export is used rarely but is a tier 1 move.
2. **Display type is for moves and stage names only.** It never appears on a control smaller than 40 px or in body copy.
3. **A move that needs options keeps them beside it,** in a split-button menu or the launchpad drawer, not in a dialog.
4. **Destructive edits** (remove branch, discard draft, clear markings) use the danger outline style and can be undone. Removing a saved outfit or variation needs an Alert Dialog confirmation.
5. **Every tier 3 item has a drawer entry** that opens its related controls.

## 4. What is visible when

| Always visible | Contextual (appears with its trigger) | On demand (only when asked) |
| --- | --- | --- |
| Stage rail, character title, Everything, Undo and Redo | Selection chip: appears with any selection, positioned beside the part's screen bounds, and moves away from the agent's pins | Command palette (Ctrl+K) |
| Tool rail | Handles: body hover or open Body plan in Draft, or H; joints: enable Joints (J) in Test; trails: Test; wrist and limb-tip targets: Test, while Guide wrist or Guide limb tip is on | Outliner drawer outside Refine (O) |
| Viewport view toolbar: shading, camera (Front, Portrait, Side, Back, Three-quarter), focus, and scale in Draft | Draft bar and amber ghost: while a draft is pending. It replaces the action deck | Chat drawer (/ or a click on the prompt) |
| Action deck, or transport bar in Test | Pins and agent pointer: while the agent is pointing | Portrait workbench, Fitting room, Trace workbench (dialogs) |
| Inspector header and the stage tabs | Inspector sections that depend on the part kind (Hand, Plates, Spine plates, Cage, Garment) | Drill-ins: decks editor, garment cut, tailored layer, limb group, plate field, graft source |
| Console: timeline and prompt | Tool section at the top of the inspector: while a sculpt tool is active | Full history list, author filter, revision restore |
| | Camera handoff banner: while the agent holds the camera | Proposal export review and earlier proposals (draft bar ⋯) |
| | Body plan handle hint "Turn the view to see the body from its side": while handles face the camera edge-on | Comparison window for the measured torso and its rigged reference (a separate window) |
| | Toasts: export done, takeover, errors | Brand menu: updates, version, settings, access |

In Test the Joints (J) HUD control starts off. Turn it on to follow the rig and
preview joints by moving across the character or the joint list. Pick a joint to
show its name, pivot, affected surface and bone-sized rotation rings. The joint
chip opens the list by limb. ▲ and ▼ or `[` and `]` step to a parent or child,
and Shift with either bracket steps to a sibling. A hover preview leaves the
selected surface tint in place. Playback hides the posing overlays and pause brings back the previous
selection. The Camera menu and the HUD's `?` show how to orbit, pan and zoom.

In Refine, Add part previews the chosen shape on the selected surface. The contact
ring and tick show its origin and direction. Off the part, the preview snaps to
its nearest camera-facing surface. Click to attach or press Escape to cancel.
With the keyboard or an agent, Add part uses the selected surface point nearest
the view centre. With no part selected, the shape picker uses the character's main
part as the placement surface.

## 5. Inspector tabs by stage

Each inspector tab has a scope. Character tabs show the character name and **Whole character** even when a part is selected. The **Part** tab shows the part name under **Your selection**. The viewport chip and outliner continue showing the selection while the inspector is on a character tab.

Tabs display their sections immediately. Draft Body plan uses summary cards that expand in place. Tier 3 disclosures use noun titles with a chevron on the left. Expanded sections indent their controls inside a tinted panel with an accent rail. Actions use verb labels and button styling. Every capability is reachable from its tab or the palette. Draft and Refine start at 448 px, and the other stages start at 320 px. The inspector stays docked at 1024 px and keeps its width across tabs and disclosures. Drag the divider to adjust the stage width or double-click it to reset. The default camera fits the character when the viewport width changes.

| Stage | Tabs | Sections (closed ones in brackets) |
| --- | --- | --- |
| Draft (creature) | Body plan · Variation · Scale | Family, biome, colour range, spine sliders, limb groups (drill-in per group), drag handles (diamonds for girth, rounds for limb placement, arrow keys nudge the focused handle) · Shuffle scope and strength · [Head and tail] · [Wings: membrane, ribs, colours] · [Back growth and equipment] · [Variation decks] |
| Draft (selected creature part) | Part | Body, limb, wing, head, tail or back controls for the selected region. Wing shape starts with Wing length, rise and sweep. The scope line and viewport outline identify the wing group affected by an edit. |
| Draft (adult human) | Body plan · Variation · Scale | Anatomy: region, measurement, reroll region · archetype · [stature] |
| Draft | Variation | Range (Subtle, Exploratory, Radical), Draw direction, cue results with pins, decks (drill-in editor), direction code (copy, replay, clear), Ask agent for a variation brief, Keep current variation |
| Draft | Scale | World height, pin height for comparison, compare characters |
| Refine | Part | With no selection, “Click a part to shape it” and Add part, which opens the shape picker. For a selected part, Transform (exact move, turn, size, Apply) · Sculpt (Face, Build, Cloth, Spine) · Precise placement (small reroll, Reset, Apply) · Part construction (add, duplicate, mirror, remove, graft from a saved part) · Fitted details (hand, movable eyes, hair groom, guide strands, accessories, parent attachment) · Contextual plates and skin corrections · Wing shape and attachment for a selected creature wing |
| Refine | Surface | Material and roles and Surface markings under Your selection · Body markings · Shared skin · Coat (creature, with shell whorls, cartilage, contour feathers and dress livery) |
| Refine | Face | Face family or studio head · [Head from a mesh family: opens the Fitting room] · Appearance (skin, eyes, facial detail) · Face marks · Individual styling or cast look |
| Refine | Hair | Hairstyle or family hairstyle, fringe, brows, facial hair |
| Refine | Wear | Base outfit · Show base shape · Styling (main and secondary cloth design, jewellery, accessories) · [Character artwork: original figure and its compatible garments] · Tailored pieces (armour set or current clothing colour, up to 12 layers in wearing order, cuirass device, heavier shoulder, mantle shoulder and clasp) · Garments (cut cape, poncho, tabard, skirt; skirt trace) · Layers (visibility, overdye, order) · Saved outfits · Adult wings · Accessories (earrings, bags, fan, hats) |
| Refine | Refs | Pictures and their role (face, body silhouette, garment, colour and surface) · Fit to reference (Quick fit for an upright mesh; Open the Fitting room) · Portrait (opens the workbench) · Tracing (Trace another region, Reuse turnaround) · Start editable copy from plan |
| Test | Motion · Pose · Face · Review | Clip list, play state · Joint (rotate or move, Relax joint, Undo pose edit) · Guide (Guide wrist, Guide limb tip, Choose a point on the model, Point elbow, Elbow turn, Pose together, Keep the other feet planted) · Arms (bend elbow, carry pose, recut sleeves) · Posture · Named poses · gaze pad, expressions · review renders |
| Export | Export · Check file | Skeleton, motion and outfit scenes, the export result, exported files and the GLB player |
| Any (tool active) | Tool (pinned above the tabs) | Pull: one part or Sculpt skin, reach in centimetres, mirror, Screen plane or Normal, Soften corrections · Draw: horn, tail, fin or walking limb, radius, colour, mirror · Place: Copy or Move branch, size, turn axis, angle, seating depth, match destination height · Mark: location name · Cage: face operation |

## 6. Where everything went

Every panel and control group in today's `index.html` and its panel modules, and every row in `docs/parity.md`, has a home. The tables match the renderer and checklist at 97eadd6. Tier: T1 move, T2 edit, T3 detail.

### Today's panels and controls

| Today | New home | Comes forward in | Tier |
| --- | --- | --- | --- |
| Top bar: brand, Workshop/Library tabs | Top bar: brand menu (updates, settings) and the stage rail. Check file opens in Export (Ctrl+L) | Any stage | T1 |
| Top bar: project label, New untitled, Open project, New folder project | Native File menu; Start lists recent projects | Any stage | T3 |
| Top bar: document picker, New character from… | Start launchpad, recent characters and saved alternates | Start | T1 |
| Top bar: Save character…, Open character… | Native File menu (Ctrl+S, Ctrl+O) | Export | T2 |
| Viewport quick start: New random human / creature | Start launchpad hero cards; agent prompt on the launchpad | Start | T1 |
| Dialogs: New random creature / human | Launchpad card drawer: family, archetype, form, colour range, seed | Start | T2 |
| Viewport toolbar: Select, Move, Rotate, Scale | Tool rail (Q, G, R, S) | Any stage | T2 |
| Viewport toolbar: Undo, Redo | Top bar right (Ctrl+Z, Ctrl+Shift+Z). Yours only | Any stage | T2 |
| Viewport toolbar: export preset, All outfits, Export GLB | Export bay: preset segmented control beside the EXPORT GLB action | Export | T1 |
| Outliner | Outliner drawer on the tool rail (O); opens by default in Refine without a selection | Refine | T3 |
| Properties (name, parent, colour, agent policy, small reroll) | Inspector › Part header and Precise placement; agent policy moves to the presence menu (yours only) | Refine | T2 |
| Reference studies (studies, example forms, original scan link, rigged torso comparison) | Start launchpad › Starters and studies; each study card's ⋯ menu has View the original scan and Compare with a rigged reference | Start | T2 |
| Portraits and references | Inspector › Refs lens › Portrait and Fit to reference; marking opens the Portrait workbench dialog | Refine | T3 |
| Portraits and references › Fit 3D reference (the fitting room: reference-room, reference-viewport, reference-template) | **Fitting room** dialog, opened from Refs › Fit to reference and Face › Head from a mesh family | Refine | T3 |
| Game export | Export bay (renders, metrics, include skeleton and motion) | Export | T1 |
| Proposals › Inspect proposal game export (export-review) | Proposal export review view, from the draft bar ⋯ menu | Any stage | T3 |
| Shape tools | Tool rail sculpt modes (Pull, Draw, Place, Mark, Cage) with their options in the inspector's Tool section + Inspector › Part › Sculpt and Plates | Refine | T2 |
| Shape tools › Spine plates (spine-plates) | Inspector › Part › Spine plates, shown on a carrier sweep or one of its plates; a plate's tip reroll and pin also on the selection chip | Refine | T2 |
| Shape tools › Graft a saved part (graft shelf of thirteen donor components) | Part › Part construction › Graft drill-in; source Combobox grouped as Project characters, Shelf components and From a file | Refine | T3 |
| Parts and surface details | Inspector › Part lens and Surface lens; quick actions on the selection chip | Refine | T2 |
| Variation | Draft › Inspector › Variation section; DRAW VARIATION in the action deck | Draft | T1 |
| Motion and poses | Test stage: transport bar + Inspector › Motion, Pose, Face | Test | T1 |
| Creature workshop | Draft › Inspector › Body plan (spine, limbs, head and tail, back, equipment); coat moves to Refine › Surface | Draft | T2 |
| Adult human (Anatomy, Appearance, Outfit and hairstyle) | Draft › Body (anatomy); Refine › Face, Hair, Wear lenses; TRY NEW LOOK action | Draft | T2 |
| Wardrobe (outfits, tailored pieces, cut and layer, saved outfits) | Refine › Wear lens with drill-in pages | Refine | T2 |
| Trace a new character dialog (sheet-tools, trace-guides, trace-agent) | Trace workbench dialog: outlines with the height guide, region shapes, head landmarks, part map, Fit with agent | Start | T3 |
| Display (shading, focus, camera angles including Portrait) | Viewport HUD, always on (V, F, 1-5) | Any stage | T2 |
| Proposals | Draft bar in the viewport + amber marks on the timeline; earlier proposals and refinement files in its ⋯ menu | Any stage | T1 |
| Variation › alternate shelf (alternate-shelf) | Start › Variations and alternates, with Compare and Remove on each saved alternate | Any stage | T2 |
| History | Timeline strip (Edits lane) with author filter; full list on demand | Any stage | T2 |
| Agents (pairing) | Presence chip menu › Pair an agent (yours only) | Any stage | T3 |
| Steer | Console prompt and the Co-pilot chat drawer | Any stage | T2 |
| Artwork | REQUEST ARTWORK action → brief composer in the chat drawer; replies arrive as drafts | Refine | T1 |
| Library tab and GLB player | Check file in Export (Ctrl+L); Test › Player | Export | T2 |
| Player panel: controls, Save inspection sheet | Check file player controls | Export | T3 |
| Status bar (status, updates, revision, access) | Toasts for events; revision on the timeline; access and updates in the brand menu | Any stage | T3 |

### Parity checklist, 1–66

| # | Feature | New home | Comes forward in |
| --- | --- | --- | --- |
| 1 | Resize, move or turn a part and apply | Tool rail Move/Rotate/Scale; exact values in Inspector › Part › Transform | Refine |
| 2 | Face, Build, Cloth and Spine shape modes; spine points | Inspector › Part › Sculpt segmented control; points drag in the viewport | Refine |
| 3 | Small reroll or reset the shape | Selection chip › Nudge; Inspector › Part › Precise placement (Apply / Reset) | Refine |
| 4 | Adult body measurement by region | Draft › Inspector › Body plan › Anatomy (region, measurement, reroll region) | Draft |
| 5 | Reroll body, face, limbs or portrait | Creature deck › Shuffle body › Scope; Adult › Body plan › Anatomy › Reroll region; Portrait › Variations | Draft |
| 6 | Fit a character to a 3D reference | Refine › Refs › Fit to reference: Quick fit, or the Fitting room dialog (see 6a–6c) | Refine |
| 7 | Sculpt by pulling the surface | Tool rail › Pull (P); Sculpt skin (Shift+P) for connected adult regions (see 7a–7b) | Refine |
| 8 | Draw an appendage or place a branch | Tool rail › Draw (D) and Place (A), options in the Tool section (see 8a–8b) | Refine |
| 9 | Protect parts during AI edits | Selection chip › Keep shape lock; lock column in the outliner | Any stage |
| 10 | Frame the selection or whole character | Viewport HUD › Focus view (F), Escape clears | Any stage |
| 11 | Outfit versus base shape | Refine › Wear header toggle; Shift+B | Refine |
| 12 | Try a new outfit and hairstyle; preference | TRY NEW LOOK action (human) with lean menu | Refine |
| 13 | Skin tone, eye colour, facial detail | Refine › Face › Appearance | Refine |
| 14 | Hair, brows, makeup, ink, eyewear, clothing, cast looks | Refine › Hair and Wear › Styling (Individual styling or cast look); Wear › Character artwork (see 14a–14b) | Refine |
| 15 | Face family or studio head | Refine › Face › Face family; Head from a mesh family opens the Fitting room (see 15a) | Refine |
| 16 | Adult posture | Test › Inspector › Pose › Posture | Test |
| 17 | Tailor clothing layers | Refine › Wear › Tailored pieces (drill-in), starting from an armour set or the clothing colour (see 17a–17b) | Refine |
| 18 | Freckles, scars, moles | Refine › Face › Face marks | Refine |
| 19 | Portrait on an adult's own head | Refine › Refs › Portrait → Portrait workbench | Refine |
| 20 | Mount wings on an adult; plan wings on a creature | + LIMBS action menu › Adult wings or Wings; creature wing membrane, ribs and colours in Body plan › Wings (see 20a) | Draft |
| 21 | Body plan drag handles | In Draft, hover the body or open Body plan to show handles on the spine frame and limb sockets. H toggles them in any editing stage. See 21a and Inspector › Body plan | Draft |
| 22 | Shuffle a chosen part of a creature, rebuilt by the plan builder | SHUFFLE scope menu; selection chip › Shuffle region | Draft |
| 23 | Creature coat and markings | Refine › Surface › Coat; GENERATE COAT action (see 23a) | Refine |
| 24 | Match a face to portrait landmarks | Portrait workbench › Landmarks | Refine |
| 25 | Attach rigid accessories | Inspector › Part › Accessories (pivot, clearance) | Refine |
| 26 | Shape a face from a side portrait | Portrait workbench › Profile trace | Refine |
| 27 | Portrait depth | Portrait workbench › Depth map and strength | Refine |
| 28 | Fit movable eyes | Refine › Part › Fitted details › Movable eyes | Refine |
| 29 | Groom tools | Refine › Part › Fitted details › Hair groom | Refine |
| 30 | Grow strands along guides | Refine › Part › Fitted details › Guide strands (on a selected sweep) | Refine |
| 31 | Join organic surfaces | Refine › Surface › Shared skin | Refine |
| 32 | Paint markings | Refine › Surface › Surface markings | Refine |
| 33 | Add, duplicate, mirror, remove parts | Selection chip; outliner context menu; Part › Part construction | Refine |
| 34 | Control cage | Tool rail › Cage (K); face operations in the chip | Refine |
| 35 | Elbow bend, sleeve recut, carry pose | Test › Pose › Arms | Test |
| 36 | Finger count, curl, spread | Inspector › Part › Hand (appears when a hand is selected) | Refine |
| 37 | Seat a surface on its parent or release it | Selection chip › Seat / Release | Refine |
| 38 | Grow a field of plates | Inspector › Part › Spine plates › Plate field (drill-in) (see 38a–38b) | Refine |
| 39 | Repeat plates along a spine | Inspector › Part › Spine plates › Repeat plates (see 39a) | Refine |
| 40 | Clothing region, movement role, finish, colour | Refine › Surface › Material and roles | Refine |
| 41 | Choose an outfit | Refine › Wear › Outfit | Refine |
| 42 | Cut a cape, poncho, tabard or skirt | Selection chip › Cut garment here; Wear › Garments | Refine |
| 43 | Show, hide, overdye, reorder layers | Refine › Wear › Layers (reorderable list) | Refine |
| 44 | Adjust a garment's cut | Wear › Layers › layer drill-in | Refine |
| 45 | Save, wear, update an outfit | Refine › Wear › Saved outfits | Refine |
| 46 | Clip, scrub, play, inspect joints | Test transport bar (Space) + Inspector › Motion | Test |
| 47 | Gaze and expression | Test › Inspector › Face (gaze pad, expression sliders) | Test |
| 48 | Pose individual joints | Test › Pose › Joint with joint gizmos (J) and exact values; Pose › Guide for wrist and limb-tip targets (see 48a–48d) | Test |
| 49 | Shading and camera angle | Viewport HUD (V, 1-5, see 49a) | Any stage |
| 50 | World scale and size comparison | Viewport HUD › Scale chip popover | Draft |
| 51 | Brief for an AI variation | Console prompt / chat drawer; Variation › Ask agent | Draft |
| 52 | Variation range, cues, pins | Draft › Inspector › Variation | Draft |
| 53 | Decks of your own random choices | Variation › Decks (drill-in editor) | Draft |
| 54 | Replay a direction code | Variation › Direction code; palette › Replay direction | Draft |
| 55 | Mark a location on the model | Tool rail › Mark (M) | Refine |
| 56 | Visual references | Refine › Refs › Pictures (drop zone, role) | Refine |
| 57 | Request and apply painted edits | REQUEST ARTWORK split button (kind menu) → brief in chat; selection chip › Painted edit; reply arrives in the draft bar (see 57a–57c) | Refine |
| 58 | Refine, compare or keep a proposal alternate | Draft bar › Adjust, Compare (hold B), ⋯ Keep as alternate, Earlier proposals, Export or Import refinement (see 58a–58b) | Any stage |
| 59 | Inspect a game export | Export bay (renders + metrics); Proposal export review for a pending draft (see 59a) | Export |
| 60 | Starting form by archetype, colouring, family | Start launchpad cards; the creature drawer adds Biome (see 60a) | Start |
| 61 | Trace artwork to build a character | Launchpad › Trace from artwork → Trace workbench (see 61a–61f) | Start |
| 62 | Reuse a turnaround on other regions | Trace workbench / Refs › Tracing › Reuse turnaround (see 62a) | Refine |
| 63 | Save and open form files; export options | Native File menu; Export settings | Export |
| 64 | Graft a part from a saved form | Part › Part construction › Graft drill-in; outliner context menu (see 64a–64b) | Refine |
| 65 | Save and revisit variations and alternates | Start › Variations and alternates; draft bar ⋯ Keep (see 65a) | Any stage |
| 66 | Open reference studies | Start launchpad › Starters and studies (see 66a–66b) | Start |

### Features added within checklist rows, 6a–66b

Phases 9-1 to 9-7 finished 24 rows of the checklist without adding new rows. The capabilities they brought in are numbered after their row with a letter, so each can be tracked, tested and found in the palette. Rows 16, 22, 46 and 47 changed in quality or phase but gained no new controls; 47's brow expression is now labelled Raise brows.

| # | Feature | New home | Comes forward in | Tier |
| --- | --- | --- | --- | --- |
| 6a | Load a mesh or installed example, set units and orientation, compare side by side, with a wipe, an overlay or a deviation map | Fitting room › Alignment and comparison view | Refine | T3 |
| 6b | Fit measurements and local contours for the whole body or a region; set stature and rest the arms at the reference angle; undo a step or start over | Fitting room › Fit shape; Apply to character records one History edit | Refine | T3 |
| 6c | On an isolated head, mark eyes and chin, hide parts that are not skin, fit skin or features, match proportions or one feature | Fitting room › Head measurements | Refine | T3 |
| 7a | Sculpt skin across connected adult regions, with reach, mirroring, screen-plane or normal drags | Tool rail › Pull › Sculpt skin (Shift+P); Tool section | Refine | T2 |
| 7b | Soften earlier skin corrections; remove all surface corrections | Tool section › Soften corrections; Part › Skin corrections › Remove surface corrections (danger outline, undoable) | Refine | T2 |
| 8a | Choose the appendage kind, radius and colour, and mirror its twin | Tool section while Draw is active | Refine | T2 |
| 8b | Place a branch between picked anchors, as a copy or a move, with size, turn axis, angle, seating depth and matched height | Tool rail › Place (A); options in the Tool section; the viewport shows the source anchor in cyan until the second click | Refine | T2 |
| 14a | Wider individual styling: haircut, beard, jewellery, and separate main and secondary cloth designs | Refine › Wear › Styling; Refine › Hair | Refine | T2 |
| 14b | Character artwork: the original figure and its compatible garments; a studio head that supplies the hair or leaves it editable | Wear › Character artwork; Face › Face family › studio head options | Refine | T3 |
| 15a | Transfer a head from a mesh family's neutral and member as measurements, a fine layer, or both; remove the fine layer | Fitting room › Head from a mesh family, reached from Face › Face family | Refine | T3 |
| 17a | Start tailoring from the current clothing colour or one of four armour sets; order up to twelve pieces, such as boots before trousers | Wear › Tailored pieces drill-in: armour set Select, reorderable piece list | Refine | T2 |
| 17b | Cuirass device, heavier plates on one shoulder, mantle shoulder and clasp, knee-length layered skirt cuts | Tailored layer drill-in | Refine | T3 |
| 20a | Creature wings with plan membrane, ribs and colours; adult wings follow both shoulder blades | Draft › select a creature wing › Part › Wing shape › Length; Body plan › Wings for all groups; Wear › Adult wings | Draft | T2 |
| 21a | Handles on the spine frame and limb sockets: diamonds for girth, rounds to slide a limb group, a live preview while held, Escape cancels, arrow keys nudge | Viewport handles and edge-on hint. H toggles visibility while the Viewport has focus | Draft | T2 |
| 23a | Coat patterns from the plan builder: shell whorls, nostril and ear cartilage, contour feathers, dress livery | Refine › Surface › Coat | Refine | T2 |
| 38a | Plate field layout: rows, columns, face, colour, crest height, overlap, relief, start and end along the spine, wrap, tip direction; reroll layout or tips; update the field | Spine plates › Plate field drill-in | Refine | T3 |
| 38b | Reroll one plate's tip and pin it; unpin it | Selection chip on a plate › Reroll this tip; Spine plates › Individual tip | Refine | T2 |
| 39a | Refit a saved field to an altered carrier (also on a carrier point drag); repeat scutes at a width in centimetres; wear plates only with this outfit; armour colour | Spine plates › Refit to spine and Repeat plates | Refine | T2 |
| 48a | Guide wrist: drag a target the wrist reaches while the hand keeps its orientation, or choose a point on the model | Test › Pose › Guide (W); target handle in the viewport | Test | T2 |
| 48b | Guide limb tip: drag the end of a leg or arm | Test › Pose › Guide (T); target handle in the viewport | Test | T2 |
| 48c | Point elbow (existing bend, room for other arms, floor, left, right, back) and elbow turn in degrees | Pose › Guide › Point elbow Select and Elbow turn NumberInput | Test | T2 |
| 48d | Pose together (left and right, or every limb of a kind), keep the other feet planted, undo one pose edit, relax a joint | Pose › Guide switches; Pose › Joint › Undo pose edit and Relax joint | Test | T2 |
| 49a | Portrait camera angle, a head-and-shoulders view | View toolbar camera; key 5 | Any stage | T2 |
| 57a | Painted edit on a selected part: repaint its region, redesign the part, fit an open or closed garment over it | REQUEST ARTWORK kind menu; selection chip › Painted edit | Refine | T1 |
| 57b | On a calibrated head: revise the portrait from its source art, fit a clean scalp under the hair | REQUEST ARTWORK kind menu (shown for a calibrated head) | Refine | T1 |
| 57c | Design a whole character; capture measured views; add an optional trace map; save an offline brief and import its artwork later | Brief composer in the chat drawer; Save brief and Import artwork in its ⋯ menu (files, yours only) | Refine | T3 |
| 58a | Preview or restore an earlier proposal in the same refinement chain | Draft bar ⋯ › Earlier proposals (Show previous, Show latest, Restore this proposal) | Any stage | T3 |
| 58b | Request a refinement with measured differences and paired views; export or import a refinement file | Draft bar › Adjust; ⋯ › Export refinement, Import refinement (files, yours only) | Any stage | T3 |
| 59a | Compare a proposal's game export with the earlier export at rest and in motion; garment coverage by view | Proposal export review view | Any stage | T3 |
| 60a | Creatures dealt from the plan builder's family deck and biomes, so a seed gives the same creature everywhere | Launchpad creature drawer › Family and Biome; seed field | Start | T2 |
| 61a | Trace on a registered or imported four-view sheet, with a dashed height guide and a subject height | Trace workbench › Sheet and outlines (Undo point, Clear outlines) | Start | T3 |
| 61b | Curved centreline from matched points; use the whole silhouette when outlines are empty | Trace workbench › Region shape (Rounded loft, Solid hull, Thin membrane, Curved centreline) | Start | T3 |
| 61c | Trace another region and attach it to the selected region | Refs › Tracing › Trace another region → Trace workbench | Refine | T3 |
| 61d | On a traced head, mark five facial landmarks or match a feature in both views for a depth point | Trace workbench › Head (Mark facial landmarks, Match front and profile) | Refine | T3 |
| 61e | Fit a whole biped; build, import or save a part map | Trace workbench › Part map | Start | T3 |
| 61f | Ask the paired agent to fit separate parts, with optional steering | Trace workbench › Fit with agent; the reply fills the part map as an amber draft | Start | T3 |
| 62a | Reuse a turnaround with chosen regions, sheet, matching edges and direction | Reuse turnaround drill-in in the Trace workbench and Refs › Tracing | Refine | T3 |
| 64a | Graft from a project character, a shelf component or a saved character file | Graft drill-in › Source Combobox (Project characters, Shelf components, From a file) | Refine | T3 |
| 64b | Attach the donor branch, replace the part or its whole branch, wear it in the current outfit, recut its garment pattern | Graft drill-in › Mode segmented control and Wear switch | Refine | T3 |
| 65a | Compare a saved alternate with the open character, or remove it | Start › Variations and alternates › Compare, Remove (Alert Dialog) | Any stage | T2 |
| 66a | Study catalogue: body scan studies, the measured torso, editable body fits, the head scan study, and example forms; each opens with its display mode and camera | Launchpad › Starters and studies, grouped as Studies and Example forms | Start | T2 |
| 66b | View the original scan; compare the measured torso with a rigged reference; open a study or its fitting comparison from the command line | Study card ⋯ menu; the comparison opens in its own window; a command-line study opens on the launchpad, and a 3D comparison opens the Fitting room | Start | T3 |

### Features that were hard to place

- **Portrait features 19, 24, 26 and 27** are multi-step image workflows with marking on two pictures. They do not fit inspector sections, so they share one **Portrait workbench** dialog, opened from Refine › Refs. The dialog keeps the live viewport visible beside the photo.
- **Trace artwork (61) and reuse turnaround (62)** are both a way to start and a refinement tool. Trace appears on the launchpad and in Refs, and both open the same **Trace workbench**.
- **Graft from a saved form (64)** can draw on another project character, a shelf component or a saved file. It lives in Part › Part construction › Graft and in the outliner context menu, and its source picker is one Combobox grouped by those three sources, so no second character has to be open.
- **World scale and comparison (50)** matters in Draft and again in Test. Its home is the Draft Scale tab. The scale chip in the view toolbar opens the same popover in every stage.
- **Variation brief (51)** overlaps with chat. Both send the same structured brief, carrying the draw, pictures and locked part IDs. The Variation tab's button pre-fills the prompt with that brief.
- **Posture (16)** shapes the body but belongs to motion. It lives in Test › Pose, with a shortcut row in the Draft Body tab for adults.
- **Base shape versus outfit (11)** is a view toggle that changes geometry. It is a switch in the Wear header and Shift+B. It is not a shading mode.
- **The fitting room (6a–6c, 15a)** is a staged workbench with its own comparison viewport, landmark marking and undo steps. It is too large for inspector sections, so it is a **Fitting room** dialog, like the Portrait workbench, reached from Refs › Fit to reference and from Face › Head from a mesh family. Its changes stay staged until Apply to character, which records one History edit. Quick fit stays in the Refs tab for the simple case.
- **Tool options (7a, 8a, 8b)** have no selection to follow. They live in the inspector's Tool section while the tool is active, so the viewport stays clear and big moves stay in the deck.
- **Earlier proposals (58a)** sit beside the rule that a new agent draft replaces the pending one. Only one draft is pending and drawn as a ghost. Earlier drafts in the same refinement chain are kept read-only under the draft bar's ⋯ menu, and restoring one makes it the pending draft again.
- **Proposal export review (59a)** belongs to Export but is needed while judging a draft in any stage. It is a review within the current stage, and the draft bar stays in reach.
- **Fit with agent (61f)** is an agent request inside a dialog. Its reply fills the Trace workbench's part map in amber, and nothing is built until you choose to build, so it follows the draft rules without using the draft bar.
- **The rigged torso comparison (66b)** is a separate window today. It stays one, opened from the study card, because it compares two rigs side by side and does not edit the character.

### Ownership of panels added after the first draft

Each renderer file added since 4660b25 goes to the plan item that owns its home in this spec. Files that only grew, such as shape, sheet-tools, motion and start (panels-core), creature-handles, human, tailor and portrait (panels-families), and proposals and art (panels-collab), stay with the item that already ports them.

| File | Plan item | Reason |
| --- | --- | --- |
| panels/reference-room.ts | panels-families | The Fitting room opens from portrait.ts and the Refs and Face tabs, which panels-families owns |
| panels/reference-viewport.ts | panels-families | It is the Fitting room's comparison viewport and marking surface |
| panels/reference-template.ts | panels-families | It is the Fitting room's markup, rebuilt as the dialog's ui-sdk controls |
| panels/reference-room.css | panels-families | The Fitting room's styles, folded into the design tokens |
| panels/export-review.ts | panels-collab | Proposal export review belongs to the draft bar and game export, both panels-collab homes |
| panels/alternate-shelf.ts | panels-collab | Saved alternates are parity 65, which panels-collab owns, and the shelf is mounted from proposals |
| panels/spine-plates.ts | panels-core | Spine plates is a Part tab section mounted from shape.ts, part of the shape tools panels-core ports |
| panels/trace-guides.ts | panels-core | The outline guides belong to the Trace workbench, built from sheet-tools in panels-core |
| panels/trace-agent.ts | panels-core | Fit with agent is a Trace workbench control; it sends through panels-collab's typed art request and host events instead of polling |
| graft-shelf.json | panels-core | The donor shelf feeds the Graft drill-in in Part › Part construction, loaded by shape.ts |

## 7. Keyboard and command palette

### Everything drawer

- Choose **Everything** in the top bar, or press **Ctrl+K** or **Ctrl+Shift+P**.
  The default order follows the active stage. Use the Character, Shape, Surface,
  Motion, Files and Agent filters with search or on their own.
- Command cards show what they do and the assigned shortcut. Tinted cards with
  an **Opens** chip take you to a stage, panel or control. Arrow keys move among
  cards, and Enter runs the selected command.
- Search matches words in any order. For example, **glb export** finds **Export
  GLB**. Actions whose labels begin with a matching word appear first.
- Search by command, or prefix your search with **@** for parts, **#** for
  characters, **?** for keyboard help or **>** for commands only.

### Shortcuts

| Scope | Keys |
| --- | --- |
| Global | Ctrl+K palette · / focus the agent prompt (Escape returns) · Alt+1–5 stages · Ctrl+Z undo, Ctrl+Shift+Z redo · Ctrl+S save character · Ctrl+O open · Ctrl+N new (launchpad) · Ctrl+E export GLB · Ctrl+L Check file · F6 cycle regions (top bar → rail → viewport → inspector → console) · ? shortcut sheet |
| Tools | Q select · G move · R rotate · S scale · P pull · Shift+P sculpt skin · D draw · A place branch · M mark · K cage |
| View | F focus selection or whole character · Escape clear selection or close the top popover · V cycle Studio, Clay, Silhouette · hold Shift+V silhouette peek · 1 front · 2 side · 3 back · 4 three-quarter · 5 portrait · H handles · J joints · O outliner · I inspector |
| Selection | Shift+D duplicate branch · Ctrl+M mirror · Delete remove (undoable) · L keep shape lock · Shift+F10 or the Menu key opens the selection chip menu |
| Moves | Ctrl+R shuffle (with the current scope) · Ctrl+D draw variation · Ctrl+G generate coat · Space play or pause · , and . step a frame · Ctrl+Shift+R review renders |
| Handles and guides | Tab enters the handle set and Alt+Left or Alt+Right moves between handles · arrow keys nudge the focused handle (Shift for larger steps) · Escape cancels a drag in progress · in Test, W guide wrist · T guide limb tip |
| Draft | hold B compare with the current shape · Ctrl+Enter accept (yours only) · / adjust (opens the prompt with the draft attached) · Ctrl+Backspace discard |
| Launchpad | C creature · H human · F figure or hybrid · Enter create |

Shortcuts appear in tooltips and palette rows, as small key labels in the tool rail, and on tier 1 buttons. Single-letter keys are only active while the viewport has focus, so typing in a field never triggers a tool.

## 8. The agent in the room

### Presence

- **Chips.** You are a cyan circle avatar. Each agent is a magenta diamond chip with a live state: *ready*, *looking*, *pointing*, *drafting*, *waiting for you*, *offline*. A pulse dot shows only while the agent is actively working.
- **Pointer.** While pointing, the agent's cursor is a magenta arrow with a tag ("CLAUDE · proposed span") that tracks the part, not the screen.
- **Rail dot.** A magenta dot on the stage rail shows the stage the agent's last action relates to.
- **Outliner dot.** A magenta dot next to a part shows what the agent is looking at.

### Consent and permissions

The presence button beside the chat prompt shows the active agent or **No agent
connected**. The menu shows which clients are set up and has **Connect Claude
Code / Codex**, **Remove from Claude Code / Codex**, and the **Agent edits need
your approval** switch. A source run identifies its checkout launcher and offers
to restore the installed launcher when available. After setup, start a fresh
agent session and ask it to use Irudd Workshop. Pair another client under **Other
agents (advanced)**.

| Level | What the agent can do | How it shows | Your action |
| --- | --- | --- | --- |
| **Look and point** (free) | Turn the camera, select, highlight, pin notes, read selection, tool, camera and preview, and see the live viewport image | Magenta: pointer, highlight glow, pins, Agent lane dots, "Claude has the camera" banner | None needed. Any input takes over |
| **Draft** (you accept) | Propose geometry, surface, garment, pose or artwork changes | Amber: hatched ghost in the viewport, draft bar, changed values in the inspector, hatched mark on the timeline | Accept, Adjust or Discard. Hold B to compare. ⋯ Keep as alternate |
| **Yours only** (invisible) | Nothing. Accept, agent policy, pairing, files (save, open, export writes, file pickers for reference meshes, sheets and pictures, refinement files, offline briefs), removing a saved alternate, undo and redo are not in the agent's tool list or its view of the UI | Undo and Redo tooltips say “Only you” | They work exactly as they do with no agent paired |

- **The agent always sees the live window.** There is no sharing switch. While connected, the agent reads the live selection, camera, tool and preview and can capture the viewport image.
- **Your input always takes over.** A pointer down, wheel or key in the viewport cancels an agent camera move on the same frame, and your selection replaces the agent's. The agent receives a takeover event. The banner changes to a one-time toast, "You have the camera", and the agent waits until you stop interacting, for at least 1.5 seconds, before pointing again.
- **ui-sdk agent tooling.** The agent reaches controls through ui-sdk snapshot and act steps on the named controls and on the component labelled "Viewport", relayed by the host's session tools. Yours-only controls carry `data-agent-hidden`, so they never appear in the agent's view and any step aimed at them is refused. A character edit the agent makes through a control becomes the agent's proposal, never your edit.

### Drafts

- Drafts arrive in the viewport as an amber hatched ghost over the current shape. The draft bar takes the action deck's place, and the inspector pins a **Draft · n changes** section at the top with before → after values in monospace. Locked parts are listed as untouched.
- **Accept** records one History revision attributed to the agent, accepted by you. **Adjust** opens the chat with the draft attached, and a refined reply replaces it. **Discard** removes it. The ⋯ menu offers *Keep as alternate*, *Compare side by side*, *Inspect game export* (the proposal export review), *Earlier proposals*, and *Export refinement* and *Import refinement* (files, yours only). Keep as alternate saves the draft to the alternate shelf and returns you to the original character.
- A new draft replaces the pending one. There is never more than one draft or ghost at a time. Replaced drafts from the same refinement chain stay under *Earlier proposals* as read-only entries; showing one previews it in place of the pending ghost, and *Restore this proposal* makes it the pending draft again.
- If a draft changes a part you locked with *Keep shape in AI edits*, the bar says so in danger red, and Accept requires a second confirmation.
- Artwork requests (painted edits, turnaround repaints) use the same path. **Request artwork** is a split button whose menu picks the kind: repaint the region, redesign the part, fit a garment over it, revise the portrait or fit a clean scalp on a calibrated head, or design a whole character. It opens a brief composer in the chat drawer with the selected regions, pictures, measured views and draw. The reply arrives as a draft with its credit and licence fields. With no paired agent, the composer's ⋯ menu saves the brief to a file and later imports the finished artwork as a draft.
- **Refinement requests** carry the draft's measured differences and paired views from the proposal export review when you tick *Include export differences*, so the agent sees what changed in the game mesh as well as in the editor.
- **Fit with agent** in the Trace workbench sends the traced views and your optional steering text. The reply fills the workbench's part map in amber, and nothing is built until you build it.

### Pins, chat and activity

- **Pins** are numbered magenta markers anchored to a part ID and a local point, so they follow motion and camera changes. Each pin's note card links to the chat message that made it. You can dismiss, reply to or convert a pin into a Mark location. Pins last for the session only and are never saved with the character.
- **Chat** is a drawer that grows up from the console prompt. Agent actions appear inline as monospace log lines ("turned camera → Side"). References to pins, drafts, locked parts and revisions are chips that highlight their target when hovered.
- **The timeline** replaces History and the activity strip. The **Edits** lane shows revisions: cyan squares for yours, magenta diamonds for agent revisions you accepted, and a hatched amber block for the pending draft. The **Agent** lane shows non-mutating actions as hollow magenta dots. Hover shows details, clicking an activity replays its camera, and clicking a revision opens restore. An author filter (Everyone, You, Agents) and the full list are on demand.

## 9. Design tokens

### Colour

Contrast ratios are measured against `--bg` (#080c0b) and the raised `--s2` (#151d1a). Text must reach 4.5:1. Control edges, focus rings and state fills must reach 3:1.

| Token | Hex | Meaning | vs bg | vs s2 |
| --- | --- | --- | --- | --- |
| `--phosphor` | #4dff9a | Small green accents, the launchpad heading rule, hover and focus edges, and success marks | 15.07 | 13.16 |
| `--accent-fill` | #35b56f | Primary moves, selected tabs and cards, and pressed and checked states | 7.48 | 6.54 |
| `--you` | #38e2ff | The person: your selection, your edits, focus ring, yours-only marks | 12.63 | 11.03 |
| `--agent` | #ff5cdb | The agent: presence, pointer, pins, chat, activity | 7.31 | 6.38 |
| `--draft` | #ffc53d | Pending: draft ghost (hatched), draft bar, changed values | 12.46 | 10.88 |
| `--danger` | #ff5f52 | Destructive: discard, remove, locked-part conflicts | 6.57 | 5.73 |
| `--text` | #ecf4f0 | Primary text | 17.57 | 15.35 |
| `--text-2` | #adbdb6 | Secondary text and labels | 10.05 | 8.78 |
| `--text-3` | #8a9c95 | Tertiary text, hints, key labels (5.20 on s3) | 6.81 | 5.95 |
| `--edge` | #657a71 | Borders of inputs, selects, sliders, switches (3.27 on s3) | 4.29 | 3.74 |
| `--on-bright` | #04120a | Text on green fills (7.29 on accent fill, 14.68 on phosphor), you (12.31), agent (7.12), draft (12.14) and danger (6.40) | n/a | n/a |
| `--ink` | #000000 | Comic ink outlines and hard shadows (16.09 against phosphor) | n/a | n/a |

Neutrals: `--void` #040605 (page), `--bg` #080c0b (app), `--s1` #0e1412 (panels), `--s2` #151d1a (controls), `--s3` #1e2925 (hover, pressed), `--line` #26332e. `--line` is 1.42:1 and is decorative. It is used only for dividers and the resting borders of rows whose text already identifies them. It is never the only indicator of a control's boundary or state.

Rules: each colour has one meaning, and no colour is the only signal. Agent items also use the diamond shape, drafts use hatching, yours-only items use a lock, and danger uses an outline style. Selected states change fill or weight at 3:1 or more, never by a faint tint alone. Character paint in the viewport is exempt, but the selection outline (cyan, dotted with glow) and agent highlight (magenta glow) must hold 3:1 against both the dark viewport and the typical skin, fur and cloth values. The silhouette turnaround uses #0b1310 on #d9e4df (14.45:1).

ui-sdk mapping: `--ui-background` = `--s1`, `--ui-foreground` = `--text`, `--ui-muted` = `--s3`, `--ui-muted-foreground` = `--text-3`, `--ui-border` = `--line`, `--ui-input` = `--edge`, `--ui-primary` = `--accent-fill`, `--ui-primary-foreground` = `--on-bright`, `--ui-destructive` = `--danger`, `--ui-ring` = `--you`, `--ui-ring-border` = `--you`, `--ui-radius` = 4px, `--ui-spacing` = 4px, `--ui-font-sans` = Barlow, `--ui-font-mono` = JetBrains Mono. Set `color-scheme: dark`. This concept is dark only.

### Type (Google Fonts)

| Role | Family | Sizes | Use |
| --- | --- | --- | --- |
| Display | Bungee 400 | 64, 40, 22, 18, 13 | Tier 1 moves, stage rail, inspector header name, draft and toast titles. Uppercase only |
| UI | Barlow 400 / 500 / 600 / 700 | 16, 14, 13 | Body, controls, chat |
| Labels | Barlow Condensed 600 / 700 | 14, 12, 11, caps with 0.1–0.16em tracking | Section headers, tab labels, lane labels |
| Values | JetBrains Mono 400 / 500 / 600 | 22, 13, 12 | Numbers, seeds, revisions, key labels, agent log lines |

Nothing is smaller than 11 px. Line height is 1.35 for controls and 1.5 for prose.

### Spacing, sizes and radii

- **Spacing:** 4 px base, with the scale 4, 8, 12, 16, 24, 32, 48.
- **Control heights:** tier 1 56 px (44 compact), tier 2 34 px, HUD 30 px, tier 3 rows 28 px. Minimum target 28 × 28 px.
- **Layout:** top bar 56, tool rail 56, inspector 364 (resizable 320–480), console 60. Below 1280 px of width, the inspector overlays the viewport instead of pushing it.
- **Radii:** 2 px chips and value boxes, 4 px controls, 6 px HUD bars and tier 1 buttons, 8 px panels, cards and the draft bar, 10 px window-level drawers, 999 px presence chips and switches.
- **Ink:** 2 px edges on tier 2, 3 px ink outline on tier 1. Hard black offset shadows of 2 px on tier 2, 5 px on tier 1, and 6 px on the draft bar and drawers. Tier 1 fills are cel-shaded, with the top 44% lighter by a hard stop. Primary moves use the accent fill for their 18 px glow at 35%.

### Motion

| Token | Duration | Easing | Use |
| --- | --- | --- | --- |
| `--t-fast` | 120 ms | ease-out | Press, hover, toggle |
| `--t-base` | 200 ms | cubic-bezier(.2,.8,.2,1) | Popovers, tabs, chip appearance |
| `--t-ink` | 320 ms | cubic-bezier(.2,.8,.2,1) | Ink-stroke reveal (clip-path wipe left to right) for opening sections, draft bar entry, pin drop |
| `--t-camera` | 450 ms | ease-in-out | Agent camera moves, interruptible on the next input frame |
| scan sweep | 600 ms, once | linear | Phosphor scanline sweep across the viewport on a stage change |
| glitch | 180 ms, once | steps(3) | Agent connects; a draft arrives |

Rules: at most one decorative animation at a time. Nothing decorative loops, except the presence pulse while an agent is actively working and the prompt cursor while the prompt has focus. Never animate layout while you drag. No animation delays a response to your input.

`prefers-reduced-motion: reduce` turns off the scan sweep, glitch, pulse and ink wipes; panels appear at once. Agent camera moves become cuts with a short crossfade, and the presence pulse becomes a static ring. Hatching stays, because it carries meaning.

Use `data-workshop-motion="camera-crossfade"` on the camera overlay for the reduced-motion crossfade.

### Action feedback

Reserve space for the spinner, check mark and action verb so controls do not
move between idle and busy states. Long operations show their current step
above the visible viewport. Export can stop before saving and shows elapsed
seconds during the build. A successful edit flashes its affected parts and the
new timeline step. Hover and keyboard focus use a dashed amber outline alongside
selection. Whole-body operations show a tooltip instead of outlining every
part. Untouched forms explain why Apply is disabled.

### Styling within the CSP

Keep `<meta property="csp-nonce" />` in the renderer head. The empty marker tells ui-sdk to use constructed stylesheets for its behavior rules under `style-src 'self'`.

The renderer CSP is `style-src 'self'`, so markup carries no `style` attributes. All styling targets ui-sdk `data-slot` and state attributes (`data-pressed`, `data-selected`, `data-open`, `data-highlighted`), plus app attributes: `data-stage` on the root, `data-author="person|agent"` on timeline marks and messages, `data-state="draft"` on drafted controls, and `data-agent-sees` on tools. Positions that follow the 3D view, such as pins, the agent pointer and the selection chip, are set as CSS custom properties through the CSSOM (`element.style.setProperty('--x', …)` from a ref). That is not an inline style attribute, so the CSP allows it. Check this in the packaged build.

### Design-system checks

Run `vp test run --project desktop-ui` during control edits. It checks accessible names, agent actions and cancellation, and loads the theme through Vite. Before merging changes to shared styles, fonts or the renderer CSP, run `vp run @irudd/desktop#build` and `vp run @irudd/desktop#qa:design-system`. The Electron gate uses the built window's CSP to verify local fonts, keyboard interaction, reduced motion and a rendered frame. `vp run check:bundles` also checks the built CSP. [Font sources and notices](../licenses/workshop-fonts.md).

## 10. Integration decisions

1. Accept or discard the entire draft. Use **Adjust** to request a smaller draft.
2. The person writes GLBs and inspection files. The agent may run game inspection and read the resulting review.
3. Creating a character advances from Start to Draft. Opening a character restores its saved stage preference when available.
4. The agent suggests a stage through presence. The person chooses when to switch.
5. Check file stays in Export and is accessible from Test or Ctrl+L.
6. Bungee remains the display face, with Barlow for UI text and JetBrains Mono for values.
7. Use the existing responsive breakpoint below 1280 px for the overlay inspector, and the compact console near 1024 px. The 1440 × 900 gate measures the full layout.
8. Keep **Body plan** for creatures and **Body** for adults.
9. Keep the dark theme.
