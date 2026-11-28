# Irudd Workshop desktop: information architecture

This is a concept spec for the React 19 + ui-sdk rebuild of the desktop window, not final pixels. The companion page `concept.html` shows the visual language and full-window mockups of every stage. This spec defines the end state, delivered in one pull request, with no transitional layouts.

## The idea in three sentences

The viewport is the hero, and everything else is arranged by how big a decision it is. Workflow moves such as "New creature", "Shuffle body", "Play motion" and "Export GLB" are few, large and live in one place. Edits follow your selection, and fine detail waits behind a drill-in or the command palette. Five stages change the emphasis without hiding tools. The agent works in the same space you do, and its colour shows what it is allowed to do: magenta when it looks and points, amber when it drafts, and never anything marked yours only.

## 1. Window anatomy

| Region | Size | Always visible | Contents |
| --- | --- | --- | --- |
| Top bar | 56 px tall | yes | Brand menu, character switcher, stage rail, palette button, presence chips, Undo and Redo |
| Tool rail | 56 px wide | yes | Select, Move, Rotate, Scale; Pull, Draw, Mark, Cage; outliner toggle; settings |
| Viewport | rest | yes | The character, view toolbar (shading, camera, focus, scale), breadcrumb, selection chip, action deck or transport bar or draft bar, pins, agent pointer |
| Inspector | 364 px, resizable 320–480, collapsible with I | yes, except on the Start launchpad | Header for the selection or character, stage tabs, sections |
| Console | 60 px tall under the viewport | yes | Timeline with Edits and Agent lanes, and the agent prompt, which opens into the chat drawer |

The outliner is a drawer on the tool rail. It is pinned open in Refine and closed elsewhere. The chat drawer opens up from the prompt over the right of the viewport and closes with Escape.

## 2. Stage model

### The five stages

| # | Stage | Question it answers | Default view | Action deck (tier 1) |
| --- | --- | --- | --- | --- |
| 1 | Start | What am I making? | Launchpad replaces the viewport | New creature · New human · Figure or hybrid → Create |
| 2 | Draft | Is the big shape right? | Clay, body-plan handles, world-scale ruler | Shuffle body (split: scope) · Draw variation · Limbs (split: kind) |
| 3 | Refine | Are the parts, surface and clothes right? | Studio colour, outliner pinned, selection chip | Generate coat (creature) or Try new look (human) · Request artwork |
| 4 | Test | Does it move and read? | Studio colour, joints, motion trails, silhouette turnaround | Transport bar: Play, clip, scrub, loop, speed, Player |
| 5 | Export | Is it ready to ship? | Export bay: turntable, inspection renders, budget meters | Export GLB with preset · Save character |

### Stages set emphasis. They are not modes.

A stage decides four things: which moves the action deck shows, which inspector tabs and sections open first, which viewport overlays are on by default (handles, joints, trails, ruler), and whether the outliner is pinned. A stage never removes a capability. You can rotate a joint in Draft or paint markings in Test through the selection chip, the inspector's **All** tab or the palette.

Why emphasis rather than modes:

- **Character work loops.** People jump from a surface pass back to a body shuffle and then to a quick walk test. Modes would make each jump a context switch and bring back the "where did it go?" problem the redesign is meant to solve.
- **Selection is the stronger signal.** When you select a garment, its controls appear in every stage. The stage only orders what comes first.
- **The agent needs one shared vocabulary.** The agent addresses parts, tools and commands that always exist. It never has to switch your mode to do something.
- **Hierarchy comes from tiers, not hiding.** Clutter is solved by tier 3 disclosure, not by taking tools away.

Two exceptions behave like modes, because the screen itself changes:

- **Start** replaces the viewport with the launchpad until a character exists or is opened. With a character open, Start is still a launchpad, but Escape or any other stage returns you to the character.
- **Export** turns the viewport into the export bay. Its turntable is still a live view, and the view toolbar still works.

The Library (the GLB player) is a view, not a stage. Open it with Ctrl+L, from the Export inspector's Library tab, or from Test's **Player** button. It takes over the viewport and inspector with its own transport bar and the inspection-sheet ⋯ menu. Escape returns you to the stage you came from.

### Moving between stages

