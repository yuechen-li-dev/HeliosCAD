# Review a milling job in CAM

Select **CAM** on Home. Open a local Compose design to generate a +Z setup or import a single STEP to prepare a plate job. In Design, **CAM** starts with the current part. A linked machining plan opens directly. For other Compose parts, choose **Generate setup** to derive a proposal from the geometry.

## Review contour jaws for a supplier STEP

Choose **CAM → Contour jaws** on Home, or **CAM → Contour jaws** after importing a STEP. Use one solid with a constant XY gripping section and vertical straight or circular walls. Start from the supplier file. Export edited geometry to a fresh STEP first.

1. Choose **Example · Rounded plate**, then **Generate & verify**. The example shop uses a rectangular billet and Production tooling. **Grip** marks nominal contacts in gold. Inspect both seats, wall thickness and relief.
2. In **Jaw machining**, check the preloaded spacer and mounted pair. **Play path** shows recorded cutter motion over stage geometry. Drag to orbit. The animation is illustrative. The stock checks use cutter sweeps separately.
3. In **OP10**, check the bonded support assumptions. **Flip & OP20** shows the intermediate part seated after a 180° turn about X. Check the new origin and locator. Inspect the physical workholding independently.
4. Open **Inspection**. Without semantic requirements, reachable probes only establish nominal access. If a supplier feature prevents an inspection plan, arrange a separate inspection setup. The machining fixture is not an inspection nest.
5. Choose **Try R3.5 revision** or **Compare revision** and supply a revised STEP. **Verify revision** rebuilds the original mounted hardware, checks the new profiles and reports Keep, Recut or Replace. Further comparisons use the original pair. Choose **Start fresh on this STEP** to leave comparison mode.
6. **Quote this job** carries both feed times into Quotes. Supply the cost of the prepared jaw blanks. Preforms require a per-piece price. Add mounting, inspection, handling and outstanding work separately. Save the estimate before returning to CAM.

For a part with a sharp inside hook, expand **Preform & locator preset** and try **Preform · SmallBore · Ø3 stop** if the supplied outline, drill inventory and locator suit it. Confirm the supplier can deliver the preform. This example expects predrilled hardware and compatible receivers. Check any edge breaks separately.

**Download review ZIP** keeps jaw machining in `mounted/`, part operations in `turn/` and inspection evidence in `inspection/`. Check `README.txt` and `manifest.json` first. Incomplete jobs and revision comparisons omit controller programs. A recut uses the full pass for budgeting. A comparison does not issue a recutting program. Neither the software checks nor a matching revision establish physical machine readiness.

## Generate a setup for your own part

Open a local Firmament part, build it and choose **CAM → Generate setup**. Helios reads the current geometry. Check the blank dimensions, proposed tools and drill exits in **Setup**. **Height Z** measures from the bottom of the part, even when that plane lies below zero. Change a part dimension and rebuild to generate a fresh setup.

Use a single self-contained +Z Compose part with a centered rectangular base. Drilled boxes that compile to the same structure also work. The review shop covers isolated through holes, counterbores, 90° countersinks, rounded rectangular pockets, one raised pad or hub and a top outside chamfer. Imported STEP files lack the required feature history.

**Save setup sources (.zip)** saves just the part, shop and editable Firmament job. This works before verification. The proposal assumes a bonded pad, 6061-T6 aluminum and illustrative cutters. Check the material, workholding, tolerances and actual tool inventory separately. Choose **Verify & prepare LinuxCNC** to check the job and unlock the program package after successful replay.

## Try a prepared example

Open **Examples**, search for **CAM** and choose **Machined block** or **Bearing mount**. After the model builds, click **CAM** next to Build. Helios uses the current source, including your edits. Each example has its own blank, bonded support and tool assignments for one top setup. Opening a local part by filename does not attach an example setup. Choose **Generate from geometry…** to replace a prepared plan with a fresh proposal. The generated plan omits example-specific process choices such as bore finishing and inspection assignments.

**Machined block** uses a 78 × 52 × 20 mm blank. Inspect the R4 corners of the relief pocket and the sharp outside corners of the locating pad in **3D stock**. Under **Coverage**, check that each core precedes its counterbore or countersink. The original tool plan uses a Ø6 rougher and a Ø4 finisher. Reducing the pocket radius to 3 mm leaves no room for that rougher and its wall allowance. Restore R4 or choose a smaller rougher in the Firmament job.

