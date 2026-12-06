"""三批一起补元数据（OpenAlex + Crossref + Unpaywall）。

meta 是增量/可续跑的：records.json 里已经 _done 的会跳过，所以随时可以重跑。
上次因为 429 / 超时没补上的，加 --retry-missing 重新排队。

输出：records.json / raw_metadata.json / 三批各自目录下的日志
"""

from __future__ import annotations

from . import intake
from .. import config


def run(args) -> int:
    rc = 0
    print(f"OpenAlex 密钥: {config.key_status()}（intake.py 读同名环境变量 OPENALEX_API_KEY）")
    for name in config.selected(args.batches):
        wd = config.work_dir(args.work_root, name)
        argv = ["meta", "--work", wd, "--email", args.email,
                "--jobs", args.jobs, "--sleep", args.sleep]
        if args.retry_missing:
            argv.append("--retry-missing")

        print(f"\n===== meta {config.label(name)} =====")
        if args.dry_run:
            print("[dry] " + " ".join(str(a) for a in argv))
            continue
        rc |= intake.run(argv, log=wd / "logs" / "meta.log")
    return rc