- Click the stage rail, or press Alt+1 to Alt+5. The rail is a single ui-sdk Tabs list with the stage panels rendered as view configurations.
- Creating or opening a character moves you from Start to Draft. Opening a character that has been exported moves you to Refine. No other action switches stage implicitly.
- Running a tier 1 move from the palette that belongs to another stage, such as Export GLB from Refine, runs it in place. It shows a toast with a link to that stage. It does not move you.
- The current stage is remembered per character, and restored when the character is reopened.
- The agent can show where it is working with a magenta dot on the rail. It can suggest a stage in chat as a chip you can click. It cannot change your stage.

## 3. Tier rules

| Tier | Purpose | Where | Size and style | Control types (ui-sdk) | Limit |
| --- | --- | --- | --- | --- | --- |
| **1 · Moves** | Start or finish a piece of work: create, shuffle, draw a variation, add limbs, generate a coat, request artwork, play, export, save, accept a draft | The action deck centred at the bottom of the viewport; launchpad cards; the draft bar's Accept | 56 px (44 px compact), Bungee display type, skewed cel buttons with a 3 px ink outline and a hard shadow. One filled phosphor button per deck; the rest are outlined | Button, split button (Button + Menu), Toolbar for the deck | At most three per stage; one primary |
| **2 · Edits** | Change the current selection or stage subject | Inspector sections, selection chip, transport bar, view toolbar | 34 px controls (30 px in the HUD), Barlow 14 px, 2 px edge, small hard shadow on buttons | Button, Slider, NumberInput, Select, Combobox (family, clip), Segmented Control / Toggle Group, Switch, Checkbox, Color Picker, File Input, Listbox, Tabs | One open section per concern; up to about eight visible fields before a drill-in |
| **3 · Detail** | Rarely used or deep parameters | Collapsed Accordion sections, drill-in pages with a back crumb, selection chip ⋯ Menu, right-click Menu, dialogs for multi-step workbenches, the Command palette | 28 px rows or text buttons, muted until focused | Accordion, Collapsible, Menu, Popover, Dialog, Command, Tooltip, Tree (outliner) | Unlimited, but each has a route from the palette |

Rules:

1. **A control's tier follows the decision it represents, not how often it is used.** Undo is used constantly but is a tier 2 edit. Export is used rarely but is a tier 1 move.
2. **Display type is for moves and stage names only.** It never appears on a control smaller than 40 px or in body copy.
3. **A move that needs options keeps them beside it,** in a split-button menu or the launchpad drawer, not in a dialog.
4. **Destructive edits** (remove branch, discard draft, clear markings) use the danger outline style, are never a phosphor fill and can be undone. Removing a saved outfit or variation needs an Alert Dialog confirmation.
5. **Every tier 3 item has a palette entry** that shows its home breadcrumb, so the palette also teaches where things live.

## 4. What is visible when

| Always visible | Contextual (appears with its trigger) | On demand (only when asked) |
| --- | --- | --- |
| Stage rail, character switcher, presence chips, Undo and Redo | Selection chip: appears with any selection, positioned beside the part's screen bounds, and moves away from the agent's pins | Command palette (Ctrl+K) |
| Tool rail | Handles: Draft, or H; joints: Test, or J; trails: Test | Outliner drawer outside Refine (O) |
| Viewport view toolbar: shading, camera, focus, and scale in Draft | Draft bar and amber ghost: while a draft is pending. It replaces the action deck | Chat drawer (/ or a click on the prompt) |
| Action deck, or transport bar in Test | Pins and agent pointer: while the agent is pointing | Portrait workbench, Trace workbench (dialogs) |
| Inspector header and the stage tabs | Inspector sections that depend on the part kind (Hand, Plates, Cage, Garment) | Drill-ins: decks editor, garment cut, tailored layer, limb group, plate field |
| Console: timeline and prompt | Camera handoff banner: while the agent holds the camera | Full history list, author filter, revision restore |
| | Toasts: export done, takeover, errors | Brand menu: updates, version, settings, access |

## 5. Inspector tabs by stage

The inspector header always names what you are editing. A cyan "Your selection" label shows the selection; with nothing selected, it shows the character. The tab set changes with the stage. Selecting a part switches to the tab that owns it. An **All** entry at the end of each tab list shows every section for the selection in one scroll, so no capability depends on the stage.

