"""待人工获取.xlsx 的 Note 列：在 Excel 里写的备注，重跑 build 不会被冲掉。

`build` 每轮都会让引擎重写 `待人工获取.xlsx`，你在里面加的列和备注会消失。
这个模块在重写前先把 Note 列按 id 收进 `notes.csv`，重写完再写回去：

    build:  capture(work)  ->  ris / verify / report  ->  apply(work)

于是两种改法都成立，而且都不怕重跑：

    1) 直接在 Excel 里给某行写 Note —— 下次 build 会被 capture 读进 notes.csv
    2) 直接改 notes.csv（两列 id,note）—— 适合批量、也适合进 git

notes.csv 是唯一权威：它存在时，xlsx 里的 Note 列只是它的投影。
删掉某行的 note（或整行）就等于删备注。
"""

from __future__ import annotations

import csv
from pathlib import Path

from openpyxl import load_workbook

from ..config import UserError

XLSX = "待人工获取.xlsx"
CSV = "notes.csv"
COL = "Note"
ID_COL = "id"


def _csv_path(work: str) -> Path:
    return Path(work) / CSV


def _xlsx_path(work: str) -> Path:
    return Path(work) / XLSX


def load(work: str) -> dict[str, str]:
    """读 notes.csv -> {id: note}；没有文件就是空表。"""
    p = _csv_path(work)
    if not p.exists():
        return {}
    with p.open(newline="", encoding="utf-8-sig") as f:
        return {
            (r.get(ID_COL) or "").strip(): (r.get("note") or "").strip()
            for r in csv.DictReader(f)
            if (r.get(ID_COL) or "").strip()
        }


def save(work: str, notes: dict[str, str]) -> None:
    """写 notes.csv；全是空备注时直接删文件，保持目录干净。"""
    p = _csv_path(work)
    rows = sorted((k, v) for k, v in notes.items() if v)
    if not rows:
        if p.exists():
            p.unlink()
        return
    with p.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow([ID_COL, "note"])
        w.writerows(rows)


def capture(work: str) -> int:
    """把 Excel 里现有的 Note 列收进 notes.csv。返回新增/更新的条数。"""
    xp = _xlsx_path(work)
    if not xp.exists():
        return 0
    try:
        wb = load_workbook(xp, read_only=True, data_only=True)
    except Exception:
        return 0  # 打不开就当没有，别让 build 因为备注挂掉
    try:
        ws = wb.worksheets[0]
        it = ws.iter_rows(values_only=True)
        header = [str(c or "").strip().lower() for c in next(it, [])]
        if ID_COL not in header or COL.lower() not in header:
            return 0
        i_id, i_note = header.index(ID_COL), header.index(COL.lower())
        notes = load(work)
        changed = 0
        for row in it:
            if not row:
                continue
            rid = str(row[i_id] or "").strip()
            note = str(row[i_note] or "").strip()
            if rid and note and notes.get(rid) != note:
                notes[rid] = note
                changed += 1
        if changed:
            save(work, notes)
        return changed
    finally:
        wb.close()


def apply(work: str) -> int:
    """把 notes.csv 写回刚生成的 xlsx。返回写入的备注条数。"""
    notes = load(work)
    xp = _xlsx_path(work)
    if not notes or not xp.exists():
        return 0
    try:
        wb = load_workbook(xp)
    except PermissionError:
        raise UserError(
            f"{xp} 被 Excel 打开着，先关掉再跑。"
            f"（备注没丢：已经存在 {_csv_path(work)} 里）"
        )
    try:
        ws = wb.worksheets[0]
        header = [str(c.value or "").strip() for c in ws[1]]
        if COL not in header:
            i_note = len(header) + 1
            ws.cell(row=1, column=i_note, value=COL)
            header.append(COL)
        else:
            i_note = header.index(COL) + 1
        ws.column_dimensions[ws.cell(row=1, column=i_note).column_letter].width = 40

        i_id = header.index(ID_COL) + 1 if ID_COL in header else 1
        written = 0
        for r in range(2, ws.max_row + 1):
            rid = str(ws.cell(row=r, column=i_id).value or "").strip()
            note = notes.get(rid, "")
            if note:
                ws.cell(row=r, column=i_note, value=note)
                written += 1
        wb.save(xp)
        return written
    finally:
        wb.close()
