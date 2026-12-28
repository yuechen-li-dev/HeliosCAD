# From a STEP plate to a fixture review

The four examples are synthetic FreeCAD solids in millimetres. Each has a 68 × 40 × 11 body, a plain through hole, a counterbore and a countersink. Only the plain hole moves. The STEP files contain no drawing requirements.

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
