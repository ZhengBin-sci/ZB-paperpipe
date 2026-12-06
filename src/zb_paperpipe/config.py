"""会变的东西都集中在这里：路径、三批的配置、默认参数。

改完不用动 logic —— code/ 里每个文件都约 40~80 行，读一遍就能改。
路径都可以用环境变量覆盖，换台机器不用改源码：

    PAPER_ROOT     数据根：筛选表所在目录   默认 当前目录（在项目目录里跑时自动取上一级）
    PAPER_WORK     产出根                   默认 <PAPER_ROOT>\\work
    INTAKE_SCRIPT  intake.py 的位置         默认 包里自带的 _vendor/intake.py
    PAPER_EMAIL    OpenAlex/Unpaywall 的 polite-pool 邮箱（必填；也可写在 paperpipe.toml 的 email = "..."）
    OPENALEX_API_KEY  OpenAlex 密钥（可选）：设了用独立日额度，没设就用按 IP 共享的匿名额度。
                      只从环境变量读，不写进仓库，也不打日志。

源码与数据分离：仓库只管代码；筛选表、work/ 产出、key 都在仓库外。
"""

from __future__ import annotations

import os
import urllib.parse
from pathlib import Path

# ---------------------------------------------------------------- 路径

REPO_ROOT = Path(__file__).resolve().parents[2]


def _paper_root() -> Path:
    """数据根。没设 PAPER_ROOT 就用当前目录；在仓库里直接跑时用仓库的上一级。"""
    env = os.environ.get("PAPER_ROOT", "").strip()
    if env:
        return Path(env).expanduser()
    cwd = Path.cwd().resolve()
    if cwd == REPO_ROOT or REPO_ROOT in cwd.parents:
        return REPO_ROOT.parent          # 在仓库里跑：数据在仓库上一级
    return cwd


PAPER_ROOT = _paper_root()
WORK_ROOT = Path(os.environ.get("PAPER_WORK") or (PAPER_ROOT / "work"))
SKILL = Path(
    os.environ.get("INTAKE_SCRIPT")
    or (Path(__file__).resolve().parent / "_vendor" / "intake.py")
)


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


def openalex_auth(*, reveal: bool = False) -> str:
    """OpenAlex 请求 URL 的 api_key 尾巴；没配 key 时是空串（保持匿名）。

    默认返回**打码**版本（``&api_key=***``），打印、日志、探针、报错都只会看到这个。
    只有真正发请求的一行才写 ``reveal=True``——忘了写的结果是 401，而不是泄露。
    """
    key, _ = api_key()
    if not key:
        return ""
    if not reveal:
        return "&api_key=***"
    return f"&api_key={urllib.parse.quote(key)}"


def key_status() -> str:
    """给人看的一句话，不暴露 key 本身。"""
    key, src = api_key()
    return f"已配置（{src}，独立日额度）" if key else "未配置（按 IP 共享的匿名额度）"

# ---------------------------------------------------------------- 批次（从 TOML 读）
#
# 一批 = 一张筛选表。批次配置放在数据根，不在仓库里：
#     <PAPER_ROOT>/paperpipe.toml          （可用 PAPER_CONFIG 指到别处）
#
#     # 一个 [[batch]] 就是一批；name 同时是 work/<name>/ 的目录名和 --batches 的取值
#     [[batch]]
#     name      = "accept_part1"
#     label     = "Accept part1（86 条）"     # 打印与报告里用
#     title     = "ACCEPT 第一批入库报告"      # report 的标题
#     sheet     = "Accept part1.xlsx"        # 相对 PAPER_ROOT，也可写绝对路径
#     tag_cols  = "eligibility code"         # 可选：写进 RIS 的 KW
#     tag_prefix = "screening"               # 可选，默认 screening
#     in_all    = true                       # 可选：--batches all 是否包含它，默认 true

CONFIG_ENV = "PAPER_CONFIG"
CONFIG_FILE = Path(os.environ.get(CONFIG_ENV) or (PAPER_ROOT / "paperpipe.toml"))


def _load_config() -> dict:
    """读 paperpipe.toml 的顶层键（email 等）。没有配置文件就返回空表。"""
    if not CONFIG_FILE.is_file():
        return {}
    import tomllib

    try:
        return tomllib.loads(CONFIG_FILE.read_text(encoding="utf-8-sig"))
    except (OSError, tomllib.TOMLDecodeError) as exc:
        raise UserError(f"读不了配置 {CONFIG_FILE}：{exc}") from exc


_CONFIG: dict = _load_config()

# polite-pool 邮箱：环境变量优先，其次 paperpipe.toml 里的 email = "..."。
# 两条路都在仓库外面 —— 这个文件和 key 一样，不进 git。
EMAIL = os.environ.get("PAPER_EMAIL", "").strip() or str(_CONFIG.get("email", "")).strip()


def _load_batches() -> dict[str, dict]:
    """从配置的 [[batch]] 段读批次。没有配置文件就返回空表。"""
    out: dict[str, dict] = {}
    for item in _CONFIG.get("batch", []):
        name = str(item.get("name", "")).strip()
        if not name:
            raise UserError(f"{CONFIG_FILE} 里有一个 [[batch]] 没写 name")
        sheet = Path(str(item.get("sheet", f"{name}.xlsx"))).expanduser()
        if not sheet.is_absolute():
            sheet = PAPER_ROOT / sheet
        extra: list[str] = []
        if item.get("tag_cols"):
            extra += ["--tag-cols", str(item["tag_cols"]),
                      "--tag-prefix", str(item.get("tag_prefix", "screening"))]
        out[name] = {
            "label": str(item.get("label", name)),
            "title": str(item.get("title", f"{name} 入库报告")),
            "sheet": sheet,
            "ris_extra": extra,
            "in_all": bool(item.get("in_all", True)),
        }
    return out


BATCHES: dict[str, dict] = _load_batches()

# --batches all 覆盖哪几批（按 TOML 里的顺序）
ORDER: tuple[str, ...] = tuple(n for n, b in BATCHES.items() if b["in_all"])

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
    if not BATCHES:
        raise UserError(
            f"没有批次配置：{CONFIG_FILE} 不存在或没有 [[batch]]\n"
            '    建一个，例如：\n'
            '      [[batch]]\n'
            '      name = "s1"\n'
            '      label = "第一张表"\n'
            '      sheet = "screening.xlsx"        # 相对数据根（PAPER_ROOT）'
        )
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
