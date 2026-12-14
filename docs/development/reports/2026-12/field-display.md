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

## Measurements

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

Two of 99 definitions in 16 mechanical gallery models qualify. The next
coverage experiment should target constrained traced profiles extruded
along a fixed axis and compare boundary, hole and corner behavior against
the final BRep. Imported surfaces, arbitrary blends and SSI remain outside
this experiment.
