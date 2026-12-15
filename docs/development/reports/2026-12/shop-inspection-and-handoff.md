# Bearing mount review and export checks

The previous [shop review](machine-shop-review-fixes.md) left estimation and
inspection in different places. CAM now opens **Review** after verification.
The estimates come from the job's timing, comparison and order records.
The requirement list starts with the job's inspection records and links
to the matching model callouts. A missing display match stays visible as
unresolved. Shop notes remain visible separately. No physical measurement
or inspector signoff is inferred from successful software replay.

## Reading the estimate

| Plan | Feed minutes | Rapid metres | Tool selections |
| --- | ---: | ---: | ---: |
| Original | 141.50 | 3.71 | 13 |
| Compared tools before grouping | 70.42 | 3.89 | 12 |
| Compared tools after grouping | 70.42 | 3.68 | 10 |

The change in tools accounts for the drop in programmed minutes. Grouping
saves two more selections and shortens rapid travel. The estimate excludes
rapid time, acceleration, tool changes, spindle transitions, setup, handling
and inspection. The six-slot case still blocks posting.

## Reconstructing the printed part

I read the rendered PDF first and froze the following dimensions in mm
before checking the mesh. B is the left edge, C the front edge and A the
bottom plane. Origin at their intersection.

- Rectangular 130 × 90 × 14 base. Four top perimeter edges have a 1 × 45°
  chamfer. A Ø44 hub rises 14 at (65, 45). A Ø22 through bore shares its
  nominal axis.
- Pockets centered at (30, 45) and (100, 45) measure 16 along X and 40
  along Y with R4 corners and depth 6 from the base top.
- Four Ø6.6 through holes at the combinations of X = 12 or 118 and Y = 12
  or 78. The Ø11 seats open from the base top. Depth is 6.5 in the first
  order and 7 in the revision.

The nominal baseline volume is 163,212.642512 mm³. Integrating the perimeter
chamfer removes 218.666667 mm³, including the four corner intersections.
The Aetheris CLI boundary integral agreed within 0.000001 mm³. This checks
the nominal model before any discretionary deburring. The drawings retain
**REFERENCE ONLY**. The print specifies the bore size, its orientation and
position, the mount pattern, material, general tolerances and finish.
No capability study, inspection method or hardware test was performed.

## Independent readers

The handoff test hides every Design bundle before exporting through the
browser. The body and all 37 PMI records remain in the GLB. Three.js
GLTFLoader reads the actual transfer file. Rays in glTF world coordinates
probe the bore, hub, all four counterbores, pockets and perimeter breaks.
The baseline has 1,736 body triangles and 860 distinct positions after
welding normal seams. Every directed edge has one reverse partner. The
signed volumes are 163,170.679481 and 163,049.817150 mm³. The difference
agrees with the measured annular floor area times the 0.5 mm edit. The
32-sided rims account for a 0.64% area shortfall relative to exact circles.
I also projected the grouped callout's text and leader triangles separately
to check the rendered depth, independently of the GLB metadata.

The initial PDF text extractor returned the correct depth arrow. Poppler's
rendered page instead showed a missing-glyph box. The revised register uses
the explicit C'BORE DEPTH heading with 4X 6.5 or 4X 7 in the value column.
Standalone 3D callouts retain their depth arrow.

## Handoff results

I used the production WASM build with Aetheris `26006dbf` in Chrome at
1366 × 768. In Design the default Iso view showed the four Bore records.
The expanded list previously covered part of the canvas and the collapsed
controls intercepted the bore label. Both now have their own space. I
dragged the callout with the list collapsed and checked the leader anchor,
grouped label positions and unrelated dimensions in the downloaded GLB.
The second export after the layout fix was byte-identical for all five
files at each depth.

| Seat depth (mm) | PDF rebuild (mm³) | Rebuild minus STEP (mm³) | STEP minus rebuild (mm³) |
| ---: | ---: | ---: | ---: |
| 6.5 | 163212.642512 | 0 | 0 |
| 7 | 163091.000045 | 0 | 0 |

The reader used PyMuPDF, CadQuery 2.8 and OpenCascade 7.9. It wrote the
reconstructed solid before opening the exported STEP. Both Boolean
differences were empty at the reader's 0.00001 mm³ threshold. This checks
nominal shape. It cannot establish tolerance compliance on a physical part.

Both revisions matched across PDF, SVG, PowerPoint and slides printed by
LibreOffice Impress. Each had two sheets, eight registers, 28 matching
rows, five basic axis locations and the same general notes. An additional
40 text checks per format included the bore limits, datum order, pattern,
pocket sizes, material and finish. Omitting H4, changing the bore diameter,
dropping its tolerance or removing the depth heading each failed the check.
I inspected rendered sheets with Poppler, Chrome and Impress. Microsoft
PowerPoint itself was outside this run.

## Repeating the checks

Run `tests/shop-handoff.spec.ts` against the production WASM preview.
For each downloaded ZIP, extract the PDF and STEP to separate files and
print the PowerPoint file to PDF with Impress. The repository readers use
these arguments, with a separate reconstruction directory per revision.

```text
python scripts/check-pmi-bundles.py <archive.zip> <printed-slides.pdf>
python scripts/check-bearing-drawing.py <drawing.pdf> <output-directory> --compare <export.step>
```

Check the second sheet's depth row in a rendered view after any font or
symbol change. Searching the text alone missed the original defect.
