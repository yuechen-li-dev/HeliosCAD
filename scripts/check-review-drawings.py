"""Two bounded PDF reconstruction checks. Requires CadQuery and PyMuPDF.
Usage: python scripts/check-review-drawings.py <directory containing both Playwright review ZIPs>
Only run against local test results. No drawing IR, source documents or feature metadata used.
"""
from __future__ import annotations

from io import BytesIO
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import cadquery as cq
import pymupdf


def require(condition, message):
    if not condition:
        raise ValueError(message)


def reconstruct(data: bytes):
    with pymupdf.open(stream=data, filetype="pdf") as document:
        require(len(document) == 1, "Expected one dimensioned sheet")
        page = document[0]
        # The sheet uses third-angle projection. Read the numeric annotations from
        # their positions in the views, independently of PDF object emission order.
        labels = [(w[0] * 25.4 / 72, w[1] * 25.4 / 72, float(w[4]))
                  for w in page.get_text("words") if re.fullmatch(r"\d+(?:\.\d+)?", w[4])
                  and 12 <= w[0] * 25.4 / 72 < 180 and 25 < w[1] * 25.4 / 72 < 153]
        text = page.get_text()
    require("NOMINAL GEOMETRY COMPLETE" in text and "REFERENCE ONLY" not in text, "Incomplete sheet")
    count = {}
    features = {}
    for key, qty, dia, relief, depth in re.findall(
        r"(D\d+): (\d+)X Ø([\d.]+) \(TOL UNSPECIFIED\) THRU(?:\s+C'BORE Ø([\d.]+) DEPTH ([\d.]+) FROM TOP)?", text
    ):
        count[key] = int(qty)
        features[key] = float(dia), float(relief or 0), float(depth or 0)
    rows = re.findall(r"\b([HR]\d+)\s+([\d.]+)\s+([\d.]+)\s+(D\d+)\b", text)
    require(rows and len(set(r[0] for r in rows)) == len(rows), "Missing or duplicate coordinate rows")

    def size(predicate):
        matches = [value for x, y, value in labels if predicate(x, y)]
        require(len(matches) == 1, f"Ambiguous controlling size {matches}")
        return matches[0]

    angle = "RIGHT  SCALE" in text
    if angle:
        require("R = RIGHT (Y,Z)" in text and "U,V FROM LEFT AND BOTTOM" in text, "Missing ordinate convention")
        width = size(lambda x, y: y < 60)
        height = size(lambda x, y: 90 < y < 125 and x < 38)
        length = size(lambda x, y: y > 140)
        foot = size(lambda x, y: 125 < y < 140)
        wall = size(lambda x, y: 60 < y < 90)
        body = (cq.Workplane("XZ").polyline([(0, 0), (length, 0), (length, foot),
                (wall, foot), (wall, height), (0, height)]).close().extrude(width).val())
    else:
        require("X0: LEFT FINISHED EDGE" in text and "Y0: BOTTOM FINISHED EDGE" in text, "Missing reference edges")
        length = size(lambda x, y: y < 50)
        width = size(lambda x, y: 50 <= y < 115)
        height = size(lambda x, y: y >= 115)
        body = cq.Workplane("XY").box(length, width, height, centered=(True, True, False)).val()
    for tag, u, v, key in rows:
        count[key] -= 1
        dia, mouth, depth = features[key]
        if angle:
            require(tag.startswith("R") and not mouth, "Expected an upright through hole")
            tool = cq.Solid.makeCylinder(dia / 2, wall, (0, float(u) - width, float(v)), (1, 0, 0))
        else:
            x, y = float(u) - length / 2, float(v) - width / 2
            tool = cq.Solid.makeCylinder(dia / 2, height, (x, y, 0))
            if mouth:
                body = body.cut(cq.Solid.makeCylinder(mouth / 2, depth, (x, y, height - depth)))
        body = body.cut(tool)
    require(all(n == 0 for n in count.values()), "Wrong scheduled quantity")
    require(body.isValid() and len(body.Solids()) == 1, "Invalid reconstructed solid")
    return body


def compare(pdf: bytes, step: bytes):
    actual = reconstruct(pdf)
    with TemporaryDirectory() as directory:
        path = Path(directory) / "reference.step"
        path.write_bytes(step)
        reference = cq.importers.importStep(str(path)).val()
    require(reference.isValid() and len(reference.Solids()) == 1, "Invalid STEP")
    extra, missing = actual.cut(reference).Volume(), reference.cut(actual).Volume()
    print(f"{actual.Volume():.6f} mm^3, extra {extra:.9g} mm^3, missing {missing:.9g} mm^3")
    require(abs(actual.Volume() - reference.Volume()) < 1e-5 and abs(extra) + abs(missing) < 1e-5, "PDF and STEP differ")


if __name__ == "__main__":
    for job in ("adapter", "bracket"):
        archive, = Path(sys.argv[1]).rglob(job + "-review.zip")
        print(job, end=" ")
        with ZipFile(archive) as package:
            bundle, = [n for n in package.namelist() if n.startswith("exports/") and n.endswith(".zip")]
            with ZipFile(BytesIO(package.read(bundle))) as files:
                pdf, = [n for n in files.namelist() if n.endswith(".pdf")]
                compare(files.read(pdf), files.read(pdf[:-4] + ".step"))
