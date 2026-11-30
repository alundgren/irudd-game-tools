# Irudd Workshop design system

The design system describes how the workshop's interface looks and behaves, independent of any one screen. It applies to every screen, including those not built yet. The [area documents](areas/index.md) describe each part of the window in terms of these rules, and the [journeys](journeys.md) follow people through them.

| Document | Look here for |
| --- | --- |
| This page | Principles, foundations (spacing, layout, alignment, grouping, hierarchy, type, icons, colour, depth and layers, responsive layout, motion) and the visual-strength ladder |
| [Components](components.md) | One contract per shared control: when to use it, what to use instead, anatomy, states and keyboard |
| [Patterns](patterns.md) | How components combine: overlays, feedback, empty states, selection, agent presence, the inspector, the viewport HUD, tools and action areas |
| [Writing](writing.md) | Casing, labels, verbs, messages and the glossary |
| [Accessibility](accessibility.md) | Keyboard and focus, names, contrast, zoom and announcements |
| [Reviewing UI](reviewing.md) | The order of passes, measured checks, screenshot review and the report format |

## How to read an item

Each item has an ID, a type, one statement and a check.

- **Rules** are axioms. Breaking one is a defect.
- **Guidelines** are the default. They say what to weigh, and a departure from one needs a stated reason in the change that departs.
- **Check** says how to confirm the item: a measurement of the rendered layout or DOM, or a question for visual review. "Measure" means reading `getBoundingClientRect()`, computed styles or the accessibility tree from the real rendered window or the storybook, never the source.

Items state principles. Examples show one application and never limit an item to that case.

## Principles

1. **The character is the brightest thing on screen.** Neutral surfaces and small, muted colour let its own colours read true.
2. **Emphasis matches rank.** The eye lands on the next step first and on settings last.
3. **Shape tells people what a thing does.** Raised can be pressed, inset holds a value and flat is information.
4. **Things that look alike act alike.** One look, one behaviour, one meaning, everywhere.
5. **Keep the work in view.** Floating UI never covers the character, the primary action or the control in use.
6. **Nothing important disappears on its own.** A situation that needs a decision stays on screen until it is resolved.
7. **People can always tell why.** When a command can't run, the screen says what would make it run.
8. **Each colour means one thing.** Every meaning also has a signal that doesn't depend on colour.
9. **Familiar before novel.** Controls follow the conventions of desktop creative tools and the platform. The style changes how they look, never how they work.

## The style

The workshop is dark, playful and comic-ink. Surfaces are neutral near-black, with one muted accent and the person and agent role colours. Bungee display type, ink outlines, hard offset shadows and a painted, cel-shaded 3D look carry the character of the product. Every item below works within this style. A change keeps it, and never trades it for a generic look.

## Foundations

### Spacing

| Kind | Tokens and values |
| --- | --- |
| Spacing | A 4 px grid: `--space-1` 4, `--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-6` 24 and `--space-8` 32 px. Gaps inside a control may use 2 px steps |

Spacing has roles. Pick the role first, and the role decides the step.

| Role | Use this token | Resolves to | Between or around |
| --- | --- | --- | --- |
| Row gap | `--space-1` | 4 px | Rows of one property grid, list, tree or menu group |
| Control padding | `--control-padding` | `--space-2` (8 px) | Each inline edge of a compact control and its content |
| Item gap | `--item-gap` | `--space-2` (8 px) | Related controls, and a label and its field |
| Panel padding | `--panel-padding` | `--space-3` (12 px) | The content of a panel, card, menu or popover and its edge |
| Viewport inset | `--space-3` | 12 px | A floating viewport overlay and the viewport edge it anchors to |
| Group gap | `--group-gap` | `--space-4` (16 px) | Groups with different purposes inside one section |
| Section gap | `--space-6` | 24 px | Sections of a panel or page |

