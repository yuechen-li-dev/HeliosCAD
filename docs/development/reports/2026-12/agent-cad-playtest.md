# Helios through an agent's eyes

12 December 2026 · Windows desktop 0.2.0 · local design review

See the [replay after the agent reliability changes](agent-reliability.md) for current results. This report records the baseline.

**Fix the review handoff first.** I downloaded a sensor plate while looking at an unrelated bracket. The plate was valid, its hashes matched, and it was the wrong job. A second trap is that an agent can deliver a successful PDF export with no hole dimensions.

## What I set out to do

I used two invented jobs with nominal dimensions in millimetres. No material, fit, process or tolerances were specified. These are review exercises. The checklist came before the tests.

| Task | Result |
|---|---|
| Find the compiler, examples and signature help | The first plate built from lessons 3 and 4. Ctrl+Space worked. Ctrl+Shift+Space inside Point2 showed both length arguments. On this machine PATH resolved preview.3, while the checkout reported 2.0.0. |
| Drive a four-hole pattern from stock dimensions | Passed. Changing length from 100 to 116 moved the mounts from X ±38 to ±46. Insets remained 12. |
| Check the final body, break it and repair it | Volume caught a Ø22 to Ø23 change. Mirroring the bore across X = 0 passed volume and shell checks. Exact XY sections caught it. |
| Finish the top perimeter and try bad cuts | A 1 mm chamfer worked after the pattern. A full-depth recess and an overlapping bore were refused. |
| Work through AI Author in review mode | Read, outline, edit, build, measure thickness, prepare review, download, apply and undo worked. A stale text replacement and finishing after a failed build were blocked. Connection status and tool discovery were misleading. |
| Resize a traced bracket and drill its upright | The invalid centre was blocked. The valid placement survived save and rebuild. Keeping the hole centred through the next resize required an expression. |
| Hand off STEP, GLB and PDF | Both plate revisions and the chamfer matched independent solids. The GLB was closed after welding shared positions. The counterbored PDF was reference-only. |
| Compare with CadQuery and a conventional drawing | A short workplane recipe was sufficient for the geometry. Two separate dimensioned PDF prototypes reconstructed to the correct solids. |

## Fixes in the order I would ship them

### 1. Make it hard to send the wrong file

1. Open the [adapter](../../../../fixtures/production-usage/sensor-adapter.firmament) in Local. In AI Author choose the project-workspace HTTP connection and **Review the diff first**.
2. Build the longer variant below. Prepare and export a STEP/PDF review. Download it, apply the candidate, then undo it.
3. Disconnect and open [Simple bracket](../../../../fixtures/showcase/basic-bracket/bracket.firmament) in the same Local workspace. Return to AI Author and download the draft again.

Both downloads were named `engineering-review.zip` and had identical SHA-256 hashes. The second still contained the 116 mm plate. New conversation cleared it. The manifest correctly identified the plate inside the ZIP. The download button gave no clue. The working bracket itself stayed intact.

In `src/author/AuthorPanel.tsx`, conversation reset follows workspace ID and restored revision. Local can switch files inside that identity. Bind the package to its root and document hashes. Show the part, revision and candidate status beside the download. Keep a pending candidate downloadable during review. After undo or opening another part, hide it or move it to clearly labelled history. Include a short revision in the filename. Test both root replacement and a same-name file with different content.

### 2. Tell the agent what it can really do

- The Claude Code HTTP connection said it had never connected after successful tool calls. Repeated POSTs to `/api/helios/author/local/pairing-status` returned 404. The panel swallows polling failures. Test the packaged host with its pinned backend. Report status unavailable when polling fails and use an actual successful tool call as evidence of connection.
- The deployed MCP list had 14 tools. The schema told me to use `describe_construct`. Calling it returned “Unknown Helios candidate tool.” The browser workspace has a handler in `src/author/agentWorkspace.ts`. Derive advice from the active transport's tool list and exercise every suggested tool against the packaged host. Include a way to discover Feature, Pattern, Static and Assert.Near. Those were absent as entries in the returned index.
- The Graph showed five parameters, while the adapter build returned `parameters: []`. The outline exposed Static names. Expose which values are authored, derived or editable, their units and dependents. Keep effective overrides separate.
- The built-in diff showed long Before and After blocks in a narrow side panel. For this edit I wanted to see two changed lines plus the consequences. Show length 100 → 116, mounting pitch 76 → 92, unchanged bore and updated volume check. Keep the full source available.

### 3. Carry drawing coverage through export

The CLI refused automatic generation because it found ten planes instead of six. Four of them were counterbore shoulders. The Helios export dialog warned generally about reference views. The ZIP succeeded, the PDF correctly said **REFERENCE ONLY**, and the MCP result exposed a filename and approval state but no dimension coverage. The STEP and GLB were usable.

Return per-file coverage through the existing compiler plan, export UI, MCP and review manifest. Show **Reference only · four counterbore depths and five hole locations missing** when those omissions are known. Let an agent request a complete nominal drawing and receive an explicit refusal while keeping the successful geometry exports.

