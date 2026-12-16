# Q3 · Process capability in Helios

A run answers a question about a particular process, measurement and design revision. First article readings and repeated gage trials do not become production samples. Select a characteristic with numerical limits in Quality, or enter an independent specification. The kernel evaluates the study. Helios handles entry, archival and presentation.

## Running a study

Use 2–5000 ordered values in mm, with equal subgroup sizes from 1 to 100 and at least two complete groups. A single column may begin with `Measurement`. Alternatively, paste one subgroup per row, or use the two-column header `Stream,Measurement` and supply one reading per row. Tabs and commas are accepted. Decimal points are required for fractions. Use up to nine fractional digits. A blank cell, a censored reading or an incomplete group stops analysis.

Use one machine, fixture and tool or cavity per run. A tagged mixture can be viewed but forces a hold. Split streams before pasting. Break the series at gaps, changes of setup or exclusions. Keep the original worksheet. Document the breaks in the sampling rationale. The software cannot detect an unreported gap or recover a missing time order.

Review the charts before deciding whether the distribution is suitable. Check gage resolution and cite the applicable reviewed measurement study. A matching Gage R&R study name is a reminder only. Evidence, independence and subgroup rationale require human review. Editing the underlying sample resets the review checkboxes.

A saved browser snapshot stores its original input, limits, policy, model, numerical results and revision. A new name is required for another snapshot on that revision. The ZIP contains a standalone HTML report, a normalized TSV and the full JSON snapshot. Paste the TSV to reanalyze and enter the study settings. No signed record system or automated production release is provided.

## Statistical profile v1

* The [within estimate](https://support.minitab.com/en-us/minitab/help-and-how-to/quality-and-process-improvement/capability-analysis/how-to/capability-analysis/normal-capability-analysis/perform-the-analysis/specify-the-estimation-method/) for grouped data pools the residual sums of squares with ν = N − number of groups. The default divides the pooled SD by c₄(ν + 1). Turn that correction off to reproduce the original bore drift calculation. Overall spread always uses sample SD with N − 1 degrees of freedom.
* [X̄–S control limits](https://www.itl.nist.gov/div898/handbook/pmc/section3/pmc321.htm) use S̄/c₄(subgroup size), independently of pooling for capability. [Individuals](https://www.itl.nist.gov/div898/handbook/pmc/section3/pmc322.htm) use successive absolute differences and MR̄/1.128, with moving range limits 0 and 3.267 MR̄. The first range ends at reading 2. All limits come from this run. These are retrospective charts.
* Both charts mark values beyond the limits, the end of nine consecutive points on one side and the end of six strictly increasing or decreasing observations. A tie breaks a trend. Differences within eight machine epsilons of the measurement scale are treated as roundoff.
* [Capability indices](https://www.itl.nist.gov/div898/handbook/pmc/section1/pmc16.htm) compare specification width to six SDs and each side’s mean clearance to three SDs. The smaller side determines Cpk or Ppk. One-sided specifications retain just the available side and suppress width indices. Negative clearances stay negative. Cpm uses the nearest target-to-limit distance divided by three times RMS deviation from target. The optional target is independent of the limits. PPM columns are fitted normal tails. Actual out-of-spec counts use the measurements directly.
* The [Anderson–Darling screen](https://www.itl.nist.gov/div898/handbook/eda/section3/eda35e.htm) uses estimated mean and sample SD, with [adjustment](https://rdrr.io/cran/nortest/src/R/ad.test.R) 1 + 0.75/N + 2.25/N² and a 0.752 cutoff. Lag-one autocorrelation uses the sum of adjacent centered products divided by total centered sum of squares. The ±1.96/√N band is a diagnostic. Passing these screens cannot establish normality or independence.
* The optional one-sided 95% lower bound for each limiting index k is the large-sample approximation k − 1.644854 √(1/(9N) + k²/(2ν)). This extends the [normal approximation](https://www.itl.nist.gov/div898/handbook/pmc/section1/pmc16.htm) to the pooled variance degrees of freedom. It requires N and ν of at least 25. The intervals are individual, approximate and do not provide joint 95% coverage. No within bound is calculated for overlapping moving ranges.

## Decision rules

The example policy requests 100 measurements and minimum indices of 1.33. Set the name, edition, minimum count, index threshold and choice of point estimates or lower bounds to match the review. The remaining screens are fixed in v1.

**Hold** takes precedence when evidence or assumptions are missing. Require at least 25 observations, 20 chart points, the configured sample count, a single stream, a stable chart, variation, five distinct readings, a gage increment at most 10% of within six-sigma spread and of any two-sided width, and the distribution and independence screens. Reviewer, method evidence and sampling rationale must be recorded. Unsupported bounds also cause a hold. These are local review choices.

After those checks, any observed defect or either selected index below threshold yields **Does not meet policy**. Otherwise the result is **Meets policy**. Use a separately validated method for non-normal or censored measurements, destructive nested sampling or varying group sizes.

## Verification

The [published Minitab example](https://support.minitab.com/en-us/minitab/help-and-how-to/quality-and-process-improvement/capability-analysis/how-to/capability-analysis/normal-capability-analysis/before-you-start/example/) provides 125 piston-ring diameters in 25 groups of five. With LSL 73.95, target 74 and USL 74.05 mm, all 22 numerical checks match the [published chart](https://support.minitab.com/en-us/minitab/media/generated-content/images/ncapa_piston.png) at its reported precision.

| Index | WASM | Published |
| --- | ---: | ---: |
| Cp | 1.658233 | 1.66 |
| Cpk | 1.619231 | 1.62 |
| Pp | 1.634166 | 1.63 |
| Ppk | 1.595731 | 1.60 |
| Cpm | 1.63 | 1.63 |

The independent reference deliberately lacks shop review evidence. Its report remains on hold. A separately simulated review exercises the positive decision. A threshold of 1.5 with lower bounds fails even though both point estimates exceed 1.5. Regrouping those same values as individuals flags reading 67. The synthetic bearing bore has zero defects in 100 readings, Cpk 2.711088 and Ppk 0.705565. It stays on hold.

With the matching local SDK built and linked, run the following from HeliosCAD. The offline checker needs Python, NumPy and SciPy. A local worksheet path can replace `--download`. Generated inputs and reports remain under `artifacts/local/quality`.

```powershell
node scripts/verify-capability.mjs --download
$env:HELIOS_CAPABILITY_REFERENCE = '1'
npx playwright test tests/capability.spec.ts
python scripts/check-capability.py
```

The checker independently reconstructs chart points, limits, signals, SDs, tail estimates, limiting indices, lower bounds, autocorrelation and adjusted normality statistics, and checks the expected decision for each case. It covers three browser exports and nine SDK variants including single-limit, mixed, coarse, non-normal, constant and out-of-spec processes.
