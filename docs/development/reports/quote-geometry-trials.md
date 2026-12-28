# Estimating a part after a CAM refusal

Helios checkout based on f96ef66, Aetheris 1b1463d2, local interpreted WebAssembly. Supplier inputs stayed local. No purchase history, actual cutting times or vendor prices were available. The numbers below test the estimating workflow and sensitivity to manufacturing assumptions.

## Supplier trial

I requested ten pieces of each part, with a hypothetical plain carbon steel milling process for the five McMaster models. Both connector materials were explicitly unspecified. The stock rate was $6/kg, the hourly cost $105, each setup 45 minutes, handling 4 minutes per piece, margin 20%, minimum $125. All other values used the [example factors](../../public/quoting.md). The stock is a rectangular blank aligned with STEP coordinates. These are lot prices in USD.

| Supplier ID | Faces | Confidence | Low | Base | High | Main driver or refusal |
|---|---:|---|---:|---:|---:|---|
| McMaster 6283K72 pawl | 22 | Limited | 244.00 | 435.70 | 625.00 | Two setups cost $157.50 before margin. Cylinders and cones add $35.26 in run cost. |
| McMaster 6283K75 ratchet gear | 308 | Low | 571.50 | 1,149.40 | 2,679.60 | Face detail adds $485.10. Review tooth cutting method. |
| McMaster 91180A151 screw, threads omitted | 66 | Low | 327.10 | 595.90 | 1,283.90 | Six small cylinder patches. The estimate misses thread production and assumes milling. |
| McMaster 2515N333 bevel pinion | 211 | Low | 652.20 | 1,073.20 | 2,320.70 | 105 spline patches. Form surfacing contributes 8.3 min per piece plus detail allowance. |
| McMaster 2664N313 gear | — | Review | — | — | — | Two rigid roots. Separate the parts before pricing. |
| Molex 0458440004 | 272 | Review | — | — | — | Qualified shape, unspecified material. Confirm manufacturing process and cost manually. |
| Molex 1054051410 | 659 displayed | Review | — | — | — | Degraded import despite complete display coverage. |

The seven-line CLI request exited 2 with a null total and four provisional lines. The built browser app independently produced $24.40–$62.50 per pawl and showed the geometry caveat in the reply. The gear and screw prices illustrate the cost of an assumed process. Treat those as requests for review before customer use. The next improvement should distinguish turning, thread production and gear generation from general milling.

The pawl had 16 zero-length-side triangles and the ratchet had 32. Omitting those left zero unmatched edges on both. The estimator checks the surviving triangles for opposite paired edges, connectivity, orientation, nonempty area on every face and plausible volume. It does not change the CAD body.

## Check against CAM

I forced the geometry calculation for three supported controls and compared run minutes per piece against Production CAM feed minutes. Normally a successful plan takes precedence.

| Fixture | CAM | Initial range | Revised low | Revised base | Revised high |
|---|---:|---:|---:|---:|---:|
| Plate A, vise | 1.57 | 8.07–18.60 | 1.47 | 11.59 | 18.67 |
| Mixed, vise | 34.53 | 13.17–30.13 | 4.86 | 22.88 | 60.48 |
| Profile, bonded | 4.40 | 9.71–22.80 | 0.63 | 14.02 | 22.80 |

The initial model charged for every surface even on a pre-sized blank. It also treated pocket floors like outer stock faces. The revised low case credits pre-finished faces. The base and high cases allow extra work for non-envelope planes. This comparison informed the changes, so it is an in-sample check. The wide ranges and substantial central errors rule out claiming a calibrated confidence interval. A useful next test needs historical setup hours, machine minutes, purchased stock, part quantities and special processes for held-out jobs.

## Reproduction

Run `npm test -- src/quote` for synthetic mesh checks and the Profile refusal-to-CAM comparison. For supplier replay, create a local JSON request per the quoting guide. Use the STEP filenames as part keys, the quantities and material assumptions above, and pass the seven original files alongside the JSON to `node scripts/quote.mjs`. No supplier files are required for CI.
