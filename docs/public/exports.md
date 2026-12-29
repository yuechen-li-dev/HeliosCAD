# Export a model

Build your model, open **Export**, tick the formats you need, then choose
**Download**. One format downloads directly; several formats download together in
one ZIP. Files use the project root's name, including when a component source file
is open in the editor. The command palette's **Export model…** opens the same picker.

| Format | Part | Assembly | Scene |
| --- | --- | --- | --- |
| STEP AP242 | Yes | Yes | No |
| glTF / GLB | Yes | Yes | Yes |
| OpenUSD / USDA | Yes | Yes | Yes |
| STL | Qualified closed mesh | No | No |
| OBJ | Supported SurfaceMeshIR geometry | No | No |
| PDF, SVG, PPTX drawing | Single part, dimensioned or reference only | No | No |

Unavailable formats remain visible with an explanation. A supported format can
still reject particular geometry; the compiler's message appears in Problems and
Output. If any selected export fails, no partial ZIP downloads. Uncheck that format
to download the others.

Assign records to [drawing bundles in Label](label.md#make-a-bundle) to give
each group its own view and requirement table in PDF, SVG and PPTX. A bundle
with more than five rows continues on another sheet. The main dimensions
remain on the definition sheets. Reference drawings keep their warning.
Viewport filters never remove requirements from a drawing, STEP or annotated
GLB. Keep the Firmament source for the grouping and view assignments.

STEP contains the compiled exact engineering geometry and supported semantic PMI.
Part-level notes appear as named properties in the AP242 file.
GLB and USDA contain static presentation geometry at the authored assembly pose,
with hierarchy and supported materials/cameras. They do not export the animation
currently playing, the viewport camera, Concept guides, edge overlays, or selection
highlights. GLB includes the existing millimetre/Z-up to metre/Y-up conversion;
USDA declares its units and axis. STL and OBJ use millimetres; STL has no unit field.

A part's USDA also carries its exact B-rep: an `AetherisBrep` scope of
`aetheris:brep:*` arrays beside the display mesh, with the semantic names and
the inputs of its STEP export. Any USD tool shows the mesh and keeps the rest;
`aetheris build part.usda` writes the same STEP file again from the stored body.
The Firmament source is not included. Parts whose geometry the B-rep layer
cannot hold yet (imported STEP bodies, certified intersections) export the mesh
only. Assemblies and scenes export the scene hierarchy and display meshes.

For parts, GLB also carries supported datum/diameter PMI: exact nominal and
upper/lower allowances in `asset.extras.pmi`, associated STEP face references,
and separate font-outline/leader and gold surface-marker primitives. Body mesh buffers remain
unchanged. The metadata schema is `aetheris/pmi-display/1`; values and annotation
coordinates use millimetres before the common GLB axis/unit conversion. This is
presentation metadata, not an AP242 semantic extension. Unsupported callout
kinds or unresolved associations reject annotated GLB export explicitly.
Datum attachments use a small patch inside the selected plane. Diameter attachments
highlight the associated cylindrical wall and physical rim wires, with a leader
ending on the wall rather than inside the solid or at a rim corner. Surface-normal
stems identify the attachments. The default body look is lightly translucent when
PMI is present; explicitly authored appearances remain unchanged. PMI is drawn in
one of two styles, chosen in the viewport's PMI legend and remembered per browser:

- **Markers** (default): each record's surface is tinted in its own colour and a
  numbered tag, `3 Ø10 +0.02/-0.01 · BoreSize`, sits beside it with a leader. Numbers
  follow the order of the `Pmi` block and match the legend; tags never overlap, and
  move with the view. Screenshots of the viewport (such as a published preview)
  include the tags.
- **Drawing**: the ASME presentation exported to annotated GLB: feature control
  frames, datum symbols and dimensions with filled text on white panels, in fixed
  planes in model space. Orbit to read a callout square-on. Use **Hide list**
  in the PMI legend to make room for the drawing.

Neither style intercepts face/edge selection or alters the STEP or body mesh.
USDA, STL and OBJ do not carry PMI.

**Import STEP** opens a supported canonical single part as immutable geometry
with a Firmament annotation layer. The [Label tab](label.md) adds datums,
diameters and geometric tolerances to its faces. The viewport displays supported callouts and an annotation legend. **Save
workspace** retains STEP text and source in `.helios.zip`; **Open file** reopens
it. Local checkpoints retain assets too. Cloud single-source saving refuses
multi-file workspaces. Reopen the original workspace to continue annotation work.

For a supported multibody file or assembly, **Import STEP** opens the solids as
an assembly with each body selectable. A flat file opens with its bodies in
their original positions. Import runs in a browser worker and can be canceled
while it reads and prepares the solids. **Save workspace** retains the generated
assembly and component STEP files. Surface-only models skipped by the importer
are reported. Assembly import carries geometry and placement with no recovery
of vendor mates or annotation layers. Local STEP files and expanded workspaces
are limited to 64 MiB.

For a dimensioned plan view in AutoCAD, see the [AutoCAD add-in](autocad.md), which has not yet been run inside AutoCAD.
To use parts as Revit families, see the [Revit add-in](revit.md), which has not yet been run inside Revit.

For parts modeled in SolidWorks, the [SolidWorks export add-in](solidworks.md)
uses its ordinary AP214 exporter and the existing Aetheris canonicalization path,
retains the original file, and opens a hash-pinned local annotation workspace.
The add-in validates each part; this does not qualify arbitrary vendor geometry
or existing vendor PMI for direct browser import.

## Read the drawing status

Choose **PDF**, **SVG**, or **PowerPoint drawing** in Export. All three use the
same dimensions. The PowerPoint views, hole tables and callouts are editable.
Read the status after export or check the sheet title block.

- **Nominal dimensions complete** means the compiler accounted for the stock and
  every hole. Check the list of missing requirements. The sheet can still lack
  limits, material or engineering approval.
- **Reference only** means the views are incomplete. Use an authored drawing
  before manufacturing. This is common for fillets, pockets, bosses and complex
  imported parts. A conflict between geometry and PMI or a missing printed
  dimension stops the export.

For a rectangular plate, read hole centres from the left and bottom edges
in the top view. For a square-cornered bracket like **Simple bracket**, T
marks holes in the foot and R marks holes in the upright. Measure U from the
left and V from the bottom of that view. A blind depth measures the
full-diameter portion. Counterbores and countersinks name the entry face.

AI Author includes the drawing status and missing requirements in the draft
review package and the export tool result. For the supported geometry and
tolerance rules, see the [Aetheris drawing workflow](../../../Aetheris/docs/public/drawings.md).

If you edited the source, Export first rebuilds the project. A failed build prevents
exporting the retained last-good geometry as if it were the current source. Editing
while files are being prepared also discards that export; build and export again.

Exports run locally through `@aetheris/cad` in the browser's Aetheris worker. No
upload or server conversion is required. DXF and standalone JSON glTF are not
exposed; GLB is the supported glTF 2.0 download.
