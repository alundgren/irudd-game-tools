# Workbenches

A workbench is a dialog for a multi-step task that is too large for inspector sections, such as marking two pictures or comparing against a reference mesh. Each keeps its changes staged until the person applies them, and applying records one History edit. Its title names the workbench, and its action group ends with Cancel and then the Apply action at the trailing end.

## Portrait workbench

Opened from Refine › Refs › Portrait. It shapes an adult's own head from portraits: landmarks on a front portrait, a profile trace from a side portrait, a depth map with a strength, and portrait variations. The live viewport stays visible beside the picture. Picture files are chosen with the person's file picker.

## Fitting room

Opened from Refs › Fit to reference and from Face › Head from a mesh family. It has its own comparison viewport.

- **Alignment and comparison**: load a mesh or an installed example, set units and orientation, and compare side by side, with a wipe, an overlay or a deviation map.
- **Fit shape**: fit measurements and local contours for the whole body or one region, set stature and rest the arms at the reference angle. Undo a step or start over.
- **Head measurements**: on an isolated head, mark eyes and chin, hide parts that are not skin, fit skin or features, and match proportions or one feature.
- **Head from a mesh family**: transfer a head from a family's neutral and member as measurements, a fine layer or both, and remove the fine layer.

**Apply to character** records the fit. Quick fit stays in the Refs tab for an upright mesh.

## Trace workbench

Opened from Start › Trace from artwork, and from Refs › Tracing › Trace another region. Trace is both a way to start and a refinement tool, so both entries open the same workbench.

- **Sheet and outlines**: trace on a registered or imported four-view sheet, with a dashed height guide and a subject height. Undo point and Clear outlines.
- **Region shape**: Rounded loft, Solid hull, Thin membrane or Curved centreline from matched points. Empty outlines use the whole silhouette.
- **Head**: mark five facial landmarks, or match a feature in both views for a depth point.
- **Part map**: fit a whole biped, and build, import or save a part map.
- **Fit with agent**: sends the traced views and optional steering text to the paired agent. The reply fills the part map with hatching in the caution colour, and nothing is built until the person builds it.
- **Reuse turnaround**: reuse a turnaround with chosen regions, sheet, matching edges and direction. Also in Refs › Tracing.

## Rig comparison window

Comparing the measured torso with a rigged reference opens a separate window from the study card's ⋯ menu. It compares two rigs side by side and doesn't edit the character, so it stays outside the workshop window.
