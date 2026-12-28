# From a STEP plate to a fixture review

The four Plate examples are synthetic FreeCAD solids in millimetres. Each has a 68 × 40 × 11 body, a plain through hole, a counterbore and a countersink. Only the plain hole moves. The STEP files contain no drawing requirements.

## Walkthrough

1. From the Helios start page, choose **Import STEP** and open [Plate A](Plate-A.step). After the build, choose **CAM**. Leave **Two setups** selected and click **Generate & verify**.
2. In **Summary**, compare the gold support bands. In **Machining**, review the stock, tooling and controller replay. OP10 cuts the top and recessed holes. Turn the work about X for OP20. Use the indicated registration hole and verify the new work offset.
3. In **Inspection**, select the underside datum and step through the probe touches. This nest is separate from the vise. Without PMI the proposed frame is underside, −X, −Y. Seven reachable groups describe access only.
4. Choose **Edit nest source**. Change `lift: Length = 18mm` to `lift: Length = 1mm` and generate again. The probe cannot get underneath. The failed review explains the obstruction and disables export. Choose **Nest source → Reset to automatic**, then generate again.
5. Choose **Replace STEP** and open each following revision in turn. Use **Regenerate & verify** after every change. The comparison uses the last checked revision in this CAM session. Replacement opens a fresh design. Save design overlays and keep any edited fixture sources before switching.

| Revision | Plain hole centre | Expected result with the example shop |
| --- | --- | --- |
| [A](Plate-A.step) | (−19, 5) | Baseline, two setups and a separate inspection nest |
| [B](Plate-B.step) | (−11, 5) | The same jaw profiles fit after the 8 mm shift. Download the review ZIP here. |
| [C](Plate-C.step) | (−11, 12) | The back operation needs a shorter jaw seat. Compare the limiting hole and the gold bands. |
| [D](Plate-D.step) | (−11, 15) | Insufficient seat. The message identifies the hole and STEP face. Move the hole inward or change the fixture. |

For a drawing-driven run, use **Open design** and select [Plate-B.firmament](Plate-B.firmament) and [Plate-B.step](Plate-B.step) together. The example specifies three datums, diameter and position for the plain hole. Expect five inspection rows. The other holes have no drawing requirements in this example. Re-establish the datum frame and face associations after a revision.

## Read the download

Extract the ZIP. Start with `review.html` and `inspection/review.html`. The two programs belong to distinct setups. The `jaws` and `inspection` folders contain editable Firmament sources and STEP solids. The jaw sources specify their local axes. Use `job.json` for installed positions, `replay.json` for controller evidence and `revision.json` for input identities, review scope and individual file hashes.

This example assumes a pre-sized XY blank, 6061-T6, ReviewMill and the example vise. Use an axis-aligned rectangular STEP plate centred in XY with through holes and optional isolated +Z recesses. The flip requires an identifiable off-centre recessed hole. Choose one setup if the underside is already finished. Nominal checks leave preload, physical jaw condition, machine limits, work offsets, probe indexing and measurement uncertainty for separate review.

## Shop and feature comparisons

Open **Plate-B.step**, keep both setups and choose **Production**. Generate and download the review. Switch to **Prototype**. The prior export is now disabled. Regenerate to compare pass counts and programmed feed minutes for the same geometry. In **Edit shop source**, add `Concept Struct LocalMill = Prototype with { clearance: 8mm }`, enter `LocalMill` under **Shop instance** and regenerate. The review ZIP includes the complete module in `inputs/shop.firmament`. Shop edits are local to the open review.

Two additional FreeCAD solids exercise the one-setup workflow. Neither carries drawing requirements.

- **[Mixed.step](Mixed.step)** uses an 80 × 50 × 12 mm base, a Ø16 × 6 mm boss, a 20 × 16 mm R4 pocket, a 28 × 10 mm slot and a Ø10 flat-bottom bore. Select **Production** and **One setup**. Both recesses are 4 mm deep. Check that the bore stops 5 mm below the deck, leaving 7 mm of floor.
- **[Profile.step](Profile.step)** has the same base with R4 outside corners. Choose **Bonded pad** to clear the outside strip. The inspection trial checks access to the top land and outer walls.

The access trial tests nominal geometry. Check drawing intent, clamping and process capability separately.

## Contour jaws

Choose **Contour jaws → Try rounded plate → Generate & verify**. The reference is [Profile.step](Profile.step).
**Try R3.5 revision** loads [Profile-Recut.step](Profile-Recut.step), a synthetic Aetheris revision with a central Ø6 bore and R3.5 corners.
Choose **Verify revision**. Both shoulders need a nominal 5.793 mm³ recut. Review the evidence before pricing reuse.
The example does not include supplier files.
