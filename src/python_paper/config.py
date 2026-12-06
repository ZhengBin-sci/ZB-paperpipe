"""会变的东西都集中在这里：路径、三批的配置、默认参数。

改完不用动 logic —— code/ 里每个文件都约 50~80 行，读一遍就能改。
路径都可以用环境变量覆盖，换台机器不用改源码：

    PAPER_ROOT     筛选表所在目录      默认 D:\\PaperSpace
    PAPER_WORK     三批产出目录        默认 <PAPER_ROOT>\\work
    INTAKE_SCRIPT  技能脚本 intake.py  默认 ~/.dsh/skills/zotero-pdf-intake/scripts/intake.py
    PAPER_EMAIL    OpenAlex/Unpaywall 的 polite-pool 邮箱
    OPENALEX_API_KEY  OpenAlex 密钥（可选）：设了用独立日额度，没设就用按 IP 共享的匿名额度。
                      只从环境变量读，不写进仓库，也不打日志。
"""

from __future__ import annotations

import os
import urllib.parse
from pathlib import Path

# ---------------------------------------------------------------- 路径

PAPER_ROOT = Path(os.environ.get("PAPER_ROOT", r"D:\PaperSpace"))
WORK_ROOT = Path(os.environ.get("PAPER_WORK", PAPER_ROOT / "work"))
SKILL = Path(
    os.environ.get(
        "INTAKE_SCRIPT",
        r"C:\Users\Administrator\.dsh\skills\zotero-pdf-intake\scripts\intake.py",
    )
)
EMAIL = os.environ.get("PAPER_EMAIL", "jinbinz.zafu@vip.163.com")


class UserError(RuntimeError):
    """给人看的错误。

    以前这些地方写的是 SystemExit，消息会走 stderr —— PowerShell 会把它包成
    NativeCommandError（满屏红字 + 「所在位置 行:5」），看着像程序崩了。
    统一改成这个异常，由 cli.main 打成一行 `[x] ...` 并返回 1，不甩堆栈。
    """


# ---------------------------------------------------------------- OpenAlex 密钥
#
# 三种给法，优先级从高到低：
#   1. 环境变量 OPENALEX_API_KEY
#   2. 环境变量 OPENALEX_KEY_FILE 指向的文件
#   3. 默认文件 D:\PaperSpace\openalex.key（在 git 仓库外，不会被提交）
#   再退一步：%USERPROFILE%\.openalex_api_key
#
# 文件格式：UTF-8 纯文本，一行一个 key；也可以是 `OPENALEX_API_KEY=xxx` 这种写法。
# 空行、# 注释行、首尾空白、引号、BOM 都会被忽略。

KEY_FILE_ENV = "OPENALEX_KEY_FILE"


def _key_files() -> list[Path]:
    out: list[Path] = []
    custom = os.environ.get(KEY_FILE_ENV, "").strip()
    if custom:
        out.append(Path(custom).expanduser())
    out.append(PAPER_ROOT / "openalex.key")
    out.append(Path.home() / ".openalex_api_key")
    return out


def _read_key_file(path: Path) -> str:
    try:
        for raw in path.read_text(encoding="utf-8-sig").splitlines():
            line = raw.strip().strip('"').strip("'").strip()
            if not line or line.startswith("#"):
                continue
            if "=" in line:
                line = line.split("=", 1)[1].strip().strip('"').strip("'").strip()
            if line:
                return line
    except OSError:
        return ""
    return ""


def api_key() -> tuple[str, str]:
    """(key, 来源说明)。没有就返回 ("", "")。来源说明里不含 key 本身。"""
    env = os.environ.get("OPENALEX_API_KEY", "").strip()
    if env:
        return env, "环境变量 OPENALEX_API_KEY"
    for path in _key_files():
        key = _read_key_file(path)
        if key:
            return key, f"文件 {path}"
    return "", ""


def openalex_auth() -> str:
    """OpenAlex 请求 URL 的 api_key 尾巴；没配 key 时是空串（保持匿名）。"""
    key, _ = api_key()
    return f"&api_key={urllib.parse.quote(key)}" if key else ""


def key_status() -> str:
    """给人看的一句话，不暴露 key 本身。"""
    key, src = api_key()
    return f"已配置（{src}，独立日额度）" if key else "未配置（按 IP 共享的匿名额度）"

# ---------------------------------------------------------------- 三批

# 目录名必须等于 work/ 下的子目录名，也等于 --batches 里写的名字。
# ORDER 只决定 `--batches all` 覆盖哪几批（生产三批）；临时批次用 --batches 点名。
ORDER = ("accept_part1", "accept_part2", "no_stats")

BATCHES: dict[str, dict] = {
    "accept_part1": {
        "label": "Accept part1（86 条）",
        "title": "ACCEPT 第一批入库报告",
        "sheet": PAPER_ROOT / "Accept part1.xlsx",
        # 该表没有 eligibility 列，所以不加 --tag-cols
        "ris_extra": [],
    },
    "accept_part2": {
        "label": "Accept part2（46 条）",
        "title": "ACCEPT 第二批入库报告",
        "sheet": PAPER_ROOT / "Accept part2.xlsx",
        "ris_extra": ["--tag-cols", "eligibility code", "--tag-prefix", "screening"],
    },
    "no_stats": {
        "label": "no-stats（75 条）",
        "title": "no-stats 入库报告",
        "sheet": PAPER_ROOT / "no-stats part.xlsx",
        "ris_extra": ["--tag-cols", "eligibility code", "--tag-prefix", "screening"],
    },
    "no-b_attempt": {
        "label": "no-b attempt（53 条）",
        "title": "no-b attempt 入库报告",
        "sheet": r"D:\PaperSpace\no-b attempt.xlsx",
        "ris_extra": ["--tag-cols", "eligibility code", "--tag-prefix", "screening"],
    },
}

# RIS 的「房规」：
#   --id-extra      Pages 放真实页码，编号 Wxxx 进 Call Number（CN），Extra 里也留一份
#   --no-meta-tags  不写 openalex / oa:* / pdf:ok 这些记账标签，也不写关键词
RIS_BASE = ("--id-extra", "--no-meta-tags")

# ---------------------------------------------------------------- 报告用

# 待人工清单里 publisher_family 的固定排序（其余排后面）
FAM_ORDER = (
    "Elsevier", "Wiley", "Springer Nature", "Taylor & Francis", "SAGE", "MDPI",
    "Frontiers", "Emerald", "Wolters Kluwer", "Oxford UP", "Cambridge UP",
    "IEEE", "ACM", "PLOS", "JSTOR", "De Gruyter", "其他", "未标注",
)


# ---------------------------------------------------------------- 小工具

def selected(names: str | None) -> list[str]:
    """把 'all' / 'accept_part1,no_stats' 解析成有序的目录名列表。

    点名时必须原样保留（含不在 ORDER 里的临时批次），否则会被悄悄过滤成空表。
    """
    if not names or names.strip() in ("", "all", "*"):
        return list(ORDER)
    got = [n.strip() for n in names.split(",") if n.strip()]
    bad = [n for n in got if n not in BATCHES]
    if bad:
        raise UserError(f"未知批次：{', '.join(bad)}\n    可选：{'、'.join(BATCHES)}   或   all")
    return got


def work_dir(root: str | Path, name: str) -> Path:
    """某一批的工作目录。"""
    return Path(root) / name


def label(name: str) -> str:
    return BATCHES[name]["label"]
