# Aetheris Helios → Revit

Turn a Firmament Template into a Revit family, with one type for each part you named.

> **Not yet run inside Revit.** The add-in compiles against the Revit 2027 API, and the exchange around it is tested
> with a stand-in for Revit. The Revit side itself has not been tried.

## Build and install

On Windows with the .NET 10 SDK and a sibling Aetheris checkout:

```powershell
./scripts/Build-Revit.ps1 -Install
```

Then restart Revit. The command is under **Add-Ins → External Tools → Aetheris family**. Revit 2027 or later is needed. Building
needs no Revit files: Autodesk publishes no package of its API, so the build uses the community package
`Nice3point.Revit.Api`. Nothing from it is installed.

## Make a family

Name the parts you want below their Template:

```firmament
Model Bracket80 = BracketFamily<>
Model Bracket120 = BracketFamily<width: 120mm, bore: 10mm>
```

1. Run `aetheris exchange out revit bracket-job brackets.firmament`. It warns about edges that may be too short for Revit.
2. In Revit, run **Aetheris family** and choose `bracket-job/request.json`. If Revit's English *Metric Generic Model* template is not
   installed, choose the one to start from.
3. The add-in saves `bracket-job/family.rfa`, opens it again and compares every type with the part it came from. It then
   says that all of them match, or which ones differ and where.

Load `family.rfa` into a project like any other family.

## What to expect

- The types are a fixed list. The Template's values appear as parameters for schedules, but editing one does not change the
  shape. To get another size, name another part and make the family again.
- Tolerances, datums, threads and materials stay in Firmament and in the AP242 file.
- The family is a Generic Model. Change its category in Revit's family editor.

The limits of the comparison are in the Aetheris reference on CAD exchange.
