"""会变的东西都集中在这里：路径、三批的配置、默认参数。

改完不用动 logic —— code/ 里每个文件都约 50~80 行，读一遍就能改。
路径都可以用环境变量覆盖，换台机器不用改源码：

    PAPER_ROOT     筛选表所在目录      默认 D:\\PaperSpace
    PAPER_WORK     三批产出目录        默认 <PAPER_ROOT>\\work
    INTAKE_SCRIPT  技能脚本 intake.py  默认 ~/.dsh/skills/zotero-pdf-intake/scripts/intake.py
    PAPER_EMAIL    OpenAlex/Unpaywall 的 polite-pool 邮箱
"""

from __future__ import annotations

import os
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

# ---------------------------------------------------------------- 三批

# 目录名必须等于 work/ 下的子目录名；顺序就是执行顺序。
ORDER = ("accept_part1", "accept_part2", "no_stats")

BATCHES: dict[str, dict] = {
    "accept_part1": dict(
        label="Accept part1（86 条）",
        title="ACCEPT 第一批（86 条）入库报告",
        sheet=PAPER_ROOT / "Accept part1.xlsx",
        # 该表没有 eligibility 列，所以不加 --tag-cols
        ris_extra=[],
    ),
    "accept_part2": dict(
        label="Accept part2（46 条）",
        title="ACCEPT 第二批（46 条）入库报告",
        sheet=PAPER_ROOT / "Accept part2.xlsx",
        ris_extra=["--tag-cols", "eligibility code", "--tag-prefix", "screening"],
    ),
    "no_stats": dict(
        label="no-stats（75 条）",
        title="no-stats 组（75 条）入库报告",
        sheet=PAPER_ROOT / "no-stats part.xlsx",
        ris_extra=["--tag-cols", "eligibility code", "--tag-prefix", "screening"],
    ),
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
    """把 'all' / 'accept_part1,no_stats' 解析成有序的目录名列表。"""
    if not names or names.strip() in ("", "all", "*"):
        return list(ORDER)
    got = [n.strip() for n in names.split(",") if n.strip()]
    bad = [n for n in got if n not in BATCHES]
    if bad:
        raise SystemExit(f"[x] 未知批次：{', '.join(bad)}\n    可选：{', '.join(ORDER)}   或   all")
    return [n for n in ORDER if n in got]


def work_dir(root: str | Path, name: str) -> Path:
    """某一批的工作目录。"""
    return Path(root) / name


def label(name: str) -> str:
    return BATCHES[name]["label"]
