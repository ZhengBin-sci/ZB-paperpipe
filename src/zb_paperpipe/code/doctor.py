"""环境自检：跑任何一步之前先看这里，比猜报错快。

检查项：venv 的 python、openpyxl、技能脚本、三批目录里有多少条记录 /
RIS 里多少条 / 抓到多少个 PDF / 待人工多少条。
"""

from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

from .. import config


def _csv_rows(path: Path) -> int:
    if not path.exists():
        return 0
    with open(path, encoding="utf-8-sig", newline="") as f:
        return len(list(csv.DictReader(f)))


def _ris_records(path: Path) -> int:
    if not path.exists():
        return 0
    return sum(1 for line in path.read_text(encoding="utf-8", errors="replace").splitlines()
               if line.startswith("TY  - "))


def run(args) -> int:
    root = Path(args.work_root)
    print(f"python      : {sys.version.split()[0]}  ({sys.executable})")

    try:
        import openpyxl
        print(f"openpyxl    : {openpyxl.__version__}  (写 xlsx 用)")
    except ImportError:
        print("openpyxl    : 缺失 -> uv sync")

    print(f"技能脚本    : {config.SKILL}  {'OK' if Path(config.SKILL).exists() else '缺失!'}")
    print(f"产出根目录  : {root}  {'OK' if root.is_dir() else '缺失!'}")
    print(f"邮箱        : {config.EMAIL or '未设置 -> 在 paperpipe.toml 写 email = \"...\"，否则 Unpaywall 会失败'}")
    print(f"OpenAlex密钥: {config.key_status()}")
    print()

    head = f"{'批次':<14}{'records':>8}{'RIS 条':>8}{'PDF':>6}{'待人工':>7}  说明"
    print(head)
    print("-" * 72)
    for name in config.ORDER:
        wd = root / name
        spec = config.BATCHES[name]
        if not wd.is_dir():
            print(f"{name:<14}{'-':>8}{'-':>8}{'-':>6}{'-':>7}  目录不存在")
            continue
        records, ris, manual = 0, 0, 0
        rp = wd / "records.json"
        if rp.exists():
            records = len(json.load(open(rp, encoding="utf-8")))
        ris = _ris_records(wd / "zotero_import.ris")
        pdfs = list((wd / "pdf").glob("*.pdf")) if (wd / "pdf").is_dir() else []
        manual = _csv_rows(wd / "待人工获取.csv")
        print(f"{name:<14}{records:>8}{ris:>8}{len(pdfs):>6}{manual:>7}  {spec['label']}")

    print()
    print("下一步：meta -> pdf -> build -> aggregate（顺序见 README）")
    return 0
