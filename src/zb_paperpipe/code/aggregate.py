"""三批汇总：一份给人看的统计 md + 一份合并的「待人工获取」xlsx。

只读各批产物，不改任何东西。产出：
    <work-root>/汇总_stats.md
    <work-root>/待人工获取_合并.xlsx   （sheet1 逐条；sheet2 按出版商家族计数）
xlsx 被 Excel 占用时自动改写成 待人工获取_合并.new.xlsx。
"""

from __future__ import annotations

import csv
import json
from collections import Counter
from pathlib import Path

from .. import config


def _csv(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def _json(path: Path) -> dict:
    if not path.exists():
        return {}
    return json.load(open(path, encoding="utf-8"))


def _fam_key(k: str) -> tuple:
    return (config.FAM_ORDER.index(k) if k in config.FAM_ORDER else 99, k)


def run(args) -> int:
    root = Path(args.work_root)
    stats, merged = [], []

    for name in config.selected(args.batches):
        wd = root / name
        rows = _csv(wd / "metadata_master.csv")
        log = _json(wd / "pdf_log.json")
        manual = _csv(wd / "待人工获取.csv")
        src = Counter(v.get("source") or "-" for v in log.values() if v.get("status") == "ok")
        fails = Counter(v.get("failure") or v.get("reason") or "-"
                        for v in log.values() if v.get("status") != "ok")
        stats.append(dict(
            dir=name,
            label=config.label(name),
            n=len(rows),
            pdf=sum(1 for r in rows if r.get("pdf") == "y"),
            doi=sum(1 for r in rows if (r.get("doi") or "").strip()),
            oa=dict(Counter(r.get("oa_status") or "-" for r in rows)),
            src=dict(src),
            fails=dict(fails),
        ))
        for r in manual:
            r["目录"] = name
            merged.append(r)

    out = ["# 三张表汇总", "",
           "| 目录 | 条目 | 有 DOI | 全文 PDF | OA 状态分布 |", "|---|---|---|---|---|"]
    for s in stats:
        oa = " / ".join(f"{k or '-'} {v}" for k, v in sorted(s["oa"].items(), key=lambda x: -x[1]))
        out.append(f"| {s['label']} | {s['n']} | {s['doi']} | {s['pdf']} | {oa} |")
    tot_n = sum(s["n"] for s in stats)
    tot_pdf = sum(s["pdf"] for s in stats)
    tot_doi = sum(s["doi"] for s in stats)
    out += ["", f"**合计 {tot_n} 条，有 DOI {tot_doi} 条，全文 PDF {tot_pdf} 条。**", ""]

    out += ["## 待人工获取（按目录）", "", "| 目录 | 条数 | 失败分类 |", "|---|---|---|"]
    for s in stats:
        fails = " / ".join(f"{k} ×{v}" for k, v in sorted(s["fails"].items(), key=lambda x: -x[1]))
        n_manual = sum(1 for m in merged if m.get("目录") == s["dir"])
        out.append(f"| {s['label']} | {n_manual} | {fails or '—'} |")

    fam = Counter(m.get("publisher_family") or "未标注" for m in merged)
    out += ["", "## 待人工获取（按出版商家族，三表合计）", "", "| 家族 | 条数 |", "|---|---|"]
    for k, v in sorted(fam.items(), key=lambda x: (_fam_key(x[0]), -x[1])):
        out.append(f"| {k} | {v} |")

    md = "\n".join(out) + "\n"
    (root / "汇总_stats.md").write_text(md, encoding="utf-8")
    print(md)

    cols = ["目录", "id", "publisher_family", "publisher", "oa_status", "failure", "doi_url", "title"]
    heads = ["目录", "编号", "出版商家族", "出版商", "OA 状态", "失败分类", "DOI 链接", "标题"]
    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font

        wb = Workbook()
        ws = wb.active
        ws.title = "待人工获取"
        ws.append(heads)
        for c in ws[1]:
            c.font = Font(bold=True)
        for m in merged:
            ws.append([m.get(c, "") for c in cols])
        for i, w in enumerate([14, 16, 16, 26, 12, 22, 40, 70], 1):
            ws.column_dimensions[chr(64 + i)].width = w
        ws.freeze_panes = "A2"

        ws2 = wb.create_sheet("按出版商")
        ws2.append(["出版商家族", "条数", "涉及目录"])
        for c in ws2[1]:
            c.font = Font(bold=True)
        for fam_name in sorted(fam, key=lambda x: (_fam_key(x), -fam[x])):
            dirs = sorted({m["目录"] for m in merged
                           if (m.get("publisher_family") or "未标注") == fam_name})
            ws2.append([fam_name, fam[fam_name], ", ".join(dirs)])
        ws2.column_dimensions["A"].width = 22
        ws2.column_dimensions["C"].width = 44

        xlsx = root / "待人工获取_合并.xlsx"
        try:
            wb.save(xlsx)
        except PermissionError:  # 文件开在 Excel 里
            xlsx = root / "待人工获取_合并.new.xlsx"
            wb.save(xlsx)
        print("合并清单 ->", xlsx)
    except ImportError:
        csv_path = root / "待人工获取_合并.csv"
        with open(csv_path, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.writer(f)
            w.writerow(cols)
            for m in merged:
                w.writerow([m.get(c, "") for c in cols])
        print("(无 openpyxl，改写成 csv) ->", csv_path)

    return 0
