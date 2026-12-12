# Agent reliability replay

12 December 2026 · Windows · Helios desktop host with production WASM

The [original playtest](agent-cad-playtest.md) found two wrong results that looked convincing. A valid review ZIP followed the user to a different part. A mirrored bore passed every source check. The two jobs below are now [release usage tests](../../../../tests/agent-review.spec.ts).

## Sensor adapter

Start with the [100 mm plate](../../../../fixtures/production-usage/sensor-adapter.firmament). The first build returns all five Graph dimensions, including the pitch expressions. The advertised HTTP tools include `describe_construct`. I could ask about Static, Feature, Pattern and Assert.Near. The connection indicator registered the client.

Moving the Ø22 bore from X = +6 to −6 leaves volume unchanged. The new source check rejects the edit and reports both coordinates. Lengthening the plate to 116 mm still requires updating the independent volume check. The northeast mount moves from (38, 20) to (46, 20).

Previously two attempts to pick the counterbore shoulder by ray failed. Now one `measure` call with this request string gives the shaft, mouth, shoulder depth and direction.

```json
{"mode":"hole","feature":"hole:plate.mounts_NE"}
```

The shaft is Ø6.6, the recess is Ø11 × 6.5 deep and the hole runs from (46, 20, 12) to (46, 20, 0) mm. Its local centre comes from evaluated placement. The world coordinates and diameters come from named circular boundaries on the final body. An unverified recess cannot satisfy a depth check. Use `aetheris measure <file> --json` for inspection and `validate` to enforce the checks.

I downloaded the pending ZIP, checked its source and export hashes, applied it and undid it. Separate runs covered discard, replacing a file with different content under the same name, and switching to the bracket. Each invalidation removed the download. The source fingerprint identifies the document set. It conveys no approval or drawing completeness.

I sectioned the downloaded STEP at Z = 3, 5.49, 5.51 and 8 mm. All five openings matched on both sides of the shoulder. CadQuery imported one valid solid and found zero volume difference in both directions against its own workplane construction. The CLI exports of the 100 mm, 116 mm and chamfered plates passed the same comparisons. Overlap, full-depth counterbore and a changed shaft diameter still failed validation.

## Traced bracket

I raised the upright to 52 mm and picked its seat in the viewport. Apply was disabled at local X = 1 mm. A Ø6 hole at (10, 35) worked. After widening the bracket to 26 mm, the entry point was (3, −16, 38). The 13 mm local centre check rejected the literal placement. Using `Point2(width / 2, 35mm)` gave an entry of (3, −13, 38), an exit of (0, −13, 38) and a depth of 3 mm.

The first undo after a multiline edit failed on Windows. The agent inserted LF into a CRLF document and the editor normalized the result during application. The candidate now follows the editor's line-ending convention before compilation, hashing and review. The test saves the source before the edit, applies the checked correction and compares the saved undo result byte for byte.

## Verification

- Both jobs passed in one 35.8 second production browser run, including the byte-for-byte undo check. This timing measures the scripted interaction on one computer and excludes model inference.
- The combined production run passed all ten browser cases. It also covered blind, counterbored and countersunk depth guidance. The old test required the kernel to refuse a second hole beside a blind one. The new test verifies that overlap is blocked and that the separated pair exports with two cylindrical surfaces and the original conical tip. A separate case still checks conversion to two through-holes.
- Helios passed 355 tests. The production frontend build succeeded. Lint reported 39 existing hook warnings and zero errors with ignored local caches excluded.
- Aetheris `affected` completed across 21 projects with zero failed projects. Two drawing tests were skipped. The first runs overlapped the WASM build and produced intermittent kernel and assembly test failures. The final run used two project workers and `DOTNET_PROCESSOR_COUNT=4`. No geometry tests or time budgets were weakened.
- The desktop STEP hash was `2e35583db6849ff369a80aea503c137505427709870308fdd3cab4ddb931f05c`. The replay matched this file after the line-ending fix.

## Scope

The desktop test used a self-contained local build of the pinned host and a Playwright MCP client over the Claude Code HTTP connection. It required no paid provider session. Production builds used Aetheris `fb442d85` and Leviathan `651215cf`. Run the two tests as part of `node scripts/qualify-standalone.mjs --usage` on a packaged build.

The named checks cover through-holes with identifiable rims, including supported counterbores, countersinks and keyed pattern members. Blind holes and unlabelled imported geometry still need other evidence. A fixed coordinate assertion records a design target for that revision. The bracket's placement expression drives future changes. In this replay the literal 13 mm assertion needed an edit each time the target width changed.

At the time of this replay the counterbored drawing was reference only. The [drawing follow-up](drawing-completeness.md) reconstructs both parts from their PDFs and compares them with the STEP files.

## Follow-up on hole placement

Pick the upright of **Simple bracket**, choose **Add hole on selected face**,
then choose **Centre across width** under **X placement**. Drag the gold ring
along the upright or enter the local Y coordinate. **Check center and diameter
on rebuild** adds a named check in the same Apply operation. Its tolerance
defaults to 0.001 mm and controls the numerical check only.

With the upright height set to 52 mm and local Y set to 35 mm, the standalone
browser test saved the following expressions and measured the rebuilt holes.

| Placement | Local X at 20 mm | Local X at 26 mm | Entry in world coordinates at 26 mm |
| --- | ---: | ---: | --- |
| Centre across width, `width / 2` | 10 | 13 | (3, -13, 38) |
| 5 mm from maximum X, `width - 5mm` | 15 | 21 | (3, -5, 38) |
| Absolute, `10mm` | 10 | 10 | (3, -16, 38) |

The check records the chosen relationship separately from the feature.
Changing only the feature to a fixed or mirrored point fails once it differs
from the expected point. If the initial pick itself is wrong, the generated
check preserves that mistake. Use an independently specified target for a
mating interface.

Relative placement requires a named length with a literal millimetre value
and a matching full face extent. It covers the extrusion direction on
profile side faces and the named size axes on the top of a Box. A second
test resized a Box from 60 by 40 to 70 by 46 mm. The measured centre was
(-25, 15) mm, keeping 10 mm from minimum X and 8 mm from maximum Y.
Other axes keep absolute placement. The rebuild checkbox applies to
through-holes with measurable rims.
