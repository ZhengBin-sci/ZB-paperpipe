"""三批级联抓全文 + 认领手工下载的 PDF。

抓全文慢（SAGE 一条超时 21 秒），所以：
    后台跑：  uv run zb-paperpipe pdf
    手工补：  把下回来的 PDF 扔进 work/<批次>/pdf-add/，再
              uv run zb-paperpipe adopt --check   先看会认成谁
              uv run zb-paperpipe adopt           真改名成 pdf/<W号>.pdf

adopt 只信文件内容（XMP/水印里的 DOI、标题），文件名只是弱线索。
"""

from __future__ import annotations

from . import intake
from .. import config


def run(args) -> int:
    rc = 0
    for name in config.selected(args.batches):
        wd = config.work_dir(args.work_root, name)
        argv = ["pdf", "--work", wd, "--jobs", args.jobs, "--delay", args.delay]

        print(f"\n===== pdf {config.label(name)} =====")
        if args.dry_run:
            print("[dry] " + " ".join(str(a) for a in argv))
            continue
        rc |= intake.run(argv, log=wd / "logs" / "pdf.log")
    return rc


def adopt(args) -> int:
    rc = 0
    for name in config.selected(args.batches):
        wd = config.work_dir(args.work_root, name)
        argv = ["adopt", "--work", wd]
        if args.check:
            argv.append("--dry-run")

        print(f"\n===== adopt {config.label(name)} =====")
        if args.dry_run:
            print("[dry] " + " ".join(str(a) for a in argv))
            continue
        rc |= intake.run(argv, log=wd / "logs" / "adopt.log")
    return rc