- **SP1 · Rule.** Every padding, margin, gap and inset uses a spacing token: a role token where one exists, otherwise a step of the scale. Steps of 2 px appear only inside a control. *Check:* lint the renderer stylesheets for `padding*`, `margin*`, `gap`, `inset` and `top/right/bottom/left` values that are not tokens.
- **SP2 · Rule.** Gaps grow with distance in meaning: row gap and control padding < item gap < group gap < section gap. *Check:* in each shared component and panel, every gap maps to its role.
- **SP3 · Rule.** The gap between groups is at least twice the largest gap inside them. *Check:* measure, per panel, the smallest gap between groups against the largest gap within a group.
- **SP4 · Rule.** A heading sits closer to what it labels than to what precedes it. The space above is at least twice the space below. *Check:* measure both gaps for every heading.
- **SP5 · Rule.** Content clears each edge of its panel, card, menu or popover by at least the panel padding, with room for borders, focus outlines and hard shadows. Each nested surface has its own inset. *Check:* measure the distance from every text and control box to its container's inner edge.
- **SP6 · Rule.** A container's insets are symmetric: start equals end and top equals bottom, within 1 px. A title row may add space below the title. *Check:* measure the four insets of each container.
- **SP7 · Rule.** Every element uses `box-sizing: border-box`, so a stated size includes its padding and border. *Check:* read the computed `box-sizing` of the shared controls.
- **SP8 · Guideline.** Space siblings with `gap` on the parent and insets with `padding`. Shared components set no outer margin, so they fit anywhere they are placed. *Check:* the root rule of each shared component has no `margin`.
- **SP9 · Guideline.** In a compact window, layout gaps may drop one step of the scale. Token values never change by window size. *Check:* the theme declares each token once, outside any media query, and the compact screenshots still pass SP3.
- **SP10 · Rule.** A floating container fits its content. A chip, popover, menu or card is as large as its content plus its padding, with no empty run beside the last child. Only docked regions take their size from the layout. *Check:* for each floating container, the space between its last child and its edge equals its padding within 2 px.

### Layout and regions

The window has fixed regions around a flexible viewport. The [window area](areas/window.md) lists them.

| Kind | Tokens and values |
| --- | --- |
| Heights | `--size-toolbar` 30 px for toolbar controls, `--size-tab` 38 px for top-level navigation tabs and `--size-primary` at least 46 px for the primary action |

| Size | Value | Use |
| --- | --- | --- |
| Dense row | 28 px | Rows of property grids, lists, trees and menus |
| Section header | 32 px | Disclosure headers and other section headers |
| Overlay widths | 256, 320, 480 and 640 px | Menus and small popovers, popovers with fields, drawers, and dialogs |
| Prose measure | 65 characters, at most 70 | Running text in messages, descriptions, chat and help |

- **LY1 · Rule.** Fixed regions keep their size across stages, tabs and states. Only the viewport flexes, and a docked panel changes width only when the person resizes it. *Check:* measure each region's width or height in every stage at one window size. All values agree within 1 px.
- **LY2 · Rule.** The viewport keeps the largest share of the window. It is never narrower than the inspector, and in an editing stage it covers at least 55% of the window at 1440 × 900. *Check:* measure the viewport and inspector rectangles at each supported size.
- **LY3 · Rule.** A panel's title, header and tab strip stay in place while only its body scrolls. *Check:* scroll the body 500 px. The header and tab strip keep their `top` within 1 px.
- **LY4 · Guideline.** In a long scrolling panel, a section's header sticks to the top of the scroll area while its section is in view. *Check:* scroll halfway through an open section. Its header stays pinned under the tab strip.
- **LY5 · Rule.** Rows of one kind share one height, and sibling cards in one row or grid share one width and one height. *Check:* measure sibling rows and cards. Heights and widths agree within 1 px.
- **LY6 · Guideline.** Dense rows use the dense row height, and section headers the section header height. A larger card is for a choice that needs a title and a description. *Check:* measure row heights in panels, lists, trees and menus.
- **LY7 · Guideline.** Running text stays within the prose measure. *Check:* every element that holds prose has a `max-width` of 70ch or less.
- **LY8 · Guideline.** A large content area, such as a launcher, player or dialog, has a maximum width and centres as one block rather than stretching. *Check:* review a 1920 × 1080 screenshot. The block keeps its width.
- **LY9 · Guideline.** An overlay takes one of the overlay widths and fits its content. *Check:* each overlay's computed width equals one of the overlay widths, or its content width when narrower.
- **LY10 · Rule.** A region with nothing to show collapses, or shows an empty state that says what goes there. It never leaves a blank column. *Check:* no visible region 40 px or wider is without visible children in any stage.
- **LY11 · Rule.** A hidden panel leaves a visible, focusable handle at its edge that brings it back. *Check:* hide each panel. A handle with a name and a tooltip giving its shortcut remains.
- **LY12 · Rule.** Anchors stay put. The main moves, the navigation, and each panel's title, close and back controls keep the same slot across stages and states. *Check:* measure the centre of the primary action and of each panel's title and close control in every stage. Each agrees within 1 px at one window size.
- **LY13 · Guideline.** Navigation and tools sit at the start of the window, the work in the middle and supporting detail toward the end. *Check:* review the layout's reading order from the start edge.
- **LY14 · Guideline.** A bar that holds several kinds of content, such as a status bar, has fixed zones. Each item keeps its slot when the others change. *Check:* measure each item's position across stages and states.
- **LY15 · Guideline.** The workshop runs at one compact desktop density. Panels may be dense, but the window keeps open space around the character. Viewport overlays cover less than a quarter of the viewport in the default state. *Check:* measure the overlay area against the viewport area in each stage.

