# Quality in Helios | From a drawing balloon to a measurement

Design review · 15 December 2026 · Proposal, with a local interaction study

**Start with a pasteable first-article worksheet generated from a frozen part revision.** Select a red cell and see the exact hole on the part. Select that hole and see its requirements, actuals, instrument and source report. The next batch can reuse the mapping. This is the demo I would take to a machine shop.

Give **Quality** its own entry beside Design and CAM. A shop inspecting a customer STEP file may never generate a toolpath. Use the same characteristic identities in Design, CAM, Quality and exports. Keep the three questions separate.

| View | What the shop needs to know | A row represents |
| --- | --- | --- |
| First article | Have we accounted for the requirements on this revision, and what did we find? | One requirement at one applicable location on an identified article, or a linked evidence obligation |
| Capability | What does variation over time say about this process relative to the specification? | One production unit in manufacturing order, with subgroup and process context |
| Gage R&R | How much variation comes from the measurement system? | One blinded measurement of a known study part by one appraiser in one trial |

The same gage may appear in all three views. Repeated readings of the same ten parts cannot become a production sample. Four holes on one part are four sites on one unit. Treating them as four independent parts can make the statistics look much more convincing than they are.

## What we have today

Ran the Release Aetheris CLI on `fixtures/Canonical/CNC/bearing-mount-production.firmament` with `validate --json`. The job includes `fixtures/Canonical/PMI/showcase-bearing-mount.firmament`. The returned `firmamentV2Validation.inspectionPlan` has 37/37 items assigned, `complete=true`, zero limit reviews and nine note reviews. **This proves planning coverage. It contains zero observed measurements.**

| Group | Plan items | Sum of quantities | Interpretation |
| --- | ---: | ---: | --- |
| Datum definitions | 3 | 3 | References for setup and controls |
| Dimensions | 20 | 39 | Resolve limits and occurrence identities |
| Geometric controls | 5 | 8 | Keep zone, modifiers, datum order and evaluation scope |
| Notes | 9 | 9 | Review applicability, certificates, process or finish evidence |

Those quantities are neither a count of probe touches nor a promised number of report rows. A single CMM report may support multiple requirements. A pattern control may require one joint evaluation with individual deviations attached.

* `MountSize` is a four-target callout. Its primary `featureId` points to mountA. The target list identifies mountA through mountD. The compiler already separates Ø6.6 ±0.1, counterbore Ø11 ±0.1 and depth 6.5 ±0.1. That gives twelve size results. The last two limits come from `Prototype.linear`. Show their provenance. Preserve `MountLocation` as a related position control with four sites, Ø0.25 at MMC and datums A/B/C.
* `PocketCorner` has quantity eight and targets `left.Radius` and `right.Radius`. Those strings cannot identify eight corners. Require explicit occurrence IDs from the producer or a reviewed map. Keep a grouped report with ambiguous locations as grouped evidence. Never silently zip eight readings to two targets.
* `BoreSize` is Ø22 +0.021/−0 mm and assigned to `CheckBore` every part. There are **two** limits, 22.000 and 22.021 mm. A zero lower deviation is meaningful. A genuinely absent lower limit needs different analysis.

### Where to connect

1. In Aetheris, `Aetheris.Kernel.Firmament/Cnc/ComposeRemoval.cs` already calls `InspectionPlan.Derive` in `Cnc/InspectionPlan.cs`. `Cnc/FirmamentCncCompiler.cs` assigns method, frequency and step. Extract the common requirements projection before CAM assignment and expose a versioned, job-independent `CharacteristicPlan` through CLI and Web Runtime. Preserve unresolved inputs. CAM can enrich that plan. Avoid importing tooling or stock requirements just to inspect a part.
2. In Helios, `src/cam/bearingMount.ts` and `src/cam/JobReview.tsx` currently regroup the smaller removal summary and annotation strings by name. First spike the richer `job.inspectionPlan.items` through `Aetheris.Web.Runtime/Program.Cnc.cs` and assert the actual browser payload against CLI. Use presentation strings for display only. Standardize the shared plan DTO before adding a second producer.
3. Feed native semantic PMI, supported imported AP242 semantics and reviewed overlays into the same projection. Relevant seams include `Aetheris.Kernel.Core/Step242/Step242SemanticPmiInspector.cs`, the InlineStep path, [the Helios interchange guide](../../../public/solidworks.md) and Aetheris `docs/public/firmament/step-import.md`. Audit the supported subset with fixtures. Direct production-quality results capture on arbitrary STEP is proposed work.