| Stage | Tabs | Sections (closed ones in brackets) |
| --- | --- | --- |
| Draft (creature) | Body plan · Variation · Scale | Family, colour range, spine sliders, limb groups (drill-in per group), drag handles · Shuffle scope and strength · [Head and tail] · [Back growth and equipment] · [Variation decks] |
| Draft (adult human) | Body · Variation · Scale | Anatomy: region, measurement, reroll region · archetype · [stature] |
| Draft | Variation | Range (Subtle, Exploratory, Radical), Draw direction, cue results with pins, decks (drill-in editor), direction code (copy, replay, clear), Ask agent for a variation brief, Keep current variation |
| Draft | Scale | World height, pin height for comparison, compare characters |
| Refine | Part | Name, parent, colour · Transform (exact move, turn, size, Apply) · Shape (Face, Build, Cloth, Spine) · Nudge (small reroll, Reset, Apply) · Build parts (add, duplicate, mirror, remove, graft) · contextual: Hand, Cage face operations, Plates and Spine plates, Accessories, Seat or release · Keep shape in AI edits |
| Refine | Surface | Material and role · Markings · Shared skin · Coat (creature) |
| Refine | Face | Face family or studio head · Appearance (skin, eyes, facial detail) · Eyes (fit movable eyes) · Face marks · Individual styling or cast look |
| Refine | Hair | Hairstyle or family hairstyle, fringe, brows, facial hair · Groom · Strands along guides |
| Refine | Wear | Base outfit · Show base shape · Tailored pieces (up to 12 layers, mail, armour, mantle) · Garments (cut cape, poncho, tabard, skirt; skirt trace) · Layers (visibility, overdye, order) · Saved outfits · Adult wings · Accessories (earrings, bags, fan, hats) |
| Refine | Refs | Pictures and their role (face, body silhouette, garment, colour and surface) · Fit to reference (OBJ, GLB) · Portrait (opens the workbench) · Trace (reuse turnaround) · Start editable copy from plan |
| Test | Motion · Pose · Face · Review | Clip list, play state · joint rotate or move, bend elbow, carry pose, recut sleeves, posture, save named pose · gaze pad, expressions · review renders |
| Export | Export · Library | What goes in (skeleton and motion, every outfit as a scene), variations and alternates, files · recent GLBs, open library |

## 6. Where everything went

Every panel and control group in today's `index.html`, and every row in `docs/parity.md`, has a home. Tier: T1 move, T2 edit, T3 detail.

### Today's panels and controls

| Today | New home | Comes forward in | Tier |
| --- | --- | --- | --- |
| Top bar: brand, Workshop/Library tabs | Top bar: brand menu (updates, settings) and the stage rail. Library becomes a view under Export (Ctrl+L) | Any stage | T1 |
| Top bar: project label, New untitled, Open project, New folder project | Character switcher › Project section | Any stage | T3 |
| Top bar: document picker, New character from… | Character switcher (characters, variations, alternates) and the Start launchpad | Start | T1 |
| Top bar: Save character…, Open character… | Character switcher › Save / Open (Ctrl+S, Ctrl+O); also Export inspector | Export | T2 |
| Viewport quick start: New random human / creature | Start launchpad hero cards; agent prompt on the launchpad | Start | T1 |
| Dialogs: New random creature / human | Launchpad card drawer: family, archetype, form, colour range, seed | Start | T2 |
| Viewport toolbar: Select, Move, Rotate, Scale | Tool rail (Q, G, R, S) | Any stage | T2 |
| Viewport toolbar: Undo, Redo | Top bar right (Ctrl+Z, Ctrl+Shift+Z). Yours only | Any stage | T2 |
| Viewport toolbar: export preset, All outfits, Export GLB | Export bay: preset segmented control beside the EXPORT GLB action | Export | T1 |
| Outliner | Outliner drawer on the tool rail (O); pinned by default in Refine | Refine | T3 |
| Properties (name, parent, colour, agent policy, small reroll) | Inspector › Part header and Nudge section; agent policy moves to the presence menu (yours only) | Refine | T2 |
| Reference studies | Start launchpad › Starters and studies | Start | T2 |
| Portraits and references | Inspector › Refs lens › Portrait and Fit to reference; marking opens the Portrait workbench dialog | Refine | T3 |
| Game export | Export bay (renders, metrics, include skeleton and motion) | Export | T1 |
| Shape tools | Tool rail sculpt modes (Pull, Draw, Mark, Cage) + Inspector › Part › Shape and Plates | Refine | T2 |
| Parts and surface details | Inspector › Part lens and Surface lens; quick actions on the selection chip | Refine | T2 |
| Variation | Draft › Inspector › Variation section; DRAW VARIATION in the action deck | Draft | T1 |
| Motion and poses | Test stage: transport bar + Inspector › Motion, Pose, Face | Test | T1 |
| Creature workshop | Draft › Inspector › Body plan (spine, limbs, head and tail, back, equipment); coat moves to Refine › Surface | Draft | T2 |
| Adult human (Anatomy, Appearance, Outfit and hairstyle) | Draft › Body (anatomy); Refine › Face, Hair, Wear lenses; TRY NEW LOOK action | Draft | T2 |
| Wardrobe (outfits, tailored pieces, cut and layer, saved outfits) | Refine › Wear lens with drill-in pages | Refine | T2 |
| Display (shading, focus, camera angles) | Viewport HUD, always on (V, F, 1-4) | Any stage | T2 |
| Proposals | Draft bar in the viewport + amber marks on the timeline | Any stage | T1 |
| History | Timeline strip (Edits lane) with author filter; full list on demand | Any stage | T2 |
| Agents (pairing) | Presence chip menu › Pair an agent (yours only) | Any stage | T3 |
| Steer | Console prompt and the Co-pilot chat drawer | Any stage | T2 |
| Artwork | REQUEST ARTWORK action → brief composer in the chat drawer; replies arrive as drafts | Refine | T1 |
| Library tab and GLB player | Library view (Export stage, Ctrl+L); Test › Open in player | Export | T2 |
| Player panel: controls, Save inspection sheet | Library view transport bar and its ⋯ menu | Export | T3 |
| Status bar (status, updates, revision, access) | Toasts for events; revision on the timeline; access and updates in the brand menu | Any stage | T3 |

