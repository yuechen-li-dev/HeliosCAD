# Helios at the quoting desk

15 December 2026 · Windows, Chrome, WASM · Skydive walkthrough

**Fix the counterbore depth before a customer demo.** I could change a seat from
6.5 to 7 mm, reverify the job and see the new depth in CAM Stock. The callout
beside the part still said 11 mm. A machinist looking at the same part in two
views would have to decide which number to trust.

The strongest demo is a revision to a known part. Show a customer how a
change invalidates the old review, how to compare two plans, and how to
inspect the result. A shop bringing its own STEP can inspect it in Helios.
The milling workflow I tested requires the bearing-mount job.

## What I tested

I ran the [public preview](https://helios-cad-wasm.yuechenli.chatgpt.site/)
first, starting in the gallery. I used visible controls, keyboard navigation,
screenshots and Windows accessibility elements. I checked the downloaded
files independently and read the implementation after the public walkthrough.
I then built the current frontend locally and tried the additional CAM views.

| Surface | What I could use |
| --- | --- |
| Public preview | Part, Replay, Toolpaths, Stock, Coverage, Tools and Package. Both CNC and CAM searches found Bearing mount in Advanced. |
| Local production frontend at `da2c380` | Also offered Compare tools, Fewer changes, Time and 3D stock. I used the installed WASM assets. |

Both status bars read `Aetheris v2.1.0 e3545f14 · WASM`. The repository
[pin](../../../../standalone-sources.json) starts with `9c20cd72`. The build
badge alone cannot identify the frontend or establish that the installed
runtime matches the pin. Verify the packaged combination before publishing.

This was one simulated user on a 2560 × 1440 display. It was a software
review. I did not connect to a machine, run a program on hardware, inspect a
physical part, test a third-party STEP or interview an operator. The STEP
intake test used Helios's own export. The observations below apply to the
tested builds, with no assumption about the latest Aetheris source.

## Jobs and outcomes

| Job | What happened | Shop consequence |
| --- | --- | --- |
| Review a bearing mount for a repeat order | The public example verified 15 operations, 22 passes and 13 tool selections. Replay reported 2,235 events and 370 arcs. Tools listed eight assemblies, T1–T8. | A credible review package. It took a separate visit to Tools to work out how many slots the job needed. |
| Check the bore against the print | Part → PMI bundle → Bore isolated four records. I found Ø22 +0.021/0, perpendicularity Ø0.01 to A, position Ø0.02 to A/B/C and the Ø44 hub. | The focused bundle is useful. Design in ISO showed 37/37 records, with overlapping callouts around the bore and notes. |
| Substitute a smaller blank | Changing Width X from 140 to 120 mm immediately removed export. Verify blocked the package. Restoring 140 cleared the refusal. | The guard worked. The message cited a source line and a balance failure at Z=8. It never pointed out that the part is 130 mm wide. |
| Move the job to a smaller magazine | Six slots blocked T7 and T8. Tools had no way to follow the instruction to select a slot from 1 to 6. Eight slots verified with 13 selections. | The message suggests an impossible edit in this preset. The operator needs to know the required assignments and what can change here. |
| Check a drawing, then revise the order | A round trip through Design → Label kept the verified eight-slot setup. Changing only headSeatDepth to 7 and pressing Enter produced revision 1, preserved eight slots and removed the prior verification. After reverification, Stock showed Ø6.6 / Ø11 × 7 at all four mounts. Undo restored 6.5. | The revision guard and retention of setup inputs both worked. The incorrect PMI survived the rebuild. |
| Give the job to another person | The original public ZIP downloaded, passed archive integrity checks, contained eight entries and had a program hash matching the UI. | Good traceability. The fixed filename does little to distinguish two revisions in Downloads. |
| Receive the same part as STEP | Export → STEP AP242 → Import STEP returned Ready with no problems. Bore PMI survived. The incorrect depth returned. CAM disappeared, and searching the command palette for CAM returned unrelated commands. | An estimator cannot tell whether the file is unsupported, the workspace moved, or the import lost something. |
| Compare cost drivers and inspect the cut | The local build verified a second plan. I used Play, Pause, Finish, Deviation and Next pass. Switching from finished stock to Time and back reset pass 23 to pass 1 and 100% to 0%. | The comparison is useful for estimating. Reviewing a number costs the operator their place in the simulation. |

## First fix — the seat depth follows the diameter

On the native example, Graph → Parameters showed headSeatDiameter = 11
and headSeatDepth = 6.5. The marker, legend and Label list displayed
`MountSize.CounterboreDepth 4X 11`. The local CAM Part → Mounting bundle
repeated it. The original AP242 download contained separate numeric measures.

```text
#1024=MEASURE_REPRESENTATION_ITEM('counterbore diameter',11,#925);
#1038=MEASURE_REPRESENTATION_ITEM('counterbore depth',6.5,#925);
```

I compiled the source from the downloaded ZIP directly with the installed
AOT SDK and read the two entries in `model.mesh.annotations` before React
rendered anything. For each row I changed only the two named Static inputs.

| Diameter input (mm) | Depth input (mm) | SDK diameter text | SDK depth text | Expected depth (mm) |
| ---: | ---: | --- | --- | ---: |
| 11 | 6.5 | 4X 11 | 4X 11 | 6.5 |
| 11 | 7 | 4X 11 | 4X 11 | 7 |
| 12 | 6.5 | 4X 12 | 4X 12 | 6.5 |

This isolates a defect in the display data supplied to Helios. It does
not establish a wrong cut or a wrong STEP numeric measure. I did not check
PDF, GLB or the precise internal function responsible for generating the text.

There is also a provenance error. Label groups both generated children under
**From the STEP file** before any import. [LabelPanel](../../../../src/label/LabelPanel.tsx)
classifies annotations without an exact authored record name as imported.
The authored parent is `MountSize`. Its generated children have longer names.
The [viewport](../../../../src/viewport/Viewport.tsx) and
[CAM Part](../../../../src/cam/CamWorkspace.tsx) both consume mesh annotations.

## What the estimate buys the shop

On the local build I selected **Compare tools** and **Fewer changes**.
Time distinguished the tool comparison in the original order from the
subsequent reorder. That distinction is worth keeping on screen.

| Stage | Programmed feed | Tool selections including first | Rapid travel |
| --- | ---: | ---: | ---: |
| Original tools and order | 141.50 min | 13 | 3,714.32 mm |
| Selected wide tools, original order | 70.42 min | 12 | 3,892.01 mm |
| Selected tools, grouped order | 70.42 min | 10 | 3,684.45 mm |

I repeated the comparison with the local CAM preset and AOT SDK. The tool
change accounted for the full 71.07 minutes saved (50.23%), calculated
before rounding. The reorder left programmed feed time unchanged.
The grouped plan had 23 passes. Grouping saved **two** selections relative
to the selected tools in their original order. The total difference from
the original plan was **three**. The intermediate plan increased rapid
travel. A single headline about time saved hides that tradeoff.

The Time view explicitly excludes rapid time, acceleration, spindle
transitions and tool changes. A quote still needs shop estimates for
setup, handling, inspection and other non-cutting work. Avoid treating the
1× playback rate or the feed estimate as wall-clock cycle time.

The WebGPU view showed a 1,400 × 1,000 grid at 0.1 mm pitch. At Finish it
reported zero GPU-versus-CPU cells differing by more than 0.001 mm.
That compares two simulations. The separate Deviation view compares stock
with the STEP surface. Neither result measures the manufactured bore.

## Change plan and acceptance tests

### P0 · Make the requirements trustworthy

1. **Fix the display annotation producer.** Run the three inputs above
   against the intended SDK first. Bind each child to its own semantic
   measure, then use the shared formatter for the marker, list and CAM.
   Show a readable summary such as “4 holes Ø6.6 ±0.1 through, counterbore
   Ø11 × 6.5 mm deep”. Keep the underlying records independently inspectable.
   If the depth is missing, mark it unresolved. Never infer it from diameter.
2. **Prove the handoff.** Add a compiler-backed regression for both child
   values, then a browser check for native Label, CAM Mounting, the exported
   AP242 measures and reimport. Include the 7 mm edit and Undo. Verify the
   drawing and GLB separately before claiming parity. For generated records
   show “Derived from MountSize” with a link to the parent. Reserve imported
   provenance for records traced to an actual asset.

### P1 · Make a failed setup recoverable

3. **Put the error next to the field.** Use structured job findings and
   model extents. Keep the source line under Details. For this example
   show “Width X is 120 mm. The part spans 130 mm. Select a blank that
   covers the part and required allowance.” Offer “Restore 140 mm” for
   this change. The compiler still decides whether a blank is admissible.
4. **Distinguish assignments, capacity and selections.** Show “8 tools,
   highest slot T8, 13 selections including the first”. With six slots,
   identify T7 ProfileTool and T8 EdgeTool. Offer “View required tools”
   and explain that this preset has fixed assignments. Keep the package
   blocked until the actual machine and job agree. Never silently raise a
   machine limit. Test 6 → blocked, 8 → verified and 12 → verified.
5. **Keep CAM discoverable on intake.** [HeliosApp](../../../../src/app/HeliosApp.tsx)
   gates CAM on the part name `BearingMount`. The [preset](../../../../src/cam/bearingMount.ts)
   binds a specific job and shop library. Replace the name check with a
   capability result shared by toolbar and palette. For STEP show “No
   machining job is linked to this part” with actions to inspect PMI,
   measure or open a separate example. Never attach the example job by
   filename. Test an unrelated part named BearingMount as a negative case.

### P1 · Keep the reviewer on the feature

6. **Remember the review position per verified result.** Store the selected
   pass, travel distance, display layer, camera and PMI bundle in
   [CamWorkspace](../../../../src/cam/CamWorkspace.tsx). Restore them paused
   when [StockPlayer](../../../../src/cam/StockPlayer.tsx) remounts. Invalidate
   them with a new job. Test Finish → Deviation → Time → 3D stock and a
   mid-cut round trip. Both should return to the same view and travel value.
7. **Separate “Play pass” from “Show result”.** Selecting T5 Finish bore
   in public Replay jumped to event 1783. Play immediately showed event
   1784 Retract and continued into the left pocket. The downloaded HTML
   explicitly seeks near the end of a pass. Add a bounded replay from
   entry to withdrawal and keep the end preview. Label Toolpaths “Pockets
   and hub” up front and link excluded operations to Replay. Keep the
   same behavior in the offline review.

### P2 · Make the result easy to explain and share

8. **Lead with the review decision.** Put the estimated feed minutes,
   exclusions, required tools and unresolved checks together. Keep separate
   labels for planned coverage, software replay, stock comparison and
   inspection. Surface the unverified inspection notes currently collapsed
   in Coverage. Link the bore to its PMI bundle. Start dense models with
   a focused view and keep “All 37” one click away.
9. **Identify the revision.** Use the part, setup and a short program hash
   in the package filename. Include the source revision and frontend and
   runtime identifiers on the review cover. Download two changed jobs and
   verify that someone can distinguish them without opening the program.
10. **Qualify the public build.** Extend [CAM tests](../../../../tests/cam.spec.ts)
    and [Label tests](../../../../tests/label-human.spec.ts) with these
    cases. Repeat on the published URL and at 1366 × 768 before a demo.
    The public preview I used did not expose the two strongest local views.

## Evidence for replay

The original ZIP contained `program.ngc`, `job.json`, `replay.json`,
`review.html`, the CNC job, shop library, design and lockfile. The archive
passed a CRC check. The downloaded program matched the SHA-256 shown in
Package. These identifiers are specific to the original default setup.

| Artifact | SHA-256 |
| --- | --- |
| Program | `380ca9d68450d4467be7eac0119f003e24eca511fc6096114912a93f733f6ad4` |
| Packaged design | `c2e8ad998696a7d019260d86b1ec4ca9d6fd7c4e787d5bd35d30ad5eda107616` |

For the next shop visit, give the operator the example and ask them to
find the seat depth, explain why the six-slot setup fails, compare the
two feed estimates and say what still needs inspection. Then give them
a STEP without a linked job. Record the first wrong turn, any help needed
and whether they can explain the limits of the review in their own words.
