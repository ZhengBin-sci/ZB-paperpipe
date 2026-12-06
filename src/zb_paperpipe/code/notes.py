"""待人工获取.xlsx 的 Note 列：在 Excel 里写的备注，重跑 build 不会被冲掉。

`build` 每轮都会让引擎重写 `待人工获取.xlsx`，你在里面加的列和备注会消失。
这个模块在重写前先把 Note 列按 id 收进 `notes.csv`，重写完再写回去：

    build:  capture(work)  ->  ris / verify / report  ->  apply(work)

于是两种改法都成立，而且都不怕重跑：

    1) 直接在 Excel 里给某行写 Note —— 下次 build 会被 capture 读进 notes.csv
    2) 直接改 notes.csv（两列 id,note）—— 适合批量、也适合进 git

notes.csv 是唯一权威：它存在时，xlsx 里的 Note 列只是它的投影。
删掉某行的 note（或整行）就等于删备注。

列样式跟表里其它列对齐：表头抄第 1 列（蓝底加粗），正文抄 title 列
（顶端对齐、自动换行），列宽 32，筛选范围同步扩到 Note 列。
"""

from __future__ import annotations

import csv
from copy import copy
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.styles import Alignment
from openpyxl.utils import get_column_letter, range_boundaries

from ..config import UserError

XLSX = "待人工获取.xlsx"
CSV = "notes.csv"
COL = "Note"
ID_COL = "id"
NOTE_WIDTH = 32


def _mimic(src, dst, *, wrap: bool | None = None) -> None:
    """把 src 单元格的字体/填充/边框/对齐/数字格式抄给 dst。"""
    dst.font = copy(src.font)
    dst.fill = copy(src.fill)
    dst.border = copy(src.border)
    dst.number_format = src.number_format
    dst.protection = copy(src.protection)
    a = src.alignment
    dst.alignment = Alignment(
        horizontal=a.horizontal,
        vertical=a.vertical,
        wrap_text=a.wrap_text if wrap is None else wrap,
        indent=a.indent,
        shrink_to_fit=a.shrink_to_fit,
        text_rotation=a.text_rotation,
    )


def _widen_filter(ws, i_note: int) -> None:
    """把表头筛选范围扩到 Note 列，否则筛选下拉会比表窄一列。"""
    ref = ws.auto_filter.ref
    if not ref:
        return
    min_col, min_row, max_col, max_row = range_boundaries(ref)
    ws.auto_filter.ref = (
        f"{get_column_letter(min_col)}{min_row}:"
        f"{get_column_letter(max(i_note, max_col))}{max_row}"
    )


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
    """把 Excel 里现有的 Note 列收进 notes.csv。返回新增/更新的条数。

    两个文件谁的修改时间更新，就听谁的：
      * 你刚编辑过 Excel（xlsx 更新）-> 读进来
      * 你刚编辑过 notes.csv（csv 更新）-> 跳过，让 apply 按 csv 重写表格
    否则删掉 csv 里的一行会被旧表格又读回来。
    """
    xp = _xlsx_path(work)
    if not xp.exists():
        return 0
    cp = _csv_path(work)
    if cp.exists() and cp.stat().st_mtime > xp.stat().st_mtime:
        return -1  # csv 更新，本轮跳过采集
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
    xp = _xlsx_path(work)
    if not xp.exists():
        return 0
    notes = load(work)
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
        ncol = len(header)
        i_title = header.index("title") + 1 if "title" in header else ncol
        if COL not in header:
            i_note = ncol + 1
            ws.cell(row=1, column=i_note, value=COL)
            header.append(COL)
        else:
            i_note = header.index(COL) + 1

        # 样式跟表里的其它列对齐：表头抄第 1 列（蓝底加粗），正文抄 title 列（顶端对齐 + 换行）
        _mimic(ws.cell(row=1, column=1), ws.cell(row=1, column=i_note))
        ws.column_dimensions[ws.cell(row=1, column=i_note).column_letter].width = NOTE_WIDTH

        i_id = header.index(ID_COL) + 1 if ID_COL in header else 1
        written = 0
        for r in range(2, ws.max_row + 1):
            rid = str(ws.cell(row=r, column=i_id).value or "").strip()
            cell = ws.cell(row=r, column=i_note)
            _mimic(ws.cell(row=r, column=i_title), cell, wrap=True)
            note = notes.get(rid, "")
            cell.value = note or None  # 表格就是 csv 的投影：csv 里没有的格子要被清掉
            if note:
                written += 1

        _widen_filter(ws, i_note)
        wb.save(xp)
        return written
    finally:
        wb.close()
