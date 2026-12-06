"""一次性数据手术（幂等，跑几遍结果一样）：

① part1 的筛选表没有 title 列 -> 用 raw_metadata.json 里的 Crossref 标题回填 records.json
② Crossref 查不到的 5 条 -> 注入最小 crossref 块（数据在 patch_data.py，人工核过）

改之前先备份 records.json.bak / raw_metadata.json.bak（存在就不覆盖），
最后写两份审计 CSV：title_backfill_audit.csv、crossref_fallback_audit.csv。

    uv run python-paper patch-meta --dry-run   # 先看会改几条
    uv run python-paper patch-meta             # 真改
"""

from __future__ import annotations

import csv
import json
import re
import shutil
from pathlib import Path

from .patch_data import FALLBACK
from .. import config

# 阿拉伯/波斯/泰文标题里混的 bidi 控制符，肉眼看不见、会让排序和搜索错乱
BIDI = re.compile(r"[\u200b-\u200f\u061c\u202a-\u202e\u2066-\u2069]")


def clean(text) -> str:
    return BIDI.sub("", text or "").strip()


def _load(path: Path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _dump(obj, path: Path) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
        f.write("\n")


def _backup(path: Path) -> bool:
    bak = path.with_name(path.name + ".bak")
    if bak.exists():
        return False
    shutil.copy2(path, bak)
    return True


def _title_from(cr: dict, oa: dict) -> tuple[str, str]:
    """优先 Crossref 标题，其次 OpenAlex；返回 (标题, 来源)。"""
    if isinstance(cr.get("title"), list) and cr["title"] and clean(cr["title"][0]):
        return clean(cr["title"][0]), "crossref"
    if isinstance(cr.get("title"), str) and clean(cr.get("title")):
        return clean(cr["title"]), "crossref"
    oa_title = oa.get("title") or oa.get("display_name")
    if clean(oa_title):
        return clean(oa_title), "openalex"
    return "", ""


def _fallback_block(spec: dict, title: str) -> dict:
    cr = {
        "title": [title],
        "author": [{"family": f, "given": g} for f, g in spec["authors"]],
        "issued": {"date-parts": [spec["date"]]},
        "container-title": [spec["journal"]],
        "publisher": spec["publisher"],
        "ISSN": spec["issn"],
        "type": "journal-article",
        "_synthetic": "from OpenAlex + curated (Crossref has no record)",
    }
    for key in ("volume", "issue", "page"):
        if spec.get(key):
            cr[key] = spec[key]
    if spec.get("doi"):
        cr["DOI"] = spec["doi"]
    return cr


def _write_csv(path: Path, header: list[str], rows: list[list]) -> None:
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def run(args) -> int:
    root = Path(args.work_root)
    title_rows, fallback_rows = [], []

    for name in config.selected(args.batches):
        wd = root / name
        rec_path, raw_path = wd / "records.json", wd / "raw_metadata.json"
        if not (rec_path.exists() and raw_path.exists()):
            print(f"{name}: 缺 records.json / raw_metadata.json，跳过")
            continue

        records, raw = _load(rec_path), _load(raw_path)
        by_id = {r["id"]: r for r in records}
        changed = 0

        # ① 回填空标题
        for rec in records:
            if (rec.get("title") or "").strip():
                continue
            meta = raw.get(rec["id"]) or {}
            title, src = _title_from(meta.get("crossref") or {}, meta.get("openalex") or {})
            if title:
                rec["title"] = title
                changed += 1
                title_rows.append([name, rec["id"], src, title])

        # ② 注入 crossref 兜底块
        for rid, spec in (FALLBACK.get(name) or {}).items():
            meta = raw.setdefault(rid, {})
            if meta.get("crossref"):
                print(f"  skip（已有 crossref）: {name} {rid}")
                continue
            oa = meta.get("openalex") or {}
            title = clean(oa.get("display_name") or oa.get("title")
                          or (by_id.get(rid) or {}).get("title"))
            meta["crossref"] = _fallback_block(spec, title)
            meta["_crossref_fallback"] = "openalex+curated"
            changed += 1
            fallback_rows.append([
                name, rid, spec.get("doi") or "", title, spec["journal"],
                f"{spec.get('volume') or ''}({spec.get('issue') or ''})".strip("()"),
                spec.get("page") or "",
                "; ".join(f"{f}, {g}" for f, g in spec["authors"]),
                spec["note"],
            ])

        if changed and not args.dry_run:
            for path in (rec_path, raw_path):
                made = _backup(path)
                print(f"  backup{'（已存在，未覆盖）' if not made else ''}: {path.name}.bak")
            _dump(records, rec_path)
            _dump(raw, raw_path)
        print(f"{name}: 改动 {changed} 条{'（dry-run，未写入）' if args.dry_run else ''}")

    if args.dry_run:
        print(f"\n[dry] 将回填标题 {len(title_rows)} 条、注入兜底 {len(fallback_rows)} 条")
        return 0

    _write_csv(root / "title_backfill_audit.csv", ["work", "id", "source", "title"], title_rows)
    _write_csv(
        root / "crossref_fallback_audit.csv",
        ["work", "id", "doi", "title", "journal", "volume_issue", "pages", "authors", "note"],
        fallback_rows,
    )
    print(f"\n标题回填 {len(title_rows)} 条 -> title_backfill_audit.csv")
    print(f"crossref 兜底 {len(fallback_rows)} 条 -> crossref_fallback_audit.csv")
    return 0
