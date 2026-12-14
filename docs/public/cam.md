# Review a bearing mount in CAM

Open **Examples**, search for **CAM** and choose **Bearing mount**. After the model builds, click **CAM** next to Build. Helios uses the current source, including your edits. This workspace currently supports the BearingMount example with one top setup.

The part opens without labels. Choose a **PMI bundle** such as **Bore** or **Mounting** to see its requirements in the assigned view. Orbit the part or switch cameras to check the same bundle from another angle. Choose **None** to clear the labels. After verification, use **Part** to return to this view. Your Design filters stay separate.

1. Check the stock size, clearance, spindle and feed limits, tool slots and coolant. The preset uses a bonded pad and example machine limits.
2. Choose **Verify & prepare LinuxCNC**. Aetheris checks the job locally in a separate worker. You can cancel without changing the model.
3. Use **Replay** to step through passes. Inspect **Toolpaths** for cutter motion, **Stock** for removal regions, **Coverage** for planned and unresolved requirements and **Tools** for the tool assemblies.
4. Open **Package** to save the interactive HTML review. A successful program replay also unlocks a ZIP with the program, job JSON, replay receipt, review and locked Firmament inputs.

If a limit blocks the job, check the reported requirement against your setup. **Reset setup** restores the example. Return to **Design** to change the part and rebuild. Editing the setup or source invalidates the verified package.

Verification covers the simulated job and Aetheris controller replay. Helios has no machine connection. The example leaves machine configuration, actual workholding, tool offsets, starting conditions and inspection of fit and surface finish to separate review.
