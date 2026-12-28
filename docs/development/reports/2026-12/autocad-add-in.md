# AutoCAD add-in, first pass

Built from Autodesk's published API only. Nobody has loaded it in AutoCAD yet.

## Shape

- `src/autocad/Helios.Drafting`: a drawing in, a Firmament Template and its built part out. No AutoCAD types, runs anywhere.
- `src/autocad/Helios.AutoCAD`: copies entities into that drawing, keeps the recipe in the DWG, redraws, exports. It decides nothing.
- `scripts/Build-AutoCAD.ps1`: builds the plug-in bundle.

AutoCAD 2027 runs .NET 10, so the kernel loads in the same process. The SolidWorks add-in is .NET Framework 4.8 and hands files over.

## Dimensions without a solver

Each axis has a list of positions, and dimensions link pairs of them. Walking out from the corner writes every position as a sum of
parameters. What the walk does not reach is not dimensioned. A dimension between two positions already linked is redundant. A half
circle's centre is halfway between its ends. AutoCAD's own constraints can move the geometry; the add-in reads the result.

## Checked

- 44 tests. Volumes are measured on the exported STEP against the drawing's area.
- Changing a parameter in the source equals drawing the changed part.
- 500 random plates (steps, rounds, holes, random dimensions, shuffled and reversed lines) outside the suite: all built, largest
  relative volume difference 4.7e-15.
- The add-in compiles without warnings against AutoCAD.NET 26.0.0, and the same source against 25.1.1.
- About 0.08 s for a rebuild and 0.2 s for the picture on two cores.

## Not checked, because it needs AutoCAD

- Loading: whether AutoCAD resolves the kernel's 30 or so assemblies from the bundle.
- Transient graphics: that the picture shows, turns red and disappears as intended.
- The idle rebuild after grips, undo and scripts.
- Saving and reopening a DWG with a part in it.
- Real drawings: how dimension text, tolerance frames and leaders look when a person made them.

## Kernel change

A `Distance` between two faces may leave out its tolerance when the part has a `GeneralTolerance`. That is how most drawings work:
the title block covers every size without its own limits.

## Gaps it showed in Firmament's PMI

Hole to hole, inner edge to hole, corner radius and slot radius have no requirement form. A bolt pattern dimensioned hole to hole
therefore sets the shape and is missing from the STEP requirements. The add-in lists each one.

## Next

1. The four PMI forms above.
2. Blind holes, counterbores and countersinks from callouts.
3. DXF into Helios with the same library, for AutoCAD LT users.
4. A side view for the thickness, then three views to one part.