Start with rectangular stock and disjoint, coaxial two-stage through holes. Prove the shoulder, shaft, entry side and depth from geometry. Reuse the existing hole schedule. Group only identical stacks, dimension the stock, and add a section through a mounting row. Reject ambiguous stacks. Keep limits, material and approval separate. The plain-hole control already produced the right stock dimensions and all five coordinates.

### 4. Let an agent check design intent without aiming a ray

The build summary named `mounts_NE`, reported the shaft diameter and local centre, and listed the shoulder and counterbore faces. To ask for depth I still had to pick two faces with world-space rays inside a JSON string. For the 116 mm plate, rays along −Z from (35,20,30) and (50,20,30) targeted the top and NE shoulder. Both exact and approximate requests refused the trimmed pick. The top-to-bottom control returned 12 mm analytically.

Expose an evaluated hole stack with a stable feature key, local frame, world axis, centre, entry, exit, diameter and shoulder depth. Include evidence quality. Let an agent assert the centre and depth from that result, independently of mass. Keep the current ray tool for interactive picking. The overlap error identified both features but gave no corrective distance. Report the actual separation and required clearance where established.

### 5. Make viewport placement editable as design intent

In Graph → Parameters change uprightHeight from 40 to 52. Select UprightSeat and add a Ø6 through hole. Local X = 1 blocks Apply and suggests moving inward. X = 10, Y = 35 works. The saved STEP cylinder centre is (1.5, −10, 38). A local height of 35 starts at the 3 mm heel.

Increase width from 20 to 26. The literal placement now gives world Y = −16, three millimetres off centre. Changing `Point2(10mm, 35mm)` to `Point2(width / 2, 35mm)` via MCP gave Y = −13. Undo restored the original widened source byte for byte. Offer **Centre across width** and **Offset from edge** beside the numeric fields, with labelled local axes in the preview. Preserve deliberate absolute coordinates. The existing language already represents the relationship.

## Replay and comparison

Use the current Aetheris CLI. These commands run from HeliosCAD in PowerShell.

```powershell
$a = '../Aetheris/Aetheris.CLI/bin/Release/net10.0/aetheris.exe'
$f = 'fixtures/production-usage/sensor-adapter.firmament'
$d = 'artifacts/local/agent-replay'
New-Item -ItemType Directory -Force $d | Out-Null
& $a validate $f --json
& $a measure $f --json
& $a build $f --output "$d/plate.step" --json
& $a verify "$d/plate.step" --evidence-dir "$d/verify" --json
& $a analyze section "$d/plate.step" --xy --offset 8 --out "$d/top.svg" --json
& $a drawing generate $f --out-dir "$d/drawing" --json
```

The last command should currently refuse with `drawing-definition-incomplete`. For a control, change both Counterbore type arguments to Shaft and remove the two counterbore fields, the variant-specific volume check and the new `Assert.Near Hole mounts_NE` check. For the chamfer trial, use the original holes, omit the old volume check and add `EdgeFinish<Chamfer> rim { face: +Z; target: Boundary; distance: 1mm }` at the end of Modify.

The independent volume in mm³ is `L × 64 × 12 − π × (11² × 12 + 4 × (3.3² × 5.5 + 5.5² × 6.5))`. Change the length and expected volume together. The 0.001 mm³ check is a numerical verification allowance. It says nothing about machining tolerances.

| Variant | Volume in mm³ | Independent result |
|---|---:|---|
| 100 mm | 69014.88208 | One valid solid |
| 116 mm | 81302.88208 | One valid solid |
| 100 mm with chamfer | 68852.21541 | One valid solid |

For these three cases and the plain control, `verify` reported valid STEP reimport and `ExternalInspectionPending`. I did not request CAD Assistant. The independent checks below ran separately.

CadQuery 2.8.0 used a centred box on XY, a construction rectangle, its vertices, `cboreHole` and an offset `hole`. The chamfer preceded drilling to isolate the four perimeter edges. Firmament took more text but kept the mounting recipe and site names, and accepted the rim after drilling. Open CASCADE's two directional solid differences returned zero volume for all three CLI exports, the UI STEP and the MCP review STEP. This is a bounded comparison, not a general kernel benchmark.

For a compact location check, take XY sections at Z = 3, 5.49, 5.51 and 8. Each must have six closed loops. The centre bore has radius 11 at (+6,+3). Mounts at (±(L/2 − 12), ±20) have radius 3.3 below Z = 5.5 and 5.5 above it. Changing +6 to −6 passes the volume check and fails the first section. This makes a useful negative control. The 120 × 80 grid map was 17.4 MB. The equivalent single section for checking the five opening centres was 15.7 KB.

The ReportLab comparison sheets used the measured exported geometry. A separate script read the visible dimension text and table, constructed solids and compared them against both original STEPs. Both directional differences were zero. This tested these two layouts with a known table format. It does not qualify a general drawing reader or a production manufacturing process.

**Scope.** Helios main `02a2813` differed from the 0.2.0 Windows archive source `2deb9e3` only in test and qualification files. Aetheris `94fbf4e1` matched the tree at `cacce0be`. I used the extracted desktop app with its WASM worker in Chromium, Graph, Source and AI Author, plus a local MCP client over the advertised Claude Code HTTP transport. I did not use a provider account, the public website or a real Claude Code session. No product code was changed.