### Parity checklist, 1–66

| # | Feature | New home | Comes forward in |
| --- | --- | --- | --- |
| 1 | Resize, move or turn a part and apply | Tool rail Move/Rotate/Scale; exact values in Inspector › Part › Transform | Refine |
| 2 | Face, Build, Cloth and Spine shape modes; spine points | Inspector › Part › Shape segmented control; points drag in the viewport | Refine |
| 3 | Small reroll or reset the shape | Selection chip › Nudge; Inspector › Part › Nudge (Apply / Reset) | Refine |
| 4 | Adult body measurement by region | Draft › Inspector › Body › Anatomy (region, measurement, reroll region) | Draft |
| 5 | Reroll body, face, limbs or portrait | SHUFFLE split button scope menu (action deck) | Draft |
| 6 | Fit a character to a 3D reference | Refine › Refs › Fit to reference (OBJ, GLB) | Refine |
| 7 | Sculpt by pulling the surface | Tool rail › Pull (P) | Refine |
| 8 | Draw an appendage or place a branch | Tool rail › Draw (D) | Refine |
| 9 | Protect parts during AI edits | Selection chip › Keep shape lock; lock column in the outliner | Any stage |
| 10 | Frame the selection or whole character | Viewport HUD › Focus (F), Escape clears | Any stage |
| 11 | Outfit versus base shape | Refine › Wear header toggle; Shift+B | Refine |
| 12 | Try a new outfit and hairstyle; preference | TRY NEW LOOK action (human) with lean menu | Refine |
| 13 | Skin tone, eye colour, facial detail | Refine › Face › Appearance | Refine |
| 14 | Hair, brows, makeup, ink, eyewear, clothing, cast looks | Refine › Hair and Wear › Styling (Individual styling or cast look) | Refine |
| 15 | Face family or studio head | Refine › Face › Face family | Refine |
| 16 | Adult posture | Test › Inspector › Pose › Posture | Test |
| 17 | Tailor clothing layers | Refine › Wear › Tailored pieces (drill-in) | Refine |
| 18 | Freckles, scars, moles | Refine › Face › Face marks | Refine |
| 19 | Portrait on an adult's own head | Refine › Refs › Portrait → Portrait workbench | Refine |
| 20 | Mount wings on an adult | + LIMBS action menu › Adult wings | Draft |
| 21 | Body plan drag handles | Draft viewport handles (H) + Inspector › Body plan | Draft |
| 22 | Shuffle a chosen part of a creature | SHUFFLE scope menu; selection chip › Shuffle region | Draft |
| 23 | Creature coat and markings | Refine › Surface › Coat; GENERATE COAT action | Refine |
| 24 | Match a face to portrait landmarks | Portrait workbench › Landmarks | Refine |
| 25 | Attach rigid accessories | Inspector › Part › Accessories (pivot, clearance) | Refine |
| 26 | Shape a face from a side portrait | Portrait workbench › Profile trace | Refine |
| 27 | Portrait depth | Portrait workbench › Depth map and strength | Refine |
| 28 | Fit movable eyes | Refine › Face › Eyes | Refine |
| 29 | Groom tools | Refine › Hair › Groom | Refine |
| 30 | Grow strands along guides | Refine › Hair › Strands (on a selected sweep) | Refine |
| 31 | Join organic surfaces | Refine › Surface › Shared skin | Refine |
| 32 | Paint markings | Refine › Surface › Markings | Refine |
| 33 | Add, duplicate, mirror, remove parts | Selection chip; outliner context menu; Part › Build parts | Refine |
| 34 | Control cage | Tool rail › Cage (K); face operations in the chip | Refine |
| 35 | Elbow bend, sleeve recut, carry pose | Test › Pose › Arms | Test |
| 36 | Finger count, curl, spread | Inspector › Part › Hand (appears when a hand is selected) | Refine |
| 37 | Seat a surface on its parent or release it | Selection chip › Seat / Release | Refine |
| 38 | Grow a field of plates | Inspector › Part › Plates (drill-in) | Refine |
| 39 | Repeat plates along a spine | Inspector › Part › Plates › Spine plates | Refine |
| 40 | Clothing region, movement role, finish, colour | Refine › Surface › Material and role | Refine |
| 41 | Choose an outfit | Refine › Wear › Outfit | Refine |
| 42 | Cut a cape, poncho, tabard or skirt | Selection chip › Cut garment here; Wear › Garments | Refine |
| 43 | Show, hide, overdye, reorder layers | Refine › Wear › Layers (reorderable list) | Refine |
| 44 | Adjust a garment's cut | Wear › Layers › layer drill-in | Refine |
| 45 | Save, wear, update an outfit | Refine › Wear › Saved outfits | Refine |
| 46 | Clip, scrub, play, inspect joints | Test transport bar (Space) + Inspector › Motion | Test |
| 47 | Gaze and expression | Test › Inspector › Face (gaze pad, expression sliders) | Test |
| 48 | Pose individual joints | Test › Pose with joint gizmos (J) and exact values | Test |
| 49 | Shading and camera angle | Viewport HUD (V, 1-4) | Any stage |
| 50 | World scale and size comparison | Viewport HUD › Scale chip popover | Draft |
| 51 | Brief for an AI variation | Console prompt / chat drawer; Variation › Ask agent | Draft |
| 52 | Variation range, cues, pins | Draft › Inspector › Variation | Draft |
| 53 | Decks of your own random choices | Variation › Decks (drill-in editor) | Draft |
| 54 | Replay a direction code | Variation › Direction code; palette › Replay direction | Draft |
| 55 | Mark a location on the model | Tool rail › Mark (M) | Refine |
| 56 | Visual references | Refine › Refs › Pictures (drop zone, role) | Refine |
| 57 | Request and apply painted edits | REQUEST ARTWORK action → brief in chat; reply arrives in the draft bar | Refine |
| 58 | Refine, compare or keep a proposal alternate | Draft bar › Adjust, Compare (hold B), ⋯ Keep as alternate | Any stage |
| 59 | Inspect a game export | Export bay (renders + metrics) | Export |
| 60 | Starting form by archetype, colouring, family | Start launchpad cards | Start |
| 61 | Trace artwork to build a character | Launchpad › Trace from artwork → Trace workbench | Start |
| 62 | Reuse a turnaround on other regions | Trace workbench / Refs › Trace › Reuse turnaround | Refine |
| 63 | Save and open form files; export options | Character switcher › Save/Open; Export inspector | Export |
| 64 | Graft a part from a saved form | Part › Build parts › Graft; outliner context menu | Refine |
| 65 | Save and revisit variations and alternates | Character switcher › Variations; draft bar ⋯ Keep | Any stage |
| 66 | Open reference studies | Start launchpad › Starters and studies | Start |

