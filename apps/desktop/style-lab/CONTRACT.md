# Workshop Style Lab contract

## Run the lab

Run these commands from the repository root.

```powershell
vp run @irudd/desktop#style-lab
vp run @irudd/desktop#style-lab:contrast
vp run @irudd/desktop#style-lab:shots
vp run @irudd/desktop#style-lab:shots --scale 2
vp run @irudd/desktop#style-lab:shots --scale 2 --variant painted-1
vp run @irudd/desktop#style-lab:shots --scale 2 --variant painted-2
vp run @irudd/desktop#style-lab:shots --scale 2 --variant painted-3
```

Open the Vite URL printed by the first command and choose a screen from A through H. The lab uses the [Inkwell palette](palettes/inkwell.css), [Dusk Foundry style](styles/dusk-foundry.css) and [Workshop type](type/workshop.css). The URL hash stores the screen and any optional variants. Use `#screen=B&variant=painted-2` to open the header at painted level 2. `Ctrl+K` opens Everything.

The capture command builds the same Vite entry, checks palette contrast and captures with the desktop QA Electron pipeline. The hidden window uses fixed 1120 × 720 logical content bounds. The device scale takes a positive integer and defaults to 1. With `--scale 2` each PNG is 2240 × 1440, independent of the display size. Captures wait for sources, fonts and the compositor and disable animation in the fixture. The command prints the GPU status and writes `A.png` through `H.png` under `apps/desktop/dist/style-lab/<variants>/`. The folder is `baseline` when no variant is selected and uses the comma-separated IDs in registry order otherwise. Each run replaces the images for that variant selection.

## Design layers and overlays

The palette defines color roles inside `[data-palette="inkwell"]`. Write each role once as a three- or six-digit opaque sRGB hex color so the contrast task can verify the file without launching a browser. The type layer defines `--f-display`, `--f-ui`, `--f-cond` and `--f-mono` inside `[data-type="workshop"]`. The [renderer](../src/renderer/fonts/fonts.css) bundles the fonts.

Component styles use normal, unlayered CSS under `[data-style="dusk-foundry"]`. To add a variant, register a lowercase, hyphen-separated ID in [registry.ts](registry.ts), then import its CSS in [main.tsx](main.tsx) after the locked layers. Scope the stylesheet under `[data-variant~="<id>"]` so overlays can work alone or together. Use palette roles for colors and tinted effects, including gradients and shadows. You can mix palette roles or mix a role with `transparent`. Keep control cues distinct and allow space for outlines and shadows at narrow widths.

The [painted variants](variants/painted.css) share one stylesheet. Use one level for comparisons. When the hash names multiple painted levels, the strongest level takes effect.

- `painted-1` adds cel bands, ink outlines and hard shadows to primary actions, the current stage, panel frames and section headings.
- `painted-2` deepens the shadows, varies the outline widths and sharpens the highlight and shade bands on those surfaces.
- `painted-3` adds hatching in the shade bands and extends the ink treatment to secondary actions and the viewport selection chip.

## Visual strength

A view gives its one primary action the strongest outline, largest shadow offset, highest fill contrast and most generous size. The primary action can use a full accent fill. The current stage comes next, with a strong outline and a distinct neutral face. A narrow accent marker reinforces its selection. Other main navigation items and secondary buttons use clear neutral outlines, smaller offsets and quieter fills. In the header, the stage rail leads the Everything, Undo and Redo group.

Context toolbar controls come next. Keep the mode selector, view and display dropdowns, and toggles such as Guides compact, with thin outlines, minimal lift and low-contrast neutral fills. Raised surfaces still indicate actions, the segmented control marks its checked segment, dropdowns keep their chevron, and toggles visibly distinguish on from off. Tertiary actions use legible text and an underline without a raised face. Static text and tags use plain, container-free type. Reserve accent for the primary action, small selection cues and visible keyboard focus. Keep semantic and identity colors in their assigned roles. Use neutral surface steps and depth to maintain the order across the locked look and overlays.

## Palette roles

