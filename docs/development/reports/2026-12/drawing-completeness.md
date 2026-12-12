# Drawing checks for the two agent jobs

December 12, 2026

The [earlier review](agent-reliability.md) checked the source and STEP in a draft package. A drawing could still be a reference view. The [browser tests](../../../../tests/agent-review.spec.ts) now open each package and check what the compiler could dimension. The drawing status is independent of the candidate hash and human approval.

## What the drawings say

The revised sensor adapter measures 116 × 64 × 12 mm. Four mounting holes are Ø6.6 through with Ø11 counterbores 6.5 mm deep from the top. The table gives X positions 12 and 104 and Y positions 12 and 52. The Ø22 through hole is at 64, 35. Those are edge coordinates. The same point is 6, 3 from the stock centre.

The bracket measures 30 mm along the foot, 52 mm high and 26 mm wide. Each wall measures 3 mm. R1 is Ø6 through at 13, 38 in the right view. Its centre is halfway across the upright after the width change.

Neither job specified all limits or material. Both drawings identify the missing requirements. The chamfered block used as a control receives reference views and a visible warning.

## Reproduce the check

Run the agent-review Playwright tests against the standalone host with a local results directory. Preserve both review ZIPs. In a Python environment with CadQuery and PyMuPDF, run

```powershell
python scripts/check-review-drawings.py <results-directory>
```

The [checker](../../../../scripts/check-review-drawings.py) reads printed dimensions and coordinates from the PDF, constructs a solid, then opens the STEP in the same ZIP. It compares volume and cuts each solid from the other. This checks these two single-sheet layouts only. A changed layout or unsupported feature should trigger a review of the reader.

| Job | Rebuilt volume (mm³) | Extra (mm³) | Missing (mm³) |
| --- | ---: | ---: | ---: |
| Adapter | 81,302.882077 | 0 | 0 |
| Bracket | 6,077.176998 | 0 | 0 |

The check uses a 0.00001 mm³ threshold. A matching solid establishes nominal shape for these examples. It cannot establish tolerances, fits or a manufacturing process.

Aetheris also reads the exported labels back from PDF, SVG and editable PPTX. The regression suite drops a through callout from a valid SVG and checks that the audit rejects it. A bottom-entry test exposed a separate defect in the cut itself. The regression checks both the recess opening and the printed side.

The [export guide](../../../public/exports.md#read-the-drawing-status) explains the user-facing result.