### Features that were hard to place

- **Portrait features 19, 24, 26 and 27** are multi-step image workflows with marking on two pictures. They do not fit inspector sections, so they share one **Portrait workbench** dialog, opened from Refine › Refs. The dialog keeps the live viewport visible beside the photo.
- **Trace artwork (61) and reuse turnaround (62)** are both a way to start and a refinement tool. Trace appears on the launchpad and in Refs, and both open the same **Trace workbench**.
- **Graft from a saved form (64)** needs two characters open. It lives in Part › Build parts › Graft and in the outliner context menu, and its source picker is a Combobox over the characters in the project.
- **World scale and comparison (50)** matters in Draft and again in Test. Its home is the Draft Scale tab. The scale chip in the view toolbar opens the same popover in every stage.
- **Variation brief (51)** overlaps with chat. Both send the same structured brief, carrying the draw, pictures and locked part IDs. The Variation tab's button pre-fills the prompt with that brief.
- **Posture (16)** shapes the body but belongs to motion. It lives in Test › Pose, with a shortcut row in the Draft Body tab for adults.
- **Base shape versus outfit (11)** is a view toggle that changes geometry. It is a switch in the Wear header and Shift+B. It is not a shading mode.

## 7. Keyboard and command palette

### Command palette

- **Ctrl+K** (also Ctrl+Shift+P) opens the palette, built on ui-sdk Command.
- Every command in the app is registered once, in one registry, with a label, synonyms, home breadcrumb, tier, shortcut, stage, availability rule and agent exposure level. The palette, menus, buttons and shortcuts all read the same registry. All 66 parity features are commands.
- Result groups, in order: **On the selection**, **This stage**, **Everywhere**, **Characters and files**, then **Ask the agent** as a fallback that sends the typed text to the chat.
- Unavailable commands still appear, disabled, with the reason ("Select a hand to shape fingers"). Choosing one explains how to make it available instead of doing nothing.
- `>` filters commands, `@` searches parts and selects the one you pick, `#` searches characters, variations and alternates, and `?` searches help.