| Role            | Meaning                                                   |
| --------------- | --------------------------------------------------------- |
| `--void`        | Deepest neutral for the viewport and recesses.            |
| `--bg`          | Base application canvas and input wells.                  |
| `--s1`          | Panel and drawer surface above the canvas.                |
| `--s2`          | Resting control, card and secondary bar surface.          |
| `--s3`          | Highest neutral surface for hover and emphasis.           |
| `--line`        | Quiet structural separator between surfaces.              |
| `--edge`        | Visible edge that identifies an interactive control.      |
| `--text`        | Default foreground for titles and labels.                 |
| `--text-2`      | Secondary foreground for supporting content.              |
| `--text-3`      | Quiet but readable foreground for hints and reasons.      |
| `--accent`      | Interaction ring, indicator and selection accent.         |
| `--accent-fill` | Solid face of primary, pressed and checked controls.      |
| `--accent-text` | Accent foreground for text against a neutral surface.     |
| `--on-accent`   | Foreground over an accent fill or colored identity stamp. |
| `--you`         | Person identity and the shared selection outline.         |
| `--agent`       | Agent identity and presence.                              |
| `--draft`       | Pending draft and caution.                                |
| `--danger`      | Error and destructive action.                             |
| `--ink`         | Deep outline, stamp foreground and cast shadow.           |
| `--paint-light` | Tint used to paint the lit edge or face.                  |
| `--paint-shade` | Tint used to paint the shaded edge or face.               |

