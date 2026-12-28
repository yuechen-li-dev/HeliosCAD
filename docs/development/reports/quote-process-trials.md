# Process recognition and make-or-buy replay

The seven input text hashes matched the [initial milling trial](quote-geometry-trials.md). The material, quantity, shop rates, setup assumptions and margin were held constant. Each priced row represents ten pieces in a hypothetical carbon steel job. No live supplier prices were used.

| Model | Previous make | Revised make | Planning range | Change in basis |
|---|---:|---:|---:|---|
| 6283K72 pawl | $435.70 | $435.70 | $244.00–625.00 | Milling retained. The gear mentioned in the product name is the mating part. |
| 6283K75 ratchet | $1,149.40 | $637.70 | $366.00–1,392.80 | 60 radial repeats on a 40 mm blank envelope. Indexed teeth account for 10.8 min per piece. |
| 91180A151 screw | $595.90 | $470.10 | $278.50–965.00 | Ø8 mm shank. Turn a round blank and allow secondary head work and threading. |
| 2515N333 bevel pinion | $1,073.20 | $623.60 | $367.30–1,341.30 | 15 radial repeats with bevel metadata. Tooth allowance is 13.5 min per piece. |
| Four-line subtotal | $3,254.20 | $2,167.10 | | Down 33.4% |

Three remaining lines still require action. The 2664N313 gear has two solid roots, 0458440004 lacks a specified material, and 1054051410 has a degraded geometry import. The complete batch returned exit 2 and a null total. All five McMaster headers and both TraceParts headers produced sourcing hints. Confirm the actual vendor and part ID, especially for aggregators.

## Independent check and limitations

[McMaster's ratchet listing](https://www.mcmaster.com/products/ratcheting-gears/) agrees with the observed 60 peaks and 40 mm outside diameter and identifies a hardening requirement. The [screw listing](https://www.mcmaster.com/products/armor-coated-hex-head-cap-screws/) describes a partially threaded item sold in packs of ten. The STEP title says NO THREADS. A smooth cylinder cannot supply thread length, pitch or fit. The estimator uses a time allowance and asks for confirmation. Special tooling, heat treatment, coating and inspection require separate review and pricing.

The estimator uses an axis fitted from analytic cylindrical patches. It measures radial relief in 1,440 angular bins, then looks for 8–120 regularly spaced rising flanks. Product wording must corroborate the pattern before a gear rate is used. The largest sustained cylinder guides this search. Internal teeth, very shallow flanks, multiple offset spindles and lobed non-gears need review. The geometry path does not infer thread pitch or inspect helical faces.

The default rates are examples. The assumptions here were 6 seconds per indexed tooth, 30 seconds per bevel tooth, 1,600 mm²/min for turning, 1.5 minutes of secondary work on a headed part, 0.8 minutes for threading and a 1.8 time multiplier for steel. Savings relative to the earlier model do not establish accuracy. The estimate excludes specialist costs unless entered by the shop.

## Short demo

1. Open **Quote parts**. Add the screw STEP with quantity ten and carbon steel. Inspect the thread warning, Ø8 mm shank, round stock and cost drivers.
2. Switch to **Buy**. A missing pack price or reference blocks the draft. For a demonstration only, enter a fictional $12 pack of ten and a demo reference. Procurement at ten minutes costs $17.50. Applying 20% margin and rounding up per piece gives $36.90 for ten.
3. Change quantity to eleven. The second pack raises the price to $51.92. Review the customer text and confirm that the private supplier reference and pack price are absent.

Run `npm test -- src/quote` for the synthetic spindle, bore, lobes, metadata, cost and purchasing regressions. The [quoting guide](../../public/quoting.md) describes the agent interface.
