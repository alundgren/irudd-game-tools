# Reviewing UI

This guide is for anyone building or reviewing a change to the interface, whether a person or an agent. It sets the order of work, the measurements to take, how to look at screenshots and how to report. Items follow the [design system's](design-system.md#how-to-read-an-item) rule and guideline split, and each says how to check it.

## Before changing anything

- **RV1 · Guideline.** Decide how much a view needs before planning edits: heavy (its structure is wrong), light (its structure works and details need fixing) or healthy (leave it alone). A light change keeps the layout, palette and type. *Check:* the change description names the triage for each view it touches.
- **RV2 · Rule.** A frequently used control keeps its place, name and meaning. Moving, removing or renaming one is an owner decision. *Check:* compare the controls in the [area documents](areas/index.md) before and after the change. Each move or rename names the approval.
- **RV3 · Rule.** Adding a dependency, changing navigation or changing the visual identity is an owner decision. *Check:* the change description lists any of these with the approval.
- **RV4 · Rule.** A visual pass changes styles, components and copy only. It doesn't change behaviour, data flow or what the agent can do. *Check:* the diff of a visual pass touches only stylesheets, shared components, copy and their tests, or says why not.
- **RV5 · Guideline.** Fix in this order: theme tokens, then shared components, then screens. *Check:* a fix to a screen that a token or shared component could make names why it doesn't.

## The order of passes

Build and review in this order. Each pass assumes the earlier ones are settled.

1. **Structure.** Regions, grouping, nesting depth, what is a list and what is a card, and which surface each thing uses.
2. **Spacing.** Roles, insets, gaps between items, groups and sections.
3. **Alignment.** Keylines, centre lines, start and end edges, columns and indentation.
4. **Type.** Styles from the scale, case, truncation and wrapping.
5. **Icons.** The shared set, sizes, meanings, chevrons and reserved marks.
6. **States.** Every state of every control, disabled reasons, empty, loading and error.
7. **Words.** Verbs, terms, raw values and messages.
8. **Motion.** Durations, reduced motion and what loops.

- **RV6 · Guideline.** Work through the passes in order across the whole view, and finish one before starting the next. *Check:* the change description or review report follows the pass order.
- **RV7 · Guideline.** Remove before adding. A fix usually reduces containers, colours, captions and copy. *Check:* count bordered containers, tinted surfaces and captions per view before and after. The count is the same or lower, or the change says why.
- **RV8 · Rule.** A fix makes the view look more like this product, never like a generic interface. *Check:* the cover-the-logo and neighbour questions below.

## Measured checks

Measure the rendered window or storybook, never the source. Take each measurement at 1024 × 700 and 1440 × 900, with each stage and each overlay open in turn.

| Measurement | Passes when | Items |
| --- | --- | --- |
| Overlay intersection | No open transient overlay intersects another overlay, a persistent floating control or its own trigger, and each lies inside the workspace | OV1, OV3, OV4, RS4 |
| Primary reachable | With each non-modal overlay open, hit-testing the primary action's centre returns the primary | OV5 |
| One focal point | At most one primary face is visible and unobscured, and painted faces appear only on the primary and the current location | HI1, LD1 |
| Nesting depth | No element has three ancestors with a visible border or a distinct background | GR2 |
| Nested radii | Each child's radius is at most its parent's radius minus the inset, plus 1 px | DE5 |
| Row centre lines | Controls in one row share a centre within 1 px | AL4 |
| Button centring | Each command button's content centre is within 1 px of its face centre | AL3 |
| Keylines | Each section has at most four start edges plus one per indent level | AL5 |
| Insets | Content clears each container edge by the panel padding, and opposite insets agree within 1 px | SP5, SP6 |
| Uniform rows | Sibling rows and cards share height, and width for cards, within 1 px | LY5 |
| Fixed regions | Each region's size agrees within 1 px across stages | LY1, IN5 |
| Type scale only | Every computed font size, line height and weight belongs to a type style | TY1 |
| Shared icons only | Every icon is rendered by the shared icon component, and no text glyph stands in for one | IC1, IC6 |
| Label size | No text is under 11 px, and no body text under 13 px | TY2 |
| Focus visible | Each focused element's outline is whole and not covered | AC8, AC9 |
| Zoom | At 200% zoom, no interactive rectangles overlap and no meaningful text is cut off | AC24 |

## Looking at screenshots

Capture fresh screenshots of the same fixed scene for every review: the same character, seed, camera, lighting, window size and animation time, with hardware rendering, after assets load. Committed screenshots may be stale. Capture at 1024 × 700, 1440 × 900 and 1920 × 1080.

- **RV9 · Guideline.** A fresh-eyes reviewer sees only the screenshots and one line about the product: "a desktop app for shaping 3D game characters with an AI agent". They get no code and no brief, and they answer the questions below. *Check:* the review report includes the fresh-eyes answers.
- **RV10 · Guideline.** Walk each changed journey as four people: someone using the app for the first time, a regular in a hurry using only the keyboard, someone at 200% zoom with a screen reader, and the agent through the workshop session. *Check:* the report names the four walks and what each found.
- **RV11 · Guideline.** Budget one look, one batch of fixes and one confirming look. *Check:* the review history shows one confirming look after the fixes.

**Questions for screenshot review**

- **Squint.** Blurred, does the eye go to the character, then the primary action, then the current stage?
- **Greyscale.** Without colour, are the primary, the current location and the selection still distinct?
- **Cover the logo.** With the wordmark hidden, does the screen still belong to this product?
- **Neighbour.** Would another character tool, asked for the same screen, produce exactly this? If so, which decision makes it ours?
- **Count the containers.** How many boxes are there, and does each one earn its edge?
- **Count the colours.** Does every hue on screen mean something?
- **Find the dots.** Does every small coloured mark have a word or shape beside it?
- **Find the task.** Where is the next step, and how many clicks away is it?
- **Look for clickables.** Does everything that looks pressable press, and does everything that presses look pressable?

Describe a direction in plain, specific words. "Clean", "modern", "sleek", "minimal" and "premium" describe nothing.

## Sweeps

Reading the rules isn't enough to find what breaks them: a reviewer finds what they look for. Run each sweep over every screenshot, one surface at a time. Write down what the sweep lists before judging it.

- **RV20 · Rule.** Every screenshot review runs all nine sweeps. A sweep that wasn't run is listed under Not checked. *Check:* the report names each sweep and what it covered.

1. **Inventory.** For each surface, list every element and name its kind: command, setting, navigation, view, status or decoration. Flag an element that looks like another kind (GR5, CM13), and a group whose members aren't all one kind (CM14).
2. **Actions.** List each surface's actions with their tier and consequence. Flag:
   - more than one action at the primary tier (HI1);
   - three or more actions at one weight with nothing to rank them, such as a stack of identical full-width buttons (HI6);
   - an action that removes access or data drawn at the same weight as its opposite (BT5);
   - a destructive or access-changing action that isn't in the danger tone, isn't set apart, or can't be undone and doesn't ask first (BT5, FB8);
   - an available action that doesn't fit the state shown (WR25).
3. **Edges and fit.** In every panel, including the inspector, the outliner and each overlay, record the x coordinate of each heading, chevron, label and value start in each group, and flag a group with more start edges than AL5 allows. Measure each container's padding on all four sides and the empty run after its last child (SP5, SP6, SP10). Compare inner and outer radii (DE5).
4. **Neighbours.** Read each title stack from top to bottom (the trigger that opened it, then the eyebrow, title, subtitle and first label), and flag any line that only restates the line before it. Then read each piece of text with the text around it: eyebrow, title, subtitle, the trigger that opened it, sibling headings and the tab name. Flag restatement (WR18) and names that read alike (WR24).
5. **Truth.** Check every status, hint, disabled reason, count and navigation prompt against what the screenshot shows (WR21, WR25, WR26). Flag two surfaces that show the same state differently.
6. **Across views.** Put the same region from each stage and tab side by side. Widths, the treatment of matching structures and the position of the same control agree (LY1, GR9, LY12).
7. **Smallest size.** At the smallest size, measure each region's share of the window and what gave way. A docked panel that keeps its full width while the viewport shrinks breaks LY2 and the collapse order. Compare what gave way and compare it with the collapse order (RS2, RS4).
8. **Platform leftovers.** Look for unstyled browser or system parts: native disclosure triangles, default underlined links, default scrollbars and focus rings (DS2, CO9).
9. **Obstruction.** For each open overlay, name what it covers: other floating UI, its own trigger, the primary action, or the character or part being worked on (OV1 to OV5, OV8).

## Reporting

- **RV12 · Rule.** Rank findings by their effect on the task: things that block or slow a task come first, then things that say something untrue, then broken or missing states, then looks. *Check:* the report's order follows these bands.
- **RV13 · Rule.** Every report has a **Worth keeping** section listing what works and should survive the next change. *Check:* the section is present.
- **RV14 · Rule.** Every report has a **Not checked** section. A check that wasn't run isn't a pass, and performance is "not profiled" unless it was measured. *Check:* the section is present and names each check left out.
- **RV15 · Rule.** "Healthy" is a valid verdict. A review never invents problems to fill the report. *Check:* each finding names the item it breaks, or the question it fails.
- **RV16 · Rule.** A finding names the item ID it breaks, the screenshot or story that shows it, and the measurement or question that found it. *Check:* each finding has all three.
- **RV17 · Guideline.** Use four severities: critical, noticeable, minor and ask first, and keep minor findings to the top eight. *Check:* count the minor findings.
- **RV18 · Rule.** A departure from a guideline, or a kept exception, is recorded with its reason. An exception kept without a reason is a finding. *Check:* each departure in the change names its reason.
- **RV19 · Guideline.** An automated hit is evidence, not a finding. Confirm it in context before reporting it, and don't read the absence of hits as a pass. *Check:* each finding from an automated check was confirmed on a screenshot or story.

## Automated checks

These checks run locally. [Check a change](../desktop-install.md#check-a-change) and the [panel integration guide](../desktop-panels.md) list the commands and when to run them.

| Check | What it catches |
| --- | --- |
| Contrast | A text, edge, focus or state pair in the theme tokens below its ratio (CO2, IC8, AC7) |
| Tokens only | A raw colour outside the theme tokens, or a blurred shadow (CO1, DE2) |
| Shared controls only | Renderer actions without shared controls, pointer targets without an interactive role, and menu triggers that aren't the shared menu button (CM1, DE1, MN5, AC15) |
| Disabled reasons by type | A shared control that can be disabled without a reason (CM6) |
| Required states | A storybook entry missing a required state, a missing focus outline, a disabled control without its reason, a colour without its paired signal, or an indicator that leaves before 400 ms (CM2, CM6, CO4, AC6, PR1) |
| Minimum sizes | Text or hit targets below their minimum in the storybook (TY2, AC23) |
| Accessible names | An icon-only button without a name or tooltip (IB1, AC14) |
| Neutral surfaces | A coloured background on a panel, card, bar, menu, dialog or toast (CO5) |
| Primary actions | The window-shell gate warns when a view shows more than one primary action (HI1) |
| Reduced motion | An animation that runs under `prefers-reduced-motion: reduce` (MO1, AC26) |
| Layout geometry | Command-button centring, start alignment of disclosures and rows, end alignment of menu shortcuts, panel insets and trailing affordances (AL1, AL3, AL7, SP5, CM12) |
| Fixed-scene screenshots | A visual change in the storybook, captured with a fixed scene and hardware rendering and compared with a small pixel tolerance |

An automated check asserts what the design system requires. An opt-out needs a stated reason.
