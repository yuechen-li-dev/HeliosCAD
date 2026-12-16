# Crossed Gage R&R verification

Helios stores study membership, randomization seed, procedure, gage, trial history and the design revision in the same local Quality store as first articles. A study uses one characteristic and one physical gage. Recording a second operator's first-article result does not start a study. **Collect** hides earlier readings during entry. This is a procedural aid. Anyone with local access can open **Readings**.

The browser sends the current reading for each part, operator and trial to Aetheris through the CAD worker. The same kernel entry point serves the SDK. Corrections require a reason, preserve the old entry and invalidate the analysis. Spreadsheet imports require explicit trial numbers. Their event order is the submitted row order and the recorded time is the import time. The software cannot verify how the parts were actually measured.

## Calculation

Every part must have the same number of measurements by every operator. The two-way random-effects model tests part and operator against their interaction, then interaction against within-cell variation. The default matches the [Minitab example](https://support.minitab.com/en-us/minitab/help-and-how-to/quality-and-process-improvement/measurement-system-analysis/how-to/gage-study/crossed-gage-r-r-study/before-you-start/example/). At interaction p ≥ 0.05 it combines the interaction and residual sums of squares and degrees of freedom and refits the main effects using that error. Both tables are retained. Select **Always retain interaction** before collection to use the full model regardless of the test. A zero denominator gives an undefined test and prevents automatic pooling of an untestable interaction.

The [component calculations](https://support.minitab.com/en-us/minitab/help-and-how-to/quality-and-process-improvement/measurement-system-analysis/how-to/gage-study/crossed-gage-r-r-study/methods-and-formulas/gage-r-r-table/) retain negative raw estimates, then use zero for those components in totals. Reproducibility includes the operator and any retained interaction. Total gage variance adds repeatability. Contribution uses variance ratios, study variation uses SD ratios and percent tolerance uses six gage SDs divided by the full specification width. The denominator for study variation comes from the study parts. No historical process SD is assumed. [Distinct categories](https://support.minitab.com/en-us/minitab/help-and-how-to/quality-and-process-improvement/measurement-system-analysis/how-to/gage-study/crossed-gage-r-r-study/methods-and-formulas/number-of-distinct-categories/) use the floor of 1.41 times part SD divided by gage SD, with a minimum of one. Zero gage SD leaves that count undefined.

The range chart uses the mean within-cell range and [NIST D3 and D4 factors](https://www.itl.nist.gov/div898/handbook/pmc/section3/pmc321.htm) for the trial count. Its warnings are prompts to investigate. Neither a clean chart nor the absence of a significant interaction establishes acceptance, calibration, bias or long-term stability.

## Reproduce the check

Build and link the local Aetheris web SDK first. Run these commands from HeliosCAD in PowerShell with Chrome and the Playwright dependencies available. The Python comparison requires NumPy and Python 3.10 or newer.

```powershell
node scripts/verify-crossed-gage.mjs --download
$env:HELIOS_GAGE_REFERENCE = '1'
npx playwright test tests/crossed-gage.spec.ts
python scripts/check-crossed-gage.py
```

The Node check accepts a local [GageData.MWX](https://support.minitab.com/en-us/minitab/media/generated-content/datasets/GageData.MWX) path instead of `--download`. It checks the SHA-256, assigns trial numbers in worksheet order within each part and operator, and runs all 90 readings through WASM. The browser test pastes the worksheet as an independent study with width 8 and verifies the exported report, measurements and numerical results. Without the environment variable the two synthetic browser tests still run. Reference files stay under `artifacts/local/quality`.

| Quantity | Helios | Minitab |
| --- | ---: | ---: |
| Interaction F | 0.433721 | 0.434 |
| Interaction p | 0.974106 | 0.974 |
| Pooled error DF | 78 | 78 |
| Total GRR variance | 0.091429 | 0.09143 |
| Contribution | 7.76% | 7.76% |
| Study variation | 27.86% | 27.86% |
| Tolerance | 22.68% | 22.68% |
| Distinct categories | 4 | 4 |

All 72 published numeric entries matched at the displayed precision. The range warning identifies operator B on part 4. As a second check, the Python script reads the browser ZIP, fits nested models by least squares and integrates the F density by Gaussian quadrature. The largest absolute discrepancy across the 35 ANOVA entries was 3.41 × 10⁻¹³.

A separate eight-reading example retains the interaction (F = 144), with negative operator and part estimates. Native tests also exercise constant readings, a large nominal shift, forced retention, missing observations and duplicate trials. The bearing mount workflow uses the actual 0.021 mm bore width with synthetic observations to exercise resume, correction and restore. These studies do not qualify a real shop gage.
