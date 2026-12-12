"""Read a bundled bearing-mount PDF, freeze a nominal rebuild and optionally compare to STEP.

Requires pymupdf and cadquery. This reader knows the example's feature vocabulary,
not its dimensions. It uses only printed cells and notes, never model metadata,
view coordinates, drawing JSON, filenames or measurements of graphics.
"""
from argparse import ArgumentParser
from hashlib import sha256
import json
from math import isclose, pi
from pathlib import Path
import re

import cadquery as cq
import pymupdf


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read(pages):
    specs, axes, notes = {}, [], set()
    for labels in pages:
        if "BASIC AXIS LOCATIONS (mm)" in labels:
            require(not axes, "Duplicate axis register")
            i = labels.index("AXIS")
            require(labels[i:i+5] == ["AXIS", "POS ID", "Ø NOM", "X FROM B", "Y FROM C"], "Unexpected frame")
            require("X AND Y ARE BASIC. PRIMARY DATUM A." in labels and
                    "X POSITIVE RIGHT FROM B. Y POSITIVE UP FROM C." in labels, "Missing basic frame")
            i += 5
            while i < len(labels) and re.fullmatch(r"H\d+", labels[i]):
                tag, control, diameter, x, y = labels[i:i+5]
                require(labels[:labels.index("AXIS")].count(tag) == 1, f"Unkeyed axis {tag}")
                axes.append((tag, control, float(diameter), float(x), float(y)))
                i += 5
        for i, label in enumerate(labels):
            if label.startswith("GENERAL NOTES"):
                notes.update(labels[i + 1:labels.index("ENGINEERING DRAWING", i)])
            if label != "DATUMS":
                continue
            i += 1
            if labels[i] == "STEP":
                i += 1
            while i < len(labels) and re.fullmatch(r"[ABC]|\d+", labels[i]):
                identity, feature, kind, value, datums = labels[i:i+5]
                if feature == "NOTE":
                    notes.add(kind)
                elif kind == "NOTE":
                    notes.add(value)
                else:
                    require((feature, kind) not in specs, f"Duplicate {feature} {kind}")
                    specs[feature, kind] = (identity, value, datums)
                i += 5

    for note in (
        "RECTANGULAR STOCK. LENGTH ALONG X, WIDTH ALONG Y. A BASE, B LEFT, C FRONT.",
        "ROUND HUB RISES FROM STOCK TOP. BEARING BORE THRU HUB AND STOCK.",
        "MOUNT HOLES THRU. COUNTERBORE FROM STOCK TOP.",
        "FLAT POCKETS FROM STOCK TOP. LENGTH ALONG X, WIDTH ALONG Y.",
        "POCKET AND HUB LOCATIONS ARE TO CENTERS.",
        "EDGE BREAK ON ALL FOUR TOP OUTSIDE STOCK EDGES AT 45 DEG.",
    ):
        require(note in notes, f"Missing form or extent: {note}")
    for label in "ABC":
        require((label, "DATUM FEATURE") in specs, f"Missing datum {label}")

    def spec(feature, kind):
        require((feature, kind) in specs, f"Missing {feature} {kind}")
        return specs[feature, kind]

    def size(feature, kind, count=1, limits=False):
        text = spec(feature, kind)[1]
        match = re.fullmatch(r"(?:(\d+)X )?[ØR]?(\d+(?:\.\d+)?)( ±[\d.]+| \+[\d.]+/-?[\d.]+)?", text)
        require(match and int(match[1] or 1) == count, f"Bad size or quantity for {feature}: {text}")
        require(not limits or match[3], f"Missing limits for {feature}")
        return float(match[2])

    def center(feature):
        return [size(feature + "FromB", "FROM -X FACE"), size(feature + "FromC", "FROM -Y FACE")]

    def pattern(feature):
        control, tolerance, datums = spec(feature + "Location", "POSITION")
        require(datums == "A | B | C", f"Unexpected datum precedence for {feature}")
        match = re.fullmatch(r"(?:(\d+)X )?Ø[\d.]+(?: \(M\))?", tolerance)
        require(match, f"Missing position zone for {feature}")
        count = int(match[1] or 1)
        diameter = size(feature + "Size", "DIAMETER", count, limits=True)
        group = [a for a in axes if a[1] == control]
        require(len(group) == count and all(a[2] == diameter for a in group), f"Axis/size mismatch for {feature}")
        return {"diameter": diameter, "centers": [a[3:] for a in group]}

    bore, mounts = pattern("Bore"), pattern("Mount")
    count = len(mounts["centers"])
    require(len(bore["centers"]) == 1 and len(axes) == count + 1 == len({a[0] for a in axes})
            == len({a[3:] for a in axes}), "Ambiguous axis membership")
    return {
        "stock": [size("BlockLength", "LENGTH"), size("BlockWidth", "WIDTH"), size("BlockThickness", "THICKNESS")],
        "chamfer": size("EdgeBreak", "CHAMFER"),
        "hub": dict(center=center("Hub"), diameter=size("HubDiameter", "DIAMETER"), height=size("HubHeight", "HEIGHT")),
        "pockets": dict(centers=[center(name + "Pocket") for name in ("Left", "Right")],
                        length=size("PocketLength", "LENGTH", 2), width=size("PocketWidth", "WIDTH", 2),
                        radius=size("PocketCorner", "RADIUS", 8), depth=size("PocketDepth", "DEPTH", 2)),
        "bore": bore,
        "mounts": dict(**mounts, seat=size("MountSize", "C'BORE DIAMETER", count),
                       depth=size("MountSize", "C'BORE DEPTH", count)),
    }


