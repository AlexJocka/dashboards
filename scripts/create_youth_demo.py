"""Создание демо F09: python scripts/create_youth_demo.py <исходный шаблон.xlsx>."""

import argparse
from copy import copy
from datetime import date
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.styles import Alignment
from openpyxl.utils import column_index_from_string, get_column_letter


def create_demo(source, output):
    source, output = Path(source), Path(output)
    if source.resolve() == output.resolve():
        raise ValueError("Демонстрация должна сохраняться отдельно от исходника")
    workbook = load_workbook(source)
    sheet = workbook.active
    # The source groups multiple columns into dimension ranges. Expand them
    # before widening individual reason columns, avoiding overlapping widths.
    dimensions = list(sheet.column_dimensions.items())
    sheet.column_dimensions.clear()
    for key, dimension in dimensions:
        first = dimension.min or column_index_from_string(key)
        last = dimension.max or first
        for column in range(first, min(last, 13) + 1):
            individual = copy(dimension)
            individual.index = get_column_letter(column)
            individual.min = individual.max = column
            sheet.column_dimensions[individual.index] = individual
    styles = [copy(sheet.cell(6, column)._style) for column in range(1, 14)]
    sheet["A1"] = "Отчёт по работе с молодёжью организаций ОДК — ДЕМО, вымышленные данные"
    sheet["A2"] = "Все мероприятия и показатели вымышлены. Пропуски и нулевые значения добавлены намеренно."
    sheet.merge_cells("A2:M2")
    sheet["A2"].alignment = Alignment(wrap_text=True, vertical="center")
    sheet.row_dimensions[1].height = 32
    sheet.row_dimensions[2].height = 32
    sheet.row_dimensions[4].height = 76
    rows = [
        [1, "Форум молодых специалистов", date(2025, 3, 20), date(2025, 3, 22), "Перенос площадки", 180000, 192000, "Рост стоимости услуг", 120, 132, "Дополнительные регистрации", "8 предприятий", "9 предприятий"],
        [2, "Мастер-класс по инженерному проектированию", date(2025, 5, 15), date(2025, 5, 15), None, 60000, 54000, "Экономия на аренде", 45, 48, "Дополнительные регистрации", "3 прототипа", "4 прототипа"],
        [3, "Молодёжный хакатон", date(2025, 9, 12), date(2025, 9, 14), "Перенос площадки", 240000, 270000, "Дополнительное оборудование", 80, 76, "Отмена части регистраций", "12 проектов", "11 проектов"],
        [4, "Спортивный фестиваль", date(2026, 2, 14), date(2026, 2, 14), None, 95000, 90000, "Экономия на аренде", 100, 112, "Дополнительные регистрации", "10 команд", "12 команд"],
        [5, "Экскурсия на предприятие", date(2026, 4, 10), date(2026, 4, 9), "Перенос по согласованию", 0, 0, None, 30, 30, None, "1 экскурсия", "1 экскурсия"],
        [6, "Карьерные встречи с молодыми инженерами", date(2026, 5, 20), date(2026, 5, 20), None, 45000, None, None, 60, 55, "Отмена части регистраций", "2 встречи", "2 встречи"],
        [7, "Программа молодёжного наставничества", date(2026, 12, 10), None, None, 70000, None, None, 40, None, None, "20 пар наставник–участник", None],
        [8, "Конкурс инженерных идей", date(2026, 12, 18), None, None, 120000, None, None, 90, None, None, "15 заявок", None],
    ]
    # Remove placeholders or pre-existing report rows; retain the template header and column numbering.
    for row in sheet.iter_rows(min_row=6, max_col=13):
        for cell in row:
            cell.value = None
    for number, values in enumerate(rows, 6):
        sheet.row_dimensions[number].height = 90
        for column, value in enumerate(values, 1):
            cell = sheet.cell(number, column, value)
            cell._style = copy(styles[column - 1])
            cell.alignment = Alignment(wrap_text=True, vertical="center", horizontal="right" if column in (6, 7, 9, 10) else "left")
            if column in (3, 4):
                cell.number_format = "dd.mm.yyyy"
            elif column in (6, 7):
                cell.number_format = '#,##0.00'
            elif column in (9, 10):
                cell.number_format = '#,##0'
    # Extend narrow reason columns only to make the new records readable.
    for column in ("E", "H", "K"):
        sheet.column_dimensions[column].width = 26
    sheet.freeze_panes = "C6"
    sheet.print_options.horizontalCentered = True
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    sheet.page_setup.orientation = "landscape"
    sheet.page_setup.paperSize = sheet.PAPERSIZE_A3
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0
    sheet.print_title_rows = "1:5"
    sheet.print_area = f"A1:M{5 + len(rows)}"
    output.parent.mkdir(parents=True, exist_ok=True)
    workbook.save(output)
    workbook.close()
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "examples" / "Шиголина_демо.xlsx")
    args = parser.parse_args()
    print(create_demo(args.source, args.output))
