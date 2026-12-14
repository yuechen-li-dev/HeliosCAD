# Field display in Helios

WebGPU sessions ask for deferred body triangles on eligible parts. Open
**Mounting plate** or **Checked plate** with Shaded + edges. The first
projection contains a compiled field, 15 edge polylines and seven face
identities. It has no body triangles. Pointer hover, picking, per-face
inspection and label editing can request the 144-triangle surface. The
field still draws the part during normal picking. Export can request the
same surface without opening the pick tools.

Use `?display=mesh` for the part mesh control or `?display=field` to ask
for deferred packets even when testing WebGL recovery. No-adapter and
shader-rejection cases use real triangles. Neither switch changes assembly
tessellation. These controls require the corresponding Aetheris worker.

## M0 and M1 measurements

Run `node scripts/benchmark-fields.mjs --aot` with the production SDK.
Chrome 158 on NVIDIA Ampere, 960 × 640, two runs. Each entry is the
median of seven warm compiles in milliseconds, measured from the SDK
compile request through GPU queue completion. The test draws shaded
bodies, omitting lines and PMI overlays. Worker startup is excluded.

| Model | Mesh | Field | On-demand proxy |
| --- | ---: | ---: | ---: |
| Mounting plate | 33.5 / 23.4 | 18.1 / 15.1 | 13.7 / 10.3 |
| Checked plate | 75.1 / 52.4 | 60.1 / 42.9 | 13.2 / 9.3 |

Cold first frames showed no consistent gain. Initial mounting plate shader
generation alone took 73–112 ms. At steady state a field frame took
0.50–1.39 ms versus 0.23–0.51 ms for these small meshes. The benefit here
is a continuous bore wall and avoiding up-front triangle preparation.
Requesting a pick immediately spends most of the saved build time.
Checked plate still sends roughly 130 kB of binary presentation data.

The benchmark reads pixels through the bore and across solid stock with a
plane in front and behind in both projections. It checks mesh fallback on
Simple bracket, stable selection identities, changed field identity after a
diameter edit, last-good picking after an invalid edit and byte-identical
6,836-byte mounting plate GLBs exported before picking.

The production browser suite exercised face and edge picks, inspection,
forced shader failure, WebGL, holes, single-edge finishes, a face rim and
STEP export. The fallback tests found a camera fit with zero view direction
when WebGL mounted after the geometry. The camera now starts at the Telos
camera position.

## M2 — traced profile extrusions

Open **Simple bracket**. Its first WebGPU projection has 18 edge polylines
and zero body triangles. Click the foot to drill. Helios requests the pick
mesh for that revision. A modified part that no longer qualifies goes back
to drawing triangles. The field updates when width changes from 20 to 26 mm
on the XZ construction plane.

Repeat the benchmark above with the sibling Aetheris checkout at the pinned
revision. The two added Aetheris probes are `round-stages` and
`02-bracket-profile`. The closed ellipse is a mesh control.

| Warm median in ms, two AOT runs | Mesh | Field | On-demand proxy |
| --- | ---: | ---: | ---: |
| Simple bracket | 16.8 / 15.8 | 15.6 / 15.4 | 3.7 / 3.4 |
| Four staged rounds | 20.4 / 20.6 | 14.1 / 13.7 | 6.4 / 6.5 |
| L profile with circular cutout | 20.7 / 21.6 | 14.6 / 14.7 | 9.2 / 9.4 |

In these runs the first request for each profile took 122–182 ms with fields
and 30–83 ms with meshes. Both workers had already compiled the plates.
Warm draws took 0.91–1.41 ms for a field and 0.39–0.49 ms for a mesh.
A warm field shortens time to first display on the curved examples, but
an immediate pick can spend that saving. Changing dimensions can also
require a fresh shader. A useful next experiment would separate span values
from the pipeline so an edit can reuse the compiled shader.

The benchmark reads back WebGPU pixels along each extrusion axis and from
an oblique perspective. All six silhouettes agreed with the eager mesh
outside a one-pixel boundary band. It compares coverage, not shading.
The initial bracket packet exported the same 2,468 GLB bytes in both modes.
The production browser suite also exercised hole placement, separated
recesses, single-edge finishes, undo, STEP export, shader rejection and WebGL.

Three of twelve standalone parts now qualify. The compiler also retained
fields for 67 assembly definitions, all in ATLAS and the guitar. Assemblies
continue to draw their prepared meshes. The gearset, drafted solids,
arbitrary blends and imported parts still use meshes.