### Shortcuts

| Scope | Keys |
| --- | --- |
| Global | Ctrl+K palette · / focus the agent prompt (Escape returns) · Alt+1–5 stages · Ctrl+Z undo, Ctrl+Shift+Z redo · Ctrl+S save character · Ctrl+O open · Ctrl+N new (launchpad) · Ctrl+E export GLB · Ctrl+L library · F6 cycle regions (top bar → rail → viewport → inspector → console) · ? shortcut sheet |
| Tools | Q select · G move · R rotate · S scale · P pull · D draw · M mark · K cage |
| View | F focus selection or whole character · Escape clear selection or close the top popover · V cycle Studio, Clay, Silhouette · hold Shift+V silhouette peek · 1 front · 2 side · 3 back · 4 three-quarter · H handles · J joints · O outliner · I inspector |
| Selection | Shift+D duplicate branch · Ctrl+M mirror · Delete remove (undoable) · L keep shape lock · Shift+F10 or the Menu key opens the selection chip menu |
| Moves | Ctrl+R shuffle (with the current scope) · Ctrl+D draw variation · Ctrl+G generate coat · Space play or pause · , and . step a frame · Ctrl+Shift+R review renders |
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

The presence chip opens a Popover with the connection, the permission summary, and Pair or Disconnect. Pairing, Disconnect and policy are yours only.

| Level | What the agent can do | How it shows | Your action |
| --- | --- | --- | --- |
| **Look and point** (free) | Turn the camera, select, highlight, pin notes, read selection, tool, camera and preview, and see the live viewport image | Magenta: pointer, highlight glow, pins, Agent lane dots, "Claude has the camera" banner | None needed. Any input takes over |
| **Draft** (you accept) | Propose geometry, surface, garment, pose or artwork changes | Amber: hatched ghost in the viewport, draft bar, changed values in the inspector, hatched mark on the timeline | Accept, Adjust or Discard. Hold B to compare. ⋯ Keep as alternate |
| **Yours only** (invisible) | Nothing. Accept, agent policy, pairing, files (save, open, export writes), undo and redo are not in the agent's tool list or its view of the UI | A cyan "only you" lock mark on these controls, explained in the presence popover | They work exactly as they do with no agent paired |

