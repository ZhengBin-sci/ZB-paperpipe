"""命令行入口：一条命令一个动作，参数尽量少。

    uv run zb-paperpipe doctor        # 先看环境对不对
    uv run zb-paperpipe meta          # 三批补元数据（可续跑）
    uv run zb-paperpipe pdf           # 三批抓全文（慢，放后台）
    uv run zb-paperpipe build         # ris -> verify -> report（离线，秒级）
    uv run zb-paperpipe aggregate     # 统计 md + 合并待人工清单

所有命令都可以加 `--batches accept_part2` 只跑一批；加 `--dry-run` 只打印命令不执行。
`intake ...` 是逃生舱：参数原样转给技能脚本 intake.py。
"""

from __future__ import annotations

import argparse
import os
import sys

from . import config
from .code import (aggregate, audit, build, check_pdfs, doctor, intake, meta,
                   patch_meta, pdf, search, selftest)


def _utf8() -> None:
    """控制台默认 cp936，碰到阿拉伯文/泰文标题会炸；这里强制 utf-8。"""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def _common(*extra) -> argparse.ArgumentParser:
    """三批通用参数：--work-root / --batches，以及可选的 --dry-run。"""
    p = argparse.ArgumentParser(add_help=False)
    p.add_argument("--work-root", default=str(config.WORK_ROOT),
                   help=f"三批所在目录（默认 {config.WORK_ROOT}）")
    p.add_argument("--batches", default="all",
                   help="all 或逗号分隔：accept_part1,accept_part2,no_stats")
    for flag in extra:
        p.add_argument(flag, action="store_true",
                       help="只打印将执行的命令，不真跑" if flag == "--dry-run" else "")
    return p


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        prog="zb-paperpipe",
        description="PaperSpace 文献入库流水线",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="数据在 work/ 下，代码在 src/zb_paperpipe/，一个命令一个文件。",
    )
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("doctor", help="环境自检：venv / openpyxl / 技能脚本 / 三批产物")
    p.add_argument("--work-root", default=str(config.WORK_ROOT))
    p.set_defaults(func=doctor.run)

    p = sub.add_parser("inspect", help="读一张筛选表、猜列（建库第一步）")
    p.add_argument("sheet", help="xlsx / csv 路径")
    p.add_argument("--work", required=True, help="产物目录")
    p.set_defaults(func=lambda a: intake.run(["inspect", "--sheet", a.sheet, "--work", a.work]))

    p = sub.add_parser("meta", parents=[_common("--dry-run")], help="三批补元数据（可续跑）")
    p.add_argument("--email", default=config.EMAIL)
    p.add_argument("--jobs", type=int, default=4, help="并发数，别超过 4")
    p.add_argument("--sleep", type=float, default=0.3, help="每个请求间隔秒数")
    p.add_argument("--retry-missing", action="store_true", help="把上次没补上的重新排队")
    p.set_defaults(func=meta.run)

    p = sub.add_parser("pdf", parents=[_common("--dry-run")], help="三批级联抓全文（慢，建议后台）")
    p.add_argument("--jobs", type=int, default=4)
    p.add_argument("--delay", type=float, default=0.2)
    p.set_defaults(func=pdf.run)

    p = sub.add_parser("adopt", parents=[_common("--dry-run")], help="认领 pdf-add/ 里手工下载的 PDF")
    p.add_argument("--check", action="store_true", help="预览会认成谁，不改名（转发技能 --dry-run）")
    p.set_defaults(func=pdf.adopt)

    p = sub.add_parser("build", parents=[_common("--dry-run")], help="ris -> verify -> report（离线，秒级）")
    p.set_defaults(func=build.run)

    p = sub.add_parser("aggregate", parents=[_common()], help="三批汇总：统计 md + 合并待人工清单 xlsx")
    p.set_defaults(func=aggregate.run)

    p = sub.add_parser("check-pdfs", parents=[_common()], help="PDF 体检：文件头 / 文件尾 / 大小 / 记账一致性")
    p.set_defaults(func=check_pdfs.run)

    p = sub.add_parser("audit", parents=[_common()], help="元数据完整性抽查（只读）")
    p.set_defaults(func=audit.run)

    p = sub.add_parser("patch-meta", parents=[_common("--dry-run")],
                       help="一次性数据手术：回填 part1 标题 + 5 条 crossref 兜底")
    p.set_defaults(func=patch_meta.run)

    p = sub.add_parser("selftest", help="技能脚本自测（52 项离线断言）")
    p.set_defaults(func=selftest.run)

    p = sub.add_parser("search", help="第 ⓪ 步：布尔检索式 → OpenAlex 候选表")
    p.add_argument("query", nargs="?", default=None,
                   help='WoS 风格，例：TS = ("a") AND ("b" OR "c")')
    p.add_argument("--file", default=None,
                   help="从 txt 读检索式（PowerShell 里空格引号容易被拆，推荐这条）")
    p.add_argument("--out", default=None, help="输出目录（默认为 work/search-<检索式 slug>）")
    p.add_argument("--types", default="article|review",
                   help="OpenAlex 类型，默认 article|review（即排除 preprint）")
    p.add_argument("--since", default=None, help="起始日期 YYYY-MM-DD")
    p.add_argument("--until", default=None, help="截止日期 YYYY-MM-DD")
    p.add_argument("--limit", type=int, default=5000, help="最多抓多少条（默认 5000）")
    p.add_argument("--keep-repository", action="store_true",
                   help="保留挂在仓储（arXiv/机构库）上的记录")
    p.add_argument("--strict", action="store_true",
                   help="严格复核：只留标题或摘要里真能看到检索词的记录（另存一张表）")
    p.add_argument("--dry-run", action="store_true", help="只打印翻译后的过滤器，不取数")
    p.set_defaults(func=search.run)

    p = sub.add_parser("intake", help="原样转发给技能脚本（逃生舱，参数照旧）")
    p.add_argument("rest", nargs=argparse.REMAINDER)
    p.set_defaults(func=lambda a: intake.run(a.rest))

    return ap


def main(argv: list[str] | None = None) -> int:
    _utf8()
    args = build_parser().parse_args(argv)
    # 不给用户看裸堆栈：任何异常都收成一行中文提示。
    # 想看完整堆栈就设 PAPER_DEBUG=1。
    try:
        return int(args.func(args) or 0)
    except config.UserError as exc:
        print(f"[x] {exc}")          # 打 stdout：走 stderr 会被 PowerShell 包成 NativeCommandError
        return 1
    except KeyboardInterrupt:
        print("\n[!] 已中断（没有写入半截文件）")
        return 130
    except SystemExit:
        raise
    except Exception as exc:                              # noqa: BLE001
        print(f"\n[x] 出错：{type(exc).__name__}: {exc}")
        if os.environ.get("PAPER_DEBUG") == "1":
            raise
        print("    想看完整堆栈：设 $env:PAPER_DEBUG=\"1\" 再跑一次。")
        print("    常见原因：Excel 正开着同名文件（PermissionError）、网络断了、检索式写错。")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
