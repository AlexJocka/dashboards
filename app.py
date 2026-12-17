"""Локальный черновик обработки Excel-отчётов."""

from functools import lru_cache
from io import BytesIO
from zipfile import BadZipFile
from pathlib import Path
import os
from secrets import token_hex

from flask import Flask, abort, redirect, render_template, request, url_for, session, send_file
from openpyxl.utils.exceptions import InvalidFileException

from additional_reports import CHARTS
from analyzer import analyze_file
from workbook_export import build_workbook
from detector import PROFILES, PROFILE_BY_CODE
import report_store


app = Flask(__name__)
app.secret_key = os.environ.get("DASHBOARDS_SECRET_KEY") or token_hex(32)
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax")
DEMO_FILE = Path(__file__).parent / "examples" / "Зафарова_демо.xlsx"
TRAINING_DEMO_FILE = DEMO_FILE.with_name("Обучение_демо.xlsx")
YOUTH_DEMO_FILE = DEMO_FILE.with_name("Шиголина_демо.xlsx")
PERSONNEL_FILE = DEMO_FILE.with_name("10. УРП Движение персонала в возрасте до 35 лет.xlsx")
ADDITIONAL_DEMOS = {code: DEMO_FILE.parent / "reports" / f"{code}_демо.xlsx" for code in CHARTS}
ADDITIONAL_DASHBOARDS = {"F10": "personnel", "F09": "youth", **dict.fromkeys(CHARTS, "other_reports")}
REPORT_ENDPOINTS = {"F01": "training", "F02A": "dashboards", **ADDITIONAL_DASHBOARDS}
app.config["MAX_CONTENT_LENGTH"] = 210 * 1024 * 1024
MAX_FILES = 20
MAX_FILE_SIZE = 10 * 1024 * 1024


def report_url(code, filename=None, combined=False):
    endpoint = REPORT_ENDPOINTS[code]
    values = {"form": code} if endpoint == "other_reports" else {}
    if combined:
        values["combined"] = "1"
    elif filename is not None:
        values["file"] = filename
    return url_for(endpoint, **values)


@app.context_processor
def report_navigation():
    return {"navigation_profiles": PROFILES, "report_url": report_url}


@app.route("/", methods=["GET", "POST"])
def index():
    results = []
    page_error = None
    if request.method == "POST":
        files = [file for file in request.files.getlist("files") if file.filename]
        selected_code = request.form.get("form_type", "")
        if len(files) > MAX_FILES:
            page_error = f"Можно загрузить не более {MAX_FILES} файлов за раз."
        elif not files:
            page_error = "Выберите хотя бы один Excel-файл."
        else:
            for file in files:
                try:
                    content = file.read(MAX_FILE_SIZE + 1)
                    if len(content) > MAX_FILE_SIZE:
                        raise ValueError("Файл больше 10 МБ")
                    result = analyze_file(file.filename, content, selected_code)
                    result["content"] = content
                    results.append(result)
                except (ValueError, InvalidFileException, BadZipFile, OSError, KeyError):
                    results.append({"filename": file.filename, "error": "Не удалось прочитать файл. Проверьте, что это исправная книга .xlsx."})
            if results and all(result.get("profile") for result in results):
                session.pop("demo_mode", None)
                session["report_key"] = report_store.save(results)
                codes = {result["profile"].code for result in results}
                priority = (*ADDITIONAL_DASHBOARDS, "F02A", "F01")
                target = next(code for code in priority if code in codes)
                return redirect(report_url(target))
    return render_template("index.html", profiles=PROFILES, results=results, page_error=page_error)


@app.route("/dashboards")
def dashboards():
    reports = [report for report in current_reports() if report["code"] == "F02A"]
    return render_template("dashboards.html", reports=reports, active="students")


def current_reports():
    results = [] if session.get("demo_mode") else report_store.get(session.get("report_key"))
    if not results:
        results = demo_reports()
    return [{"filename": r["filename"], "code": r["profile"].code,
                "title": r["profile"].title, "demo": r.get("demo", False),
                "students": r.get("students"), "chart": r.get("chart"),
                "analytics": r.get("analytics"), "youth": r.get("youth"), "personnel": r.get("personnel"),
                "additional": r.get("additional"),
                "sheets": r["sheets"], "warnings": r["warnings"]} for r in results]


@app.get("/summary")
def summary():
    reports = current_reports()
    chart_form = request.args.get("chart_form", "")
    counts = {}
    last_row = {}
    for index, report in enumerate(reports):
        counts[report["code"]] = counts.get(report["code"], 0) + 1
        last_row[report["code"]] = index
    combined_rows = {index for code, index in last_row.items() if counts[code] > 1}
    return render_template("summary.html", reports=reports, active="summary", chart_form=chart_form,
                           warning_count=sum(len(r["warnings"]) for r in reports),
                           combined_rows=combined_rows)


