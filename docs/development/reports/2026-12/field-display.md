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

## Native WebGPU uniforms with Copeland extended materials

Build the SDK with the extended material option documented in
`Aetheris.Web.Runtime/sdk/README.md` in Aetheris
and use the linked local SDK in Helios. The ordinary build still uses
the published Copeland 0.1.0 package. These commands require Chrome and
a WebGPU adapter. An explicit layout request fails on a mismatched packet.

```sh
node scripts/benchmark-field-edits.mjs --aot --texture
node scripts/benchmark-field-edits.mjs --aot --uniform
node scripts/benchmark-fields.mjs --aot --texture
node scripts/benchmark-fields.mjs --aot --uniform
node scripts/benchmark-fields.mjs --aot --paired
```

Both layouts ran on one production AOT build with the same Copeland
compiler at `ec68bb87`. Chrome 158.0.8127.108 reported NVIDIA Ampere.
The viewport was 960 × 640. Each layout ran four times with order reversed
on alternate passes. Values below are medians of the four run medians
in milliseconds. Each run exercised seven edits per row, including
compilation through queue completion, excluding pixel readback.

| Edit | Texture | Uniform |
| --- | ---: | ---: |
| Bracket width | 26.60 | 26.40 |
| Through-hole diameter | 23.05 | 22.60 |
| Four corner radii | 20.10 | 22.55 |

All 168 edits reused their pipeline with zero shader generation time.
Each changed boundary passed the pixel checks. Two simultaneous bores
kept independent dimensions. Each run also checked six silhouettes,
depth ordering, pick identity, mesh recovery, and identical bracket and
plate GLB bytes against mesh display.

| Part | First texture / uniform | Warm texture / uniform | Draw texture / uniform |
| --- | ---: | ---: | ---: |
| Mounting plate | 772.45 / 766.75 | 17.50 / 17.60 | 1.555 / 1.620 |
| Checked plate | 251.60 / 267.25 | 42.45 / 43.20 | 1.430 / 1.495 |
| Bracket | 134.15 / 154.50 | 15.75 / 15.80 | 1.745 / 1.685 |
| Rounded profile | 131.10 / 154.50 | 15.25 / 14.90 | 2.390 / 2.320 |
| Bored L profile | 150.30 / 171.80 | 13.65 / 14.00 | 1.405 / 1.470 |

First measures the first compile to completed frame for each part in
order. The mounting plate includes worker initialization and the checked
plate reuses its shader. Warm uses the next seven requests. Draw uses
ten consecutive frames per warm request with one queue wait. These are
elapsed times, including host work. Browser and GPU scheduling affect
them. The uncompressed worker WASM files grew from 88.71 to 90.65 MB
compared with the previous build. This includes the compiler upgrade
in both arms of the experiment.

### Paired resident draws

The paired check keeps both pipelines in one Telos scene and switches
visibility. A warmup frame completes after each switch before measuring
20 draws. Three repetitions of 16 alternating pairs gave 48 comparisons
per part. Each row reports the median per-frame time for each layout
and the median percentage saved within each pair. The two medians can
move together as the graphics card changes speed.

| Part | Texture ms | Uniform ms | Paired saving | Uniform wins |
| --- | ---: | ---: | ---: | ---: |
| Mounting plate | 0.4150 | 0.4500 | 1.5% | 25/48 |
| Checked plate | 0.3550 | 0.3500 | 0.0% | 23/48 |
| Bracket | 0.4875 | 0.4500 | 4.4% | 29/48 |
| Rounded profile | 1.0475 | 0.9475 | 9.5% | 47/48 |
| Bored L profile | 0.9425 | 0.8525 | 8.1% | 40/48 |

Uniforms saved about 0.10 and 0.08 ms per resident draw on the two
heavier profiles. The first frame for those profiles cost another
21–24 ms. The plates showed little consistent difference. Edit times
varied across runs. A separate command-line verification after the four
passes measured 31–37 ms on bracket width and reversed the direction of
the corner-radius result. Keep uniforms opt-in pending a published
compiler and measurements on other GPUs.
