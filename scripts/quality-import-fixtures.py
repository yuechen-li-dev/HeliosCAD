"""Write synthetic workbooks for HELIOS_EXCEL_FIXTURE browser tests (openpyxl)."""

from pathlib import Path

from openpyxl import Workbook

out = Path(__file__).resolve().parents[1] / "artifacts" / "local" / "quality"
out.mkdir(parents=True, exist_ok=True)
workbook = Workbook()
sheet = workbook.active
sheet.append(["Part", "Operator", "Trial", "Measurement"])
for part in ("001", "002"):
    for operator in ("A", "B"):
        for trial in (1, 2):
            value = 22.001 + int(part) * .003 + trial * .001 + (.0005 if operator == "B" else 0)
            sheet.append([part, operator, trial, round(value, 5)])
workbook.save(out / "gage.xlsx")
sheet["D5"] = "=22+0.01"
workbook.save(out / "formula.xlsx")