@app.get("/training")
def training():
    reports = [r for r in current_reports() if r["code"] == "F01"]
    return render_template("dashboards.html", reports=reports, active="training")


@app.get("/youth")
def youth():
    reports = [report for report in current_reports() if report["code"] == "F09"]
    return render_template("youth.html", reports=reports, active="youth")


@app.get("/personnel")
def personnel():
    reports = [report for report in current_reports() if report["code"] == "F10"]
    return render_template("personnel.html", reports=reports, active="personnel")


@app.get("/other-reports")
def other_reports():
    code = request.args.get("form")
    reports = [report for report in current_reports() if report["code"] in CHARTS]
    if not code:
        filename = request.args.get("file")
        selected = next((report for report in reports if report["filename"] == filename), None)
        if selected:
            return redirect(report_url(selected["code"], filename))
        return redirect(report_url(reports[0]["code"] if reports else next(iter(CHARTS))))

    if code not in CHARTS:
        abort(404)
    return render_template("other_reports.html", profile=PROFILE_BY_CODE[code], active_form=code,
                           reports=[report for report in reports if report["code"] == code])


@app.post("/other-reports/demo")
def other_reports_demo():
    code = request.args.get("form")
    if code and code not in CHARTS:
        abort(404)
    return activate_demo("other_reports", **({"form": code} if code else {}))


@app.get("/other-reports/demo/<code>")
def download_other_demo(code):
    path = ADDITIONAL_DEMOS.get(code)
    if path is None:
        abort(404)
    return send_file(path, as_attachment=True)


@app.get("/data-quality")
def quality():
    return render_template("quality.html", reports=current_reports(), active="quality")


@app.post("/demo")
def demo():
    return activate_demo("dashboards")


@app.post("/youth/demo")
def youth_demo():
    return activate_demo("youth")


@app.post("/personnel")
def personnel_demo():
    return activate_demo("personnel")


def activate_demo(endpoint, **values):
    session["demo_mode"] = True
    return redirect(url_for(endpoint, **values))


@lru_cache(maxsize=1)
def demo_reports():
    reports = tuple(analyze_file(path.name, path.read_bytes()) for path in
                    (DEMO_FILE, TRAINING_DEMO_FILE, YOUTH_DEMO_FILE, PERSONNEL_FILE, *ADDITIONAL_DEMOS.values()))
    for report in reports:
        report["demo"] = True
    return reports


@app.get("/youth/demo/download")
def download_youth_demo():
    return send_file(YOUTH_DEMO_FILE, as_attachment=True)


@app.get("/personnel/demo/download")
def download_personnel_demo():
    return send_file(PERSONNEL_FILE, as_attachment=True)


@app.get("/demo/training/download")
def download_training_demo():
    return send_file(TRAINING_DEMO_FILE, as_attachment=True)


@app.get("/demo/download")
def download_demo():
    return send_file(DEMO_FILE, as_attachment=True, download_name=DEMO_FILE.name)


def stored_workbook(filename):
    if not session.get("demo_mode"):
        for result in report_store.get(session.get("report_key")):
            if result.get("filename") == filename and result.get("content"):
                return result["content"]
    for path in (DEMO_FILE, TRAINING_DEMO_FILE, YOUTH_DEMO_FILE, PERSONNEL_FILE, *ADDITIONAL_DEMOS.values()):
        if path.name == filename and path.is_file():
            return path.read_bytes()
    abort(404)


@app.post("/export.xlsx")
def export_xlsx():
    payload = request.get_json(silent=True) or {}
    template_name = payload.get("template")
    rows = payload.get("rows") or []
    replace = payload.get("layout") == "replace"
    if not isinstance(template_name, str) or not isinstance(rows, list) or len(rows) > 5000:
        abort(400)
    template = stored_workbook(template_name)
    additions = []
    for item in rows:
        if not isinstance(item, dict):
            continue
        filename, sheet, row = item.get("filename"), item.get("sheet"), item.get("row")
        if not isinstance(filename, str) or not isinstance(sheet, str):
            continue
        if not replace and filename == template_name:
            continue
        if isinstance(row, bool) or not isinstance(row, int) or row < 1 or row > 100000:
            continue
        additions.append((stored_workbook(filename), sheet, row))
    clear = []
    if replace:
        for item in payload.get("clear") or []:
            if not isinstance(item, dict):
                continue
            sheet, row = item.get("sheet"), item.get("row")
            if not isinstance(sheet, str) or isinstance(row, bool) or not isinstance(row, int):
                continue
            if row < 1 or row > 100000:
                continue
            clear.append((sheet, row))
        if len(clear) > 5000:
            abort(400)
    data = build_workbook(template, additions, replace=replace, clear=clear)
    return send_file(
        BytesIO(data), as_attachment=True, download_name=template_name,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


@app.errorhandler(413)
def too_large(_error):
    return render_template("index.html", profiles=PROFILES, results=[], page_error="Общий размер загрузки слишком большой."), 413


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
