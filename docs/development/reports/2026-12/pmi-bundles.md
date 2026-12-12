# Reading the bearing mount from the exported sheets

December 12, 2026

Open **Bearing mount**, select **Top**, then choose **Only** next to Bore in the PMI list.
The control isolates the fit and the three related requirements. Switch to **Front**
to inspect the two heights and the supporting surfaces. Switch back to **Top**
and the bore filter is still active. **Label** edits the drawing assignments.
Saving the Firmament source preserves those assignments.

## What I could recover

I read the nine-sheet PDF from the [example](../../../../fixtures/showcase/bearing-mount/showcase-bearing-mount.firmament).
The overview establishes orientation. Sheets 2–8 separate seven inspection groups.
The final sheet carries the ungrouped notes.

| Review question | Where to look | What the drawing says |
| --- | --- | --- |
| Which of the concentric circles has a size tolerance? | Bore, Top | The bore spans 22.000 to 22.021 mm. The hub is Ø44. |
| How is the bore controlled? | Bore, Top and Heights, Front | Perpendicularity Ø0.01 to A. Position Ø0.02 to A, B, C in that order. A is the mounting surface. |
| How many screw seats are there? | Mounting, Top | Four holes Ø6.6 ±0.1 with Ø11 counterbores 6.5 deep. Position Ø0.25 at maximum material condition relative to A, B, C. |
| Where do the pockets go? | Pockets and PocketCenters, Top | Two 16 × 40 pockets with R4 corners. Centre offsets of 30 and 100 from the negative X face and 45 from the negative Y face. |
| How deep are the pockets? | Recess, Right | Both are 6 mm deep. The dashed line identifies the concealed floor. |

The quantity used to appear between the diameter symbol and the position limit.
It now reads **4X Ø0.25 (M)**. Separate leader endpoints distinguish the bore controls.
At the side of the part, the earlier wireframe lost the hub outline and made the
top edge appear to float. The profile sheets now use hidden-line classification.

## What still requires engineering review

The mounting pattern's basic coordinates and the bore's basic location are
missing from these sheets. The notes refer to the model for nominal geometry.
Position limits and a datum order alone cannot reconstruct those locations.
The drawing is marked **Reference only**. Keep the model with it.
The material note, surface instructions and tolerances are authored inputs.
No supplier capability or manufacturing approval was established.

## Repeat the checks

1. Download PDF, SVG and PowerPoint together. With PyMuPDF installed, run
   `python scripts/check-pmi-bundles.py <zip>`. To check the rendered slide
   tables too, pass a PDF printed from the PowerPoint file as a second argument.
   The [reader](../../../../scripts/check-pmi-bundles.py) compares 25 bundled rows by
   sheet and tries a lost fit, a misplaced quantity and reversed datum precedence.
   It expects this example's short tables and record names.
2. Run [the PMI browser tests](../../../../tests/pmi-styles.spec.ts). These also
   exercise a new process-note bundle, an empty viewport, export, reassignment
   and ungrouping. The extra process sheet changes the total.
3. For the adapter and angle, follow the [two-job check](drawing-completeness.md).
   The new sheets include an isometric view where it fits. The PDF reader still
   rebuilt both solids with zero measured extra or missing volume against the
   STEP files. This check covers those two nominal geometries only.