The fast check requires 4.5:1 for text on neutral and colored surfaces, and 3:1 for meaningful control edges, focus and state cues against their adjacent neutral surfaces. It also checks the text pairings across the shipped cel tints. Dividers and cast shadows serve as decoration. Check any new mix at both ends of its painted range and keep unavailable reasons readable. [WCAG minimum text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [WCAG non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

## Component hooks

Each preview has `[data-lab-scene]` and `[data-screen="A"]` through `[data-screen="H"]`. The three layer attributes and the optional space-separated `data-variant` list live on that same element. Style the controls by `data-slot` and the surrounding parts by the `data-lab` or `data-workshop-*` hooks below. In the tables, slot names stand for `[data-slot="<name>"]` and lab names stand for `[data-lab="<name>"]`. The low-priority [layout CSS](layout.css) supplies the fallback geometry and surface treatment.

### Controls

| Component                 | Parts and states                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Buttons                   | Slots `button` and wrapper `[data-workshop-label]`; `[data-tier="1"]` move, `2` edit, `3` detail; `[data-tone="primary"]`, `[data-tone="danger"]`; `[data-size="compact"]` or `hud`; `:hover`, `:active`, `:focus-visible`, `[data-disabled]`, `[data-pending]`. The action label also contains `[data-workshop-action-copy]`, `-idle`, `-busy`, `-icon`, and `-error` slots for feedback. |
| State gallery             | The `state-grid` and `state-sample` lab parts include button fixtures with `[data-lab-state="hover"]`, `pressed`, and `focus-visible` so a capture can show them together. Match each to the corresponding live pseudo-class.                                                                                                                                                              |
| Split and brand menus     | Lab `split-button`, `split-trigger`, `brand-trigger`, `wordmark`, `chevron`; slots `menu-trigger`, `menu-content`, `menu-item`. Triggers use hover, active, focus-visible and `[data-open]`. Items use `[data-highlighted]` and `[data-disabled]`.                                                                                                                                         |
| Dropdown                  | Lab `select`; slots `select-label`, `select-trigger`, `select-value`, `select-content`, `select-item`, `select-item-indicator`. Style the trigger chevron in `::after`, the hover, open, focus and disabled trigger, and highlighted, selected and disabled items.                                                                                                                         |
| Toggle and chip           | Slot `toggle` plus lab `chip` or `selection-chip` when carrying selection. Native hover, active and focus-visible plus `[data-pressed]` and `[data-disabled]`. Lab `static-tag` is read-only text.                                                                                                                                                                                         |
| Switch                    | `[data-workshop-switch-label]` with slots `switch`, `switch-thumb`; unchecked, `[data-checked]`, hover, focus-visible and disabled. Keep the knob and track distinct in both positions.                                                                                                                                                                                                    |
| Checkbox                  | Lab `checkbox-label`; slots `checkbox`, `checkbox-indicator`; unchecked, `[data-checked]`, `[data-indeterminate]`, hover, focus-visible and disabled. The indicator supplies the visible check or dash.                                                                                                                                                                                    |
| Segmented control         | Slots `segmented-control`, `segmented-control-indicator`, `segmented-control-item`; the indicator follows the checked item. Style `[data-checked]`, hover, focus-visible and disabled items.                                                                                                                                                                                               |
| Panel tabs and stage rail | Lab `panel-tabs` or `stage-rail`; slots `tabs`, `tabs-list`, `tabs-tab`, `tabs-panel`; `[data-selected]`, hover, active, focus-visible and disabled tabs. Style both the rail and the attached border of the active panel.                                                                                                                                                                 |
| Slider                    | Slots `slider`, `slider-control`, `slider-track`, `slider-indicator`, `slider-thumb`, `slider-value` and `[data-workshop-slider-label]`. Style the remaining and filled track, thumb and value. The thumb uses `[data-dragging]`, `[data-disabled]` and `:has(:focus-visible)` for the native range input inside the thumb.                                                                |
| Text field                | Slots `field`, `field-label`, `input` and optional `field-description`, `field-error`. Style resting, placeholder, hover, focus-visible, invalid and disabled. The drawer uses `command-input` for search.                                                                                                                                                                                 |
| Disclosure                | Slots `collapsible`, `collapsible-trigger` and `collapsible-panel`. Use `[data-open]` and the trigger's `::after` chevron, with hover, pressed, focus-visible and disabled treatments.                                                                                                                                                                                                     |

### Unavailable controls

Every unavailable command stays visible and disabled, with a readable reason. The control has `[data-unavailable]` plus the ui-sdk `[data-disabled]` and native or ARIA disabled semantics. The element with `data-lab="disabled-reason"` contains the visible reason, and the control references it with `aria-describedby`. Style the reason independently of the control's inactive face. It remains readable in place for keyboard and pointer users without requiring hover. The gallery and inspector wrap the button and reason in `disabled-control`. The drawer puts the reason in `command-copy` and uses a visible Unavailable label. The fixtures cover Export GLB in A, Sculpt → Face in C and Export animation in G.

### Screen parts

| Screen             | Parts and variants                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A · Gallery        | `gallery`, `gallery-block`, `gallery-columns`, `row`, `state-grid`, `state-sample`, `static-tag` and the controls above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| B · Header         | `header-demo`, `workshop-header`, `brand-trigger`, `wordmark`, `character-title`, `stage-rail`, `header-actions`, `context-bar`, `context-mode`, `context-subject`, `context-display`, `header-stage`, and `kbd` for the shortcut.                                                                                                                                                                                                                                                                                                                                                                |
| C · Inspector      | `inspector`, `scope-header`, `selection-identity`, `selection-mark`, `selection-count`, `inspector-sections`, `inspector-section`, `section-name`, `section-summary`, `inspector-unavailable` and disclosure parts. Both open sections and collapsed summaries have exposed hooks.                                                                                                                                                                                                                                                                                                                |
| D · Viewport       | `viewport`, `viewport-caption`, `viewport-art`, `viewport-grid`, `creature`, `[data-face]` with `shade`, `mid`, `body`, `light` or `eye`, `selection-outline`, `selection-chip` and `action-deck`. The viewport carries `[data-selection="body"]` while selected. The outline and chip share the inspector selection identity.                                                                                                                                                                                                                                                                    |
| E · Messages       | `feedback`, `message-bar` with `[data-tone="update"]`, `info`, `warning` or `error`, plus `message-icon`, `message-copy` and `message-action`. The `toast-example` mounts a `[data-workshop-toasts]` region with slots `toast-region`, `toast`, `toast-title`, `toast-description`, `toast-action`, `toast-close` and `[data-workshop-toast-stamp]` and `[data-workshop-toast-copy]`. Style success versus other types with the toast's `[data-type]` and use hover and focus-visible on the close control. Use Restore view to trigger the timed toast. It appears automatically during capture. |
| F · Start          | `start`, `start-title`, `start-choices`, `start-files`, `start-choice`, `start-icon`, `start-choice-copy` and `start-options`. Cards are toggles with `[data-pressed]`; the option panel mounts only when a card is chosen.                                                                                                                                                                                                                                                                                                                                                                       |
| G · Everything     | `drawer`, `drawer-header`, `command`, `command-card`, `command-icon`, `command-copy`, `command-verb`; slots `command`, `command-input`, `command-list`, `command-item` and `command-empty`. The input retains focus as `[data-highlighted]` moves between items. Items may also be pending or disabled. Use `[data-navigation]` to style destinations and keep their verb and arrow visible.                                                                                                                                                                                                      |
| H · Agent presence | `collaboration`, `presence-header`, `chat` and `chat-bubble` split by `[data-author="person"]` or `agent`. Renderer parts are `[data-workshop-presence]`, `[data-workshop-avatar]`, `[data-workshop-presence-state]`, `[data-workshop-pulse]`, `[data-workshop-draft-bar]`, `[data-workshop-draft-copy]`, `[data-workshop-draft-actions]` and `[data-workshop-diamond]`. The fixture switches between drafting and ready as the draft is resolved.                                                                                                                                                |

The screen picker sits outside the preview in `data-lab-chrome` and uses the locked layers. The preview's heading uses `scene-heading` and `screen-letter`, and interactive status feedback uses `action-status`. Keep component styling inside the preview and use stylesheet rules for layout, color and states. For any runtime positioning use CSSOM. The production capture build uses the renderer's external-style CSP.
