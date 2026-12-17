import unittest
from io import BytesIO

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill

from app import app
from workbook_export import build_workbook


def save(workbook):
    stream = BytesIO()
    workbook.save(stream)
    return stream.getvalue()


class WorkbookExportTests(unittest.TestCase):
    def test_empty_addition_returns_the_template_unchanged(self):
        workbook = Workbook()
        workbook.active["A1"] = "Шапка"
        content = save(workbook)
        self.assertEqual(build_workbook(content, []), content)

    def test_corresponding_empty_row_keeps_the_source_format(self):
        template = Workbook()
        sheet = template.active
        sheet.title = "Форма"
        sheet["A1"] = "Шапка"
        sheet["A1"].font = Font(name="Calibri", bold=True, color="0000FF")
        sheet["A5"] = "Руководители"
        sheet["B5"] = 10
        sheet["B5"].number_format = "0.00"
        sheet["B5"].font = Font(bold=True)

        extra = Workbook()
        extra_sheet = extra.active
        extra_sheet.title = "Форма"
        extra_sheet["A8"] = "Рабочие"
        extra_sheet["B8"] = 4
        extra_sheet["B8"].number_format = "#,##0"
        extra_sheet["A8"].font = Font(name="Times New Roman", color="006600")
        extra_sheet["A8"].fill = PatternFill("solid", fgColor="C6EFCE")

        result = load_workbook(BytesIO(build_workbook(save(template), [(save(extra), "Форма", 8)])))
        form = result["Форма"]
        self.assertEqual(form["A1"].value, "Шапка")
        self.assertTrue(form["A1"].font.bold)
        self.assertEqual(form["A1"].font.color.rgb, "000000FF")
        self.assertEqual(form["B5"].value, 10)
        self.assertEqual(form["B5"].number_format, "0.00")
        self.assertEqual(form["A8"].value, "Рабочие")
        self.assertEqual(form["B8"].value, 4)
        self.assertEqual(form["B8"].number_format, "#,##0")
        self.assertEqual(form["A8"].font.name, "Times New Roman")
        self.assertEqual(form["A8"].fill.fgColor.rgb, "00C6EFCE")

    def test_replace_layout_writes_each_variant_and_drops_other_rows(self):
        template = Workbook()
        sheet = template.active
        sheet.title = "Форма"
        sheet["A1"] = "Шапка"
        sheet["A5"] = "Руководители"
        sheet["B5"] = 10
        sheet["A6"] = "Только в первом файле"
        sheet["A12"] = "Подпись"
        for row in range(8, 12):
            sheet.cell(row, 1).value = None
        second = Workbook()
        second.active.title = "Форма"
        second.active["A5"] = "Руководители"
        second.active["B5"] = 12
        second.active["B5"].font = Font(italic=True)
        third = Workbook()
        third.active.title = "Форма"
        third.active["A5"] = "Руководители"
        third.active["B5"] = 14
        result = load_workbook(BytesIO(build_workbook(
            save(template),
            [(save(template), "Форма", 5), (save(second), "Форма", 5), (save(third), "Форма", 5)],
            replace=True,
            clear=(("Форма", 5), ("Форма", 6)),
        )))
        form = result["Форма"]
        self.assertEqual(form["A1"].value, "Шапка")
        self.assertEqual([form["B5"].value, form["B6"].value, form["B7"].value], [10, 12, 14])
        self.assertTrue(form["B6"].font.italic)
        self.assertEqual(form["A8"].value, "Подпись")
        self.assertEqual(form.max_row, 8)
        self.assertNotEqual(form["A6"].value, "Только в первом файле")

    def test_occupied_row_is_appended_without_replacing_the_template(self):
        template = Workbook()
        template.active["A2"] = "Своя строка"
        extra = Workbook()
        extra.active["A2"] = "Чужая строка"
        extra.active["A2"].font = Font(italic=True)
        result = load_workbook(BytesIO(build_workbook(save(template), [(save(extra), "Sheet", 2)])))
        self.assertEqual(result.active["A2"].value, "Своя строка")
        self.assertEqual(result.active["A3"].value, "Чужая строка")
        self.assertTrue(result.active["A3"].font.italic)

    def test_route_returns_uploaded_workbook(self):
        workbook = Workbook()
        sheet = workbook.active
        sheet["A1"] = "Движение персонала в возрасте до 35 лет"
        sheet["A2"] = "Персонал"
        sheet["B2"] = "Среднесписочная численность"
        sheet["C2"] = "Уволено за период"
        sheet["D2"] = "Принято за период"
        sheet["A3"] = "Рабочие"
        sheet["B3"] = 7
        sheet["B3"].number_format = "0.0"
        client = app.test_client()
        upload = client.post("/", data={"files": [(BytesIO(save(workbook)), "people.xlsx")]})
        self.assertEqual(upload.status_code, 302)
        exported = client.post("/export.xlsx", json={"template": "people.xlsx", "rows": []})
        self.assertEqual(exported.status_code, 200)
        result = load_workbook(BytesIO(exported.data)).active
        self.assertEqual(result["A3"].value, "Рабочие")
        self.assertEqual(result["B3"].value, 7)
        self.assertEqual(result["B3"].number_format, "0.0")
