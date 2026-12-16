# Measurement files and DFM review

## Pick a format

Use **UTF-8 CSV** when a shop sends a worksheet. One row represents one
reading. Use tabs for clipboard work or save a UTF-8 TSV. Use **columnar
JSON** for recurring data transfers where Helios should reject a file for
a different design revision or destination. A simple **XLSX** sheet works
when the operator already has Excel open.

Open the matching part and choose **Quality**. Download the CSV or JSON
template from the destination below. Keep the exact header names and fill
in decimal millimetres with a period. Columns may move. Extra columns,
implicit unit conversions and guessed matches are unsupported.

| Destination | Columns | What to check |
| --- | --- | --- |
| First article → numeric site → Paste readings… | `Characteristic,Target,Reading (mm)` | Check the part serial, operator and method in Helios. Use one batch per operator and method. Blank readings are skipped. |
| Gage R&R → Paste | `Part,Operator,Trial,Measurement` | Use the study's exact IDs and start trials at 1. Fill the remaining trials without overwriting an existing one. |
| Capability → Ordered measurements | `Measurement` or `Stream,Measurement` | Preserve acquisition order. Set subgroup size in Helios. Use separate runs for different setups. Mixed streams block qualification. |

Drop one file on **Drop or choose measurements** or click to browse. Check
the row count and first five rows, then choose **Use these readings** to
replace the draft input. Check the mapped readings and explicitly record,
import or analyze. Keep the original file separately. Helios records its
name and SHA-256 for unedited imports. Editing the staged text removes
that attribution.

For example, start a bearing mount inspection and try this CSV. The third
mounting hole should be flagged outside the specified limits.

```csv
Characteristic,Target,Reading (mm)
MountSize,mountC,6.724
```

## File contract

- Files are limited to 4 MiB and 10,000 data rows. Individual workflows
  enforce their own study limits. Use quoted CSV fields for commas and
  double embedded quotes. Keep each value on one line.
- Excel needs one visible worksheet starting at A1 with consecutive rows.
  Store IDs such as `001` as text. Use plain decimal cells or text.
  Formulas, filters, hidden rows or columns, merged cells, macros and
  external links are unsupported. Export a clean values-only copy if
  necessary. The expanded workbook limit is 12 MiB.
- Only JSON carries the revision and destination. Begin with the template
  from the intended study. Keep `schema` equal to `helios/measurements/1`,
  `units` equal to `mm`, and preserve `baseline`, `purpose` and `subject`.
  The baseline identifies the design and inspection plan. For
  `first-article` the subject is the serial, for `crossed-gage` the study
  name, and for `capability` the PMI site key or independent measurement
  name. These IDs do not encode all setup choices.
- In the JSON `columns` object, each header names an equally long array.
  Keep identifiers as strings. Decimal strings preserve written precision.
  Readings and trials can also be numbers. For example, replace the
  template's columns with `{"Measurement":["22.00876","22.01012"]}`
  for two ordered readings. This fragment illustrates the layout only.

## Cite measured process performance

In **Capability**, save a snapshot for a PMI dimension. Helios checks the
revision, site and limits, reruns the study and compares the result with
the saved analysis. A held, independent or changed study cannot be cited.
The reviewer decides whether the actual material, operation, tool, machine
and sampling conditions apply.

1. For design review, open the saved study and fill out **DFM evidence**.
2. For a specific bearing mount job, verify the setup in CAM, then open
   **Review → Process evidence** and select a qualified study. This creates
   a separate citation tied to the job inputs and controller program.
3. Give the scope, reviewer and expiry. Download the citation JSON with
   its study for review. Evidence expires at 00:00 UTC on the chosen date.
   Withdrawing a citation requires a reason and retains its history.

Measured Cpk and Ppk are shown separately from the declared process
interval. A citation never modifies Firmament, changes tool selection,
waives posting checks or alters a release package. Review records are
local. A downloaded copy captures the state at export and cannot report
a later withdrawal. The reviewer name is self-reported. There is no
digital signature or automatic production approval.

## Reproduce the pilot

Run the Quality unit tests with `npx vitest run src/quality`. To exercise
real Excel files, run `python scripts/quality-import-fixtures.py` with
`openpyxl` installed and set `HELIOS_EXCEL_FIXTURE=1` before running
`tests/measurement-import.spec.ts` in Playwright. The generated sheets
cover part IDs 001 and 002, operators A and B and two trials. The second
workbook contains a formula that must be rejected.

`tests/dfm-evidence.spec.ts` uses 125 simulated bearing bore readings
in 25 subgroups, cites and withdraws a design review, then cites the CAM
job. Changing clearance from 5 to 6 mm and verifying again must leave the
new job without the previous citation. The simulated gage review and
readings are test data only.
