"""Run with FreeCAD's Python and the Playwright output of imported-holes.spec.ts.

    python scripts/check-imported-holes.py test-results

Checks the actual downloads, including cut direction and retained material.
All dimensions are millimetres. No Aetheris geometry code is used.
"""
import argparse
from math import radians, tan
from pathlib import Path

import FreeCAD as App
import Part


def read(path):
    solid = Part.read(str(path.resolve()))
    if not (solid.isValid() and solid.isClosed() and len(solid.Solids) == 1):
        raise ValueError(f"{path} must contain one valid closed solid")
    return solid


def check(path, reference):
    actual = read(path)
    extra = actual.cut(reference).Volume
    missing = reference.cut(actual).Volume
    if (not reference.isValid() or len(reference.Solids) != 1
            or not max(abs(extra), abs(missing), abs(actual.Volume - reference.Volume)) < 1e-5):
        raise ValueError(f"{path} differs from reference, extra {extra}, missing {missing} mm³")
    print(f"{path.name}  {actual.Volume:.6f} mm³  extra {extra:g}  missing {missing:g}")


down = App.Vector(0, 0, -1)


def bore(x, y, diameter=6, depth=11):
    return Part.makeCylinder(diameter / 2, depth, App.Vector(x, y, 9), down)


def sink(x, y, diameter, angle):
    depth = (diameter / 2 - 3) / tan(radians(angle / 2))
    return Part.makeCone(diameter / 2, 3, depth, App.Vector(x, y, 9), down)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("results", type=Path)
    results = parser.parse_args().results
    plates = Path(__file__).resolve().parents[1] / "fixtures" / "cam"
    blank = Part.makeBox(68, 40, 11, App.Vector(-34, -20, -2))
    plain = blank.cut(bore(-19, 5))
    pair = blank.cut(bore(0, -5)).cut(bore(0, -5, 10, 3)).cut(bore(20, 5)).cut(sink(20, 5, 12, 90))
    plate = pair.cut(bore(-19, 5))
    check(plates / "Plate-A.step", plate)
    back = App.Vector(-18, -10, -2)
    def raised(height, blind=None, x_center=-18, plain_x=-19):
        top = height - 2
        block = Part.makeBox(68, 40, height, App.Vector(-34, -20, -2))
        for x, y in [(plain_x, 5), (0, -5), (20, 5)]:
            block = block.cut(Part.makeCylinder(3, height, App.Vector(x, y, top), down))
        block = block.cut(Part.makeCylinder(5, 3, App.Vector(0, -5, top), down))
        block = block.cut(Part.makeCone(6, 3, 3, App.Vector(20, 5, top), down))
        if blind:
            block = block.cut(Part.makeCylinder(3, blind, App.Vector(x_center, -10, top), down))
        return block

    expected = {
        "thick": raised(13.25),
        "undo-face": plate,
        "cancel-face": plate,
        "refined-position": raised(13, plain_x=-15),
        "narrow": plate.cut(Part.makeBox(10, 50, 20, App.Vector(29, -25, -5))),
        "raised-blind": raised(13, 6),
        "deeper-blind": raised(13, 7),
        "relocated-blind": raised(13, 7, -16),
        "ui-move": read(plates / "Plate-B.step"),
        "ui-refill": pair,
        "ui-drill": pair.cut(bore(-19, 5, 8)).cut(bore(-18, -10)),
        "ui-fill": pair,
        "ui-undo": plate,
        "ui-new": plate.cut(bore(-22, -10)),
        "ui-side": plate.cut(Part.makeCylinder(2.5, 40, App.Vector(-27, -20, 3.5), App.Vector(0, 1, 0))),
        "both": plain.cut(bore(3, -5)).cut(bore(3, -5, 12, 4)).cut(bore(20, 5)).cut(sink(20, 5, 10, 82)),
        "blind": plate.cut(bore(-18, -10, 6, 6)),
        "restored": plate,
        "plain": plain,
        "sink": plain.cut(bore(10, 0, 6, 8)).cut(sink(10, 0, 10, 90)),
        "back": plate.cut(Part.makeCylinder(5, 3, back)).cut(Part.makeCylinder(3, 7, back)),
    }
    for name, target in expected.items():
        paths = list(results.rglob(name + ".step"))
        if len(paths) != 1:
            raise ValueError(f"Expected one {name}.step download in {results}, found {len(paths)}")
        check(paths[0], target)


if __name__ == "__main__":
    main()
