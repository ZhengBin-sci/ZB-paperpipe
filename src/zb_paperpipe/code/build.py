"""出一批的最终产物：ris -> verify -> report，全离线、秒级。

顺序不能反：report 读的是 ris 写出的 metadata_master.csv，
跳过 ris 直接 report 会看到上一轮的旧数字。

ris 带两条「房规」参数（见 config.RIS_BASE）：
    --id-extra       Pages 放真实页码，编号 Wxxx 进 Call Number，Extra 留一份
    --no-meta-tags   不写 openalex / oa:* / pdf:ok 记账标签，也不写关键词
part2 / no_stats 另外带 --tag-cols "eligibility code" --tag-prefix screening。

待人工获取.xlsx 每轮都会被重写，所以这里夹了一道备注搬运：
    ris 之前 capture()（Excel 的 Note 列 -> notes.csv）
    ris 之后 apply()  （notes.csv -> 新 Excel 的 Note 列）
详见 code/notes.py。
"""

from __future__ import annotations

from . import intake, notes
from .. import config


def run(args) -> int:
    rc = 0
    for name in config.selected(args.batches):
        spec = config.BATCHES[name]
        wd = config.work_dir(args.work_root, name)
        steps = [
            ["ris", "--work", wd, *config.RIS_BASE, *spec["ris_extra"]],
            ["verify", "--work", wd],
            ["report", "--work", wd, "--title", spec["title"]],
        ]

        print(f"\n########## {spec['label']} ##########")
        if not args.dry_run:
            got = notes.capture(wd)
            if got > 0:
                print(f"备注    从 Excel 读回 {got} 条 -> notes.csv")
            elif got < 0:
                print("备注    notes.csv 比 Excel 新，本轮按 csv 重写")
        for argv in steps:
            print(f"\n$ intake {' '.join(str(a) for a in argv)}")
            if args.dry_run:
                continue
            rc |= intake.run(argv)
        if not args.dry_run:
            wrote = notes.apply(wd)
            if wrote:
                print(f"备注    写回 {wrote} 条 -> {notes.XLSX}")
    return rc