- **The agent always sees the live window.** There is no sharing switch. While connected, the agent reads the live selection, camera, tool and preview and can capture the viewport image.
- **Your input always takes over.** A pointer down, wheel or key in the viewport cancels an agent camera move on the same frame, and your selection replaces the agent's. The agent receives a takeover event. The banner changes to a one-time toast, "You have the camera", and the agent waits until you stop interacting, for at least 1.5 seconds, before pointing again.
- **ui-sdk agent tooling.** The agent reaches controls through ui-sdk snapshot and act steps on the named controls and on the component labelled "Viewport", relayed by the host's session tools. Yours-only controls carry `data-agent-hidden`, so they never appear in the agent's view and any step aimed at them is refused. A character edit the agent makes through a control becomes the agent's proposal, never your edit.

### Drafts

- Drafts arrive in the viewport as an amber hatched ghost over the current shape. The draft bar takes the action deck's place, and the inspector pins a **Draft · n changes** section at the top with before → after values in monospace. Locked parts are listed as untouched.
- **Accept** records one History revision attributed to the agent, accepted by you. **Adjust** opens the chat with the draft attached, and a refined reply replaces it. **Discard** removes it. The ⋯ menu offers *Keep as alternate* and *Compare side by side*.
- A new draft replaces the pending one. There is never more than one draft or ghost at a time.
- If a draft changes a part you locked with *Keep shape in AI edits*, the bar says so in danger red, and Accept requires a second confirmation.
- Artwork requests (painted edits, turnaround repaints) use the same path. **Request artwork** opens a brief composer in the chat drawer with the selected regions, pictures and draw. The reply arrives as a draft with its credit and licence fields.

### Pins, chat and activity

- **Pins** are numbered magenta markers anchored to a part ID and a local point, so they follow motion and camera changes. Each pin's note card links to the chat message that made it. You can dismiss, reply to or convert a pin into a Mark location. Pins last for the session only and are never saved with the character.
- **Chat** is a drawer that grows up from the console prompt. Agent actions appear inline as monospace log lines ("turned camera → Side"). References to pins, drafts, locked parts and revisions are chips that highlight their target when hovered.
- **The timeline** replaces History and the activity strip. The **Edits** lane shows revisions: cyan squares for yours, magenta diamonds for agent revisions you accepted, and a hatched amber block for the pending draft. The **Agent** lane shows non-mutating actions as hollow magenta dots. Hover shows details, clicking an activity replays its camera, and clicking a revision opens restore. An author filter (Everyone, You, Agents) and the full list are on demand.

## 9. Design tokens

### Colour

