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
an immediate pick can spend that saving. In that build, changing dimensions could
also require a fresh shader. The next experiment measures that cost.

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

## Dimension edits with a retained pipeline

Open Simple bracket and change **Parameters → width** from 20 to 26 mm.
The field should immediately cover the extra 6 mm. Switch to Top and pick
the extension. The production browser test counts WebGPU pipeline creation
and checks that the picked face offers Add hole.

Run `node scripts/benchmark-field-edits.mjs --aot` against the production SDK
and Telos. For the control, place the prior Aetheris aa105a86 production
`_framework` directory under the SDK's `dist/runtime-aot-baseline/` and add
`--baseline`. Both runs use the same Telos frontend, GPU and test harness.
The AOT worker is the only substitution.

Chrome 158 on NVIDIA Ampere, 960 × 640. Each cell gives two runs in ms,
with the order reversed in the second run. Each value is the median of
seven distinct changes after opening the model. Timing starts at SDK
`setSource` and ends at GPU queue completion. Pixel readback, UI debounce,
picking and initial shader creation are outside that interval.

| Change | Prior build | Shared pipeline |
| --- | ---: | ---: |
| Bracket width | 95.8 / 75.4 | 25.5 / 25.0 |
| Through-hole diameter | 59.3 / 53.6 | 20.2 / 21.0 |
| Four corner radii | 135.9 / 98.5 | 18.8 / 18.4 |

Every edit changed the retained geometry identity, reused the live shader
module and pipeline, and reported zero shader generation time. Each edited
boundary was sampled on both sides in the WebGPU framebuffer. A second
check drew an 8 mm and a 16 mm bore simultaneously with one shader.

There is a cost to reading the parameters. Repeating the original
`benchmark-fields.mjs --aot` protocol gave 1.40–2.00 ms per warm field draw
for the three profile examples, up from 0.91–1.41 ms. First requests took
125–138 ms with the worker already running. Changes to the operation graph
or the span layout can still compile a different shader. All six silhouette
comparisons and both GLB byte comparisons passed on both runs.

After the AOT rim fix, a final run measured 24.5 ms for width, 21.5 ms
for bore diameter and 19.5 ms for radii. The same pipeline handled all
seven changes in each case. Warm profile draws ranged from 1.41 to
2.70 ms on that run. All 16 production browser tests passed, plus eight
separate replays of the mixed-hole side-rim regression.
