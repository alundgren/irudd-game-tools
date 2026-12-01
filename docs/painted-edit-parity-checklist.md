# Painted edit parity

Each item requires a browser-left and desktop-right comparison of the same character and action. Character edits must undo in one entry and survive saving and reopening. Source files are under `character-view/`.

This checklist records the earlier browser and desktop comparisons. The current packaged workshop uses the [parity gates](parity.md).

The full hardware run took 8 minutes 41 seconds on an RTX 5070 Ti while other desktop checks were running. The jacket check samples the teal pixels in both viewports.

## Painted edits

- [x] 01. Send a whole-character or isolated-target brief with measured views, nudge, direction, references and protected parts. Cancel in flight, reject stale replies or exchange files offline. Source: `app.js generate, referenceViews, exportBrief`. Screenshot: `.reference-cache/phase9-5/01-measured-artwork-request.png`.
- [x] 02. Fit a whole painted turnaround, retain protected shapes and their articulation, or report missing protected regions. Source: `art-variation.js paintWithAgent, fitMapWithAgent`. Screenshot: `.reference-cache/phase9-5/02-whole-painted-character.png`.
- [x] 03. Redesign one selected part with its root fitted to the original and the rest of the character retained. Source: `art-variation.js paintWithAgent / graft.js placeComponent`. Screenshot: `.reference-cache/phase9-5/03-fitted-torso-replacement.png`.
- [x] 04. Fit isolated closed wearable artwork as a continuous outer shell plus attachments. Permit wearing over a locked part. Source: `art-variation.js paintWithAgent / graft.js placeComponent`. Screenshot: `.reference-cache/phase9-5/04-closed-teal-waistcoat.png`.
- [x] 05. Fit open wearable artwork without filling openings. Attach its mapped pieces to the selected part. Source: `art-variation.js paintWithAgent / graft.js placeComponent`. Screenshot: `.reference-cache/phase9-5/05-open-teal-waistcoat.png`.
- [x] 06. Repaint a selected loft or hull on its registered source sheet, retaining geometry, occluders and unrelated paint. Source: `paint-sources.js repaintRegions / art-variation.js paintWithAgent`. Screenshot: `.reference-cache/phase9-5/06-registered-jacket-repaint.png`.
- [x] 07. Repaint eligible descendants sharing the sheet. Stop at locked branches and omit unrelated sheets. Source: `art-variation.js paintWithAgent`. Screenshot: `.reference-cache/phase9-5/07-repainted-attached-sleeves.png`.
- [x] 08. Revise a calibrated portrait using its source artwork. Retain an editable fitted face, landmarks, optional depth pairs and source hairstyle regions. Source: `art-variation.js paintWithAgent, fitMapWithAgent`. Screenshot: `.reference-cache/phase9-5/08-revised-fitted-portrait.png`.
- [x] 09. Fit a clean scalp using the source portrait. Align eyes and chin, preserve the source hair as a separate child and retain child placement. Source: `graft.js keepSourceHairstyle / art-variation.js paintWithAgent`. Screenshot: `.reference-cache/phase9-5/09-clean-scalp-under-source-hair.png`.
- [x] 10. Fit a grayscale depth pass to an eligible portrait with source views. Compare relief in clay and adjust influence. Source: `art-variation.js newDepthCandidate / app.js update`. Screenshot: `.reference-cache/phase9-5/10-portrait-depth-in-clay.png`.
- [x] 11. Repair missed outlines, report omitted regions and uncalibrated faces, and fall back to an automatic biped or silhouette where allowed. Source: `art-variation.js fitMapWithAgent, paintWithAgent`. Screenshot: `.reference-cache/phase9-5/11-automatic-biped-after-outline-repair.png`.
- [x] 12. Apply the painted reply as one undoable edit. Download its turnaround and trace map when supplied. Source: `app.js generate, bindControls, candidateForm`. Screenshot: `.reference-cache/phase9-5/12-download-artwork-and-trace-map.png`.