def reconstruct(recipe):
    length, width, thick = recipe["stock"]
    h, p, m, b = (recipe[k] for k in ("hub", "pockets", "mounts", "bore"))
    require(0 < p["depth"] < thick and 0 < m["depth"] < thick and m["seat"] > m["diameter"], "Invalid depth or seat")
    # Use the stock centre in XY and datum A for Z. No reference transform is fitted.
    def xy(pair):
        return pair[0] - length/2, pair[1] - width/2

    def cylinders(points, diameter, z, height):
        return cq.Workplane("XY", origin=(0, 0, z)).pushPoints([xy(pair) for pair in points]).circle(diameter/2).extrude(height)

    part = cq.Workplane("XY").box(length, width, thick, centered=(True, True, False))
    part = part.faces(">Z").edges().chamfer(recipe["chamfer"])
    part = part.union(cylinders([h["center"]], h["diameter"], thick, h["height"]))
    for pair in p["centers"]:
        x, y = xy(pair)
        pocket = cq.Workplane("XY", origin=(x, y, thick)).rect(p["length"], p["width"]).extrude(-p["depth"])
        part = part.cut(pocket.edges("|Z").fillet(p["radius"]))
    part = part.cut(cylinders(b["centers"], b["diameter"], 0, thick+h["height"]))
    part = part.cut(cylinders(m["centers"], m["diameter"], 0, thick))
    part = part.cut(cylinders(m["centers"], m["seat"], thick, -m["depth"]))
    solid = part.val()
    require(solid.isValid() and len(solid.Solids()) == len(solid.Shells()) == 1, "Invalid reconstruction")
    c = recipe["chamfer"]
    volume = (length*width*thick - (length+width)*c**2 + 4*c**3/3
              + pi/4*(h["diameter"]**2*h["height"] - b["diameter"]**2*(thick+h["height"]))
              - len(p["centers"])*p["depth"]*(p["length"]*p["width"] - (4-pi)*p["radius"]**2)
              - len(m["centers"])*pi/4*(m["diameter"]**2*(thick-m["depth"]) + m["seat"]**2*m["depth"]))
    require(isclose(volume, solid.Volume(), abs_tol=1e-5, rel_tol=0), "Unexpected intersection or extent")
    return solid


def check_omissions(pages):
    for label in ("X FROM B", "RightPocketFromC", "C'BORE DEPTH", "BoreSize", "EdgeBreak",
                  "MOUNT HOLES THRU. COUNTERBORE FROM STOCK TOP."):
        try:
            read([["MISSING" if cell == label else cell for cell in page] for page in pages])
        except ValueError:
            continue
        raise ValueError(f"Reader accepted omission of {label}")


def compare(frozen, reference):
    def load(path):
        shape = cq.importers.importStep(str(path)).val()
        require(shape.isValid() and len(shape.Solids()) == len(shape.Shells()) == 1, f"Invalid solid in {path}")
        return shape

    actual, target = load(frozen), load(reference)
    extra, missing = actual.cut(target), target.cut(actual)
    require(extra.isValid() and missing.isValid(), "Invalid Boolean difference")
    print(f"extra {extra.Volume():.9g} mm³, missing {missing.Volume():.9g} mm³")
    require(abs(actual.Volume()-target.Volume()) < 1e-5 and abs(extra.Volume())+abs(missing.Volume()) < 1e-5,
            "Nominal reconstruction and STEP differ")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--compare", type=Path)
    args = parser.parse_args()
    with pymupdf.open(args.pdf) as document:
        pages = [page.get_text().splitlines() for page in document]
    recipe = read(pages)
    check_omissions(pages)
    shape = reconstruct(recipe)
    args.directory.mkdir(parents=True, exist_ok=True)
    frozen = args.directory / "reconstructed.step"
    if args.compare and args.compare.resolve() == frozen.resolve():
        parser.error("Use a separate output directory for the reconstructed STEP")
    cq.exporters.export(shape, str(frozen))
    evidence = dict(pdf_sha256=sha256(args.pdf.read_bytes()).hexdigest(), recipe=recipe,
                    volume_mm3=shape.Volume(), step_sha256=sha256(frozen.read_bytes()).hexdigest())
    (args.directory / "reconstruction.json").write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
    print(f"PDF rebuild {shape.Volume():.9f} mm³. Frozen STEP {evidence['step_sha256']}", flush=True)
    if args.compare:
        compare(frozen, args.compare)
