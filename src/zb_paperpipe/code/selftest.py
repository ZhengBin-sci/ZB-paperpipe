"""技能脚本自测（52 项离线断言，不联网）。

为什么要拷贝一份再跑：self-test 会往「脚本所在目录」写一个探针 PDF
（`_adopt_probe.pdf`）。技能装在只读目录、或命令跑在沙箱里时，那一步会
PermissionError —— 拷到工作区的临时目录里跑就绕开了。

    uv run zb-paperpipe selftest
"""

from __future__ import annotations

import shutil
from pathlib import Path

from . import intake
from .. import config


def run(args) -> int:
    src = Path(config.SKILL)
    if not src.exists():
        print(f"[x] 找不到技能脚本：{src}")
        return 1

    tmp = Path(config.PAPER_ROOT) / ".selftest"
    tmp.mkdir(parents=True, exist_ok=True)
    copy = tmp / "intake.py"
    shutil.copy2(src, copy)
    print(f"（跑副本：{copy}）")
    try:
        return intake.run(["self-test"], script=copy)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
