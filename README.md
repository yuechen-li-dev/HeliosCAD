# Helios

Helios is a CAD workbench for making parts and adding manufacturing information
to STEP files. A Helios model is a Firmament file. You can edit it in the graph
or change the code and rebuild it with the [Aetheris kernel](https://github.com/yuechen-li-dev/Aetheris).

# **[Try the rolling release browser preview](https://helios-cad-wasm.yuechenli.chatgpt.site/)**

[Download Helios 0.2.1 for Windows, Linux, or macOS](https://github.com/yuechen-li-dev/HeliosCAD/releases/tag/v0.2.1)

The preview runs on your device in Chrome or Edge. Download your work with
**Save source** or **Save workspace** before closing the tab.

In a development build, open **Planetary gearset** and choose **Sequence**.
Press **Assemble** to put the gears and pins on the carrier. **Disassemble**
reverses the steps. Drag the slider to inspect a single pull. The planner checks
straight travel against the closed display meshes and allows sliding contact.
Reset any running gear motion first.

**Explode** spreads parts for inspection without checking their paths.
**Section** cuts through a part or assembly.
Choose an axis, drag the slider and use **Flip** to switch sides. Gold marks
closed cuts in the display mesh. **Reset view** returns to the original model.
These controls leave the source and exports unchanged.

Open **Supported bridge** and choose **Sequence**. Expand **Support under
−Z gravity** to see why sliding a shoe out would tip the bridge. Drag the
slider to see which part comes off first. To try the original order, change
`order: Flexible` to `order: Fixed` in **Source** and press **Build**.

Open **Wrench clearance** and choose **Tool access**. Expand the tool list
to see why only one wrench position clears the guard. In **Source**, change
`starts: [-45deg, 45deg]` to `starts: [-45deg]` and press **Build**.
Drag the wrench through the middle of its stroke to see the collision.
Now change `order: Fixed` to `order: Flexible` and rebuild. Play **Sequence**
→ **Assemble** to see the screw go in before the guard.

Helios 0.2.1 uses Aetheris 2.1.0. If you have models with blind holes or
numbered face selections, read the [upgrade notes](docs/release/0.2.1.md)
before rebuilding them.

The interface is still early. If you get stuck, [tell us on GitHub](https://github.com/yuechen-li-dev/HeliosCAD/issues/new)
what you were trying to do and what happened. A screenshot or a small model
helps if you can share one.

## Start with the bracket

1. Open **Simple bracket** in the gallery. In **Graph**, click **Top** and
   select the broad foot of the bracket.
2. Choose **Add hole on selected face**. Drag the gold ring or enter the center
   in millimeters. Click **Apply** when the preview is ready.
3. Open **Source** to see the hole you just added.

For a fillet, go back to **Graph**, click **Iso**, and switch to **Edges**.
Select the inside bend and choose **Fillet selected edge**.

**Learn** opens the manual and gives you working examples to edit alongside
the lessons. [Graph guide](https://helios-cad-wasm.yuechenli.chatgpt.site/learn#page=helios%2Fgraph-modeling.md)

## Open native CAD files in Helios Desktop

On Windows, **Import CAD** accepts SAT and SMT through Fusion, and X_T and
X_B through SOLIDWORKS. Each file must contain one solid. Both translators
use FreeCAD to check the resulting STEP AP242 geometry. The
[Desktop guide](docs/release/standalone-readme.md#import-cad-or-quote-a-batch)
covers setup and Fusion's one script run per batch.

For estimating, open **Quote parts** and drop the parts and spreadsheet
together. Use the original filenames in the Part column. If a solid fails
the checks, its row stays unpriced and you can review the rest.

Desktop builds include both adapters on Windows and Fusion on macOS.
Set `HELIOS_CONNECTORS` to `fusion`, `solidworks`, or an empty string before
packaging to limit the adapters to a supported subset or omit the worker.
Linux and hosted builds use STEP directly.

## Inspect a large STEP assembly

Choose **Import STEP**. Assemblies from 8 to 64 MiB open in a read-only
WebGPU viewer. Blue lines connect edge endpoints while parts load. Curves
can look straight and closed edges can be absent at this stage. Click a
line or select a part in the list to prioritize it. On multicore machines
Helios can load it while other parts are still being built. Repeated parts
share one mesh. **Pause** lets active parts finish. **Close** cancels them.

Helios defers parts that appear hidden or outside the view. It checks every
copy against the shaded surfaces. Orbit, pan or select a part in the list
to bring it in. The outlines are approximate, so use **Load all parts**
to process every solid and check for gaps before a complete review.

Use **Isolate part** to see all copies of a component. **Measure** estimates
the distance between two points on shaded triangles. Check **Gaps** for
incomplete solids and read the file warnings for omitted surface models.
This view does not verify tolerances, fits or collisions.

**Close** returns to your existing design. **Import for editing** separately
builds an editable project. Its generated files can exceed the workspace
limit even if the original STEP fits.

## Add dimensions to a STEP part

Use **Import STEP** with a supported single-part file. In **Label**, click a
face to place a datum or a tolerance. Shift-click a second parallel face to
add a distance. You can also add notes to the part.

Check **Inspector → Imported geometry** before relying on a supplier model.
It shows the CAD system and exporter named in the file, the declared accuracy,
and any measured gaps. **Faces drawn** tells you how much of the model you
can see. A complete view can still have open trims or mismatched endpoints.
Expand the findings to see which edges need review.

Export **STEP AP242** to carry supported PMI (dimensions, datums, and
tolerances) with the geometry. Export annotated **GLB** for visible 3D
callouts. **Save workspace** keeps the imported STEP file and the labels
together so you can reopen them. [Project workspace](docs/public/project.md) ·
[Label guide](docs/public/label.md) ·
[Supported exports](docs/public/exports.md)

![A STEP part in Helios with a datum, a diameter tolerance, and the corresponding faces highlighted](docs/images/step-pmi-workspace.png)

## Edit a hole in a STEP part

Import [Plate A](fixtures/cam/Plate-A.step), open **Graph** and choose **Top**
and **Faces**. Click the flat ring inside the middle hole and choose **Edit
hole**. Change the counterbore depth from 3 to 4 mm. **Apply** commits the
whole change. **Undo** brings back the original seat.

Try **Blind hole** on a clear area of the plate. A 6 mm depth leaves 5 mm
under the flat floor. For a counterbore or countersink, depth starts at the
surface where you picked the hole and includes the recess. These edits need
an isolated round opening and parallel flat faces perpendicular to X, Y or Z.
Export **STEP AP242** for the revised solid or **Save workspace** to keep
the source and editable changes.

## Resize an imported plate

On Plate A, select the flat top face and choose **Move face**. Switch to
**Iso** to watch the change. Drag the gold arrow to snap the overall height
to whole millimetres, hold Shift for finer steps, or type **13.25** into
**Finished size**. The bottom stays put. The through holes grow longer
and the counterbore and countersink keep their original depths.

To take material off the right side, pick that face, switch to **Offset**
and enter **-5**. At the default 1 mm clearance the handle stops at 61 mm
overall width, before the side reaches the countersink. **Keep clear** sets
a geometric margin for this edit. Check your process and material before
choosing a wall thickness. **Apply** records the checked edit in Firmament.

## Edit a pocket or boss on an imported STEP

Export **Machined block** or **Bearing mount** as STEP, then import that file
and open **Graph → Faces**. Pick a pocket floor, a boss top or one of its
walls, or choose the feature by center coordinates in **Selection**.
Select a dimension and drag the gold arrow, or enter a value in millimetres.
The preview checks nearby features and the material beneath the pocket.

Choose **Remove pocket…** to fill just that pocket flush with the surrounding
face. **Remove boss…** lowers the boss to that face. Choose **Keep bore** to
leave the hole through the plate or **Fill bore** to close both ends.
Compare the previews before pressing **Apply**. Undo restores the feature.

Try changing the bearing hub to Ø48 and 17 mm high. Its Ø22 bore follows
the hub. For the annotated bearing mount, explicitly exclude the old STEP
annotations to create a geometry-only revision. Keep the original for
review. **Auto** restores annotations hidden while picking faces.

## Change an imported edge finish

In **Graph → Faces**, pick the sloping chamfer on **Machined block** or
**Bearing mount**, or choose **Edit chamfer** in Selection. Switch to
**Fillet**, enter a 2 mm radius and check the preview before applying.
A complete rim changes on all sides. **Remove** restores the sharp edges.
Export STEP and reopen it to try the reverse edit on the new fillet.

For Firmament, `aetheris imported-features inspect part.step --json` lists
the recognized groups and supplies `RemoveFinish` and `ReplaceFinish` snippets.
For circular rims, match `inspection.circularRims` to `circularRimTemplates`.

In **Graph → Edges**, click the bore opening on an imported **Bearing
mount** and choose **Chamfer hole entry**. Try 0.75 mm. Pick any arc of
the outside hub and choose **Fillet circular rim** for a 1.5 mm round.
**Selection → Circular rims and hole entries** also lists the openings
by diameter and center. The two ends of a bore are independent. Removing
an entry chamfer leaves the bore open, even on a 90° countersink.

## Edit matching features together

Export the bearing mount as STEP, then import that file. In **Graph**, click
the shoulder of a mounting hole. Choose **Edit hole** for one opening or
**Edit pattern · 4 holes** for the full grid. Try **Pitch X** at 104 mm and
**Pitch Y** at 64 mm. Check the highlighted holes before **Apply**. If the
file carries annotations, continuing with geometry only drops that PMI.

You can also pick a pocket floor and choose **Edit pattern · 2 pockets**.
Try 72 mm between centers. One **Undo** restores both pockets. The **Source**
tab shows the Firmament edit behind each change.

## Try a two-setup machining review

Open [Plate A](fixtures/cam/Plate-A.step) with **Import STEP**, then choose
**CAM → Generate & verify**. Review the jaws and inspection nest, replace
the part and see which hole forces a change to the supports.
[Walk through the four revisions](fixtures/cam/README.md).

## Inspect a first article

Open **Bearing mount** or add labels to an imported part. Choose **Quality**,
enter a serial, and start an inspection. Select a row to see its faces, or
pick a face to find its requirements. Choose an operator and measurement
method before recording a reading in millimetres.

For a quick demo, download the [simulated bearing mount readings](https://helios-cad-wasm.yuechenli.chatgpt.site/demo/bearing-mount-inspection.csv).
Open **Paste readings…**, drop the CSV, choose **Use these readings**, then
**Record 12 readings**. Filter **Results** to **Outside** and select
**MountSize · mountC**. The third hole measures 6.724 mm, 24 µm above its
upper limit. The remaining 47 sites still need inspection.

For the bearing mount, filter to **Mounting**, select **MountSize · mountA**
and choose **Paste readings**. Paste four spreadsheet rows in A–D order
with columns for shaft diameter, counterbore diameter and depth. Check the
preview before recording. For mixed dimensions, download the readings
template and paste it back with the header. Use decimal points.

Each operator and method keeps a separate result. Corrections require a
reason. The report includes the history. Attach evidence for notes, GD&T
or requirements without usable limits. Check coverage against the drawing
and review the method and any exceptions before disposition.

**Report** downloads a printable shop review. **Download package** includes
the report, CSV, readings, plan and attachments (16 MiB total evidence per
article). Keep the design too. To restore on another computer, reopen the
matching design and choose **Quality → Restore package**. Measurements
stay in this browser unless you download them. They are excluded from
design files and STEP exports.

## Run a crossed Gage R&R study

Open **Quality → Gage R&R**. For a first run, choose the bearing mount’s
**BoreSize**. Helios takes the 0.021 mm specification width from the model.
For a separate dataset choose **Independent measurement** and enter the
full width (upper limit minus lower limit). Studies stay with the open
design revision. First-article readings stay separate.

1. Enter the method, gage ID and who will take measurements. Use the same
   gage and method throughout. Each operator measures every part in each
   trial. The default is ten parts, three operators and two trials.
2. In **Collect**, select the operator and follow the randomized order.
   Earlier readings are hidden on this screen. For spreadsheet entry,
   use **Paste → Download remaining trials** and paste back the header
   and filled rows. **Readings** keeps originals and correction reasons.
3. When all trials are recorded, choose **Calculate ANOVA**. Check the
   range chart and the part-by-operator plot alongside the variance
   components. **Download study ZIP** saves the report, readings TSV,
   analysis and study JSON. Use **Restore study** with the extracted
   `study.json` on the matching revision. You can save JSON mid-study too.

This supports balanced, crossed numerical measurements in millimetres
with 2–100 parts, 2–10 operators and 2–10 trials. Use a different study
design for destructive tests or attribute agreement. Review suitability
against your own requirements. [Calculation details and reference check](docs/development/reports/2026-12/crossed-gage.md).

## Check process capability

Choose **Quality → Capability** and select a measured dimension. For
**Bearing mount → BoreSize**, the specification comes from the model
(22.000–22.021 mm). Choose **Independent measurement** to type one or
both limits for an outside study.

Paste readings in production order. Use one column or one row per
complete subgroup. Enter the subgroup size, using 1 for individuals.
Choose **Analyze process** to see Cp/Cpk, Pp/Ppk, control charts, a
histogram and the reasons for any hold. Start with the control charts.
A drifting bore can have an excellent Cpk even while its overall
performance is poor.

Use **Study setup** to review the evidence and adjust the example policy
for the job. **Save snapshot** keeps the analysis with this revision in
the browser. **Download analysis ZIP** includes the standalone report,
a readings table and the full study with its original input. Keep a copy
outside the browser. [Methods, limits and reference tests](docs/development/reports/2026-12/process-capability.md).

## Bring in measurements and cite a study

Use **CSV** for a shop worksheet or **JSON** for an automated export tied
to the current design revision. Helios also reads TSV and simple Excel
sheets. Download the template from **Paste readings…** in first article,
**Paste** in Gage R&R, or **Ordered measurements** in Capability. Drop a
filled file there and check the preview. **Use these readings** fills the
input. You still decide when to record the readings or run the analysis.

Save a qualified capability study on a PMI dimension to cite it in design
review. For a job-specific citation, open **CAM → Review → Process evidence**
after verification. Record who reviewed the evidence, where it applies and
when it expires. Measured performance leaves the declared process limits
and the posted program unchanged.

See [Measurement files and DFM review](docs/development/reports/2026-12/dfm-evidence-and-import.md)
for column names, Excel restrictions and a bearing mount example.

## Make a drawing

Choose **Export** and select PDF, SVG or PowerPoint. Try the simple bracket
with a hole in the upright. Its drawing gives both leg lengths, both wall
thicknesses and the width. Look up the hole in the table and measure from
the left and bottom of the right view.

Check the title block. **Reference only** means the compiler could not
fully dimension the part. [Read the drawing status](docs/public/exports.md#read-the-drawing-status)

## Run the Windows release

Extract the entire ZIP and run **Helios.exe**. It opens the workbench in your
browser. Use **Quit Helios** to stop the local host when you're done.
[Setup and file locations](docs/public/standalone.md) · [0.1.0 release notes](docs/release/0.1.0.md)

[Build from source](CONTRIBUTING.md) · [AGPL-3.0 license](LICENSE)
