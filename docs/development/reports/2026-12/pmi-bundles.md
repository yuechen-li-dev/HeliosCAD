# Reading the bearing mount from the exported sheets

December 12, 2026

Open **Bearing mount**, select **Top**, then choose **Only** next to Bore in the PMI list.
The control isolates the fit and the three related requirements. Switch to **Front**
to inspect the two heights and the supporting surfaces. Switch back to **Top**
and the bore filter is still active. **Label** edits the drawing assignments.
Saving the Firmament source preserves those assignments.

## What I could recover

The [bearing mount](../../../../fixtures/showcase/bearing-mount/showcase-bearing-mount.firmament)
now prints on two A3 landscape sheets. The eight inspection bundles still
work independently in the viewport. Their 28 table rows, five axis locations
and eight general notes match the earlier eleven-sheet drawing.

1. **Form and dimensions** pairs full-scale top, front and right views with
   a half-scale isometric. Read the stock and pocket dimensions, heights,
   datum features and general notes here.
2. **Axis locations and controls** enlarges the top view to 1.5 times actual
   size. Match H1–H5 to the basic coordinates, then use POS ID to find the
   associated position control. The bore, hub centre and mounting requirements
   share the same sheet.

Print at actual size to retain the labelled scales. The compact layout
requires a resolved basic frame and enough room for every register and
leader. The separate A4 sheets remain the fallback.

| Review question | Where to look | What the drawing says |
| --- | --- | --- |
| Which of the concentric circles has a size tolerance? | Bore, Top | The bore spans 22.000 to 22.021 mm. The hub is Ø44. |
| How is the bore controlled? | Bore, Top and Heights, Front | Perpendicularity Ø0.01 to A. Position Ø0.02 to A, B, C in that order. A is the mounting surface. |
| How many screw seats are there? | Mounting, Top | Four holes Ø6.6 ±0.1 with Ø11 counterbores 6.5 deep. Position Ø0.25 at maximum material condition relative to A, B, C. |
| Where do the holes go? | Basic axis locations, Top | X from B and Y from C are basic. The bore is at (65, 45). The mounting axes are at (12, 12), (118, 12), (12, 78) and (118, 78) mm. |
| Where is the hub? | HubCenter, Top | Its nominal centre is (65, 45) mm. The bore position tolerance does not apply to the hub OD. |
| Where do the pockets go? | Pockets and PocketCenters, Top | Two 16 × 40 pockets with R4 corners. Centre offsets of 30 and 100 from the negative X face and 45 from the negative Y face. |
| How deep are the pockets? | Recess, Right | Both are 6 mm deep. The dashed line identifies the concealed floor. |

The quantity used to appear between the diameter symbol and the position limit.
It now reads **4X Ø0.25 (M)**. Separate leader endpoints distinguish the bore controls.
At the side of the part, the earlier wireframe lost the hub outline and made the
top edge appear to float. The profile views now use hidden-line classification.

## What still requires engineering review

The [reconstruction check](../../../../scripts/check-bearing-drawing.py) reads the
printed table cells and notes, including which features go through and which
edges receive the chamfer. It uses the example's feature names and form
descriptions. It does not measure the picture. It saves a nominal STEP and
a JSON recipe before opening the reference.

| PDF rebuild | Volume (mm³) | Extra / missing material (mm³) |
| --- | ---: | ---: |
| Bearing mount | 163212.642512 | 0 / 0 |
| Asymmetric variant | 170917.793113 | 0 / 0 |
| Original with H2 moved 1 mm in the reader | 163212.642512 | 120.711341 / 120.711341 |

The variant used 132 × 94 stock, a 12 mm hub rise, R3 pockets, a 5.875 mm
counterbore depth, mount A at (−50.5, −31.25) and the right pocket at (36, 4)
in model coordinates. Both valid rebuilds had one solid and one shell.
The negative control explains why matching volume alone is insufficient.

The general compiler cannot certify arbitrary combinations of bosses,
pockets, edge breaks and notes. It derives basic locations only for cylinder
axes parallel to Z with a fully resolved orthogonal datum frame.
The browser check added a process bundle and hid all PMI before export.
Its two sheets carried 29 bundled requirements and the same five axis rows
in PDF, SVG and PPTX. The downloaded PDF rebuilt with zero extra or missing
volume. The two-sheet CLI export also matched a LibreOffice print of the slides.

The example has 5 mm nominal clearance between the hub OD and each pocket.
The PDF check does not certify worst-case clearance or a mating fit.
The drawing is marked **Reference only**. Keep the model with it.
The material note, surface instructions and tolerances are authored inputs.
No supplier capability or manufacturing approval was established.

## Repeat the checks

1. Download PDF, SVG and PowerPoint together. With PyMuPDF installed, run
   `python scripts/check-pmi-bundles.py <zip>`. To check the rendered slide
   tables too, pass a PDF printed from the PowerPoint file as a second argument.
   The [reader](../../../../scripts/check-pmi-bundles.py) compares 28 bundled rows and five axis locations by
   sheet and tries a lost fit, a misplaced quantity and reversed datum precedence.
   It expects this example's short tables and record names.
2. Run [the PMI browser tests](../../../../tests/pmi-styles.spec.ts). These also
   exercise a new process-note bundle, an empty viewport, export, reassignment
   and ungrouping. The process register fits between the two rows of views.
3. With CadQuery and PyMuPDF installed, run
   `python scripts/check-bearing-drawing.py <pdf> artifacts/local/bearing-rebuild --compare <step>`.
   Omit `--compare` to reconstruct without access to any reference model.
4. For the adapter and angle, follow the [two-job check](drawing-completeness.md).
   The new sheets include an isometric view where it fits. The PDF reader still
   rebuilt both solids with zero measured extra or missing volume against the
   STEP files. This check covers those two nominal geometries only.