Contrast ratios are measured against `--bg` (#080c0b) and the raised `--s2` (#151d1a). Text must reach 4.5:1. Control edges, focus rings and state fills must reach 3:1.

| Token | Hex | Meaning | vs bg | vs s2 |
| --- | --- | --- | --- | --- |
| `--phosphor` | #4dff9a | Go: active stage, primary move fill, on states, success | 15.07 | 13.16 |
| `--you` | #38e2ff | The person: your selection, your edits, focus ring, yours-only marks | 12.63 | 11.03 |
| `--agent` | #ff5cdb | The agent: presence, pointer, pins, chat, activity | 7.31 | 6.38 |
| `--draft` | #ffc53d | Pending: draft ghost (hatched), draft bar, changed values | 12.46 | 10.88 |
| `--danger` | #ff5f52 | Destructive: discard, remove, locked-part conflicts | 6.57 | 5.73 |
| `--text` | #ecf4f0 | Primary text | 17.57 | 15.35 |
| `--text-2` | #adbdb6 | Secondary text and labels | 10.05 | 8.78 |
| `--text-3` | #8a9c95 | Tertiary text, hints, key labels (5.20 on s3) | 6.81 | 5.95 |
| `--edge` | #657a71 | Borders of inputs, selects, sliders, switches (3.27 on s3) | 4.29 | 3.74 |
| `--on-bright` | #04120a | Text on bright fills: 14.68 on phosphor, 12.31 on you, 7.12 on agent, 12.14 on draft, 6.40 on danger | n/a | n/a |
| `--ink` | #000000 | Comic ink outlines and hard shadows (16.09 against phosphor) | n/a | n/a |

Neutrals: `--void` #040605 (page), `--bg` #080c0b (app), `--s1` #0e1412 (panels), `--s2` #151d1a (controls), `--s3` #1e2925 (hover, pressed), `--line` #26332e. `--line` is 1.42:1 and is decorative. It is used only for dividers and the resting borders of rows whose text already identifies them. It is never the only indicator of a control's boundary or state.

Rules: each colour has one meaning, and no colour is the only signal. Agent items also use the diamond shape, drafts use hatching, yours-only items use a lock, and danger uses an outline style. Selected states change fill or weight at 3:1 or more, never by a faint tint alone. Character paint in the viewport is exempt, but the selection outline (cyan, dotted with glow) and agent highlight (magenta glow) must hold 3:1 against both the dark viewport and the typical skin, fur and cloth values. The silhouette turnaround uses #0b1310 on #d9e4df (14.45:1).

ui-sdk mapping: `--ui-background` = `--s1`, `--ui-foreground` = `--text`, `--ui-muted` = `--s3`, `--ui-muted-foreground` = `--text-3`, `--ui-border` = `--line`, `--ui-input` = `--edge`, `--ui-primary` = `--phosphor`, `--ui-primary-foreground` = `--on-bright`, `--ui-destructive` = `--danger`, `--ui-ring` = `--you`, `--ui-ring-border` = `--you`, `--ui-radius` = 4px, `--ui-spacing` = 4px, `--ui-font-sans` = Barlow, `--ui-font-mono` = JetBrains Mono. Set `color-scheme: dark`. This concept is dark only.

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
- **Ink:** 2 px edges on tier 2, 3 px ink outline on tier 1. Hard black offset shadows of 2 px on tier 2, 5 px on tier 1, and 6 px on the draft bar and drawers. Tier 1 fills are cel-shaded, with the top 44% lighter by a hard stop. Primary moves get a phosphor glow of 18 px blur at 35%.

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

`prefers-reduced-motion: reduce` turns off the scan sweep, glitch, pulse and ink wipes; panels appear at once. Agent camera moves become cuts with a 120 ms crossfade, and the presence pulse becomes a static ring. Hatching stays, because it carries meaning.

Use `data-workshop-motion="camera-crossfade"` on the camera overlay for the reduced-motion crossfade.

### Styling within the CSP

Keep `<meta property="csp-nonce" />` in the renderer head. The empty marker tells ui-sdk to use constructed stylesheets for its behavior rules under `style-src 'self'`.

The renderer CSP is `style-src 'self'`, so markup carries no `style` attributes. All styling targets ui-sdk `data-slot` and state attributes (`data-pressed`, `data-selected`, `data-open`, `data-highlighted`), plus app attributes: `data-stage` on the root, `data-author="person|agent"` on timeline marks and messages, `data-state="draft"` on drafted controls, and `data-agent-sees` on tools. Positions that follow the 3D view, such as pins, the agent pointer and the selection chip, are set as CSS custom properties through the CSSOM (`element.style.setProperty('--x', …)` from a ref). That is not an inline style attribute, so the CSP allows it. Check this in the packaged build.

### Design-system checks

Run `pnpm --filter @irudd/desktop test:ui` during control edits. It checks accessible names, agent actions and cancellation, and loads the theme through Vite. Before merging changes to shared styles, fonts or the renderer CSP, run `pnpm --filter @irudd/desktop build` and `pnpm --filter @irudd/desktop qa:design-system`. The Electron gate uses the built window's CSP to verify local fonts, keyboard interaction, reduced motion and a rendered frame. `pnpm check:bundles` also checks the built CSP. [Font sources and notices](../licenses/workshop-fonts.md).

## 10. Open questions for you

1. **Partial accept.** Should you be able to accept some changes in a draft and discard others? The inspector diff could support per-row checkboxes.
2. **Export as a file action.** Writing a GLB to the library counts as files and is yours only in this proposal. Should the agent still be able to run the game inspection renders by itself?
3. **Implicit stage moves.** Is moving from Start to Draft after creating a character welcome? Should opening an exported character land in Refine, or always in the stage you last used?
4. **Agent-suggested stages.** Is the magenta rail dot plus a clickable suggestion chip enough, or would you like the agent to be able to switch stages after you allow it once?
5. **Library placement.** A view under Export (proposed), or its own window you can keep open on a second screen next to the workshop?
6. **Type and brand.** Is Bungee for moves and stage names the right voice? Would you rather have a custom logotype with a quieter display face?
7. **Smaller screens.** What is the smallest window you work in? Below 1280 px the inspector overlays the viewport; below 1024 px the console would merge into one row.
8. **Human and creature tabs.** Is it acceptable that Draft shows **Body plan** for creatures and **Body** for adults and hybrids, or should both use one tab name?
9. **Dark only.** Is a dark-only theme fine, or do you need a light theme for daylight work or print checks?