For AP203/214, retain original bytes, hash and drawing revision. Reference the imported solid, annotate it in Helios and retain author, reference, units and approval for each requirement. Export AP242 where supported and compare reimported semantic properties and targets. Conversion alone cannot recover missing tolerances. Distinguish imported semantics, a reviewed overlay, presentation-only text and a suggested geometric measurement. Geometry may propose a feature. A human confirms the design requirement against the authority. A missing or unsupported callout stays visible in the reconciliation list even if no geometry binds.

## What belongs in Firmament

Use existing `Record` + `Static Table` for typed configuration columns, shop defaults, sampling plans, allowable methods, study recipes and deterministic test data. A Concept can require `RowType[]` and a Struct can supply a named policy. The current [language reference in Aetheris](https://github.com/yuechen-li-dev/Aetheris/blob/master/docs/public/reference/language/data-and-choices.md#tables) describes typed rows and the restriction on tolerances in collection cells. Keep the resolved drawing limits on the characteristic. Avoid duplicating tolerances in the table.

This small example passed the local CLI validator. The coupon simply gives the example a model. The table demonstrates the existing syntax and type checking. No study executor is implied.

```firmament
Model StudyExample {
  units: mm
  Record CrossedDesign { parts: Int; appraisers: Int; trials: Int }
  Static Table designs: CrossedDesign {
    parts:      [10, 12]
    appraisers: [3, 3]
    trials:     [2, 3]
  }
  Static selected: CrossedDesign = designs[0]
  Box coupon { size: [50mm, 20mm, 8mm] }
}
```

Bind a selected recipe to a characteristic, a specific measurement method and a customer policy **in the quality plan** first. Promote that binding to a standard-library contract once two different shops or fixtures exercise it. The policy should carry method/version, required evidence, sampling and decision settings. Freeze the resolved policy and its hash at run creation, including any rolling table edition. A design assertion can verify that relevant characteristics have a policy. A separate evaluation consumes a named, immutable evidence snapshot and returns findings with reasons. Editing a measurement must never recompile the solid.

### A minimal durable record

| Object | Important fields or key |
| --- | --- |
| Baseline | Part and revision, model and drawing hashes, source dependencies, effective PMI and policy hashes, units, compiler version, review status |
| Characteristic | Stable ID plus version, parent callout, kind, scoped targets, effective limits or control definition, provenance, balloon, view/bundle, drawing zone, method |
| Occurrence | Characteristic version, part/assembly occurrence path, feature or pattern member, local site, visual locator, reviewed mapping and evidence |
| Run | Purpose, baseline, lot/route, machine/setup, study recipe, selected gage/method and calibration reference, decision rule, analysis settings |
| Observation | Run, occurrence or group, specimen, sequence/time, subgroup or trial, appraiser, gage, raw token and unit, canonical decimal, source file hash and cell, event ID |
| Evidence | Attachment hash, certificate/report page, linked obligations, reported values or dispositions, uncertainties and reviewer |
| Decision | Exact input event IDs, method/version, result and reason, exclusions, NCR reference, reviewer and timestamp, superseded decision |

Use persistent scoped IDs, with content hashes to detect changes. A face index, balloon number, display name or array position is a locator. Preserve cross-revision lineage separately. An unchanged feature with a tighter limit gets a new characteristic version. Renumbering a balloon should leave its identity intact. Reimport, split/merge or uncertain matches open a diff for the reviewer. Never auto-transfer acceptance. A partial FAI records the prior report, change reason, impacted set and reviewer.

For a browser-first pilot, use a separate local IndexedDB store with atomic import batches and content-addressed attachments. Keep raw events and corrections with explicit supersession and reasons. Make a portable, versioned ZIP with manifest, baseline, mappings, observations, evidence and decisions. Verify hashes on restore. Warn about temporary storage and quota failures, and exercise backup and recovery. Keep customer results out of `src/app/localProject.ts` design sharing by default. Hashes alone cannot demonstrate signer identity. A controlled multi-user record needs access control, retention, backups, audit and signature requirements agreed with the shop.

## The shop interaction

Open **Quality → First article**. Confirm part number, revision, work order, serial or lot, governing drawing and customer profile. Show three separate counters for plan reconciliation, evidence collected and decisions outstanding. Start on the selected PMI bundle with a persistent unresolved count across all bundles. Selecting a result isolates its annotation and highlights the location. The result remains operable with a keyboard and a drawing alone.

1. **Map once.** Accept tab-separated clipboard text and CSV in long or wide layout. Offer generated headers and an empty template. Map instrument column IDs to characteristic occurrences, units, decimal convention and purpose. Offer a preview of the first few rows, unmatched columns, duplicate keys and conversions. Save the confirmed mapping against a baseline and header fingerprint. A changed header order, spec conflict or revision needs reconciliation.
2. **Stage, then commit.** Show source values beside normalized readings. Keep leading zeros in serials and retain precision. Empty, censored, text, zero, invalid and out-of-limit each mean something different. Block ambiguous units, malformed shapes, unsupported values, duplicates and formula cells. Retain valid out-of-limit readings prominently. Preserve source bytes when importing files. Clipboard text cannot establish the original workbook or reveal formulas behind copied values. Escape formula-like text on spreadsheet export. Commit once with idempotency and a receipt, or cancel without writes.
3. **Review exceptions.** Compare unrounded decimal values in canonical units. A reading of 6.724 on mountC is 24 µm above 6.700. Show the raw row, highlight C and open the NCR workflow. A remeasurement adds evidence and preserves the original. Decision states should distinguish missing, needs review, accepted, nonconforming and approved non-applicability. Keep the reason for any exclusion.
4. **Complete the record.** Attach material and process certificates, method references, functional evidence and applicable notes. Route basic dimensions, references and datum definitions to the controlling requirement or review. For position with MMC, support the reported CMM evaluation, datum alignment, size and applicable bonus evidence. Hold ambiguous results for review. Avoid independent X/Y checks or adding bonus from arbitrary size readings.
5. **Export and reopen.** Include the ballooned reference, measured values, exceptions and evidence index in a human-readable report plus lossless data. Reopening on another machine should reproduce the row-to-feature links and calculation inputs without network access.

Start with an accessible React table, sticky identifiers, range selection, keyboard navigation, native paste events and a separate import dialog. Normalize the data behind it so a grid replacement cannot change decisions. At 37 items and 60 study readings, a spreadsheet engine is unnecessary. Benchmark a virtualized grid on a large CMM file later. [AG Grid’s React clipboard](https://www.ag-grid.com/react-data-grid/clipboard/) is an Enterprise feature, so decide on licensing before adopting it. Keep statistical computations in a shared testable .NET library exposed to WASM and CLI. React owns interaction and chart rendering.

## Standards and analysis profiles

These are proposed product defaults and validation targets. Public guidance can inform a prototype. Qualifying a customer report requires the applicable controlled documents, customer-specific rules and representative acceptance files.

### FAI and first-piece checks

Default to a neutral shop inspection report. An internal first-piece check can use a selected subset. A full first article needs a reviewed accountability pass against the design record, including characteristics and notes absent from machine-readable PMI. A populated measurement table cannot establish that completeness.

For aerospace, offer a separately versioned profile for [SAE AS9102C](https://saemobilus.sae.org/standards/as9102c-aerospace-series-first-article-inspection-requirements) and [IAQG 9102](https://iaqg.org/standard/9102-first-article-inspection-requirement/). Organize evidence around Form 1 part accountability and report scope, Form 2 materials, special processes and functional tests, and Form 3 characteristic accountability, verification and results. Include drawing or digital reference, requirement, actual, evidence, nonconformance and review traceability. The [IAQG forms page](https://iaqg.org/standards/forms/) assigns revision control to the user and prohibits altering the forms. Start with a field mapping and customer-authorized export into the current controlled workflow. Avoid branding a custom worksheet as a compliant FAIR. Automotive PPAP submission is separate scope.

A measurement's relation to the specification and the release decision are distinct. Apply a documented acceptance rule with uncertainty and guard band where required. If required inputs are missing, show review pending. Preserve design limits for capability analysis independently. See [ILAC G8 guidance on conformity decisions](https://ilac.org/publications-and-resources/ilac-guidance-series/).

### Process capability

Begin with continuous, approximately normal measurements from a defined process. Require a confirmed sampling order and subgroup rationale. Record the machine, fixture, tool or cavity, lot and revision. Offer stratification before pooling. Chart individuals and moving ranges for ordered singles, or subgroup means and ranges or standard deviations for grouped data. Display actual control limits separately from specification limits. Record exclusions, stability evidence, distribution review, effective sample size and measurement-system suitability before making a qualification decision. [NIST’s capability guidance](https://www.itl.nist.gov/div898/handbook/pmc/section1/pmc16.htm) explains the assumptions and sampling uncertainty.

* For the first two-limit profile, compute `Cp = (USL − LSL) / (6s_w)` and `Cpk = min(USL − mean, mean − LSL) / (3s_w)`. Compute `Pp` and `Ppk` with overall sample deviation `s`. Show each side separately. For a single actual limit, show the corresponding upper or lower index. A width-based index needs two limits. Keep negative indices visible when the mean lies outside specification.
* Pin the within estimator, subgroup rules, bias correction, moving-range length, exclusions and confidence interval method. For the demo, `s_w² = Σ[(nᵢ − 1)sᵢ²] / Σ(nᵢ − 1)` with no correction. For singles, an explicitly selected moving-range method is possible. Document how sequence breaks are handled. See [estimator options](https://support.minitab.com/en-us/minitab/help-and-how-to/quality-and-process-improvement/capability-analysis/how-to/capability-analysis/normal-capability-analysis/perform-the-analysis/specify-the-estimation-method/) and [interpretation of within and overall results](https://support.minitab.com/en-us/minitab/help-and-how-to/quality-and-process-improvement/capability-analysis/how-to/capability-analysis/normal-capability-analysis/interpret-the-results/key-results/).
* No supported estimator, zero variation, inadequate resolution, incompatible groups or insufficient observations should produce a green badge. An unstable process can show exploratory numbers with reasons for withholding the verdict. Non-normal data, censored measurements and bounded geometric deviations require separate validated methods. A target such as 1.33 belongs in the customer profile, along with the sample rule and applicable confidence bound. Keep editions explicit in completed runs, including the [joint AIAG/VDA SPC publication](https://www.aiag.org/about-aiag/newsroom/articles/2026/07/01/international-cooperation-for-higher-quality--vda-and-aiag-publish-joint-standard-for-statistical-process-control-in-the-automotive-industry) where applicable.

**Reproducible drift case.** For subgroup indices 0 through 24, generate four values in µm above 22 mm using `10.5 + (i − 12) × 2/3 + offset`, with offsets −1.5, −0.5, 0.5 and 1.5. All 100 lie between 22.001 and 22.020 mm. Cpk is 2.711088 and Ppk is 0.705565. The 16 µm shift in subgroup means consumes most of the 21 µm tolerance. Use this deterministic example to test calculations and the hold state. It is deliberately structured data, unsuitable for capability inference.

### Gage R&R

Start with a balanced crossed variables study. Each appraiser measures every part repeatedly using the defined method. A useful starter recipe is 10 parts × 3 appraisers × 2 trials. Choose parts spanning expected process variation, representative appraisers and adequate replication for the aim. Randomize order within replicates, keep the randomization seed and actual sequence, conceal prior values and identify the instrument, fixture, resolution, calibration and method. A review matrix can be sorted by part while the entry screen follows the blinded order. See [AIAG MSA](https://www.aiag.org/training-and-resources/manuals/details/MSA-4) and [crossed study design considerations](https://support.minitab.com/en-us/minitab/help-and-how-to/quality-and-process-improvement/measurement-system-analysis/how-to/gage-study/crossed-gage-r-r-study/before-you-start/data-considerations/).

* Require unique part/appraiser/trial keys. Show a missing cell by name. Never impute a trial or silently average repeats. Flag gage changes or confounded operators. Use a different design for destructive tests, nested data or attribute agreement. Bias, linearity and stability need their own evidence.
* Fit a two-way random-effects ANOVA with part, appraiser, interaction and residual. Publish sums of squares, degrees of freedom, mean squares, interaction test, variance components and method settings. Keep the full model first. Offer a named compatibility profile with interaction pooling and a pinned significance threshold. Preserve raw negative component estimates and state any zero truncation used for derived metrics.
* Repeatability is residual variation. Reproducibility includes appraiser and retained interaction components. Sum variances for total GRR. Report %Contribution as `100 × variance_GRR / variance_total`, %StudyVar as `100 × σ_GRR / σ_total` and %Tolerance as `100 × k × σ_GRR / (USL − LSL)` for two valid limits, with an explicit multiplier, commonly 6. Distinguish historical process variation from study part variation. Compute ndc with the selected [distinct categories convention](https://support.minitab.com/en-us/minitab/help-and-how-to/quality-and-process-improvement/measurement-system-analysis/how-to/gage-study/crossed-gage-r-r-study/methods-and-formulas/number-of-distinct-categories/), using `max(1, floor(1.41 × σ_part / σ_GRR))` when defined. Handle zero denominators explicitly. See [variance and study variation methods](https://support.minitab.com/en-us/minitab/help-and-how-to/quality-and-process-improvement/measurement-system-analysis/how-to/gage-study/crossed-gage-r-r-study/methods-and-formulas/gage-r-r-table/).
* Include variation components, range charts by appraiser, part-by-appraiser interaction and raw replicates. Make any acceptance bands policy-driven. Link later capability runs only to a reviewed study applicable to this method, characteristic family, range and gage.
* Qualification oracle for the reduced model is the [published crossed example](https://support.minitab.com/en-us/minitab/help-and-how-to/quality-and-process-improvement/measurement-system-analysis/how-to/gage-study/crossed-gage-r-r-study/before-you-start/example/). Its 10 × 3 × 3 dataset has interaction p ≈ 0.974, GRR 7.76% contribution, 27.86% study variation, 22.68% tolerance and ndc 4. Reproduce the underlying analysis before offering numerical GRR. The local mockup exercises completeness only.

## Exchange and rollout

The [DMSC Quality Information Framework overview](https://qifstandards.org/overview/) connects product definition, measurement plans, resources, results and statistics. Use QIF as the reference for relationships and persistent IDs. Start with lossless internal snapshots plus CSV/TSV. Ask the first shop for one sanitized ballooned print, one actual CMM export and its accepted customer report. Implement a single mapped adapter against that pair. If they already use PC-DMIS and Q-DAS, [Hexagon documents a DFQ workflow](https://docs.hexagonmi.com/pcdmis/2023.1/en/helpcenter/mergedProjects/qdasconfigurator/Updating_the_Q-DAS_Data_File_from_DFQ_File.htm). Qualify a precise subset with round-trip fixtures before promising QIF or DFQ interoperability.

| Slice | Deliverable | Evidence to require |
| --- | --- | --- |
| Q0 | Standalone revisioned plan with occurrence binding | Native mount and a customer-style AP214 part with a reviewed overlay, plus AP242 reimport. CLI and WASM agree on units, control modifiers, sites, unresolved references and limits. No CNC job required. |
| Q1 | First article capture and evidence export | Paste four mounting rows, locate the 24 µm excess, retain a correction, block ambiguous corners, attach a report, restore offline, show a changed-revision diff. No approval with missing evidence. |
| Q2 | Crossed Gage R&R | Blinded collection, missing/duplicate trials, published reference, interaction-heavy case, zero variation and an independent implementation comparison. |
| Q3 | Capability | Stable, drifting, one-limit, out-of-spec mean, non-normal and mixed-process fixtures. Validate both estimators, charts and decision gates against an independent package. |
| Q4 | Feedback to DFM | A reviewer can cite a qualified, scoped process study with revision, applicability and expiry. Keep the M12 declared process interval separate from an empirical distribution. |

**Pilot exit test.** Hand the operator a repeat order and the last accepted mapping. They should be able to paste new results, locate any exception on the part, identify missing evidence and recover a reviewable report without retyping a single drawing limit. Record elapsed time, corrections and ambiguous mappings. Reject the pilot if a wrong revision, swapped hole or incomplete run can quietly pass.

### What was exercised during this review

The local HTML study embeds selected fields from the real 37-item CLI plan. It uses a small hand-drawn top view based on the fixture and synthetic observations. In Chrome, exercised hole selection, malformed-input rejection, cancel, acceptance of an exact upper limit, the drift toggle and the 59/60 to 60/60 study state. Python independently reproduced the two drift indices. This did not qualify the production browser bridge, STEP mapping, actual record persistence, statistical release checks, GRR calculations or controlled report output.
