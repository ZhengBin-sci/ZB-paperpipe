"""出一批的最终产物：ris -> verify -> report，全离线、秒级。

顺序不能反：report 读的是 ris 写出的 metadata_master.csv，
跳过 ris 直接 report 会看到上一轮的旧数字。

ris 带两条「房规」参数（见 config.RIS_BASE）：
    --id-extra       Pages 放真实页码，编号 Wxxx 进 Call Number，Extra 留一份
    --no-meta-tags   不写 openalex / oa:* / pdf:ok 记账标签，也不写关键词
part2 / no_stats 另外带 --tag-cols "eligibility code" --tag-prefix screening。
"""

from __future__ import annotations

from . import intake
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
        for argv in steps:
            print(f"\n$ intake {' '.join(str(a) for a in argv)}")
            if args.dry_run:
                continue
            rc |= intake.run(argv)
    return rc
