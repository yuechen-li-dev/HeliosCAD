"""FreeCAD Python: check-planetary-removal.py <assembly-json> <exchange out folder>.

Independent samples on the STEP solids, including parked parts. This is a
cross-check, not the continuous triangle sweep performed by the compiler.
"""
import json
from pathlib import Path
import sys

import FreeCAD as App
import Part

plan = json.loads(Path(sys.argv[1]).read_text())["removalPlan"]
folder = Path(sys.argv[2])
definitions = json.loads((folder / "request.json").read_text())["definitions"]
parts = {}


def expand(definition, path, placement):
    if definition.get("children"):
        for child in definition["children"]:
            m = child["local"]
            matrix = App.Matrix(*[m[j*4+i] for i in range(4) for j in range(4)])
            expand(definitions[child["definition"]], path + "." + child["name"],
                   placement.multiply(App.Placement(matrix)))
    else:
        s = Part.read(str(folder / (definition["name"] + ".step")))
        assert len(s.Solids) == 1 and s.isValid(), path
        s.Placement = placement.multiply(s.Placement)
        parts[path] = s


expand(definitions[-1], "Planetary", App.Placement())
assert plan["status"] == "Complete" and len(parts) == 9
assert {step["path"] for step in plan["steps"]} == parts.keys() - {plan["base"]}
pin = parts["Planetary.East.Pin"].copy()
pin.translate(App.Vector(0, 0, -1))
for path in ["Planetary.East.Wheel", "Planetary.Spider"]:
    volume = pin.common(parts[path]).Volume
    print("Down 1 mm against", path, volume, "mm^3", flush=True)
    assert volume > 1
checks = 0
for step in plan["steps"]:
    name = step["path"]
    offset = App.Vector(*step["offsetMm"])
    for fraction in (0, 1 / offset.Length, 0.5, 1):
        moved = parts[name].copy()
        moved.translate(offset * fraction)
        for other, solid in parts.items():
            if other == name or not solid.BoundBox.intersect(moved.BoundBox):
                continue
            common = moved.common(solid)
            checks += 1
            assert common.isValid() and abs(common.Volume) < 1e-6, (name, fraction, other, common.Volume)
    parts[name] = moved
    print(name, "clear", flush=True)
print(checks, "pair checks after bounding-box rejection")
