"""元数据完整性抽查（只读）：每批缺哪些字段、PDF 覆盖、出版商家族、失败分类。

    uv run python-paper audit
    uv run python-paper audit --batches no_stats

第一次跑完 build 后用它确认：title / year / journal / authors 有没有被补上。
"""

from __future__ import annotations

import csv
import json
from collections import Counter
from pathlib import Path

from .. import config


def _csv(path: Path) -> list[dict] | None:
    if not path.exists():
        return None
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def run(args) -> int:
    root = Path(args.work_root)
    grand = Counter()

    for name in config.selected(args.batches):
        wd = root / name
        rows = _csv(wd / "metadata_master.csv")
        print("=" * 78)
        print(f"{name}  {config.label(name)}")
        if rows is None:
            print("  (metadata_master.csv 还没生成，先 build)")
            continue

        n = len(rows)
        print(f"  条目: {n}")
        for col in ("title", "year", "journal", "volume", "pages", "authors", "abstract"):
            miss = sum(1 for r in rows if not (r.get(col) or "").strip())
            print(f"  缺 {col:9}: {miss:3}/{n}")
        pdf_hits = sum(1 for r in rows if (r.get("pdf") or "").strip() == "y")
        print(f"  有 PDF   : {pdf_hits:3}/{n}")
        fam = Counter((r.get("publisher_family") or "未标注") for r in rows)
        print("  出版商家族: " + ", ".join(f"{k}={v}" for k, v in fam.most_common()))
        grand["n"] += n
        grand["pdf"] += pdf_hits

        log_path = wd / "pdf_log.json"
        if log_path.exists():
            log = json.load(open(log_path, encoding="utf-8"))
            fails = Counter((v.get("failure") or v.get("reason") or "?")
                            for v in log.values() if v.get("status") != "ok")
            if fails:
                print("  失败分类:")
                for k, v in fails.most_common():
                    print(f"     {v:3}  {k}")

    print("=" * 78)
    print(f"合计 {grand['n']} 条，有 PDF {grand['pdf']} 条")
    return 0
