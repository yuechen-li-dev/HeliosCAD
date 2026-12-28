# Stress and displacement in Helios

From Home, choose **FEA → Open study or part** to load a self-contained Firmament file. A file with a declared analysis opens directly in FEA and returns to Home. From Design, choose **FEA** to use the current part. To try an example, select **Perforated plate**, then **Run analysis**. You can cancel the solve while it runs.

The setup panel comes from the compiler’s outline. Edit the material, restrained axes, force vector or solver settings directly. The source updates with each change. The reference view shows the Design model. Solve the working copy to see the study geometry and contours. Return to FEA on the same design revision to resume your study. Save the study before editing the design or closing the project.

## Read a contour

- **von Mises stress** shows recovered stress in MPa. Read the scale on each result. Red marks the highest sample in this study and does not indicate a material limit.
- **Total displacement** shows the length of the displacement vector in mm. **Deform** exaggerates the shape by the displayed factor. The outline shows the original shape. The readout always gives the calculated displacement.
- **Locate peak** marks a maximum solver sample. Click to probe the nearest sample. XYZ are undeformed coordinates in mm from the lower corner of the analysis domain. Color between samples is interpolated. Rotate by dragging or choose **Top** or **Iso**.

The solid solver returns displacement at nodes and stress at cell sites. The experimental layered solver returns midplane motion and stresses recovered at the faces. The contour excludes the separate signed hoop stress calculation. A successful solve on one grid leaves accuracy unchecked. See the [analysis guide](../../docs/public/firmament/fea.md) for refinement and qualification.

## Try your own part

Use a single self-contained Box or rectangular Compose plate with supported through openings. A model without a study gets a proposed aluminum cantilever case. Check the real support faces, material, load direction and magnitude. In **Edit study**, change the force vector or grid and run again. Edits invalidate the old contours. **Save study** downloads the Firmament working copy. Returning to Design leaves your part unchanged.

The workspace accepts a declared LinearElastic study. It displays fields requested in the study and requires Stress or Displacement. The browser limits the base grid to 4096 cells and the opening count to 32. For imported STEP, formed shells, larger jobs and quantity-specific convergence studies, use the Aetheris CLI. Bosses, blind recesses and assemblies cannot be approximated by this plate preview.
