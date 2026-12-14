"""Check a Helios planetary STEP independently with FreeCAD's Python.

Run against an export, never the original Firmament declarations. Coordinates
are in mm. This checks the display pose and samples a tooth pitch in the
carrier frame. It does not certify continuous motion or manufacturing fits.
"""
import argparse
from itertools import combinations
from math import hypot

import FreeCAD as App
import Part


def check(condition, detail):
    if not condition:
        raise ValueError(detail)


def rotated(shape, angle):
    result = shape.copy()
    result.rotate(shape.CenterOfMass, App.Vector(0, 0, 1), angle)
    return result


def overlap(a, b):
    if not a.BoundBox.intersect(b.BoundBox):
        return 0.0
    intersection = a.common(b)
    check(intersection.isValid(), "FreeCAD could not check the intersection")
    return sum(abs(solid.Volume) for solid in intersection.Solids)


def verify(path, depth, samples):
    solids = Part.read(path).Solids
    check(len(solids) == 9 and all(s.isValid() for s in solids), "Expected nine valid solids")
    # Identify the families by envelope, independent of STEP entity order.
    by_span = sorted(solids, key=lambda s: s.optimalBoundingBox().XLength)
    pins, planets = by_span[:3], by_span[3:6]
    sun, plate, ring = by_span[6:]
    z = plate.optimalBoundingBox()
    check(abs(z.ZMax + 0.25) < 1e-5 and abs(z.ZLength - depth) < 1e-5, "Carrier seat moved")
    check(abs(ring.optimalBoundingBox().XLength - 138) < 1e-5, "Incorrect ring diameter")
    for gear in [sun, ring, *planets]:
        band = gear.optimalBoundingBox()
        check(abs(band.ZMin) < 1e-5 and abs(band.ZMax - 10) < 1e-5, "Gear face shifted")
    for pin in pins:
        center = pin.CenterOfMass
        bounds = pin.optimalBoundingBox()
        check(abs(hypot(center.x, center.y) - 42) < 1e-5, "Wrong pin circle")
        check(abs(bounds.ZMin - z.ZMin) < 1e-5 and abs(bounds.ZMax - 12.25) < 1e-5,
              "Pin did not follow the carrier thickness")
        wheel, = [g for g in planets if hypot(g.CenterOfMass.x - center.x, g.CenterOfMass.y - center.y) < 1e-5]
        check(abs(pin.distToShape(wheel)[0] - 0.1) < 1e-5, "Wrong journal clearance")
        check(pin.distToShape(plate)[0] < 1e-5, "Unseated pin")

    collisions = []
    for (i, a), (j, b) in combinations(enumerate(solids), 2):
        volume = overlap(a, b)
        if volume > 1e-6:
            collisions.append((i, j, round(volume, 6)))
    check(not collisions, f"Overlaps (solid, solid, mm^3): {collisions}")
    print("9 valid solids, 36 pairs clear, all pins seated with 0.1 mm radial clearance")

    # All three planets are identical and indexed by whole pitches at 120°.
    # Hold their axes stationary. For one positive sun pitch the planets and
    # annulus turn one negative pitch each. The endpoint repeats the start.
    east = max(planets, key=lambda p: p.CenterOfMass.x)
    for step in range(1, samples):
        t = step / samples
        wheel = rotated(east, -20 * t)
        for other, angle in [(sun, 15 * t), (ring, -6 * t)]:
            volume = overlap(wheel, rotated(other, angle))
            check(volume < 1e-6, f"Overlap at {t} pitch: {volume} mm^3")
    if samples > 1:
        print(f"East planet cleared both meshes at {samples} sampled positions")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("step")
    parser.add_argument("--depth", type=float, default=6.0)
    parser.add_argument("--samples", type=int, default=12)
    args = parser.parse_args()
    if args.samples < 1:
        parser.error("Choose at least one position")
    verify(args.step, args.depth, args.samples)