### Alignment

- **AL1 · Rule.** List rows, menu items, disclosures, form labels, body text and groups of text actions align to the inline start. *Check:* computed `text-align` is `start` for these roles, and their text starts share one edge per indent level.
- **AL2 · Guideline.** Centre only short, single-line, self-contained content: a button label, an icon in a square button, a dialog title or an empty state's heading. *Check:* review every element with centred content that holds more than one line or more than one item.
- **AL3 · Rule.** A command button centres its visible content group horizontally and vertically within 1 px. This includes full-width buttons and busy states. *Check:* measure the content box centre against the button centre.
- **AL4 · Rule.** Controls in one row share a centre line, and text in one row shares a baseline. *Check:* measure single-line controls in each row. Centres agree within 1 px, and text baselines within 1 px.
- **AL5 · Rule.** Everything in a panel aligns to a few shared edges: the panel inset, the label column, the value column, the trailing column and indent steps. *Check:* collect the start x of every text and control in a section. There are at most four distinct values plus one per indent level, each within 1 px.
- **AL6 · Rule.** Leading icons and chevrons in a list sit in one fixed-width column. A row without one keeps its text on the same start edge. *Check:* measure label starts across rows with and without a leading glyph.
- **AL7 · Rule.** Trailing content, such as shortcuts, counts, values and row actions, pins to the inline end on one shared edge. When the row wraps, it aligns to the first line. *Check:* measure the end edges of trailing items in a list. They agree within 1 px.
- **AL8 · Rule.** Each level of a hierarchy indents by one fixed step: the width of the leading chevron or icon column plus the item gap. *Check:* each row's name starts at the base plus its level times the step.
- **AL9 · Rule.** Numbers align to the inline end of their field or column, so digits line up. *Check:* computed `text-align` is `end` for numeric values, and their end edges agree within 1 px per column.
- **AL10 · Rule.** A floating viewport overlay anchors to a viewport edge or corner by the viewport inset. *Check:* measure each overlay's distance to its anchor edges.
- **AL11 · Rule.** A group of related buttons or text actions uses one gap and one shared edge, and wraps as a whole. No line holds a single item from a group of three or more. *Check:* at each tested width, every wrapping action group shows one line, or at least two items per line.
- **AL12 · Guideline.** Optical alignment belongs to the shared icon. An icon carries any optical offset inside its own drawing, so call sites never nudge it. *Check:* no call site translates or pads a shared icon. Review play triangles, arrows and chevrons at 200%.

### Grouping

- **GR1 · Guideline.** Group with space first. Add a divider, a background step or a container only when space alone can't separate the groups. *Check:* for each bordered container, ask whether the grouping survives without the border.
- **GR2 · Rule.** Surfaces nest at most two levels deep, such as a panel holding cards or a popover holding fields. A bordered or filled box never sits inside a card inside a panel. *Check:* walk the rendered DOM and count ancestors that have a visible border or a background different from their parent's. Fail at three.
- **GR3 · Guideline.** Each level uses one grouping device: space, dividers, cards or background steps, not several at once. *Check:* review each panel for two devices doing the same job.
- **GR4 · Guideline.** Dividers separate peers. No divider sits directly under a heading or after the last item where a container edge already ends the group. *Check:* the last child of a bordered container has no bottom divider, and no divider is adjacent to a heading.
- **GR5 · Rule.** A thing that looks like a control acts like one. Static text, such as a caption, breadcrumb, hint or summary, never has a control edge, a raised face or a box that looks pressable. *Check:* no non-interactive element has a `--control-edge` border, a raised shadow or a pointer cursor.
- **GR6 · Guideline.** Cards hold items that differ in kind. A collection of similar items is a list. *Check:* a collection of more than about eight items of one structure renders as rows.
- **GR7 · Guideline.** A container holds one purpose. Related controls share a container, and unrelated ones don't share it just because they sit near each other. *Check:* name each container's purpose in a few words. A container that needs "and" is two.
- **GR8 · Guideline.** One job, one control. Two visible controls in one view never run the same action, except in the command drawer, Everything. *Check:* within each view, no two visible controls share a command ID.
- **GR9 · Rule.** The same structure looks the same wherever it appears. A list of sections, a group of actions or a panel header uses one treatment of containers, dividers and spacing across tabs, stages and overlays. *Check:* place matching structures from different views side by side. Their treatments agree.

