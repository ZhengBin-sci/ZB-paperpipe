"""PDF 体检：头部 %PDF、尾部 %%EOF、大小 >20 KB，并和 pdf_log.json 记账对一遍。

抓全文断网/超时的时候会留下 0 字节或 HTML 的坏文件，这一步专门抓它们。
log 说 ok 但文件不在的也会列出来（并发跑过两个进程时最容易出这种）。
"""

from __future__ import annotations

import json
from pathlib import Path

from .. import config

MIN_BYTES = 20000


def _check(path: Path, size: int) -> list[str]:
    with open(path, "rb") as fh:
        head = fh.read(8)
        fh.seek(max(0, size - 2048))
        tail = fh.read()
    reasons = []
    if not head.startswith(b"%PDF"):
        reasons.append(f"头={head[:8]!r}")
    if b"%%EOF" not in tail:
        reasons.append("无%%EOF")
    if size <= MIN_BYTES:
        reasons.append(f"过小 {size}")
    return reasons


def run(args) -> int:
    root = Path(args.work_root)
    bad = []
    for name in config.selected(args.batches):
        pdir = root / name / "pdf"
        files = sorted(pdir.glob("*.pdf")) if pdir.is_dir() else []
        log_path = root / name / "pdf_log.json"
        log = json.load(open(log_path, encoding="utf-8")) if log_path.exists() else {}

        n_ok = 0
        for p in files:
            size = p.stat().st_size
            reasons = _check(p, size)
            rec = log.get(p.stem) or {}
            if rec.get("bytes") and int(rec["bytes"]) != size:
                reasons.append(f"记账 {rec['bytes']} != 实际 {size}")
            if reasons:
                bad.append((name, p.name, size, "; ".join(reasons)))
            else:
                n_ok += 1
        print(f"{name}: 文件 {len(files)} 个，合格 {n_ok} 个")

        miss = [k for k, v in log.items()
                if v.get("status") == "ok" and not (pdir / f"{k}.pdf").exists()]
        if miss:
            print(f"  log 记 ok 但文件缺失 {len(miss)}: {miss[:5]}")

    print(f"\n异常文件: {len(bad)}")
    for name, fname, size, why in bad:
        print(f"  {name}/{fname}  {size} B  {why}")
    return 1 if bad else 0
