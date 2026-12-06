"""唯一调用技能脚本 intake.py 的地方：一条子命令 -> 一次子进程。

为什么走子进程而不是 import：技能脚本的主入口自己会 sys.exit()，
而且技能升级（多出 adopt 参数之类）时这里一行都不用改。

子进程用的是当前 venv 的 python（sys.executable），所以 openpyxl 等依赖
只需要在项目的 .venv 里装好，技能脚本就能用。
"""

from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

from ..config import SKILL, UserError, api_key


def _check(script: Path) -> None:
    if not script.exists():
        raise UserError(
            f"找不到技能脚本：{script}\n"
            "    装好 zotero-pdf-intake 技能，或设环境变量 INTAKE_SCRIPT 指向 intake.py。"
        )


def run(argv, log: str | Path | None = None, script: str | Path | None = None) -> int:
    """跑一条技能子命令，返回退出码。

    log 给了就把输出同时追加进文件（终端照样实时打印）。
    script 默认用 config.SKILL；selftest 会传一份拷到工作区的副本。
    """
    script = Path(script or SKILL)
    _check(script)
    cmd = [sys.executable, str(script), *[str(a) for a in argv]]
    env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1"}
    key, _src = api_key()          # 密钥可能来自文件；技能脚本只认环境变量，这里转发
    if key:
        env["OPENALEX_API_KEY"] = key
    if log is None:
        return subprocess.call(cmd, env=env)

    log = Path(log)
    log.parent.mkdir(parents=True, exist_ok=True)
    with open(log, "a", encoding="utf-8") as fh:
        fh.write(f"\n===== {time.strftime('%Y-%m-%d %H:%M:%S')}  {' '.join(cmd[1:])}\n")
        fh.flush()
        proc = subprocess.Popen(
            cmd, env=env,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding="utf-8", errors="replace", bufsize=1,
        )
        for line in proc.stdout:
            print(line, end="", flush=True)
            fh.write(line)
        return proc.wait()
