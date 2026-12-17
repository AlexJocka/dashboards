# -*- mode: python ; coding: utf-8 -*-
#Один файл dist/dashboards.exe

import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_dynamic_libs, collect_submodules

root = Path(SPECPATH)


def runtime_binaries():
    """Python DLL и Visual C++ Runtime из установки, которой запускают сборку."""
    prefix = Path(sys.base_prefix)
    version = f"{sys.version_info.major}{sys.version_info.minor}"
    names = (
        f"python{version}.dll",
        "python3.dll",
        "vcruntime140.dll",
        "vcruntime140_1.dll",
    )
    folders = (prefix, prefix / "DLLs", Path(sys.executable).resolve().parent)
    found = []
    for name in names:
        for folder in folders:
            candidate = folder / name
            if candidate.is_file():
                found.append((str(candidate), "."))
                break
    return found


datas = [
    (str(root / "templates"), "templates"),
    (str(root / "static"), "static"),
    (str(root / "examples"), "examples"),
]
hiddenimports = [
    "analyzer",
    "detector",
    "ETL",
    "youth_report",
    "personnel_report",
    "additional_reports",
    "workbook_export",
    "report_store",
    "et_xmlfile",
    "xml.etree.ElementTree",
    "xml.etree.cElementTree",
]
for package in (
    "flask",
    "jinja2",
    "werkzeug",
    "click",
    "itsdangerous",
    "markupsafe",
    "blinker",
    "openpyxl",
    "et_xmlfile",
):
    hiddenimports += collect_submodules(package)
try:
    hiddenimports += collect_submodules("colorama")
except ImportError:
    pass

a = Analysis(
    [str(root / "app.py")],
    pathex=[str(root)],
    binaries=runtime_binaries() + collect_dynamic_libs("openpyxl"),
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["tkinter", "unittest", "pytest"],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=None,
    noarchive=False,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name="dashboards",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
