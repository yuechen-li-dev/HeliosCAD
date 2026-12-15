# Shop review follow-up

15 December 2026 · HeliosCAD and Aetheris · local build

The [quoting desk walkthrough](machine-shop-ux-playtest.md) found that two
inspection records shared a caption. Aetheris now gives each record its own
formatted measure, while keeping the combined drawing placement. Helios
links generated measures to their authored parent. For an imported STEP,
Label shows the file's requirements separately.

## What to try

| Starting point | Action | Expected result |
| --- | --- | --- |
| Bearing mount → Label | Open the derived counterbore depth | The parent MountSize opens. The diameter reads 4X Ø11 and the depth reads 4X ↧6.5. |
| Graph → Parameters | Change headSeatDepth to 7, inspect CAM → Mounting and Undo | Depth follows the edit and returns to 6.5. |
| Export → STEP AP242 | Reopen the STEP, then press Ctrl+Shift+P and enter CAM | The imported records retain the two values. A dialog explains that the part has no linked job. |
| CAM → Setup | Enter 120 mm for Width X | The field identifies the 130 mm span. Restore changes only the width. The compiler still checks the stock and allowance. |
| Machine limits | Try six slots, then eight | T7 ProfileTool and T8 EdgeTool are outside the six-slot magazine. The verified eight-slot job uses eight tools and 13 selections, including the first. |
| Replay | Select T5 Finish bore, then Play pass | Playback includes approach, cut and withdrawal and stays on the bore. Show result displays the last cut. Check the downloaded HTML too. |
| 3D stock | Switch to Time and back mid-pass and again at Finish with Deviation selected | Travel, pass and display mode survive. Playback resumes only on request. Editing the setup discards the old stock view. |

The CAM link belongs to the gallery example. Opening an unrelated source
with the same filename and model name does not assign the preset. The
download filename now includes OP10 and a program hash prefix. Identical
programs can still have different source revisions. Use the receipt to
compare their inputs.

## Scope and evidence

The Aetheris affected lane passed all 13 projects including slow tests.
The production SDK was built locally from the changed source before its
commit, so the test build displays the parent revision b1e94e77. The new
Helios pin is a64ab769. Rebuild from that commit for publishing.

Chrome at 1366 × 768 passed four CAM scenarios and the separate STEP Tools
Boxy import and labeling test against the local production frontend and AOT
runtime. The first run showed that Enter in the command palette also activated
the newly focused dialog button. Consuming the key in the palette fixed the
intake workflow. The final run exercised WebGPU playback, a mid-cut and final
round trip through Time, and the offline bore replay. All 375 Helios tests
passed. TypeScript passed and ESLint reported 38 warnings with no errors.

Each downloaded archive passed its CRC check. Program SHA-256 matched the
receipt in all three packages. The baseline hash matches the walkthrough.

| Tool plan and order | Events | Selections | Program SHA-256 prefix |
| --- | ---: | ---: | --- |
| Original | 2,235 | 13 | 380ca9d684 |
| Compared tools, original order | 1,381 | 12 | 05044dd128 |
| Compared tools, grouped | 1,378 | 10 | 114f0ec48f |

Remaining review work includes a single inspection and estimate summary,
a less crowded initial Design view, full build and revision identification
on the review cover, independent PDF and GLB checks and a public URL replay.
The tests cover software review. They establish no physical machine or
inspection result.
