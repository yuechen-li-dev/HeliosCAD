"""Compare visible Bearing mount inspection tables from a Helios drawing ZIP.

Requires PyMuPDF. Pass the ZIP from tests/pmi-styles.spec.ts or a manual
PDF/SVG/PPTX export of the example. Optional second path: slides printed to PDF.
No model, drawing JSON, STEP attributes or attachments are read.
"""
from __future__ import annotations

from argparse import ArgumentParser
from io import BytesIO
from pathlib import Path
import re
from xml.etree import ElementTree
from zipfile import ZipFile

import pymupdf


def pdf(data: bytes) -> list[list[str]]:
    with pymupdf.open(stream=data, filetype="pdf") as document:
        return [page.get_text().splitlines() for page in document]


def slides(data: bytes) -> list[list[str]]:
    with ZipFile(BytesIO(data)) as deck:
        count = sum(bool(re.fullmatch(r"ppt/slides/slide\d+.xml", path)) for path in deck.namelist())
        return [
            [node.text for node in ElementTree.fromstring(deck.read(f"ppt/slides/slide{i}.xml")).iter()
             if node.tag.endswith("}t") and node.text]
            for i in range(1, count + 1)
        ]


def svg(data: bytes) -> list[list[str]]:
    return [[node.text for node in page.iter() if node.tag.endswith("}text") and node.text]
            for page in ElementTree.fromstring(data) if page.get("data-page")]


def read_tables(pages: list[list[str]]) -> dict[str, list[list[str]]]:
    """Match each register to its own columns even on sheets with multiple views."""
    if len(pages) != 2:
        raise ValueError("Expected two compact sheets")
    expected_views = [
        {"Stock / TOP", "Pockets / TOP", "PocketCenters / TOP", "Heights / FRONT", "Recess / RIGHT"},
        {"Bore / TOP", "Mounting / TOP", "HubCenter / TOP"},
    ]
    tables = {}
    locations = []
    for number, labels in enumerate(pages, 1):
        if "REFERENCE ONLY" not in labels:
            raise ValueError(f"Missing reference status on sheet {number}")
        if "BASIC AXIS LOCATIONS (mm)" in labels:
            if number != 2:
                raise ValueError("Axis register separated from position controls")
            start = labels.index("AXIS")
            if labels[start:start + 5] != ["AXIS", "POS ID", "Ø NOM", "X FROM B", "Y FROM C"]:
                raise ValueError("Wrong basic datum frame")
            start += 5
            while start < len(labels) and re.fullmatch(r"H\d+", labels[start]):
                locations.append(labels[start:start + 5])
                start += 5
        captions = [label for label in labels if label.startswith("PMI / ")]
        assigned = {c.removeprefix("PMI / ") for c in captions}
        if number == 1:
            assigned.discard("Processes / FRONT")
        if assigned != expected_views[number - 1]:
            raise ValueError(f"Unexpected register assignments on sheet {number}")
        for caption in captions:
            view = caption.split(" / ")[-1]
            if not any(label.upper().replace(" · ", "  ").startswith(view + "  SCALE") for label in labels):
                raise ValueError(f"View disagrees with {caption}")
            if caption in tables:
                raise ValueError(f"Duplicate {caption}")
            start = labels.index("DATUMS", labels.index(caption)) + 1
            rows = []
            while start < len(labels) and re.fullmatch(r"[ABC]|\d+", labels[start]):
                rows.append(labels[start:start + 5])
                start += 5
            if not rows or len({row[0] for row in rows}) != len(rows):
                raise ValueError(f"Empty register or duplicate ID in {caption}")
            tables[caption] = rows

    # Include the bore fit, the order of its datums, the pattern quantity and the pocket depth.
    checks = [
        ("Bore / TOP", ["BoreSize", "DIAMETER", "Ø22 +0.021/0", "-"]),
        ("Bore / TOP", ["BoreLocation", "POSITION", "Ø0.02", "A | B | C"]),
        ("Mounting / TOP", ["MountLocation", "POSITION", "4X Ø0.25 (M)", "A | B | C"]),
        ("Recess / RIGHT", ["PocketDepth", "DEPTH", "2X 6", "-"]),
    ]
    for sheet, requirement in checks:
        if not any(row[1:] == requirement for row in tables.get("PMI / " + sheet, [])):
            raise ValueError(f"{sheet} is missing {requirement}")
    if sum(map(len, tables.values())) != (29 if "PMI / Processes / FRONT" in tables else 28):
        raise ValueError("Incomplete bundle registers")
    controls = {row[1]: row[0] for rows in tables.values() for row in rows if row[2] == "POSITION"}
    expected = [["H1", controls["BoreLocation"], "22", "65", "45"]]
    for i, (x, y) in enumerate([(12, 12), (118, 12), (12, 78), (118, 78)], 2):
        expected.append([f"H{i}", controls["MountLocation"], "6.6", str(x), str(y)])
    if locations != expected:
        raise ValueError("Basic axis schedule disagrees with the bearing mount")
    return tables


def check(archive: Path, printed: Path | None):
    with ZipFile(archive) as files:
        def artifact(extension):
            name, = [name for name in files.namelist() if name.endswith(extension)]
            return files.read(name)

        pages = pdf(artifact(".pdf"))
        tables = read_tables(pages)
        start = next(i for i, text in enumerate(pages[0]) if text.startswith("GENERAL NOTES"))
        notes = pages[0][start:pages[0].index("ENGINEERING DRAWING", start)]
        if len(notes) != (8 if "PMI / Processes / FRONT" in tables else 9):
            raise ValueError("Incomplete general notes")
        outputs = {"SVG": svg(artifact(".svg")), "PPTX": slides(artifact(".pptx"))}
    if printed:
        outputs["printed slides"] = pdf(printed.read_bytes())
    for format_name, other in outputs.items():
        if len(pages) != len(other) or read_tables(other) != tables or any(line not in other[0] for line in notes):
            raise ValueError(f"{format_name} disagrees with PDF on sheet count, notes or register contents")
    print(f"{len(pages)} sheets, {len(tables)} bundles, {sum(map(len, tables.values()))} matching rows and 5 basic axis locations")

    for before, after in [("Y FROM C", "Y FROM B"), ("118", "117"), ("Ø22 +0.021/0", "Ø22"), ("4X Ø0.25 (M)", "Ø4X 0.25 (M)"), ("A | B | C", "A | C | B")]:
        try:
            read_tables([[text.replace(before, after) for text in page] for page in pages])
        except ValueError:
            continue
        raise ValueError(f"Reader accepted {after} in place of {before}")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("printed", type=Path, nargs="?")
    args = parser.parse_args()
    check(args.archive, args.printed)
