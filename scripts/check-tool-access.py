"""FreeCAD Python: check-tool-access.py <exchange out folder for the Wrench clearance example>.

Use the exported solids and independent OCCT booleans to sample the tool sweep.
This fixture has no parent transforms or thread motion.
"""
from pathlib import Path
import json
import sys
import FreeCAD as App
import Part

folder = Path(sys.argv[1])
definitions = json.loads((folder / "request.json").read_text())["definitions"]
parts = {}
for child in definitions[-1]["children"]:
    shape = Part.read(str(folder / (definitions[child["definition"]]["name"] + ".step")))
    m = child["local"]
    world = App.Matrix(*[m[j*4+i] for i in range(4) for j in range(4)])
    shape.Placement = App.Placement(world).multiply(shape.Placement)
    assert shape.isValid() and len(shape.Solids) == 1
    parts[child["name"]] = shape

bolt, guard, plate = (parts[name] for name in ("Screw", "Guard", "Plate"))
z = bolt.BoundBox.ZMax - 4
axis = App.Vector(0, 0, 1)
pivot = App.Vector(0, 0, z)
socket = Part.makeCylinder(9.5, 40, pivot)
ring = Part.makeCylinder(9.5, 6, pivot)
bar = Part.makeBox(75, 8, 6, App.Vector(0, -4, z))
tip = Part.makeCylinder(4, 6, App.Vector(75, 0, z))
wrench = bar.fuse(tip).fuse(ring)


def overlap(a, b):
    result = a.common(b)
    assert result.isValid()
    return abs(result.Volume)


assert overlap(bolt, plate) < 1e-6
assert overlap(bolt, guard) < 1e-6
assert overlap(socket, guard) < 1e-6
for angle in [-45, 0, 45, 90, 135]:
    turned = wrench.copy()
    turned.rotate(pivot, axis, angle)
    volume = overlap(turned, guard)
    print(f"{angle:4d} deg: {volume:.6f} mm^3 in guard")
    assert abs(volume - (96 if angle == 0 else 0)) < 1e-6
    if angle == 90:
        gap = turned.distToShape(guard)[0]
        print(f"90 deg gap: {gap:.6f} mm")
        assert abs(gap - 5.5) < 1e-6
    if angle == 45:
        assert abs(turned.distToShape(guard)[0] - 5.192388155425117) < 1e-6
    # With the guard off, the remaining plate must still clear the stroke.
    assert turned.distToShape(plate)[0] > 0.5

# The guard can lift straight off while the bolt is seated. Sweeping the
# full rectangular post to above the head checks intermediate positions too.
box = guard.BoundBox
lift = Part.makeBox(box.XLength, box.YLength, box.ZLength + 20,
                    App.Vector(box.XMin, box.YMin, box.ZMin))
assert overlap(lift, bolt) < 1e-6
assert overlap(lift, plate) < 1e-6

guard.translate(App.Vector(-6, 0, 0))
assert overlap(bolt, guard) < 1e-6
print(f"Regular socket overlap at 11 mm: {overlap(socket, guard):.6f} mm^3")
assert overlap(socket, guard) > 1
slim = Part.makeCylinder(8.25, 40, pivot)
gap = slim.distToShape(guard)[0]
print(f"Slim socket gap at 11 mm: {gap:.6f} mm")
assert abs(gap - 0.75) < 1e-6
