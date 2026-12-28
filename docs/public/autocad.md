# AutoCAD → Aetheris Helios

Pick a dimensioned plan view in AutoCAD and get the part it describes: a parametric solid, with the drawing's
tolerances on its faces, that follows the drawing when you change it.

> **Not yet run inside AutoCAD.** The add-in compiles against Autodesk's published API for AutoCAD 2027, and
> everything that reads a drawing into a part is tested without AutoCAD. The AutoCAD side itself has not been tried.

## Build and install

On Windows with the .NET 10 SDK and a sibling Aetheris checkout:

```powershell
./scripts/Build-AutoCAD.ps1 -Install
```

This builds `Helios.bundle` and copies it to AutoCAD's plug-in folder. No AutoCAD files are needed to build, because
Autodesk publishes the API on NuGet. For AutoCAD 2026 with its .NET 10 update, add `-AutoCadVersion 25.1.1`.
AutoCAD LT cannot load .NET plug-ins.

## Commands

| Command | What it does |
| --- | --- |
| `AETHERIS` | Makes a part from the selected view. Asks for a name, the thickness, a general tolerance and the back face's datum letter. |
| `AETHERISSHOW` | Brings back the parts saved in this drawing. |
| `AETHERISHIDE` | Takes the pictures away. |
| `AETHERISREPORT` | Repeats what the drawing leaves open. |
| `AETHERISEXPORT` | Saves STEP AP242, or the Firmament source. |

The part appears beside the view as an isometric line drawing. It is only a picture: nothing is added to the drawing.
Stretch an edge or move a hole and the picture follows when the command ends. If the drawing no longer describes one
part, the last picture turns red and the command line says why.

The drawing stores which objects make the part and your answers. The part itself always comes from the drawing.

## How a drawing is read

- **Outline.** Lines, arcs and polylines join end to end. The outer loop is the part; loops and circles inside it are
  openings. An arc that rounds two straight edges becomes a corner radius.
- **Dimensions are parameters.** Starting at the lower left corner, each horizontal or vertical dimension places the
  next edge or centre. `width - side4ToRight` is what such a position looks like in the source. There is no solver.
- **Sizes and tolerances** become requirements on the finished faces: distances between two edges, hole diameters,
  and positions from an outside edge to a hole. `4X` applies to four holes, and only if four of that size exist.
- **Tolerance frames** apply to the edge or hole their leader touches. A frame with one letter is a datum. The plan
  view cannot show the back face, so `AETHERIS` asks for its letter.
- **Brackets** mark a reference. A box marks a basic dimension.

```firmament
Template<
    width: Length = 160mm tol 0.2mm,
    side4ToRight: Length = 50mm,
    hole1Diameter: Length = 9mm,
    thickness: Length = 14mm>
Model BearingPlateFamily { ... }
Model BearingPlate = BearingPlateFamily<>
```

## What is refused

Nothing is built while the drawing can be read two ways, and the objects in question are left selected:

- typed text that differs from the drawn size;
- a gap, a branch, or two outlines;
- a shape inside an opening, which could be a counterbore, a boss or another part;
- `DEEP`, `CBORE` or `CSK`, because only through holes are read;
- `3X` where a different number is drawn;
- dimensions with different scale factors.

## What is reported

The part is built, and the command line lists:

- edges, holes and radii that no dimension places. They keep their drawn values and are not parameters;
- a dimension that repeats the others. It is kept as a reference;
- requirements Firmament cannot hold yet: hole to hole, from an inner edge to a hole, and corner radii;
- slanted, angular and ordinate dimensions, blocks, multileaders and dashed lines, which are not read.

The list is also written at the top of the Firmament source.
