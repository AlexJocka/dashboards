"""Выгрузка в исходную книгу: оформление строк сохраняется, добавляются только недостающие строки."""

from copy import copy
from io import BytesIO

from openpyxl import load_workbook


def _copy_row(source, source_row, target, target_row):
    height = source.row_dimensions[source_row].height
    if height is not None:
        target.row_dimensions[target_row].height = height
    for column in range(1, (source.max_column or 1) + 1):
        origin = source.cell(source_row, column)
        cell = target.cell(target_row, column)
        cell.value = origin.value
        if origin.has_style:
            cell.font = copy(origin.font)
            cell.fill = copy(origin.fill)
            cell.border = copy(origin.border)
            cell.alignment = copy(origin.alignment)
            cell.number_format = origin.number_format
            cell.protection = copy(origin.protection)
    for merged in list(source.merged_cells.ranges):
        if merged.min_row == merged.max_row == source_row:
            target.merge_cells(
                start_row=target_row, end_row=target_row,
                start_column=merged.min_col, end_column=merged.max_col,
            )


def _clear_row(sheet, row):
    for column in range(1, (sheet.max_column or 1) + 1):
        sheet.cell(row, column).value = None


def _unmerge_touching(sheet, row):
    for merged in list(sheet.merged_cells.ranges):
        if merged.min_row <= row <= merged.max_row:
            sheet.unmerge_cells(range_string=str(merged))


def _row_is_empty(sheet, row):
    if row > (sheet.max_row or 0):
        return True
    return all(sheet.cell(row, column).value is None for column in range(1, (sheet.max_column or 1) + 1))


def _copy_sheet(source, workbook, title):
    sheet = workbook.create_sheet(title)
    for letter, dimension in source.column_dimensions.items():
        if dimension.width is not None:
            sheet.column_dimensions[letter].width = dimension.width
    for row in range(1, (source.max_row or 0) + 1):
        _copy_row(source, row, sheet, row)
    return sheet


def _open_book(opened, content):
    source_book = opened.get(content)
    if source_book is None:
        source_book = opened[content] = load_workbook(BytesIO(content))
    return source_book


def _collapse_empty_rows_after(sheet, last_kept):
    """Удаляет пустые строки ниже оставшихся данных, чтобы не держать место под отброшенные строки."""
    row = sheet.max_row or 0
    while row > last_kept:
        if not _row_is_empty(sheet, row):
            row -= 1
            continue
        end = row
        while row > last_kept and _row_is_empty(sheet, row):
            _unmerge_touching(sheet, row)
            row -= 1
        sheet.delete_rows(row + 1, end - row)


def _write_replaced(book, opened, additions, clear):
    cleared = {}
    kept_end = {}
    for sheet_name, row in clear:
        if sheet_name not in book.sheetnames or not isinstance(row, int) or row < 1:
            continue
        sheet = book[sheet_name]
        _unmerge_touching(sheet, row)
        _clear_row(sheet, row)
        cleared.setdefault(sheet_name, []).append(row)

    grouped = {}
    order = []
    for content, sheet_name, row in additions:
        if not isinstance(row, int) or row < 1:
            continue
        if sheet_name not in grouped:
            grouped[sheet_name] = []
            order.append(sheet_name)
        grouped[sheet_name].append((content, row))

    for sheet_name in order:
        items = grouped[sheet_name]
        first_book = _open_book(opened, items[0][0])
        if sheet_name not in first_book.sheetnames:
            continue
        if sheet_name not in book.sheetnames:
            source = first_book[sheet_name]
            target = book.create_sheet(sheet_name)
            for letter, dimension in source.column_dimensions.items():
                if dimension.width is not None:
                    target.column_dimensions[letter].width = dimension.width
            start = min(row for _, row in items)
            for header in range(1, start):
                _copy_row(source, header, target, header)
        else:
            target = book[sheet_name]
            start = min(cleared.get(sheet_name) or [row for _, row in items])
        written = 0
        for offset, (content, src_row) in enumerate(items):
            source_book = _open_book(opened, content)
            if sheet_name not in source_book.sheetnames:
                continue
            target_row = start + written
            written += 1
            _unmerge_touching(target, target_row)
            _copy_row(source_book[sheet_name], src_row, target, target_row)
        kept_end[sheet_name] = start + written - 1 if written else start - 1

    for sheet_name, rows in cleared.items():
        if sheet_name not in book.sheetnames or sheet_name in kept_end:
            continue
        kept_end[sheet_name] = min(rows) - 1
    for sheet_name, last_kept in kept_end.items():
        _collapse_empty_rows_after(book[sheet_name], last_kept)


def build_workbook(template, additions, *, replace=False, clear=()):
    """Собирает xlsx. additions — пары (байты книги, имя листа, номер строки)."""
    if not additions and not (replace and clear):
        return template
    book = load_workbook(BytesIO(template))
    opened = {}
    copied_sheets = set()
    seen = set()
    try:
        if replace:
            _write_replaced(book, opened, additions, clear)
            output = BytesIO()
            book.save(output)
            return output.getvalue()
        for content, sheet_name, row in additions:
            marker = (content, sheet_name, row)
            if marker in seen or not isinstance(row, int) or row < 1:
                continue
            seen.add(marker)
            source_book = opened.get(content)
            if source_book is None:
                source_book = opened[content] = load_workbook(BytesIO(content))
            if sheet_name not in source_book.sheetnames:
                continue
            source = source_book[sheet_name]
            if sheet_name not in book.sheetnames:
                _copy_sheet(source, book, sheet_name)
                copied_sheets.add(sheet_name)
                continue
            if sheet_name in copied_sheets:
                continue
            target = book[sheet_name]
            if _row_is_empty(target, row):
                _copy_row(source, row, target, row)
            else:
                _copy_row(source, row, target, (target.max_row or 0) + 1)
        output = BytesIO()
        book.save(output)
        return output.getvalue()
    finally:
        book.close()
        for source_book in opened.values():
            source_book.close()
