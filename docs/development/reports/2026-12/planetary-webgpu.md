# Planetary preview on WebGPU

Use the shared extrusion plan when comparing compute backends. It removes more work than the GPU can accelerate on this assembly. Keep the experiment opt-in until a broader set of profiles is qualified.

## Measurement

The local Aetheris SDK at `27ff0ef7` ran in a dedicated worker in Chrome 158 on an NVIDIA GeForce RTX 3070. The scene has nine parts and five distinct meshes. The ring, sun and satellite use 3,218 strip columns in one compute dispatch. The carrier and pin keep the original CPU mesher. Assemblies reuse the satellite and pin at each station.

Run `node scripts/benchmark-planetary.mjs 5 --aot` after building the production SDK. Each backend has its own worker. The first compile warms the worker and checks the model. Subsequent compiles use fresh model sessions, with the order rotated on each repetition. The table shows medians of five warm samples in milliseconds. Total time is the SDK compile call through receipt of a usable mesh. It excludes drawing a frame and writing export files. Mesh time includes SDK expansion and readback.

| AOT path | Mesh | Total | Total range | Strip expansion |
| --- | ---: | ---: | ---: | ---: |
| Original kernel | 2,218.1 | 2,479.6 | 2,426–2,761 | — |
| Shared plan, CPU | 1,420.8 | 1,688.9 | 1,673–1,764 | 0.6 |
| Shared plan, WebGPU | 1,439.4 | 1,721.7 | 1,664–1,744 | 5.2 |

The WebGPU path was 1.44× faster than the original kernel end to end. The CPU version of the same algorithm was 1.47× faster. The total time ranges overlap, and the isolated strip step consistently favored CPU. Median GPU dispatch and readback alone cost 4.1 ms. The one-time GPU setup cost 97.6 ms. Timestamp quantization produced some zero-duration samples, so do not infer a shader speedup from those counters.

The interpretation of these timings depends on where the work happens. The kernel still verifies the section, samples shared edges and triangulates one cap. The SDK mirrors the second cap. A compute shader or CPU loop creates the side triangles, positions and normals. The original kernel tessellates both caps and the individual side faces. Direct GPU consumption would avoid readback, but needs a picking strategy that retains face identity.

## Correctness and scope

The benchmark checks every distinct mesh for positive volume, matching normals, nonzero triangle area and exactly opposed directed edges at float32 positions. The Helios development browser build was also exercised with hardware compute and with WebGPU hidden from the geometry worker. The production AOT browser build also ran the compute pass. All three runs produced the same GLB SHA-256 as the kernel reference, `b5f57a818a7deb64a04be8cb20c558c9a61e7fedf1d72b5295b791c4db9df75d`. The CPU exporter regenerates its own mesh on demand. This hash checks export isolation, while the preview checks exercise the shader output.

The planner covers straight XY extrusions containing cubic spans with matching upper and lower rails. It skips unsupported trims, imported STEP, and bodies outside this family. One gearset gives no performance guarantee for other models, browsers or GPUs.
