# Accessibility

The workshop is a dense desktop editor, and people use it with a pointer, with the keyboard alone, with zoom and with a screen reader. The agent reads the same names and states through the session. Items follow the [design system's](design-system.md#how-to-read-an-item) rule and guideline split, and each says how to check it. Component keyboard models are in each [component contract](components.md).

## Keyboard and focus

- **AC1 · Rule.** Every action works from the keyboard. *Check:* complete each [journey](journeys.md) with the keyboard only.
- **AC2 · Rule.** Composite controls, such as toolbars, tab lists, segmented controls, menus and trees, are one tab stop with arrow keys inside, using roving focus. *Check:* count Tab stops in each view. They roughly equal the number of controls and groups, not the number of items.
- **AC3 · Rule.** Tab order follows the visual reading order, region by region: header, context bar, tool rail, viewport overlays, inspector and console. Positive `tabindex` is never used. *Check:* record the focus order through each view, and search for `tabindex` greater than 0.
- **AC4 · Rule.** F6 and Shift+F6 move focus between regions in the same order. *Check:* press F6 repeatedly from each region.
- **AC5 · Rule.** Focus is never lost. Closing an overlay returns focus to its trigger. Removing an item moves focus to the next item, or the previous one if it was last. Adding an item moves focus to it. Focus never falls to the page body. *Check:* after each action in a keyboard test, the active element is not the body.
- **AC6 · Rule.** Every focusable element shows a visible focus outline on `:focus-visible`: 2 px `--accent` with a 3 px offset. *Check:* Required states.
- **AC7 · Rule.** The focus outline reaches 3:1 against the surface behind it and against the control's face, including the accent primary face. *Check:* Contrast on the outline against each surface and face.
- **AC8 · Rule.** A focus outline is never clipped. A scroll container pads its content by at least the outline's offset plus its width. *Check:* focus the first and last item in each scroll container and capture the whole outline.
- **AC9 · Rule.** A focused control is never hidden by floating UI. *Check:* tab through each stage, and hit-test the centre of each focused element. It returns that element.
- **AC10 · Rule.** Shortcuts never take over standard platform or editing shortcuts, such as undo, copy, paste, find, select all, Delete and Escape. Shortcuts use as few modifiers as possible. *Check:* compare the keymap with the Windows and macOS standard shortcut lists.
- **AC11 · Rule.** Shortcuts appear in tooltips, in menus and in the keyboard reference, all generated from one keymap. *Check:* the tooltip, menu and reference read the same keymap.
- **AC12 · Guideline.** The keyboard reference is one key away. *Check:* press the help key from each stage.

## Names and roles

- **AC13 · Rule.** Every control has an accessible name. The name of a control with visible text contains that text and starts with it. *Check:* for each element with visible text, its accessible name starts with that text, ignoring case.
- **AC14 · Rule.** An icon-only control has an accessible name and a tooltip. *Check:* Accessible names.
- **AC15 · Rule.** Actions are buttons, and navigation is a tab or link. No pointer handler sits on an element without an interactive role. *Check:* Shared controls only.
- **AC16 · Rule.** A content image has alternative text, and a decorative image has empty alternative text. *Check:* lint images in the renderer, including reference pictures and artwork thumbnails.
- **AC17 · Rule.** The same function has the same name and icon everywhere. *Check:* each command ID maps to one label and one icon.

## Disabled and hidden content

- **AC18 · Rule.** A disabled control stays focusable with `aria-disabled`, so its reason can be reached from the keyboard. *Check:* CM5.
- **AC19 · Rule.** Content that appears on hover also appears on focus, can be dismissed with Escape, can be hovered without vanishing, and stays until hover or focus leaves. *Check:* TT1.
- **AC20 · Rule.** Anything in a tooltip is also in the element's accessible description, so the keyboard, assistive technology and the agent all reach it. *Check:* each tooltip's text matches the trigger's accessible description or name.

## Contrast and colour

- **AC21 · Rule.** Text, control edges, state cues, meaningful icons and the focus outline meet their contrast minimums. *Check:* CO2.
- **AC22 · Rule.** Colour is never the only signal, and the person, agent, caution and danger roles stay distinct under colour-blindness simulation. *Check:* simulate deuteranopia and protanopia on a screenshot of each stage.

## Size, zoom and motion

- **AC23 · Rule.** Body text is at least 13 px, labels at least 11 px and pointer targets at least 24 × 24 px. *Check:* Minimum sizes.
- **AC24 · Rule.** At 200% zoom at 1440 × 900, nothing clips, overlaps or disappears, and no meaningful text is truncated without a way to read it. Panels may scroll. *Check:* set the window's zoom factor to 2, then check overlaps of interactive rectangles and text overflow.
- **AC25 · Guideline.** An app-wide interface scale resizes text and controls together, and every view passes the layout checks at 125%. *Check:* set the scale to 125% and run the measured checks.
- **AC26 · Rule.** Motion follows `prefers-reduced-motion`. *Check:* Reduced motion.

## Announcements

- **AC27 · Rule.** Status changes that don't move focus are announced through a polite live region. Errors use `role="alert"`, sparingly. *Check:* the status line, message bars and toasts have `role="status"` or `aria-live`, and only error bars use `role="alert"`.
- **AC28 · Rule.** A busy control sets `aria-busy`, and progress reports its value. *Check:* read the attributes on each busy and progress story.