### Hierarchy

The [visual-strength ladder](#visual-strength-ladder) gives the treatment for each rank.

- **HI1 · Rule.** A view has one focal point after the character: the one primary action. Nothing else in the view, including open popovers and drawers, gets the primary's colour, painted face, display type or size. *Check:* count visible, unobscured elements with a primary or painted face. The count is at most one primary face plus the current location.
- **HI2 · Rule.** A view shows no primary action until there is something to act on. Once shown, a primary that can't run stays in place, disabled with its reason. *Check:* review each view before and after the person's first choice.
- **HI3 · Rule.** Accent colour marks interaction only. Static headings, labels, section names and decoration never use it. *Check:* no text node without an interactive role has a computed colour of `--accent` or `--accent-text`.
- **HI4 · Rule.** A panel names its subject once. Headings inside it don't repeat or contradict that name. *Check:* each panel has one subject heading, and its text matches the subject shown in the context bar.
- **HI5 · Rule.** Headings inside a panel use at most two levels, and each level uses one shared heading style. A heading always heads something. *Check:* count heading levels and distinct heading styles per panel.
- **HI6 · Guideline.** De-emphasise the competition instead of raising the primary further. Secondary content takes a lower text tier, a smaller style or a lighter weight, never below its contrast floor. *Check:* review views where two elements compete for second place.
- **HI7 · Guideline.** A panel uses at most three type sizes, and a view has at most two large elements. *Check:* count distinct computed font sizes per panel.
- **HI8 · Guideline.** Inside a panel, build hierarchy with weight and text tier before size. *Check:* review size changes inside panels.
- **HI9 · Guideline.** Use one emphasis technique on a piece of text: weight, caps or text tier, not several. *Check:* review text that combines caps, bold, colour and a mark.
- **HI10 · Guideline.** Labels are a last resort. Prefer values that describe themselves, such as "Glider · 0.75 m spine", to label and value pairs. *Check:* review label and value pairs whose label adds nothing.
- **HI11 · Guideline.** Mark sections with space, using the section gap, rather than with more lines. *Check:* review dividers between sections.
- **HI12 · Guideline.** The squint test holds. Blurred, a screenshot reads in this order: the character, the primary action, the current location and then everything else. In greyscale, the primary, the current location and the selection stay distinct. *Check:* blur a screenshot by 8–12 px and convert another to greyscale, then compare the order with the ladder.

### Type

| Token | Family | Use |
| --- | --- | --- |
| `--font-display` | Bungee | Display styles: primary and move labels, section names, toast titles and screen headings. Never body copy, and never below 12 px except in the wordmark |
| `--font-ui` | Barlow | Body text, control labels, messages and chat |
| `--font-label` | Barlow Condensed 600–700, sentence case, no added tracking | Tabs, static tags and small labels |
| `--font-mono` | JetBrains Mono | Values, counts, shortcuts, captions and navigation destinations |

The fonts ship with the app. [Font sources and notices](../licenses/workshop-fonts.md).

Every piece of text uses one style from the type scale. A style bundles the family, size, line height, weight and case.

| Style | Size / line height | Family and weight | Use |
| --- | --- | --- | --- |
| Display large | 24 / 32 px | Display | Screen headings |
| Display | 16 / 20 px | Display | The primary action, and dialog and drawer titles |
| Display small | 12 / 16 px | Display | Move labels, section names and toast titles |
| Title | 16 / 20 px | UI 600 | Subject names in panel headers |
| Body | 14 / 20 px | UI 400 | Running text, messages, chat and descriptions |
| Control | 13 / 16 px | UI 400 | Control labels, field labels and menu items |
| Heading | 13 / 16 px | UI 600 | Group headings inside a panel |
| Small | 12 / 16 px | UI 400 or mono 400 | Values, counts, shortcuts, hints and captions in dense rows |
| Label | 11 / 16 px | Label 600 | Tabs, static tags and small labels |

- **TY1 · Rule.** Every font size, line height, weight and letter spacing comes from a style in the type scale. *Check:* lint the renderer stylesheets so `font-size`, `line-height`, `font-weight` and `letter-spacing` come only from type styles, and count distinct computed sizes in the window.
- **TY2 · Rule.** Body text is at least 13 px and labels at least 11 px, in the chrome as well as in panels. *Check:* the Minimum sizes check on the storybook and the window shell.
- **TY3 · Rule.** Copy is written in sentence case. Rendered capitals come only from the display family, and only on labels of three words or fewer. *Check:* lint source strings for title case and all caps, and confirm no element outside the display styles has `text-transform: uppercase`.
- **TY4 · Rule.** Display type is used only for short labels and headings, never for sentences, values, fields, menu items or body copy. *Check:* no element in a display style holds more than three words or a number.
- **TY5 · Guideline.** Multiline text has a line height of 1.25–1.45, and single-line labels in fixed-height controls 1.0–1.25. *Check:* compute line height over font size for multiline text.
- **TY6 · Guideline.** Use three weights at most: regular for labels and text, semibold for headings and bold for a specific meaning. Avoid light weights on dark surfaces. *Check:* count distinct computed `font-weight` values.
- **TY7 · Rule.** Numbers that change or that align in a column use tabular figures: values, counts, timers, readouts and coordinates. *Check:* numeric elements use the mono family or `font-variant-numeric: tabular-nums`.
- **TY8 · Rule.** A live value reserves the width of its longest value, so its neighbours never move while it changes. *Check:* drag a value from its minimum to its maximum. No sibling box moves.
- **TY9 · Rule.** A number never breaks from its unit, a time never breaks from its AM or PM, and a key never breaks from its modifier. *Check:* formatters emit a no-break space between a value and its unit, and these strings never wrap at the narrowest supported width.
- **TY10 · Rule.** Labels on buttons, chips, tabs and menu items never truncate or wrap. Shorten the label or give the control room. *Check:* in the storybook and window shell, every control label has `scrollWidth ≤ clientWidth` and one line.
- **TY11 · Rule.** Text truncates only where the full text stays reachable, through a tooltip and the accessible name. Headings, labels, errors and notifications never truncate. *Check:* every element with `text-overflow: ellipsis` has a tooltip and its full text in its accessible name.
- **TY12 · Guideline.** A description wraps to at most two lines before it truncates at the end. A name whose ending tells items apart truncates in the middle. *Check:* review descriptions and names at the narrowest supported width.
- **TY13 · Guideline.** Headings and short descriptions don't end on a lone short word. Headings use `text-wrap: balance` and short paragraphs `text-wrap: pretty`. *Check:* the global styles apply both, then review screenshots.
- **TY14 · Rule.** Text over the 3D scene has a backing: a neutral plate at least 90% opaque, or an ink outline. It reaches 4.5:1 against white, mid-grey and saturated scene colours. *Check:* render each overlay text over white, mid-grey and saturated red, and measure its contrast against the worst sample.
- **TY15 · Rule.** Decoration looks different from data. Decorative text and glyphs are hidden from assistive technology and use a style that no real label uses. *Check:* decorative text has `aria-hidden` and none of the type styles above.
- **TY16 · Guideline.** Text rows stay horizontal. Only decorative display layers may tilt, and every row in a list shares one start edge. *Check:* no text node with an accessible role has a rotation transform.

### Icons

| Size | Value | Pairs with |
| --- | --- | --- |
| Small icon | 16 px | Control, Small and Label text |
| Medium icon | 20 px | Body and Title text, and tools in the tool rail |

- **IC1 · Rule.** Every icon comes from the one shared SVG set through the shared icon component, drawn on its grid with one 1.5 px stroke. No text character or emoji stands in for an icon. *Check:* lint renderer markup for geometric and dingbat code points in text, and confirm the icon component accepts only names from the set.
- **IC2 · Rule.** An icon renders at the small or medium icon size, chosen by the text it sits beside. *Check:* computed icon widths are 16 or 20 px.
- **IC3 · Rule.** An icon beside text centres on the text's first line. *Check:* the icon centre is within 1 px of the first line box centre.
- **IC4 · Rule.** In an icon-only button, the icon is 16–20 px inside a square hit area at the toolbar height or larger. *Check:* measure icon size over button size. It is between 0.5 and 0.7.
- **IC5 · Rule.** One icon has one meaning everywhere, and one function has one icon. An icon never imitates another control, such as a switch track, a checkbox or a radio button. *Check:* keep a registry of icon names and their meanings. Each name appears in one meaning, and each command uses one icon.
- **IC6 · Rule.** Reserved marks stay reserved. The diamond is the agent, and the corner brackets are the selection. Neither is a bullet, a category icon or decoration. *Check:* search renderer markup and icon use for diamond and bracket marks outside the agent and selection components.
- **IC7 · Rule.** Chevrons and arrows keep fixed meanings:
  - a trailing down chevron opens a menu or dropdown;
  - a leading chevron on a disclosure points to the inline end when closed and down when open, and rotates between the two;
  - a trailing arrow (→) goes to the named destination;
  - a control that opens a drawer, popover or dialog shows no chevron.

  *Check:* in the storybook, each chevron's position and direction match its component's role, and no button has a leading chevron.
- **IC8 · Rule.** Meaningful icons reach 3:1 against their surface in every state. *Check:* the Contrast check covers each icon colour on each surface and state.
- **IC9 · Guideline.** Pair an icon with a visible label. An icon stands alone only for tools and universal toolbar actions, such as undo, redo, close and more, and then has a tooltip and an accessible name. *Check:* list icon-only controls outside toolbars and the tool rail, and ask whether each is universal.
- **IC10 · Guideline.** An icon's stroke weight matches the weight of the text beside it. *Check:* review icons beside semibold and bold text.
- **IC11 · Guideline.** An off or empty state uses the slashed variant of the same icon. *Check:* review icons that change with state.
- **IC12 · Guideline.** Icons use simple metaphors, read clearly at 16 px and hold no text unless the text is the meaning. *Check:* review each icon at 16 px and 100% zoom.
- **IC13 · Guideline.** Icons are anchors, not decoration. An icon sits inline in the text colour, never in a tinted or bordered tile at the start of every row or card, unless its shape tells the items apart. *Check:* count icon tiles per view and name what each tile's shape distinguishes.
- **IC14 · Guideline.** An agent feature is labelled by what it does. A sparkle or star never marks something as AI. *Check:* lint renderer markup and icon names for sparkle and star glyphs.

### Colour

Every token is named for its role. The theme tokens hold the values.

**Neutrals** have zero chroma and step up in lightness.

| Token | Value | Role |
| --- | --- | --- |
| `--surface-deep` | #050505 | Viewport background and recesses |
| `--surface-canvas` | #0b0b0b | App canvas and input wells |
| `--surface-panel` | #131313 | Panels and drawers |
| `--surface-control` | #1c1c1c | Resting controls, cards and secondary bars |
| `--surface-hover` | #262626 | Hover and emphasis |
| `--divider` | #333333 | Decorative divider between surfaces |
| `--control-edge` | #777777 | Outline that marks a control as interactive |
| `--ink` | #020202 | Outlines, stamp text and hard shadows |
| `--text` | #e3e3e3 | Titles and labels |
| `--text-secondary` | #bebebe | Supporting copy |
| `--text-hint` | #a1a1a1 | Hints and disabled reasons |
| `--paint-light`, `--paint-shade` | #e4e4e4, #020202 | Tints for painted highlights and shade only |

#### Colours with meaning

| Token | Value | Meaning | Paired signal |
| --- | --- | --- | --- |
| `--accent`, `--accent-fill`, `--accent-text` | #7daad1, #749abb, #95bcdf | Interaction: the primary action, checked and pressed states, the current-location marker and focus | Raised primary shape, check mark, indicator position or focus outline |
| `--person` | #8bcfad | The person and the shared selection | Circle mark and "You"; for the selection, corner brackets and a count |
| `--agent` | #cb9fd1 | The agent and its presence | Diamond mark and the agent's name |
| `--draft` | #dec98a | Pending drafts and caution | Hatching, a "Draft" label or a "!" icon |
| `--danger` | #e3928b | Errors and destructive actions | "×" icon or a destructive verb |

`--on-accent` (#081018) is text on accent fills and identity stamps.

- **CO1 · Rule.** Styles use the theme tokens. Raw colour values appear only in the theme. A style may mix tokens with each other or with `transparent`. *Check:* Tokens only.
- **CO2 · Rule.** Text reaches 4.5:1 against its surface. Control edges, focus outlines, the selection outline, state cues and meaningful icons reach 3:1 against their neighbours. Ratios are not rounded, and character paint is exempt. *Check:* Contrast.
- **CO3 · Guideline.** Small primary text aims for 7:1 on its surface. 4.5:1 is the floor for supporting and hint text. *Check:* the Contrast check reports `--text` on each surface.
- **CO4 · Rule.** Colour is never the only signal. Each colour role appears with its paired signal, and a small coloured dot or bar always has a text or shape partner in its row. *Check:* Required states, plus a review under deuteranopia and protanopia simulation.
- **CO5 · Rule.** Panels, cards, bars, menus, dialogs and toasts use neutral surfaces. Hue appears only in marks, edges, indicators and the primary face. *Check:* Neutral surfaces.
- **CO6 · Rule.** Each colour role has one meaning. A new role needs a written meaning, a paired signal and a place in the contrast check. *Check:* review new tokens against this table.
- **CO7 · Guideline.** Keep the accent for interaction: the primary action, checked and pressed states, small selection cues and focus. Keep saturated roles to small areas: the primary face, indicators, strokes up to about 5 px, identity marks and icons. *Check:* list every element that uses a saturated role and its size.
- **CO8 · Guideline.** A role colour used as text is its light text tint. A saturated fill carries `--on-accent` text. *Check:* the Contrast check covers each text and fill pair.
- **CO9 · Guideline.** Browser surfaces follow the theme: text selection, the caret, native accent colour and scrollbars. *Check:* the computed `::selection`, `caret-color`, `accent-color` and `scrollbar-color` resolve to tokens.

### Depth and layers

Depth tells people what a thing is.

| Depth | Means | Look |
| --- | --- | --- |
| Raised | Clickable | `--control-edge` outline, a hard `--ink` offset shadow and a light bevel. Hover brightens the face and deepens the shadow while the control stays in place. Press pushes the face into its shadow |
| Inset | Holds a value | A `--surface-canvas` well with an inner ink shadow. Inputs, slider tracks, switch troughs, segmented controls and checkboxes |
| Flat | Static | Text and tags with no container. Underlined text is the one flat thing that is clickable |

**Painted faces** are reserved for the top two rungs of the ladder. They have diagonal bands of highlight, base and shade, uneven ink outlines and the largest shadows. Panel frames have thick inked edges and hard shadows, and large frames add a painted rim. Section headers use neutral painted bands.

| Kind | Tokens and values |
| --- | --- |
| Radii | `--radius-control` 5, `--radius-panel` 7, `--radius-drawer` 9 and `--radius-pill` 999 px. Painted parts use the uneven `--radius-ink` and `--radius-ink-large` |

Layers stack in one order. A higher layer is never darker than what it covers.

| Layer | Order | Holds | Surface and shadow |
| --- | --- | --- | --- |
| Base | 0 | Window regions and the viewport scene | Region surfaces, panel frame shadows |
| Viewport overlays | 100 | Caption, view controls, selection chip, pins, handles and hints | Panel surface or a flat ink-outlined label |
| Bars and drawers | 200 | Action deck, transport bar, draft bar, progress strip and drawers over the viewport | Panel surface, panel frame shadow |
| Popovers and menus | 300 | Menus, dropdown lists and popovers | Panel surface or lighter, ink outline and the largest hard shadow |
| Toasts | 400 | Toasts in their reserved region | Control surface, ink outline and hard shadow |
| Scrim and modal | 500 | The scrim, dialogs and the command drawer | Panel surface over a scrim |
| Tooltips | 600 | Tooltips | Control surface, ink outline |

A popover opened from inside a dialog stacks within the dialog's layer.

- **DE1 · Rule.** Depth matches function. Clickable things look raised, or underlined for tertiary text actions. Things that hold a value look inset, and things that aren't clickable look flat. *Check:* Shared controls only, plus review.
- **DE2 · Rule.** Shadows are hard `--ink` offsets. Blurred shadows, glows, glass and backdrop blur are never used. *Check:* Tokens only, and no `backdrop-filter` in the renderer.
- **DE3 · Rule.** Stacking order comes only from the layer scale. *Check:* every `z-index` in the renderer stylesheets equals one of the layer orders.
- **DE4 · Rule.** Each layer pairs one surface with one shadow, and a floating surface is never darker than the surface it covers. *Check:* compare each overlay's surface token with the surface under it.
- **DE5 · Rule.** Radii nest. A child inset by *d* in a parent with radius *R* has a radius of at most *R* − *d* + 1 px, and never more than its parent. *Check:* walk nested rounded elements and compare radii and insets.
- **DE6 · Rule.** The hit area covers the whole visible element, including its painted shadow side, and the visible edge never extends past the hit area. *Check:* hit-test 2 px inside each corner of every painted face. Each returns the control.
- **DE7 · Guideline.** A scrolled region shows an edge cue, such as a divider or an inner shadow, where content is cut. *Check:* review every scroll container in its scrolled state.

### Responsive layout

| Width class | Window width |
| --- | --- |
| Compact | Below 1280 px |
| Regular | 1280–1679 px |
| Wide | 1680 px and wider |

When the window narrows, things give way in this order:

1. Decorative text, such as stage numbers.
2. Long names in the header truncate, with a tooltip.
3. Toolbar labels become icons with tooltips.
4. Secondary controls move into an overflow menu.
5. Docked panels shrink to their minimum widths.
6. The viewport shrinks to its minimum width.

- **RS1 · Rule.** The window enforces its minimum size of 1024 × 700, the smallest supported layout. *Check:* the main window options set `minWidth` and `minHeight`, and a smaller size can't be reached.
- **RS2 · Rule.** As the window narrows, things give way in the collapse order. *Check:* compare screenshots at 1440, 1280, 1152 and 1024 px wide with the order.
- **RS3 · Rule.** Chrome text in the header, tabs and status bar truncates with a tooltip rather than wrapping, so chrome height stays fixed. *Check:* measure header, tab strip and console heights at every tested width.
- **RS4 · Rule.** Floating viewport overlays rearrange when the viewport narrows. They shrink, collapse to icons or stack, and never overlap each other. *Check:* the overlay intersection measurement from [reviewing UI](reviewing.md#measured-checks) at 1024 px.
- **RS5 · Rule.** The window never scrolls horizontally at any supported size. *Check:* at the minimum size, the root's `scrollWidth` equals its `clientWidth`.
- **RS6 · Guideline.** Responsive styles use the width classes, not one-off widths. *Check:* lint media and container queries for widths other than the class boundaries.
- **RS7 · Guideline.** At large widths, docked panels keep their widths and the extra space goes to the viewport. *Check:* the inspector's width at 1920 px equals its width at 1440 px.

### Motion

| Token | Duration | Use |
| --- | --- | --- |
| `--motion-fast` | 120 ms, ease-out | Hover, press and toggle |
| `--motion-base` | 200 ms | Popovers, tabs and chips appearing |
| `--motion-camera` | 450 ms, ease-in-out | Camera moves, interrupted by the next input |

Under `prefers-reduced-motion: reduce`, durations drop to zero, camera moves become short crossfades and the presence pulse becomes a static ring.

- **MO1 · Rule.** Animation never delays a response to input or moves layout during a drag, and it follows `prefers-reduced-motion`. *Check:* Reduced motion.
- **MO2 · Rule.** A transition names the properties it animates and uses a motion token. Only `transform`, `opacity` and colours animate, never `all`, size or position. *Check:* lint every `transition` and `animation` declaration.
- **MO3 · Rule.** Hover changes colour, surface or shadow, never size or position. *Check:* no `:hover` rule sets `transform: scale` or changes position.
- **MO4 · Rule.** Only live things loop: the agent's presence pulse while it works, and progress indicators. *Check:* every infinite animation belongs to one of these.
- **MO5 · Rule.** Nothing animates in on mount by habit, and switching views never shows a blank or flashing frame. *Check:* capture three frames after each stage switch. None is blank.

## Visual-strength ladder

Emphasis follows rank, from strongest to quietest.

| Rung | Elements | Treatment |
| --- | --- | --- |
| 1. Primary action | The one next step, such as Create or Accept draft | Painted accent face, 3–6 px ink outline, 8 × 10 px shadow, the Display style and the largest size |
| 2. Current location | The selected top-level navigation tab | Painted `--surface-hover` face, strong ink outline, 5 × 6 px shadow and an accent underline |
| 3. Navigation and secondary actions | Other navigation tabs, secondary buttons, cards and other moves | `--control-edge` outline, `--surface-control` face and a 1 × 2 to 4 × 5 px shadow |
| 4. Toolbar controls | Camera and display options, tools, media transport, the command drawer, Undo and Redo | 1 px edge, `--surface-panel` face, 1 px shadow, the Control style and toolbar height |
| 5. Tertiary text actions | Reset seed, Restore view and Discard draft | Underlined text with no face. Hover and focus add an outline |
| 6. Static text and tags | Labels, tags and the subject name | Plain or condensed text with no container |

- **LD1 · Rule.** Painted faces appear only on rungs 1 and 2. *Check:* count elements with a painted face that are neither the primary action nor the current location. The count is zero.
- **LD2 · Guideline.** Give each element the rung its decision deserves. Rank follows the size of the decision, not how often it is used. Undo is used constantly but is a quiet control, and Export is used rarely but is a move. *Check:* for each element, name the decision it stands for and compare its rung.
- **LD3 · Guideline.** Controls beside the primary in one action group share one height from the height tokens, and their centres align with the primary's. *Check:* measure heights and centres in each action group.