**Bearing mount** also includes inspection requirements.

The part opens without labels. Choose a **PMI bundle** such as **Bore** or **Mounting** to see its requirements in the assigned view. Orbit the part or switch cameras to check the same bundle from another angle. Choose **None** to clear the labels. After verification, use **Part** to return to this view. Your Design filters stay separate.

1. Check the stock size, clearance, spindle and feed limits, tool slots and coolant. The preset uses a bonded pad and example machine limits.
2. Keep **Tool plan** on **Original** for the standard passes. Choose **Compare tools** to try the mounted Ø12 mill for roughing around the pad or hub, clearing the floor, or both. The Ø4 mill still finishes the wall and any remaining strip of floor.
3. Under **Pass order**, choose **Fewer changes** to group compatible passes by tool. This works with either tool plan. The first pass stays fixed. Aetheris checks prerequisites and uses the shortest rapid travel to break ties. Choose **Verify & prepare LinuxCNC** to run the checks locally. You can cancel without changing the model.
4. Start with **Review**. Compare the stock check, machine capacity, required tools and inspection requirements. Use **View on part** beside a bundle to find its features. The inspection list stays pending because Helios has no measurement results.
5. Open **Time** to see programmed minutes by pass and for the whole setup. The tool comparison uses the original pass order. **Pass order** shows how the selected plan changed, including the tool sequence and rapid distance. If Aetheris kept the original order, it explains why. Actual cycle time also depends on acceleration, rapid moves, spindle transitions and tool changes.
6. Use **Replay** to select a pass at entry. **Play pass** runs through withdrawal. **Show result** jumps to the last cut. Inspect **Toolpaths** for pockets and raised islands, **Stock** for removal regions, **Coverage** for planned and unresolved requirements and **Tools** for the tool assemblies.
7. Open **Package** to save the interactive HTML review. A successful program replay also unlocks a ZIP with the program, job JSON, replay receipt, review and locked Firmament inputs.

The estimate counts the first tool selection. Rapid travel is a distance. Add time for travel, acceleration, spindle transitions, tool changes, setup, handling and inspection before quoting. When comparing tools and grouping passes, read **Before grouping** to see which change accounts for a saving.

If a limit blocks the job, check the reported requirement against your setup. **Reset setup** restores the example. Return to **Design** to change the part and rebuild. Editing the setup or source invalidates the verified package.

## Watch the stock change

Switching panels preserves your stock position, camera and display layer for this job. Playback pauses when you leave. After **Replay verified**, open **3D stock** and choose **Play**. Drag to orbit and scroll to zoom. The pass selector and arrows jump to a pass boundary. Drag the slider to seek in either direction, including partway through a ramp or arc. The percentage measures travel distance including rapids. Playback speed is for inspection.

- **As cut** shows the remaining blank. Toggle **Tool** to see under the cutter. The gold cutting envelope, silver shank and holder use the assembly dimensions. The holder sleeve length is illustrative.
- **Deviation** compares the current surface to the finished STEP. Orange shows remaining material, teal falls within the local surface envelope and red indicates a possible gouge. The view uses the neighbouring STEP samples at edges and a 0.001 mm display threshold.
- **Contact** highlights fresh material removed over the last millimetre of the current move. The top-view inset magnifies the cutter footprint. Traverses and air cuts leave no green highlight. The colour shows where the cutter touched stock. It does not estimate force.
- **Finished CAD** shows the +Z surface sampled from the reimported STEP solid. Switch back to **As cut** to compare from the same angle.

The WebGPU preview stores one height per XY column. It cannot represent overhangs or hidden cavities. The comparison at the bottom counts final GPU samples differing from the CPU controller replay by more than 0.001 mm. The CPU verifier controls package availability. Without WebGPU the final stock and target remain available as CPU top views. Use **Replay** for 2D playback.

Verification covers the simulated job and Aetheris controller replay. Helios has no machine connection. The example leaves machine configuration, actual workholding, tool offsets, starting conditions and inspection of fit and surface finish to separate review.
